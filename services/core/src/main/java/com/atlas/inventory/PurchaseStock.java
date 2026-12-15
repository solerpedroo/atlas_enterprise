package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import java.time.LocalDate;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Service
@Transactional(propagation = Propagation.MANDATORY)
public class PurchaseStock {
  private final Ledger ledger;
  private final JdbcClient db;

  PurchaseStock(Ledger ledger, JdbcClient db) {
    this.ledger = ledger;
    this.db = db;
  }

  public UUID receive(
      UUID tenant,
      UUID site,
      UUID product,
      UUID location,
      String lot,
      LocalDate expiresOn,
      long quantity,
      UUID entry,
      String reason) {
    boolean valid =
        db.sql(
                """
    select (not p.perishable or ?::date is not null) and (?::date is null or ?::date >= (now() at time zone w.zone)::date)
    from product p join site w on p.tenant_id=w.tenant_id
    join location b on b.tenant_id=w.tenant_id and b.site_id=w.id
    where p.tenant_id=? and p.id=? and p.active and w.id=? and w.active and b.id=? for share of p,w
    """)
            .params(expiresOn, expiresOn, expiresOn, tenant, product, site, location)
            .query(Boolean.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (!valid) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    db.sql(
            "insert into inventory_lot(tenant_id,product_id,code,expires_on) values(?,?,?,?) on conflict do nothing")
        .params(tenant, product, lot, expiresOn)
        .update();
    var batch =
        db.sql(
                "select id from inventory_lot where tenant_id=? and product_id=? and code=? and expires_on is not distinct from ?::date")
            .params(tenant, product, lot, expiresOn)
            .query(UUID.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    var stock = ledger.position(tenant, site, location, batch);
    return ledger.move(tenant, stock, entry, "RECEIVE", quantity, 0, quantity, reason);
  }

  public UUID sendBack(
      UUID tenant, UUID site, UUID movement, long quantity, boolean quarantined, String reason) {
    var stock =
        db.sql("select stock_id from stock_movement where tenant_id=? and id=? and kind='RECEIVE'")
            .params(tenant, movement)
            .query(UUID.class)
            .single();
    var p = ledger.lock(tenant, site, stock);
    if (quantity > (quarantined ? p.blocked() : p.available()))
      throw new ResponseStatusException(CONFLICT);
    return ledger.move(
        tenant,
        stock,
        movement,
        "SUPPLIER_RETURN",
        -quantity,
        0,
        quarantined ? -quantity : 0,
        reason);
  }
}
