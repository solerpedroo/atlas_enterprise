import json
from hashlib import sha256
from time import monotonic_ns
from uuid import UUID

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from atlas_engine.material_check import verify
from atlas_engine.material_run import calculate
from atlas_engine.materials import Snapshot, explode


def material(sku, free=0, **values):
    base = dict(
        sku=sku,
        leadDays=1,
        safety=0,
        minimum=1,
        multiple=1,
        lots=[dict(free=free, lastDay=7)],
        demand=[],
        recipes=[],
    )
    return base | values


def recipe(i, components, start=0, yield_bps=10000):
    return dict(
        id=str(UUID(int=i)), start=start, yieldBps=yield_bps, components=components
    )


def demand(day, qty, incoming=0):
    return dict(day=day, required=qty, scheduled=incoming)


def payload(*items):
    return json.dumps(
        dict(start="2026-12-15", horizon=7, seed=42, timeLimitMs=3000, items=items)
    ).encode()


def kit():
    return payload(
        material(
            "KIT-A",
            recipes=[recipe(1, {"COMP-A": 2, "COMP-B": 1})],
            demand=[demand(5, 20)],
            leadDays=2,
        ),
        material("COMP-A", 10, minimum=5, multiple=5),
        material("COMP-B", 5, minimum=5, multiple=5),
    )


def test_kit_balance():
    raw = kit()
    answer = calculate(raw)
    assert answer.inputHash == sha256(raw).hexdigest()
    assert answer.status == "CALCULATED"
    assert [
        (r.sku, r.gross, r.opening, r.planned, r.releaseDay, r.closing)
        for r in answer.periods
    ] == [
        ("COMP-A", 40, 10, 30, 2, 0),
        ("COMP-B", 20, 5, 15, 2, 0),
        ("KIT-A", 20, 0, 20, 3, 0),
    ]
    assert answer.periods[-1].bomId == UUID(int=1)
    assert calculate(raw).periods == answer.periods


def test_multi_level_shared_consumption_yield_safety_and_scheduled_receipt():
    raw = payload(
        material("P", recipes=[recipe(1, {"S": 1, "A": 1})], demand=[demand(6, 7)]),
        material("S", 1, recipes=[recipe(2, {"A": 2}, yield_bps=8000)]),
        material("A", 3, demand=[demand(4, 0, 2)], minimum=5, multiple=5, safety=2),
    )
    plan = calculate(raw)
    assert [
        (p.sku, p.day, p.gross, p.net, p.planned, p.starts, p.closing)
        for p in plan.periods
    ] == [
        ("A", 4, 16, 13, 15, 0, 4),
        ("A", 5, 7, 5, 5, 0, 2),
        ("S", 5, 7, 6, 6, 8, 0),
        ("P", 6, 7, 7, 7, 7, 0),
    ]
    assert plan.status == "CALCULATED"


def test_expiry_and_late_receipt():
    raw = payload(
        material(
            "A",
            lots=[dict(free=6, lastDay=0), dict(free=2, lastDay=1)],
            demand=[demand(0, 4), demand(1, 4), demand(3, 3, 10)],
            leadDays=2,
        )
    )
    answer = calculate(raw)
    assert [
        (p.day, p.expired, p.planned, p.closing, p.warning) for p in answer.periods
    ] == [(0, 0, 0, 4, None), (1, 2, 2, 0, "LEAD_TIME"), (3, 0, 0, 7, None)]
    assert answer.status == "REVIEW"


def test_revision_at_release_including_missing_coverage():
    raw = payload(
        material(
            "P",
            recipes=[recipe(1, {"A": 3}, 1), recipe(2, {"A": 1}, 4)],
            demand=[demand(1, 1), demand(3, 2), demand(5, 4)],
        ),
        material("A"),
    )
    result = calculate(raw)
    assert result.status == "REVIEW"
    assert [(p.day, p.gross) for p in result.periods if p.sku == "A"] == [
        (2, 6),
        (4, 4),
    ]
    assert result.periods[0].warning == "NO_EFFECTIVE_BOM"
    assert result.periods[0].unmet == 1


@pytest.mark.parametrize(
    "field,value",
    [
        ("closing", 4),
        ("net", 1),
        ("planned", 35),
        ("releaseDay", 1),
        ("gross", 38),
        ("warning", "LEAD_TIME"),
        ("scheduled", 2),
        ("unmet", 1),
    ],
)
def test_reject_corruption(field, value):
    plan = calculate(kit()).periods
    plan[0] = plan[0].model_copy(update={field: value})
    with pytest.raises(ValueError):
        verify(Snapshot.model_validate_json(kit()), plan, monotonic_ns() + 10**9)


def test_cycle_and_resource_guards():
    cycle = payload(
        material("A", recipes=[recipe(1, {"B": 1})]),
        material("B", recipes=[recipe(2, {"A": 1})]),
    )
    assert calculate(cycle).reason == "CYCLIC_HORIZON"
    with pytest.raises(ValueError, match="cyclic"):
        verify(Snapshot.model_validate_json(cycle), [], monotonic_ns() + 10**9)
    with pytest.raises(TimeoutError):
        explode(Snapshot.model_validate_json(kit()), 0)
    with pytest.raises(TimeoutError):
        verify(Snapshot.model_validate_json(kit()), [], 0)
    with pytest.raises(ValidationError):
        calculate(payload(material("A", recipes=[recipe(1, {"X": 2})])))
    with pytest.raises(ValidationError):
        calculate(payload(material("A", minimum=1.5)))
    with pytest.raises(ValidationError):
        calculate(payload(material("A"), material("A")))
    with pytest.raises(ValueError, match="oversize"):
        calculate(b"x" * 1_048_577)
    result = calculate(
        payload(
            material(
                "A", recipes=[recipe(1, {"B": 1000000})], demand=[demand(6, 10**12)]
            ),
            material("B"),
        )
    )
    assert result.reason == "QUANTITY_LIMIT" and result.periods == []


@given(
    st.lists(
        st.tuples(st.integers(0, 1000), st.integers(0, 1000)), min_size=7, max_size=7
    ),
    st.integers(1, 100),
    st.integers(1, 100),
)
def test_lot_size_conservation(buckets, minimum, multiple):
    raw = payload(
        material(
            "A",
            10,
            minimum=minimum,
            multiple=multiple,
            demand=[demand(i, q, s) for i, (q, s) in enumerate(buckets)],
        )
    )
    stock = 10
    for row in calculate(raw).periods:
        assert row.opening == stock
        stock += row.scheduled + row.planned - row.gross
        assert stock >= 0 and stock == row.closing
        if row.planned:
            assert row.planned >= minimum and row.planned % multiple == 0
            assert stock < max(minimum, multiple) + multiple


def test_envelope_and_invalid_input_digest():
    from atlas_engine.material_events import MaterialRequest, plan

    envelope = dict(
        type="MaterialRequested",
        aggregateVersion=1,
        schemaVersion=1,
        occurredAt="2026-12-15T15:00:00Z",
        payload={"inputHash": sha256(kit()).hexdigest(), "snapshot": kit().decode()},
    )
    for i, name in enumerate(
        ["eventId", "tenantId", "aggregateId", "correlationId", "causationId"]
    ):
        envelope[name] = str(UUID(int=i + 1))
    request = MaterialRequest.model_validate_json(json.dumps(envelope))
    result = plan(request)
    assert result.causationId == request.eventId
    assert (
        result.aggregateId == request.aggregateId
        and result.tenantId == request.tenantId
    )
    assert result.payload.inputHash == request.payload.inputHash
    envelope["payload"]["snapshot"] += " "
    with pytest.raises(ValidationError):
        MaterialRequest.model_validate_json(json.dumps(envelope))
