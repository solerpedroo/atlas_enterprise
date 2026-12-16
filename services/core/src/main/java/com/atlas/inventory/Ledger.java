package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal.Change;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Service
@Transactional(propagation = Propagation.MANDATORY)
class Ledger {
  private final JdbcClient db;

  Ledger(JdbcClient db) {
    this.db = db;
  }

  record Position(UUID id, long physical, long reserved, long blocked, long version) {
    long available() {
      return physical - reserved - blocked;
    }
  }

  Position lock(UUID tenant, UUID site, UUID id) {
    return db.sql(
            "select id,physical,reserved,blocked,version from stock where tenant_id=? and site_id=? and id=? for update")
        .params(tenant, site, id)
        .query(Position.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  boolean fresh(UUID tenant, UUID stock) {
    return db.sql(
            """
      select l.expires_on is null or l.expires_on>=(now() at time zone w.zone)::date
      from stock s join inventory_lot l on l.id=s.lot_id and l.tenant_id=s.tenant_id
      join site w on w.id=s.site_id and w.tenant_id=s.tenant_id
      where s.tenant_id=? and s.id=? for share of w
      """)
        .params(tenant, stock)
        .query(Boolean.class)
        .single();
  }

  UUID move(
      UUID tenant,
      UUID stock,
      UUID ref,
      String type,
      long physical,
      long reserved,
      long blocked,
      String reason) {
    return db.sql(
            """
 insert into stock_movement(tenant_id,stock_id,reference,kind,physical_delta,reserved_delta,blocked_delta,reason)
 values(?,?,?,?,?,?,?,?) returning id
 """)
        .params(tenant, stock, ref, type, physical, reserved, blocked, reason)
        .query(UUID.class)
        .single();
  }

  UUID position(UUID tenant, UUID site, UUID location, UUID lot) {
    db.sql(
            "insert into stock(tenant_id,site_id,location_id,lot_id) values(?,?,?,?) on conflict do nothing")
        .params(tenant, site, location, lot)
        .update();
    return db.sql(
            "select id from stock where tenant_id=? and site_id=? and location_id=? and lot_id=?")
        .params(tenant, site, location, lot)
        .query(UUID.class)
        .single();
  }

  Change reserve(UUID tenant, UUID site, UUID product, long quantity, int minutes) {
    return reserve(tenant, site, product, quantity, minutes, null, null);
  }

  Change reserve(
      UUID tenant,
      UUID site,
      UUID product,
      long quantity,
      int minutes,
      UUID line,
      LocalDate through) {
    if (!db.sql("select active from product where tenant_id=? and id=? for share")
        .params(tenant, product)
        .query(Boolean.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND)))
      throw new ResponseStatusException(CONFLICT);
    var candidates =
        db.sql(
                """
 select s.id,s.physical,s.reserved,s.blocked,s.version from stock s
 join inventory_lot l on l.id=s.lot_id and l.tenant_id=s.tenant_id
 join site w on w.id=s.site_id and w.tenant_id=s.tenant_id
 where s.tenant_id=? and s.site_id=? and l.product_id=?
 and (l.expires_on is null or l.expires_on >= greatest((now() at time zone w.zone)::date,?::date))
 and s.physical>s.reserved+s.blocked
 order by l.expires_on nulls last,l.created_at,l.id,s.id for update of s
 """)
            .params(tenant, site, product, through)
            .query(Position.class)
            .list();
    var id = UUID.randomUUID();
    long left = quantity;
    var allocated = new LinkedHashMap<UUID, Long>();
    for (var p : candidates) {
      long take = Math.min(left, p.available());
      if (take <= 0) continue;
      move(tenant, p.id, id, "RESERVE", 0, take, 0, "Reserva de material");
      allocated.put(p.id, take);
      left -= take;
      if (left == 0) break;
    }
    if (left != 0) throw new ResponseStatusException(CONFLICT, "Saldo disponível insuficiente");
    db.sql(
            """
 insert into reservation(tenant_id,id,site_id,product_id,quantity,expires_at,order_line_id)
 values(?,?,?,?,?,now()+?*interval '1 minute',?)
 """)
        .params(tenant, id, site, product, quantity, minutes, line)
        .update();
    return new Change(id, null, allocated);
  }

  Change release(UUID tenant, UUID site, UUID id, String reason) {
    var count =
        db.sql(
                "update reservation set released_at=now() where tenant_id=? and site_id=? and id=? and released_at is null")
            .params(tenant, site, id)
            .update();
    if (count != 1) throw new ResponseStatusException(CONFLICT);
    var allocations =
        db.sql(
                """
 select stock_id,sum(reserved_delta)::bigint reserved_delta from stock_movement where tenant_id=? and reference=? and kind in ('RESERVE','RELEASE')
 group by stock_id having sum(reserved_delta)>0 order by stock_id
 """)
            .params(tenant, id)
            .query(Allocation.class)
            .list();
    for (var part : allocations)
      move(tenant, part.stockId, id, "RELEASE", 0, -part.reservedDelta, 0, reason);
    return new Change(id, allocations, Map.of("released", true));
  }

  record Allocation(UUID stockId, long reservedDelta) {}

  record Transit(
      UUID source, UUID destination, UUID siteId, UUID lotId, long quantity, long arrived) {}

  Change send(
      UUID tenant,
      UUID site,
      UUID source,
      UUID destination,
      long amount,
      long version,
      String reason) {
    var p = lock(tenant, site, source);
    if (p.version != version || p.available() < amount || !fresh(tenant, source))
      throw new ResponseStatusException(CONFLICT);
    if (db.sql("select location_id=? from stock where tenant_id=? and id=?")
        .params(destination, tenant, source)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    var id = UUID.randomUUID();
    db.sql("insert into transfer(tenant_id,id,source,destination,quantity) values(?,?,?,?,?)")
        .params(tenant, id, source, destination, amount)
        .update();
    move(tenant, source, id, "TRANSFER_OUT", -amount, 0, 0, reason);
    return new Change(id, p, lock(tenant, site, source));
  }

  Change arrive(UUID tenant, UUID site, UUID id, long amount, String reason) {
    var t =
        db.sql(
                """
 select t.source,t.destination,l.site_id,s.lot_id,t.quantity,t.arrived from transfer t
 join stock s on t.tenant_id=s.tenant_id and s.id=t.source
 join location l on t.tenant_id=l.tenant_id and l.id=t.destination
 where t.tenant_id=? and t.id=? and l.site_id=? for update of t
 """)
            .params(tenant, id, site)
            .query(Transit.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (amount > t.quantity - t.arrived) throw new ResponseStatusException(CONFLICT);
    UUID stock = position(tenant, site, t.destination, t.lotId);
    db.sql("update transfer set arrived=arrived+? where tenant_id=? and id=?")
        .params(amount, tenant, id)
        .update();
    move(tenant, stock, id, "TRANSFER_IN", amount, 0, 0, reason);
    return new Change(id, t.arrived, t.arrived + amount);
  }
}
