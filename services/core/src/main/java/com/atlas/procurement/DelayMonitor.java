package com.atlas.procurement;

import com.atlas.audit.Journal;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class DelayMonitor {
  private static final UUID SYSTEM = UUID.fromString("00000000-0000-4000-8000-000000000001");
  private final JdbcClient db;
  private final Journal journal;

  DelayMonitor(JdbcClient db, Journal journal) {
    this.db = db;
    this.journal = journal;
  }

  record Missed(UUID tenantId, UUID id, LocalDate expectedOn, long version) {}

  @Scheduled(fixedDelay = 30000)
  @Transactional
  public void detect() {
    var late =
        db.sql(
                """
   select o.tenant_id,o.id,p.expected_on,o.version from purchase_order o
   join purchase_schedule p on p.tenant_id=o.tenant_id and p.id=o.id
   join site s on s.tenant_id=o.tenant_id and s.id=o.site_id
   where o.stage='ORDERED' and p.received<p.quantity and p.expected_on<(now() at time zone s.zone)::date
   order by p.expected_on,o.tenant_id,o.id limit 40 for update of o skip locked
   """)
            .query(Missed.class)
            .list();
    for (var po : late) {
      var key = UUID.randomUUID();
      String reason = "Prazo vencido com saldo a receber";
      journal.run(
          po.tenantId,
          SYSTEM,
          key,
          "SupplierDeadlineMissed",
          reason,
          po,
          () -> {
            var incident =
                db.sql(
                        """
     insert into supply_delay(tenant_id,purchase_id,purchase_version,deadline,reason)
     values(?,?,?,?,?) returning id
     """)
                    .params(po.tenantId, po.id, po.version + 1, po.expectedOn, reason)
                    .query(UUID.class)
                    .single();
            db.sql("update purchase_order set version=version+1 where tenant_id=? and id=?")
                .params(po.tenantId, po.id)
                .update();
            db.sql(
                    """
     insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
     select tenant_id,id,version,'SupplierDeadlineMissed',current_setting('atlas.correlation_id')::uuid,?,
      jsonb_build_object('siteId',site_id,'productId',product_id,'incidentId',incident_id,'dueOn',due_on)
     from purchase_schedule where tenant_id=? and id=?
     """)
                .params(key, po.tenantId, po.id)
                .update();
            return new Journal.Change(po.id, po, incident);
          });
    }
  }
}
