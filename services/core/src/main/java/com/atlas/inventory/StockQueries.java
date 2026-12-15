package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import com.atlas.identity.SiteAccess;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/inventory")
class StockQueries {
  private final SiteAccess access;
  private final JdbcClient db;

  StockQueries(SiteAccess access, JdbcClient db) {
    this.access = access;
    this.db = db;
  }

  record Incoming(
      UUID id, String sku, String lot, String uom, long quantity, long arrived, long remaining) {}

  record Risk(
      UUID productId,
      String sku,
      String uom,
      long available,
      long safety,
      long expired,
      long expiring,
      Integer oldestDays,
      long usage30,
      Double coverageDays,
      Long excess) {}

  private int offset(int page) {
    if (page < 0 || page > 100000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  @GetMapping("/incoming")
  List<Incoming> incoming(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select t.id,p.sku,l.code lot,p.uom,t.quantity,t.arrived,t.quantity-t.arrived remaining
 from transfer t join location destination on destination.tenant_id=t.tenant_id and destination.id=t.destination
 join stock s on s.tenant_id=t.tenant_id and s.id=t.source
 join inventory_lot l on l.tenant_id=t.tenant_id and l.id=s.lot_id
 join product p on p.tenant_id=t.tenant_id and p.id=l.product_id
 where t.tenant_id=? and destination.site_id=? and t.arrived<t.quantity
 order by t.id limit 50 offset ?
 """)
        .params(tenant, siteId, offset(page))
        .query(Incoming.class)
        .list();
  }

  @GetMapping("/risks")
  List<Risk> risks(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 with positions as (
 select l.product_id,l.expires_on,l.created_at,s.physical,s.reserved,s.blocked,(now() at time zone w.zone)::date today,
 coalesce(usage.units,0) usage30
 from stock s join inventory_lot l on l.id=s.lot_id and l.tenant_id=s.tenant_id
 join site w on w.tenant_id=s.tenant_id and w.id=s.site_id
 left join lateral (
   select -sum(m.physical_delta) units from stock_movement m
   where m.tenant_id=s.tenant_id and m.stock_id=s.id and m.kind in ('CONSUME','SHIP')
   and m.occurred_at>=(((now() at time zone w.zone)::date-29)::timestamp at time zone w.zone)
   and m.occurred_at<=statement_timestamp()
 ) usage on true
 where s.tenant_id=? and s.site_id=?
 ), totals as (
 select p.id product_id,p.sku,p.uom,p.safety,p.lead_days,count(x.product_id)>0 tracked,
 coalesce(sum(case when x.expires_on<x.today then 0 else x.physical-x.reserved-x.blocked end),0)::bigint available,
 sum(case when x.expires_on<x.today then x.physical else 0 end)::bigint expired,
 sum(case when x.expires_on between x.today and x.today+30 then x.physical else 0 end)::bigint expiring,
 max(floor(extract(epoch from (now()-x.created_at))/86400)) filter(where x.physical>0)::int oldest_days,
 coalesce(sum(x.usage30),0)::bigint usage30
 from product p left join positions x on x.product_id=p.id where p.tenant_id=? and (p.active or x.product_id is not null)
 group by p.tenant_id,p.id
 )
 select *,round(available*30.0/nullif(usage30,0),2) coverage_days,
 case when usage30>0 then greatest(0,available-safety-ceil(usage30::numeric*lead_days/30))::bigint end excess
 from totals order by tracked desc,sku limit 50 offset ?
 """)
        .params(tenant, siteId, tenant, offset(page))
        .query(Risk.class)
        .list();
  }
}
