package com.atlas.inventory;

import com.atlas.audit.Journal;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class Expiry {
  private final Ledger ledger;
  private final JdbcClient db;
  private final Journal journal;

  Expiry(Ledger ledger, JdbcClient db, Journal journal) {
    this.ledger = ledger;
    this.db = db;
    this.journal = journal;
  }

  record Expired(UUID tenantId, UUID siteId, UUID id, UUID actor) {}

  @Scheduled(fixedDelay = 10000)
  @Transactional
  public void expire() {
    var due =
        db.sql(
                """
 select r.tenant_id,r.site_id,r.id,a.actor from reservation r
 join audit_entry a on a.tenant_id=r.tenant_id and a.resource=r.id and a.action='StockReserved'
 where released_at is null and expires_at<=now()
 order by expires_at,r.id limit 20 for update of r skip locked
 """)
            .query(Expired.class)
            .list();
    for (var r : due) {
      journal.run(
          r.tenantId,
          r.actor,
          r.id,
          "ReservationExpired",
          "Expiração automática",
          Map.of("source", "scheduler", "reservationId", r.id),
          () -> ledger.release(r.tenantId, r.siteId, r.id, "Expiração automática"));
    }
  }
}
