package com.atlas.warehouse;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.SiteAccess;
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
@RequestMapping("/api/v1/warehouse/docks")
class Docks {
  private final JdbcClient db;
  private final SiteAccess access;
  private final Journal journal;

  Docks(JdbcClient db, SiteAccess access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record SlotRequest(
      @NotNull UUID siteId,
      @NotNull UUID dockId,
      @NotNull Instant startsAt,
      @NotNull Instant endsAt,
      @Positive @Max(1000000000000L) long maxGrossG,
      @Positive @Max(9000000000000000L) long maxVolumeMm3,
      @NotBlank @Size(max = 200) String reason) {}

  record DockSlot(
      UUID id,
      UUID dockId,
      String dock,
      Instant startsAt,
      Instant endsAt,
      long maxGrossG,
      long maxVolumeMm3,
      int version,
      boolean cancelled,
      UUID visitId) {}

  record DockOrder(
      UUID orderId,
      long orderVersion,
      String destination,
      LocalDate promisedOn,
      int packages,
      long grossG,
      long volumeMm3,
      Instant validUntil) {}

  record Enqueue(
      @NotNull UUID siteId,
      @NotNull UUID slotId,
      @Positive int slotVersion,
      @NotNull UUID orderId,
      @Positive long orderVersion,
      @NotBlank @Size(max = 200) String reason) {}

  record DockVisit(
      UUID id,
      UUID slotId,
      String dock,
      Instant startsAt,
      Instant endsAt,
      UUID orderId,
      String destination,
      int version,
      String state,
      int packages,
      int verified,
      long grossG,
      long volumeMm3) {}

  record CheckItem(UUID unitId, String location, String kind, long grossG, Instant verifiedAt) {}

  record DockAction(
      @NotNull UUID siteId, @Positive int version, @NotBlank @Size(max = 200) String reason) {}

  record VerifyUnit(
      @NotNull UUID siteId,
      @Positive int version,
      @NotBlank @Size(max = 100) String code,
      @NotBlank @Size(max = 200) String reason) {}

  private static final String SLOTS =
      """
 select w.*,d.code dock,v.id visit_id from dock_slot w join warehouse_place d on d.tenant_id=w.tenant_id and d.id=w.dock_id
 left join dock_visit v on v.tenant_id=w.tenant_id and v.slot_id=w.id and v.state in ('QUEUED','READY')
 where w.tenant_id=? and w.site_id=?
 """;
  private static final String VISITS =
      """
 select v.*,d.code dock,w.starts_at,w.ends_at,o.destination,a.* from dock_visit v
 join dock_slot w on w.tenant_id=v.tenant_id and w.id=v.slot_id
 join warehouse_place d on d.tenant_id=w.tenant_id and d.id=w.dock_id
 join order_summary o on o.tenant_id=v.tenant_id and o.id=v.order_id
 cross join lateral (select count(*) packages,count(c.verified_at) verified,sum(h.gross_g)::bigint gross_g,
 sum(h.width_mm::bigint*h.depth_mm*h.height_mm)::bigint volume_mm3 from dock_check c
 join handling_unit h on h.tenant_id=c.tenant_id and h.id=c.unit_id where c.tenant_id=v.tenant_id and c.visit_id=v.id) a
 where v.tenant_id=? and v.site_id=?
 """;

  private int offset(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  @GetMapping("/slots")
  List<DockSlot> slots(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            SLOTS
                + " and not w.cancelled and w.ends_at>now() order by w.starts_at,w.id limit 50 offset ?")
        .params(tenant, siteId, offset(page))
        .query(DockSlot.class)
        .list();
  }

  @GetMapping("/orders")
  List<DockOrder> orders(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select * from dock_candidate o where tenant_id=? and site_id=? and not exists(select from dock_visit v where v.tenant_id=o.tenant_id and v.order_id=o.order_id and v.state in ('QUEUED','READY'))
 order by promised_on,order_id limit 50 offset ?
 """)
        .params(tenant, siteId, offset(page))
        .query(DockOrder.class)
        .list();
  }

  @GetMapping("/visits")
  List<DockVisit> visits(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            VISITS
                + " order by v.state in ('QUEUED','READY') desc,w.starts_at,v.id limit 50 offset ?")
        .params(tenant, siteId, offset(page))
        .query(DockVisit.class)
        .list();
  }

  @GetMapping("/visits/{id}")
  List<CheckItem> items(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID id) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select c.unit_id,b.code location,h.kind,h.gross_g,c.verified_at from dock_check c
 join handling_unit h on h.tenant_id=c.tenant_id and h.id=c.unit_id join location b on b.tenant_id=h.tenant_id and b.id=h.staging
 where c.tenant_id=? and c.site_id=? and c.visit_id=? order by c.unit_id
 """)
        .params(tenant, siteId, id)
        .query(CheckItem.class)
        .list();
  }

  private DockSlot slot(UUID tenant, UUID site, UUID id) {
    return db.sql(SLOTS + " and w.id=? for update of w")
        .params(tenant, site, id)
        .query(DockSlot.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  private DockVisit visit(UUID tenant, UUID site, UUID id) {
    return db.sql(VISITS + " and v.id=?")
        .params(tenant, site, id)
        .query(DockVisit.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  private Instant now() {
    return db.sql("select clock_timestamp() as at")
        .query((rs, n) -> rs.getTimestamp(1).toInstant())
        .single();
  }

  private Journal.Change change(
      UUID tenant,
      UUID site,
      UUID key,
      String event,
      UUID resource,
      int version,
      Object before,
      Object after) {
    db.sql(
            """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,?,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid))
 """)
        .params(tenant, resource, version, event, key, site)
        .update();
    return new Journal.Change(resource, before, after);
  }

  @PostMapping("/slots")
  Journal.Receipt open(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody SlotRequest r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "DockSlotOpened",
        r.reason,
        r,
        () -> {
          var at = now();
          if (!r.endsAt.isAfter(r.startsAt)
              || !r.endsAt.isAfter(at)
              || r.endsAt.isAfter(r.startsAt.plus(Duration.ofDays(1)))
              || r.endsAt.isAfter(at.plus(Duration.ofDays(366))))
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var id =
              db.sql(
                      "insert into dock_slot(tenant_id,site_id,dock_id,starts_at,ends_at,max_gross_g,max_volume_mm3) values(?,?,?,?,?,?,?) returning id")
                  .params(
                      tenant,
                      r.siteId,
                      r.dockId,
                      r.startsAt.atOffset(ZoneOffset.UTC),
                      r.endsAt.atOffset(ZoneOffset.UTC),
                      r.maxGrossG,
                      r.maxVolumeMm3)
                  .query(UUID.class)
                  .single();
          return change(
              tenant, r.siteId, key, "DockSlotOpened", id, 1, null, slot(tenant, r.siteId, id));
        });
  }

  @PostMapping("/slots/{id}/cancel")
  Journal.Receipt close(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody DockAction r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "DockSlotCancelled",
        r.reason,
        List.of(id, r),
        () -> {
          var old = slot(tenant, r.siteId, id);
          if (old.cancelled || old.version != r.version || old.visitId != null)
            throw new ResponseStatusException(CONFLICT);
          int count =
              db.sql(
                      "update dock_slot w set cancelled=true,version=version+1 where tenant_id=? and id=? and not exists(select from dock_visit v where v.slot_id=w.id and v.tenant_id=w.tenant_id and v.state in ('QUEUED','READY'))")
                  .params(tenant, id)
                  .update();
          if (count != 1) throw new ResponseStatusException(CONFLICT);
          return change(
              tenant,
              r.siteId,
              key,
              "DockSlotCancelled",
              id,
              r.version + 1,
              old,
              slot(tenant, r.siteId, id));
        });
  }

  @PostMapping("/visits")
  Journal.Receipt book(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Enqueue r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "DockVisitBooked",
        r.reason,
        r,
        () -> {
          var w = slot(tenant, r.siteId, r.slotId);
          if (w.cancelled
              || w.visitId != null
              || w.version != r.slotVersion
              || !w.endsAt.isAfter(now())) throw new ResponseStatusException(CONFLICT);
          db.sql("select id from sales_order where tenant_id=? and site_id=? and id=? for update")
              .params(tenant, r.siteId, r.orderId)
              .query(UUID.class)
              .optional()
              .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          var ids =
              db.sql(
                      "select id from handling_unit where tenant_id=? and site_id=? and order_id=? and state='SEALED' order by id limit 201 for update")
                  .params(tenant, r.siteId, r.orderId)
                  .query(UUID.class)
                  .list();
          var order = candidate(tenant, r.siteId, r.orderId);
          if (order.orderVersion != r.orderVersion
              || ids.size() != order.packages
              || order.validUntil.isBefore(w.endsAt)) throw new ResponseStatusException(CONFLICT);
          if (w.maxGrossG < order.grossG || w.maxVolumeMm3 < order.volumeMm3)
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var id =
              db.sql(
                      "insert into dock_visit(tenant_id,site_id,slot_id,order_id) values(?,?,?,?) returning id")
                  .params(tenant, r.siteId, r.slotId, r.orderId)
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
 insert into dock_check(tenant_id,site_id,visit_id,unit_id,unit_version)
 select tenant_id,site_id,?,id,version from handling_unit where tenant_id=? and site_id=? and order_id=? and state='SEALED'
 """)
              .params(id, tenant, r.siteId, r.orderId)
              .update();
          return change(
              tenant, r.siteId, key, "DockVisitBooked", id, 1, order, visit(tenant, r.siteId, id));
        });
  }

  private DockOrder candidate(UUID tenant, UUID site, UUID order) {
    return db.sql("select * from dock_candidate where tenant_id=? and site_id=? and order_id=?")
        .params(tenant, site, order)
        .query(DockOrder.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(CONFLICT));
  }

  private DockVisit active(UUID tenant, UUID site, UUID id, int version) {
    db.sql("select id from dock_visit where tenant_id=? and site_id=? and id=? for update")
        .params(tenant, site, id)
        .query(UUID.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    var v = visit(tenant, site, id);
    if (v.version != version || !Set.of("QUEUED", "READY").contains(v.state))
      throw new ResponseStatusException(CONFLICT);
    return v;
  }

  @PostMapping("/visits/{id}/cancel")
  Journal.Receipt cancel(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody DockAction r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "DockVisitCancelled",
        r.reason,
        List.of(id, r),
        () -> {
          var old = active(tenant, r.siteId, id, r.version);
          db.sql(
                  "update dock_visit set state='CANCELLED',version=version+1 where tenant_id=? and id=?")
              .params(tenant, id)
              .update();
          return change(
              tenant,
              r.siteId,
              key,
              "DockVisitCancelled",
              id,
              r.version + 1,
              old,
              visit(tenant, r.siteId, id));
        });
  }

  @PostMapping("/visits/{id}/verify")
  Journal.Receipt scan(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody VerifyUnit r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "DockPackageChecked",
        r.reason,
        List.of(id, r),
        () -> {
          var old = active(tenant, r.siteId, id, r.version);
          if (!old.state.equals("QUEUED") || !old.endsAt.isAfter(now()))
            throw new ResponseStatusException(CONFLICT);
          var o = candidate(tenant, r.siteId, old.orderId);
          if (o.packages != old.packages || o.validUntil.isBefore(old.endsAt))
            throw new ResponseStatusException(CONFLICT);
          var count =
              db.sql(
                      """
 update dock_check c set actor=?,verified_at=clock_timestamp() from handling_unit h
 where c.tenant_id=? and c.visit_id=? and c.verified_at is null and c.tenant_id=h.tenant_id and h.id=c.unit_id
 and h.version=c.unit_version and h.state='SEALED' and concat('ATLAS-HU-',h.id,'-V',h.version)=?
 """)
                  .params(actor, tenant, id, r.code)
                  .update();
          if (count != 1) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          String next = old.verified + 1 == old.packages ? "READY" : "QUEUED";
          db.sql("update dock_visit set state=?,version=version+1 where tenant_id=? and id=?")
              .params(next, tenant, id)
              .update();
          return change(
              tenant,
              r.siteId,
              key,
              "DockPackageChecked",
              id,
              r.version + 1,
              old,
              visit(tenant, r.siteId, id));
        });
  }
}
