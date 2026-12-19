package com.atlas.transport;

import static org.springframework.http.HttpStatus.NOT_FOUND;

import com.atlas.audit.Journal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/transport/trips/{id}/schedule")
class TripSchedules {
  private final JdbcClient db;
  private final TransportAccess access;
  private final Journal journal;

  TripSchedules(JdbcClient db, TransportAccess access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record RetimeCommand(
      @NotNull UUID siteId,
      @Positive int tripVersion,
      @NotNull @Min(0) @Max(99) Integer revision,
      @Min(1) @Max(128) int seq,
      @Min(1) @Max(86400) int waitS,
      @NotBlank @Size(max = 200) String reason) {}

  record ScheduleRevision(
      UUID id,
      int revision,
      int tripVersion,
      int seq,
      int waitS,
      String reason,
      Instant approvedAt,
      Instant endsAt) {}

  private void checkSite(UUID tenant, UUID site, UUID trip, boolean lock) {
    if (db.sql(
            "select id from transport_trip where tenant_id=? and site_id=? and id=?"
                + (lock ? " for update" : ""))
        .params(tenant, site, trip)
        .query(UUID.class)
        .optional()
        .isEmpty()) throw new ResponseStatusException(NOT_FOUND);
  }

  @GetMapping
  @Transactional(readOnly = true, timeout = 8)
  List<ScheduleRevision> scheduleHistory(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId) {
    access.require(jwt, tenant, siteId, false);
    checkSite(tenant, siteId, id, false);
    return db.sql(
            """
        select a.id,a.revision,a.trip_version,a.seq,a.wait_s,a.reason,a.approved_at,
        t.ends_at+make_interval(secs=>sum(a.wait_s) over(order by a.revision)) ends_at
        from trip_retime a join transport_trip t on a.tenant_id=t.tenant_id and a.trip_id=t.id
        where a.tenant_id=? and a.trip_id=? order by a.revision desc
        """)
        .params(tenant, id)
        .query(ScheduleRevision.class)
        .list();
  }

  @PostMapping
  @Transactional(timeout = 10)
  Journal.Receipt approveSchedule(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RetimeCommand c) {
    var actor = access.require(jwt, tenant, c.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "TripScheduleApproved",
        c.reason,
        List.of(id, c),
        () -> {
          checkSite(tenant, c.siteId, id, true);
          int revision = c.revision + 1;
          var change =
              db.sql(
                      """
          insert into trip_retime(tenant_id,trip_id,revision,trip_version,seq,wait_s,actor,reason)
          values(?,?,?,?,?,?,?,?) returning id
          """)
                  .params(
                      tenant, id, revision, c.tripVersion, c.seq, c.waitS, actor, c.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
          insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
          values(?,?,1,'TripScheduleApproved',current_setting('atlas.correlation_id')::uuid,?,
           jsonb_build_object('siteId',?::uuid,'tripId',?::uuid,'revision',?::int,'seq',?::int,'waitS',?::int))
          """)
              .params(tenant, change, key, c.siteId, id, revision, c.seq, c.waitS)
              .update();
          return new Journal.Change(
              change,
              null,
              Map.of("tripId", id, "revision", revision, "seq", c.seq, "waitS", c.waitS));
        });
  }
}
