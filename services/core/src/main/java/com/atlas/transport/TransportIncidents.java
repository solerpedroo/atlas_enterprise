package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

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
@RequestMapping("/api/v1/transport/incidents")
class TransportIncidents {
  private final JdbcClient db;
  private final Journal journal;
  private final TransportAccess access;

  TransportIncidents(JdbcClient db, Journal journal, TransportAccess access) {
    this.db = db;
    this.journal = journal;
    this.access = access;
  }

  enum ReviewDecision {
    PROPOSE,
    APPROVE,
    REJECT
  }

  record RepairReview(
      @NotNull UUID siteId,
      @Min(0) @NotNull Integer revision,
      @NotNull ReviewDecision decision,
      @NotBlank @Pattern(regexp = "(OS|RET)-[A-Z0-9-]{4,57}") String evidence,
      @NotBlank @Size(max = 200) String reason) {}

  record TransportIncident(
      UUID id,
      UUID tripId,
      String vehicle,
      String driver,
      String state,
      String kind,
      String reason,
      Instant occurredAt,
      int revision,
      String decision,
      String evidence,
      String justification,
      Instant reviewedAt,
      UUID fieldReviewId,
      boolean ownReview,
      boolean recoveryCause,
      String blockedFrom,
      String blockedTo) {}

  @GetMapping
  @Transactional(readOnly = true, timeout = 8)
  List<TransportIncident> transportIncidents(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "false") boolean resolved,
      @RequestParam(defaultValue = "0") int page) {
    var actor = access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
      select r.id,t.id trip_id,v.code vehicle,d.code driver,t.state,r.kind,r.reason,r.occurred_at,
      coalesce(a.revision,0) revision,coalesce(a.decision,'OPEN') decision,a.evidence,a.reason justification,
      a.recorded_at reviewed_at,f.review_id field_review_id,coalesce(a.actor=?,false) own_review, c.report_id is not null recovery_cause,c.blocked_from,c.blocked_to
      from driver_report r join transport_trip t on t.tenant_id=r.tenant_id and t.id=r.trip_id
      join fleet_resource v on v.tenant_id=r.tenant_id and v.id=r.vehicle_id
      join fleet_resource d on d.tenant_id=r.tenant_id and d.id=r.driver_id
      left join rescue_cause c on c.tenant_id=r.tenant_id and c.report_id=r.id
      left join field_repair f on f.tenant_id=r.tenant_id and f.report_id=r.id
      left join lateral(select * from incident_review x where x.tenant_id=r.tenant_id and x.report_id=r.id
       order by revision desc limit 1) a on true
      where r.tenant_id=? and t.site_id=? and r.kind<>'CUSTODY' and (not exists(select from open_incident o where o.tenant_id=r.tenant_id and o.id=r.id))=?
      order by r.occurred_at desc,r.id limit 50 offset ?
      """)
        .params(actor, tenant, siteId, resolved, page * 50)
        .query(TransportIncident.class)
        .list();
  }

  @PostMapping("/{id}/reviews")
  @Transactional(timeout = 10)
  Journal.Receipt reviewRepair(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RepairReview c) {
    var actor = access.require(jwt, tenant, c.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "IncidentReviewed",
        c.reason,
        List.of(id, c),
        () -> {
          var trip =
              db.sql(
                      """
        select t.id from driver_report r join transport_trip t on t.tenant_id=r.tenant_id and t.id=r.trip_id
        where r.tenant_id=? and t.site_id=? and r.id=? and r.kind<>'CUSTODY' for update of t
        """)
                  .params(tenant, c.siteId, id)
                  .query(UUID.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (c.revision == Integer.MAX_VALUE) throw new ResponseStatusException(BAD_REQUEST);
          // The trigger validates the current revision, roles, vehicle and origin under lock.
          var result =
              db.sql(
                      """
          insert into incident_review(tenant_id,report_id,revision,actor,decision,evidence,reason)
          values(?,?,?,?,?,?,?) returning id
          """)
                  .params(
                      tenant,
                      id,
                      c.revision + 1,
                      actor,
                      c.decision.name(),
                      c.evidence,
                      c.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
          insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
          values(?,?,?,'IncidentReviewed',current_setting('atlas.correlation_id')::uuid,?,
           jsonb_build_object('siteId',?::uuid,'tripId',?::uuid,'reviewId',?::uuid,'decision',?::text))
          """)
              .params(tenant, id, c.revision + 2L, key, c.siteId, trip, result, c.decision.name())
              .update();
          return new Journal.Change(
              result,
              null,
              Map.of("reportId", id, "decision", c.decision, "revision", c.revision + 1));
        });
  }
}
