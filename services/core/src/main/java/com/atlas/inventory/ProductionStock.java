package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import java.time.LocalDate;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Service
@Transactional(propagation = Propagation.MANDATORY)
public class ProductionStock {
  private final JdbcClient db;
  private final Ledger ledger;

  ProductionStock(JdbcClient db, Ledger ledger) {
    this.db = db;
    this.ledger = ledger;
  }

  public record Need(UUID orderId, UUID productId, long quantity, LocalDate through) {}

  public record Hold(UUID orderId, UUID movementId) {}

  private record Available(UUID id, long free) {}

  public List<Hold> reserve(UUID tenant, UUID site, List<Need> needs, String reason) {
    List<Hold> result = new ArrayList<>();
    for (var need :
        needs.stream()
            .sorted(
                Comparator.comparing(Need::productId)
                    .thenComparing(Need::through)
                    .thenComparing(Need::orderId))
            .toList()) {
      long remaining = need.quantity;
      if (remaining <= 0) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
      var rows =
          db.sql(
                  """
    select s.id,s.physical-s.reserved-s.blocked as free from stock s
    join inventory_lot l on l.tenant_id=s.tenant_id and l.id=s.lot_id
    join product p on p.tenant_id=l.tenant_id and p.id=l.product_id
    join site w on w.tenant_id=s.tenant_id and w.id=s.site_id
    where s.tenant_id=? and s.site_id=? and p.id=? and p.active
    and (l.expires_on is null or l.expires_on>=greatest(?::date,(now() at time zone w.zone)::date))
    and s.physical>s.reserved+s.blocked
    order by l.expires_on nulls last,l.created_at,l.id,s.id for update of s for share of p
    """)
              .params(tenant, site, need.productId, need.through)
              .query(Available.class)
              .list();
      for (var row : rows) {
        long take = Math.min(remaining, row.free);
        if (take <= 0) continue;
        var movement = ledger.move(tenant, row.id, need.orderId, "RESERVE", 0, take, 0, reason);
        result.add(new Hold(need.orderId, movement));
        remaining -= take;
        if (remaining == 0) break;
      }
      if (remaining != 0)
        throw new ResponseStatusException(CONFLICT, "Saldo elegível insuficiente para a produção.");
    }
    return result;
  }

  public record LotUse(
      UUID hold, UUID stock, long quantity, long unitCents, long productVersion, boolean active) {}

  public void settle(UUID tenant, UUID site, UUID order, boolean consume, String reason) {
    var uses =
        db.sql(
                """
    select h.movement_id as hold,s.id as stock,m.reserved_delta as quantity,p.cost_cents as unit_cents,p.version as product_version,p.active
    from work_hold h join stock_movement m on m.tenant_id=h.tenant_id and m.id=h.movement_id
    join stock s on s.tenant_id=m.tenant_id and s.id=m.stock_id
    join inventory_lot l on l.tenant_id=s.tenant_id and l.id=s.lot_id
    join product p on p.tenant_id=l.tenant_id and p.id=l.product_id
    where h.tenant_id=? and h.site_id=? and h.order_id=? and m.reference=h.order_id and m.kind='RESERVE'
    order by p.id,l.expires_on nulls last,l.created_at,l.id,s.id for update of s for share of p
    """)
            .params(tenant, site, order)
            .query(LotUse.class)
            .list();
    if (uses.isEmpty()) throw new ResponseStatusException(CONFLICT);
    for (var u : uses) {
      if (consume && (!u.active || !ledger.fresh(tenant, u.stock)))
        throw new ResponseStatusException(CONFLICT, "Material vencido ou inativo.");
      var release = ledger.move(tenant, u.stock, order, "RELEASE", 0, -u.quantity, 0, reason);
      var debit =
          consume
              ? ledger.move(tenant, u.stock, order, "CONSUME", -u.quantity, 0, 0, reason)
              : null;
      db.sql(
              "insert into production_input(tenant_id,hold_id,release_id,consume_id,unit_cents,product_version) values(?,?,?,?,?,?)")
          .params(tenant, u.hold, release, debit, u.unitCents, u.productVersion)
          .update();
    }
  }

  public record Output(UUID stockId, UUID movementId) {}

  public Output produce(
      UUID tenant,
      UUID site,
      UUID order,
      UUID product,
      UUID location,
      String lot,
      LocalDate expiry,
      int good,
      String reason) {
    boolean valid =
        db.sql(
                """
   select (not p.perishable or ?::date is not null) and (?::date is null or ?::date>=(now() at time zone w.zone)::date)
   from product p join site w on w.tenant_id=p.tenant_id join location l on l.tenant_id=w.tenant_id and l.site_id=w.id
   where p.tenant_id=? and p.id=? and p.active and w.id=? and l.id=? for share of p,w
   """)
            .params(expiry, expiry, expiry, tenant, product, site, location)
            .query(Boolean.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (!valid) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    var lotId =
        db.sql(
                "insert into inventory_lot(tenant_id,product_id,code,expires_on) values(?,?,?,?) returning id")
            .params(tenant, product, lot, expiry)
            .query(UUID.class)
            .single();
    var stock = ledger.position(tenant, site, location, lotId);
    return new Output(stock, ledger.move(tenant, stock, order, "PRODUCE", good, 0, good, reason));
  }

  public void approve(UUID tenant, UUID site, UUID stock, UUID order, int quantity, String reason) {
    var p = ledger.lock(tenant, site, stock);
    if (p.blocked() != quantity || p.physical() != quantity || !ledger.fresh(tenant, stock))
      throw new ResponseStatusException(CONFLICT);
    ledger.move(tenant, stock, order, "UNBLOCK", 0, 0, -quantity, reason);
  }

  public void scrapRejected(
      UUID tenant, UUID site, UUID stock, UUID order, int quantity, String reason) {
    var p = ledger.lock(tenant, site, stock);
    if (p.blocked() != quantity || p.physical() != quantity || p.reserved() != 0)
      throw new ResponseStatusException(CONFLICT);
    ledger.move(tenant, stock, order, "SCRAP", -quantity, 0, -quantity, reason);
  }
}
