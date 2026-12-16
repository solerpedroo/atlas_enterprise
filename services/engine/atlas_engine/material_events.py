from datetime import UTC, datetime
from hashlib import sha256
from typing import Literal
from uuid import uuid4

from pydantic import Field, model_validator

from .jobs import Envelope, Strict
from .material_run import MaterialResult, calculate


class MaterialInput(Strict):
    inputHash: str = Field(pattern=r"^[0-9a-f]{64}$")
    snapshot: str = Field(min_length=2, max_length=1_048_576)

    @model_validator(mode="after")
    def integrity(self) -> "MaterialInput":
        if sha256(self.snapshot.encode()).hexdigest() != self.inputHash:
            raise ValueError("invalid snapshot digest")
        return self


class MaterialRequest(Envelope):
    type: Literal["MaterialRequested"]
    aggregateVersion: Literal[1]
    payload: MaterialInput


class MaterialResponse(Envelope):
    type: Literal["MaterialCalculated"]
    aggregateVersion: Literal[2]
    payload: MaterialResult


def plan(request: MaterialRequest) -> MaterialResponse:
    result = calculate(request.payload.snapshot.encode())
    return MaterialResponse(
        eventId=uuid4(),
        type="MaterialCalculated",
        schemaVersion=1,
        aggregateVersion=2,
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=result,
    )
