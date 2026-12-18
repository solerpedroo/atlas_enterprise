from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from .cargo import CargoInput, CargoResult
from .cargo_solver import solve
from .jobs import Envelope
from .material_events import MaterialInput


class CargoRequest(Envelope):
    type: Literal["CargoRequested"]
    aggregateVersion: Literal[1]
    payload: MaterialInput


class CargoResponse(Envelope):
    type: Literal["CargoCalculated"]
    aggregateVersion: Literal[2]
    payload: CargoResult


def arrange(request: CargoRequest) -> CargoResponse:
    data = CargoInput.model_validate_json(request.payload.snapshot)
    # Bind to the verified bytes from Core, including its field order and whitespace.
    result = solve(data).model_copy(update={"inputHash": request.payload.inputHash})
    return CargoResponse(
        eventId=uuid4(),
        type="CargoCalculated",
        schemaVersion=1,
        aggregateVersion=2,
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=result,
    )
