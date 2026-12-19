"""ALG-04: greedy baseline plus OR-Tools VRPTW when time remains."""

from collections.abc import Callable
from time import monotonic_ns
from typing import Literal, cast

from ortools.constraint_solver import (  # type: ignore[import-untyped]
    pywrapcp,
    routing_enums_pb2,
)

from .road_matrix import RoadMatrix
from .routing import (
    SCALE,
    Plan,
    Proposal,
    Reason,
    RoutingProblem,
    Shipment,
    Trip,
    Unassigned,
    Vehicle,
    Visit,
)
from .routing_check import trip_cost, verify_plan


def _deadline(ms: int, start: int) -> int:
    return start + ms * 1_000_000


def _check(deadline: int) -> None:
    if monotonic_ns() >= deadline:
        raise TimeoutError


def _simulate(
    problem: RoutingProblem,
    roads: RoadMatrix,
    vehicle: Vehicle,
    sequence: list[tuple[Shipment, Literal["PICKUP", "DROPOFF"]]],
    deadline: int,
) -> Trip | None:
    """Build a trip for an ordered list of stop kinds. Returns None if infeasible."""
    if not sequence:
        return None
    starts = [vehicle.shift.startS] + sorted(
        {
            b.endS
            for b in vehicle.unavailable
            if vehicle.shift.startS < b.endS < vehicle.shift.endS
        }
    )
    # Delay dispatch to absorb idle time without making any service late.
    elapsed = 0
    earliest = vehicle.shift.startS
    latest = vehicle.shift.endS
    at = vehicle.depot
    for shipment, kind in sequence:
        _check(deadline)
        stop = shipment.pickup if kind == "PICKUP" else shipment.dropoff
        leg = roads.leg(at, stop.site, time_limit_ms=problem.timeLimitMs)
        if leg is None:
            return None
        elapsed += leg.seconds
        earliest = max(earliest, stop.window.startS - elapsed)
        elapsed += stop.serviceS
        latest = min(latest, stop.window.endS - elapsed)
        at = stop.site
    for departure in starts:
        delayed = min(earliest, latest)
        if departure < delayed:
            preferred = _attempt(roads, vehicle, sequence, deadline, delayed)
            if preferred is not None:
                return preferred
        candidate = _attempt(roads, vehicle, sequence, deadline, departure)
        if candidate is not None:
            return candidate
    return None


def _attempt(
    roads: RoadMatrix,
    vehicle: Vehicle,
    sequence: list[tuple[Shipment, Literal["PICKUP", "DROPOFF"]]],
    deadline: int,
    departure: int,
) -> Trip | None:
    limit = min(2_000, max(1, (deadline - monotonic_ns()) // 1_000_000))
    visits: list[Visit] = []
    open_jobs: set[str] = set()
    load_g = load_mm3 = 0
    meters = empty = drive = wait = service = late = 0
    cursor = departure
    at = vehicle.depot
    for shipment, kind in sequence:
        _check(deadline)
        if not shipment.allows(vehicle):
            return None
        stop = shipment.pickup if kind == "PICKUP" else shipment.dropoff
        leg = roads.leg(at, stop.site, time_limit_ms=limit)
        if leg is None:
            return None
        arrival = cursor + leg.seconds
        start = max(arrival, stop.window.startS)
        end = start + stop.serviceS
        if end > vehicle.shift.endS:
            return None
        if end > stop.window.endS and stop.lateCentsPerS == 0:
            return None
        late += max(0, end - stop.window.endS) * stop.lateCentsPerS
        wait += max(0, start - arrival)
        drive += leg.seconds
        meters += leg.meters
        if load_g == 0:
            empty += leg.meters
        service += stop.serviceS
        if kind == "PICKUP":
            open_jobs.add(shipment.id)
            load_g += shipment.massG
            load_mm3 += shipment.volumeMm3
        else:
            if shipment.id not in open_jobs:
                return None
            open_jobs.remove(shipment.id)
            load_g -= shipment.massG
            load_mm3 -= shipment.volumeMm3
        if load_g > vehicle.payloadG or load_mm3 > vehicle.volumeMm3:
            return None
        visits.append(
            Visit(
                shipmentId=shipment.id,
                kind=kind,
                site=stop.site,
                arrivalS=arrival,
                startS=start,
                endS=end,
                meters=meters,
                loadG=load_g,
                loadMm3=load_mm3,
            )
        )
        cursor = end
        at = stop.site
    if open_jobs:
        return None
    if vehicle.returnToDepot:
        home = roads.leg(at, vehicle.depot, time_limit_ms=limit)
        if home is None:
            return None
        cursor += home.seconds
        drive += home.seconds
        meters += home.meters
        empty += home.meters
    if cursor > vehicle.shift.endS or cursor - departure > vehicle.maxTripS:
        return None
    if drive > vehicle.maxDriveS or meters > vehicle.maxMeters:
        return None
    for block in vehicle.unavailable:
        if block.startS < cursor and departure < block.endS:
            return None
    return Trip(
        vehicleId=vehicle.id,
        driverId=vehicle.driverId,
        departureS=departure,
        endS=cursor,
        visits=tuple(visits),
        meters=meters,
        emptyMeters=empty,
        driveS=drive,
        waitS=wait,
        serviceS=service,
        costCents=trip_cost(
            vehicle.fixedCents,
            vehicle.kmCents,
            vehicle.hourCents,
            meters,
            cursor - departure,
        ),
        lateCents=late,
    )


def _plan(
    problem: RoutingProblem, trips: list[Trip], unassigned: list[Unassigned]
) -> Plan:
    cost = sum(t.costCents for t in trips)
    late = sum(t.lateCents for t in trips)
    omit = sum(
        problem.omission_cents()
        * next(s.priority for s in problem.shipments if s.id == u.shipmentId)
        for u in unassigned
    )
    return Plan(
        trips=tuple(trips),
        unassigned=tuple(unassigned),
        costCents=cost,
        lateCents=late,
        omissionCents=omit,
        objectiveScaled=(omit + late + cost) * SCALE,
    )


def _reason(problem: RoutingProblem, roads: RoadMatrix, s: Shipment) -> Reason:
    eligible = [v for v in problem.vehicles if s.allows(v)]
    if not eligible:
        return "NO_ELIGIBLE_VEHICLE"
    if not any(s.massG <= v.payloadG and s.volumeMm3 <= v.volumeMm3 for v in eligible):
        return "CAPACITY"
    if any(
        t.serviceS > t.window.endS - t.window.startS and not t.lateCentsPerS
        for t in (s.pickup, s.dropoff)
    ):
        return "TIME_WINDOW"
    if (
        roads.leg(s.pickup.site, s.dropoff.site, time_limit_ms=problem.timeLimitMs)
        is None
    ):
        return "NO_PATH"
    return "NOT_SELECTED"


def baseline(problem: RoutingProblem, roads: RoadMatrix, deadline: int) -> Plan:
    """Append each pickup/delivery pair with least feasible incremental cost."""
    pending = sorted(problem.shipments, key=lambda s: (-s.priority, s.id))
    assigned: dict[str, list[tuple[Shipment, Literal["PICKUP", "DROPOFF"]]]] = {
        v.id: [] for v in problem.vehicles
    }
    trips: dict[str, Trip] = {}
    unassigned: list[Unassigned] = []
    for shipment in pending:
        _check(deadline)
        best: tuple[int, int, int, int, str] | None = None
        chosen: Trip | None = None
        pair: list[tuple[Shipment, Literal["PICKUP", "DROPOFF"]]] = [
            (shipment, "PICKUP"),
            (shipment, "DROPOFF"),
        ]
        for vehicle in problem.vehicles:
            if not shipment.allows(vehicle):
                continue
            trip = _simulate(
                problem, roads, vehicle, assigned[vehicle.id] + pair, deadline
            )
            if trip is None:
                continue
            old = trips.get(vehicle.id)
            score = (
                trip.lateCents - (old.lateCents if old else 0),
                trip.costCents - (old.costCents if old else 0),
                # Preserve larger vans when both delay and cost are identical.
                vehicle.payloadG,
                vehicle.volumeMm3,
                vehicle.id,
            )
            if best is None or score < best:
                best, chosen = score, trip
        if chosen is None:
            unassigned.append(
                Unassigned(
                    shipmentId=shipment.id, reason=_reason(problem, roads, shipment)
                )
            )
        else:
            trips[chosen.vehicleId] = chosen
            assigned[chosen.vehicleId].extend(pair)
    return _plan(problem, list(trips.values()), unassigned)


def _ortools(
    problem: RoutingProblem, roads: RoadMatrix, deadline: int
) -> tuple[Plan | None, str]:
    sites = problem.sites()
    left = max(1, (deadline - monotonic_ns()) // 1_000_000)
    try:
        seconds = roads.costs(sites, time_limit_ms=min(left, problem.timeLimitMs))
    except TimeoutError:
        return None, "TIME_LIMIT"
    index = {code: i for i, code in enumerate(sites)}
    # Nodes: depot per vehicle + pickup/dropoff per shipment
    vehicles = list(problem.vehicles)
    shipments = list(problem.shipments)
    node_sites: list[str] = []
    node_kind: list[str] = []
    node_shipment: list[int | None] = []
    for v in vehicles:
        node_sites.append(v.depot)
        node_kind.append("DEPOT")
        node_shipment.append(None)
    for i, s in enumerate(shipments):
        node_sites.append(s.pickup.site)
        node_kind.append("PICKUP")
        node_shipment.append(i)
        node_sites.append(s.dropoff.site)
        node_kind.append("DROPOFF")
        node_shipment.append(i)
    size = len(node_sites)
    manager = pywrapcp.RoutingIndexManager(
        size, len(vehicles), list(range(len(vehicles))), list(range(len(vehicles)))
    )
    routing = pywrapcp.RoutingModel(manager)

    # Cumuls represent the beginning of service. Time on an arc includes
    # service at the source. Open trips have a virtual, zero-cost final arc.
    open_ends = {routing.End(i) for i, v in enumerate(vehicles) if not v.returnToDepot}
    service = [0] * len(vehicles) + [
        p.serviceS for s in shipments for p in (s.pickup, s.dropoff)
    ]

    def leg(a: int, b: int) -> tuple[int, int]:
        if b in open_ends:
            return 0, 0
        cell = seconds[index[node_sites[manager.IndexToNode(a)]]][
            index[node_sites[manager.IndexToNode(b)]]
        ]
        return (10**9, 10**9) if cell is None else cell

    def transit(a: int, b: int) -> int:
        return leg(a, b)[0] + service[int(manager.IndexToNode(a))]

    def distance(a: int, b: int) -> int:
        return leg(a, b)[1]

    def drive(a: int, b: int) -> int:
        return leg(a, b)[0]

    def tariff(v: Vehicle) -> Callable[[int, int], int]:
        def price(a: int, b: int) -> int:
            return min(v.maxMeters + 1, distance(a, b)) * v.kmCents * (SCALE // 1000)

        return price

    routing.AddDimension(
        routing.RegisterTransitCallback(transit), 86400, 2678400, False, "Time"
    )
    routing.AddDimensionWithVehicleCapacity(
        routing.RegisterTransitCallback(distance),
        0,
        [v.maxMeters for v in vehicles],
        True,
        "Meters",
    )
    routing.AddDimensionWithVehicleCapacity(
        routing.RegisterTransitCallback(drive),
        0,
        [v.maxDriveS for v in vehicles],
        True,
        "Drive",
    )
    time_dim = routing.GetDimensionOrDie("Time")
    cp = routing.solver()
    for vidx, unit in enumerate(vehicles):
        start = routing.Start(vidx)
        end = routing.End(vidx)
        first = time_dim.CumulVar(start)
        last = time_dim.CumulVar(end)
        first.SetRange(unit.shift.startS, unit.shift.endS)
        last.SetRange(unit.shift.startS, unit.shift.endS)
        time_dim.SetSpanUpperBoundForVehicle(unit.maxTripS, vidx)
        time_dim.SetSpanCostCoefficientForVehicle(
            unit.hourCents * (SCALE // 3600), vidx
        )
        routing.SetFixedCostOfVehicle(unit.fixedCents * SCALE, vidx)
        routing.SetArcCostEvaluatorOfVehicle(
            routing.RegisterTransitCallback(tariff(unit)), vidx
        )
        for block in unit.unavailable:
            cp.Add(
                cp.IsLessOrEqualCstVar(last, block.startS)
                + cp.IsGreaterOrEqualCstVar(first, block.endS)
                >= routing.ActiveVehicleVar(vidx)
            )
        routing.AddVariableMinimizedByFinalizer(first)
        routing.AddVariableMinimizedByFinalizer(last)
    for node in range(len(vehicles), size):
        index_n = manager.NodeToIndex(node)
        ship_i = node_shipment[node]
        assert ship_i is not None
        ship = shipments[ship_i]
        stop = ship.pickup if node_kind[node] == "PICKUP" else ship.dropoff
        latest = stop.window.endS - stop.serviceS
        if stop.lateCentsPerS:
            time_dim.CumulVar(index_n).SetMin(stop.window.startS)
            time_dim.SetCumulVarSoftUpperBound(
                index_n, latest, stop.lateCentsPerS * SCALE
            )
        elif latest < stop.window.startS:
            routing.ActiveVar(index_n).SetValue(0)
        else:
            time_dim.CumulVar(index_n).SetRange(stop.window.startS, latest)
    for i, ship in enumerate(shipments):
        pickup = manager.NodeToIndex(len(vehicles) + 2 * i)
        dropoff = manager.NodeToIndex(len(vehicles) + 2 * i + 1)
        routing.AddPickupAndDelivery(pickup, dropoff)
        routing.solver().Add(routing.VehicleVar(pickup) == routing.VehicleVar(dropoff))
        routing.solver().Add(time_dim.CumulVar(pickup) <= time_dim.CumulVar(dropoff))
        penalty = problem.omission_cents() * ship.priority
        routing.AddDisjunction([pickup], penalty * SCALE)
        routing.AddDisjunction([dropoff], 0)
        for vidx, unit in enumerate(vehicles):
            if not ship.allows(unit):
                routing.VehicleVar(pickup).RemoveValue(vidx)
                routing.VehicleVar(dropoff).RemoveValue(vidx)

    def demand_mass(from_index: int) -> int:
        node = cast(int, manager.IndexToNode(from_index))
        ship_i = node_shipment[node]
        if node_kind[node] == "PICKUP" and ship_i is not None:
            return int(shipments[ship_i].massG)
        if node_kind[node] == "DROPOFF" and ship_i is not None:
            return int(-shipments[ship_i].massG)
        return 0

    def demand_vol(from_index: int) -> int:
        node = cast(int, manager.IndexToNode(from_index))
        ship_i = node_shipment[node]
        if node_kind[node] == "PICKUP" and ship_i is not None:
            return int(shipments[ship_i].volumeMm3)
        if node_kind[node] == "DROPOFF" and ship_i is not None:
            return int(-shipments[ship_i].volumeMm3)
        return 0

    mass_id = routing.RegisterUnaryTransitCallback(demand_mass)
    vol_id = routing.RegisterUnaryTransitCallback(demand_vol)
    routing.AddDimensionWithVehicleCapacity(
        mass_id,
        0,
        [unit.payloadG for unit in vehicles],
        True,
        "Mass",
    )
    routing.AddDimensionWithVehicleCapacity(
        vol_id,
        0,
        [unit.volumeMm3 for unit in vehicles],
        True,
        "Volume",
    )
    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = (
        routing_enums_pb2.FirstSolutionStrategy.PARALLEL_CHEAPEST_INSERTION
    )
    params.local_search_metaheuristic = (
        routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    )
    # Reserve time to reconstruct and verify the candidate before the deadline.
    left = (deadline - monotonic_ns()) // 1_000_000
    if left < 3:
        raise TimeoutError
    params.time_limit.FromMilliseconds(left - max(2, left // 10))
    solution = routing.SolveWithParameters(params)
    status = routing.status()
    status_name = {
        0: "ROUTING_NOT_SOLVED",
        1: "ROUTING_SUCCESS",
        2: "ROUTING_PARTIAL_SUCCESS_LOCAL_OPTIMUM_NOT_REACHED",
        3: "ROUTING_FAIL",
        4: "ROUTING_FAIL_TIMEOUT",
        5: "ROUTING_INVALID",
        6: "ROUTING_INFEASIBLE",
    }.get(status, str(status))
    if solution is None:
        return None, status_name
    trips: list[Trip] = []
    served: set[str] = set()
    for vidx, unit in enumerate(vehicles):
        index_n = routing.Start(vidx)
        seq: list[tuple[Shipment, Literal["PICKUP", "DROPOFF"]]] = []
        while not routing.IsEnd(index_n):
            node = manager.IndexToNode(index_n)
            if node_kind[node] in {"PICKUP", "DROPOFF"}:
                ship_i = node_shipment[node]
                assert ship_i is not None
                ship = shipments[ship_i]
                kind: Literal["PICKUP", "DROPOFF"] = (
                    "PICKUP" if node_kind[node] == "PICKUP" else "DROPOFF"
                )
                seq.append((ship, kind))
            index_n = solution.Value(routing.NextVar(index_n))
        if not seq:
            continue
        trip = _attempt(
            roads,
            unit,
            seq,
            deadline,
            solution.Min(time_dim.CumulVar(routing.Start(vidx))),
        )
        if trip is None:
            trip = _simulate(problem, roads, unit, seq, deadline)
        if trip is None:
            return None, "REBUILD_FAILED"
        trips.append(trip)
        served.update(
            visit.shipmentId for visit in trip.visits if visit.kind == "DROPOFF"
        )
    unassigned = [
        Unassigned(shipmentId=s.id, reason=_reason(problem, roads, s))
        for s in shipments
        if s.id not in served
    ]
    return _plan(problem, trips, unassigned), status_name


def solve(problem: RoutingProblem, roads: RoadMatrix) -> Proposal:
    start = monotonic_ns()
    deadline = _deadline(problem.timeLimitMs, start)
    base = None
    solver_plan = None
    selected: Literal["BASELINE", "OR_TOOLS"] | None = None
    reason: (
        Literal["TIME_LIMIT", "BASELINE_BETTER", "NO_GAIN", "NO_SOLUTION"] | None
    ) = None
    status: Literal["FEASIBLE", "PARTIAL", "UNKNOWN"] = "UNKNOWN"
    solver_status = "NOT_RUN"
    try:
        base = baseline(problem, roads, deadline)
        verify_plan(problem, roads, base)
        selected = "BASELINE"
        status = "PARTIAL" if base.unassigned else "FEASIBLE"
        _check(deadline)
        ortools_plan, solver_status = _ortools(problem, roads, deadline)
        if ortools_plan is not None:
            verify_plan(problem, roads, ortools_plan)
            solver_plan = ortools_plan
            if ortools_plan.key() < base.key():
                selected = "OR_TOOLS"
                status = "PARTIAL" if ortools_plan.unassigned else "FEASIBLE"
            else:
                reason = (
                    "BASELINE_BETTER" if ortools_plan.key() > base.key() else "NO_GAIN"
                )
        else:
            reason = "TIME_LIMIT" if "TIME" in solver_status else "NO_SOLUTION"
    except TimeoutError:
        reason = "TIME_LIMIT"
        if base is None:
            status = "UNKNOWN"
    duration = (monotonic_ns() - start) // 1_000_000
    return Proposal(
        inputHash=problem.digest(roads.input_hash),
        roadHash=roads.input_hash,
        seed=problem.seed,
        timeLimitMs=problem.timeLimitMs,
        durationMs=duration,
        status=status,
        solverStatus=solver_status,
        selected=selected,
        reason=reason,
        baseline=base,
        solver=solver_plan,
    )
