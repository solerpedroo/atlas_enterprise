package com.atlas.warehouse;

import com.atlas.identity.SiteAccess;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/warehouse/report")
class WarehouseReport {
  private final JdbcClient db;
  private final SiteAccess sites;

  WarehouseReport(JdbcClient db, SiteAccess sites) {
    this.db = db;
    this.sites = sites;
  }

  record FlowTotals(
      Instant asOf,
      long staged,
      long approvedShort,
      long pending,
      long stale,
      long packages,
      long checks) {}

  record Variance(
      UUID taskId,
      String sku,
      String lot,
      String location,
      long requested,
      long found,
      long expected,
      long counted,
      String state,
      Instant openedAt) {}

  record Overdue(String kind, UUID id, String location, Instant dueAt) {}

  record WarehouseMetrics(
      int hours, FlowTotals totals, List<Variance> differences, List<Overdue> overdue) {}

  @GetMapping
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 8)
  WarehouseMetrics report(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "24") int hours,
      @RequestParam(defaultValue = "0") int differencesPage,
      @RequestParam(defaultValue = "0") int overduePage) {
    sites.require(jwt, tenant, siteId, false);
    if (hours < 1
        || hours > 744
        || differencesPage < 0
        || differencesPage > 10000
        || overduePage < 0
        || overduePage > 10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    var totals =
        db.sql(
                """
 with period as (select now()-?*interval '1 hour' as since), outcomes as (
 select c.state from short_pick e join pick_task t on t.tenant_id=e.tenant_id and t.id=e.task_id
 join count_session c on c.tenant_id=e.tenant_id and c.id=e.count_id
 where t.tenant_id=? and t.site_id=? and c.opened_at>=(select since from period))
 select now() as as_of,count(*) filter(where state='RECONCILED') approved_short,
 count(*) filter(where state='COUNTED') pending,count(*) filter(where state='STALE') stale,
 (select count(*) from domain_outbox o join pick_task t on o.tenant_id=t.tenant_id and o.aggregate_id=t.id
 where t.tenant_id=? and t.site_id=? and o.event_type='PickStaged' and o.occurred_at>=(select since from period)) staged,
 (select count(*) from handling_unit where tenant_id=? and site_id=? and created_at>=(select since from period)) packages,
 (select count(*) from dock_check where tenant_id=? and site_id=? and verified_at>=(select since from period)) checks
 from outcomes
 """)
            .params(hours, tenant, siteId, tenant, siteId, tenant, siteId, tenant, siteId)
            .query(FlowTotals.class)
            .single();
    var differences =
        db.sql(
                """
 select e.task_id,p.sku,k.code lot,b.code location,t.quantity requested,e.found,c.expected,c.counted,c.state,c.opened_at
 from short_pick e join pick_task t on t.tenant_id=e.tenant_id and t.id=e.task_id
 join count_session c on c.tenant_id=e.tenant_id and c.id=e.count_id
 join stock s on s.tenant_id=t.tenant_id and s.id=t.stock_id join location b on b.tenant_id=s.tenant_id and b.id=s.location_id
 join inventory_lot k on k.tenant_id=s.tenant_id and k.id=s.lot_id join product p on p.tenant_id=k.tenant_id and p.id=k.product_id
 where t.tenant_id=? and t.site_id=? and c.opened_at>=now()-?*interval '1 hour'
 order by c.opened_at desc,c.id limit 50 offset ?
 """)
            .params(tenant, siteId, hours, differencesPage * 50)
            .query(Variance.class)
            .list();
    var overdue =
        db.sql(
                """
 select * from (
 select 'PICK' kind,t.id,b.code location,least(r.expires_at,(o.promised_on+1)::timestamp at time zone w.zone) due_at
 from pick_task t join reservation r on t.tenant_id=r.tenant_id and t.reservation_id=r.id
 join stock s on s.tenant_id=t.tenant_id and s.id=t.stock_id join location b on b.tenant_id=s.tenant_id and b.id=s.location_id
 join site w on w.tenant_id=t.tenant_id and w.id=t.site_id
 left join order_line l on l.tenant_id=r.tenant_id and l.id=r.order_line_id
 left join sales_order o on o.tenant_id=l.tenant_id and o.id=l.order_id
 where t.tenant_id=? and t.site_id=? and t.state in ('READY','SHORT')
 union all select 'DOCK',v.id,d.code,w.ends_at from dock_visit v join dock_slot w on w.tenant_id=v.tenant_id and w.id=v.slot_id
 join warehouse_place d on d.tenant_id=w.tenant_id and d.id=w.dock_id
 where v.tenant_id=? and v.site_id=? and v.state in ('QUEUED','READY')) tasks
 where due_at<=now() order by due_at,id limit 50 offset ?
 """)
            .params(tenant, siteId, tenant, siteId, overduePage * 50)
            .query(Overdue.class)
            .list();
    return new WarehouseMetrics(hours, totals, differences, overdue);
  }
}
