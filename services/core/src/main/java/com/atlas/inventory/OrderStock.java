package com.atlas.inventory;

import java.time.LocalDate;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
@Transactional(propagation = Propagation.MANDATORY)
public class OrderStock {
  private final JdbcClient db;
  private final Ledger ledger;

  OrderStock(JdbcClient db, Ledger ledger) {
    this.db = db;
    this.ledger = ledger;
  }

  public record Requirement(UUID id, UUID productId, long quantity) {}

  public record Allocation(UUID lineId, UUID reservationId, long quantity) {}

  public List<Allocation> allocate(
      UUID tenant, UUID site, LocalDate horizon, boolean partial, List<Requirement> needs) {
    var quantities = new LinkedHashMap<Requirement, Long>();
    for (var r : needs.stream().sorted(Comparator.comparing(Requirement::productId)).toList()) {
      if (r.quantity <= 0) continue;
      long available =
          db
              .sql(
                  """
 select s.physical-s.reserved-s.blocked from stock s
 join inventory_lot l on l.tenant_id=s.tenant_id and l.id=s.lot_id
 join site w on w.tenant_id=s.tenant_id and w.id=s.site_id
 where s.tenant_id=? and s.site_id=? and l.product_id=?
 and (l.expires_on is null or l.expires_on>=greatest(?::date,(now() at time zone w.zone)::date))
 and s.physical>s.reserved+s.blocked
 order by l.expires_on nulls last,l.created_at,l.id,s.id for update of s
 """)
              .params(tenant, site, r.productId, horizon)
              .query(Long.class)
              .list()
              .stream()
              .reduce(0L, Math::addExact);
      if (!partial && available < r.quantity) return List.of();
      if (available > 0) quantities.put(r, Math.min(available, r.quantity));
    }
    var result = new ArrayList<Allocation>();
    quantities.forEach(
        (r, n) -> {
          var receipt = ledger.reserve(tenant, site, r.productId, n, 10080, r.id, horizon);
          result.add(new Allocation(r.id, receipt.id(), n));
        });
    return result;
  }

  public void cancel(UUID tenant, UUID site, List<UUID> lines, String reason) {
    for (UUID line : lines) {
      var ids =
          db.sql(
                  "select id from reservation where tenant_id=? and site_id=? and order_line_id=? and released_at is null order by id for update")
              .params(tenant, site, line)
              .query(UUID.class)
              .list();
      for (UUID id : ids) ledger.release(tenant, site, id, reason);
    }
  }
}
