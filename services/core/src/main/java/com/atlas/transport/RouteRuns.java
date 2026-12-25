package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.transport.RouteValidation.*;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.io.IOException;
import java.time.*;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Planning before load consolidation. A proposal never claims a visit, truck or driver. */
@RestController
@RequestMapping("/api/v1/transport/routes")
class RouteRuns {
  private final JdbcClient db;
  private final ObjectMapper json;
  private final Journal journal;
  private final TransportAccess access;
  private final RoadGraph micro, campus;
  private final GateRouting gates;

  RouteRuns(
      JdbcClient db, ObjectMapper json, Journal journal, TransportAccess access, GateRouting gates)
      throws IOException {
    this.db = db;
    this.json = json;
    this.journal = journal;
    this.access = access;
    this.gates = gates;
    try (var file = new ClassPathResource("road-graph/micro.json").getInputStream()) {
      micro = json.readValue(file, RoadGraph.class);
    }
    try (var file = new ClassPathResource("road-graph/campus.json").getInputStream()) {
      campus = json.readValue(file, RoadGraph.class);
    }
  }

  record RoutePair(
      @JsonInclude(JsonInclude.Include.NON_NULL) UUID depotId,
      @NotNull UUID vehicleId,
      @Positive int vehicleVersion,
      @NotNull UUID driverId,
      @Positive int driverVersion,
      @NotNull UUID shiftId,
      @NotNull Boolean returnToDepot) {}

  record DeliveryWindow(
      @JsonInclude(JsonInclude.Include.NON_NULL) UUID depotId,
      @NotNull UUID visitId,
      @Positive int version,
      @NotNull LocalDate deliveryDay,
      @Min(1) @Max(86400) int loadingS,
      @Min(1) @Max(86400) int unloadingS) {}

  record RoadClosure(
      @NotBlank @Size(max = 64) String source, @NotBlank @Size(max = 64) String target) {}

  enum Network {
    MICRO,
    CAMPUS
  }

  record RouteCommand(
      Network network,
      @NotNull UUID siteId,
      @NotEmpty @Size(max = 32) List<@NotNull @Valid RoutePair> pairs,
      @NotEmpty @Size(max = 64) List<@NotNull @Valid DeliveryWindow> deliveries,
      @NotNull @Size(max = 512) List<@NotNull @Valid RoadClosure> closed,
      @Min(100) @Max(30000) int timeLimitMs,
      @NotBlank @Size(max = 200) String reason) {}

  record RouteRun(
      UUID id,
      UUID siteId,
      Instant origin,
      Instant createdAt,
      Instant finishedAt,
      String state,
      String inputHash,
      UUID appointmentId,
      UUID loadId,
      UUID cargoId) {}

  record RouteDetail(RouteRun run, RouteInput input, RouteOutput result) {}

  record Stored(String snapshot, String result) {}

  record Event(UUID eventId, String digest) {}

  record Position(String code, double lon, double lat) {}

  record Destination(
      String code,
      double lon,
      double lat,
      String weekdays,
      LocalTime opens,
      LocalTime closes,
      String zone,
      String mode,
      LocalDate promisedOn,
      int priority,
      Instant startsAt,
      Instant endsAt,
      long grossG,
      long volumeMm3) {}

  record Equipment(
      String code,
      String driverCode,
      int widthMm,
      int heightMm,
      int depthMm,
      long payloadG,
      String temperature,
      long fixedCents,
      long kmCents,
      long hourCents,
      Instant startsAt,
      Instant endsAt,
      Instant breakStart,
      Instant breakEnd) {}

  record Fleet(RouteVehicle vehicle, LoadFit.Bay bay) {}

  private static final String HISTORY =
      """
  select r.id,d.site_id,r.origin,r.created_at,r.finished_at,r.state,r.input_hash,r.appointment_id,e.load_id,e.cargo_id
  from route_depot d join route_run r on d.tenant_id=r.tenant_id and d.run_id=r.id
  left join export_appointment e on e.tenant_id=r.tenant_id and e.id=r.appointment_id
  where d.tenant_id=? and d.site_id=? and (r.appointment_id is null or
    2=(select count(*) from site_grant g where g.tenant_id=r.tenant_id and g.site_id in (e.terminal_id,e.destination) and g.subject=?))
  and not exists (
    select from route_depot other where other.tenant_id=r.tenant_id and other.run_id=r.id
    and not exists (select from site_grant g where g.tenant_id=other.tenant_id
      and g.site_id=other.site_id and g.subject=?))
  """;

  @GetMapping
  List<RouteRun> routeHistory(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    var actor = access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(HISTORY + " order by r.created_at desc,r.id limit 50 offset ?")
        .params(tenant, siteId, actor, actor, page * 50)
        .query(RouteRun.class)
        .list();
  }

  @GetMapping("/{id}")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 8)
  RouteDetail routeDetail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID id)
      throws JsonProcessingException {
    var actor = access.require(jwt, tenant, siteId, false);
    var run =
        db.sql(HISTORY + " and r.id=?")
            .params(tenant, siteId, actor, actor, id)
            .query(RouteRun.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    var data =
        db.sql(
                """
    select o.payload->>'snapshot' snapshot,r.result::text result from route_run r
    join domain_outbox o on r.tenant_id=o.tenant_id and r.request_event=o.event_id
    where r.tenant_id=? and r.id=? and o.aggregate_id=r.id and r.input_hash=encode(sha256(convert_to(o.payload->>'snapshot','UTF8')),'hex')
    """)
            .params(tenant, id)
            .query(Stored.class)
            .single();
    var input = json.readValue(data.snapshot, RouteInput.class);
    var result = data.result == null ? null : json.readValue(data.result, RouteOutput.class);
    if (result != null) RouteValidation.verify(input, result);
    return new RouteDetail(run, input, result);
  }

  @PostMapping
  @Transactional(timeout = 15)
  Journal.Receipt planRoutes(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody RouteCommand r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    var depots = depots(r);
    // Check every grant before Journal can return a prior receipt.
    if (db.sql(
                "select count(*) from site_grant where tenant_id=:tenant and subject=:actor and site_id in (:depots)")
            .param("tenant", tenant)
            .param("actor", actor)
            .param("depots", depots)
            .query(Integer.class)
            .single()
        != depots.size()) throw new ResponseStatusException(NOT_FOUND);
    return journal.run(
        tenant,
        actor,
        key,
        "RouteRequested",
        r.reason,
        r,
        () -> request(tenant, actor, key, r, depots, null, null));
  }

  @PostMapping("/gate")
  @Transactional(timeout = 15)
  Journal.Receipt planGateRoute(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody GateRouting.GateRouteCommand r) {
    var actor = access.require(jwt, tenant, r.siteId(), true);
    var ends = gates.terminals(tenant, r);
    access.require(jwt, tenant, ends.terminalId(), true);
    access.require(jwt, tenant, ends.destination(), true);
    return journal.run(
        tenant,
        actor,
        key,
        "RouteRequested",
        r.reason(),
        r,
        () -> {
          var plan = gates.load(tenant, r);
          return request(
              tenant, actor, key, plan.command(), Set.of(r.siteId()), r.appointmentId(), plan);
        });
  }

  private static UUID origin(RouteCommand r, UUID depot) {
    return depot == null ? r.siteId : depot;
  }

  static Set<UUID> depots(RouteCommand r) {
    Set<UUID> fleet = new TreeSet<>(), pickups = new TreeSet<>();
    for (var pair : r.pairs) fleet.add(origin(r, pair.depotId));
    for (var delivery : r.deliveries) pickups.add(origin(r, delivery.depotId));
    require(fleet.contains(r.siteId) && fleet.equals(pickups));
    return fleet;
  }

  private static void require(boolean valid) {
    if (!valid) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
  }

  static void locate(RoadGraph graph, String code, double lon, double lat) {
    require(
        graph.nodes().stream()
            .anyMatch(
                n ->
                    n.code().equals(code)
                        && Math.abs(n.lon() - lon) < 1e-7
                        && Math.abs(n.lat() - lat) < 1e-7));
  }

  private Fleet equipment(
      UUID tenant, UUID site, String depot, RoutePair p, RouteCalendar calendar, UUID appointment) {
    var e =
        db.sql(
                """
    select v.code,d.code driver_code,v.width_mm,v.height_mm,v.depth_mm,v.payload_g,v.temperature,
    v.fixed_cents,v.km_cents,v.hour_cents,w.starts_at,w.ends_at,w.break_start,w.break_end
    from fleet_resource v join fleet_resource d on v.tenant_id=d.tenant_id and v.site_id=d.site_id and v.vehicle_class=d.vehicle_class
    join fleet_calendar w on d.tenant_id=w.tenant_id and d.id=w.resource_id
    where v.tenant_id=? and v.site_id=? and v.id=? and d.id=? and w.id=? and v.version=? and d.version=?
    and not exists(select from rescue_duty u where u.tenant_id=v.tenant_id and (u.vehicle_id=v.id or u.driver_id=d.id))
    and not exists(select from custody_hold h where h.tenant_id=v.tenant_id and (h.vehicle_id=v.id or h.driver_id=d.id))
    and not exists(select from vehicle_breakdown b where b.tenant_id=v.tenant_id and b.vehicle_id=v.id)
    and v.kind='VEHICLE' and d.kind='DRIVER' and w.kind='SHIFT' and not w.cancelled for share of v,d
    """)
            .params(
                tenant, site, p.vehicleId, p.driverId, p.shiftId, p.vehicleVersion, p.driverVersion)
            .query(Equipment.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    var shift = calendar.available(e.startsAt, e.endsAt);
    var blocks =
        new ArrayList<>(
            db.sql(
                    """
    select starts_at,ends_at from (
      select tenant_id,resource_id,starts_at,ends_at from fleet_calendar
      where kind in ('MAINTENANCE','ABSENCE') and not cancelled
      union all select tenant_id,resource_id,starts_at,ends_at from fleet_assignment
      where (trip_id is not null or ?::uuid is null or appointment_id is distinct from ?::uuid)
    ) busy where tenant_id=? and resource_id in (?,?) and starts_at<? and ends_at>?
    order by starts_at limit 129
    """)
                .params(
                    appointment,
                    appointment,
                    tenant,
                    p.vehicleId,
                    p.driverId,
                    java.sql.Timestamp.from(e.endsAt),
                    java.sql.Timestamp.from(e.startsAt))
                .query(RouteCalendar.Block.class)
                .list());
    require(blocks.size() <= 128);
    if (e.breakStart != null) blocks.add(new RouteCalendar.Block(e.breakStart, e.breakEnd));
    var bay = new LoadFit.Bay(e.widthMm, e.heightMm, e.depthMm, e.payloadG, e.temperature);
    return new Fleet(
        new RouteVehicle(
            e.code,
            e.driverCode,
            depot,
            shift,
            calendar.blocks(shift, blocks),
            e.payloadG,
            bay.volume(),
            e.fixedCents,
            e.kmCents,
            e.hourCents,
            p.returnToDepot,
            86400,
            86400,
            2000000),
        bay);
  }

  private Shipment shipment(
      UUID tenant,
      UUID site,
      String depot,
      DeliveryWindow d,
      List<Fleet> fleet,
      RouteCalendar calendar,
      Set<String> modes,
      RoadGraph graph) {
    var destination =
        db.sql(
                """
   select c.destination code,st_x(s.coordinates) lon,st_y(s.coordinates) lat,s.weekdays,s.opens,s.closes,s.zone,c.mode,
   c.promised_on,6-c.priority priority,c.starts_at,c.ends_at,c.gross_g,c.volume_mm3
   from transport_candidate c join site s on c.tenant_id=s.tenant_id and c.destination=s.code and s.active
   where c.tenant_id=? and c.site_id=? and c.visit_id=? and c.version=? for share of s
   """)
            .params(tenant, site, d.visitId, d.version)
            .query(Destination.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    locate(graph, destination.code, destination.lon, destination.lat);
    modes.add(destination.mode);
    require(modes.size() == 1 && !d.deliveryDay.isAfter(destination.promisedOn));
    var units =
        db.sql(
                """
    select h.id unit_id,k.visit_id,h.order_id,?::text destination,h.width_mm,h.height_mm,h.depth_mm,
      h.gross_g,h.orientation,h.temperature,h.fragile,h.max_stack_g
    from dock_check k join handling_unit h on k.tenant_id=h.tenant_id and k.unit_id=h.id
    where k.tenant_id=? and k.visit_id=? order by h.id
    """)
            .params(destination.code, tenant, d.visitId)
            .query(LoadFit.LoadUnit.class)
            .list();
    require(
        !units.isEmpty()
            && destination.volumeMm3 <= 1000000000000L
            && destination.grossG <= 1000000000L);
    var eligible =
        fleet.stream()
            .filter(f -> f.vehicle.depot().equals(depot))
            .filter(
                f ->
                    units.stream()
                        .allMatch(
                            u ->
                                u.temperature().equals(f.bay.temperature())
                                    && LoadFit.fits(f.bay, u)))
            .map(f -> f.vehicle.id())
            .toList();
    var pickup = calendar.available(destination.startsAt, destination.endsAt);
    var drop =
        calendar.delivery(
            d.deliveryDay,
            destination.weekdays,
            destination.opens,
            destination.closes,
            destination.zone);
    return new Shipment(
        d.visitId.toString(),
        new RouteStop(depot, pickup, d.loadingS, 0),
        new RouteStop(destination.code, drop, d.unloadingS, 0),
        destination.grossG,
        destination.volumeMm3,
        destination.priority,
        eligible);
  }

  private String depotCode(UUID tenant, UUID site, RoadGraph graph) {
    var base =
        db.sql(
                """
    select code,st_x(coordinates) lon,st_y(coordinates) lat from site where tenant_id=? and id=? and active and kind in ('FACTORY','DC') for share
    """)
            .params(tenant, site)
            .query(Position.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    locate(graph, base.code, base.lon, base.lat);
    return base.code;
  }

  private RouteInput snapshot(
      UUID tenant, RouteCommand r, RouteCalendar calendar, Set<UUID> depots) {
    var graph = r.network == Network.CAMPUS ? campus : micro;
    var codes = new HashMap<UUID, String>();
    for (var site : depots) codes.put(site, depotCode(tenant, site, graph));
    require(
        r.pairs.stream().map(RoutePair::vehicleId).distinct().count() == r.pairs.size()
            && r.pairs.stream().map(RoutePair::driverId).distinct().count() == r.pairs.size());
    var visits = r.deliveries.stream().map(DeliveryWindow::visitId).distinct().toList();
    require(visits.size() == r.deliveries.size());
    var locked =
        db.sql(
                "select id from dock_visit where tenant_id=:tenant and site_id in (:sites) and id in (:ids) and state='READY' order by id for share")
            .param("tenant", tenant)
            .param("sites", depots)
            .param("ids", visits)
            .query(UUID.class)
            .list();
    if (locked.size() != visits.size()) throw new ResponseStatusException(CONFLICT);
    var fleet =
        r.pairs.stream()
            .map(
                p -> {
                  var site = origin(r, p.depotId);
                  return equipment(tenant, site, codes.get(site), p, calendar, null);
                })
            .toList();
    Set<String> modes = new HashSet<>();
    var shipments =
        r.deliveries.stream()
            .map(
                d -> {
                  var site = origin(r, d.depotId);
                  return shipment(tenant, site, codes.get(site), d, fleet, calendar, modes, graph);
                })
            .toList();
    var closed = r.closed.stream().map(c -> List.of(c.source, c.target)).distinct().toList();
    require(
        closed.size() == r.closed.size()
            && closed.stream()
                .allMatch(
                    c ->
                        graph.roads().stream()
                            .anyMatch(
                                e ->
                                    e.source().equals(c.getFirst())
                                        && e.target().equals(c.getLast()))));
    var vehicles = fleet.stream().map(Fleet::vehicle).toList();
    // Match the solver's int64 objective guard before publishing.
    long bound = 1;
    for (var v : vehicles) bound += v.fixedCents() + v.kmCents() * 2000 + v.hourCents() * 24;
    require(
        bound
            <= ((1L << 61) - 1)
                / 18000
                / (1 + shipments.stream().mapToLong(Shipment::priority).sum()));
    return new RouteInput(
        graph, closed, new RoutingProblem(vehicles, shipments, r.timeLimitMs, 42));
  }

  private Journal.Change request(
      UUID tenant,
      UUID actor,
      UUID key,
      RouteCommand r,
      Set<UUID> depots,
      UUID appointment,
      GateRouting.Plan gate) {
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("routes:" + tenant)
        .query((rs, i) -> true)
        .single();
    if (db.sql("select count(*) from route_run where tenant_id=? and state='QUEUED'")
            .param(tenant)
            .query(Integer.class)
            .single()
        >= 4) throw new ResponseStatusException(TOO_MANY_REQUESTS);
    var calendar =
        RouteCalendar.at(db.sql("select clock_timestamp()").query(Instant.class).single());
    RouteInput input;
    try {
      if (gate == null) {
        input = snapshot(tenant, r, calendar, depots);
      } else {
        var graph = r.network == Network.CAMPUS ? campus : micro;
        var b = gate.booking();
        locate(graph, b.terminal(), b.lon(), b.lat());
        var base = depotCode(tenant, r.siteId, graph);
        var vehicle =
            equipment(tenant, r.siteId, base, r.pairs.getFirst(), calendar, appointment).vehicle();
        var shipment = GateRouting.shipment(appointment, gate, base, vehicle, calendar);
        input =
            new RouteInput(
                graph,
                List.of(),
                new RoutingProblem(List.of(vehicle), List.of(shipment), r.timeLimitMs, 42));
      }
    } catch (IllegalArgumentException | DateTimeException ex) {
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    }
    UUID id = UUID.randomUUID();
    try {
      var event =
          db.sql(
                  """
    with data as (select ?::text snapshot)
    insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
    select ?,?,1,'RouteRequested',current_setting('atlas.correlation_id')::uuid,?,
    jsonb_build_object('snapshot',snapshot,'inputHash',encode(sha256(convert_to(snapshot,'UTF8')),'hex')) from data
    returning event_id,payload->>'inputHash' digest
    """)
              .params(json.writeValueAsString(input), tenant, id, key)
              .query(Event.class)
              .single();
      db.sql(
              "insert into route_run(tenant_id,id,site_id,actor,origin,request_event,input_hash,appointment_id) values(?,?,?,?,?,?,?,?)")
          .params(
              tenant,
              id,
              r.siteId,
              actor,
              java.sql.Timestamp.from(calendar.origin()),
              event.eventId,
              event.digest,
              appointment)
          .update();
      for (var site : depots)
        db.sql("insert into route_depot(tenant_id,run_id,site_id) values(?,?,?)")
            .params(tenant, id, site)
            .update();
      for (var pair : r.pairs)
        db.sql(
                "insert into route_pair(tenant_id,site_id,run_id,vehicle_id,driver_id,shift_id,vehicle_version,driver_version) values(?,?,?,?,?,?,?,?)")
            .params(
                tenant,
                origin(r, pair.depotId),
                id,
                pair.vehicleId,
                pair.driverId,
                pair.shiftId,
                pair.vehicleVersion,
                pair.driverVersion)
            .update();
      for (var delivery : r.deliveries)
        db.sql(
                "insert into route_visit(tenant_id,site_id,run_id,visit_id,visit_version,delivery_day) values(?,?,?,?,?,?)")
            .params(
                tenant,
                origin(r, delivery.depotId),
                id,
                delivery.visitId,
                delivery.version,
                delivery.deliveryDay)
            .update();
      return new Journal.Change(
          id,
          null,
          Map.of(
              "inputHash",
              event.digest,
              "siteId",
              r.siteId,
              "pairs",
              r.pairs.size(),
              "shipments",
              input.problem().shipments().size()));
    } catch (JsonProcessingException ex) {
      throw new IllegalStateException(ex);
    }
  }
}
