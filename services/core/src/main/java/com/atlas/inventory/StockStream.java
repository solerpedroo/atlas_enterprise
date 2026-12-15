package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import com.atlas.identity.SiteAccess;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
class StockStream {
  private final SiteAccess access;
  private final JdbcClient db;
  private final Semaphore capacity = new Semaphore(64);
  private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();

  StockStream(SiteAccess access, JdbcClient db) {
    this.access = access;
    this.db = db;
  }

  @PreDestroy
  void shutdown() {
    executor.shutdownNow();
  }

  record Event(
      long revision,
      UUID eventId,
      String type,
      int schemaVersion,
      UUID tenantId,
      UUID aggregateId,
      long aggregateVersion,
      Instant occurredAt,
      UUID correlationId,
      UUID causationId,
      Map<String, Object> payload) {}

  @GetMapping(value = "/api/v1/inventory/stream", produces = "text/event-stream")
  SseEmitter subscribe(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestHeader(value = "Last-Event-ID", required = false) Long cursor) {
    access.require(jwt, tenant, siteId, false);
    if (cursor != null && cursor < 0) throw new ResponseStatusException(BAD_REQUEST);
    if (!capacity.tryAcquire()) throw new ResponseStatusException(TOO_MANY_REQUESTS);
    var stream = new SseEmitter(65000L);
    var task =
        executor.submit(
            () -> {
              try {
                deliver(stream, jwt, tenant, siteId, cursor);
              } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
              } catch (IOException | IllegalStateException | ResponseStatusException e) {
                stream.complete();
              } catch (RuntimeException e) {
                stream.completeWithError(e);
              } finally {
                capacity.release();
              }
            });
    stream.onCompletion(() -> task.cancel(true));
    return stream;
  }

  private void deliver(SseEmitter stream, Jwt jwt, UUID tenant, UUID site, Long cursor)
      throws IOException, InterruptedException {
    long head =
        db.sql(
                "select coalesce((select revision from inventory_cursor where tenant_id=? and site_id=?),0)")
            .params(tenant, site)
            .query(Long.class)
            .single();
    long last = cursor == null ? head : cursor;
    if (cursor == null || last > head || head - last > 500) {
      last = head;
      stream.send(
          SseEmitter.event()
              .id(Long.toString(head))
              .name("snapshot")
              .data(Map.of("siteId", site, "revision", head)));
    }
    long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(55);
    int ticks = 0;
    while (System.nanoTime() < deadline
        && jwt.getExpiresAt() != null
        && jwt.getExpiresAt().isAfter(Instant.now())) {
      access.require(jwt, tenant, site, false);
      var pending =
          db.sql(
                  """
 select e.*,m.kind,m.physical_delta,m.reserved_delta,m.blocked_delta from inventory_event e
 join stock_movement m on m.tenant_id=e.tenant_id and m.id=e.event_id
 where e.tenant_id=? and e.site_id=? and revision>? order by revision limit 50
 """)
              .params(tenant, site, last)
              .query(
                  (r, i) ->
                      new Event(
                          r.getLong("revision"),
                          r.getObject("event_id", UUID.class),
                          r.getString("event_type"),
                          1,
                          tenant,
                          r.getObject("stock_id", UUID.class),
                          r.getLong("stock_version"),
                          r.getTimestamp("occurred_at").toInstant(),
                          r.getObject("correlation_id", UUID.class),
                          r.getObject("causation_id", UUID.class),
                          Map.of(
                              "siteId",
                              site,
                              "kind",
                              r.getString("kind"),
                              "physicalDelta",
                              r.getLong("physical_delta"),
                              "reservedDelta",
                              r.getLong("reserved_delta"),
                              "blockedDelta",
                              r.getLong("blocked_delta"))))
              .list();
      for (var event : pending) {
        stream.send(
            SseEmitter.event().id(Long.toString(event.revision)).name("movement").data(event));
        last = event.revision;
      }
      if (ticks++ % 15 == 0) stream.send(SseEmitter.event().comment("keep-alive"));
      if (pending.size() < 50) Thread.sleep(700);
    }
    stream.complete();
  }
}
