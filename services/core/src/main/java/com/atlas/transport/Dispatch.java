package com.atlas.transport;

import static org.springframework.http.HttpStatus.CONFLICT;

import com.atlas.inventory.DispatchStock;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Service
@Transactional(propagation = Propagation.MANDATORY)
class Dispatch {
  private final JdbcClient db;
  private final DispatchStock stock;

  Dispatch(JdbcClient db, DispatchStock stock) {
    this.db = db;
    this.stock = stock;
  }

  private static void require(boolean valid) {
    if (!valid) throw new ResponseStatusException(CONFLICT);
  }

  void confirm(UUID tenant, Trips.TripSummary t, String reason, Runnable revalidate) {
    var orders =
        db.sql(
                """
 select o.id from sales_order o where o.tenant_id=? and o.site_id=? and o.stage='CONFIRMED' and o.mode=?
 and exists(select from trip_stop p join dock_visit v on p.tenant_id=v.tenant_id and p.visit_id=v.id
 where p.tenant_id=o.tenant_id and p.trip_id=? and v.order_id=o.id) order by o.id for update
 """)
            .params(tenant, t.siteId(), t.appointmentId() == null ? "DOMESTIC" : "EXPORT", t.id())
            .query(UUID.class)
            .list();
    int pickups =
        db.sql("select count(*) from trip_stop where tenant_id=? and trip_id=? and kind='PICKUP'")
            .params(tenant, t.id())
            .query(Integer.class)
            .single();
    require(!orders.isEmpty() && orders.size() == pickups);
    var boxes =
        db.sql(
                """
 select h.id from handling_unit h join transport_load_unit u on h.tenant_id=u.tenant_id and h.id=u.unit_id
 where u.tenant_id=? and u.load_id=? and not u.released and h.state='SEALED' order by h.id for update of h
 """)
            .params(tenant, t.loadId())
            .query(UUID.class)
            .list();
    require(!boxes.isEmpty());
    var docks =
        db.sql(
                """
 select v.id from dock_visit v join trip_stop p on p.tenant_id=v.tenant_id and p.visit_id=v.id
 where v.tenant_id=? and p.trip_id=? and p.kind='PICKUP' and v.state='READY' order by v.id for update of v
 """)
            .params(tenant, t.id())
            .query(UUID.class)
            .list();
    require(docks.size() == pickups);
    revalidate.run();
    require(
        db.sql(
                    "update transport_trip set state='DISPATCHED',version=version+1 where tenant_id=? and id=? and state='APPROVED' and version=?")
                .params(tenant, t.id(), t.version())
                .update()
            == 1);
    stock.ship(tenant, t.siteId(), t.id(), reason);
    // Close the load first. Later changes to the visits must not invalidate a dispatched load.
    require(
        close(
                tenant,
                t.id(),
                List.of(t.loadId()),
                """
 update transport_load set state='SHIPPED',version=version+1 where tenant_id=:tenant and id in (:ids) and state='DRAFT'
 """,
                "TransportLoadShipped")
            == 1);
    require(
        close(
                tenant,
                t.id(),
                boxes,
                """
 update handling_unit set state='SHIPPED',version=version+1,closed_at=clock_timestamp()
 where tenant_id=:tenant and id in (:ids) and state='SEALED'
 """,
                "PackageShipped")
            == boxes.size());
    require(
        close(
                tenant,
                t.id(),
                docks,
                """
 update dock_visit set state='SHIPPED',version=version+1
 where tenant_id=:tenant and id in (:ids) and state='READY'
 """,
                "DockVisitShipped")
            == docks.size());
    require(
        close(
                tenant,
                t.id(),
                orders,
                """
 update sales_order set stage='FULFILLING',version=version+1
 where tenant_id=:tenant and id in (:ids) and stage='CONFIRMED'
 """,
                "OrderDispatched")
            == orders.size());
  }

  private static String event(String type) {
    return """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 select tenant_id,id,version,'%s',current_setting('atlas.correlation_id')::uuid,cast(:trip as uuid),
 jsonb_build_object('tripId',cast(:trip as uuid),'siteId',site_id) from changed
 """
        .formatted(type);
  }

  private int close(UUID tenant, UUID trip, List<UUID> ids, String statement, String type) {
    return db.sql(
            "with changed as ("
                + statement
                + " returning id,version,tenant_id,site_id) "
                + event(type))
        .param("tenant", tenant)
        .param("trip", trip)
        .param("ids", ids)
        .update();
  }
}
