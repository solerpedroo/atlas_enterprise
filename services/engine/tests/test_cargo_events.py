from datetime import UTC, datetime
from hashlib import sha256
from uuid import uuid4

import pytest
from pydantic import ValidationError

from atlas_engine.cargo_events import CargoRequest, CargoResponse, arrange
from atlas_engine.material_events import MaterialInput
from atlas_engine.transport_benchmark import cargo_fixture


def request(snapshot: str) -> CargoRequest:
    return CargoRequest(
        eventId=uuid4(),
        tenantId=uuid4(),
        aggregateId=uuid4(),
        correlationId=uuid4(),
        causationId=uuid4(),
        aggregateVersion=1,
        schemaVersion=1,
        occurredAt=datetime.now(UTC),
        type="CargoRequested",
        payload=MaterialInput(
            snapshot=snapshot, inputHash=sha256(snapshot.encode()).hexdigest()
        ),
    )


def test_wire_digest_and_causation() -> None:
    snapshot = cargo_fixture(42).model_dump_json(indent=2)
    job = request(snapshot)
    response = arrange(CargoRequest.model_validate_json(job.model_dump_json()))
    assert response.causationId == job.eventId
    assert response.correlationId == job.correlationId
    assert response.tenantId == job.tenantId
    assert response.payload.inputHash == job.payload.inputHash
    assert response.payload.status == "PARTIAL"
    assert response == CargoResponse.model_validate_json(response.model_dump_json())
    with pytest.raises(ValidationError):
        MaterialInput(snapshot=snapshot + " ", inputHash=job.payload.inputHash)
    with pytest.raises(ValidationError):
        arrange(request('{"items":[]}'))
