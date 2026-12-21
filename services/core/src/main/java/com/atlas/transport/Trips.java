package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.transport.RouteValidation.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/transport/trips")
class Trips {
  private final JdbcClient db;
  private final Journal journal;
  private final TransportAccess access;
  private final CargoRuns cargo;
  private final RouteRuns routes;
  private final Dispatch dispatch;
  private final GateTripBinding gates;
  private final TripExecution execution;

  Trips(
      JdbcClient db,
      Journal journal,
      TransportAccess access,
      CargoRuns cargo,
      RouteRuns routes,
      Dispatch dispatch,
      GateTripBinding gates,
      TripExecution execution) {
    this.execution = execution;
    this.db = db;
    this.dispatch = dispatch;
    this.gates = gates;
    this.journal = journal;
    this.access = access;
    this.cargo = cargo;
    this.routes = routes;
  }

  enum Alternative {
    BASELINE,
    OR_TOOLS
  }

  record PlanTrip(
      @NotNull UUID siteId,
      @NotNull UUID runId,
      @NotNull Alternative alternative,
      @NotNull UUID loadId,
      @NotNull UUID cargoId,
      @NotBlank @Size(max = 200) String reason) {}

  record TripDecision(
      @NotNull UUID siteId, @Positive int version, @NotBlank @Size(max = 200) String reason) {}

  record TripSummary(
      UUID id,
      UUID siteId,
      UUID runId,
      String alternative,
      UUID vehicleId,
      String vehicleCode,
      UUID driverId,
      String driverCode,
      UUID loadId,
      UUID cargoId,
      Instant startsAt,
      Instant endsAt,
      Instant dispatchedAt,
      UUID appointmentId,
      String state,
      int version) {}

  record TripStop(
      int seq,
      UUID visitId,
      String kind,
      String siteCode,
      Instant arrivalAt,
      Instant serviceAt,
      Instant endsAt,
      String state) {}

  record Reassignment(UUID originalId, UUID faultId, boolean ownProposal) {}

  record TripDetail(
      TripSummary trip,
      List<TripStop> stops,
      List<DriverPortal.DriverNote> reports,
      TripExecution.Execution execution,
      DispatchWindow dispatchWindow,
      Reassignment reassignment) {}

  record Pair(UUID vehicleId, String vehicleCode, UUID driverId, String driverCode) {}

  record Checked(Pair pair, Instant origin, RouteTrip trip, List<UUID> gateVisits) {}

  private static final String HISTORY =
      """
 select t.id,t.site_id,t.run_id,t.alternative,t.vehicle_id,v.code vehicle_code,t.driver_id,d.code driver_code,
 t.load_id,t.cargo_id,t.starts_at,a.ends_at,t.dispatched_at,t.state,t.version,r.appointment_id
 from transport_trip t join trip_schedule a on a.tenant_id=t.tenant_id and a.id=t.id join fleet_resource v on t.tenant_id=v.tenant_id and t.vehicle_id=v.id
 join fleet_resource d on t.tenant_id=d.tenant_id and t.driver_id=d.id
 join route_run r on (r.tenant_id,r.id)=(t.tenant_id,t.run_id)
 left join export_appointment e on e.tenant_id=r.tenant_id and e.id=r.appointment_id
 where t.tenant_id=? and t.site_id=?
 """;

  private static final String GRANTS =
      """
 and (r.appointment_id is null or 2=(select count(*) from site_grant g where g.tenant_id=e.tenant_id and g.subject=? and g.site_id in (e.terminal_id,e.destination)))
 """;

  private void requireTrip(UUID tenant, UUID site, UUID actor, UUID id) {
    if (db.sql(HISTORY + GRANTS + " and t.id=?")
        .params(tenant, site, actor, id)
        .query(TripSummary.class)
        .optional()
        .isEmpty()) throw new ResponseStatusException(NOT_FOUND);
  }

  private TripSummary find(UUID tenant, UUID site, UUID id) {
    return db.sql(HISTORY + " and t.id=?")
        .params(tenant, site, id)
        .query(TripSummary.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping
  List<TripSummary> tripHistory(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    var actor = access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(HISTORY + GRANTS + " order by t.created_at desc,t.id limit 50 offset ?")
        .params(tenant, siteId, actor, page * 50)
        .query(TripSummary.class)
        .list();
  }

  @GetMapping("/{id}")
  @Transactional(
      readOnly = true,
      isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ,
      timeout = 8)
  TripDetail tripDetail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID id) {
    var actor = access.require(jwt, tenant, siteId, false);
    requireTrip(tenant, siteId, actor, id);
    var summary = find(tenant, siteId, id);
    var stops =
        db.sql(
                "select max(ends_at) from trip_stop where tenant_id=? and trip_id=? and kind='PICKUP'")
            .params(tenant, id)
            .query(Instant.class)
            .single();
    return new TripDetail(
        summary,
        db.sql(
                """
 select seq,visit_id,kind,site_code,arrival_at,service_at,ends_at,state from scheduled_stop
 where tenant_id=? and trip_id=? order by seq
 """)
            .params(tenant, id)
            .query(TripStop.class)
            .list(),
        DriverPortal.notes(db, tenant, id),
        execution.read(tenant, id),
        dispatchWindow(tenant, summary.loadId, summary.startsAt, stops),
        db.sql(
                """
 select p.original_id,i.fault_id,p.actor=? own_proposal from depot_proposal p
 join depot_impact i on i.tenant_id=p.tenant_id and i.trip_id=p.original_id
 where p.tenant_id=? and p.trip_id=?
 """)
            .params(actor, tenant, id)
            .query(Reassignment.class)
            .optional()
            .orElse(null));
  }

  private DispatchWindow dispatchWindow(
      UUID tenant, UUID load, Instant departure, Instant finalPickup) {
    var slots =
        db.sql(
                """
     select distinct w.starts_at,w.ends_at from transport_load_unit u join dock_visit v
     on v.tenant_id=u.tenant_id and v.id=u.visit_id join dock_slot w on w.tenant_id=v.tenant_id and w.id=v.slot_id
     where u.tenant_id=? and u.load_id=?
     """)
            .params(tenant, load)
            .query(DispatchWindow.class)
            .list();
    return DispatchWindow.common(slots).intersect(new DispatchWindow(departure, finalPickup));
  }

  private static ResponseStatusException conflict() {
    return new ResponseStatusException(CONFLICT);
  }

  record StopSite(
      String code,
      double lon,
      double lat,
      String zone,
      String weekdays,
      LocalTime opens,
      LocalTime closes,
      LocalDate deliveryDay,
      UUID visitId) {}

  private void recheckSites(UUID tenant, PlanTrip r, RouteRuns.RouteDetail route, RouteTrip trip) {
    var sites =
        db.sql(
                """
    select s.code,st_x(s.coordinates) lon,st_y(s.coordinates) lat,s.zone,s.weekdays,s.opens,s.closes,rv.delivery_day,v.id visit_id
    from route_visit rv join dock_visit v on v.tenant_id=rv.tenant_id and v.id=rv.visit_id
    join order_summary o on o.tenant_id=v.tenant_id and o.id=v.order_id
    join site s on s.tenant_id=o.tenant_id and s.id=o.destination_id
    where rv.tenant_id=? and rv.run_id=? and s.active
    and exists(select from transport_load_unit u where u.tenant_id=v.tenant_id and u.load_id=? and u.visit_id=v.id)
    order by s.id for share of s
    """)
            .params(tenant, r.runId, r.loadId)
            .query(StopSite.class)
            .list();
    var base =
        db.sql(
                "select code,st_x(coordinates) lon,st_y(coordinates) lat from site where tenant_id=? and id=? and active for share")
            .params(tenant, r.siteId)
            .query(RouteRuns.Position.class)
            .optional()
            .orElseThrow(Trips::conflict);
    var nodes = route.input().graph().nodes();
    if (nodes.stream()
        .noneMatch(
            n ->
                n.code().equals(base.code())
                    && Math.abs(n.lon() - base.lon()) < 1e-7
                    && Math.abs(n.lat() - base.lat()) < 1e-7)) throw conflict();
    var calendar = new RouteCalendar(route.run().origin());
    for (var site : sites) {
      if (nodes.stream()
          .noneMatch(
              n ->
                  n.code().equals(site.code)
                      && Math.abs(n.lon() - site.lon) < 1e-7
                      && Math.abs(n.lat() - site.lat) < 1e-7)) throw conflict();
      var window =
          calendar.delivery(site.deliveryDay, site.weekdays, site.opens, site.closes, site.zone);
      if (trip.visits().stream()
          .noneMatch(
              v ->
                  v.kind().equals("DROPOFF")
                      && v.shipmentId().equals(site.visitId.toString())
                      && v.site().equals(site.code)
                      && v.startS() >= window.startS()
                      && v.endS() <= window.endS())) throw conflict();
    }
  }

  private Checked validate(Jwt jwt, UUID tenant, PlanTrip r) {
    try {
      var route = routes.routeDetail(jwt, tenant, r.siteId, r.runId);
      if (route.result() == null || !route.result().inputHash().equals(route.run().inputHash()))
        throw conflict();
      var solution = route.result().solution();
      var plan = r.alternative == Alternative.BASELINE ? solution.baseline() : solution.solver();
      if (plan == null) throw conflict();
      // Load cancellation and approval use the same lock before touching the trip.
      db.sql("select id from transport_load where tenant_id=? and site_id=? and id=? for update")
          .params(tenant, r.siteId, r.loadId)
          .query(UUID.class)
          .optional()
          .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
      var packing = cargo.cargoDetail(jwt, tenant, r.loadId, r.siteId, r.cargoId);
      if (!packing.run().current()
          || !"SUCCEEDED".equals(packing.run().state())
          || !packing.run().inputHash().equals(packing.result().inputHash())
          || !packing.result().proposal().omitted().isEmpty()) throw conflict();
      var input = packing.input();
      var command =
          new CargoRuns.CargoCommand(
              r.siteId,
              packing.run().loadVersion(),
              packing.destinations(),
              input.door().widthMm(),
              input.door().heightMm(),
              input.zones().getFirst().maxMassG(),
              r.reason);
      if (!cargo.snapshot(tenant, r.loadId, command).equals(input)) throw conflict();
      var pair =
          db.sql(
                  """
 select p.vehicle_id,v.code vehicle_code,p.driver_id,d.code driver_code from route_pair p
 join fleet_resource v on v.tenant_id=p.tenant_id and v.id=p.vehicle_id
 join fleet_resource d on d.tenant_id=p.tenant_id and d.id=p.driver_id
 where p.tenant_id=? and p.site_id=? and p.run_id=? and p.vehicle_id=?
 """)
              .params(tenant, r.siteId, r.runId, input.vehicle().id())
              .query(Pair.class)
              .optional()
              .orElseThrow(Trips::conflict);
      var trip =
          plan.trips().stream()
              .filter(
                  t ->
                      pair.vehicleCode.equals(t.vehicleId())
                          && pair.driverCode.equals(t.driverId()))
              .findFirst()
              .orElseThrow(Trips::conflict);
      List<UUID> visits = List.of();
      if (route.run().appointmentId() != null) {
        visits = gates.verify(tenant, r, route, trip, pair.vehicleId);
      } else {
        recheckSites(tenant, r, route, trip);
        var manifest =
            db.sql(
                    """
 select v.id visit_id,c.destination,c.gross_g,c.volume_mm3
 from dock_visit v join dock_candidate c on c.tenant_id=v.tenant_id and c.order_id=v.order_id
 join route_visit rv on rv.tenant_id=v.tenant_id and rv.visit_id=v.id and rv.visit_version=v.version
 join site s on s.tenant_id=c.tenant_id and s.code=c.destination and s.active
 where v.tenant_id=? and rv.site_id=? and rv.run_id=? and rv.delivery_day<=c.promised_on
 and exists(select from transport_load_unit u where u.tenant_id=v.tenant_id and u.visit_id=v.id and u.load_id=? and not u.released)
 order by v.id for share of s
 """)
                .params(tenant, r.siteId, r.runId, r.loadId)
                .query(TripBinding.Manifest.class)
                .list();
        int count =
            db.sql(
                    "select count(distinct visit_id) from transport_load_unit where tenant_id=? and load_id=?")
                .params(tenant, r.loadId)
                .query(Integer.class)
                .single();
        if (count != manifest.size()) throw conflict();
        TripBinding.verify(trip, manifest, packing.destinations());
      }
      var origin = route.run().origin();
      var last =
          trip.visits().stream()
              .filter(v -> v.kind().equals("PICKUP"))
              .mapToLong(v -> v.endS())
              .max()
              .orElseThrow();
      if (!dispatchWindow(
              tenant, r.loadId, origin.plusSeconds(trip.departureS()), origin.plusSeconds(last))
          .feasible()) throw conflict();
      return new Checked(pair, origin, trip, visits);
    } catch (JsonProcessingException | IllegalArgumentException ex) {
      throw conflict();
    }
  }

  private Journal.Change publish(
      UUID tenant, UUID key, UUID site, UUID id, String type, TripSummary before) {
    var next = find(tenant, site, id);
    db.sql(
            """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,?,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'runId',?::uuid,
 'loadId',?::uuid,'cargoId',?::uuid,'state',?::text,'alternative',?::text))
 """)
        .params(
            tenant,
            id,
            next.version,
            type,
            key,
            site,
            next.runId,
            next.loadId,
            next.cargoId,
            next.state,
            next.alternative)
        .update();
    return new Journal.Change(id, before, next);
  }

  private void identifyPlanner(UUID actor) {
    db.sql("select set_config('atlas.trip_actor',?,true)")
        .param(actor.toString())
        .query(String.class)
        .single();
  }

  @PostMapping
  @Transactional(timeout = 15)
  Journal.Receipt planTrip(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody PlanTrip r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    if (!db.sql(
            """
 select exists(select from route_run r left join export_appointment e on e.tenant_id=r.tenant_id and e.id=r.appointment_id
 where r.tenant_id=? and r.id=?
 """
                + GRANTS
                + ")")
        .params(tenant, r.runId, actor)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(NOT_FOUND);
    return journal.run(
        tenant,
        actor,
        key,
        "TripPlanned",
        r.reason,
        r,
        () -> {
          identifyPlanner(actor);
          var check = validate(jwt, tenant, r);
          var trip = check.trip;
          var id =
              db.sql(
                      """
 insert into transport_trip(tenant_id,site_id,run_id,alternative,vehicle_id,driver_id,load_id,cargo_id,starts_at,ends_at)
 values(?,?,?,?,?,?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      r.siteId,
                      r.runId,
                      r.alternative.name(),
                      check.pair.vehicleId,
                      check.pair.driverId,
                      r.loadId,
                      r.cargoId,
                      Timestamp.from(check.origin.plusSeconds(trip.departureS())),
                      Timestamp.from(check.origin.plusSeconds(trip.endS())))
                  .query(UUID.class)
                  .single();
          int seq = 0;
          for (var stop : trip.visits()) {
            // One service interval for the sealed box, linked to every dock visit.
            for (var visit :
                check.gateVisits.isEmpty()
                    ? List.of(UUID.fromString(stop.shipmentId()))
                    : check.gateVisits) {
              db.sql(
                      """
 insert into trip_stop(tenant_id,trip_id,run_id,seq,visit_id,kind,site_code,arrival_at,service_at,ends_at)
 values(?,?,?,?,?,?,?,?,?,?)
 """)
                  .params(
                      tenant,
                      id,
                      r.runId,
                      ++seq,
                      visit,
                      stop.kind(),
                      stop.site(),
                      Timestamp.from(check.origin.plusSeconds(stop.arrivalS())),
                      Timestamp.from(check.origin.plusSeconds(stop.startS())),
                      Timestamp.from(check.origin.plusSeconds(stop.endS())))
                  .update();
            }
          }
          return publish(tenant, key, r.siteId, id, "TripPlanned", null);
        });
  }

  @PostMapping("/{id}/dispatch")
  @Transactional(timeout = 20)
  Journal.Receipt dispatchTrip(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody TripDecision r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    requireTrip(tenant, r.siteId, actor, id);
    return journal.run(
        tenant,
        actor,
        key,
        "TripDispatched",
        r.reason,
        List.of(id, r),
        () -> {
          var before = find(tenant, r.siteId, id);
          if (before.version != r.version || !before.state.equals("APPROVED")) throw conflict();
          dispatch.confirm(
              tenant,
              before,
              r.reason,
              () ->
                  validate(
                      jwt,
                      tenant,
                      new PlanTrip(
                          r.siteId,
                          before.runId,
                          Alternative.valueOf(before.alternative),
                          before.loadId,
                          before.cargoId,
                          r.reason)));
          return publish(tenant, key, r.siteId, id, "TripDispatched", before);
        });
  }

  @PostMapping("/{id}/approve")
  @Transactional(timeout = 15)
  Journal.Receipt approveTrip(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody TripDecision r) {
    return decide(jwt, tenant, key, id, r, true);
  }

  @PostMapping("/{id}/cancel")
  @Transactional(timeout = 15)
  Journal.Receipt cancelTrip(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody TripDecision r) {
    return decide(jwt, tenant, key, id, r, false);
  }

  private Journal.Receipt decide(
      Jwt jwt, UUID tenant, UUID key, UUID id, TripDecision r, boolean approve) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    requireTrip(tenant, r.siteId, actor, id);
    String action = approve ? "TripApproved" : "TripCancelled";
    return journal.run(
        tenant,
        actor,
        key,
        action,
        r.reason,
        List.of(id, r),
        () -> {
          var before = find(tenant, r.siteId, id);
          if (before.version != r.version
              || !("PLANNED".equals(before.state) || (!approve && "APPROVED".equals(before.state))))
            throw conflict();
          identifyPlanner(actor);
          if (approve)
            validate(
                jwt,
                tenant,
                new PlanTrip(
                    r.siteId,
                    before.runId,
                    Alternative.valueOf(before.alternative),
                    before.loadId,
                    before.cargoId,
                    r.reason));
          if (db.sql(
                      "update transport_trip set state=?,version=version+1 where tenant_id=? and id=? and version=?")
                  .params(approve ? "APPROVED" : "CANCELLED", tenant, id, r.version)
                  .update()
              != 1) throw conflict();
          return publish(tenant, key, r.siteId, id, action, before);
        });
  }
}
