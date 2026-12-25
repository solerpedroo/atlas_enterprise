package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.transport.RouteRuns.*;
import com.atlas.transport.RouteValidation.*;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** One pickup of the sealed container, with all underlying dock visits kept for replay. */
@Service
class GateRouting {
  private final JdbcClient db;

  GateRouting(JdbcClient db) {
    this.db = db;
  }

  record GateRouteCommand(
      Network network,
      @NotNull UUID siteId,
      @NotNull UUID appointmentId,
      @NotNull UUID driverId,
      @Positive int driverVersion,
      @NotNull UUID shiftId,
      @Min(1) @Max(86400) int loadingS,
      @Min(1) @Max(86400) int gateS,
      @NotNull Boolean returnToDepot,
      @NotBlank @Size(max = 200) String reason) {}

  record Terminals(UUID terminalId, UUID destination) {}

  record Booking(
      UUID loadId,
      UUID vehicleId,
      int vehicleVersion,
      String terminal,
      double lon,
      double lat,
      String zone,
      Instant opensAt,
      Instant closesAt,
      long grossG,
      long volumeMm3) {}

  record Visit(UUID id, int version, Instant startAt, Instant endAt, int priority) {}

  record Plan(RouteCommand command, Booking booking, List<Visit> visits) {}

  Terminals terminals(UUID tenant, GateRouteCommand r) {
    return db.sql(
            "select terminal_id,destination from export_appointment where tenant_id=? and site_id=? and id=?")
        .params(tenant, r.siteId, r.appointmentId)
        .query(Terminals.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  Plan load(UUID tenant, GateRouteCommand r) {
    var booking =
        db.sql(
                """
 select l.id load_id,l.vehicle_id,l.vehicle_version,t.code terminal,st_x(t.coordinates) lon,
 st_y(t.coordinates) lat,t.zone,e.starts_at opens_at,e.ends_at closes_at,c.gross_g,
 c.width_mm::bigint*c.length_mm*c.height_mm volume_mm3
 from export_appointment e join transport_load l on l.tenant_id=e.tenant_id and l.id=e.load_id
 join port_container c on c.tenant_id=e.tenant_id and c.id=e.container_id
 join lane n on n.tenant_id=e.tenant_id and n.id=e.lane_id and n.version=e.lane_version and n.active
 join site t on t.tenant_id=e.tenant_id and t.id=e.terminal_id and t.active
 join site d on d.tenant_id=e.tenant_id and d.id=e.destination and d.active
 where e.tenant_id=? and e.site_id=? and e.id=? and e.state='SCHEDULED' and e.ends_at>clock_timestamp()
 and exists(select from cargo_ready x where x.tenant_id=l.tenant_id and x.id=l.id)
 for share of l,n,t,d
 """)
            .params(tenant, r.siteId, r.appointmentId)
            .query(Booking.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    var visits =
        db.sql(
                """
 select v.id,v.version,w.starts_at start_at,w.ends_at end_at,6-o.priority priority
 from dock_visit v join dock_slot w on w.tenant_id=v.tenant_id and w.id=v.slot_id
 join sales_order o on o.tenant_id=v.tenant_id and o.id=v.order_id
 where v.tenant_id=? and v.site_id=? and exists(select from transport_load_unit u
 where u.tenant_id=v.tenant_id and u.visit_id=v.id and u.load_id=? and not u.released)
 order by v.id limit 65 for share of v
 """)
            .params(tenant, r.siteId, booking.loadId)
            .query(Visit.class)
            .list();
    if (visits.isEmpty() || visits.size() > 64)
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    var pair =
        new RoutePair(
            null,
            booking.vehicleId,
            booking.vehicleVersion,
            r.driverId,
            r.driverVersion,
            r.shiftId,
            r.returnToDepot);
    var day = booking.opensAt.atZone(ZoneId.of(booking.zone)).toLocalDate();
    var windows =
        visits.stream()
            .map(v -> new DeliveryWindow(null, v.id, v.version, day, r.loadingS, r.gateS))
            .toList();
    return new Plan(
        new RouteCommand(
            r.network == null ? Network.MICRO : r.network,
            r.siteId,
            List.of(pair),
            windows,
            List.of(),
            2000,
            r.reason),
        booking,
        visits);
  }

  static Shipment shipment(
      UUID appointment, Plan plan, String base, RouteVehicle vehicle, RouteCalendar calendar) {
    var box = plan.booking;
    Instant start =
        plan.visits.stream().map(Visit::startAt).max(Comparator.naturalOrder()).orElseThrow();
    Instant end =
        plan.visits.stream().map(Visit::endAt).min(Comparator.naturalOrder()).orElseThrow();
    var pickup = calendar.available(start, end);
    var drop = calendar.available(box.opensAt, box.closesAt);
    var service = plan.command.deliveries().getFirst();
    int priority = plan.visits.stream().mapToInt(Visit::priority).max().orElseThrow();
    if (box.grossG > vehicle.payloadG()
        || box.volumeMm3 > vehicle.volumeMm3()
        || service.loadingS() > pickup.endS() - pickup.startS()
        || service.unloadingS() > drop.endS() - drop.startS())
      throw new IllegalArgumentException("invalid container or service window");
    return new Shipment(
        appointment.toString(),
        new RouteStop(base, pickup, service.loadingS(), 0),
        new RouteStop(box.terminal, drop, service.unloadingS(), 0),
        box.grossG,
        box.volumeMm3,
        priority,
        List.of(vehicle.id()));
  }
}
