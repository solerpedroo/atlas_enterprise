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
}
