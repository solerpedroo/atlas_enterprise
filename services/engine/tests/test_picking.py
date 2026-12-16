from hashlib import sha256
from itertools import permutations

import pytest
from pydantic import ValidationError

from atlas_engine.picking import Aisle, Edge, Node, Pick, PickInput
from atlas_engine.picking_check import verify_picks
from atlas_engine.picking_solver import picking


def line(size: int = 5) -> PickInput:
    return PickInput(
        aisles=[Aisle(x=0, z=0, right=200000, front=1000)],
        nodes=[Node(x=i * 100, z=500) for i in range(size)],
        edges=[Edge(a=i, b=i + 1, aisle=0) for i in range(size - 1)],
        depot=0,
        seed=42,
        timeLimitMs=5000,
        maxMassG=40,
        maxVolumeMm3=40,
        tasks=[Pick(id=str(i), node=i, massG=10, volumeMm3=10) for i in (4, 1, 3, 2)],
    )


def test_compare_with_enumeration_and_preserve_registration() -> None:
    data = line()
    raw = data.model_dump_json().encode()
    result = picking(raw)
    assert result.inputHash == sha256(raw).hexdigest()
    assert result.proposal and result.baseline
    assert result.selected == "NEAREST" and result.status == "FEASIBLE"
    assert result.baseline.distanceMm == 1200
    optimum = min(
        sum(abs(x - y) * 100 for x, y in zip((0, *p), (*p, 0)))
        for p in permutations(range(1, 5))
    )
    assert verify_picks(data, result.proposal) == (0, 1, optimum)
    assert result.proposal.tours[0].path == [0, 1, 2, 3, 4, 3, 2, 1, 0]
    assert picking(raw) == result


def test_split_and_omissions() -> None:
    data = line(6)
    data.maxMassG = 25
    data.maxVolumeMm3 = 20
    data.edges.pop()
    data.tasks.extend(
        [
            Pick(id="large", node=1, massG=1, volumeMm3=21),
            Pick(id="heavy", node=1, massG=26, volumeMm3=1),
            Pick(id="isolated", node=5, massG=1, volumeMm3=1),
        ]
    )
    result = picking(data.model_dump_json().encode())
    assert result.proposal and result.status == "PARTIAL"
    assert verify_picks(data, result.proposal) == (3, 2, 1200)
    assert [item.reason for item in result.proposal.omitted] == [
        "CAPACITY",
        "CAPACITY",
        "UNREACHABLE",
    ]
    result.proposal.omitted[0].reason = "UNREACHABLE"
    with pytest.raises(ValueError, match="unsupported"):
        verify_picks(data, result.proposal)


@pytest.mark.parametrize(
    "tamper",
    ["jump", "duplicate", "mass", "volume", "order", "distance", "total", "return"],
)
def test_invalid_walks(tamper: str) -> None:
    data = line()
    plan = picking(data.model_dump_json().encode()).proposal
    assert plan
    first = plan.tours[0]
    match tamper:
        case "jump":
            first.path.pop(1)
        case "duplicate":
            first.tasks.append("2")
        case "mass":
            first.massG -= 1
        case "volume":
            first.volumeMm3 += 1
        case "order":
            first.tasks = ["4", "1", "3", "2"]
        case "distance":
            first.distanceMm = 0
        case "total":
            plan.distanceMm += 1
        case "return":
            first.path.pop()
    with pytest.raises(ValueError):
        verify_picks(data, plan)


def test_rectangles_disallow_shortcuts() -> None:
    data = line()
    data.aisles[0].right = 300
    data.aisles.append(Aisle(x=400, z=0, right=600, front=1000))
    with pytest.raises(ValidationError, match="leaves its aisle"):
        picking(data.model_dump_json().encode())
    data = line()
    data.nodes[1].z = 200
    with pytest.raises(ValidationError, match="leaves its aisle"):
        picking(data.model_dump_json().encode())


def test_bounded_reference() -> None:
    data = line(650)
    data.tasks = [
        Pick(id=str(i), node=(37 * i) % 650, massG=10, volumeMm3=10) for i in range(128)
    ]
    data.maxMassG = data.maxVolumeMm3 = 160
    result = picking(data.model_dump_json().encode())
    assert result.baseline and result.proposal
    assert verify_picks(data, result.proposal) <= verify_picks(data, result.baseline)
    data.timeLimitMs = 1
    limited = picking(data.model_dump_json().encode())
    assert limited.termination == "TIME_LIMIT"
    assert limited.status in {"UNKNOWN", "FEASIBLE"}
