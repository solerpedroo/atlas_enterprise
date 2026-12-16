package com.atlas.manufacturing;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.inventory.ProductionStock;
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
@RequestMapping("/api/v1/manufacturing/orders/{id}")
class Execution {
  private final JdbcClient db;
  private final Factory factory;
  private final ProductionStock inventory;
  private final Journal journal;
  private final ProductionMetrics metrics;

  Execution(
      JdbcClient db,
      Factory factory,
      ProductionStock inventory,
      Journal journal,
      ProductionMetrics metrics) {
    this.metrics = metrics;
    this.db = db;
    this.factory = factory;
    this.inventory = inventory;
    this.journal = journal;
  }

  enum Action {
    START,
    PAUSE,
    RESUME,
    FINISH,
    CANCEL
  }

  record ReportStep(
      @NotNull UUID siteId,
      @Positive int version,
      @NotNull Action action,
      UUID stepId,
      @NotBlank @Size(max = 200) String reason) {}

  record CloseOrder(
      @NotNull UUID siteId,
      @Positive int version,
      @NotNull @Min(0) @Max(1000000) Integer good,
      @NotNull @Min(0) @Max(1000000) Integer scrap,
      @NotNull @Min(0) @Max(1000000000000L) Long conversionCents,
      UUID locationId,
      @Pattern(regexp = "[A-Z0-9_-]{1,64}") String lot,
      LocalDate expiresOn,
      @NotBlank @Size(max = 200) String reason) {}

  record InspectOrder(
      @NotNull UUID siteId,
      @Positive int version,
      @NotNull Boolean passed,
      @NotBlank @Size(max = 200) String reason) {}

  record WorkState(
      String code,
      String stage,
      int version,
      int quantity,
      UUID productId,
      String sku,
      int bomVersion) {}

  record Task(
      UUID id,
      int position,
      String center,
      String machine,
      Instant startsAt,
      Instant endsAt,
      Instant startedAt,
      Instant pausedAt,
      long pausedMs,
      Instant finishedAt) {}

  record SourceLot(
      UUID stockId, String sku, String lot, long quantity, UUID consumeId, Long unitCents) {}

  record ProductionBatch(
      UUID stockId,
      String lot,
      int good,
      int scrap,
      long materialCents,
      long conversionCents,
      String verdict,
      UUID incidentId,
      String reason) {}

  record WorkDetail(
      WorkState order,
      List<Task> tasks,
      List<SourceLot> inputs,
      ProductionBatch output,
      ProductionMetrics.Indicators indicators,
      List<QualityStep> qualityHistory) {}

  private WorkState state(UUID tenant, UUID site, UUID id) {
    return db.sql(
            """
   select w.code,w.stage,w.version,w.quantity,b.product_id,p.sku,b.version bom_version
   from work_order w join bom_version b on b.tenant_id=w.tenant_id and b.id=w.bom_id
   join product p on p.tenant_id=b.tenant_id and p.id=b.product_id
   where w.tenant_id=? and w.site_id=? and w.id=?
   """)
        .params(tenant, site, id)
        .query(WorkState.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  private List<Task> tasks(UUID tenant, UUID id) {
    return db.sql(
            """
  select s.id,s.position,s.center,b.machine,b.starts_at,b.ends_at,e.started_at,e.paused_at,coalesce(e.paused_ms,0) paused_ms,e.finished_at
  from work_step s left join machine_booking b on b.tenant_id=s.tenant_id and b.step_id=s.id
  left join operation_execution e on e.tenant_id=s.tenant_id and e.step_id=s.id
  where s.tenant_id=? and s.order_id=? order by s.position
  """)
        .params(tenant, id)
        .query(Task.class)
        .list();
  }

  private ProductionBatch batch(UUID tenant, UUID id) {
    return db.sql(
            """
   select o.stock_id,l.code lot,o.good,o.scrap,o.material_cents,o.conversion_cents,
    case when o.good=0 then 'SCRAPPED' else coalesce(i.verdict,'PENDING') end verdict,q.id incident_id,i.reason
   from production_output o left join production_inspection i using(tenant_id,order_id)
   left join quality_incident q using(tenant_id,order_id)
   left join stock s on s.tenant_id=o.tenant_id and s.id=o.stock_id
   left join inventory_lot l on l.tenant_id=s.tenant_id and l.id=s.lot_id
   where o.tenant_id=? and o.order_id=?
   """)
        .params(tenant, id)
        .query(ProductionBatch.class)
        .optional()
        .orElse(null);
  }

  @GetMapping
  @org.springframework.transaction.annotation.Transactional(
      readOnly = true,
      isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
  public WorkDetail execution(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId) {
    factory.authorize(jwt, tenant, siteId, Factory.Permission.READ);
    var order = state(tenant, siteId, id);
    var inputs =
        db.sql(
                """
   select m.stock_id,p.sku,l.code lot,m.reserved_delta quantity,u.consume_id,u.unit_cents
   from work_hold h join stock_movement m on m.tenant_id=h.tenant_id and m.id=h.movement_id
   join stock s on s.tenant_id=m.tenant_id and s.id=m.stock_id
   join inventory_lot l on l.tenant_id=s.tenant_id and l.id=s.lot_id
   join product p on p.tenant_id=l.tenant_id and p.id=l.product_id
   left join production_input u on u.tenant_id=h.tenant_id and u.hold_id=h.movement_id
   where h.tenant_id=? and h.order_id=? order by p.sku,l.code,s.id
   """)
            .params(tenant, id)
            .query(SourceLot.class)
            .list();
    var output = batch(tenant, id);
    return new WorkDetail(
        order,
        tasks(tenant, id),
        inputs,
        output,
        output == null ? null : metrics.measure(tenant, siteId, id, order.quantity, output),
        output != null && output.incidentId != null ? history(tenant, id) : List.of());
  }

  private static void check(boolean ok) {
    if (!ok)
      throw new ResponseStatusException(
          CONFLICT, "Etapa, calendário ou versão incompatível com a ordem.");
  }

  private WorkState current(UUID tenant, UUID site, UUID id, int version) {
    factory.zone(tenant, site, true);
    var order = state(tenant, site, id);
    check(order.version == version);
    return order;
  }

  private Journal.Change change(
      UUID tenant,
      UUID site,
      UUID id,
      UUID key,
      WorkState before,
      String stage,
      String event,
      UUID step) {
    check(
        db.sql(
                    "update work_order set stage=?,version=version+1 where tenant_id=? and id=? and version=?")
                .params(stage, tenant, id, before.version)
                .update()
            == 1);
    db.sql(
            """
   insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
   values(?,?,?,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'stage',?::text,'stepId',?::uuid))
   """)
        .params(tenant, id, before.version + 1, event, key, site, stage, step)
        .update();
    return new Journal.Change(id, before, state(tenant, site, id));
  }

  @PostMapping("/report")
  Journal.Receipt reportOperation(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody ReportStep r) {
    var actor = factory.authorize(jwt, tenant, r.siteId, Factory.Permission.OPERATE);
    return journal.run(
        tenant,
        actor,
        key,
        "OperationReported",
        r.reason,
        List.of(id, r),
        () -> {
          var order = current(tenant, r.siteId, id, r.version);
          if (r.action == Action.CANCEL) {
            check(r.stepId == null && Set.of("DRAFT", "RELEASED").contains(order.stage));
            if (order.stage.equals("RELEASED"))
              inventory.settle(tenant, r.siteId, id, false, r.reason);
            return change(
                tenant, r.siteId, id, key, order, "CANCELLED", "WorkOrderCancelled", null);
          }
          check(Set.of("RELEASED", "IN_PROGRESS", "PAUSED").contains(order.stage));
          var task =
              tasks(tenant, id).stream()
                  .filter(t -> t.finishedAt == null)
                  .findFirst()
                  .orElseThrow(() -> new ResponseStatusException(CONFLICT));
          check(task.id.equals(r.stepId) && task.machine != null);
          if (r.action == Action.START || r.action == Action.RESUME)
            check(available(tenant, r.siteId, task));
          if (r.action == Action.START)
            check(
                db.sql("select capacity>=? from machine where tenant_id=? and site_id=? and code=?")
                    .params(order.quantity, tenant, r.siteId, task.machine)
                    .query(Boolean.class)
                    .single());
          String event;
          String stage = "IN_PROGRESS";
          switch (r.action) {
            case START -> {
              check(
                  task.startedAt == null
                      && order.stage.equals(task.position == 1 ? "RELEASED" : "IN_PROGRESS"));
              db.sql(
                      "insert into operation_execution(tenant_id,step_id,site_id,machine) values(?,?,?,?)")
                  .params(tenant, task.id, r.siteId, task.machine)
                  .update();
              if (task.position == 1) inventory.settle(tenant, r.siteId, id, true, r.reason);
              event = "OperationStarted";
            }
            case PAUSE -> {
              check(
                  task.startedAt != null
                      && task.pausedAt == null
                      && order.stage.equals("IN_PROGRESS"));
              db.sql(
                      "update operation_execution set paused_at=clock_timestamp() where tenant_id=? and step_id=?")
                  .params(tenant, task.id)
                  .update();
              stage = "PAUSED";
              event = "OperationPaused";
            }
            case RESUME -> {
              check(task.pausedAt != null && order.stage.equals("PAUSED"));
              db.sql(
                      "update operation_execution set paused_ms=paused_ms+floor(extract(epoch from clock_timestamp()-paused_at)*1000)::bigint,paused_at=null where tenant_id=? and step_id=?")
                  .params(tenant, task.id)
                  .update();
              event = "OperationResumed";
            }
            case FINISH -> {
              check(
                  task.startedAt != null
                      && task.pausedAt == null
                      && order.stage.equals("IN_PROGRESS"));
              check(
                  !db.sql(
                          "select exists(select from machine_stop where tenant_id=? and site_id=? and machine=? and starts_at<=now() and ends_at>now())")
                      .params(tenant, r.siteId, task.machine)
                      .query(Boolean.class)
                      .single());
              db.sql(
                      "update operation_execution set finished_at=clock_timestamp() where tenant_id=? and step_id=?")
                  .params(tenant, task.id)
                  .update();
              event = "OperationFinished";
            }
            default -> throw new ResponseStatusException(CONFLICT);
          }
          return change(tenant, r.siteId, id, key, order, stage, event, task.id);
        });
  }

  private boolean available(UUID tenant, UUID site, Task t) {
    return db.sql(
            """
   with c as (select clock_timestamp() as instant),local_clock as (
    select c.instant,c.instant at time zone w.zone as local_time from site w cross join c where w.tenant_id=? and w.id=?)
   select exists(select from machine_shift s cross join local_clock c where s.tenant_id=? and s.site_id=? and s.machine=?
    and extract(isodow from c.local_time)=s.weekday and extract(epoch from c.local_time::time)/60>=s.start_min
    and extract(epoch from c.local_time::time)/60<s.end_min and c.instant>=?
    and not exists(select from factory_calendar b where b.tenant_id=s.tenant_id and b.site_id=s.site_id and b.machine=s.machine
     and (b.kind<>'BOOKING' or b.id<>?) and b.starts_at<=c.instant and b.ends_at>c.instant))
   """)
        .params(tenant, site, tenant, site, t.machine, t.startsAt.atOffset(ZoneOffset.UTC), t.id)
        .query(Boolean.class)
        .single();
  }

  @PostMapping("/close")
  Journal.Receipt closeWork(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody CloseOrder r) {
    var actor = factory.authorize(jwt, tenant, r.siteId, Factory.Permission.OPERATE);
    return journal.run(
        tenant,
        actor,
        key,
        "ProductionClosed",
        r.reason,
        List.of(id, r),
        () -> {
          var order = current(tenant, r.siteId, id, r.version);
          check(
              order.stage.equals("IN_PROGRESS")
                  && tasks(tenant, id).stream().allMatch(t -> t.finishedAt != null));
          if (r.good + r.scrap != order.quantity
              || (r.good > 0
                  ? (r.locationId == null || r.lot == null)
                  : (r.locationId != null || r.lot != null || r.expiresOn != null)))
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          long cost =
              db.sql(
                      """
    select case when count(*)=count(c.id) then sum((-c.physical_delta)::numeric*u.unit_cents) end
    from work_hold h join stock_movement m on m.tenant_id=h.tenant_id and m.id=h.movement_id
    left join production_input u on u.tenant_id=h.tenant_id and u.hold_id=h.movement_id
    left join stock_movement c on c.tenant_id=u.tenant_id and c.id=u.consume_id and c.stock_id=m.stock_id
    and c.kind='CONSUME' and c.reference=h.order_id and -c.physical_delta=m.reserved_delta
    where h.tenant_id=? and h.order_id=?
    """)
                  .params(tenant, id)
                  .query(java.math.BigDecimal.class)
                  .optional()
                  .filter(
                      n ->
                          n.compareTo(
                                  java.math.BigDecimal.valueOf(
                                      9007199254740991L - r.conversionCents))
                              <= 0)
                  .orElseThrow(() -> new ResponseStatusException(CONFLICT))
                  .longValueExact();
          var output =
              r.good == 0
                  ? new ProductionStock.Output(null, null)
                  : inventory.produce(
                      tenant,
                      r.siteId,
                      id,
                      order.productId,
                      r.locationId,
                      r.lot,
                      r.expiresOn,
                      r.good,
                      r.reason);
          db.sql(
                  "insert into production_output(tenant_id,order_id,stock_id,movement_id,good,scrap,material_cents,conversion_cents) values(?,?,?,?,?,?,?,?)")
              .params(
                  tenant,
                  id,
                  output.stockId(),
                  output.movementId(),
                  r.good,
                  r.scrap,
                  cost,
                  r.conversionCents)
              .update();
          return change(tenant, r.siteId, id, key, order, "COMPLETED", "ProductionCompleted", null);
        });
  }

  @PostMapping("/inspect")
  Journal.Receipt inspectWork(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody InspectOrder r) {
    var actor = factory.authorize(jwt, tenant, r.siteId, Factory.Permission.OPERATE);
    return journal.run(
        tenant,
        actor,
        key,
        "ProductionInspected",
        r.reason,
        List.of(id, r),
        () -> {
          var order = current(tenant, r.siteId, id, r.version);
          var output = batch(tenant, id);
          check(
              order.stage.equals("COMPLETED")
                  && output != null
                  && output.verdict.equals("PENDING"));
          db.sql(
                  "insert into production_inspection(tenant_id,order_id,inspector,verdict,reason) values(?,?,?,?,?)")
              .params(tenant, id, actor, r.passed ? "PASSED" : "FAILED", r.reason)
              .update();
          if (r.passed)
            inventory.approve(tenant, r.siteId, output.stockId, id, output.good, r.reason);
          else
            db.sql("insert into quality_incident(tenant_id,order_id,reason) values(?,?,?)")
                .params(tenant, id, r.reason)
                .update();
          return change(
              tenant,
              r.siteId,
              id,
              key,
              order,
              "COMPLETED",
              r.passed ? "QualityPassed" : "QualityFailed",
              null);
        });
  }

  enum Disposition {
    REWORK("ReworkStarted"),
    FINISH_REWORK("ReworkFinished"),
    ACCEPT("ReinspectionPassed"),
    REJECT_AGAIN("ReinspectionFailed"),
    SCRAP("QualityScrapped");
    private final String event;

    Disposition(String event) {
      this.event = event;
    }

    boolean follows(Disposition prior) {
      return switch (this) {
        case REWORK, SCRAP -> prior == null || prior == REJECT_AGAIN;
        case FINISH_REWORK -> prior == REWORK;
        case ACCEPT, REJECT_AGAIN -> prior == FINISH_REWORK;
      };
    }
  }

  record DecideQuality(
      @NotNull UUID siteId,
      @Positive int version,
      @NotNull Disposition action,
      @NotNull @Min(0) @Max(1000000000000L) Long costCents,
      @NotBlank @Size(max = 200) String reason) {}

  record QualityStep(
      int version,
      Disposition action,
      UUID actor,
      String reason,
      long costCents,
      Instant occurredAt) {}

  private List<QualityStep> history(UUID tenant, UUID order) {
    return db.sql(
            """
    select version,action,actor,reason,cost_cents,occurred_at from quality_action
    where tenant_id=? and order_id=? order by version
    """)
        .params(tenant, order)
        .query(QualityStep.class)
        .list();
  }

  @PostMapping("/quality")
  Journal.Receipt decideQuality(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody DecideQuality r) {
    var actor = factory.authorize(jwt, tenant, r.siteId, Factory.Permission.OPERATE);
    return journal.run(
        tenant,
        actor,
        key,
        r.action.event,
        r.reason,
        List.of(id, r),
        () -> {
          var order = current(tenant, r.siteId, id, r.version);
          var output = batch(tenant, id);
          check(
              order.stage.equals("COMPLETED")
                  && output != null
                  && output.incidentId != null
                  && output.verdict.equals("FAILED"));
          var steps = history(tenant, id);
          check(r.action.follows(steps.isEmpty() ? null : steps.getLast().action));
          if (r.action != Disposition.FINISH_REWORK && r.costCents != 0)
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          long cost = output.materialCents + output.conversionCents;
          for (var step : steps) cost = Math.addExact(cost, step.costCents);
          check(cost <= 9007199254740991L - r.costCents);
          db.sql(
                  """
    insert into quality_action(tenant_id,order_id,version,action,actor,reason,cost_cents)
    values(?,?,?,?,?,?,?)
    """)
              .params(tenant, id, order.version + 1, r.action.name(), actor, r.reason, r.costCents)
              .update();
          if (r.action == Disposition.ACCEPT)
            inventory.approve(tenant, r.siteId, output.stockId, id, output.good, r.reason);
          if (r.action == Disposition.SCRAP)
            inventory.scrapRejected(tenant, r.siteId, output.stockId, id, output.good, r.reason);
          return change(tenant, r.siteId, id, key, order, "COMPLETED", r.action.event, null);
        });
  }
}
