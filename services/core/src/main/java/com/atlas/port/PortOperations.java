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
@RequestMapping("/api/v1/port/operations")
class PortOperations {
  private final JdbcClient db;
  private final PortAccess access;
  private final Journal journal;

  PortOperations(JdbcClient db, PortAccess access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record PortLiftCommand(
      @NotNull UUID siteId,
      @NotNull UUID callId,
      @NotNull UUID containerId,
      @NotBlank @Size(max = 200) String reason) {}

  record LiftPlanRow(
      UUID callId,
      int seq,
      UUID containerId,
      String container,
      UUID berthId,
      String berth,
      UUID craneId,
      String crane,
      UUID vesselId,
      String vessel,
      String stage,
      Instant atBerthAt,
      Instant onVesselAt) {}

  record LiftTarget(
      int seq, UUID berthId, UUID craneId, UUID vesselId, boolean atBerth, boolean onVessel) {}

  record SlotPlaced(UUID blockId, int bay, int rowNo, int tier, Instant placedAt) {}

  record Tariff(int version, long handlingCents, long storageDayCents, long waitHourCents) {}

  private void lockQuay(UUID tenant, UUID site) {
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("yard:" + tenant + ":" + site)
        .query((rs, i) -> true)
        .single();
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("quay-exec:" + tenant + ":" + site)
        .query((rs, i) -> true)
        .single();
    access.lockTerminal(tenant, site);
  }

  private Tariff currentTariff(UUID tenant, UUID site) {
    return db.sql(
            """
 select version,handling_cents,storage_day_cents,wait_hour_cents from port_tariff
 where tenant_id=? and site_id=? order by version desc limit 1
 """)
        .params(tenant, site)
        .query(Tariff.class)
        .optional()
        .orElse(new Tariff(1, 15000, 5000, 8000));
  }

  @GetMapping("/lifts")
  @Transactional(readOnly = true, timeout = 5)
  List<LiftPlanRow> lifts(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(required = false) UUID callId) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select l.call_id,l.seq,l.container_id,c.code container,b.berth_id,be.code berth,
 b.crane_id,cr.code crane,b.vessel_id,ve.code vessel,cc.stage,
 eb.occurred_at at_berth_at,ev.occurred_at on_vessel_at
 from quay_lift l join quay_booking b on b.tenant_id=l.tenant_id and b.call_id=l.call_id
 join port_container c on c.tenant_id=l.tenant_id and c.id=l.container_id
 join port_asset be on be.tenant_id=b.tenant_id and be.id=b.berth_id
 join port_asset cr on cr.tenant_id=b.tenant_id and cr.id=b.crane_id
 join port_asset ve on ve.tenant_id=b.tenant_id and ve.id=b.vessel_id
 join container_custody cc on cc.tenant_id=c.tenant_id and cc.container_id=c.id
 left join quay_lift_execution eb on eb.tenant_id=l.tenant_id and eb.call_id=l.call_id and eb.seq=l.seq and eb.stage='AT_BERTH'
 left join quay_lift_execution ev on ev.tenant_id=l.tenant_id and ev.call_id=l.call_id and ev.seq=l.seq and ev.stage='ON_VESSEL'
 where l.tenant_id=? and l.site_id=? and (?::uuid is null or l.call_id=?)
 order by b.starts_at,l.call_id,l.seq
 """)
        .params(tenant, siteId, callId, callId)
        .query(LiftPlanRow.class)
        .list();
  }

  @PostMapping("/to-berth")
  @Transactional(timeout = 10)
  Journal.Receipt toBerth(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody PortLiftCommand cmd) {
    var actor = access.require(jwt, tenant, cmd.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "ContainerMoved",
        cmd.reason,
        cmd,
        () -> {
          lockQuay(tenant, cmd.siteId);
          var lift =
              db.sql(
                      """
 select l.seq,b.berth_id,b.crane_id,b.vessel_id,
 exists(select from quay_lift_execution e where e.tenant_id=l.tenant_id and e.call_id=l.call_id and e.seq=l.seq and e.stage='AT_BERTH') at_berth,
 exists(select from quay_lift_execution e where e.tenant_id=l.tenant_id and e.call_id=l.call_id and e.seq=l.seq and e.stage='ON_VESSEL') on_vessel
 from quay_lift l join quay_booking b on b.tenant_id=l.tenant_id and b.call_id=l.call_id
 where l.tenant_id=? and l.site_id=? and l.call_id=? and l.container_id=?
 """)
                  .params(tenant, cmd.siteId, cmd.callId, cmd.containerId)
                  .query(LiftTarget.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (lift.atBerth || lift.onVessel) throw new ResponseStatusException(CONFLICT);
          if (lift.seq > 1
              && !db.sql(
                      """
 select exists(select from quay_lift_execution where tenant_id=? and call_id=? and seq=? and stage='ON_VESSEL')
 """)
                  .params(tenant, cmd.callId, lift.seq - 1)
                  .query(Boolean.class)
                  .single()) throw new ResponseStatusException(CONFLICT);
          if (db.sql(
                  """
 select exists(select from quay_lift_execution e where e.tenant_id=? and e.site_id=? and e.crane_id=? and e.stage='AT_BERTH'
 and not exists(select from quay_lift_execution v where v.tenant_id=e.tenant_id and v.call_id=e.call_id and v.seq=e.seq and v.stage='ON_VESSEL'))
 """)
              .params(tenant, cmd.siteId, lift.craneId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT);
          var slot =
              db.sql(
                      """
 select block_id,bay,row_no,tier,placed_at from yard_slot
 where tenant_id=? and site_id=? and container_id=?
 """)
                  .params(tenant, cmd.siteId, cmd.containerId)
                  .query(SlotPlaced.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(CONFLICT));
          // DELETE triggers guard_yard_slot_remove, rejecting if another container sits above.
          db.sql("delete from yard_slot where tenant_id=? and site_id=? and container_id=?")
              .params(tenant, cmd.siteId, cmd.containerId)
              .update();
          var moveId =
              db.sql(
                      """
 insert into terminal_move(tenant_id,site_id,container_id,kind,from_stage,to_stage,
 from_block_id,from_bay,from_row,from_tier,call_id,berth_id,crane_id,actor,reason)
 values(?,?,?,'TO_BERTH','IN_YARD','AT_BERTH',?,?,?,?,?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      cmd.siteId,
                      cmd.containerId,
                      slot.blockId,
                      slot.bay,
                      slot.rowNo,
                      slot.tier,
                      cmd.callId,
                      lift.berthId,
                      lift.craneId,
                      actor,
                      cmd.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
 insert into quay_lift_execution(tenant_id,site_id,call_id,seq,stage,container_id,berth_id,crane_id,vessel_id,move_id,actor)
 values(?,?,?,?,'AT_BERTH',?,?,?,?,?,?)
 """)
              .params(
                  tenant,
                  cmd.siteId,
                  cmd.callId,
                  lift.seq,
                  cmd.containerId,
                  lift.berthId,
                  lift.craneId,
                  lift.vesselId,
                  moveId,
                  actor)
              .update();
          var tariff = currentTariff(tenant, cmd.siteId);
          long secs = Math.max(0, Duration.between(slot.placedAt, Instant.now()).getSeconds());
          int days = Math.max(1, (int) ((secs + 86399) / 86400));
          db.sql(
                  """
 insert into port_charge(tenant_id,site_id,container_id,call_id,move_id,category,tariff_version,quantity,unit_cents,amount_cents,note,actor)
 values(?,?,?,?,?,'STORAGE',?,?,?,?,?,?)
 """)
              .params(
                  tenant,
                  cmd.siteId,
                  cmd.containerId,
                  cmd.callId,
                  moveId,
                  tariff.version,
                  days,
                  tariff.storageDayCents,
                  days * tariff.storageDayCents,
                  "Armazenagem no pátio antes do embarque",
                  actor)
              .update();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'ContainerMoved',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'containerId',?::uuid,'kind','TO_BERTH','stage','AT_BERTH','callId',?::uuid))
 """)
              .params(tenant, moveId, key, cmd.siteId, cmd.containerId, cmd.callId)
              .update();
          return new Journal.Change(moveId, null, new Journal.Receipt(moveId));
        });
  }

  @PostMapping("/load-vessel")
  @Transactional(timeout = 10)
  Journal.Receipt loadVessel(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody PortLiftCommand cmd) {
    var actor = access.require(jwt, tenant, cmd.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "VesselLoaded",
        cmd.reason,
        cmd,
        () -> {
          lockQuay(tenant, cmd.siteId);
          var lift =
              db.sql(
                      """
 select l.seq,b.berth_id,b.crane_id,b.vessel_id,
 exists(select from quay_lift_execution e where e.tenant_id=l.tenant_id and e.call_id=l.call_id and e.seq=l.seq and e.stage='AT_BERTH') at_berth,
 exists(select from quay_lift_execution e where e.tenant_id=l.tenant_id and e.call_id=l.call_id and e.seq=l.seq and e.stage='ON_VESSEL') on_vessel
 from quay_lift l join quay_booking b on b.tenant_id=l.tenant_id and b.call_id=l.call_id
 where l.tenant_id=? and l.site_id=? and l.call_id=? and l.container_id=?
 """)
                  .params(tenant, cmd.siteId, cmd.callId, cmd.containerId)
                  .query(LiftTarget.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (!lift.atBerth || lift.onVessel) throw new ResponseStatusException(CONFLICT);
          if (db.sql("select exists(select from yard_slot where tenant_id=? and container_id=?)")
              .params(tenant, cmd.containerId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT);
          var moveId =
              db.sql(
                      """
 insert into terminal_move(tenant_id,site_id,container_id,kind,from_stage,to_stage,
 call_id,berth_id,crane_id,actor,reason)
 values(?,?,?,'LOAD_VESSEL','AT_BERTH','ON_VESSEL',?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      cmd.siteId,
                      cmd.containerId,
                      cmd.callId,
                      lift.berthId,
                      lift.craneId,
                      actor,
                      cmd.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
 insert into quay_lift_execution(tenant_id,site_id,call_id,seq,stage,container_id,berth_id,crane_id,vessel_id,move_id,actor)
 values(?,?,?,?,'ON_VESSEL',?,?,?,?,?,?)
 """)
              .params(
                  tenant,
                  cmd.siteId,
                  cmd.callId,
                  lift.seq,
                  cmd.containerId,
                  lift.berthId,
                  lift.craneId,
                  lift.vesselId,
                  moveId,
                  actor)
              .update();
          var tariff = currentTariff(tenant, cmd.siteId);
          db.sql(
                  """
 insert into port_charge(tenant_id,site_id,container_id,call_id,move_id,category,tariff_version,quantity,unit_cents,amount_cents,note,actor)
 values(?,?,?,?,?,'HANDLING',?,1,?,?,?,?)
 """)
              .params(
                  tenant,
                  cmd.siteId,
                  cmd.containerId,
                  cmd.callId,
                  moveId,
                  tariff.version,
                  tariff.handlingCents,
                  tariff.handlingCents,
                  "Içamento de embarque no navio",
                  actor)
              .update();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'VesselLoaded',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'containerId',?::uuid,'callId',?::uuid,'berthId',?::uuid,'craneId',?::uuid,'stage','ON_VESSEL'))
 """)
              .params(
                  tenant,
                  moveId,
                  key,
                  cmd.siteId,
                  cmd.containerId,
                  cmd.callId,
                  lift.berthId,
                  lift.craneId)
              .update();
          return new Journal.Change(moveId, null, new Journal.Receipt(moveId));
        });
  }
}
