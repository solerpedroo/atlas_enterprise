package com.atlas.inventory;

import static org.springframework.http.HttpStatus.CONFLICT;

import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Consume only the reservation parcels that were staged and fully packed for this trip. */
@Service
@Transactional(propagation = Propagation.MANDATORY)
public class DispatchStock {
  private final JdbcClient db;
  private final Ledger ledger;
  private final PickStock picking;

  DispatchStock(JdbcClient db, Ledger ledger, PickStock picking) {
    this.db = db;
    this.ledger = ledger;
    this.picking = picking;
  }

  record Parcel(UUID id, UUID reservationId, UUID stagedStock, long quantity, long packed) {}

  private static void require(boolean valid) {
    if (!valid) throw new ResponseStatusException(CONFLICT);
  }

  public void ship(UUID tenant, UUID site, UUID trip, String reason) {
    var parcels =
        db.sql(
                """
 select t.id,t.reservation_id,t.staged_stock,t.quantity,sum(i.quantity)::bigint packed
 from transport_trip a join transport_load_unit u on a.tenant_id=u.tenant_id and a.load_id=u.load_id
 join packed_line i on i.tenant_id=u.tenant_id and i.unit_id=u.unit_id
 join pick_task t on t.tenant_id=i.tenant_id and t.id=i.task_id
 where a.tenant_id=? and a.site_id=? and a.id=? and a.state='DISPATCHED' and t.site_id=a.site_id and t.state='STAGED'
 group by t.tenant_id,t.id order by t.staged_stock,t.id
 """)
            .params(tenant, site, trip)
            .query(Parcel.class)
            .list();
    require(!parcels.isEmpty());
    var reservations = new TreeSet<UUID>();
    var expected = new HashMap<UUID, Map<UUID, Long>>();
    for (var p : parcels) {
      require(p.quantity == p.packed);
      reservations.add(p.reservationId);
      expected
          .computeIfAbsent(p.reservationId, k -> new HashMap<>())
          .merge(p.stagedStock, p.quantity, Math::addExact);
    }
    picking.lock(tenant, site, List.copyOf(reservations));
    for (var stock : parcels.stream().map(Parcel::stagedStock).distinct().toList()) {
      ledger.lock(tenant, site, stock);
      require(ledger.fresh(tenant, stock));
    }
    for (var id : reservations) {
      var actual =
          db.sql(
                  """
 select stock_id,sum(reserved_delta)::bigint reserved_delta from stock_movement
 where tenant_id=? and reference=? and kind in ('RESERVE','RELEASE') group by stock_id having sum(reserved_delta)<>0
 """)
              .params(tenant, id)
              .query(Ledger.Allocation.class)
              .list();
      var held = expected.get(id);
      require(
          actual.size() == held.size()
              && actual.stream()
                  .allMatch(a -> Objects.equals(held.get(a.stockId()), a.reservedDelta())));
    }
    int changed =
        db.sql(
                """
 update pick_task set state='SHIPPED',version=version+1
 where tenant_id=:tenant and site_id=:site and id in (:ids) and state='STAGED'
 """)
            .param("tenant", tenant)
            .param("site", site)
            .param("ids", parcels.stream().map(Parcel::id).toList())
            .update();
    require(changed == parcels.size());
    for (var id : reservations) ledger.release(tenant, site, id, reason);
    for (var p : parcels) {
      var movement = ledger.move(tenant, p.stagedStock, p.id, "SHIP", -p.quantity, 0, 0, reason);
      db.sql("insert into trip_shipment(tenant_id,trip_id,task_id,movement_id) values(?,?,?,?)")
          .params(tenant, trip, p.id, movement)
          .update();
    }
  }
}
