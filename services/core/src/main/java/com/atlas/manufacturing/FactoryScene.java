package com.atlas.manufacturing;

import static org.springframework.http.HttpStatus.*;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Function;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api/v1/manufacturing/scene")
class FactoryScene {
  private final Factory factory;
  private final JdbcClient db;
  private final ObjectMapper json;
  private final Semaphore slots = new Semaphore(64);
  private final ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();

  FactoryScene(Factory factory, JdbcClient db, ObjectMapper json) {
    this.factory = factory;
    this.db = db;
    this.json = json;
  }

  @PreDestroy
  void shutdown() {
    pool.shutdownNow();
  }

  @Scheduled(fixedDelay = 750)
  void advance() {
    db.sql("select tick_factory()").query((r, i) -> true).single();
  }

  record QueueEntry(
      UUID orderId,
      String orderCode,
      int position,
      int quantity,
      Instant planned,
      Instant started,
      Instant paused) {}

  record Station(
      UUID entityId,
      String metadataRef,
      String domainType,
      String geometryRef,
      List<Double> pose,
      List<Double> dimensions,
      String state,
      String center,
      int capacity,
      boolean onShift,
      String stopReason,
      Instant stopStart,
      Instant stopEnd,
      int pending,
      long queuedUnits,
      List<QueueEntry> queue) {}

  record Totals(long pending, long passed, long failed, long scrap) {}

  record SceneSnapshot(
      String sceneId,
      UUID siteId,
      String context,
      int schemaVersion,
      long revision,
      long cursor,
      Instant time,
      String cause,
      List<Station> entities,
      Totals totals) {}

  record SceneChange(UUID siteId, int schemaVersion, long revision, Instant time, String cause) {}

  private void allow(Jwt jwt, UUID tenant, UUID site) {
    factory.authorize(jwt, tenant, site, Factory.Permission.READ);
    factory.zone(tenant, site, false);
  }

  @GetMapping
  SceneSnapshot read(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(required = false) Long revision) {
    allow(jwt, tenant, siteId);
    if (revision != null && revision < 1) throw new ResponseStatusException(BAD_REQUEST);
    String scene = "factory/" + siteId;
    var query =
        db.sql(
                "select * from factory_frame where tenant_id=? and site_id=? "
                    + (revision == null ? "order by revision desc limit 1" : "and revision=?"))
            .params(tenant, siteId);
    if (revision != null) query.param(revision);
    return query
        .query(
            (r, i) -> {
              try {
                long seq = r.getLong("revision");
                return new SceneSnapshot(
                    scene,
                    siteId,
                    "OPERATIONAL",
                    1,
                    seq,
                    seq,
                    r.getTimestamp("occurred_at").toInstant(),
                    r.getString("cause"),
                    json.readValue(r.getString("machines"), new TypeReference<List<Station>>() {}),
                    json.readValue(r.getString("totals"), Totals.class));
              } catch (JsonProcessingException e) {
                throw new IllegalStateException("Invalid factory frame", e);
              }
            })
        .optional()
        .orElseGet(
            () -> {
              if (revision != null) throw new ResponseStatusException(NOT_FOUND);
              return new SceneSnapshot(
                  scene,
                  siteId,
                  "OPERATIONAL",
                  1,
                  0,
                  0,
                  Instant.now(),
                  "Empty",
                  List.of(),
                  new Totals(0, 0, 0, 0));
            });
  }

  @GetMapping(value = "/stream", produces = "text/event-stream")
  SseEmitter watch(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestHeader(value = "Last-Event-ID", required = false) Long cursor) {
    return subscribe(jwt, tenant, siteId, cursor, change -> change);
  }

  SseEmitter subscribe(
      Jwt jwt, UUID tenant, UUID siteId, Long cursor, Function<SceneChange, Object> projection) {
    allow(jwt, tenant, siteId);
    if (cursor != null && cursor < 0) throw new ResponseStatusException(BAD_REQUEST);
    if (!slots.tryAcquire()) throw new ResponseStatusException(TOO_MANY_REQUESTS);
    var stream = new SseEmitter(65000L);
    var task =
        pool.submit(
            () -> {
              try {
                deliver(stream, jwt, tenant, siteId, cursor, projection);
              } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
              } catch (ResponseStatusException e) {
                try {
                  stream.send(SseEmitter.event().name("revoked").data("access"));
                } catch (IOException | IllegalStateException ignored) {
                }
                stream.complete();
              } catch (IOException | IllegalStateException e) {
                stream.complete();
              } catch (RuntimeException e) {
                stream.completeWithError(e);
              } finally {
                slots.release();
              }
            });
    stream.onCompletion(() -> task.cancel(true));
    return stream;
  }

  private void deliver(
      SseEmitter stream,
      Jwt jwt,
      UUID tenant,
      UUID site,
      Long cursor,
      Function<SceneChange, Object> projection)
      throws IOException, InterruptedException {
    long last = cursor == null ? -1 : cursor;
    long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(55);
    int tick = 0;
    while (System.nanoTime() < end
        && jwt.getExpiresAt() != null
        && jwt.getExpiresAt().isAfter(Instant.now())) {
      allow(jwt, tenant, site);
      var head =
          db.sql(
                  "select revision,occurred_at,cause from factory_frame where tenant_id=? and site_id=? order by revision desc limit 1")
              .params(tenant, site)
              .query(
                  (r, i) ->
                      new SceneChange(
                          site,
                          1,
                          r.getLong("revision"),
                          r.getTimestamp("occurred_at").toInstant(),
                          r.getString("cause")))
              .optional()
              .orElseGet(() -> new SceneChange(site, 1, 0, Instant.now(), "Empty"));
      if (last != head.revision) {
        stream.send(
            SseEmitter.event()
                .name(last >= 0 && last + 1 == head.revision ? "change" : "snapshot")
                .id(Long.toString(head.revision))
                .data(projection.apply(head)));
        last = head.revision;
      }
      if (tick++ % 15 == 0) stream.send(SseEmitter.event().comment("keep-alive"));
      Thread.sleep(850);
    }
    stream.complete();
  }
}
