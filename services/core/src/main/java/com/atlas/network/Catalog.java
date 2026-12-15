package com.atlas.network;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.audit.Journal.*;
import com.atlas.identity.Access;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class Catalog {
  private final JdbcClient db;
  private final Access access;
  private final Journal journal;

  Catalog(JdbcClient db, Access access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record Site(
      UUID id,
      String code,
      String name,
      String kind,
      double longitude,
      double latitude,
      String zone,
      boolean active,
      long version,
      UUID mainLocation,
      int capacityKg,
      String weekdays,
      LocalTime opens,
      LocalTime closes) {}

  record NewSite(
      @NotNull @Pattern(regexp = "[A-Z0-9_-]{1,32}") String code,
      @NotBlank @Size(max = 120) String name,
      @NotNull @Pattern(regexp = "FACTORY|DC|TERMINAL|DESTINATION|SUPPLIER") String kind,
      @NotNull @Min(-180) @Max(180) Double longitude,
      @NotNull @Min(-90) @Max(90) Double latitude,
      @NotBlank String zone) {}

  record NewProduct(
      @NotNull @Pattern(regexp = "[A-Z0-9_-]{1,40}") String sku,
      @NotBlank @Size(max = 120) String name,
      @NotNull @Pattern(regexp = "UN|G|ML") String uom,
      @Positive int massG,
      @Positive int widthMm,
      @Positive int heightMm,
      @Positive int depthMm,
      @PositiveOrZero long costCents,
      @PositiveOrZero long safety,
      @PositiveOrZero int leadDays,
      @NotBlank @Size(max = 80) String packaging,
      @PositiveOrZero long maxStackG,
      @NotNull @Pattern(regexp = "AMBIENT|CHILLED|FROZEN") String temperature,
      boolean perishable) {}

  record Product(
      UUID id,
      String sku,
      String name,
      String uom,
      int massG,
      int widthMm,
      int heightMm,
      int depthMm,
      long costCents,
      long safety,
      int leadDays,
      String packaging,
      long maxStackG,
      String temperature,
      boolean perishable,
      long version,
      boolean active) {}

  private int offset(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  @GetMapping("/sites")
  List<Site> sites(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, false);
    return db.sql(
            """
 select s.id,s.code,s.name,s.kind,st_x(s.coordinates) longitude,st_y(s.coordinates) latitude,s.zone,s.active,s.version,l.id main_location,s.capacity_kg,s.weekdays,s.opens,s.closes
 from site s join site_grant g on s.tenant_id=g.tenant_id and g.site_id=s.id
 join location l on l.tenant_id=s.tenant_id and l.site_id=s.id and l.code='MAIN'
 where s.tenant_id=? and g.subject=? order by s.code limit 50 offset ?
 """)
        .params(tenant, UUID.fromString(jwt.getSubject()), offset(page))
        .query(Site.class)
        .list();
  }

  @PostMapping("/sites")
  Receipt createSite(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody NewSite site) {
    access.require(jwt, tenant, true);
    if (!ZoneId.getAvailableZoneIds().contains(site.zone))
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    var actor = UUID.fromString(jwt.getSubject());
    return journal.run(
        tenant,
        actor,
        key,
        "SiteCreated",
        "Cadastro",
        site,
        () -> {
          var id = UUID.randomUUID();
          db.sql(
                  "insert into site(tenant_id,id,code,name,kind,coordinates,zone) values(?,?,?,?,?,st_setsrid(st_makepoint(?,?),4326),?)")
              .params(
                  tenant,
                  id,
                  site.code,
                  site.name,
                  site.kind,
                  site.longitude,
                  site.latitude,
                  site.zone)
              .update();
          db.sql("insert into location(tenant_id,site_id,code) values(?,?,'MAIN')")
              .params(tenant, id)
              .update();
          db.sql("insert into site_grant values(?,?,?)").params(tenant, actor, id).update();
          if (Set.of("DESTINATION", "SUPPLIER").contains(site.kind))
            db.sql("insert into partner(tenant_id,site_id,kind) values(?,?,?)")
                .params(tenant, id, site.kind.equals("SUPPLIER") ? "SUPPLIER" : "CUSTOMER")
                .update();
          return new Change(id, null, site);
        });
  }

  @GetMapping("/products")
  List<Product> products(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, false);
    return db.sql("select * from product where tenant_id=? order by sku limit 50 offset ?")
        .params(tenant, offset(page))
        .query(Product.class)
        .list();
  }

  @PostMapping("/products")
  Receipt createProduct(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody NewProduct p) {
    access.require(jwt, tenant, true);
    return journal.run(
        tenant,
        UUID.fromString(jwt.getSubject()),
        key,
        "ProductCreated",
        "Cadastro",
        p,
        () -> {
          UUID id = UUID.randomUUID();
          db.sql(
                  "insert into product(tenant_id,id,sku,name,uom,mass_g,width_mm,height_mm,depth_mm,cost_cents,safety,lead_days,packaging,max_stack_g,temperature,perishable) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
              .params(
                  tenant,
                  id,
                  p.sku,
                  p.name,
                  p.uom,
                  p.massG,
                  p.widthMm,
                  p.heightMm,
                  p.depthMm,
                  p.costCents,
                  p.safety,
                  p.leadDays,
                  p.packaging,
                  p.maxStackG,
                  p.temperature,
                  p.perishable)
              .update();
          return new Change(id, null, p);
        });
  }

  record Revision(
      @Positive long version,
      @NotNull @Valid NewProduct product,
      boolean active,
      @NotBlank @Size(max = 200) String reason) {}

  @PostMapping("/products/{id}/revise")
  Receipt revise(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Revision revision) {
    access.require(jwt, tenant, true);
    return journal.run(
        tenant,
        UUID.fromString(jwt.getSubject()),
        key,
        "ProductRevised",
        revision.reason,
        List.of(id, revision),
        () -> {
          var previous =
              db.sql("select * from product where tenant_id=? and id=? for update")
                  .params(tenant, id)
                  .query(Product.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          var p = revision.product;
          if (!p.sku.equals(previous.sku)
              || !p.uom.equals(previous.uom)
              || p.perishable != previous.perishable)
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          if (previous.version != revision.version) throw new ResponseStatusException(CONFLICT);
          db.sql(
                  """
 update product set name=?,mass_g=?,width_mm=?,height_mm=?,depth_mm=?,cost_cents=?,safety=?,lead_days=?,packaging=?,max_stack_g=?,temperature=?,active=?,version=version+1
 where tenant_id=? and id=?
 """)
              .params(
                  p.name,
                  p.massG,
                  p.widthMm,
                  p.heightMm,
                  p.depthMm,
                  p.costCents,
                  p.safety,
                  p.leadDays,
                  p.packaging,
                  p.maxStackG,
                  p.temperature,
                  revision.active,
                  tenant,
                  id)
              .update();
          return new Change(id, previous, revision);
        });
  }
}
