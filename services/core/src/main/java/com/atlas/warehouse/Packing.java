package com.atlas.warehouse;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.SiteAccess;
import com.atlas.inventory.PickStock;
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
@RequestMapping("/api/v1/warehouse/packages")
class Packing {
  private final JdbcClient db;
  private final SiteAccess access;
  private final PickStock stock;
  private final Journal journal;

  Packing(JdbcClient db, SiteAccess access, PickStock stock, Journal journal) {
    this.db = db;
    this.access = access;
    this.stock = stock;
    this.journal = journal;
  }

  enum UnitKind {
    BOX,
    PALLET
  }

  enum Orientation {
    FIXED,
    UPRIGHT,
    FREE
  }

  record PackItem(
      @NotNull UUID taskId, @Positive int version, @Positive @Max(10000) int quantity) {}

  record PackCommand(
      @NotNull UUID siteId,
      @NotNull UnitKind kind,
      @Positive @Max(20000) int widthMm,
      @Positive @Max(20000) int depthMm,
      @Positive @Max(20000) int heightMm,
      @Positive @Max(1000000000) long tareG,
      @Positive @Max(1000000000) long maxGrossG,
      @NotNull Boolean fragile,
      @NotNull Orientation orientation,
      @NotNull @PositiveOrZero @Max(1000000000) Long maxStackG,
      @NotEmpty @Size(max = 100) List<@NotNull @Valid PackItem> items,
      @NotBlank @Size(max = 200) String reason) {}

  record ReopenPackage(
      @NotNull UUID siteId, @Positive int version, @NotBlank @Size(max = 200) String reason) {}

  record PackSource(
      UUID taskId,
      int version,
      UUID reservationId,
      UUID stagedStock,
      UUID orderId,
      UUID staging,
      String location,
      String sku,
      String lot,
      LocalDate expiresOn,
      String uom,
      int massG,
      int widthMm,
      int heightMm,
      int depthMm,
      long maxStackG,
      String temperature,
      long productVersion,
      long quantity,
      long packed) {}

  record PackageSummary(
      UUID id,
      UUID siteId,
      UUID orderId,
      UUID staging,
      String kind,
      int widthMm,
      int depthMm,
      int heightMm,
      long tareG,
      long grossG,
      long maxGrossG,
      boolean fragile,
      String orientation,
      long maxStackG,
      String temperature,
      Instant createdAt,
      String state,
      int version,
      boolean eligible) {}

  record PackedItem(
      UUID taskId,
      UUID reservationId,
      UUID stagedStock,
      UUID lotId,
      String sku,
      String lot,
      String uom,
      long quantity,
      int unitMassG,
      long productVersion) {}

  record PackageDetail(PackageSummary unit, List<PackedItem> items, String code, List<String> qr) {}

  private static final String UNITS =
      """
 select h.*, h.state='SEALED' and not exists (
 select from packed_line i left join pack_source s on s.tenant_id=i.tenant_id and s.task_id=i.task_id
 where i.tenant_id=h.tenant_id and i.unit_id=h.id and (s.task_id is null or s.packed>s.quantity)) eligible
 from handling_unit h where h.tenant_id=? and h.site_id=?
 """;

  private void page(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
  }

  @GetMapping("/sources")
  List<PackSource> sources(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    page(page);
    return db.sql(
            "select * from pack_source where tenant_id=? and site_id=? and quantity>packed order by order_id,task_id limit 50 offset ?")
        .params(tenant, siteId, page * 50)
        .query(PackSource.class)
        .list();
  }

  @GetMapping
  List<PackageSummary> list(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    page(page);
    return db.sql(UNITS + " order by h.created_at desc,h.id limit 20 offset ?")
        .params(tenant, siteId, 20 * page)
        .query(PackageSummary.class)
        .list();
  }

  private PackageSummary get(UUID tenant, UUID site, UUID id, boolean lock) {
    return db.sql(UNITS + " and h.id=?" + (lock ? " for update of h" : ""))
        .params(tenant, site, id)
        .query(PackageSummary.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping("/{id}")
  @org.springframework.transaction.annotation.Transactional(
      readOnly = true,
      isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
  PackageDetail detail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID id) {
    access.require(jwt, tenant, siteId, false);
    var h = get(tenant, siteId, id, false);
    var items =
        db.sql(
                """
 select i.task_id,t.reservation_id,t.staged_stock,s.lot_id,p.sku,k.code lot,p.uom,i.quantity,i.unit_mass_g,i.product_version from packed_line i
 join pick_task t on t.tenant_id=i.tenant_id and t.id=i.task_id
 join stock s on s.tenant_id=t.tenant_id and s.id=t.staged_stock
 join inventory_lot k on k.tenant_id=s.tenant_id and k.id=s.lot_id
 join product p on p.tenant_id=k.tenant_id and p.id=k.product_id
 where i.tenant_id=? and i.unit_id=? order by i.task_id
 """)
            .params(tenant, id)
            .query(PackedItem.class)
            .list();
    String code = h.eligible ? PackageCode.value(id, h.version) : null;
    return new PackageDetail(h, items, code, code == null ? List.of() : PackageCode.rows(code));
  }

  private void emit(UUID tenant, UUID key, PackageSummary unit, String action) {
    db.sql(
            """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,?,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'grossG',?::bigint))
 """)
        .params(tenant, unit.id, unit.version, action, key, unit.siteId, unit.grossG)
        .update();
  }

  @PostMapping
  Journal.Receipt pack(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody PackCommand r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant, actor, key, "PackageSealed", r.reason, r, () -> seal(tenant, key, r));
  }

  private Journal.Change seal(UUID tenant, UUID key, PackCommand r) {
    var ids = r.items.stream().map(PackItem::taskId).toList();
    if (ids.size() != new HashSet<>(ids).size()) throw new ResponseStatusException(BAD_REQUEST);
    if (r.fragile && r.maxStackG != 0) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    String scope =
        " where tenant_id=:tenant and site_id=:site and id in (:ids) and state='STAGED' order by id";
    var reservations =
        db.sql("select reservation_id from pick_task" + scope)
            .param("tenant", tenant)
            .param("site", r.siteId)
            .param("ids", ids)
            .query(UUID.class)
            .list();
    if (reservations.size() != ids.size()) throw new ResponseStatusException(CONFLICT);
    stock.lock(tenant, r.siteId, reservations);
    db.sql("select id from pick_task" + scope + " for update")
        .param("tenant", tenant)
        .param("site", r.siteId)
        .param("ids", ids)
        .query(UUID.class)
        .list();
    var rows =
        db.sql(
                "select * from pack_source where tenant_id=:tenant and site_id=:site and task_id in (:ids)")
            .param("tenant", tenant)
            .param("site", r.siteId)
            .param("ids", ids)
            .query(PackSource.class)
            .list();
    if (rows.size() != ids.size()) throw new ResponseStatusException(CONFLICT);
    var first = rows.getFirst();
    var byId = new HashMap<UUID, PackSource>();
    rows.forEach(s -> byId.put(s.taskId, s));
    var load = new ArrayList<UnitFit.Item>();
    for (var i : r.items) {
      var s = byId.get(i.taskId);
      if (s.version != i.version || s.quantity - s.packed < i.quantity)
        throw new ResponseStatusException(CONFLICT);
      if (!Objects.equals(s.orderId, first.orderId)
          || !s.staging.equals(first.staging)
          || !s.temperature.equals(first.temperature)
          || (s.orderId == null && !s.reservationId.equals(first.reservationId)))
        throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
      load.add(
          new UnitFit.Item(s.widthMm, s.heightMm, s.depthMm, s.massG, s.maxStackG, i.quantity));
    }
    long gross =
        UnitFit.gross(r.widthMm, r.heightMm, r.depthMm, r.tareG, r.maxGrossG, r.fragile, load);
    var id = UUID.randomUUID();
    db.sql(
            """
 insert into handling_unit(tenant_id,id,site_id,staging,order_id,kind,width_mm,depth_mm,height_mm,tare_g,gross_g,max_gross_g,fragile,orientation,max_stack_g,temperature)
 values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
 """)
        .params(
            tenant,
            id,
            r.siteId,
            first.staging,
            first.orderId,
            r.kind.name(),
            r.widthMm,
            r.depthMm,
            r.heightMm,
            r.tareG,
            gross,
            r.maxGrossG,
            r.fragile,
            r.orientation.name(),
            r.maxStackG,
            first.temperature)
        .update();
    for (var i : r.items) {
      var s = byId.get(i.taskId);
      db.sql(
              "insert into packed_line(tenant_id,unit_id,task_id,quantity,unit_mass_g,product_version) values(?,?,?,?,?,?)")
          .params(tenant, id, s.taskId, i.quantity, s.massG, s.productVersion)
          .update();
    }
    var unit = get(tenant, r.siteId, id, false);
    if (!unit.eligible) throw new ResponseStatusException(CONFLICT);
    emit(tenant, key, unit, "PackageSealed");
    return new Journal.Change(id, rows, unit);
  }

  @PostMapping("/{id}/reopen")
  Journal.Receipt reopen(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody ReopenPackage r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "PackageReopened",
        r.reason,
        List.of(id, r),
        () -> {
          var old = get(tenant, r.siteId, id, true);
          if (!old.state.equals("SEALED") || old.version != r.version)
            throw new ResponseStatusException(CONFLICT);
          db.sql(
                  "update handling_unit set state='REOPENED',version=version+1,closed_at=clock_timestamp() where tenant_id=? and id=?")
              .params(tenant, id)
              .update();
          var unit = get(tenant, r.siteId, id, false);
          emit(tenant, key, unit, "PackageReopened");
          return new Journal.Change(id, old, unit);
        });
  }
}
