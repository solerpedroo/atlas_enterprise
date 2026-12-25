from datetime import UTC, datetime
from hashlib import sha256
from itertools import permutations
from time import monotonic_ns
from uuid import uuid4

import pytest
from pydantic import ValidationError

from atlas_engine.material_events import MaterialInput
from atlas_engine.yard import Block, Move, Position, Task, Unit, Yard
from atlas_engine.yard_check import replay
from atlas_engine.yard_events import YardRequest, arrange_yard
from atlas_engine.yard_solver import _generate, plan_yard


def pos(bay, tier=1):
    return Position(block="B", bay=bay, row=1, tier=tier)


def unit(uid, p=None):
    return Unit(id=uid, feet=20, grossG=30_000_000, heightMm=2591, position=p)


def task(uid, store=False):
    return Task(kind="STORE" if store else "RETRIEVE", container=uid)


def fixture(containers, tasks, bays=2, tiers=3):
    return Yard(
        blocks=[
            Block(
                id="B",
                bays=bays,
                rows=1,
                tiers=tiers,
                feet=20,
                maxGrossG=30_000_000,
                maxHeightMm=2591,
            )
        ],
        containers=containers,
        tasks=tasks,
        timeLimitMs=2000,
    )


def plan(data):
    return plan_yard(data.model_dump_json().encode())


def test_order_reduces_rehandles():
    data = fixture([unit("A", pos(1)), unit("B")], [task("B", True), task("A")])
    p = plan(data)
    assert p.status == "FEASIBLE" and p.selected == "DEPARTURE_ORDER"
    assert p.baselineScore.movements == 3 and p.score.movements == 2
    assert p.score.rehandles == 0 and p.baselineScore.rehandles == 1
    assert p.moves[0].target == pos(2)
    assert replay(data, p.moves) == p.score


def test_three_levels_require_ordered_rearrangement():
    data = fixture(
        [unit("B", pos(1, 2)), unit("C", pos(1, 3)), unit("A", pos(1))], [task("A")]
    )
    solution = plan(data)
    assert solution.score.rehandles == 2
    assert [(m.kind, m.container, m.target) for m in solution.moves] == [
        ("REHANDLE", "C", pos(2)),
        ("REHANDLE", "B", pos(2, 2)),
        ("RETRIEVE", "A", None),
    ]
    with pytest.raises(ValueError, match="blocked"):
        replay(data, solution.moves[-1:])
    with pytest.raises(ValueError, match="incomplete"):
        replay(data, solution.moves[:-1])
    with pytest.raises(ValueError, match="source"):
        replay(data, [solution.moves[0].model_copy(update={"source": pos(2)})])
    data.blocks[0].bays = 1
    failure = plan(data)
    assert failure.status == "UNKNOWN" and failure.reason == "NO_PLACEMENT_FOUND"
    assert failure.moves == [] and failure.pending == data.tasks


@pytest.mark.parametrize(
    "patch", [{"feet": 40}, {"grossG": 30_000_001}, {"heightMm": 2896}]
)
def test_incompatible_slot(patch):
    data = fixture([unit("A").model_copy(update=patch)], [task("A", True)])
    assert not plan(data).moves
    with pytest.raises(ValueError, match="capacity"):
        replay(data, [Move(kind="STORE", container="A", source=None, target=pos(1))])


@pytest.mark.parametrize("p", [pos(1), pos(2, 2), pos(1, 3), pos(3)])
def test_initial_overlap_void_or_bounds(p):
    data = fixture([unit("A", pos(1)), unit("B", p)], [task("A")])
    with pytest.raises(ValueError):
        plan(data)


def test_transition_failures_and_budget():
    with pytest.raises(ValidationError, match="not in yard"):
        fixture([unit("A")], [task("A")])
    with pytest.raises(ValidationError, match="duplicate"):
        fixture([unit("A")], [task("A", True), task("A", True)])
    data = fixture([unit("A", pos(1)), unit("B")], [task("B", True)])
    with pytest.raises(TimeoutError):
        _generate(data, monotonic_ns() - 1, True)
    for target in [pos(1), pos(2, 2), pos(3)]:
        with pytest.raises(ValueError):
            replay(
                data, [Move(kind="STORE", container="B", source=None, target=target)]
            )


def test_all_departure_orders_of_four_containers():
    units = [unit(x) for x in "ABCD"]
    for order in permutations("ABCD"):
        data = fixture(
            units, [task(x, True) for x in "ABCD"] + [task(x) for x in order], bays=3
        )
        p = plan(data)
        assert p.status == "FEASIBLE" and not p.pending
        assert p.score.movements == 8 + p.score.rehandles
        assert p.score.rehandles <= p.baselineScore.rehandles
        assert replay(data, p.moves) == p.score


def test_yard_event_roundtrip():
    data = fixture([unit("A", pos(1)), unit("B")], [task("B", True), task("A")])
    snap = data.model_dump_json()
    req = YardRequest(
        eventId=uuid4(),
        type="YardRequested",
        schemaVersion=1,
        aggregateVersion=1,
        tenantId=uuid4(),
        aggregateId=uuid4(),
        occurredAt=datetime.now(UTC),
        correlationId=uuid4(),
        causationId=uuid4(),
        payload=MaterialInput(
            snapshot=snap, inputHash=sha256(snap.encode()).hexdigest()
        ),
    )
    res = arrange_yard(req)
    assert res.type == "YardCalculated"
    assert res.causationId == req.eventId
    assert res.payload.status == "FEASIBLE"
    assert res.payload.score is not None and res.payload.score.rehandles == 0
