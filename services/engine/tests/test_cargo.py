"""ALG-05 packing fixtures from the contract §4.2."""

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from atlas_engine.cargo import Box, CargoInput, Door, Item, Omission, Vehicle, Zone
from atlas_engine.cargo_check import verify_cargo
from atlas_engine.cargo_solver import solve


def _vehicle(**kw: object) -> Vehicle:
    base = dict(
        id="VAN-1",
        widthMm=2000,
        heightMm=1800,
        depthMm=3000,
        payloadG=1_000_000,
        temperature="AMBIENT",
    )
    base.update(kw)
    return Vehicle.model_validate(base)


def _item(id: str, **kw: object) -> Item:
    base = dict(
        id=id,
        widthMm=500,
        heightMm=500,
        depthMm=500,
        grossG=10_000,
        fragile=False,
        orientation="FREE",
        maxStackG=100_000,
        temperature="AMBIENT",
    )
    base.update(kw)
    return Item.model_validate(base)


def test_exact_fit_and_collision() -> None:
    data = CargoInput(
        vehicle=_vehicle(widthMm=1000, heightMm=1000, depthMm=1000, payloadG=20000),
        items=[
            _item("A", widthMm=1000, heightMm=1000, depthMm=500, orientation="FIXED"),
            _item("B", widthMm=1000, heightMm=1000, depthMm=500, orientation="FIXED"),
        ],
        requireAccess=False,
        timeLimitMs=2000,
    )
    result = solve(data)
    assert result.status == "FEASIBLE"
    assert len(result.proposal.placements) == 2
    assert not result.proposal.omitted
    verify = {p.id: p for p in result.proposal.placements}
    assert verify["A"].z != verify["B"].z or verify["A"].x != verify["B"].x


def test_mass_limit_and_temperature() -> None:
    heavy = solve(
        CargoInput(
            vehicle=_vehicle(payloadG=5000),
            items=[_item("H", grossG=6000)],
            requireAccess=False,
        )
    )
    assert heavy.proposal.omitted == [Omission(id="H", reason="MASS_LIMIT")]
    cold = solve(
        CargoInput(
            vehicle=_vehicle(temperature="CHILLED"),
            items=[_item("T", temperature="AMBIENT")],
            requireAccess=False,
        )
    )
    assert cold.proposal.omitted[0].reason == "TEMPERATURE"


def test_forbidden_rotation_and_fragile_stack() -> None:
    upright = solve(
        CargoInput(
            vehicle=_vehicle(widthMm=600, heightMm=400, depthMm=600),
            items=[
                _item(
                    "U",
                    widthMm=500,
                    heightMm=500,
                    depthMm=200,
                    orientation="UPRIGHT",
                )
            ],
            requireAccess=False,
        )
    )
    assert upright.proposal.omitted[0].reason in {
        "DIMENSIONS",
        "ORIENTATION",
        "NO_POSITION",
    }
    stacked = solve(
        CargoInput(
            vehicle=_vehicle(),
            items=[
                _item("BASE", maxStackG=0, fragile=True),
                _item("TOP", stop=2),
            ],
            requireAccess=False,
        )
    )
    # Fragile base cannot carry; TOP may still sit on the floor beside it.
    assert stacked.status in {"FEASIBLE", "PARTIAL"}


def test_obstacle_and_zone_limit() -> None:
    blocked = solve(
        CargoInput(
            vehicle=_vehicle(widthMm=1000, heightMm=1000, depthMm=1000),
            items=[_item("X", widthMm=800, heightMm=800, depthMm=800)],
            obstacles=[Box(x=0, y=0, z=0, widthMm=1000, heightMm=1000, depthMm=1000)],
            requireAccess=False,
        )
    )
    assert blocked.proposal.omitted[0].reason == "NO_POSITION"
    zoned = solve(
        CargoInput(
            vehicle=_vehicle(depthMm=2000, payloadG=50_000),
            items=[_item("Z", grossG=40_000, depthMm=1500)],
            zones=[
                Zone(endMm=1000, maxMassG=10_000),
                Zone(endMm=2000, maxMassG=50_000),
            ],
            requireAccess=False,
        )
    )
    assert zoned.proposal.zoneMassG == [0, 40000]
    assert zoned.proposal.placements[0].depthMm == 500
    fixed = solve(
        CargoInput(
            vehicle=_vehicle(depthMm=2000, payloadG=50000),
            items=[_item("Z", grossG=40000, depthMm=1500, orientation="FIXED")],
            zones=[Zone(endMm=1000, maxMassG=10000), Zone(endMm=2000, maxMassG=50000)],
        )
    )
    assert fixed.proposal.omitted[0].id == "Z"


def test_door_access_and_unload_order() -> None:
    data = CargoInput(
        vehicle=_vehicle(widthMm=2000, heightMm=1800, depthMm=2000),
        door=Door(x=0, widthMm=1000, heightMm=1000),
        items=[
            _item("NEAR", depthMm=400, stop=1),
            _item("FAR", depthMm=400, stop=2),
        ],
        requireAccess=True,
        timeLimitMs=3000,
    )
    result = solve(data)
    assert result.status == "FEASIBLE"
    # Door at z=0: the nearer unit is unloaded first.
    assert result.proposal.unloadOrder[0] == "NEAR"


def test_seed_reproducible_small_batch() -> None:
    items = [
        _item(
            f"I{i}", widthMm=300, heightMm=300, depthMm=300, grossG=5000, stop=1 + i % 3
        )
        for i in range(12)
    ]
    data = CargoInput(vehicle=_vehicle(), items=items, requireAccess=False, seed=42)
    a = solve(data)
    b = solve(data)
    assert a.model_dump() == b.model_dump()
    assert a.inputHash == b.inputHash
    assert a.status in {"FEASIBLE", "PARTIAL"}


def test_cumulative_mass_support_and_fragility() -> None:
    data = CargoInput(
        vehicle=_vehicle(widthMm=500, heightMm=1500, depthMm=500),
        items=[_item(k, orientation="FIXED") for k in "ABC"],
    )
    plan = solve(data).proposal
    assert [p.topLoadG for p in plan.placements] == [20000, 10000, 0]
    assert plan.unloadOrder == ["C", "B", "A"]
    for limit in (0, 10000):
        limited = data.model_copy(
            update={
                "items": [
                    _item("A", maxStackG=limit, fragile=not limit),
                    *data.items[1:],
                ]
            }
        )
        with pytest.raises(ValueError, match="stack capacity"):
            verify_cargo(limited, plan)
    with pytest.raises(ValueError, match="removed support"):
        verify_cargo(data, plan.model_copy(update={"unloadOrder": ["A", "B", "C"]}))
    for patch, error in [
        ({"y": 501}, "support"),
        ({"y": 499}, "collision"),
        ({"rotation": "ZYX"}, "orientation"),
    ]:
        a, b, c = plan.placements
        altered = plan.model_copy(
            update={"placements": [a, b.model_copy(update=patch), c]}
        )
        with pytest.raises(ValueError, match=error):
            verify_cargo(data, altered)


def test_swept_door_and_stop_precedence() -> None:
    data = CargoInput(
        vehicle=_vehicle(widthMm=1500, heightMm=500, depthMm=1000),
        door=Door(x=500, widthMm=500, heightMm=500),
        items=[_item("A"), _item("B")],
    )
    plan = solve(data).proposal
    assert [(p.x, p.z) for p in plan.placements] == [(500, 500), (500, 0)]
    with pytest.raises(ValueError, match="blocked unload"):
        verify_cargo(data, plan.model_copy(update={"unloadOrder": ["A", "B"]}))
    with pytest.raises(ValueError, match="delivery order"):
        verify_cargo(
            data.model_copy(update={"items": [_item("A"), _item("B", stop=2)]}), plan
        )
    with pytest.raises(ValueError, match="outside door"):
        verify_cargo(
            data.model_copy(update={"door": Door(x=0, widthMm=500, heightMm=500)}), plan
        )
    blocked = data.model_copy(
        update={
            "obstacles": [Box(x=500, y=0, z=0, widthMm=500, heightMm=500, depthMm=100)]
        }
    )
    with pytest.raises(ValueError, match="blocked loading path"):
        verify_cargo(blocked, plan)
    assert len(solve(blocked).proposal.omitted) == 2


def test_reference_200_and_conservative_timeout() -> None:
    data = CargoInput(
        vehicle=_vehicle(widthMm=2000, heightMm=2000, depthMm=4000),
        items=[
            _item(
                f"X{i:03}",
                widthMm=200,
                heightMm=200,
                depthMm=200,
                grossG=1000,
                stop=i % 4 + 1,
            )
            for i in range(200)
        ],
    )
    result = solve(data)
    assert result.status == "FEASIBLE"
    assert len(result.proposal.placements) == 200
    assert result.proposal.massG == 200000
    verify_cargo(data, result.proposal)
    short = data.model_copy(
        update={
            "timeLimitMs": 1,
            "zones": [
                Zone(endMm=2000, maxMassG=150000),
                Zone(endMm=4000, maxMassG=150000),
            ],
            "obstacles": [Box(x=0, y=0, z=0, widthMm=100, heightMm=100, depthMm=100)],
        }
    )
    result = solve(short)
    assert result.termination == "TIME_LIMIT"
    verify_cargo(short, result.proposal)
    assert result.status == "UNKNOWN"
    assert len(result.proposal.omitted) == 200


@settings(max_examples=40, deadline=None, derandomize=True)
@given(
    st.lists(
        st.tuples(
            st.integers(1, 9), st.integers(1, 9), st.integers(1, 9), st.integers(1, 4)
        ),
        min_size=1,
        max_size=12,
    )
)
def test_mixed_batches(values: list[tuple[int, int, int, int]]) -> None:
    data = CargoInput(
        vehicle=_vehicle(widthMm=1000, depthMm=1400, heightMm=900),
        items=[
            _item(
                str(i),
                widthMm=x * 100,
                heightMm=y * 100,
                depthMm=z * 100,
                stop=stop,
                priority=stop,
            )
            for i, (x, y, z, stop) in enumerate(values)
        ],
    )
    result = solve(data)
    for plan in (result.baseline, result.proposal):
        verify_cargo(data, plan)
    assert result.proposal.objective.key() <= result.baseline.objective.key()
