from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from .jobs import Envelope
from .material_events import MaterialInput
from .picking import PickResult
from .picking_solver import picking


class PickRequest(Envelope):
    type: Literal["PickingRequested"]
    aggregateVersion: Literal[1]
    payload: MaterialInput


class PickResponse(Envelope):
    type: Literal["PickingCalculated"]
    aggregateVersion: Literal[2]
    payload: PickResult


def route(request: PickRequest) -> PickResponse:
    return PickResponse(
        eventId=uuid4(),
        type="PickingCalculated",
        schemaVersion=1,
        aggregateVersion=2,
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=picking(request.payload.snapshot.encode()),
    )
