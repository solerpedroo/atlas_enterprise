from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from .jobs import Envelope
from .material_events import MaterialInput
from .simulation import SimResult
from .simulation_engine import run_simulation


class SimulationRequest(Envelope):
    type: Literal["SimulationRequested"]
    aggregateVersion: Literal[1]
    payload: MaterialInput


class SimulationResponse(Envelope):
    type: Literal["SimulationCalculated"]
    aggregateVersion: Literal[2]
    payload: SimResult


def simulate_scenario(request: SimulationRequest) -> SimulationResponse:
    return SimulationResponse(
        eventId=uuid4(),
        type="SimulationCalculated",
        schemaVersion=1,
        aggregateVersion=2,
        tenantId=request.tenantId,
        aggregateId=request.aggregateId,
        occurredAt=datetime.now(UTC),
        correlationId=request.correlationId,
        causationId=request.eventId,
        payload=run_simulation(request.payload.snapshot.encode()),
    )
