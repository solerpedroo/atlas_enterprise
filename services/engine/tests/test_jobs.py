import json
from datetime import UTC, datetime
from hashlib import sha256
from uuid import uuid4

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from atlas_engine.jobs import Request, compute


def envelope(masses):
    return {
        **{
            k: str(uuid4())
            for k in (
                "eventId",
                "causationId",
                "aggregateId",
                "tenantId",
                "correlationId",
            )
        },
        "schemaVersion": 1,
        "occurredAt": datetime.now(UTC).isoformat(),
        "type": "SmokeRequested",
        "aggregateVersion": 1,
        "payload": {
            "massesG": masses,
            "inputHash": sha256(",".join(map(str, masses)).encode()).hexdigest(),
        },
    }


@given(st.lists(st.integers(1, 10**9), min_size=1, max_size=100))
def test_conserves_mass_and_identity(masses):
    request = Request.model_validate_json(json.dumps(envelope(masses)))
    result = compute(request)
    assert (result.tenantId, result.aggregateId, result.causationId) == (
        request.tenantId,
        request.aggregateId,
        request.eventId,
    )
    assert result.payload.totalG == sum(masses)


@pytest.mark.parametrize(
    "bad", [[], [0], [-1], [True], [1.4], ["1"], [10**9 + 1], [1] * 101]
)
def test_invalid_masses(bad):
    with pytest.raises(ValidationError):
        Request.model_validate_json(json.dumps(envelope(bad)))


def test_tampering():
    data = envelope([1, 2])
    data["payload"]["massesG"] = [7]
    with pytest.raises(ValidationError, match="hash mismatch"):
        Request.model_validate_json(json.dumps(data))
