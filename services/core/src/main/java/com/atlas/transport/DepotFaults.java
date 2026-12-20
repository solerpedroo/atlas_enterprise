package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.transport.TransportIncidents.RepairReview;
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
@RequestMapping("/api/v1/transport/depot-faults")
class DepotFaults {
  private final JdbcClient db;
  private final Journal journal;
  private final TransportAccess access;

  DepotFaults(JdbcClient db, Journal journal, TransportAccess access) {
    this.db = db;
    this.journal = journal;
    this.access = access;
  }

  record ReportDepotFault(
      @NotNull UUID siteId,
      @NotNull UUID tripId,
      @Positive int version,
      @AssertTrue boolean atBase,
      @NotBlank @Size(max = 200) String reason) {}

  record AffectedTrip(
      UUID faultId,
      UUID tripId,
      String vehicle,
      String driver,
      Instant startsAt,
      String priorState,
      int packages,
      String reason,
      Instant occurredAt,
      int revision,
      String decision,
      String evidence,
      String justification,
      boolean ownReview,
      UUID replacementId,
      String substitute,
      String replacementState,
      boolean ownProposal,
      UUID successorFaultId) {}

  record Fault(UUID id, UUID vehicleId) {}

  @GetMapping
  @Transactional(readOnly = true, timeout = 8)
  List<AffectedTrip> depotFaults(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "false") boolean resolved,
      @RequestParam(defaultValue = "0") int page) {
    var actor = access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
 select f.id fault_id,t.id trip_id,v.code vehicle,d.code driver,t.starts_at,i.prior_state,
 (select count(*)::int from transport_load_unit u where u.tenant_id=t.tenant_id and u.load_id=t.load_id) packages,
 f.reason,f.occurred_at,coalesce(r.revision,0) revision,coalesce(r.decision,'OPEN') decision,
 r.evidence,r.reason justification,coalesce(r.actor=:actor,false) own_review,
 x.id replacement_id,x.code substitute,x.state replacement_state,coalesce(x.actor=:actor,false) own_proposal,successor.fault_id successor_fault_id
 from depot_fault f join depot_impact i on i.tenant_id=f.tenant_id and i.fault_id=f.id
 join transport_trip t on t.tenant_id=i.tenant_id and t.id=i.trip_id
 join fleet_resource v on v.tenant_id=t.tenant_id and v.id=t.vehicle_id
 join fleet_resource d on d.tenant_id=t.tenant_id and d.id=t.driver_id
 left join lateral(select * from depot_repair a where a.tenant_id=f.tenant_id and a.fault_id=f.id order by a.revision desc limit 1) r on true
 left join lateral(
  select q.id,q.state,z.code,p.actor from depot_proposal p join transport_trip q on q.tenant_id=p.tenant_id and q.id=p.trip_id
  join fleet_resource z on z.tenant_id=q.tenant_id and z.id=q.vehicle_id
  where p.tenant_id=i.tenant_id and p.original_id=i.trip_id order by q.created_at desc,q.id limit 1
 ) x on true
 left join depot_impact successor on successor.tenant_id=i.tenant_id and successor.trip_id=x.id
 where f.tenant_id=:tenant and f.site_id=:site and
 coalesce(r.decision='APPROVE' and (successor.fault_id is not null or
 x.state in ('APPROVED','DISPATCHED','IN_TRANSIT','COMPLETED','FAILED')),false)=:resolved
 order by f.occurred_at desc,f.id,i.trip_id limit 50 offset :skip
 """)
        .param("actor", actor)
        .param("tenant", tenant)
        .param("site", siteId)
        .param("resolved", resolved)
        .param("skip", page * 50)
        .query(AffectedTrip.class)
        .list();
  }

  @PostMapping
  @Transactional(timeout = 15)
  Journal.Receipt reportDepotFault(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody ReportDepotFault c) {
    var actor = access.require(jwt, tenant, c.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "DepotFaultReported",
        c.reason,
        c,
        () -> {
          var fault =
              db.sql(
                      """
 insert into depot_fault(tenant_id,site_id,vehicle_id,source_trip,source_version,actor,reason)
 select tenant_id,site_id,vehicle_id,id,?,?,? from transport_trip where tenant_id=? and site_id=? and id=?
 returning id,vehicle_id
 """)
                  .params(c.version, actor, c.reason.trim(), tenant, c.siteId, c.tripId)
                  .query(Fault.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          var count =
              db.sql("select count(*) from depot_impact where tenant_id=? and fault_id=?")
                  .params(tenant, fault.id)
                  .query(Integer.class)
                  .single();
          if (count < 1) throw new ResponseStatusException(CONFLICT);
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'DepotFaultReported',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'vehicleId',?::uuid,'affected',?::int))
 """)
              .params(tenant, fault.id, key, c.siteId, fault.vehicleId, count)
              .update();
          return new Journal.Change(
              fault.id, null, Map.of("vehicleId", fault.vehicleId, "affected", count));
        });
  }

  @PostMapping("/{id}/reviews")
  @Transactional(timeout = 10)
  Journal.Receipt reviewDepotRepair(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RepairReview c) {
    var actor = access.require(jwt, tenant, c.siteId(), true);
    if (!c.evidence().startsWith("OS-") || c.revision() == Integer.MAX_VALUE)
      throw new ResponseStatusException(BAD_REQUEST);
    return journal.run(
        tenant,
        actor,
        key,
        "DepotRepairReviewed",
        c.reason(),
        List.of(id, c),
        () -> {
          int revision = c.revision() + 1;
          var review =
              db.sql(
                      """
 insert into depot_repair(tenant_id,fault_id,actor,revision,decision,evidence,reason)
 select tenant_id,id,?,?,?,?,? from depot_fault where tenant_id=? and site_id=? and id=? returning id
 """)
                  .params(
                      actor,
                      revision,
                      c.decision().name(),
                      c.evidence(),
                      c.reason().trim(),
                      tenant,
                      c.siteId(),
                      id)
                  .query(UUID.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,?,'DepotRepairReviewed',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'reviewId',?::uuid,'decision',?::text))
 """)
              .params(tenant, id, revision + 1L, key, c.siteId(), review, c.decision().name())
              .update();
          return new Journal.Change(
              review, null, Map.of("faultId", id, "decision", c.decision(), "revision", revision));
        });
  }
}
