package com.atlas.transport;

import java.util.*;

/** Replay the alternatives against the directed arcs frozen by Core, without OR-Tools. */
final class RouteValidation {
  record Junction(String code, double lon, double lat) {}

  record Road(String source, String target, int meters, int seconds) {}

  record RoadGraph(String version, String notice, List<Junction> nodes, List<Road> roads) {}

  record RouteWindow(int startS, int endS) {}

  record RouteVehicle(
      String id,
      String driverId,
      String depot,
      RouteWindow shift,
      List<RouteWindow> unavailable,
      long payloadG,
      long volumeMm3,
      long fixedCents,
      long kmCents,
      long hourCents,
      boolean returnToDepot,
      int maxTripS,
      int maxDriveS,
      int maxMeters) {}

  record RouteStop(String site, RouteWindow window, int serviceS, int lateCentsPerS) {}

  record Shipment(
      String id,
      RouteStop pickup,
      RouteStop dropoff,
      long massG,
      long volumeMm3,
      int priority,
      List<String> eligibleVehicles) {}

  record RoutingProblem(
      List<RouteVehicle> vehicles, List<Shipment> shipments, int timeLimitMs, int seed) {}

  record RouteInput(RoadGraph graph, List<List<String>> closed, RoutingProblem problem) {}

  record RoadPath(String source, String target, List<String> vertices, long seconds, long meters) {}

  record RouteVisit(
      String shipmentId,
      String kind,
      String site,
      int arrivalS,
      int startS,
      int endS,
      long meters,
      long loadG,
      long loadMm3) {}

  record RouteTrip(
      String vehicleId,
      String driverId,
      int departureS,
      int endS,
      List<RouteVisit> visits,
      long meters,
      long emptyMeters,
      long driveS,
      long waitS,
      long serviceS,
      long costCents,
      long lateCents) {}

  record Unassigned(String shipmentId, String reason) {}

  record RoutePlan(
      List<RouteTrip> trips,
      List<Unassigned> unassigned,
      long costCents,
      long lateCents,
      long omissionCents,
      long objectiveScaled) {
    boolean betterThan(RoutePlan other) {
      if (omissionCents != other.omissionCents) return omissionCents < other.omissionCents;
      if (lateCents != other.lateCents) return lateCents < other.lateCents;
      return costCents < other.costCents;
    }
  }

  record RouteSolution(
      String algorithmId,
      int version,
      String notice,
      String inputHash,
      String roadHash,
      int seed,
      int timeLimitMs,
      long durationMs,
      String status,
      String solverStatus,
      String selected,
      String reason,
      RoutePlan baseline,
      RoutePlan solver) {}

  record RouteOutput(String inputHash, RouteSolution solution, List<RoadPath> geometry) {}

  private record Arc(String from, String to) {}

  private final Map<String, RouteVehicle> vehicles = new HashMap<>();
  private final Map<String, Shipment> requests = new HashMap<>();
  private final Map<Arc, RoadPath> paths = new HashMap<>();
  private final Set<Arc> used = new HashSet<>();
  private final long penalty;

  private static void check(boolean valid) {
    if (!valid) throw new IllegalArgumentException("invalid road proposal");
  }

  static void verify(RouteInput data, RouteOutput output) {
    var result = output.solution;
    check(
        "ALG-04".equals(result.algorithmId)
            && (result.version == 1 || result.version == 2)
            && data.graph.notice.equals(result.notice));
    check(
        result.timeLimitMs == data.problem.timeLimitMs
            && result.seed == data.problem.seed
            && result.durationMs >= 0);
    check(result.inputHash.matches("[a-f0-9]{64}") && result.roadHash.matches("[a-f0-9]{64}"));
    var validator = new RouteValidation(data, output.geometry);
    if (result.baseline == null) {
      check(
          result.solver == null
              && result.selected == null
              && "UNKNOWN".equals(result.status)
              && "TIME_LIMIT".equals(result.reason)
              && output.geometry.isEmpty());
      return;
    }
    validator.plan(result.baseline);
    if (result.solver != null) validator.plan(result.solver);
    boolean improved = result.solver != null && result.solver.betterThan(result.baseline);
    check((improved ? "OR_TOOLS" : "BASELINE").equals(result.selected));
    var best = improved ? result.solver : result.baseline;
    check((best.unassigned.isEmpty() ? "FEASIBLE" : "PARTIAL").equals(result.status));
    check(validator.paths.keySet().equals(validator.used));
  }

  private RouteValidation(RouteInput in, List<RoadPath> geometry) {
    Map<Arc, Road> edges = new HashMap<>();
    Set<String> codes = new HashSet<>(), drivers = new HashSet<>();
    for (var p : in.graph.nodes) check(codes.add(p.code));
    for (var r : in.graph.roads) check(edges.put(new Arc(r.source, r.target), r) == null);
    for (var c : in.closed)
      check(c.size() == 2 && edges.remove(new Arc(c.getFirst(), c.getLast())) != null);
    check(geometry.size() <= 320);
    for (var p : geometry) {
      var nodes = p.vertices;
      check(
          !nodes.isEmpty()
              && nodes.size() <= codes.size()
              && p.source.equals(nodes.getFirst())
              && p.target.equals(nodes.getLast()));
      check(codes.containsAll(nodes) && new HashSet<>(nodes).size() == nodes.size());
      long meters = 0, seconds = 0;
      for (int i = 1; i < nodes.size(); i++) {
        var r = edges.get(new Arc(nodes.get(i - 1), nodes.get(i)));
        check(r != null);
        meters += r.meters;
        seconds += r.seconds;
      }
      check(
          meters == p.meters
              && seconds == p.seconds
              && paths.put(new Arc(p.source, p.target), p) == null);
    }
    long base = 1, last = 0;
    for (var v : in.problem.vehicles) {
      check(vehicles.put(v.id, v) == null && drivers.add(v.driverId));
      last = Math.max(last, v.shift.endS);
      base += price(v, v.maxMeters, v.maxTripS);
    }
    for (var s : in.problem.shipments) {
      check(requests.put(s.id, s) == null);
      for (var stop : List.of(s.pickup, s.dropoff))
        base += Math.max(0, last - stop.window.endS) * stop.lateCentsPerS;
    }
    penalty = base;
  }

  private static long price(RouteVehicle v, long meters, long seconds) {
    return v.fixedCents + (v.kmCents * meters + 999) / 1000 + (v.hourCents * seconds + 3599) / 3600;
  }

  private RoadPath leg(String from, String to) {
    var arc = new Arc(from, to);
    used.add(arc);
    var leg = paths.get(arc);
    check(leg != null);
    return leg;
  }

  private void plan(RoutePlan plan) {
    var fleet = new HashSet<String>();
    var remaining = new HashSet<>(requests.keySet());
    long cents = 0, delay = 0, missed = 0;
    for (var t : plan.trips) {
      check(fleet.add(t.vehicleId));
      var v = vehicles.get(t.vehicleId);
      check(v != null && v.driverId.equals(t.driverId));
      trip(v, t, remaining);
      cents += t.costCents;
      delay += t.lateCents;
    }
    for (var u : plan.unassigned) {
      check(
          remaining.remove(u.shipmentId)
              && Set.of(
                      "NO_ELIGIBLE_VEHICLE",
                      "CAPACITY",
                      "NO_PATH",
                      "TIME_WINDOW",
                      "SHIFT_OR_TRIP_LIMIT",
                      "NOT_SELECTED")
                  .contains(u.reason));
      missed += requests.get(u.shipmentId).priority * penalty;
    }
    check(
        remaining.isEmpty()
            && cents == plan.costCents
            && delay == plan.lateCents
            && missed == plan.omissionCents);
    check(plan.objectiveScaled == Math.multiplyExact(18000L, cents + delay + missed));
  }

  private void trip(RouteVehicle v, RouteTrip t, Set<String> remaining) {
    check(
        t.departureS >= v.shift.startS
            && t.endS <= v.shift.endS
            && t.endS > t.departureS
            && t.endS - t.departureS <= v.maxTripS);
    check(t.visits.size() >= 2 && t.visits.size() <= 128);
    for (var block : v.unavailable) check(t.endS <= block.startS || t.departureS >= block.endS);
    var loaded = new HashSet<String>();
    String origin = v.depot;
    long mass = 0,
        volume = 0,
        meters = 0,
        drive = 0,
        waiting = 0,
        service = 0,
        empty = 0,
        late = 0,
        cursor = t.departureS;
    for (var visit : t.visits) {
      var shipment = requests.get(visit.shipmentId);
      check(
          shipment != null
              && (shipment.eligibleVehicles == null || shipment.eligibleVehicles.contains(v.id)));
      boolean pickup = "PICKUP".equals(visit.kind);
      check(pickup || "DROPOFF".equals(visit.kind));
      var stop = pickup ? shipment.pickup : shipment.dropoff;
      check(stop.site.equals(visit.site));
      var path = leg(origin, stop.site);
      if (mass == 0) empty += path.meters;
      meters += path.meters;
      drive += path.seconds;
      long arrival = cursor + path.seconds;
      long start = Math.max(arrival, stop.window.startS);
      cursor = start + stop.serviceS;
      check(
          visit.arrivalS == arrival
              && visit.startS == start
              && visit.endS == cursor
              && visit.meters == meters);
      long over = Math.max(0, cursor - stop.window.endS);
      check(over == 0 || stop.lateCentsPerS > 0);
      late += over * stop.lateCentsPerS;
      waiting += start - arrival;
      service += stop.serviceS;
      if (pickup) check(remaining.remove(shipment.id) && loaded.add(shipment.id));
      else check(loaded.remove(shipment.id));
      mass += pickup ? shipment.massG : -shipment.massG;
      volume += pickup ? shipment.volumeMm3 : -shipment.volumeMm3;
      check(
          visit.loadG == mass
              && visit.loadMm3 == volume
              && mass <= v.payloadG
              && volume <= v.volumeMm3);
      origin = stop.site;
    }
    check(loaded.isEmpty() && mass == 0 && volume == 0);
    if (v.returnToDepot) {
      var home = leg(origin, v.depot);
      cursor += home.seconds;
      drive += home.seconds;
      meters += home.meters;
      empty += home.meters;
    }
    check(cursor == t.endS && drive == t.driveS && meters == t.meters && empty == t.emptyMeters);
    check(
        drive <= v.maxDriveS
            && meters <= v.maxMeters
            && service == t.serviceS
            && waiting == t.waitS);
    check(late == t.lateCents && price(v, meters, cursor - t.departureS) == t.costCents);
  }
}
