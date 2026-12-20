from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from .jobs import Envelope
from .material_events import MaterialInput
from .quay import QuayPlan
from .quay_solver import plan_quay


class QuayRequest(Envelope):
    type: Literal["QuayRequested"]
    aggregateVersion: Literal[1]
    payload: MaterialInput


class QuayResponse(Envelope):
    type: Literal["QuayCalculated"]
    aggregateVersion: Literal[2]
    payload: QuayPlan


def arrange_quay(request: QuayRequest) -> QuayResponse:
    return QuayResponse(
        eventId=uuid4(),
        type="QuayCalculated",
        schemaVersion=1,
        aggregateVersion=2,
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=plan_quay(request.payload.snapshot.encode()),
    )
