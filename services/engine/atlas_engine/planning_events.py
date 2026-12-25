from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from .jobs import Envelope
from .material_events import MaterialInput
from .planning import PlanningResult
from .planning_solver import solve_integrated_plan


class PlanningRequest(Envelope):
    type: Literal["PlanningRequested"]
    aggregateVersion: Literal[1]
    payload: MaterialInput


class PlanningResponse(Envelope):
    type: Literal["PlanningCalculated"]
    aggregateVersion: Literal[2]
    payload: PlanningResult


def plan_integrated(request: PlanningRequest) -> PlanningResponse:
    return PlanningResponse(
        eventId=uuid4(),
        type="PlanningCalculated",
        schemaVersion=1,
        aggregateVersion=2,
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=solve_integrated_plan(request.payload.snapshot.encode()),
    )
