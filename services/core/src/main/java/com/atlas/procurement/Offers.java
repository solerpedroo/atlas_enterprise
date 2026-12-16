package com.atlas.procurement;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/offers")
class Offers {
  private final JdbcClient db;
  private final Access access;
  private final Journal journal;

  Offers(JdbcClient db, Access access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record Offer(
      UUID id,
      UUID supplierId,
      UUID productId,
      String supplier,
      String name,
      String sku,
      int revision,
      int leadDays,
      long minimum,
      long multiple,
      long dailyLimit,
      long unitCents,
      String weekdays,
      long eligible,
      long fulfilled,
      Double otif,
      Double score) {}

  record Quotation(
      @NotNull UUID supplierId,
      @NotNull UUID productId,
      @Min(0) int previousRevision,
      @Min(0) @Max(730) int leadDays,
      @Positive @Max(1000000) long minimum,
      @Positive @Max(1000000) long multiple,
      @Positive @Max(1000000) long dailyLimit,
      @Positive @Max(1000000000) long unitCents,
      @NotBlank @Size(max = 200) String reason) {}

  private UUID authorize(Jwt jwt, UUID tenant, boolean write) {
    var role = access.require(jwt, tenant, false).role();
    if (!Set.of("ADMIN", "BUYER").contains(role) && (write || !role.equals("AUDITOR")))
      throw new ResponseStatusException(FORBIDDEN);
    return UUID.fromString(jwt.getSubject());
  }

  @GetMapping
  List<Offer> offers(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "50") int price,
      @RequestParam(defaultValue = "30") int lead,
      @RequestParam(defaultValue = "20") int quality,
      @RequestParam(required = false) UUID productId) {
    var actor = authorize(jwt, tenant, false);
    if (page < 0
        || page > 10000
        || price < 0
        || lead < 0
        || quality < 0
        || price > 100
        || lead > 100
        || quality > 100
        || price + lead + quality == 0) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
   with candidates as (
    select f.*,s.code supplier,s.name,s.weekdays,p.sku,h.eligible,h.fulfilled,
     case when h.eligible>=3 then h.fulfilled::numeric/h.eligible end otif
    from current_offer f join partner a on a.tenant_id=f.tenant_id and a.id=f.supplier_id and a.kind='SUPPLIER'
    join product p on p.tenant_id=f.tenant_id and p.id=f.product_id and p.active
    join site s on s.tenant_id=f.tenant_id and s.id=a.site_id and s.active
    join site_grant g on g.tenant_id=s.tenant_id and g.site_id=s.id and g.subject=?
    cross join lateral (
     select count(*) eligible,count(*) filter(where o.received=o.quantity and (o.completed_at at time zone w.zone)::date<=o.due_on) fulfilled
     from purchase_position o join site w on w.tenant_id=o.tenant_id and w.id=o.site_id
     join site_grant d on d.tenant_id=w.tenant_id and d.site_id=w.id and d.subject=g.subject
     where o.tenant_id=f.tenant_id and o.supplier_id=f.supplier_id and o.product_id=f.product_id
      and o.stage='ORDERED' and o.due_on<(now() at time zone w.zone)::date
    ) h where f.tenant_id=? and f.product_id=coalesce(?::uuid,f.product_id)
   ), metrics as (
    select *,(min(unit_cents) over sku_group)::numeric/unit_cents price_index,
    (1+min(lead_days) over sku_group)::numeric/(1+lead_days) lead_index,
    case when min(eligible) over sku_group>=3 then ? else 0 end weight_otif
    from candidates window sku_group as (partition by product_id)
   )
   select *,round(100*(price_index*?+lead_index*?+coalesce(otif,0)*weight_otif)/nullif(?+?+weight_otif,0),2) score
   from metrics order by sku,score desc nulls last,supplier limit 50 offset ?
   """)
        .params(actor, tenant, productId, quality, price, lead, price, lead, page * 50)
        .query(Offer.class)
        .list();
  }

  record PriceRevision(
      int revision,
      long unitCents,
      int leadDays,
      long minimum,
      long multiple,
      long dailyLimit,
      java.time.Instant createdAt) {}

  @GetMapping("/history")
  List<PriceRevision> history(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID productId,
      @RequestParam UUID supplierId,
      @RequestParam(defaultValue = "0") int page) {
    var user = authorize(jwt, tenant, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
     select f.revision,f.unit_cents,f.lead_days,f.minimum,f.multiple,f.daily_limit,f.created_at
     from supplier_offer f join partner a on a.tenant_id=f.tenant_id and a.id=f.supplier_id
     join site_grant g on g.tenant_id=a.tenant_id and g.site_id=a.site_id and g.subject=?
     where f.tenant_id=? and f.product_id=? and f.supplier_id=? order by f.revision desc limit 50 offset ?
     """)
        .params(user, tenant, productId, supplierId, page * 50)
        .query(PriceRevision.class)
        .list();
  }

  @PostMapping
  Journal.Receipt publish(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Quotation q) {
    var actor = authorize(jwt, tenant, true);
    return journal.run(
        tenant,
        actor,
        key,
        "OfferPublished",
        q.reason,
        q,
        () -> {
          db.sql(
                  """
    select s.id from partner a join site s on a.tenant_id=s.tenant_id and a.site_id=s.id
    join site_grant g on g.tenant_id=s.tenant_id and g.site_id=s.id and g.subject=?
    join product p on p.tenant_id=s.tenant_id and p.id=? and p.active
    where a.tenant_id=? and a.id=? and a.kind='SUPPLIER' and s.active for update of s
    """)
              .params(actor, q.productId, tenant, q.supplierId)
              .query(UUID.class)
              .optional()
              .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          int previous =
              db.sql(
                      "select revision from current_offer where tenant_id=? and supplier_id=? and product_id=?")
                  .params(tenant, q.supplierId, q.productId)
                  .query(Integer.class)
                  .optional()
                  .orElse(0);
          if (q.previousRevision != previous) throw new ResponseStatusException(CONFLICT);
          var id =
              db.sql(
                      """
    insert into supplier_offer(tenant_id,supplier_id,product_id,revision,lead_days,minimum,multiple,daily_limit,unit_cents)
    values(?,?,?,?,?,?,?,?,?) returning id
    """)
                  .params(
                      tenant,
                      q.supplierId,
                      q.productId,
                      previous + 1,
                      q.leadDays,
                      q.minimum,
                      q.multiple,
                      q.dailyLimit,
                      q.unitCents)
                  .query(UUID.class)
                  .single();
          return new Journal.Change(id, previous, q);
        });
  }
}
