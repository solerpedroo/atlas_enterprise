package com.atlas.procurement;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.audit.Journal.*;
import com.atlas.identity.Access;
import com.atlas.identity.SiteAccess;
import com.atlas.inventory.PurchaseStock;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import java.util.function.Consumer;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/purchases")
class Purchases {
  private final JdbcClient db;
  private final Access access;
  private final SiteAccess sites;
  private final Journal journal;
  private final PurchaseStock stock;

  Purchases(JdbcClient db, Access access, SiteAccess sites, Journal journal, PurchaseStock stock) {
    this.db = db;
    this.access = access;
    this.sites = sites;
    this.journal = journal;
    this.stock = stock;
  }

  record Purchase(
      UUID id,
      UUID needId,
      UUID runId,
      UUID offerId,
      UUID siteId,
      UUID productId,
      UUID supplierSiteId,
      UUID requestedBy,
      String destination,
      String supplier,
      String sku,
      String uom,
      long quantity,
      long unitCents,
      int revision,
      long received,
      long returned,
      long totalCents,
      LocalDate dueOn,
      LocalDate expectedOn,
      UUID incidentId,
      String delayReason,
      boolean delayed,
      String status,
      long version) {}

  record Posting(
      UUID id,
      UUID movementId,
      UUID stockId,
      UUID reverses,
      String document,
      String lot,
      LocalDate expiresOn,
      long quantity,
      long amountCents,
      String reason,
      Instant createdAt) {}

  record Exposure(UUID orderId, LocalDate promisedOn, long backorder) {}

  record PurchaseDetail(Purchase purchase, List<Posting> entries, List<Exposure> atRisk) {}

  record Delay(
      @Positive long version,
      @NotNull LocalDate expectedOn,
      @NotBlank @Size(max = 200) String reason) {}

  record Requisition(
      @NotNull UUID offerId,
      @NotNull UUID siteId,
      @Positive @Max(1000000) long quantity,
      @NotNull LocalDate dueOn,
      @NotBlank @Size(max = 200) String reason) {}

  record Decision(@Positive long version, @NotBlank @Size(max = 200) String reason) {}

  record DeliveryNote(
      @Positive long version,
      @NotBlank @Pattern(regexp = "[A-Z0-9_-]{1,64}") String document,
      @NotNull UUID locationId,
      @NotBlank @Pattern(regexp = "[A-Z0-9_-]{1,64}") String lot,
      LocalDate expiresOn,
      @Positive @Max(1000000) long quantity,
      @NotBlank @Size(max = 200) String reason) {}

  record DebitNote(
      @Positive long version,
      @NotBlank @Pattern(regexp = "[A-Z0-9_-]{1,64}") String document,
      @NotNull UUID entryId,
      @Positive @Max(1000000) long quantity,
      boolean quarantined,
      @NotBlank @Size(max = 200) String reason) {}

  private UUID actor(Jwt jwt, UUID tenant, String... roles) {
    if (!List.of(roles).contains(access.require(jwt, tenant, false).role()))
      throw new ResponseStatusException(FORBIDDEN);
    return UUID.fromString(jwt.getSubject());
  }

  private List<Purchase> visible(UUID tenant, UUID actor, UUID id, int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
   select p.*,o.need_id,n.run_id from purchase_schedule p
   left join purchase_origin o on o.tenant_id=p.tenant_id and o.purchase_id=p.id
   left join material_need n on n.tenant_id=o.tenant_id and n.id=o.need_id
   join site_grant a on a.tenant_id=p.tenant_id and a.site_id=p.site_id and a.subject=?
   join site_grant b on b.tenant_id=p.tenant_id and b.site_id=p.supplier_site_id and b.subject=a.subject
   where p.tenant_id=? and p.id=coalesce(?::uuid,p.id) order by p.created_at desc,p.id limit 50 offset ?
   """)
        .params(actor, tenant, id, page * 50)
        .query(Purchase.class)
        .list();
  }

  private Purchase one(UUID tenant, UUID actor, UUID id) {
    return visible(tenant, actor, id, 0).stream()
        .findFirst()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping
  List<Purchase> list(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(required = false) UUID id) {
    return visible(tenant, actor(jwt, tenant, "ADMIN", "BUYER", "AUDITOR"), id, page);
  }

  @GetMapping("/{id}")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public PurchaseDetail detail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    var p = one(tenant, actor(jwt, tenant, "ADMIN", "BUYER", "AUDITOR"), id);
    var entries =
        db.sql(
                """
   select e.*,m.stock_id,l.code lot,l.expires_on from purchase_entry e
   join stock_movement m on m.tenant_id=e.tenant_id and m.id=e.movement_id
   join stock s on s.tenant_id=m.tenant_id and s.id=m.stock_id
   join inventory_lot l on l.tenant_id=s.tenant_id and l.id=s.lot_id
   where e.tenant_id=? and e.purchase_id=? order by e.created_at,e.id
   """)
            .params(tenant, id)
            .query(Posting.class)
            .list();
    // The purchase has already been authorized and read in this snapshot. Avoid expanding
    // its schedule and every order summary again just to authorize the destination.
    if (!p.delayed) return new PurchaseDetail(p, entries, List.of());
    var risks =
        db.sql(
                """
    select l.order_id,o.promised_on,l.backorder
    from order_position l
    join sales_order o on o.tenant_id=l.tenant_id and o.id=l.order_id
    join partner c on c.tenant_id=o.tenant_id and c.id=o.customer_id
    join site_grant g on g.tenant_id=c.tenant_id and g.site_id=c.site_id and g.subject=?
    where l.tenant_id=? and l.site_id=? and l.product_id=? and l.backorder>0
    and (?::date is null or o.promised_on<?::date)
    order by o.promised_on,l.order_id limit 100
    """)
            .params(
                UUID.fromString(jwt.getSubject()),
                tenant,
                p.siteId,
                p.productId,
                p.expectedOn,
                p.expectedOn)
            .query(Exposure.class)
            .list();
    return new PurchaseDetail(p, entries, risks);
  }

  private void event(UUID tenant, UUID id, UUID key, String action) {
    db.sql(
            """
   insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
   select tenant_id,id,version,?,current_setting('atlas.correlation_id')::uuid,?,
   jsonb_build_object('siteId',site_id,'productId',product_id,'status',status,'dueOn',due_on,
   'received',received,'returned',returned,'totalCents',total_cents,'incidentId',incident_id,'expectedOn',expected_on)
   from purchase_schedule where tenant_id=? and id=?
   """)
        .params(action, key, tenant, id)
        .update();
  }

  private void validate(UUID tenant, Purchase p) {
    validateDate(tenant, p, p.dueOn, false);
  }

  private void validateDate(UUID tenant, Purchase p, LocalDate date, boolean rescheduling) {
    long units = p.quantity - p.received;
    // Serialize capacity changes without upgrading the KEY SHARE lock held by each
    // concurrent draft's foreign key. Both the order of the sites and lock mode matter.
    if (db.sql(
                "select id from site where tenant_id=? and id in (?,?) and active order by id for no key update")
            .params(tenant, p.siteId, p.supplierSiteId)
            .query(UUID.class)
            .list()
            .size()
        != 2) throw new ResponseStatusException(CONFLICT);
    boolean ok =
        db.sql(
                """
   select (? or (? between f.minimum and f.daily_limit and mod(?::bigint,f.multiple)=0))
   and ?::date >= (now() at time zone s.zone)::date+case when ? then 0 else f.lead_days end
   and strpos(s.weekdays,extract(isodow from ?::date)::int::text)>0
   and strpos(w.weekdays,extract(isodow from ?::date)::int::text)>0
   and x.ordered+?<=f.daily_limit and x.outgoing+?*m.mass_g::bigint<=s.capacity_kg::bigint*1000
   and x.incoming+?*m.mass_g::bigint<=w.capacity_kg::bigint*1000
   from supplier_offer f join product m on m.tenant_id=f.tenant_id and m.id=f.product_id and m.active
   join site s on s.tenant_id=f.tenant_id and s.id=? join site w on w.tenant_id=f.tenant_id and w.id=? and w.kind in ('FACTORY','DC')
   cross join lateral (
    select coalesce(sum(o.quantity) filter(where a.supplier_id=f.supplier_id and a.product_id=f.product_id),0) ordered,
    coalesce(sum(o.quantity*b.mass_g) filter(where a.supplier_id=f.supplier_id),0) outgoing,
    coalesce(sum(o.quantity*b.mass_g) filter(where o.site_id=w.id),0) incoming
    from purchase_schedule o join supplier_offer a on o.tenant_id=a.tenant_id and o.offer_id=a.id
    join product b on b.tenant_id=a.tenant_id and b.id=a.product_id
    where o.tenant_id=f.tenant_id and o.stage='ORDERED' and o.expected_on=? and o.id<>?
   ) x where f.tenant_id=? and f.id=?
   and (? or exists(select from current_offer c where c.tenant_id=f.tenant_id and c.id=f.id))
   """)
            .params(
                rescheduling,
                units,
                units,
                date,
                rescheduling,
                date,
                date,
                units,
                units,
                units,
                p.supplierSiteId,
                p.siteId,
                date,
                p.id,
                tenant,
                p.offerId,
                rescheduling)
            .query(Boolean.class)
            .optional()
            .orElse(false);
    if (!ok) throw new ResponseStatusException(CONFLICT);
  }

  @PostMapping
  Receipt request(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Requisition r) {
    var buyer = actor(jwt, tenant, "BUYER");
    sites.require(jwt, tenant, r.siteId, false);
    return journal.run(
        tenant,
        buyer,
        key,
        "PurchaseRequested",
        r.reason,
        r,
        () -> {
          var p = insert(tenant, buyer, r);
          event(tenant, p.id, key, "PurchaseRequested");
          return new Change(p.id, null, p);
        });
  }

  record Need(
      UUID id,
      UUID runId,
      UUID siteId,
      UUID productId,
      String destination,
      String sku,
      String uom,
      long quantity,
      LocalDate dueOn,
      boolean stale) {}

  record FromNeed(
      @NotNull UUID needId,
      @NotNull UUID offerId,
      @NotNull LocalDate dueOn,
      @NotBlank @Size(max = 200) String reason) {}

  private static final String NEEDS =
      """
   select n.*,n.input_hash is distinct from encode(sha256(convert_to(
     material_snapshot(n.tenant_id,n.site_id,n.root_id,n.horizon,n.actor)::text,'UTF8')),'hex') stale
   from material_queue n join site_grant g on g.tenant_id=n.tenant_id and g.site_id=n.site_id
   where n.tenant_id=? and g.subject=?
   """;

  @GetMapping("/needs")
  @Transactional(readOnly = true, timeout = 6)
  public List<Need> purchaseNeeds(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    var buyer = actor(jwt, tenant, "BUYER");
    return db.sql(NEEDS + " order by n.created_at desc,n.id limit 20 offset ?")
        .params(tenant, buyer, page * 20)
        .query(Need.class)
        .list();
  }

  @PostMapping("/from-need")
  Receipt fromNeed(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody FromNeed request) {
    var buyer = actor(jwt, tenant, "BUYER");
    return journal.run(
        tenant,
        buyer,
        key,
        "PurchaseRequested",
        request.reason,
        request,
        () -> {
          db.sql("select set_config('statement_timeout','5s',true)").query(String.class).single();
          var need =
              db.sql(NEEDS + " and n.id=?")
                  .params(tenant, buyer, request.needId)
                  .query(Need.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (need.stale) throw new ResponseStatusException(CONFLICT, "Necessidade desatualizada.");
          if (request.dueOn.isAfter(need.dueOn))
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var draft =
              new Requisition(
                  request.offerId, need.siteId, need.quantity, request.dueOn, request.reason);
          var p = insert(tenant, buyer, draft);
          if (!p.productId.equals(need.productId))
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          // validate() has locked both sites in stable order. Read again after any wait.
          boolean current =
              db.sql(
                      """
        select exists(select from material_queue n
        where n.tenant_id=? and n.id=?
        and n.input_hash=encode(sha256(convert_to(material_snapshot(n.tenant_id,n.site_id,n.root_id,n.horizon,n.actor)::text,'UTF8')),'hex')
        and not exists(
         select from material_need other join purchase_origin o on o.tenant_id=other.tenant_id and o.need_id=other.id
         join purchase_order p on p.tenant_id=o.tenant_id and p.id=o.purchase_id
         where other.tenant_id=n.tenant_id and other.product_id=n.product_id and other.due_on=n.due_on
          and p.site_id=n.site_id and p.stage in ('DRAFT','APPROVED')))
        """)
                  .params(tenant, need.id)
                  .query(Boolean.class)
                  .single();
          if (!current)
            throw new ResponseStatusException(
                CONFLICT, "Necessidade desatualizada ou já solicitada.");
          db.sql("insert into purchase_origin(tenant_id,purchase_id,need_id) values(?,?,?)")
              .params(tenant, p.id, need.id)
              .update();
          event(tenant, p.id, key, "PurchaseRequested");
          return new Change(p.id, null, one(tenant, buyer, p.id));
        });
  }

  private Purchase insert(UUID tenant, UUID buyer, Requisition r) {
    var id =
        db.sql(
                """
       insert into purchase_order(tenant_id,offer_id,site_id,quantity,due_on,requested_by)
       select tenant_id,id,?,?,?,? from current_offer where tenant_id=? and id=? returning id
       """)
            .params(r.siteId, r.quantity, r.dueOn, buyer, tenant, r.offerId)
            .query(UUID.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    var p = one(tenant, buyer, id);
    validate(tenant, p);
    return p;
  }

  private Receipt change(
      UUID tenant,
      UUID actor,
      UUID key,
      UUID id,
      long version,
      String action,
      String reason,
      Object request,
      Consumer<Purchase> work) {
    one(tenant, actor, id);
    return journal.run(
        tenant,
        actor,
        key,
        action,
        reason,
        List.of(id, request),
        () -> {
          db.sql("select id from purchase_order where tenant_id=? and id=? for update")
              .params(tenant, id)
              .query(UUID.class)
              .single();
          var before = one(tenant, actor, id);
          if (before.version != version) throw new ResponseStatusException(CONFLICT);
          work.accept(before);
          db.sql("update purchase_order set version=version+1 where tenant_id=? and id=?")
              .params(tenant, id)
              .update();
          event(tenant, id, key, action);
          return new Change(id, before, one(tenant, actor, id));
        });
  }

  @PostMapping("/{id}/delays")
  Receipt delay(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Delay r) {
    return change(
        tenant,
        actor(jwt, tenant, "ADMIN", "BUYER"),
        key,
        id,
        r.version,
        "SupplierDelayed",
        r.reason,
        r,
        p -> {
          if (!Set.of("ORDERED", "PARTIAL_RECEIPT").contains(p.status))
            throw new ResponseStatusException(CONFLICT);
          LocalDate previous =
              p.expectedOn != null
                  ? p.expectedOn
                  : db.sql("select deadline from supply_delay where tenant_id=? and id=?")
                      .params(tenant, p.incidentId)
                      .query(LocalDate.class)
                      .single();
          if (!r.expectedOn.isAfter(previous))
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          validateDate(tenant, p, r.expectedOn, true);
          db.sql(
                  """
      insert into supply_delay(tenant_id,purchase_id,purchase_version,deadline,expected_on,reason)
      values(?,?,?,?,?,?)
      """)
              .params(tenant, id, p.version + 1, previous, r.expectedOn, r.reason)
              .update();
        });
  }

  enum Step {
    approve,
    order,
    cancel
  }

  @PostMapping("/{id}/{step:approve|order|cancel}")
  Receipt transition(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @PathVariable Step step,
      @Valid @RequestBody Decision r) {
    var user =
        step == Step.approve ? actor(jwt, tenant, "ADMIN") : actor(jwt, tenant, "BUYER", "ADMIN");
    String action =
        switch (step) {
          case approve -> "PurchaseApproved";
          case order -> "PurchaseOrdered";
          case cancel -> "PurchaseCancelled";
        };
    return change(
        tenant,
        user,
        key,
        id,
        r.version,
        action,
        r.reason,
        r,
        p -> {
          switch (step) {
            case approve -> {
              if (!p.status.equals("DRAFT") || p.requestedBy.equals(user))
                throw new ResponseStatusException(CONFLICT);
              validate(tenant, p);
              db.sql(
                      "update purchase_order set stage='APPROVED',approved_by=? where tenant_id=? and id=?")
                  .params(user, tenant, id)
                  .update();
            }
            case order -> {
              if (!p.status.equals("APPROVED")) throw new ResponseStatusException(CONFLICT);
              validate(tenant, p);
              db.sql(
                      "update purchase_order set stage='ORDERED',ordered_at=now() where tenant_id=? and id=?")
                  .params(tenant, id)
                  .update();
            }
            case cancel -> {
              if (!Set.of("DRAFT", "APPROVED", "ORDERED").contains(p.status))
                throw new ResponseStatusException(CONFLICT);
              db.sql("update purchase_order set stage='CANCELLED' where tenant_id=? and id=?")
                  .params(tenant, id)
                  .update();
            }
          }
        });
  }

  private void post(
      UUID tenant,
      Purchase p,
      UUID entry,
      String document,
      UUID movement,
      UUID original,
      long quantity,
      String reason) {
    db.sql(
            """
   insert into purchase_entry(tenant_id,id,purchase_id,document,movement_id,reverses,quantity,unit_cents,reason)
   values(?,?,?,?,?,?,?,?,?)
   """)
        .params(tenant, entry, p.id, document, movement, original, quantity, p.unitCents, reason)
        .update();
  }

  @PostMapping("/{id}/receipts")
  Receipt receive(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody DeliveryNote r) {
    return change(
        tenant,
        actor(jwt, tenant, "BUYER", "ADMIN"),
        key,
        id,
        r.version,
        "PurchaseReceived",
        r.reason,
        r,
        p -> {
          if (!Set.of("ORDERED", "PARTIAL_RECEIPT").contains(p.status)
              || r.quantity > p.quantity - p.received) throw new ResponseStatusException(CONFLICT);
          var entry = UUID.randomUUID();
          var movement =
              stock.receive(
                  tenant,
                  p.siteId,
                  p.productId,
                  r.locationId,
                  r.lot,
                  r.expiresOn,
                  r.quantity,
                  entry,
                  r.reason);
          post(tenant, p, entry, r.document, movement, null, r.quantity, r.reason);
        });
  }

  record Original(UUID movementId, long remaining) {}

  @PostMapping("/{id}/returns")
  Receipt sendBack(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody DebitNote r) {
    return change(
        tenant,
        actor(jwt, tenant, "BUYER", "ADMIN"),
        key,
        id,
        r.version,
        "PurchaseReturned",
        r.reason,
        r,
        p -> {
          var original =
              db.sql(
                      """
    select e.movement_id,e.quantity+coalesce((select sum(b.quantity) from purchase_entry b
     where b.tenant_id=e.tenant_id and b.reverses=e.id),0)::bigint remaining
    from purchase_entry e where e.tenant_id=? and e.purchase_id=? and e.id=? and e.quantity>0
    """)
                  .params(tenant, id, r.entryId)
                  .query(Original.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (r.quantity > original.remaining) throw new ResponseStatusException(CONFLICT);
          var movement =
              stock.sendBack(
                  tenant, p.siteId, original.movementId, r.quantity, r.quarantined, r.reason);
          post(
              tenant, p, UUID.randomUUID(), r.document, movement, r.entryId, -r.quantity, r.reason);
        });
  }
}
