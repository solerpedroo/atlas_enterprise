package com.atlas.manufacturing;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.atlas.identity.SiteAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/manufacturing/factory")
class Factory {
  private static final String CODE = "[A-Z0-9_-]{1,32}";
  private final JdbcClient db;
  private final Access access;
  private final SiteAccess sites;
  private final Journal journal;

  Factory(JdbcClient db, Access access, SiteAccess sites, Journal journal) {
    this.db = db;
    this.access = access;
    this.sites = sites;
    this.journal = journal;
  }

  record Shift(
      @Min(1) @Max(7) int weekday,
      @Min(0) @Max(1439) int startMin,
      @Min(1) @Max(1440) int endMin) {}

  record NewMachine(
      @NotNull UUID siteId,
      @NotNull @Pattern(regexp = CODE) String code,
      @NotNull @Pattern(regexp = CODE) String center,
      @Min(1) @Max(1000000) int capacity,
      @NotEmpty @Size(max = 21) List<@NotNull @Valid Shift> shifts,
      @NotBlank @Size(max = 200) String reason) {}

  record StopMachine(
      @NotNull UUID siteId,
      @NotNull @Pattern(regexp = CODE) String machine,
      @NotNull @Pattern(regexp = "FAULT|MAINTENANCE") String kind,
      @NotNull Instant startsAt,
      @NotNull Instant endsAt,
      @NotBlank @Size(max = 200) String reason) {}

  record RoutingStep(
      @NotNull @Pattern(regexp = CODE) String center,
      @Min(1) @Max(86400) int unitS,
      @Min(0) @Max(86400) int setupS) {}

  record NewWorkOrder(
      @NotNull UUID siteId,
      @NotNull UUID productId,
      @NotNull UUID bomId,
      @NotNull @Pattern(regexp = CODE) String code,
      @NotNull @Pattern(regexp = CODE) String family,
      @Min(1) @Max(1000000) int quantity,
      @NotNull Instant releaseAt,
      @NotNull Instant dueAt,
      @NotNull Boolean hardDue,
      @NotEmpty @Size(max = 32) List<@NotNull @Valid RoutingStep> steps,
      @NotBlank @Size(max = 200) String reason) {}

  record Resource(
      String code,
      String center,
      int capacity,
      String family,
      List<Shift> shifts,
      int capacityVersion) {}

  record Stop(
      UUID id, String machine, String kind, Instant startsAt, Instant endsAt, String reason) {}

  record Step(UUID id, int position, String center, int unitS, int setupS) {}

  record Ticket(
      UUID id,
      String code,
      String sku,
      UUID bomId,
      int bomVersion,
      String family,
      int quantity,
      Instant releaseAt,
      Instant dueAt,
      boolean hardDue,
      String stage,
      int version,
      List<Step> steps) {}

  record Floor(String zone, List<Resource> machines, List<Ticket> orders, List<Stop> stops) {}

  enum Permission {
    READ,
    PLAN,
    OPERATE
  }

  UUID authorize(Jwt jwt, UUID tenant, UUID site, Permission permission) {
    String role = access.require(jwt, tenant, false).role();
    if (!switch (role) {
      case "ADMIN", "SUPERVISOR" -> true;
      case "PLANNER" -> permission != Permission.OPERATE;
      case "AUDITOR" -> permission == Permission.READ;
      default -> false;
    }) throw new ResponseStatusException(FORBIDDEN);
    return sites.require(jwt, tenant, site, false);
  }

  String zone(UUID tenant, UUID site, boolean write) {
    if (write) {
      db.sql("select set_config('statement_timeout','5s',true)").query(String.class).single();
      db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
          .param("factory:" + tenant + ":" + site)
          .query((rs, i) -> true)
          .single();
    }
    return db.sql(
            "select zone from site where tenant_id=? and id=? and active and kind='FACTORY'"
                + (write ? " for share" : ""))
        .params(tenant, site)
        .query(String.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public Floor floor(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    authorize(jwt, tenant, siteId, Permission.READ);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return new Floor(
        zone(tenant, siteId, false),
        machines(tenant, siteId),
        orders(tenant, siteId, page, null),
        db.sql(
                "select id,machine,kind,starts_at,ends_at,reason from machine_stop where tenant_id=? and site_id=? order by starts_at desc,id limit 50 offset ?")
            .params(tenant, siteId, page * 50)
            .query(Stop.class)
            .list());
  }

  List<Resource> machines(UUID tenant, UUID site) {
    Map<String, List<Shift>> shifts = new HashMap<>();
    db.sql(
            "select machine,weekday,start_min,end_min from machine_shift where tenant_id=? and site_id=? order by machine,weekday,start_min")
        .params(tenant, site)
        .query(
            rs -> {
              while (rs.next())
                shifts
                    .computeIfAbsent(rs.getString(1), x -> new ArrayList<>())
                    .add(new Shift(rs.getInt(2), rs.getInt(3), rs.getInt(4)));
              return true;
            });
    return db.sql(
            "select code,center,capacity,family,capacity_version from machine where tenant_id=? and site_id=? order by code")
        .params(tenant, site)
        .query(
            (rs, n) ->
                new Resource(
                    rs.getString(1),
                    rs.getString(2),
                    rs.getInt(3),
                    rs.getString(4),
                    shifts.getOrDefault(rs.getString(1), List.of()),
                    rs.getInt(5)))
        .list();
  }

  List<Ticket> orders(UUID tenant, UUID site, int page, List<UUID> selected) {
    return orders(tenant, site, page, selected, false);
  }

  List<Ticket> orders(UUID tenant, UUID site, int page, List<UUID> selected, boolean released) {
    var query =
        db.sql(
                """
  select w.id,w.code,p.sku,w.bom_id,b.version,w.family,w.quantity,w.release_at,w.due_at,w.hard_due,w.stage,w.version
  from work_order w join bom_version b on b.tenant_id=w.tenant_id and b.id=w.bom_id
  join product p on p.tenant_id=w.tenant_id and p.id=b.product_id
  where w.tenant_id=:tenant and w.site_id=:site
  """
                    + (selected == null
                        ? " order by w.due_at,w.code limit 50 offset :offset"
                        : " and w.id in (:ids) and w.stage=:stage and p.active order by w.code"))
            .param("tenant", tenant)
            .param("site", site);
    if (selected == null) query.param("offset", page * 50);
    else query.param("ids", selected).param("stage", released ? "RELEASED" : "DRAFT");
    var rows =
        query
            .query(
                (rs, n) ->
                    new Ticket(
                        rs.getObject(1, UUID.class),
                        rs.getString(2),
                        rs.getString(3),
                        rs.getObject(4, UUID.class),
                        rs.getInt(5),
                        rs.getString(6),
                        rs.getInt(7),
                        rs.getTimestamp(8).toInstant(),
                        rs.getTimestamp(9).toInstant(),
                        rs.getBoolean(10),
                        rs.getString(11),
                        rs.getInt(12),
                        new ArrayList<>()))
            .list();
    if (!rows.isEmpty()) {
      Map<UUID, List<Step>> steps = new HashMap<>();
      for (var row : rows) steps.put(row.id, row.steps);
      db.sql(
              "select order_id,id,position,center,unit_s,setup_s from work_step where tenant_id=:tenant and site_id=:site and order_id in (:ids) order by order_id,position")
          .param("tenant", tenant)
          .param("site", site)
          .param("ids", steps.keySet())
          .query(
              rs -> {
                while (rs.next())
                  steps
                      .get(rs.getObject(1, UUID.class))
                      .add(
                          new Step(
                              rs.getObject(2, UUID.class),
                              rs.getInt(3),
                              rs.getString(4),
                              rs.getInt(5),
                              rs.getInt(6)));
                return true;
              });
    }
    return rows;
  }

  private Journal.Change event(
      UUID tenant, UUID key, UUID id, UUID site, String type, String code) {
    db.sql(
            """
  insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
  values(?,?,1,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'code',?::text))
  """)
        .params(tenant, id, type, key, site, code)
        .update();
    return new Journal.Change(id, null, Map.of("siteId", site, "code", code));
  }

  @PostMapping("/machines")
  Journal.Receipt addMachine(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody NewMachine r) {
    var actor = authorize(jwt, tenant, r.siteId, Permission.OPERATE);
    return journal.run(
        tenant,
        actor,
        key,
        "MachineCreated",
        r.reason,
        r,
        () -> {
          zone(tenant, r.siteId, true);
          var machines = machines(tenant, r.siteId);
          if (machines.size() >= 64
              || machines.stream().filter(m -> m.center.equals(r.center)).count() >= 16)
            throw new ResponseStatusException(CONFLICT);
          var until = new int[8];
          for (var shift :
              r.shifts.stream().sorted(Comparator.comparingInt(Shift::startMin)).toList()) {
            if (shift.startMin >= shift.endMin || shift.startMin < until[shift.weekday])
              throw new ResponseStatusException(
                  UNPROCESSABLE_ENTITY, "Turnos sobrepostos ou sem duração.");
            until[shift.weekday] = shift.endMin;
          }
          db.sql("insert into work_center values(?,?,?) on conflict do nothing")
              .params(tenant, r.siteId, r.center)
              .update();
          UUID id =
              db.sql(
                      "insert into machine(tenant_id,site_id,code,center,capacity) values(?,?,?,?,?) returning id")
                  .params(tenant, r.siteId, r.code, r.center, r.capacity)
                  .query(UUID.class)
                  .single();
          for (var s : r.shifts)
            db.sql("insert into machine_shift values(?,?,?,?,?,?)")
                .params(tenant, r.siteId, r.code, s.weekday, s.startMin, s.endMin)
                .update();
          return event(tenant, key, id, r.siteId, "MachineCreated", r.code);
        });
  }

  static void interval(Instant start, Instant end) {
    if (start.getNano() != 0
        || end.getNano() != 0
        || !start.isBefore(end)
        || Duration.between(start, end).compareTo(Duration.ofDays(31)) > 0)
      throw new ResponseStatusException(
          UNPROCESSABLE_ENTITY, "Use segundos inteiros e um intervalo de até 31 dias.");
  }

  @PostMapping("/stops")
  Journal.Receipt stopMachine(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody StopMachine r) {
    var actor = authorize(jwt, tenant, r.siteId, Permission.OPERATE);
    return journal.run(
        tenant,
        actor,
        key,
        "MachineStopped",
        r.reason,
        r,
        () -> {
          zone(tenant, r.siteId, true);
          interval(r.startsAt, r.endsAt);
          UUID id =
              db.sql(
                      """
    insert into machine_stop(tenant_id,site_id,machine,kind,starts_at,ends_at,reason)
    select tenant_id,site_id,code,?,?,?,? from machine where tenant_id=? and site_id=? and code=? returning id
    """)
                  .params(
                      r.kind,
                      r.startsAt.atOffset(ZoneOffset.UTC),
                      r.endsAt.atOffset(ZoneOffset.UTC),
                      r.reason,
                      tenant,
                      r.siteId,
                      r.machine)
                  .query(UUID.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          impact(tenant, r.siteId, id, actor, r.machine, r.kind, r.reason, r.startsAt, r.endsAt);
          return event(tenant, key, id, r.siteId, "MachineStopped", r.machine);
        });
  }

  @PostMapping("/orders")
  Journal.Receipt draftWork(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody NewWorkOrder r) {
    var actor = authorize(jwt, tenant, r.siteId, Permission.PLAN);
    return journal.run(
        tenant,
        actor,
        key,
        "WorkOrderCreated",
        r.reason,
        r,
        () -> {
          var zone = ZoneId.of(zone(tenant, r.siteId, true));
          interval(r.releaseAt, r.dueAt);
          db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
              .param("bom:" + tenant + ":" + r.siteId)
              .query((rs, i) -> true)
              .single();
          UUID id =
              db.sql(
                      """
    insert into work_order(tenant_id,site_id,bom_id,code,family,quantity,release_at,due_at,hard_due)
    select b.tenant_id,b.site_id,b.id,?,?,?,?,?,? from bom_period b join product p on p.tenant_id=b.tenant_id and p.id=b.product_id
    where b.tenant_id=? and b.site_id=? and b.id=? and b.product_id=? and b.validity @> ?::date and p.active returning id
    """)
                  .params(
                      r.code,
                      r.family,
                      r.quantity,
                      r.releaseAt.atOffset(ZoneOffset.UTC),
                      r.dueAt.atOffset(ZoneOffset.UTC),
                      r.hardDue,
                      tenant,
                      r.siteId,
                      r.bomId,
                      r.productId,
                      r.releaseAt.atZone(zone).toLocalDate())
                  .query(UUID.class)
                  .optional()
                  .orElseThrow(
                      () ->
                          new ResponseStatusException(
                              CONFLICT, "Revise a lista de materiais na data de início."));
          int position = 0;
          for (var step : r.steps)
            db.sql(
                    "insert into work_step(tenant_id,site_id,order_id,position,center,unit_s,setup_s) values(?,?,?,?,?,?,?)")
                .params(tenant, r.siteId, id, ++position, step.center, step.unitS, step.setupS)
                .update();
          return event(tenant, key, id, r.siteId, "WorkOrderCreated", r.code);
        });
  }

  record CapacityChange(
      @NotNull UUID siteId,
      @NotNull @Pattern(regexp = CODE) String machine,
      @Positive int version,
      @Min(1) @Max(1000000) int capacity,
      @NotBlank @Size(max = 200) String reason) {}

  @PostMapping("/capacity")
  Journal.Receipt changeCapacity(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody CapacityChange r) {
    var actor = authorize(jwt, tenant, r.siteId, Permission.OPERATE);
    return journal.run(
        tenant,
        actor,
        key,
        "CapacityChanged",
        r.reason,
        r,
        () -> {
          zone(tenant, r.siteId, true);
          var before =
              db.sql(
                      "select capacity from machine where tenant_id=? and site_id=? and code=? and capacity_version=? for update")
                  .params(tenant, r.siteId, r.machine, r.version)
                  .query(Integer.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(CONFLICT));
          if (before == r.capacity) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          db.sql(
                  "update machine set capacity=?,capacity_version=capacity_version+1 where tenant_id=? and site_id=? and code=?")
              .params(r.capacity, tenant, r.siteId, r.machine)
              .update();
          var id = UUID.randomUUID();
          impact(tenant, r.siteId, id, actor, r.machine, "CAPACITY", r.reason, null, null);
          event(tenant, key, id, r.siteId, "CapacityChanged", r.machine);
          return new Journal.Change(id, before, r);
        });
  }

  private void impact(
      UUID tenant,
      UUID site,
      UUID id,
      UUID actor,
      String machine,
      String cause,
      String reason,
      Instant start,
      Instant end) {
    db.sql(
            """
      with impacted as (
       select distinct w.id,w.stage from machine_booking b join work_order w on w.tenant_id=b.tenant_id and w.id=b.order_id
       left join operation_execution x on x.tenant_id=b.tenant_id and x.step_id=b.step_id
       where b.tenant_id=? and b.site_id=? and b.machine=? and w.stage in ('RELEASED','PAUSED','IN_PROGRESS') and x.finished_at is null
       and (tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(?::timestamptz,?::timestamptz,'[)')
        or (x.started_at is not null and x.started_at<coalesce(?::timestamptz,'infinity')))
      )
      insert into factory_replan(tenant_id,id,site_id,machine,actor,cause,reason,affected,frozen,status)
      select ?,?,?,?,?,?,?,array(select id from impacted where stage='RELEASED' order by id),
       array(select id from impacted where stage<>'RELEASED' order by id),
       case when exists(select from impacted where stage='RELEASED') then 'PENDING' else 'REVIEW' end
       where exists(select from impacted)
      """)
        .params(
            tenant,
            site,
            machine,
            start == null ? null : start.atOffset(ZoneOffset.UTC),
            end == null ? null : end.atOffset(ZoneOffset.UTC),
            end == null ? null : end.atOffset(ZoneOffset.UTC),
            tenant,
            id,
            site,
            machine,
            actor,
            cause,
            reason)
        .update();
  }
}
