from hashlib import sha256
from itertools import permutations

import pytest
from pydantic import ValidationError

from atlas_engine.schedule_check import check_schedule
from atlas_engine.schedule_solver import schedule
from atlas_engine.scheduling import Choice, Machine, Operation, Shop, Slot, Window, Work


def machine(name="M", family="A", capacity=100, **kwargs):
    return Machine(
        id=name,
        family=family,
        capacity=capacity,
        **({"shifts": [Window(start=0, end=100)], "unavailable": []} | kwargs),
    )


def work(name, due, steps, family="A", release=0, hard=False, quantity=1):
    return Work(
        id=name,
        family=family,
        quantity=quantity,
        release=release,
        due=due,
        hardDue=hard,
        operations=[
            Operation(
                id=f"{name}-{i}",
                alternatives=[Choice(machine=m, unitS=t, setupS=2) for m, t in opts],
            )
            for i, opts in enumerate(steps)
        ],
    )


def shop(orders, machines=None):
    return Shop(
        horizon=100,
        seed=42,
        timeLimitMs=2000,
        machines=machines or [machine()],
        orders=orders,
    )


def run(instance):
    return schedule(instance.model_dump_json().encode())


def test_exact_against_exhaustive_ordering_and_determinism():
    jobs = [
        work("X", 9, [[("M", 9)]]),
        work("Y", 9, [[("M", 2)]]),
        work("Z", 9, [[("M", 2)]]),
    ]

    def score(sequence):
        t = late = 0
        for job in sequence:
            t += job.operations[0].alternatives[0].unitS
            late += max(0, t - job.due)
        return late, t

    instance = shop(jobs)
    proposal = run(instance)
    assert proposal.status == "OPTIMAL"
    assert proposal.score.key() == min(map(score, permutations(jobs))) == (4, 13)
    assert proposal.score.key() < proposal.baseline.key() == (6, 13)
    assert proposal.inputHash == sha256(instance.model_dump_json().encode()).hexdigest()
    assert run(instance).slots == proposal.slots


def test_shifts_maintenance_setup_and_route():
    instance = shop(
        [work("KIT", 50, [[("M", 2), ("ALT", 3)], [("M", 1)]], family="B", quantity=4)],
        [
            machine(unavailable=[Window(start=0, end=15), Window(start=12, end=20)]),
            machine("ALT", family="B", shifts=[Window(start=4, end=16)]),
        ],
    )
    proposal = run(instance)
    assert proposal.status == "OPTIMAL"
    assert proposal.slots == [
        Slot(operation="KIT-0", machine="ALT", start=4, end=16, setupS=0),
        Slot(operation="KIT-1", machine="M", start=20, end=26, setupS=2),
    ]
    assert check_schedule(instance, proposal.slots) == proposal.score
    assert check_schedule(instance, proposal.baselineSlots) == proposal.baseline


def test_same_family_keeps_setup_across_jobs():
    instance = shop(
        [work("X", 4, [[("M", 2)]], family="B"), work("Y", 6, [[("M", 2)]], family="B")]
    )
    proposal = run(instance)
    assert sum(s.setupS for s in proposal.slots) == 2 and proposal.score.key() == (0, 6)
    assert proposal.objectiveBound == 6


@pytest.mark.parametrize(
    "resource",
    [
        machine(capacity=1),
        machine(shifts=[]),
        machine(unavailable=[Window(start=0, end=100)]),
        machine(shifts=[Window(start=0, end=5), Window(start=5, end=10)]),
    ],
)
def test_infeasible_capacity_or_calendar(resource):
    proposal = run(shop([work("X", 10, [[("M", 3)]], quantity=2)], [resource]))
    assert proposal.status == "INFEASIBLE" and proposal.reason == "NO_SCHEDULE"
    assert not proposal.slots and proposal.missing == ["X"]


def test_hard_due_and_alternative():
    instance = shop([work("X", 5, [[("M", 6)]], hard=True)])
    assert run(instance).status == "INFEASIBLE"
    soft = shop([work("X", 5, [[("M", 6)]])])
    assert run(soft).score.tardinessS == 1
    alternative = shop(
        [work("X", 5, [[("M", 6), ("ALT", 4)]], hard=True)], [machine(), machine("ALT")]
    )
    assert run(alternative).slots[0].machine == "ALT"


def test_denies_missing_duplicate_and_invalid_intervals():
    instance = shop(
        [work("X", 10, [[("M", 3)], [("M", 3)]]), work("Y", 16, [[("M", 3)]])],
        [machine(unavailable=[Window(start=9, end=12)])],
    )
    x = Slot(operation="X-0", machine="M", start=0, end=3, setupS=0)
    y = Slot(operation="X-1", machine="M", start=3, end=6, setupS=0)
    z = Slot(operation="Y-0", machine="M", start=6, end=9, setupS=0)
    assert check_schedule(instance, [x, y, z]).key() == (0, 9)
    for invalid in [
        [x, y],
        [x, y, z, z],
        [x, y.model_copy(update={"start": 1, "end": 4}), z],
        [x, y, z.model_copy(update={"start": 4, "end": 7})],
        [x, y, z.model_copy(update={"start": 8, "end": 11})],
        [x, y, z.model_copy(update={"machine": "ALIEN"})],
        [x, y, z.model_copy(update={"end": 7, "setupS": 1})],
        [x, y, z.model_copy(update={"start": 12, "end": 17, "setupS": 2})],
    ]:
        with pytest.raises(ValueError):
            check_schedule(instance, invalid)


def test_duplicate_or_missing_machine_input():
    with pytest.raises(ValidationError):
        shop([work("XX", 1, [[("M", 1)]])], [machine(), machine()])
    with pytest.raises(ValidationError):
        shop([work("XX", 1, [[("N", 1)]])])
    with pytest.raises(ValidationError):
        shop(
            [work("XX", 1, [[("M", 1)]])],
            [machine(shifts=[Window(start=0, end=10), Window(start=4, end=16)])],
        )


def test_deadline_preserves_explicit_status_and_order_coverage():
    from atlas_engine.schedule_benchmark import reference

    instance = reference().model_copy(update={"timeLimitMs": 1})
    answer = run(instance)
    assert answer.status in ("UNKNOWN", "FEASIBLE")
    assert answer.reason == "TIME_LIMIT"
    if answer.status == "UNKNOWN":
        assert not answer.slots and not answer.score
        assert answer.missing == [job.id for job in instance.orders]
    else:
        assert answer.score == check_schedule(instance, answer.slots)
        assert answer.selected == "EDD"
