from hashlib import sha256
from itertools import permutations
from time import monotonic_ns

import pytest
from pydantic import ValidationError

from atlas_engine.quay import Allocation, Berth, Call, Crane, Lift, Quay, Vessel
from atlas_engine.quay_check import check_quay
from atlas_engine.quay_solver import first_available, plan_quay
from atlas_engine.scheduling import Window


def fixture(*durations: int) -> Quay:
    return Quay(
        horizon=60000,
        seed=42,
        timeLimitMs=3000,
        berths=[Berth(id="B", lengthMm=210000, unavailable=[])],
        cranes=[Crane(id="Q", liftG=32000000, berths=["B"], unavailable=[])],
        vessels=[Vessel(id="V", lengthMm=210000, teu=2, unavailable=[])],
        calls=[
            Call(
                id=f"A{i}",
                vessel="V",
                arrival=0,
                latestEnd=60000,
                lifts=[
                    Lift(
                        container=f"CX-{i}", feet=40, grossG=32000000, seconds=duration
                    )
                ],
            )
            for i, duration in enumerate(durations)
        ],
    )


def run(data: Quay):
    source = data.model_dump_json().encode()
    plan = plan_quay(source)
    assert plan.inputHash == sha256(source).hexdigest()
    if plan.allocations:
        assert check_quay(data, plan.allocations) == plan.score
    return plan


@pytest.mark.parametrize(
    "durations", [(90, 20, 30), (400, 150, 200, 100), (100, 100, 20, 200, 300)]
)
def test_enumerate(durations):
    data = fixture(*durations)
    data.cranes[0].unavailable = [Window(start=0, end=8)]
    data.vessels[0].unavailable = [Window(start=0, end=12)]
    solutions = [
        sum(12 + sum(seq[:i]) for i in range(len(seq)))
        for seq in permutations(durations)
    ]
    plan = run(data)
    assert plan.status == "OPTIMAL" and plan.score.waitingS == min(solutions)
    assert plan.baselineScore.waitingS == solutions[0] > plan.score.waitingS
    assert plan.score.movements == len(durations)
    assert plan.score.makespanS == 12 + sum(durations)
    assert plan.objectiveBound == min(solutions) * 60001 + plan.score.makespanS


def test_greedy_failure_is_not_infeasibility():
    data = fixture(60, 10)
    data.calls[1].arrival = 1
    data.calls[1].latestEnd = 11
    plan = run(data)
    assert not plan.baseline and plan.status == "OPTIMAL"
    assert [(x.call, x.start, x.end) for x in plan.allocations] == [
        ("A1", 1, 11),
        ("A0", 11, 71),
    ]


@pytest.mark.parametrize("problem", ["length", "lift", "teu", "window", "blackout"])
def test_hard_limits(problem):
    data = fixture(60)
    if problem == "length":
        data.berths[0].lengthMm -= 1
    elif problem == "lift":
        data.cranes[0].liftG -= 1
    elif problem == "teu":
        data.vessels[0].teu = 1
    elif problem == "window":
        data.calls[0].latestEnd = 59
    else:
        data.berths[0].unavailable = [Window(start=59, end=60000)]
    plan = run(data)
    assert plan.status == "INFEASIBLE" and plan.missing == ["A0"]
    assert plan.score is None and not plan.allocations


def test_independent_check_and_parallel_capacity():
    data = fixture(20, 20)
    data.berths.append(Berth(id="C", lengthMm=210000, unavailable=[]))
    data.cranes.append(Crane(id="R", liftG=32000000, berths=["B", "C"], unavailable=[]))
    a = Allocation(call="A0", berth="B", crane="Q", start=0, end=20)
    b = Allocation(call="A1", berth="C", crane="R", start=0, end=20)
    with pytest.raises(ValueError, match="overlap"):
        check_quay(data, [a, b])
    assert run(data).score.waitingS == 20
    data.vessels.append(Vessel(id="W", lengthMm=200000, teu=10, unavailable=[]))
    data.calls[1].vessel = "W"
    assert run(data).score.waitingS == 0
    for invalid in (
        [a],
        [a, a],
        [a, b.model_copy(update={"end": 19})],
        [a, b.model_copy(update={"berth": "B"})],
        [a, b.model_copy(update={"crane": "Q"})],
    ):
        with pytest.raises(ValueError):
            check_quay(data, invalid)
    data.cranes[0].berths.append("C")
    with pytest.raises(ValueError, match="overlap"):
        check_quay(data, [a, b.model_copy(update={"crane": "Q"})])
    data.calls[1].lifts[0].grossG += 1
    with pytest.raises(ValueError, match="capacity"):
        check_quay(data, [a, b])


def test_duplicate_or_invalid_data():
    data = fixture(10, 20)
    data.calls[0].lifts[0].container = "CX-1"
    with pytest.raises(ValidationError, match="duplicate container"):
        run(data)
    data = fixture(10)
    data.berths[0].unavailable = [Window(start=0, end=60), Window(start=59, end=80)]
    with pytest.raises(ValidationError, match="overlapping"):
        run(data)
    with pytest.raises(ValueError, match="oversize"):
        plan_quay(b" " * 1048577)


def test_bounded_search_and_larger_schedule():
    data = fixture(*([60] * 60))
    with pytest.raises(TimeoutError):
        first_available(data, monotonic_ns() - 1)
    for i, c in enumerate(data.calls):
        c.arrival = i * 60
        c.lifts.append(Lift(container=f"U{i}", feet=20, grossG=15000000, seconds=60))
    data.vessels[0].teu = 3
    plan = run(data)
    assert plan.status in ("OPTIMAL", "FEASIBLE")
    assert plan.score.movements == 120 and plan.score.makespanS == 7200
    assert plan.score.waitingS == sum(range(0, 3600, 60))
    data.timeLimitMs = 1
    expired = run(data)
    assert expired.status in ("UNKNOWN", "FEASIBLE")
    assert expired.reason == "TIME_LIMIT"
    assert bool(expired.missing) == (expired.status == "UNKNOWN")


def test_exact_units_with_multiple_resource_choices():
    data = fixture(60)
    data.horizon = data.calls[0].latestEnd = 300
    data.berths.append(Berth(id="C", lengthMm=210000, unavailable=[]))
    data.cranes[0].berths.append("C")
    data.cranes.append(Crane(id="R", liftG=32000000, berths=["B", "C"], unavailable=[]))
    solution = run(data)
    assert solution.score.makespanS == solution.objectiveBound == 60
    assert solution.score.waitingS == 0
