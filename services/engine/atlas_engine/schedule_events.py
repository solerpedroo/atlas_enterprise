from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from .jobs import Envelope
from .material_events import MaterialInput
from .schedule_solver import Proposal, schedule


class ScheduleRequest(Envelope):
    type: Literal["ScheduleRequested"]
    aggregateVersion: Literal[1]
    payload: MaterialInput


class ScheduleResponse(Envelope):
    type: Literal["ScheduleCalculated"]
    aggregateVersion: Literal[2]
    payload: Proposal


def program(request: ScheduleRequest) -> ScheduleResponse:
    return ScheduleResponse(
        eventId=uuid4(),
        type="ScheduleCalculated",
        schemaVersion=1,
        aggregateVersion=2,
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=schedule(request.payload.snapshot.encode()),
    )
