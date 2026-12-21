package com.atlas.transport;

import static org.springframework.http.HttpStatus.CONFLICT;

import com.atlas.transport.RouteRuns.*;
import com.atlas.transport.RouteValidation.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
record GateTripBinding(JdbcClient db) {
  record Gate(
      String base,
      double baseLon,
      double baseLat,
      String port,
      double lon,
      double lat,
      Instant opensAt,
      Instant closesAt,
      long grossG,
      long volumeMm3,
      int legs) {}

  record Leg(String source, String destination, int seconds, double lon, double lat) {}

  List<UUID> verify(
      UUID tenant, Trips.PlanTrip plan, RouteDetail route, RouteTrip trip, UUID vehicle) {
    var id = route.run().appointmentId();
    var gate =
        db.sql(
                """
 select f.code base,st_x(f.coordinates) base_lon,st_y(f.coordinates) base_lat,
 t.code port,st_x(t.coordinates) lon,st_y(t.coordinates) lat,e.starts_at opens_at,e.ends_at closes_at,
 c.gross_g,c.width_mm::bigint*c.length_mm*c.height_mm volume_mm3,
 coalesce(jsonb_array_length(a.after_data#>'{result,approach,legs}'),0) legs
 from export_appointment e join port_container c on c.tenant_id=e.tenant_id and c.id=e.container_id
 join site f on f.tenant_id=e.tenant_id and f.id=e.site_id and f.active
 join site t on t.tenant_id=e.tenant_id and t.id=e.terminal_id and t.active
 join site d on d.tenant_id=e.tenant_id and d.id=e.destination and d.active
 join lane n on n.tenant_id=e.tenant_id and n.id=e.lane_id and n.version=e.lane_version and n.active
 join audit_entry a on a.tenant_id=e.tenant_id and a.resource=e.id and a.action='ExportAppointmentBooked'
 where e.tenant_id=? and e.site_id=? and e.id=? and e.load_id=? and e.cargo_id=? and e.vehicle_id=?
 and e.state='SCHEDULED' and n.capacity_kg::bigint*1000>=c.gross_g for share of f,t,d,n
 """)
            .params(tenant, plan.siteId(), id, plan.loadId(), plan.cargoId(), vehicle)
            .query(Gate.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    var legs =
        db.sql(
                """
 select f.code source,t.code destination,n.duration_s seconds,st_x(t.coordinates) lon,st_y(t.coordinates) lat
 from audit_entry a cross join lateral jsonb_array_elements(a.after_data#>'{result,approach,legs}') with ordinality path(leg,seq)
 join lane n on n.tenant_id=a.tenant_id and n.id=(leg->>'id')::uuid and n.version=(leg->>'version')::bigint and n.active and n.mode='ROAD'
 join site f on f.tenant_id=n.tenant_id and f.id=n.source and f.active
 join site t on t.tenant_id=n.tenant_id and t.id=n.destination and t.active
 where a.tenant_id=? and a.resource=? and a.action='ExportAppointmentBooked'
 and least(n.capacity_kg,f.capacity_kg,t.capacity_kg)::bigint*1000>=?
 order by seq limit 4097 for share of n,f,t
 """)
            .params(tenant, id, gate.grossG)
            .query(Leg.class)
            .list();
    verifyJourney(id, gate, legs, route, trip);
    var visits =
        db.sql(
                """
 select v.id from dock_visit v join route_visit r on r.tenant_id=v.tenant_id and r.visit_id=v.id and r.visit_version=v.version
 join sales_order o on o.tenant_id=v.tenant_id and o.id=v.order_id and o.mode='EXPORT' and o.stage='CONFIRMED'
 where v.tenant_id=? and v.site_id=? and r.run_id=? and v.state='READY'
 and exists(select from transport_load_unit u where u.tenant_id=v.tenant_id and u.load_id=? and u.visit_id=v.id and not u.released)
 order by v.id limit 65 for share of v,o
 """)
            .params(tenant, plan.siteId(), plan.runId(), plan.loadId())
            .query(UUID.class)
            .list();
    if (visits.isEmpty()
        || visits.size() > 64
        || !db.sql(
                """
 select (select count(distinct visit_id) from transport_load_unit where tenant_id=? and load_id=?)=?
 and (select count(*) from route_visit where tenant_id=? and run_id=?)=?
 """)
            .params(tenant, plan.loadId(), visits.size(), tenant, plan.runId(), visits.size())
            .query(Boolean.class)
            .single()) throw new ResponseStatusException(CONFLICT);
    return visits;
  }

  static void verifyJourney(UUID id, Gate gate, List<Leg> legs, RouteDetail route, RouteTrip trip) {
    if (legs.isEmpty()
        || legs.size() != gate.legs
        || legs.size() > 4096
        || trip.visits().size() != 2) throw new IllegalArgumentException("stale approach");
    var graph = route.input().graph();
    var pickup = trip.visits().getFirst();
    var drop = trip.visits().getLast();
    TripBinding.verify(
        trip,
        List.of(new TripBinding.Manifest(id, gate.port, gate.grossG, gate.volumeMm3)),
        List.of(gate.port));
    if (!gate.base.equals(pickup.site())
        || route.run().origin().plusSeconds(drop.startS()).isBefore(gate.opensAt)
        || route.run().origin().plusSeconds(drop.endS()).isAfter(gate.closesAt))
      throw new IllegalArgumentException("gate window");
    var path =
        route.result().geometry().stream()
            .filter(p -> p.source().equals(gate.base) && p.target().equals(gate.port))
            .findFirst()
            .orElseThrow(IllegalArgumentException::new);
    locate(graph, gate.base, gate.baseLon, gate.baseLat);
    int i = 0;
    for (var leg : legs) {
      locate(graph, leg.destination, leg.lon, leg.lat);
      if (!path.vertices().get(i).equals(leg.source))
        throw new IllegalArgumentException("lane source");
      long seconds = 0;
      do {
        if (i + 1 >= path.vertices().size()) throw new IllegalArgumentException("lane destination");
        String from = path.vertices().get(i++), to = path.vertices().get(i);
        seconds +=
            graph.roads().stream()
                .filter(r -> r.source().equals(from) && r.target().equals(to))
                .findFirst()
                .orElseThrow(IllegalArgumentException::new)
                .seconds();
      } while (!path.vertices().get(i).equals(leg.destination));
      if (seconds != leg.seconds) throw new IllegalArgumentException("lane duration");
    }
    if (i + 1 != path.vertices().size()) throw new IllegalArgumentException("incomplete approach");
  }

  private static void locate(RoadGraph graph, String code, double lon, double lat) {
    if (graph.nodes().stream()
        .noneMatch(
            n ->
                n.code().equals(code)
                    && Math.abs(n.lon() - lon) < 1e-7
                    && Math.abs(n.lat() - lat) < 1e-7))
      throw new IllegalArgumentException("site changed");
  }
}
