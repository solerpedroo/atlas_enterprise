package com.atlas.manufacturing;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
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
@RequestMapping("/api/v1/manufacturing/boms")
class Materials {
  private final JdbcClient db;
  private final Access access;
  private final SiteAccess sites;
  private final Journal journal;

  Materials(JdbcClient db, Access access, SiteAccess sites, Journal journal) {
    this.db = db;
    this.access = access;
    this.sites = sites;
    this.journal = journal;
  }

  record BomLine(
      @NotNull UUID componentId,
      @NotBlank @Pattern(regexp = "UN|G|ML") String uom,
      @Min(1) @Max(1000000) int quantity) {}

  record PublishBom(
      @NotNull UUID siteId,
      @NotNull UUID productId,
      @NotBlank @Pattern(regexp = "UN|G|ML") String uom,
      @NotNull LocalDate effectiveFrom,
      @Min(1) @Max(10000) int yieldBps,
      @NotNull @Min(0) Integer version,
      @NotBlank @Size(max = 200) String reason,
      @NotEmpty @Size(max = 100) List<@NotNull @Valid BomLine> lines) {}

  record Head(UUID id, int version, LocalDate effectiveFrom) {}

  record BomRow(
      UUID id,
      int version,
      LocalDate effectiveFrom,
      boolean currentVersion,
      int yieldBps,
      UUID componentId,
      String sku,
      String uom,
      int quantity) {}

  record BomHistory(LocalDate today, int latest, List<BomRow> rows) {}

  private LocalDate day(UUID tenant, UUID site, boolean write) {
    return db.sql(
            "select (now() at time zone zone)::date from site where tenant_id=? and id=? and active and kind='FACTORY'"
                + (write ? " for share" : ""))
        .params(tenant, site)
        .query(LocalDate.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  private Optional<Head> latest(UUID tenant, UUID site, UUID product) {
    return db.sql(
            "select id,version,effective_from from bom_version where tenant_id=? and site_id=? and product_id=? order by version desc limit 1")
        .params(tenant, site, product)
        .query(Head.class)
        .optional();
  }

  @GetMapping
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public BomHistory bomHistory(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam UUID productId,
      @RequestParam(defaultValue = "0") int page) {
    if (!Set.of("ADMIN", "PLANNER", "AUDITOR", "SUPERVISOR")
        .contains(access.require(jwt, tenant, false).role()))
      throw new ResponseStatusException(FORBIDDEN);
    sites.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    LocalDate today = day(tenant, siteId, false);
    if (!db.sql("select exists(select from product where tenant_id=? and id=?)")
        .params(tenant, productId)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(NOT_FOUND);
    var rows =
        db.sql(
                """
    with selected as (select * from bom_period where tenant_id=? and site_id=? and product_id=?
       order by version desc limit 10 offset ?)
    select b.id,b.version,b.effective_from,b.validity @> ?::date current_version,b.yield_bps,
       c.component_id,p.sku,c.uom,c.quantity
    from selected b join bom_component c on c.tenant_id=b.tenant_id and c.bom_id=b.id
    join product p on p.tenant_id=c.tenant_id and p.id=c.component_id order by b.version desc,p.sku
    """)
            .params(tenant, siteId, productId, page * 10, today)
            .query(BomRow.class)
            .list();
    return new BomHistory(
        today, latest(tenant, siteId, productId).map(Head::version).orElse(0), rows);
  }

  @PostMapping
  Journal.Receipt publish(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody PublishBom r) {
    access.require(jwt, tenant, true);
    var actor = sites.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant, actor, key, "BomPublished", r.reason, r, () -> insert(tenant, key, r));
  }

  private Journal.Change insert(UUID tenant, UUID key, PublishBom r) {
    db.sql("select set_config('statement_timeout','5s',true)").query(String.class).single();
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("bom:" + tenant + ":" + r.siteId)
        .query((rs, n) -> true)
        .single();
    var today = day(tenant, r.siteId, true);
    var prior = latest(tenant, r.siteId, r.productId);
    if (prior.map(Head::version).orElse(0).intValue() != r.version)
      throw new ResponseStatusException(CONFLICT);
    if (r.effectiveFrom.isBefore(today)
        || r.effectiveFrom.isAfter(today.plusYears(5))
        || prior.filter(h -> h.effectiveFrom.isAfter(r.effectiveFrom)).isPresent())
      throw new ResponseStatusException(
          UNPROCESSABLE_ENTITY, "Vigência anterior à versão mais recente ou fora do horizonte.");
    var units = new TreeMap<UUID, String>();
    units.put(r.productId, r.uom);
    for (var line : r.lines)
      if (units.put(line.componentId, line.uom) != null)
        throw new ResponseStatusException(
            UNPROCESSABLE_ENTITY, "Componente repetido ou igual ao produto.");
    var products =
        db.sql(
                "select id,uom from product where tenant_id=:tenant and active and id in (:ids) order by id for share")
            .param("tenant", tenant)
            .param("ids", units.keySet())
            .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2)))
            .list();
    if (products.size() != units.size()) throw new ResponseStatusException(NOT_FOUND);
    if (!units.entrySet().containsAll(products))
      throw new ResponseStatusException(
          UNPROCESSABLE_ENTITY, "Unidade incompatível com o produto.");
    UUID id =
        db.sql(
                """
    insert into bom_version(tenant_id,site_id,product_id,uom,version,effective_from,yield_bps)
    values(?,?,?,?,?,?,?) returning id
    """)
            .params(
                tenant, r.siteId, r.productId, r.uom, r.version + 1, r.effectiveFrom, r.yieldBps)
            .query(UUID.class)
            .single();
    for (var line : r.lines)
      db.sql(
              "insert into bom_component(tenant_id,bom_id,component_id,uom,quantity) values(?,?,?,?,?)")
          .params(tenant, id, line.componentId, line.uom, line.quantity)
          .update();
    if (cyclic(tenant, r.siteId, id, r.productId))
      throw new ResponseStatusException(
          UNPROCESSABLE_ENTITY, "A composição cria um ciclo em uma vigência atual ou futura.");
    db.sql(
            """
    insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
    select tenant_id,id,version,'BomPublished',current_setting('atlas.correlation_id')::uuid,?,
    jsonb_build_object('siteId',site_id,'productId',product_id,'effectiveFrom',effective_from,'yieldBps',yield_bps)
    from bom_version where tenant_id=? and id=?
    """)
        .params(key, tenant, id)
        .update();
    return new Journal.Change(id, prior.orElse(null), new Head(id, r.version + 1, r.effectiveFrom));
  }

  // Only the common validity interval of every edge on a path can close a cycle.
  private boolean cyclic(UUID tenant, UUID site, UUID id, UUID product) {
    return db.sql(
            """
    with recursive edges as (
      select b.id,b.product_id,c.component_id,b.validity from bom_period b
      join bom_component c on c.tenant_id=b.tenant_id and c.bom_id=b.id
      where b.tenant_id=? and b.site_id=? and not isempty(b.validity)
    ), reach(node,span) as (
      select component_id,validity from edges where id=?
      union
      select e.component_id,r.span * e.validity from reach r join edges e on e.product_id=r.node
      where r.span && e.validity
    ) select exists(select from reach where node=?)
    """)
        .params(tenant, site, id, product)
        .query(Boolean.class)
        .single();
  }
}
