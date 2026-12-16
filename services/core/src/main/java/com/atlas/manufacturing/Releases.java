package com.atlas.manufacturing;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.inventory.ProductionStock;
import com.atlas.manufacturing.ShopCalendar.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/manufacturing/schedules/{id}")
class Releases {
  private final JdbcClient db;
  private final Factory factory;
  private final Schedules schedules;
  private final ProductionStock inventory;
  private final Journal journal;

  Releases(
      JdbcClient db,
      Factory factory,
      Schedules schedules,
      ProductionStock inventory,
      Journal journal) {
    this.db = db;
    this.factory = factory;
    this.schedules = schedules;
    this.inventory = inventory;
    this.journal = journal;
  }

  record ReleaseCommand(
      @NotNull UUID siteId,
      @NotNull @Pattern(regexp = "[0-9a-f]{64}") String inputHash,
      @Positive int revision,
      @NotBlank @Size(max = 200) String reason) {}

  record ReleaseState(boolean author, boolean approved, boolean applied) {}

  private ReleaseState status(UUID tenant, UUID site, UUID id, UUID actor) {
    return db.sql(
            """
  select r.actor=? as author, a.run_id is not null as approved,
  (exists(select from production_release p where p.tenant_id=r.tenant_id and p.run_id=r.id)
   or exists(select from factory_replan f where f.tenant_id=r.tenant_id and f.run_id=r.id and status='APPLIED')) as applied
  from schedule_run r left join schedule_approval a on a.tenant_id=r.tenant_id and a.run_id=r.id
  where r.tenant_id=? and r.site_id=? and r.id=?
  """)
        .params(actor, tenant, site, id)
        .query(ReleaseState.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping("/release")
  ReleaseState releaseStatus(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId) {
    return status(
        tenant, siteId, id, factory.authorize(jwt, tenant, siteId, Factory.Permission.READ));
  }

  @PostMapping("/approve")
  Journal.Receipt approveSchedule(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody ReleaseCommand r) {
    return decide(jwt, tenant, key, id, r, false);
  }

  @PostMapping("/release")
  Journal.Receipt releaseSchedule(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody ReleaseCommand r) {
    return decide(jwt, tenant, key, id, r, true);
  }

  private Journal.Receipt decide(
      Jwt jwt, UUID tenant, UUID key, UUID id, ReleaseCommand r, boolean apply) {
    var actor = factory.authorize(jwt, tenant, r.siteId, Factory.Permission.OPERATE);
    String event = apply ? "ProductionApplied" : "ProductionApproved";
    return journal.run(
        tenant,
        actor,
        key,
        event,
        r.reason,
        List.of(id, r),
        () -> {
          var zone = ZoneId.of(factory.zone(tenant, r.siteId, true));
          var before = status(tenant, r.siteId, id, actor);
          if (!apply && before.author)
            throw new ResponseStatusException(FORBIDDEN, "Outra pessoa deve aprovar o cronograma.");
          if (before.applied || before.approved != apply)
            throw new ResponseStatusException(CONFLICT);
          Schedules.ScheduleDetail detail;
          try {
            detail = schedules.scheduleDetail(jwt, tenant, r.siteId, id);
          } catch (JsonProcessingException ex) {
            throw new IllegalStateException(ex);
          }
          var job = detail.job();
          if (!"SUCCEEDED".equals(job.state())
              || !job.inputHash().equals(r.inputHash)
              || job.revision() != r.revision
              || !r.inputHash.equals(detail.proposal().inputHash()))
            throw new ResponseStatusException(CONFLICT);
          var ids = detail.input().orders().stream().map(Work::id).toList();
          boolean repair = job.repairId() != null;
          var orders = factory.orders(tenant, r.siteId, 0, ids, repair);
          if (!orders.equals(detail.orders()))
            throw new ResponseStatusException(CONFLICT, "Ordens alteradas.");
          var command =
              new Schedules.ScheduleCommand(
                  r.siteId, job.origin(), detail.input().horizon(), ids, r.reason);
          var current = schedules.calendar(tenant, zone, command, orders, repair);
          if (!current.equals(detail.input()))
            throw new ResponseStatusException(
                CONFLICT, "Calendário alterado. Recalcule a proposta.");
          ShopCalendar.verify(current, detail.proposal());
          var start =
              job.origin()
                  .plusSeconds(
                      detail.proposal().slots().stream().mapToInt(Slot::start).min().orElseThrow());
          if (!db.sql("select clock_timestamp() < ?")
              .param(start.atOffset(ZoneOffset.UTC))
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT, "A janela de início expirou.");
          if (apply && repair) moveBookings(tenant, key, detail, zone);
          else if (apply) commitOrders(tenant, key, detail, zone, r.reason);
          else
            db.sql(
                    "insert into schedule_approval(tenant_id,run_id,site_id,approver) values(?,?,?,?)")
                .params(tenant, id, r.siteId, actor)
                .update();
          signal(tenant, key, id, apply ? 4 : 3, event, r.siteId, id);
          return new Journal.Change(id, before, status(tenant, r.siteId, id, actor));
        });
  }

  private void signal(
      UUID tenant, UUID key, UUID id, int version, String event, UUID site, UUID run) {
    db.sql(
            """
  insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
  values(?,?,?,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'runId',?::uuid))
  """)
        .params(tenant, id, version, event, key, site, run)
        .update();
  }

  private record Part(UUID componentId, long required) {}

  private void commitOrders(
      UUID tenant, UUID key, Schedules.ScheduleDetail detail, ZoneId zone, String reason) {
    var job = detail.job();
    UUID site = job.siteId();
    var slots = new HashMap<UUID, Slot>();
    for (var s : detail.proposal().slots()) slots.put(s.operation(), s);
    List<ProductionStock.Need> needs = new ArrayList<>();
    for (var order : detail.orders()) {
      db.sql("insert into production_release(tenant_id,order_id,site_id,run_id) values(?,?,?,?)")
          .params(tenant, order.id(), site, job.id())
          .update();
      for (var step : order.steps()) {
        var slot = slots.get(step.id());
        var start = job.origin().plusSeconds(slot.start()).atOffset(ZoneOffset.UTC);
        var end = job.origin().plusSeconds(slot.end()).atOffset(ZoneOffset.UTC);
        db.sql(
                """
      insert into machine_booking(tenant_id,step_id,site_id,order_id,machine,starts_at,ends_at,setup_s)
      values(?,?,?,?,?,?,?,?)
      """)
            .params(tenant, step.id(), site, order.id(), slot.machine(), start, end, slot.setupS())
            .update();
      }
      var through =
          job.origin()
              .plusSeconds(slots.get(order.steps().getFirst().id()).start())
              .atZone(zone)
              .toLocalDate();
      var parts =
          db.sql(
                  """
    select c.component_id,((?::bigint*10000+b.yield_bps-1)/b.yield_bps)*c.quantity required
    from bom_version b join bom_component c on b.tenant_id=c.tenant_id and b.id=c.bom_id
    join product p on p.tenant_id=b.tenant_id and p.id=b.product_id
    where b.tenant_id=? and b.site_id=? and b.id=? and p.active for share of p
    """)
              .params(order.quantity(), tenant, site, order.bomId())
              .query(Part.class)
              .list();
      if (parts.isEmpty()) throw new ResponseStatusException(CONFLICT);
      for (var part : parts)
        needs.add(new ProductionStock.Need(order.id(), part.componentId, part.required, through));
      int changed =
          db.sql(
                  "update work_order set version=version+1,stage='RELEASED' where tenant_id=? and site_id=? and id=? and stage='DRAFT' and version=?")
              .params(tenant, site, order.id(), order.version())
              .update();
      if (changed != 1) throw new ResponseStatusException(CONFLICT);
      signal(tenant, key, order.id(), order.version() + 1, "WorkOrderReleased", site, job.id());
    }
    for (var hold : inventory.reserve(tenant, site, needs, reason))
      db.sql("insert into work_hold(tenant_id,movement_id,site_id,order_id) values(?,?,?,?)")
          .params(tenant, hold.movementId(), site, hold.orderId())
          .update();
  }

  private void moveBookings(UUID tenant, UUID key, Schedules.ScheduleDetail detail, ZoneId zone) {
    var job = detail.job();
    Map<UUID, Slot> slots = new HashMap<>();
    for (var slot : detail.proposal().slots()) slots.put(slot.operation(), slot);
    for (var order : detail.orders()) {
      var through =
          job.origin()
              .plusSeconds(slots.get(order.steps().getFirst().id()).start())
              .atZone(zone)
              .toLocalDate();
      if (db.sql(
              """
     select exists(select from work_hold h join stock_movement m on m.tenant_id=h.tenant_id and m.id=h.movement_id
      join stock s on s.tenant_id=m.tenant_id and s.id=m.stock_id
      join inventory_lot l on l.tenant_id=s.tenant_id and l.id=s.lot_id
      join product p on p.tenant_id=l.tenant_id and p.id=l.product_id
      where h.tenant_id=? and h.order_id=? and (not p.active or l.expires_on<? or s.reserved<m.reserved_delta))
     """)
          .params(tenant, order.id(), through)
          .query(Boolean.class)
          .single()) throw new ResponseStatusException(CONFLICT);
      for (var step : order.steps()) {
        var slot = slots.get(step.id());
        db.sql(
                """
      insert into booking_revision(tenant_id,run_id,site_id,step_id,prior_machine,prior_start,prior_end,prior_setup)
      select tenant_id,?,site_id,step_id,machine,starts_at,ends_at,setup_s from machine_booking
      where tenant_id=? and site_id=? and order_id=? and step_id=?
      """)
            .params(job.id(), tenant, job.siteId(), order.id(), step.id())
            .update();
        int updated =
            db.sql(
                    """
      update machine_booking set machine=?,starts_at=?,ends_at=?,setup_s=?
      where tenant_id=? and site_id=? and order_id=? and step_id=?
      """)
                .params(
                    slot.machine(),
                    job.origin().plusSeconds(slot.start()).atOffset(ZoneOffset.UTC),
                    job.origin().plusSeconds(slot.end()).atOffset(ZoneOffset.UTC),
                    slot.setupS(),
                    tenant,
                    job.siteId(),
                    order.id(),
                    step.id())
                .update();
        if (updated != 1) throw new ResponseStatusException(CONFLICT);
      }
      if (db.sql(
                  "update work_order set version=version+1 where tenant_id=? and site_id=? and id=? and stage='RELEASED' and version=?")
              .params(tenant, job.siteId(), order.id(), order.version())
              .update()
          != 1) throw new ResponseStatusException(CONFLICT);
      signal(
          tenant,
          key,
          order.id(),
          order.version() + 1,
          "WorkOrderRescheduled",
          job.siteId(),
          job.id());
    }
    if (db.sql(
                "update factory_replan set status='APPLIED' where tenant_id=? and site_id=? and run_id=? and status='PROPOSED'")
            .params(tenant, job.siteId(), job.id())
            .update()
        != 1) throw new ResponseStatusException(CONFLICT);
  }
}
