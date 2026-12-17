"""Independent ALG-04 validation against a frozen road matrix."""

from .road_matrix import RoadMatrix
from .routing import SCALE, Plan, RoutingProblem, Shipment, Trip, Vehicle, Visit


def trip_cost(fixed: int, km: int, hour: int, meters: int, duration_s: int) -> int:
    return fixed + (km * meters + 999) // 1000 + (hour * duration_s + 3599) // 3600


def verify_plan(problem: RoutingProblem, roads: RoadMatrix, plan: Plan) -> None:
    vehicles = {v.id: v for v in problem.vehicles}
    shipments = {s.id: s for s in problem.shipments}
    used: set[str] = set()
    drivers: set[str] = set()
    fleet: set[str] = set()
    cost = late = omit = 0
    for trip in plan.trips:
        vehicle = vehicles.get(trip.vehicleId)
        if vehicle is None or trip.driverId != vehicle.driverId:
            raise ValueError("unknown vehicle or driver mismatch")
        if trip.vehicleId in fleet or trip.driverId in drivers:
            raise ValueError("duplicate vehicle or driver")
        fleet.add(trip.vehicleId)
        drivers.add(trip.driverId)
        _verify_trip(problem, roads, vehicle, trip, shipments, used)
        cost += trip.costCents
        late += trip.lateCents
    for miss in plan.unassigned:
        if miss.shipmentId not in shipments or miss.shipmentId in used:
            raise ValueError("invalid omission")
        used.add(miss.shipmentId)
        omit += problem.omission_cents() * shipments[miss.shipmentId].priority
    if used != set(shipments):
        raise ValueError("shipment conservation")
    if (cost, late, omit) != (plan.costCents, plan.lateCents, plan.omissionCents):
        raise ValueError("cost mismatch")
    if plan.objectiveScaled != (omit + late + cost) * SCALE:
        raise ValueError("objective mismatch")


def _verify_trip(
    problem: RoutingProblem,
    roads: RoadMatrix,
    vehicle: Vehicle,
    trip: Trip,
    shipments: dict[str, Shipment],
    used: set[str],
) -> None:
    if not trip.visits:
        raise ValueError("empty trip")
    open_jobs: dict[str, Visit] = {}
    load_g = load_mm3 = 0
    meters = empty = drive = wait = service = late = 0
    cursor = trip.departureS
    at = vehicle.depot
    if cursor < vehicle.shift.startS or trip.endS > vehicle.shift.endS:
        raise ValueError("outside shift")
    if trip.endS - trip.departureS > vehicle.maxTripS:
        raise ValueError("trip limit")
    for block in vehicle.unavailable:
        if block.startS < trip.endS and trip.departureS < block.endS:
            raise ValueError("unavailable overlap")
    limit = min(5_000, problem.timeLimitMs)
    for visit in trip.visits:
        if visit.shipmentId not in shipments:
            raise ValueError("unknown shipment")
        shipment = shipments[visit.shipmentId]
        if not shipment.allows(vehicle):
            raise ValueError("ineligible vehicle")
        stop = shipment.pickup if visit.kind == "PICKUP" else shipment.dropoff
        if visit.site != stop.site:
            raise ValueError("site mismatch")
        leg = roads.leg(at, visit.site, time_limit_ms=limit)
        if leg is None:
            raise ValueError("no path")
        arrival = cursor + leg.seconds
        start = max(arrival, stop.window.startS)
        end = start + stop.serviceS
        if end > stop.window.endS and stop.lateCentsPerS == 0:
            raise ValueError("hard window")
        late += max(0, end - stop.window.endS) * stop.lateCentsPerS
        wait += max(0, start - arrival)
        drive += leg.seconds
        meters += leg.meters
        if load_g == 0:
            empty += leg.meters
        service += stop.serviceS
        if (
            visit.arrivalS != arrival
            or visit.startS != start
            or visit.endS != end
            or visit.meters != meters
        ):
            raise ValueError("visit timing")
        if visit.kind == "PICKUP":
            if visit.shipmentId in open_jobs or visit.shipmentId in used:
                raise ValueError("pickup state")
            open_jobs[visit.shipmentId] = visit
            load_g += shipment.massG
            load_mm3 += shipment.volumeMm3
        else:
            if open_jobs.pop(visit.shipmentId, None) is None:
                raise ValueError("dropoff without pickup")
            used.add(visit.shipmentId)
            load_g -= shipment.massG
            load_mm3 -= shipment.volumeMm3
        if load_g > vehicle.payloadG or load_mm3 > vehicle.volumeMm3:
            raise ValueError("capacity")
        if (visit.loadG, visit.loadMm3) != (load_g, load_mm3):
            raise ValueError("load mismatch")
        cursor = end
        at = visit.site
    if open_jobs:
        raise ValueError("open shipments")
    if vehicle.returnToDepot:
        home = roads.leg(at, vehicle.depot, time_limit_ms=limit)
        if home is None:
            raise ValueError("no return path")
        cursor += home.seconds
        drive += home.seconds
        meters += home.meters
        empty += home.meters
    if cursor != trip.endS or meters != trip.meters or empty != trip.emptyMeters:
        raise ValueError("trip totals")
    if drive != trip.driveS or wait != trip.waitS or service != trip.serviceS:
        raise ValueError("time components")
    if drive > vehicle.maxDriveS or meters > vehicle.maxMeters:
        raise ValueError("drive or distance limit")
    cost = trip_cost(
        vehicle.fixedCents,
        vehicle.kmCents,
        vehicle.hourCents,
        meters,
        trip.endS - trip.departureS,
    )
    if cost != trip.costCents or late != trip.lateCents:
        raise ValueError("trip cost")
