package com.atlas.port;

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
@RequestMapping("/api/v1/port/voyages")
class PortVoyages {
  private final JdbcClient db;
  private final PortAccess access;
  private final Journal journal;

  PortVoyages(JdbcClient db, PortAccess access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record VoyageSailCommand(
      @NotNull UUID siteId,
      @NotNull UUID callId,
      @NotNull UUID destinationSiteId,
      @NotBlank @Size(max = 200) String reason) {}

  record VoyageArriveCommand(
      @NotNull UUID siteId,
      @NotNull UUID callId,
      @Min(0) @Max(604800) int delayS,
      @NotBlank @Size(max = 200) String reason) {}

  record DestinationReleaseCommand(
      @NotNull UUID siteId,
      @NotNull UUID callId,
      @NotNull UUID containerId,
      @NotNull @Pattern(regexp = "POD-[A-Z0-9-]{4,60}") String proof,
      @NotBlank @Size(max = 200) String reason) {}

  record VoyageView(
      UUID callId,
      String callCode,
      String vessel,
      UUID originSiteId,
      String origin,
      UUID destinationSiteId,
      String destination,
      Instant sailedAt,
      Instant plannedEta,
      Instant arrivedAt,
      int delayS,
      String stage,
      int containers,
      int released) {}

  record SeaLane(UUID id, int durationS, long capacityKg) {}

  record SailRow(UUID id, UUID originSiteId, UUID laneId, Instant plannedEta) {}

  record ExportLink(UUID appointmentId, UUID loadId, UUID orderId) {}

  record Balance(boolean valid, boolean complete) {}

  @GetMapping
  @Transactional(readOnly = true, timeout = 5)
  List<VoyageView> voyages(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select b.call_id,c.code call_code,ve.code vessel,b.site_id origin_site_id,orig.code origin,
 coalesce(vs.destination_site_id,dest_hint.dest_id) destination_site_id,
 coalesce(ds.code,dest_hint.dest_code,'—') destination,
 vs.actual_at sailed_at,vs.planned_eta,va.actual_at arrived_at,coalesce(va.delay_s,0) delay_s,
 case when (select count(*) from quay_lift l where l.tenant_id=b.tenant_id and l.call_id=b.call_id)
           =(select count(*) from destination_release r where r.tenant_id=b.tenant_id and r.call_id=b.call_id)
           and va.id is not null then 'RELEASED'
      when va.id is not null then 'AT_DESTINATION'
      when vs.id is not null then 'IN_TRANSIT'
      else 'LOADING' end stage,
 (select count(*)::int from quay_lift l where l.tenant_id=b.tenant_id and l.call_id=b.call_id) containers,
 (select count(*)::int from destination_release r where r.tenant_id=b.tenant_id and r.call_id=b.call_id) released
 from quay_booking b join port_call c on c.tenant_id=b.tenant_id and c.id=b.call_id
 join port_asset ve on ve.tenant_id=b.tenant_id and ve.id=b.vessel_id
 join site orig on orig.tenant_id=b.tenant_id and orig.id=b.site_id
 left join voyage_event vs on vs.tenant_id=b.tenant_id and vs.call_id=b.call_id and vs.kind='SAIL'
 left join voyage_event va on va.tenant_id=b.tenant_id and va.call_id=b.call_id and va.kind='ARRIVE_DEST'
 left join site ds on ds.tenant_id=vs.tenant_id and ds.id=vs.destination_site_id
 left join lateral (
   select ea.destination dest_id,s.code dest_code from quay_lift ql
   join export_appointment ea on ea.tenant_id=ql.tenant_id and ea.container_id=ql.container_id and ea.state='SCHEDULED'
   join site s on s.tenant_id=ea.tenant_id and s.id=ea.destination
   where ql.tenant_id=b.tenant_id and ql.call_id=b.call_id limit 1
 ) dest_hint on true
 where b.tenant_id=? and (b.site_id=? or vs.destination_site_id=?)
 order by coalesce(vs.actual_at,b.starts_at) desc,b.call_id limit 50
 """)
        .params(tenant, siteId, siteId)
        .query(VoyageView.class)
        .list();
  }

  @PostMapping("/sail")
  @Transactional(timeout = 10)
  Journal.Receipt sail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody VoyageSailCommand cmd) {
    var actor = access.require(jwt, tenant, cmd.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "VoyageDeparted",
        cmd.reason,
        cmd,
        () -> {
          access.lockTerminal(tenant, cmd.siteId);
          if (!db.sql(
                  "select exists(select from quay_booking where tenant_id=? and site_id=? and call_id=?)")
              .params(tenant, cmd.siteId, cmd.callId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(NOT_FOUND);
          if (db.sql(
                  "select exists(select from voyage_event where tenant_id=? and call_id=? and kind='SAIL')")
              .params(tenant, cmd.callId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT);
          boolean allLoaded =
              db.sql(
                      """
 select count(*)>0 and count(*)=count(e.call_id)
 from quay_lift l left join quay_lift_execution e
 on e.tenant_id=l.tenant_id and e.call_id=l.call_id and e.seq=l.seq and e.stage='ON_VESSEL'
 where l.tenant_id=? and l.site_id=? and l.call_id=?
 """)
                  .params(tenant, cmd.siteId, cmd.callId)
                  .query(Boolean.class)
                  .single();
          if (!allLoaded) throw new ResponseStatusException(CONFLICT);
          long totalGrossG =
              db.sql(
                      """
 select coalesce(sum(c.gross_g),0)::bigint from quay_lift l join port_container c
 on c.tenant_id=l.tenant_id and c.id=l.container_id where l.tenant_id=? and l.call_id=?
 """)
                  .params(tenant, cmd.callId)
                  .query(Long.class)
                  .single();
          var lane =
              db.sql(
                      """
 select id,duration_s,capacity_kg from lane
 where tenant_id=? and source=? and destination=? and mode='SEA' and active
 order by id limit 1
 """)
                  .params(tenant, cmd.siteId, cmd.destinationSiteId)
                  .query(SeaLane.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(UNPROCESSABLE_ENTITY));
          if (totalGrossG > lane.capacityKg * 1000L)
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          Instant now = db.sql("select clock_timestamp()").query(Instant.class).single();
          Instant eta = now.plusSeconds(lane.durationS);
          var id =
              db.sql(
                      """
 insert into voyage_event(tenant_id,origin_site_id,destination_site_id,call_id,lane_id,kind,delay_s,planned_eta,actual_at,actor,reason)
 values(?,?,?,?,?,'SAIL',0,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      cmd.siteId,
                      cmd.destinationSiteId,
                      cmd.callId,
                      lane.id,
                      eta.atOffset(ZoneOffset.UTC),
                      now.atOffset(ZoneOffset.UTC),
                      actor,
                      cmd.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'VoyageDeparted',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'destinationSiteId',?::uuid,'callId',?::uuid,'plannedEta',?::text))
 """)
              .params(
                  tenant, id, key, cmd.siteId, cmd.destinationSiteId, cmd.callId, eta.toString())
              .update();
          return new Journal.Change(id, null, Map.of("id", id, "plannedEta", eta));
        });
  }

  @PostMapping("/arrive")
  @Transactional(timeout = 10)
  Journal.Receipt arrive(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody VoyageArriveCommand cmd) {
    var actor = access.require(jwt, tenant, cmd.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "VoyageArrived",
        cmd.reason,
        cmd,
        () -> {
          access.lockTerminal(tenant, cmd.siteId);
          var sailed =
              db.sql(
                      """
 select id,origin_site_id,lane_id,planned_eta from voyage_event
 where tenant_id=? and call_id=? and destination_site_id=? and kind='SAIL'
 """)
                  .params(tenant, cmd.callId, cmd.siteId)
                  .query(SailRow.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (db.sql(
                  "select exists(select from voyage_event where tenant_id=? and call_id=? and kind='ARRIVE_DEST')")
              .params(tenant, cmd.callId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT);
          Instant now = db.sql("select clock_timestamp()").query(Instant.class).single();
          var id =
              db.sql(
                      """
 insert into voyage_event(tenant_id,origin_site_id,destination_site_id,call_id,lane_id,kind,delay_s,planned_eta,actual_at,actor,reason)
 values(?,?,?,?,?,'ARRIVE_DEST',?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      sailed.originSiteId,
                      cmd.siteId,
                      cmd.callId,
                      sailed.laneId,
                      cmd.delayS,
                      sailed.plannedEta.atOffset(ZoneOffset.UTC),
                      now.atOffset(ZoneOffset.UTC),
                      actor,
                      cmd.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'VoyageArrived',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'callId',?::uuid,'delayS',?::int))
 """)
              .params(tenant, id, key, cmd.siteId, cmd.callId, cmd.delayS)
              .update();
          return new Journal.Change(id, null, new Journal.Receipt(id));
        });
  }

  @PostMapping("/release")
  @Transactional(timeout = 10)
  Journal.Receipt release(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody DestinationReleaseCommand cmd) {
    var actor = access.require(jwt, tenant, cmd.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "ContainerReleased",
        cmd.reason,
        cmd,
        () -> {
          access.lockTerminal(tenant, cmd.siteId);
          if (!db.sql(
                  """
 select exists(select from voyage_event v join quay_lift l on l.tenant_id=v.tenant_id and l.call_id=v.call_id
 where v.tenant_id=? and v.destination_site_id=? and v.call_id=? and v.kind='ARRIVE_DEST' and l.container_id=?)
 """)
              .params(tenant, cmd.siteId, cmd.callId, cmd.containerId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT);
          var link =
              db.sql(
                      """
 select distinct e.id appointment_id,e.load_id,h.order_id
 from export_appointment e join transport_load_unit u on u.tenant_id=e.tenant_id and u.load_id=e.load_id and u.released
 join handling_unit h on h.tenant_id=u.tenant_id and h.id=u.unit_id
 where e.tenant_id=? and e.container_id=? and e.state='SCHEDULED'
 """)
                  .params(tenant, cmd.containerId)
                  .query(ExportLink.class)
                  .list();
          UUID appointmentId = link.isEmpty() ? null : link.getFirst().appointmentId;
          var releaseId =
              db.sql(
                      """
 insert into destination_release(tenant_id,destination_site_id,call_id,container_id,appointment_id,proof,actor,reason)
 values(?,?,?,?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      cmd.siteId,
                      cmd.callId,
                      cmd.containerId,
                      appointmentId,
                      cmd.proof,
                      actor,
                      cmd.reason.trim())
                  .query(UUID.class)
                  .single();
          if (appointmentId != null) {
            UUID loadId = link.getFirst().loadId;
            db.sql(
                    """
 insert into delivery_unit(tenant_id,unit_id,release_id)
 select tenant_id,unit_id,? from transport_load_unit where tenant_id=? and load_id=? and released
 """)
                .params(releaseId, tenant, loadId)
                .update();
            for (var item : link) {
              var partial =
                  db.sql(
                          "select partial from sales_order where tenant_id=? and id=? and stage in ('FULFILLING','PARTIALLY_DELIVERED') for update")
                      .params(tenant, item.orderId)
                      .query(Boolean.class)
                      .optional()
                      .orElseThrow(() -> new ResponseStatusException(CONFLICT));
              var bal =
                  db.sql(
                          """
 select bool_and(coalesce(d.delivered,0)<=l.quantity) valid,bool_and(coalesce(d.delivered,0)=l.quantity) complete
 from order_line l left join delivered_line d on l.tenant_id=d.tenant_id and l.id=d.order_line_id
 where l.tenant_id=? and l.order_id=?
 """)
                      .params(tenant, item.orderId)
                      .query(Balance.class)
                      .single();
              if (!bal.valid || (!partial && !bal.complete))
                throw new ResponseStatusException(CONFLICT);
              String stage = bal.complete ? "DELIVERED" : "PARTIALLY_DELIVERED";
              db.sql(
                      """
 with changed as (update sales_order set stage=?,version=version+1 where tenant_id=? and id=? returning *)
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 select tenant_id,id,version,?,current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',site_id,'releaseId',?::uuid,'callId',?::uuid,'stage',stage) from changed
 """)
                  .params(
                      stage,
                      tenant,
                      item.orderId,
                      bal.complete ? "OrderDelivered" : "OrderPartiallyDelivered",
                      releaseId,
                      releaseId,
                      cmd.callId)
                  .update();
            }
          }
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'ContainerReleased',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'callId',?::uuid,'containerId',?::uuid,'stage','RELEASED'))
 """)
              .params(tenant, releaseId, key, cmd.siteId, cmd.callId, cmd.containerId)
              .update();
          return new Journal.Change(releaseId, null, new Journal.Receipt(releaseId));
        });
  }
}
