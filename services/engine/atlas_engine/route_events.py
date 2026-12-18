"""Wire input and calculated legs for route proposals. No operational state is changed."""

from datetime import UTC, datetime
from typing import Literal, Self
from uuid import uuid4

from pydantic import Field, model_validator

from .jobs import Envelope
from .material_events import MaterialInput
from .road_matrix import Code, RoadGraph, RoadMatrix
from .route_geometry import RoadPath, paths, verify_paths
from .routing import Proposal, RoutingProblem, Value
from .routing_solver import solve


class RouteInput(Value):
    graph: RoadGraph
    closed: tuple[tuple[Code, Code], ...] = Field(default=(), max_length=512)
    problem: RoutingProblem

    @model_validator(mode="after")
    def scope(self) -> Self:
        if len(set(self.closed)) != len(self.closed) or not set(self.closed).issubset(
            {(r.source, r.target) for r in self.graph.roads}
        ):
            raise ValueError("invalid directed closures")
        if not {n.code for n in self.graph.nodes}.issuperset(self.problem.sites()):
            raise ValueError("site not in graph")
        return self


class RouteRequest(Envelope):
    type: Literal["RouteRequested"]
    aggregateVersion: Literal[1]
    payload: MaterialInput


class RouteOutput(Value):
    inputHash: str = Field(pattern=r"^[0-9a-f]{64}$")
    solution: Proposal
    geometry: tuple[RoadPath, ...] = Field(max_length=320)


class RouteResponse(Envelope):
    type: Literal["RouteCalculated"]
    aggregateVersion: Literal[2]
    payload: RouteOutput


def itinerary(request: RouteRequest) -> RouteResponse:
    data = RouteInput.model_validate_json(request.payload.snapshot)
    closed = frozenset(data.closed)
    matrix = RoadMatrix(data.graph, closed)
    solution = solve(data.problem, matrix)
    geometry = paths(data.problem, solution, matrix)
    verify_paths(data.problem, solution, data.graph, closed, geometry)
    response = RouteResponse(
        eventId=uuid4(),
        type="RouteCalculated",
        schemaVersion=1,
        aggregateVersion=2,
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=RouteOutput(
            inputHash=request.payload.inputHash, solution=solution, geometry=geometry
        ),
    )
    if len(response.model_dump_json().encode()) > 1_048_576:
        raise ValueError("oversize route response")
    return response
