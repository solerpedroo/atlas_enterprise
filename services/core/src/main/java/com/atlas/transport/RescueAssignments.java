package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/transport/incidents/{id}/rescue")
class RescueAssignments {
  private final JdbcClient db;
  private final Journal journal;
  private final TransportAccess access;

  RescueAssignments(JdbcClient db, Journal journal, TransportAccess access) {
    this.db = db;
    this.journal = journal;
    this.access = access;
  }

  record RescueCommand(
      @NotNull UUID siteId,
      @NotNull @Min(0) @Max(99) Integer revision,
      @NotNull TransportIncidents.ReviewDecision decision,
      @NotNull UUID vehicleId,
      @NotNull UUID driverId,
      @NotNull Instant startsAt,
      @NotNull Instant endsAt,
      @NotBlank @Size(max = 200) String reason) {}

  record RescueReview(
      UUID id,
      int revision,
      String decision,
      UUID vehicleId,
      String vehicle,
      UUID driverId,
      String driver,
      Instant startsAt,
      Instant endsAt,
      String reason,
      Instant recordedAt,
      boolean ownReview) {}

  private UUID trip(UUID tenant, UUID site, UUID id, boolean lock) {
    return db.sql(
            """
    select t.id from driver_report r join transport_trip t on t.tenant_id=r.tenant_id and t.id=r.trip_id
    where t.tenant_id=? and t.site_id=? and r.id=? and (r.kind='BREAKDOWN' or exists(select from rescue_cause c where c.tenant_id=r.tenant_id and c.report_id=r.id))
    """
                + (lock ? " for update of t" : ""))
        .params(tenant, site, id)
        .query(UUID.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping
  @Transactional(readOnly = true, timeout = 8)
  List<RescueReview> rescueHistory(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId) {
    var actor = access.require(jwt, tenant, siteId, false);
    trip(tenant, siteId, id, false);
    return db.sql(
            """
      select a.id,a.revision,a.decision,a.vehicle_id,v.code vehicle,a.driver_id,d.code driver,
      a.starts_at,a.ends_at,a.reason,a.recorded_at,a.actor=? own_review
      from rescue_review a join fleet_resource v on v.tenant_id=a.tenant_id and v.id=a.vehicle_id
      join fleet_resource d on d.tenant_id=a.tenant_id and d.id=a.driver_id
      where a.tenant_id=? and a.site_id=? and a.report_id=? order by a.revision desc
      """)
        .params(actor, tenant, siteId, id)
        .query(RescueReview.class)
        .list();
  }

  @PostMapping
  @Transactional(timeout = 10)
  Journal.Receipt reviewRescue(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RescueCommand c) {
    var actor = access.require(jwt, tenant, c.siteId, true);
    if (!Fleet.validTime(c.startsAt)
        || !Fleet.validTime(c.endsAt)
        || !c.startsAt.isBefore(c.endsAt)
        || Duration.between(c.startsAt, c.endsAt).compareTo(Duration.ofDays(1)) > 0)
      throw new ResponseStatusException(BAD_REQUEST);
    return journal.run(
        tenant,
        actor,
        key,
        "RescueReviewed",
        c.reason,
        List.of(id, c),
        () -> {
          var tripId = trip(tenant, c.siteId, id, true);
          var revision = c.revision + 1;
          var review =
              db.sql(
                      """
        insert into rescue_review(tenant_id,site_id,report_id,revision,actor,decision,vehicle_id,driver_id,starts_at,ends_at,reason)
        values(?,?,?,?,?,?,?,?,?,?,?) returning id
        """)
                  .params(
                      tenant,
                      c.siteId,
                      id,
                      revision,
                      actor,
                      c.decision.name(),
                      c.vehicleId,
                      c.driverId,
                      c.startsAt.atOffset(ZoneOffset.UTC),
                      c.endsAt.atOffset(ZoneOffset.UTC),
                      c.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
        insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
        values(?,?,1,'RescueReviewed',current_setting('atlas.correlation_id')::uuid,?,
          jsonb_build_object('siteId',?::uuid,'tripId',?::uuid,'reportId',?::uuid,'revision',?::int,'decision',?::text))
        """)
              .params(tenant, review, key, c.siteId, tripId, id, revision, c.decision.name())
              .update();
          return new Journal.Change(
              review,
              null,
              Map.of(
                  "tripId",
                  tripId,
                  "reportId",
                  id,
                  "revision",
                  revision,
                  "decision",
                  c.decision,
                  "driverId",
                  c.driverId,
                  "vehicleId",
                  c.vehicleId));
        });
  }
}
