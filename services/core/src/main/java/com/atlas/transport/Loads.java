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
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/transport/loads")
class Loads {
  private final JdbcClient db;
  private final Journal journal;
  private final TransportAccess access;

  Loads(JdbcClient db, Journal journal, TransportAccess access) {
    this.db = db;
    this.journal = journal;
    this.access = access;
  }

  record LoadCandidate(
      UUID visitId,
      int version,
      UUID orderId,
      String destination,
      String promisedOn,
      int priority,
      String mode,
      String dock,
      Instant startsAt,
      Instant endsAt,
      int packages,
      long grossG,
      long volumeMm3) {}

  record LoadDraftRequest(
      @NotNull UUID siteId,
      @NotNull UUID vehicleId,
      @Positive int vehicleVersion,
      @NotEmpty @Size(max = 32) List<@NotNull UUID> visitIds,
      @NotBlank @Size(max = 200) String reason) {}

  record CancelLoad(
      @NotNull UUID siteId, @Positive int version, @NotBlank @Size(max = 200) String reason) {}

  private int offset(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  @GetMapping("/candidates")
  List<LoadCandidate> candidates(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select visit_id,version,order_id,destination,promised_on::text,priority,mode,dock,starts_at,ends_at,
 packages,gross_g,volume_mm3 from transport_candidate
 where tenant_id=? and site_id=? order by ends_at,visit_id limit 50 offset ?
 """)
        .params(tenant, siteId, offset(page))
        .query(LoadCandidate.class)
        .list();
  }

  record LoadSummary(
      UUID id,
      UUID vehicleId,
      String vehicleCode,
      int vehicleVersion,
      String state,
      int version,
      Instant createdAt,
      int packages,
      long grossG,
      long volumeMm3) {}

  record LoadDetail(LoadSummary load, List<LoadFit.LoadUnit> units) {}

  record Equipment(
      int version, int widthMm, int heightMm, int depthMm, long payloadG, String temperature) {}

  private static final String HISTORY =
      """
 select l.id,l.vehicle_id,r.code vehicle_code,l.vehicle_version,l.state,l.version,l.created_at,
 a.packages,a.gross_g,a.volume_mm3
 from transport_load l join fleet_resource r on r.tenant_id=l.tenant_id and r.id=l.vehicle_id
 cross join lateral (select count(*)::int packages,sum(h.gross_g)::bigint gross_g,
 sum(h.width_mm::bigint*h.height_mm*h.depth_mm)::bigint volume_mm3 from transport_load_unit u
 join handling_unit h on h.tenant_id=u.tenant_id and h.id=u.unit_id where u.tenant_id=l.tenant_id and u.load_id=l.id) a
 where l.tenant_id=? and l.site_id=?
 """;
  private static final String UNITS =
      """
 select u.unit_id,u.visit_id,h.order_id,d.code destination,h.width_mm,h.height_mm,h.depth_mm,h.gross_g,
 h.orientation,h.temperature,h.fragile,h.max_stack_g
 """;

  @GetMapping
  List<LoadSummary> list(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(HISTORY + " order by l.created_at desc,l.id limit 50 offset ?")
        .params(tenant, siteId, offset(page))
        .query(LoadSummary.class)
        .list();
  }

  @GetMapping("/{id}")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 8)
  LoadDetail one(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId) {
    access.require(jwt, tenant, siteId, false);
    return detail(tenant, siteId, id);
  }

  private LoadDetail detail(UUID tenant, UUID site, UUID id) {
    var load =
        db.sql(HISTORY + " and l.id=?")
            .params(tenant, site, id)
            .query(LoadSummary.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    var units =
        db.sql(
                UNITS
                    + """
    from transport_load_unit u join handling_unit h on h.tenant_id=u.tenant_id and h.id=u.unit_id
    join sales_order o on o.tenant_id=h.tenant_id and o.id=h.order_id
    join partner p on p.tenant_id=o.tenant_id and p.id=o.customer_id
    join site d on d.tenant_id=p.tenant_id and d.id=p.site_id
    where u.tenant_id=? and u.site_id=? and u.load_id=? order by u.unit_id
    """)
            .params(tenant, site, id)
            .query(LoadFit.LoadUnit.class)
            .list();
    return new LoadDetail(load, units);
  }

  private LoadFit.LoadCheck inspect(UUID tenant, LoadDraftRequest r, boolean lock) {
    if (new HashSet<>(r.visitIds).size() != r.visitIds.size())
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    if (!db.sql(
            "select active and kind in ('FACTORY','DC') from site where tenant_id=? and id=?"
                + (lock ? " for share" : ""))
        .params(tenant, r.siteId)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(CONFLICT);
    var vehicle =
        db.sql(
                """
     select version,width_mm,height_mm,depth_mm,payload_g,temperature from fleet_resource
     where tenant_id=? and site_id=? and id=? and kind='VEHICLE'
     """
                    + (lock ? " for update" : ""))
            .params(tenant, r.siteId, r.vehicleId)
            .query(Equipment.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (vehicle.version != r.vehicleVersion
        || db.sql(
                "select exists(select from open_incident where tenant_id=? and vehicle_id=? and kind='BREAKDOWN') or exists(select from custody_hold where tenant_id=? and vehicle_id=?) or exists(select from rescue_mission where tenant_id=? and vehicle_id=? and departed_at is not null)")
            .params(tenant, r.vehicleId, tenant, r.vehicleId, tenant, r.vehicleId)
            .query(Boolean.class)
            .single()) throw new ResponseStatusException(CONFLICT);
    if (lock) {
      // Lock in stable order, then read eligibility again under READ COMMITTED.
      var locked =
          db.sql(
                  """
       select id from dock_visit where tenant_id=:tenant and site_id=:site and id in (:ids) and state='READY'
       order by id for update
       """)
              .param("tenant", tenant)
              .param("site", r.siteId)
              .param("ids", r.visitIds)
              .query(UUID.class)
              .list();
      if (locked.size() != r.visitIds.size()) throw new ResponseStatusException(CONFLICT);
    }
    var visits =
        db.sql(
                """
     select visit_id,version,order_id,destination,promised_on::text,priority,mode,dock,starts_at,ends_at,packages,gross_g,volume_mm3
     from transport_candidate where tenant_id=:tenant and site_id=:site and visit_id in (:ids) and ends_at>clock_timestamp()
     order by starts_at,visit_id
     """)
            .param("tenant", tenant)
            .param("site", r.siteId)
            .param("ids", r.visitIds)
            .query(LoadCandidate.class)
            .list();
    if (visits.size() != r.visitIds.size()) throw new ResponseStatusException(CONFLICT);
    int count = visits.stream().mapToInt(LoadCandidate::packages).sum();
    if (count > 200) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    var units =
        db.sql(
                UNITS
                    + """
     from dock_check u join handling_unit h on h.tenant_id=u.tenant_id and h.id=u.unit_id
     join sales_order o on o.tenant_id=h.tenant_id and o.id=h.order_id
     join partner p on p.tenant_id=o.tenant_id and p.id=o.customer_id
     join site d on d.tenant_id=p.tenant_id and d.id=p.site_id
     where u.tenant_id=:tenant and u.site_id=:site and u.visit_id in (:ids)
       and u.verified_at is not null and h.state='SEALED' and h.version=u.unit_version order by u.unit_id limit 201
     """)
            .param("tenant", tenant)
            .param("site", r.siteId)
            .param("ids", r.visitIds)
            .query(LoadFit.LoadUnit.class)
            .list();
    if (units.size() != count) throw new ResponseStatusException(CONFLICT);
    var issues = consolidationIssues(visits);
    var start = visits.stream().map(LoadCandidate::startsAt).min(Instant::compareTo).orElseThrow();
    var end = visits.stream().map(LoadCandidate::endsAt).max(Instant::compareTo).orElseThrow();
    if (db.sql(
            """
      select exists(select from fleet_calendar where tenant_id=? and resource_id=? and kind='MAINTENANCE'
      and not cancelled and starts_at<? and ends_at>?)
      """)
        .params(tenant, r.vehicleId, java.sql.Timestamp.from(end), java.sql.Timestamp.from(start))
        .query(Boolean.class)
        .single()) issues.add(LoadFit.Constraint.MAINTENANCE);
    return LoadFit.check(
        new LoadFit.Bay(
            vehicle.widthMm,
            vehicle.heightMm,
            vehicle.depthMm,
            vehicle.payloadG,
            vehicle.temperature),
        units,
        issues);
  }

  static EnumSet<LoadFit.Constraint> consolidationIssues(List<LoadCandidate> visits) {
    var issues = EnumSet.noneOf(LoadFit.Constraint.class);
    if (!DispatchWindow.common(
            visits.stream().map(v -> new DispatchWindow(v.startsAt, v.endsAt)).toList())
        .feasible()) issues.add(LoadFit.Constraint.WINDOW);
    if (visits.stream().anyMatch(v -> !v.mode.equals(visits.getFirst().mode)))
      issues.add(LoadFit.Constraint.SERVICE);
    return issues;
  }

  @PostMapping("/check")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 8)
  LoadFit.LoadCheck check(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @Valid @RequestBody LoadDraftRequest r) {
    access.require(jwt, tenant, r.siteId, false);
    return inspect(tenant, r, false);
  }

  private Journal.Change change(
      UUID tenant, UUID site, UUID key, String event, Object before, LoadDetail after) {
    db.sql(
            """
     insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
     values(?,?,?,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid))
     """)
        .params(tenant, after.load.id, after.load.version, event, key, site)
        .update();
    return new Journal.Change(after.load.id, before, after);
  }

  @PostMapping
  @Transactional(timeout = 10)
  Journal.Receipt draft(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody LoadDraftRequest r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "TransportLoadDrafted",
        r.reason,
        r,
        () -> {
          var result = inspect(tenant, r, true);
          if (!result.issues().isEmpty()) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var id =
              db.sql(
                      """
        insert into transport_load(tenant_id,site_id,vehicle_id,vehicle_version) values(?,?,?,?) returning id
        """)
                  .params(tenant, r.siteId, r.vehicleId, r.vehicleVersion)
                  .query(UUID.class)
                  .single();
          int inserted =
              db.sql(
                      """
      insert into transport_load_unit(tenant_id,site_id,load_id,visit_id,visit_version,unit_id)
      select v.tenant_id,v.site_id,:load,v.visit_id,v.version,c.unit_id from transport_candidate v
      join dock_check c on c.tenant_id=v.tenant_id and c.visit_id=v.visit_id
      where v.tenant_id=:tenant and v.site_id=:site and v.visit_id in (:ids) and v.ends_at>clock_timestamp() order by c.unit_id
      """)
                  .param("load", id)
                  .param("tenant", tenant)
                  .param("site", r.siteId)
                  .param("ids", r.visitIds)
                  .update();
          if (inserted != result.units().size()) throw new ResponseStatusException(CONFLICT);
          return change(
              tenant, r.siteId, key, "TransportLoadDrafted", null, detail(tenant, r.siteId, id));
        });
  }

  @PostMapping("/{id}/cancel")
  @Transactional(timeout = 10)
  Journal.Receipt cancel(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody CancelLoad r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "TransportLoadCancelled",
        r.reason,
        List.of(id, r),
        () -> {
          var before = detail(tenant, r.siteId, id);
          if (db.sql(
                      """
       update transport_load set state='CANCELLED',version=version+1 where tenant_id=? and site_id=? and id=? and version=? and state='DRAFT'
       """)
                  .params(tenant, r.siteId, id, r.version)
                  .update()
              != 1) throw new ResponseStatusException(CONFLICT);
          return change(
              tenant,
              r.siteId,
              key,
              "TransportLoadCancelled",
              before,
              detail(tenant, r.siteId, id));
        });
  }
}
