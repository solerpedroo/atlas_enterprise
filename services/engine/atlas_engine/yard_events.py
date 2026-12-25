from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from .jobs import Envelope
from .material_events import MaterialInput
from .yard import YardPlan
from .yard_solver import plan_yard


class YardRequest(Envelope):
    type: Literal["YardRequested"]
    aggregateVersion: Literal[1]
    payload: MaterialInput


class YardResponse(Envelope):
    type: Literal["YardCalculated"]
    aggregateVersion: Literal[2]
    payload: YardPlan


def arrange_yard(request: YardRequest) -> YardResponse:
    return YardResponse(
        eventId=uuid4(),
        type="YardCalculated",
        schemaVersion=1,
        aggregateVersion=2,
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=plan_yard(request.payload.snapshot.encode()),
    )
