package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.fasterxml.jackson.core.JsonProcessingException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/transport/trips/{id}/telemetry")
class Telemetry {
  private final JdbcClient db;
  private final Journal journal;
  private final TransportAccess access;
  private final RouteRuns routes;

  Telemetry(JdbcClient db, Journal journal, TransportAccess access, RouteRuns routes) {
    this.db = db;
    this.journal = journal;
    this.access = access;
    this.routes = routes;
  }

  record TelemetryCommand(
      @NotNull UUID siteId,
      @Min(2) @Max(129) int leg,
      @NotNull @Min(0) @Max(86400) Integer elapsedS,
      @NotBlank @Size(max = 200) String reason) {}

  record TelemetryLeg(
      int leg,
      String origin,
      String destination,
      int seconds,
      int sequenceBase,
      Instant departedAt,
      int availableS) {}

  record TelemetryPoint(
      UUID id,
      int leg,
      int elapsedS,
      int sequenceNo,
      Instant sampledAt,
      Instant receivedAt,
      double longitude,
      double latitude,
      String source,
      String quality,
      boolean delayed,
      boolean outOfOrder) {}

  record TelemetryFeed(List<TelemetryLeg> legs, List<TelemetryPoint> points) {}

  private UUID trip(UUID tenant, UUID site, UUID id, boolean lock) {
    return db.sql(
            "select run_id from transport_trip where tenant_id=? and site_id=? and id=?"
                + (lock ? " for update" : ""))
        .params(tenant, site, id)
        .query(UUID.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  private List<TelemetryLeg> legs(UUID tenant, UUID id) {
    return db.sql(
            """
        select leg,origin,destination,seconds,sequence_base,departed_at,
        least(seconds,floor(extract(epoch from (least(blocked_at,clock_timestamp())-departed_at)))::int) available_s
        from telemetry_leg where tenant_id=? and trip_id=? order by leg
        """)
        .params(tenant, id)
        .query(TelemetryLeg.class)
        .list();
  }

  @GetMapping
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 8)
  TelemetryFeed readTelemetry(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    trip(tenant, siteId, id, false);
    if (page < 0 || page > 1728) throw new ResponseStatusException(BAD_REQUEST);
    var points =
        db.sql(
                """
       select id,leg,elapsed_s,sequence_no,sampled_at,received_at,longitude,latitude,source,quality,delayed,out_of_order
       from telemetry_point where tenant_id=? and trip_id=? order by sequence_no desc limit 50 offset ?
       """)
            .params(tenant, id, page * 50)
            .query(TelemetryPoint.class)
            .list();
    return new TelemetryFeed(legs(tenant, id), points);
  }

  @PostMapping
  @Transactional(timeout = 12)
  Journal.Receipt recordTelemetry(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody TelemetryCommand c) {
    var actor = access.require(jwt, tenant, c.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "TelemetrySampled",
        c.reason,
        List.of(id, c),
        () -> {
          var run = trip(tenant, c.siteId, id, true);
          var leg =
              legs(tenant, id).stream()
                  .filter(l -> l.leg == c.leg && c.elapsedS <= l.availableS)
                  .findFirst()
                  .orElseThrow(() -> new ResponseStatusException(CONFLICT));
          GraphPosition point;
          try {
            var route = routes.routeDetail(jwt, tenant, run, c.siteId);
            RouteValidation.verify(route.input(), route.result());
            var path =
                route.result().geometry().stream()
                    .filter(
                        p ->
                            p.source().equals(leg.origin)
                                && p.target().equals(leg.destination)
                                && p.seconds() == leg.seconds)
                    .findFirst()
                    .orElseThrow(IllegalArgumentException::new);
            point = GraphPosition.at(route.input().graph(), path, c.elapsedS);
          } catch (JsonProcessingException | IllegalArgumentException ex) {
            throw new ResponseStatusException(CONFLICT);
          }
          int seq = leg.sequenceBase + c.elapsedS;
          var sample =
              db.sql(
                      """
         insert into telemetry_point(tenant_id,trip_id,leg,elapsed_s,sequence_no,sampled_at,longitude,latitude,out_of_order)
         values(?,?,?,?,?,?,?,?,exists(select from telemetry_point where tenant_id=? and trip_id=? and sequence_no>?))
         returning id
         """)
                  .params(
                      tenant,
                      id,
                      c.leg,
                      c.elapsedS,
                      seq,
                      Timestamp.from(leg.departedAt.plusSeconds(c.elapsedS)),
                      point.longitude(),
                      point.latitude(),
                      tenant,
                      id,
                      seq)
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
         insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
         select tenant_id,id,1,'TelemetrySampled',current_setting('atlas.correlation_id')::uuid,?,
         jsonb_build_object('siteId',?::uuid,'tripId',trip_id,'source',source,'sequence',sequence_no,'delayed',delayed,'outOfOrder',out_of_order)
         from telemetry_point where tenant_id=? and id=?
         """)
              .params(key, c.siteId, tenant, sample)
              .update();
          return new Journal.Change(
              sample, null, Map.of("tripId", id, "sequence", seq, "position", point));
        });
  }
}
