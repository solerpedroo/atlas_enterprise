package com.atlas.demand;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.demand.DemandProjection.*;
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
@RequestMapping("/api/v1/demand")
class Demand {
  private final JdbcClient db;
  private final Access access;
  private final SiteAccess sites;
  private final Journal journal;

  Demand(JdbcClient db, Access access, SiteAccess sites, Journal journal) {
    this.db = db;
    this.access = access;
    this.sites = sites;
    this.journal = journal;
  }

  enum Kind {
    OBSERVED,
    PLAN
  }

  record Reading(
      @NotNull UUID siteId,
      @NotNull UUID productId,
      @NotNull LocalDate day,
      @NotNull Kind kind,
      @NotNull @Min(0) @Max(1000000000) Long quantity,
      @Min(0) int version,
      @NotBlank @Size(max = 200) String reason) {}

  record Supply(LocalDate day, long quantity) {}

  private LocalDate today(UUID tenant, UUID site, UUID product, boolean write) {
    return db.sql(
            """
   select (now() at time zone w.zone)::date from site w join product p on p.tenant_id=w.tenant_id
   where w.tenant_id=? and w.id=? and p.id=? and w.kind in ('FACTORY','DC') and w.active and p.active
   """
                + (write ? " for share of w,p" : ""))
        .params(tenant, site, product)
        .query(LocalDate.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @PostMapping
  Journal.Receipt record(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Reading r) {
    if (!Set.of("ADMIN", "PLANNER").contains(access.require(jwt, tenant, false).role()))
      throw new ResponseStatusException(FORBIDDEN);
    var actor = sites.require(jwt, tenant, r.siteId, false);
    return journal.run(
        tenant,
        actor,
        key,
        "DemandRevised",
        r.reason,
        r,
        () -> {
          var start = today(tenant, r.siteId, r.productId, true);
          if ((r.kind == Kind.OBSERVED) != r.day.isBefore(start)
              || r.day.isBefore(start.minusDays(730))
              || r.day.isAfter(start.plusDays(365)))
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var old =
              db.sql(
                      """
    select day,quantity,version from demand_revision where tenant_id=? and site_id=? and product_id=? and day=? and kind=?
    order by version desc limit 1
    """)
                  .params(tenant, r.siteId, r.productId, r.day, r.kind.name())
                  .query(Revision.class)
                  .optional();
          if (old.map(Revision::version).orElse(0) != r.version)
            throw new ResponseStatusException(CONFLICT);
          var id =
              db.sql(
                      """
    insert into demand_revision(tenant_id,site_id,product_id,day,kind,quantity,version)
    values(?,?,?,?,?,?,?) returning id
    """)
                  .params(
                      tenant,
                      r.siteId,
                      r.productId,
                      r.day,
                      r.kind.name(),
                      r.quantity,
                      r.version + 1)
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
    insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
    select tenant_id,id,version,'DemandRevised',current_setting('atlas.correlation_id')::uuid,?,
    jsonb_build_object('siteId',site_id,'productId',product_id,'day',day,'kind',kind,'quantity',quantity)
    from demand_revision where tenant_id=? and id=?
    """)
              .params(key, tenant, id)
              .update();
          return new Journal.Change(
              id, old.orElse(null), new Revision(r.day, r.quantity, r.version + 1));
        });
  }

  private List<Revision> revisions(
      UUID tenant, UUID site, UUID sku, Kind kind, LocalDate from, LocalDate until) {
    return db.sql(
            """
   select distinct on (day) day,quantity,version from demand_revision
   where tenant_id=? and site_id=? and product_id=? and kind=? and day>=? and day<? order by day,version desc
   """)
        .params(tenant, site, sku, kind.name(), from, until)
        .query(Revision.class)
        .list();
  }

  @GetMapping
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public Projection project(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam UUID productId,
      @RequestParam(defaultValue = "7") int window,
      @RequestParam(defaultValue = "14") int horizon,
      @RequestParam(defaultValue = "28") int history) {
    if (!Set.of("ADMIN", "PLANNER", "AUDITOR").contains(access.require(jwt, tenant, false).role()))
      throw new ResponseStatusException(FORBIDDEN);
    sites.require(jwt, tenant, siteId, false);
    if (window < 1 || window > 90 || horizon < 1 || horizon > 366 || history < 1 || history > 365)
      throw new ResponseStatusException(BAD_REQUEST);
    var start = today(tenant, siteId, productId, false);
    var end = start.plusDays(horizon);
    var orders =
        db.sql(
                """
   select o.promised_on as day,sum(l.quantity)::bigint confirmed,sum(l.allocated)::bigint allocated
   from order_position l join sales_order o on l.tenant_id=o.tenant_id and l.order_id=o.id
   where l.tenant_id=? and l.site_id=? and l.product_id=? and o.stage='CONFIRMED' and o.promised_on<?
   group by o.promised_on
   """)
            .params(tenant, siteId, productId, end)
            .query(Sales.class)
            .list();
    var free = new HashMap<LocalDate, Long>();
    db.sql(
            """
   select b.expires_on as day,sum(s.physical-s.blocked-s.reserved)::bigint quantity
   from stock s join inventory_lot b on b.tenant_id=s.tenant_id and b.id=s.lot_id
   where s.tenant_id=? and s.site_id=? and b.product_id=? and s.physical>s.reserved+s.blocked
   and (b.expires_on is null or b.expires_on>=?) group by b.expires_on
   """)
        .params(tenant, siteId, productId, start)
        .query(Supply.class)
        .list()
        .forEach(s -> free.put(s.day == null ? LocalDate.MAX : s.day, s.quantity));
    var receipts = new HashMap<LocalDate, Long>();
    db.sql(
            """
   select expected_on as day,sum(quantity-received)::bigint quantity from purchase_schedule
   where tenant_id=? and site_id=? and product_id=? and status in ('ORDERED','PARTIAL_RECEIPT') and expected_on>=? and expected_on<?
   group by expected_on
   """)
        .params(tenant, siteId, productId, start, end)
        .query(Supply.class)
        .list()
        .forEach(s -> receipts.put(s.day, s.quantity));
    return DemandProjection.project(
        start,
        window,
        horizon,
        history,
        revisions(
            tenant, siteId, productId, Kind.OBSERVED, start.minusDays(history + window), start),
        revisions(tenant, siteId, productId, Kind.PLAN, start, end),
        orders,
        free,
        receipts);
  }
}
