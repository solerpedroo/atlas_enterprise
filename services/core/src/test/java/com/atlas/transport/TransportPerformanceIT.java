package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.OperationalDatabase;
import java.time.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

class TransportPerformanceIT {
  private static final UUID TENANT = UUID.fromString("20000000-0000-4000-8000-000000000001");
  private static final UUID OTHER = UUID.fromString("20000000-0000-4000-8000-000000000002");

  private UUID site(JdbcClient db, UUID tenant, String code) {
    return db.sql("select id from site where tenant_id=? and code=?")
        .params(tenant, code)
        .query(UUID.class)
        .single();
  }

  @Test
  void deliveredInFullByLocalPromiseDate() throws Exception {
    try (var database = new OperationalDatabase()) {
      var db = JdbcClient.create(database.open("identity", "stock", "network"));
      var day = LocalDate.of(2025, 1, 8);
      var zone = ZoneId.of("America/Sao_Paulo");
      var period =
          new TransportPerformance.PerformancePeriod(
              day.minusDays(6).atStartOfDay(zone).toInstant(),
              day.atTime(12, 0).atZone(zone).toInstant(),
              day.minusDays(6),
              day,
              zone.getId());
      var fab = site(db, TENANT, "FAB-01");
      var empty = new TransportPerformance.ServiceTotals(0, 0, 0, 0, 0, 0, 0);
      assertEquals(empty, TransportPerformance.serviceTotals(db, TENANT, fab, period));
      // Historical orders in a disposable database. No changes to the operational clock.
      db.sql(
              """
          with history(stage,mode,promise,receipt) as (values
           ('DELIVERED','DOMESTIC',date '2025-01-02',timestamptz '2025-01-03 02:59:59Z'),
           ('DELIVERED','DOMESTIC',date '2025-01-07',timestamptz '2025-01-08 03:00:00Z'),
           ('PARTIALLY_DELIVERED','DOMESTIC',date '2025-01-07',timestamptz '2025-01-07 14:00:00Z'),
           ('CONFIRMED','DOMESTIC',date '2024-12-31',null),
           ('CONFIRMED','DOMESTIC',date '2025-01-08',null),
           ('CANCELLED','DOMESTIC',date '2025-01-04',null),
           ('DRAFT','DOMESTIC',date '2025-01-04',null),
           ('CONFIRMED','EXPORT',date '2025-01-04',null)
          ), source as (
           select gen_random_uuid() id,h.*,p.id customer_id from history h
           cross join partner p where p.tenant_id=:tenant and p.kind='CUSTOMER'
          ), orders as (
           insert into sales_order(tenant_id,id,site_id,customer_id,promised_on,priority,mode,terms,partial,
             stage,created_at,confirmed_at,cancelled_at,version)
           select :tenant,id,:site,customer_id,promise,1,mode,'Laboratório',true,stage,timestamptz '2024-12-01 10:00Z',
            case when stage<>'DRAFT' then timestamptz '2024-12-02 10:00Z' end,
            case when stage='CANCELLED' then timestamptz '2024-12-03 10:00Z' end,3
           from source returning id
          )
          insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,occurred_at,payload)
          select :tenant,id,3,case when stage='DELIVERED' then 'OrderDelivered' else 'OrderPartiallyDelivered' end,
            gen_random_uuid(),gen_random_uuid(),receipt,'{}'::jsonb from source join orders using(id) where receipt is not null
          """)
          .param("site", fab)
          .param("tenant", TENANT)
          .update();
      // 1 full on time, 1 full late, 1 partial, plus one older open order outside the window.
      assertEquals(
          new TransportPerformance.ServiceTotals(3, 1, 2, 1, 0, 0, 0),
          TransportPerformance.serviceTotals(db, TENANT, fab, period));
      assertEquals(
          empty, TransportPerformance.serviceTotals(db, TENANT, site(db, TENANT, "CD-01"), period));
      assertEquals(
          empty, TransportPerformance.serviceTotals(db, OTHER, site(db, OTHER, "FAB-01"), period));
    }
  }
}
