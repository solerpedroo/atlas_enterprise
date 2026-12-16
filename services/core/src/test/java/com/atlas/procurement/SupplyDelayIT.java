package com.atlas.procurement;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.OperationalDatabase;
import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.support.TransactionTemplate;

class SupplyDelayIT {
  @Test
  void marksEachMissedDeadlineOnceEvenWhenPolledTwice() throws Exception {
    try (var database = new OperationalDatabase()) {
      var source = database.open("identity", "stock", "network", "demo", "procurement");
      var db = JdbcClient.create(source);
      var tx = new TransactionTemplate(new DataSourceTransactionManager(source));
      var access = new Access(db);
      var journal = new Journal(db, new ObjectMapper().findAndRegisterModules(), access);
      var monitor = new DelayMonitor(db, journal);
      var offers = new Offers(db, access, journal);
      var tenant = UUID.fromString("20000000-0000-4000-8000-000000000001");
      var buyer =
          Jwt.withTokenValue("test")
              .header("typ", "JWT")
              .subject("10000000-0000-4000-8000-000000000007")
              .build();
      int inserted =
          db.sql(
                  """
    insert into purchase_order(tenant_id,offer_id,site_id,quantity,due_on,stage,requested_by,approved_by,ordered_at,created_at,version)
    select f.tenant_id,f.id,w.id,10,current_date-i,'ORDERED',
     '10000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000001',
     now()-interval '20 days',now()-interval '21 days',3
    from current_offer f join product p on p.tenant_id=f.tenant_id and p.id=f.product_id
    join site w on w.tenant_id=f.tenant_id and w.code='FAB-01'
    cross join generate_series(2,4) i where p.sku='COMP-A' and f.tenant_id=?
    """)
              .param(tenant)
              .update();
      assertEquals(9, inserted);
      tx.executeWithoutResult(status -> monitor.detect());
      tx.executeWithoutResult(status -> monitor.detect());
      for (String query :
          new String[] {
            "supply_delay",
            "purchase_schedule where delayed and expected_on is null and version=4",
            "domain_outbox where event_type='SupplierDeadlineMissed'",
            "audit_entry where action='SupplierDeadlineMissed'"
          })
        assertEquals(
            9, db.sql("select count(*) from " + query).query(Integer.class).single(), query);
      var scored = offers.offers(buyer, tenant, 0, 0, 0, 100, null);
      assertEquals(6, scored.size());
      for (var offer : scored) {
        if (offer.sku().equals("COMP-A")) {
          assertEquals(3, offer.eligible());
          assertEquals(0.0, offer.otif());
          assertEquals(0.0, offer.score());
        } else {
          assertNull(offer.otif());
          assertNull(offer.score());
        }
      }
    }
  }
}
