from datetime import UTC, datetime
from hashlib import sha256
from time import perf_counter_ns
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Input(Strict):
    massesG: list[Annotated[int, Field(ge=1, le=1_000_000_000)]] = Field(
        min_length=1, max_length=100
    )
    inputHash: str = Field(pattern=r"^[0-9a-f]{64}$")

    @model_validator(mode="after")
    def verify_hash(self) -> "Input":
        if (
            sha256(",".join(map(str, self.massesG)).encode()).hexdigest()
            != self.inputHash
        ):
            raise ValueError("input hash mismatch")
        return self


class Envelope(Strict):
    eventId: UUID
    schemaVersion: Literal[1]
    tenantId: UUID
    aggregateId: UUID
    occurredAt: AwareDatetime
    correlationId: UUID
    causationId: UUID


class Request(Envelope):
    type: Literal["SmokeRequested"]
    aggregateVersion: Literal[1]
    payload: Input


class Output(Strict):
    inputHash: str
    algorithm: Literal["mass-sum/1"]
    totalG: int = Field(gt=0)
    durationMs: int = Field(ge=0)


class Result(Envelope):
    type: Literal["JobCompleted"]
    aggregateVersion: Literal[2]
    payload: Output


def compute(request: Request) -> Result:
    start = perf_counter_ns()
    total = sum(request.payload.massesG)
    return Result(
        eventId=uuid4(),
        schemaVersion=1,
        type="JobCompleted",
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        aggregateVersion=2,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=Output(
            inputHash=request.payload.inputHash,
            algorithm="mass-sum/1",
            totalG=total,
            durationMs=(perf_counter_ns() - start) // 1_000_000,
        ),
    )
