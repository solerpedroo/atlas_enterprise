package com.atlas.warehouse;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.SiteAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/warehouse")
class Warehouse {
  private final JdbcClient db;
  private final Journal journal;
  private final SiteAccess access;

  Warehouse(JdbcClient db, Journal journal, SiteAccess access) {
    this.db = db;
    this.journal = journal;
    this.access = access;
  }

  record Dimensions(int widthMm, int depthMm, int heightMm, int revision) {}

  record WarehousePlace(
      UUID id,
      String code,
      String kind,
      String area,
      String rack,
      Integer tier,
      int xMm,
      int zMm,
      int yMm,
      int widthMm,
      int depthMm,
      int heightMm,
      Long maxMassG,
      String temperature,
      String allowedSku,
      long usedMassG,
      long usedVolumeMm3,
      long lots,
      LocalDate nearestExpiry,
      boolean matches) {}

  record WarehouseLayout(
      UUID siteId,
      Dimensions floor,
      long cursor,
      java.time.Instant time,
      LocalDate siteDate,
      List<WarehousePlace> places) {}

  private record Reading(java.time.Instant time, LocalDate siteDate) {}

  record StoredLot(
      UUID stockId,
      UUID lotId,
      String sku,
      String lot,
      LocalDate expiresOn,
      long physical,
      long reserved,
      long blocked,
      long massG,
      long volumeMm3) {}

  private Dimensions dimensions(UUID tenant, UUID site, boolean lock) {
    return db.sql(
            "select width_mm,depth_mm,height_mm,revision from warehouse_floor where tenant_id=? and site_id=?"
                + (lock ? " for update" : ""))
        .params(tenant, site)
        .query(Dimensions.class)
        .optional()
        .orElse(null);
  }

  @GetMapping("/layout")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  WarehouseLayout layout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "") String sku) {
    access.require(jwt, tenant, siteId, false);
    if (sku.length() > 40) throw new ResponseStatusException(BAD_REQUEST);
    var floor = dimensions(tenant, siteId, false);
    long cursor =
        db.sql("select revision from inventory_cursor where tenant_id=? and site_id=?")
            .params(tenant, siteId)
            .query(Long.class)
            .optional()
            .orElse(0L);
    var places =
        db.sql(
                """
 select b.*,p.sku allowed_sku,coalesce(v.mass,0) used_mass_g,coalesce(v.volume,0) used_volume_mm3,v.lots,v.nearest_expiry,
 coalesce(v.matches,false) matches
 from warehouse_place b left join product p on p.tenant_id=b.tenant_id and p.id=b.product_id
 cross join lateral (
 select sum(mass_g)::bigint mass,sum(volume_mm3)::bigint volume,count(*) lots,min(expires_on) nearest_expiry,
 bool_or(starts_with(sku,upper(?))) matches from warehouse_load where tenant_id=b.tenant_id and location_id=b.id
 ) v where b.tenant_id=? and b.site_id=? order by b.code
 """)
            .params(sku.trim(), tenant, siteId)
            .query(WarehousePlace.class)
            .list();
    var reading =
        db.sql(
                "select now() as time,(now() at time zone zone)::date as site_date from site where tenant_id=? and id=?")
            .params(tenant, siteId)
            .query(Reading.class)
            .single();
    return new WarehouseLayout(siteId, floor, cursor, reading.time, reading.siteDate, places);
  }

  @GetMapping("/places/{id}")
  List<StoredLot> contents(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID id,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 100000) throw new ResponseStatusException(BAD_REQUEST);
    if (!db.sql(
            "select exists(select from warehouse_place where tenant_id=? and site_id=? and id=?)")
        .params(tenant, siteId, id)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(NOT_FOUND);
    return db.sql(
            "select stock_id,lot_id,sku,lot,expires_on,physical,reserved,blocked,mass_g::bigint,volume_mm3::bigint from warehouse_load where tenant_id=? and location_id=? order by expires_on nulls last,sku,stock_id limit 50 offset ?")
        .params(tenant, id, page * 50)
        .query(StoredLot.class)
        .list();
  }

  record FloorCommand(
      @NotNull UUID siteId,
      @PositiveOrZero int revision,
      @Min(1000) @Max(200000) int widthMm,
      @Min(1000) @Max(200000) int depthMm,
      @Min(1000) @Max(30000) int heightMm,
      @NotBlank @Size(max = 200) String reason) {}

  private void lockSite(UUID tenant, UUID site) {
    if (!db.sql(
            "select active and kind in ('FACTORY','DC') from site where tenant_id=? and id=? for share")
        .params(tenant, site)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(CONFLICT);
  }

  private void event(UUID tenant, UUID key, UUID site, UUID id, int revision) {
    db.sql(
            """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,?,'WarehouseLayoutChanged',current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'resourceId',?::uuid))
 """)
        .params(tenant, site, revision, key, site, id)
        .update();
  }

  @PostMapping("/floor")
  Journal.Receipt floor(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody FloorCommand r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "WarehouseSized",
        r.reason,
        r,
        () -> {
          lockSite(tenant, r.siteId);
          var before = dimensions(tenant, r.siteId, true);
          if (before == null) {
            if (r.revision != 0) throw new ResponseStatusException(CONFLICT);
            db.sql(
                    "insert into warehouse_floor(tenant_id,site_id,width_mm,depth_mm,height_mm) values(?,?,?,?,?)")
                .params(tenant, r.siteId, r.widthMm, r.depthMm, r.heightMm)
                .update();
          } else {
            if (r.revision != before.revision) throw new ResponseStatusException(CONFLICT);
            db.sql(
                    "update warehouse_floor set width_mm=?,depth_mm=?,height_mm=?,revision=revision+1 where tenant_id=? and site_id=?")
                .params(r.widthMm, r.depthMm, r.heightMm, tenant, r.siteId)
                .update();
          }
          event(tenant, key, r.siteId, r.siteId, r.revision + 1);
          return new Journal.Change(r.siteId, before, dimensions(tenant, r.siteId, false));
        });
  }

  record PlaceCommand(
      @NotNull UUID siteId,
      @Positive int revision,
      UUID id,
      @NotNull @Pattern(regexp = "[A-Z0-9_-]{1,32}") String code,
      @NotNull @Pattern(regexp = "BIN|STAGING|DOCK|AISLE") String kind,
      @NotNull @Pattern(regexp = "[A-Z0-9_-]{1,32}") String area,
      @Pattern(regexp = "[A-Z0-9_-]{1,32}") String rack,
      @Min(1) @Max(100) Integer tier,
      @Min(0) @Max(200000) int xMm,
      @Min(0) @Max(200000) int zMm,
      @Min(0) @Max(30000) int yMm,
      @Positive @Max(200000) int widthMm,
      @Positive @Max(200000) int depthMm,
      @Positive @Max(30000) int heightMm,
      @Positive @Max(1000000000000L) Long maxMassG,
      @Pattern(regexp = "AMBIENT|CHILLED|FROZEN") String temperature,
      @Pattern(regexp = "[A-Z0-9_-]{1,40}") String allowedSku,
      @NotBlank @Size(max = 200) String reason) {}

  @PostMapping("/places")
  Journal.Receipt save(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody PlaceCommand r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "WarehousePlaceSaved",
        r.reason,
        r,
        () -> {
          lockSite(tenant, r.siteId);
          var floor = dimensions(tenant, r.siteId, true);
          if (floor == null || r.revision != floor.revision)
            throw new ResponseStatusException(CONFLICT);
          boolean bin = r.kind.equals("BIN"), storage = bin || r.kind.equals("STAGING");
          if (r.code.equals("MAIN")
              || bin != (r.rack != null)
              || bin != (r.tier != null)
              || !bin && r.yMm != 0
              || storage != (r.maxMassG != null)
              || storage != (r.temperature != null)
              || !storage && r.allowedSku != null
              || (long) r.xMm + r.widthMm > floor.widthMm
              || (long) r.zMm + r.depthMm > floor.depthMm
              || (long) r.yMm + r.heightMm > floor.heightMm)
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          UUID product =
              r.allowedSku == null
                  ? null
                  : db.sql(
                          """
 select id from product where tenant_id=? and sku=? and active and temperature=? and mass_g<=?
 and width_mm<=? and depth_mm<=? and height_mm<=? for share
 """)
                      .params(
                          tenant,
                          r.allowedSku,
                          r.temperature,
                          r.maxMassG,
                          r.widthMm,
                          r.depthMm,
                          r.heightMm)
                      .query(UUID.class)
                      .optional()
                      .orElseThrow(() -> new ResponseStatusException(UNPROCESSABLE_ENTITY));
          UUID id = r.id == null ? UUID.randomUUID() : r.id;
          Map<String, Object> before = null;
          if (r.id == null) {
            if (db.sql("select count(*) from warehouse_place where tenant_id=? and site_id=?")
                    .params(tenant, r.siteId)
                    .query(Integer.class)
                    .single()
                >= 5000) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
            if (storage)
              db.sql("insert into location(tenant_id,site_id,id,code) values(?,?,?,?)")
                  .params(tenant, r.siteId, id, r.code)
                  .update();
            db.sql(
                    """
 insert into warehouse_place(tenant_id,site_id,id,code,kind,location_id,area,rack,tier,x_mm,z_mm,y_mm,width_mm,depth_mm,height_mm,max_mass_g,temperature,product_id)
 values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
 """)
                .params(
                    tenant,
                    r.siteId,
                    id,
                    r.code,
                    r.kind,
                    storage ? id : null,
                    r.area,
                    r.rack,
                    r.tier,
                    r.xMm,
                    r.zMm,
                    r.yMm,
                    r.widthMm,
                    r.depthMm,
                    r.heightMm,
                    r.maxMassG,
                    r.temperature,
                    product)
                .update();
          } else {
            before =
                db
                    .sql(
                        "select * from warehouse_place where tenant_id=? and site_id=? and id=? and code=? and kind=? for update")
                    .params(tenant, r.siteId, id, r.code, r.kind)
                    .query()
                    .listOfRows()
                    .stream()
                    .findFirst()
                    .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
            db.sql(
                    """
 update warehouse_place set area=?,rack=?,tier=?,x_mm=?,z_mm=?,y_mm=?,width_mm=?,depth_mm=?,height_mm=?,max_mass_g=?,temperature=?,product_id=?
 where tenant_id=? and site_id=? and id=?
 """)
                .params(
                    r.area,
                    r.rack,
                    r.tier,
                    r.xMm,
                    r.zMm,
                    r.yMm,
                    r.widthMm,
                    r.depthMm,
                    r.heightMm,
                    r.maxMassG,
                    r.temperature,
                    product,
                    tenant,
                    r.siteId,
                    id)
                .update();
          }
          db.sql("update warehouse_floor set revision=revision+1 where tenant_id=? and site_id=?")
              .params(tenant, r.siteId)
              .update();
          event(tenant, key, r.siteId, id, r.revision + 1);
          return new Journal.Change(id, before, Map.of("revision", r.revision + 1, "id", id));
        });
  }
}
