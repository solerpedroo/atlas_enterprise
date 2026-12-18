from datetime import UTC, datetime
from hashlib import sha256
from uuid import uuid4

import pytest
from pydantic import ValidationError

from atlas_engine.material_events import MaterialInput
from atlas_engine.road_matrix import RoadGraph, RoadMatrix
from atlas_engine.route_events import RouteInput, RouteRequest, RouteResponse, itinerary
from atlas_engine.route_geometry import paths, verify_paths
from atlas_engine.routing import RoutingProblem, Shipment, Stop, Vehicle, Window
from atlas_engine.transport_benchmark import GRAPH

graph = RoadGraph.model_validate_json(GRAPH.read_bytes())
window = Window(startS=0, endS=50000)


def job(home: bool = True, destination: str = "DEST-01") -> RoutingProblem:
    return RoutingProblem(
        vehicles=(
            Vehicle(
                id="V1",
                driverId="M1",
                depot="FAB-01",
                shift=window,
                payloadG=13000,
                volumeMm3=12000000,
                fixedCents=2000,
                kmCents=180,
                hourCents=500,
                returnToDepot=home,
            ),
        ),
        shipments=(
            Shipment(
                id="S1",
                pickup=Stop(site="FAB-01", window=window, serviceS=120),
                dropoff=Stop(site=destination, window=window, serviceS=300),
                massG=13000,
                volumeMm3=12000000,
            ),
        ),
        timeLimitMs=300,
    )


def wire(data: RouteInput) -> RouteResponse:
    text = data.model_dump_json(indent=2)
    request = RouteRequest(
        eventId=uuid4(),
        schemaVersion=1,
        aggregateVersion=1,
        tenantId=uuid4(),
        aggregateId=uuid4(),
        correlationId=uuid4(),
        causationId=uuid4(),
        occurredAt=datetime.now(UTC),
        type="RouteRequested",
        payload=MaterialInput(
            inputHash=sha256(text.encode()).hexdigest(), snapshot=text
        ),
    )
    result = itinerary(RouteRequest.model_validate_json(request.model_dump_json()))
    assert result.payload.inputHash == request.payload.inputHash
    assert result.causationId == request.eventId
    return RouteResponse.model_validate_json(result.model_dump_json())


@pytest.mark.parametrize("home", [False, True])
def test_persistable_geometry(home: bool) -> None:
    problem = job(home)
    response = wire(RouteInput(graph=graph, problem=problem))
    output = response.payload
    assert output.solution.status == "FEASIBLE"
    arcs = {(p.source, p.target): p for p in output.geometry}
    assert len(arcs) == (3 if home else 2)
    assert arcs["FAB-01", "FAB-01"].vertices == ("FAB-01",)
    path = arcs["FAB-01", "DEST-01"]
    assert path.vertices == ("FAB-01", "J1", "J3", "DEST-01")
    assert path.meters == 26600
    assert ("DEST-01", "FAB-01") in arcs if home else ("DEST-01", "FAB-01") not in arcs
    remaining = tuple(p for p in output.geometry if p != path)
    for invalid in (
        remaining,
        (*remaining, path, path),
        (*remaining, path.model_copy(update={"vertices": ("FAB-01", "DEST-01")})),
        (*remaining, path.model_copy(update={"meters": 1})),
    ):
        with pytest.raises(ValueError):
            verify_paths(problem, output.solution, graph, frozenset(), invalid)
    closed = frozenset({("J3", "DEST-01")})
    with pytest.raises(ValueError, match="closed road"):
        verify_paths(problem, output.solution, graph, closed, output.geometry)
    with pytest.raises(ValueError, match="stale"):
        paths(problem, output.solution, RoadMatrix(graph, closed))


def test_inaccessible_stops_are_never_drawn() -> None:
    problem = job(destination="PORT-01")
    result = wire(RouteInput(graph=graph, closed=(("J5", "PORT-01"),), problem=problem))
    assert result.payload.solution.status == "PARTIAL"
    assert result.payload.geometry == ()
    with pytest.raises(ValidationError):
        RouteInput(graph=graph, closed=(("FAB-01", "PORT-01"),), problem=problem)
    with pytest.raises(ValidationError):
        RouteInput(graph=graph, problem=job(destination="OTHER"))
