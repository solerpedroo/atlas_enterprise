package com.atlas.orders;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.audit.Journal.*;
import com.atlas.identity.Access;
import com.atlas.identity.SiteAccess;
import com.atlas.inventory.OrderStock;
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
@RequestMapping("/api/v1/orders")
class Orders {
  private final JdbcClient db;
  private final Access access;
  private final SiteAccess sites;
  private final OrderStock inventory;
  private final Journal journal;

  Orders(JdbcClient db, Access access, SiteAccess sites, OrderStock inventory, Journal journal) {
    this.db = db;
    this.access = access;
    this.sites = sites;
    this.inventory = inventory;
    this.journal = journal;
  }

  record Item(@NotNull UUID productId, @Positive @Max(1000000000) long quantity) {}

  record Draft(
      @NotNull UUID siteId,
      @NotNull UUID customerId,
      @NotNull LocalDate promisedOn,
      @Min(1) @Max(5) int priority,
      @NotNull @Pattern(regexp = "DOMESTIC|EXPORT") String mode,
      @NotBlank @Size(max = 400) String terms,
      boolean partial,
      @NotEmpty @Size(max = 100) List<@NotNull @Valid Item> lines) {}

  record Transition(@Positive long version, @NotBlank @Size(max = 200) String reason) {}

  record Summary(
      UUID id,
      UUID siteId,
      UUID customerId,
      UUID destinationId,
      String origin,
      String destination,
      String customer,
      LocalDate promisedOn,
      int priority,
      String mode,
      String terms,
      boolean partial,
      String status,
      long version,
      Instant createdAt) {}

  record Line(
      UUID id,
      UUID productId,
      String sku,
      String uom,
      long quantity,
      long allocated,
      long backorder,
      long delivered,
      Long available,
      Long planned,
      Boolean supplyRisk) {}

  record Event(String action, Instant occurredAt, long version) {}

  record Detail(Summary order, List<Line> lines, List<Event> timeline) {}

  record Scope(UUID tenant, UUID actor, boolean portal) {}

  private Scope scope(Jwt jwt, UUID tenant) {
    var role = access.context(jwt, tenant).role();
    if (role.equals("DRIVER") || role.equals("PORT_OPERATOR"))
      throw new ResponseStatusException(FORBIDDEN);
    return new Scope(tenant, UUID.fromString(jwt.getSubject()), role.equals("CUSTOMER"));
  }

  private List<Summary> lookup(Scope who, UUID id, int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
 select o.* from order_summary o where o.tenant_id=? and o.id=coalesce(?::uuid,o.id)
 and case when ? then exists(select from customer_account c where c.tenant_id=o.tenant_id and c.subject=? and c.customer_id=o.customer_id)
 else exists(select from site_grant g where g.tenant_id=o.tenant_id and g.site_id=o.site_id and g.subject=?)
 and exists(select from site_grant g where g.tenant_id=o.tenant_id and g.site_id=o.destination_id and g.subject=?) end
 order by o.created_at desc,o.id limit 50 offset ?
 """)
        .params(who.tenant, id, who.portal, who.actor, who.actor, who.actor, page * 50)
        .query(Summary.class)
        .list();
  }

  private Summary one(Scope who, UUID id) {
    return lookup(who, id, 0).stream()
        .findFirst()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  private List<Line> lines(Scope who, Summary order) {
    return db.sql(
            """
 select l.id,l.product_id,l.sku,l.uom,l.quantity,l.allocated,l.backorder,coalesce(dl.delivered,0) delivered,
 case when ? then null else coalesce((select sum(s.physical-s.reserved-s.blocked) from stock s
 join inventory_lot b on b.tenant_id=s.tenant_id and b.id=s.lot_id
 join site w on w.tenant_id=s.tenant_id and w.id=s.site_id
 where s.tenant_id=l.tenant_id and s.site_id=l.site_id and b.product_id=l.product_id
 and (b.expires_on is null or b.expires_on>=greatest(?::date,(now() at time zone w.zone)::date))),0)::bigint end available,
 case when ? then null else coalesce((select sum(x.quantity-x.received) from purchase_schedule x
 join site w on w.tenant_id=x.tenant_id and w.id=x.site_id
 where x.tenant_id=l.tenant_id and x.site_id=l.site_id and x.product_id=l.product_id
 and x.status in ('ORDERED','PARTIAL_RECEIPT') and x.expected_on between (now() at time zone w.zone)::date and ?::date),0)::bigint end planned,
 case when ? then null else l.backorder>0 and exists(select from purchase_schedule r
  where r.tenant_id=l.tenant_id and r.site_id=l.site_id and r.product_id=l.product_id and r.delayed
   and (r.expected_on is null or r.expected_on>?::date)) end supply_risk
 from order_position l left join delivered_line dl on dl.tenant_id=l.tenant_id and dl.order_line_id=l.id where l.tenant_id=? and l.order_id=? order by l.sku
 """)
        .params(
            who.portal,
            order.promisedOn,
            who.portal,
            order.promisedOn,
            who.portal,
            order.promisedOn,
            who.tenant,
            order.id)
        .query(Line.class)
        .list();
  }

  @GetMapping
  List<Summary> list(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(required = false) UUID id,
      @RequestParam(defaultValue = "0") int page) {
    return lookup(scope(jwt, tenant), id, page);
  }

  @GetMapping("/{id}")
  @org.springframework.transaction.annotation.Transactional(
      readOnly = true,
      isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
  public Detail detail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    var who = scope(jwt, tenant);
    var order = one(who, id);
    var events =
        db.sql(
                """
 select event_type action,occurred_at,aggregate_version version from domain_outbox
 where tenant_id=? and aggregate_id=? order by aggregate_version
 """)
            .params(tenant, id)
            .query(Event.class)
            .list();
    return new Detail(order, lines(who, order), events);
  }

  private void event(UUID tenant, UUID id, UUID command, String action) {
    db.sql(
            """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 select tenant_id,id,version,?,current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',site_id,'status',status,'promisedOn',promised_on)
 from order_summary where tenant_id=? and id=?
 """)
        .params(action, command, tenant, id)
        .update();
  }

  private void requireActive(UUID tenant, UUID origin, UUID destination) {
    if (origin.equals(destination)
        || db.sql(
                    "select id from site where tenant_id=? and id in (?,?) and active order by id for share")
                .params(tenant, origin, destination)
                .query(UUID.class)
                .list()
                .size()
            != 2) throw new ResponseStatusException(CONFLICT);
  }

  @PostMapping
  Receipt draft(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Draft r) {
    access.require(jwt, tenant, true);
    var actor = sites.require(jwt, tenant, r.siteId, true);
    var destination =
        db.sql("select site_id from partner where tenant_id=? and id=? and kind='CUSTOMER'")
            .params(tenant, r.customerId)
            .query(UUID.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    sites.require(jwt, tenant, destination, true);
    if (r.lines.stream().map(Item::productId).distinct().count() != r.lines.size())
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return journal.run(
        tenant,
        actor,
        key,
        "OrderCreated",
        "Novo pedido",
        r,
        () -> {
          requireActive(tenant, r.siteId, destination);
          if (!db.sql(
                  "select kind in ('FACTORY','DC') and ?::date>=(now() at time zone zone)::date from site where tenant_id=? and id=?")
              .params(r.promisedOn, tenant, r.siteId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var id =
              db.sql(
                      """
 insert into sales_order(tenant_id,customer_id,site_id,promised_on,priority,mode,terms,partial)
 values(?,?,?,?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      r.customerId,
                      r.siteId,
                      r.promisedOn,
                      r.priority,
                      r.mode,
                      r.terms,
                      r.partial)
                  .query(UUID.class)
                  .single();
          for (var line : r.lines) {
            if (db.sql(
                        """
 insert into order_line(tenant_id,order_id,site_id,product_id,quantity)
 select tenant_id,?,?,id,? from product where tenant_id=? and id=? and active for share
 """)
                    .params(id, r.siteId, line.quantity, tenant, line.productId)
                    .update()
                != 1) throw new ResponseStatusException(NOT_FOUND);
          }
          event(tenant, id, key, "OrderCreated");
          return new Change(id, null, r);
        });
  }

  enum Action {
    CONFIRM,
    ALLOCATE,
    CANCEL
  }

  @PostMapping("/{id}/confirm")
  Receipt confirm(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Transition r) {
    return apply(jwt, tenant, key, id, r, Action.CONFIRM);
  }

  @PostMapping("/{id}/allocate")
  Receipt allocate(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Transition r) {
    return apply(jwt, tenant, key, id, r, Action.ALLOCATE);
  }

  @PostMapping("/{id}/cancel")
  Receipt cancel(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Transition r) {
    return apply(jwt, tenant, key, id, r, Action.CANCEL);
  }

  private Receipt apply(Jwt jwt, UUID tenant, UUID key, UUID id, Transition r, Action command) {
    access.require(jwt, tenant, true);
    var who = scope(jwt, tenant);
    String action =
        switch (command) {
          case CONFIRM -> "OrderConfirmed";
          case ALLOCATE -> "OrderAllocationRequested";
          case CANCEL -> "OrderCancelled";
        };
    return journal.run(
        tenant,
        who.actor,
        key,
        action,
        r.reason,
        List.of(id, r),
        () -> {
          db.sql("select id from sales_order where tenant_id=? and id=? for update")
              .params(tenant, id)
              .query(UUID.class)
              .optional()
              .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          var order = one(who, id);
          if (order.version != r.version || order.status.equals("CANCELLED"))
            throw new ResponseStatusException(CONFLICT);
          var current = lines(who, order);
          if (command == Action.CANCEL) {
            if (!Set.of("DRAFT", "CONFIRMED", "PARTIALLY_ALLOCATED", "ALLOCATED")
                .contains(order.status)) throw new ResponseStatusException(CONFLICT);
            inventory.cancel(
                tenant, order.siteId, current.stream().map(Line::id).toList(), r.reason);
            db.sql(
                    "update sales_order set stage='CANCELLED',cancelled_at=now(),version=version+1 where tenant_id=? and id=?")
                .params(tenant, id)
                .update();
          } else {
            requireActive(tenant, order.siteId, order.destinationId);
            boolean confirming = command == Action.CONFIRM;
            if (confirming
                ? !order.status.equals("DRAFT")
                : !Set.of("CONFIRMED", "PARTIALLY_ALLOCATED").contains(order.status))
              throw new ResponseStatusException(CONFLICT);
            var needs =
                current.stream()
                    .map(
                        l ->
                            new OrderStock.Requirement(l.id, l.productId, l.quantity - l.allocated))
                    .toList();
            var grants =
                inventory.allocate(tenant, order.siteId, order.promisedOn, order.partial, needs);
            if (!confirming && grants.isEmpty()) throw new ResponseStatusException(CONFLICT);
            db.sql(
                    "update sales_order set stage='CONFIRMED',confirmed_at=coalesce(confirmed_at,now()),version=version+1 where tenant_id=? and id=?")
                .params(tenant, id)
                .update();
          }
          event(tenant, id, key, action);
          return new Change(id, order, one(who, id));
        });
  }
}
