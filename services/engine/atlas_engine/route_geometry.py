"""Directed routes for TMS-04. A path is indexed into the immutable graph of its job."""

from itertools import pairwise
from time import monotonic_ns

from pydantic import Field

from .road_matrix import Arc, Code, RoadGraph, RoadMatrix
from .routing import Plan, Proposal, RoutingProblem, Value


class RoadPath(Value):
    source: Code
    target: Code
    vertices: tuple[Code, ...] = Field(min_length=1, max_length=2048)
    seconds: int = Field(ge=0)
    meters: int = Field(ge=0)


def legs(problem: RoutingProblem, plan: Plan) -> set[Arc]:
    by_id = {v.id: v for v in problem.vehicles}
    needed: set[Arc] = set()
    for trip in plan.trips:
        vehicle = by_id[trip.vehicleId]
        sites = [vehicle.depot, *(v.site for v in trip.visits)]
        if vehicle.returnToDepot:
            sites.append(vehicle.depot)
        needed.update(pairwise(sites))
    return needed


def paths(
    problem: RoutingProblem, result: Proposal, roads: RoadMatrix
) -> tuple[RoadPath, ...]:
    if result.roadHash != roads.input_hash or result.inputHash != problem.digest(
        roads.input_hash
    ):
        raise ValueError("stale road or routing revision")
    deadline = monotonic_ns() + 2_000_000_000
    arcs: set[Arc] = set()
    for plan in result.baseline, result.solver:
        if plan is not None:
            arcs.update(legs(problem, plan))
    geometry = []
    for source, target in sorted(arcs):
        remaining = (deadline - monotonic_ns()) // 1_000_000
        if remaining < 1:
            raise TimeoutError("path expansion deadline")
        leg = roads.leg(source, target, time_limit_ms=remaining)
        if leg is None:
            raise ValueError("inaccessible routed leg")
        geometry.append(
            RoadPath(
                source=source,
                target=target,
                vertices=tuple(p.code for p in leg.path),
                seconds=leg.seconds,
                meters=leg.meters,
            )
        )
    return tuple(geometry)


def verify_paths(
    problem: RoutingProblem,
    result: Proposal,
    graph: RoadGraph,
    closed: frozenset[Arc],
    geometry: tuple[RoadPath, ...],
) -> None:
    """Reconstruct arcs, ETAs and distances without calling the matrix or solver."""
    edges = {(road.source, road.target): road for road in graph.roads}
    codes = {node.code for node in graph.nodes}
    index: dict[Arc, RoadPath] = {}
    if not closed.issubset(edges):
        raise ValueError("unknown closure")
    for path in geometry:
        arc = path.source, path.target
        vertices = path.vertices
        if (
            arc in index
            or arc != (vertices[0], vertices[-1])
            or len(vertices) != len(set(vertices))
            or not codes.issuperset(vertices)
        ):
            raise ValueError("invalid path vertices")
        meters = seconds = 0
        for edge in pairwise(vertices):
            if edge not in edges or edge in closed:
                raise ValueError("nonexistent or closed road")
            meters += edges[edge].meters
            seconds += edges[edge].seconds
        if (meters, seconds) != (path.meters, path.seconds):
            raise ValueError("path totals")
        index[arc] = path
    used: set[Arc] = set()
    vehicles = {v.id: v for v in problem.vehicles}
    for plan in result.baseline, result.solver:
        if plan is None:
            continue
        for trip in plan.trips:
            vehicle = vehicles[trip.vehicleId]
            start = vehicle.depot
            cursor = trip.departureS
            distance = duration = 0
            targets = [v.site for v in trip.visits]
            if vehicle.returnToDepot:
                targets.append(vehicle.depot)
            for i, target in enumerate(targets):
                arc = start, target
                if arc not in index:
                    raise ValueError("missing geometry")
                used.add(arc)
                segment = index[arc]
                distance += segment.meters
                duration += segment.seconds
                cursor += segment.seconds
                if i < len(trip.visits):
                    stop = trip.visits[i]
                    if (cursor, distance) != (stop.arrivalS, stop.meters):
                        raise ValueError("geometry differs from visit")
                    cursor = stop.endS
                start = target
            if (distance, duration, cursor) != (trip.meters, trip.driveS, trip.endS):
                raise ValueError("geometry differs from trip")
    if set(index) != used:
        raise ValueError("unused geometry")
