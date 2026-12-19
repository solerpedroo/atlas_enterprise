"""ALG-04 routing over the synthetic micro road graph."""

from pathlib import Path
from time import monotonic_ns

import pytest

from atlas_engine.road_matrix import RoadGraph, RoadMatrix
from atlas_engine.routing import RoutingProblem, Shipment, Stop, Vehicle, Window
from atlas_engine.routing_check import verify_plan
from atlas_engine.routing_solver import baseline, solve

MICRO = Path(__file__).resolve().parents[3] / "data/road-graph/micro.json"
GRAPH = RoadGraph.model_validate_json(MICRO.read_bytes())
ROADS = RoadMatrix(GRAPH)


def _window(a: int, b: int) -> Window:
    return Window(startS=a, endS=b)


def _stop(site: str, a: int, b: int, service: int = 60) -> Stop:
    return Stop(site=site, window=_window(a, b), serviceS=service)


def _vehicle(vid: str, driver: str, depot: str = "FAB-01") -> Vehicle:
    return Vehicle(
        id=vid,
        driverId=driver,
        depot=depot,
        shift=_window(0, 50_000),
        payloadG=2_000_000,
        volumeMm3=20_000_000_000,
        fixedCents=1000,
        kmCents=100,
        hourCents=100,
    )


def test_single_shipment_baseline() -> None:
    problem = RoutingProblem(
        vehicles=(_vehicle("V1", "D1"),),
        shipments=(
            Shipment(
                id="S1",
                pickup=_stop("FAB-01", 0, 40_000),
                dropoff=_stop("DEST-01", 0, 40_000),
                massG=1000,
                volumeMm3=1_000_000,
            ),
        ),
        timeLimitMs=5_000,
        seed=42,
    )
    plan = baseline(problem, ROADS, monotonic_ns() + 5_000_000_000)
    verify_plan(problem, ROADS, plan)
    assert not plan.unassigned
    assert len(plan.trips) == 1
    assert plan.trips[0].meters == 2 * 26600


def test_infeasible_without_path() -> None:
    isolated = RoadMatrix(GRAPH, frozenset({("J5", "PORT-01"), ("PORT-01", "J5")}))
    problem = RoutingProblem(
        vehicles=(_vehicle("V1", "D1"),),
        shipments=(
            Shipment(
                id="SEA",
                pickup=_stop("FAB-01", 0, 40_000),
                dropoff=_stop("PORT-01", 0, 40_000),
                massG=1000,
                volumeMm3=1_000_000,
            ),
        ),
        timeLimitMs=3_000,
    )
    plan = baseline(problem, isolated, monotonic_ns() + 3_000_000_000)
    assert plan.unassigned and plan.unassigned[0].shipmentId == "SEA"


def test_two_vehicles_unique_drivers() -> None:
    problem = RoutingProblem(
        vehicles=(
            _vehicle("V1", "D1", "FAB-01"),
            _vehicle("V2", "D2", "CD-01"),
        ),
        shipments=(
            Shipment(
                id="A",
                pickup=_stop("FAB-01", 0, 40_000),
                dropoff=_stop("DEST-01", 0, 40_000),
                massG=500,
                volumeMm3=500_000,
                eligibleVehicles=("V1",),
            ),
            Shipment(
                id="B",
                pickup=_stop("CD-01", 0, 40_000),
                dropoff=_stop("PORT-01", 0, 40_000),
                massG=500,
                volumeMm3=500_000,
                eligibleVehicles=("V2",),
            ),
        ),
        timeLimitMs=400,
        seed=7,
    )
    result = solve(problem, ROADS)
    assert result.solver is not None
    verify_plan(problem, ROADS, result.solver)
    assert not result.solver.unassigned
    assert result.baseline is not None
    verify_plan(problem, ROADS, result.baseline)
    drivers = {t.driverId for t in result.baseline.trips}
    assert len(drivers) == len(result.baseline.trips)
    assert result.status in {"FEASIBLE", "PARTIAL"}


def test_shift_after_day_one_open_trip_and_late_service() -> None:
    v = _vehicle("V", "D").model_copy(
        update={
            "shift": _window(90000, 130000),
            "unavailable": (_window(90000, 91000),),
            "returnToDepot": False,
        }
    )
    s = Shipment(
        id="A",
        pickup=_stop("FAB-01", 90000, 95000, 120),
        dropoff=_stop("DEST-01", 90000, 125000),
        massG=1000,
        volumeMm3=500,
    )
    problem = RoutingProblem(vehicles=(v,), shipments=(s,), timeLimitMs=350)
    result = solve(problem, ROADS)
    for plan in (result.baseline, result.solver):
        assert plan and len(plan.trips) == 1
        trip = plan.trips[0]
        assert (
            trip.departureS == 91000 and trip.serviceS == 180 and trip.meters == 26600
        )
        verify_plan(problem, ROADS, plan)
        with pytest.raises(ValueError, match="trip cost"):
            verify_plan(
                problem,
                ROADS,
                plan.model_copy(
                    update={"trips": (trip.model_copy(update={"costCents": 0}),)}
                ),
            )


def test_tight_hard_window_soft_lateness_and_omission() -> None:
    hard = Shipment(
        id="H",
        pickup=_stop("FAB-01", 0, 30),
        dropoff=_stop("DEST-01", 0, 35000),
        massG=1000,
        volumeMm3=1000,
    )
    soft = hard.model_copy(
        update={
            "id": "S",
            "pickup": hard.pickup.model_copy(update={"lateCentsPerS": 2}),
        }
    )
    giant = hard.model_copy(update={"id": "X", "massG": 9000000})
    problem = RoutingProblem(
        vehicles=(_vehicle("V", "D"),), shipments=(hard, soft, giant), timeLimitMs=350
    )
    result = solve(problem, ROADS)
    for plan in (result.baseline, result.solver):
        assert plan and plan.lateCents == 60
        assert {s.shipmentId: s.reason for s in plan.unassigned} == {
            "H": "TIME_WINDOW",
            "X": "CAPACITY",
        }
        verify_plan(problem, ROADS, plan)


def test_consolidation_beats_two_round_trips() -> None:
    problem = RoutingProblem(
        vehicles=(_vehicle("V", "D"),),
        shipments=tuple(
            Shipment(
                id=k,
                pickup=_stop("FAB-01", 0, 40000),
                dropoff=_stop("DEST-01", 0, 40000),
                massG=1000,
                volumeMm3=1000,
            )
            for k in "AB"
        ),
        timeLimitMs=500,
    )
    result = solve(problem, ROADS)
    assert result.baseline and result.solver and result.selected == "OR_TOOLS"
    assert result.baseline.trips[0].meters == 106400
    assert result.solver.trips[0].meters == 53200
    assert result.solver.costCents < result.baseline.costCents
    assert result.solver.trips[0].emptyMeters == 26600
    assert result.solver.trips[0].visits[1].loadG == 2000
    verify_plan(problem, ROADS, result.solver)


def test_later_departure_avoids_wait_outside_trip_limit() -> None:
    vehicle = _vehicle("V", "D").model_copy(update={"maxTripS": 9000})
    job = Shipment(
        id="A",
        pickup=_stop("FAB-01", 22000, 26000),
        dropoff=_stop("DEST-01", 22000, 39000),
        massG=500,
        volumeMm3=8000,
    )
    problem = RoutingProblem(vehicles=(vehicle,), shipments=(job,), timeLimitMs=300)
    proposal = solve(problem, ROADS)
    assert proposal.baseline and proposal.solver
    for plan in (proposal.baseline, proposal.solver):
        assert not plan.unassigned
        assert plan.trips[0].endS - plan.trips[0].departureS <= 9000
        verify_plan(problem, ROADS, plan)
    with pytest.raises(ValueError, match="duplicate vehicle or driver"):
        RoutingProblem(vehicles=(vehicle, _vehicle("OTHER", "D")), shipments=(job,))


@pytest.mark.parametrize("reverse", [True, False])
def test_equal_cost_preserves_the_only_van_for_the_heavy_order(reverse: bool) -> None:
    large = _vehicle("A", "D1").model_copy(
        update={"payloadG": 13_000, "volumeMm3": 12_000_000}
    )
    small = _vehicle("B", "D2").model_copy(
        update={"payloadG": 9_000, "volumeMm3": 8_000_000}
    )
    light = Shipment(
        id="L",
        pickup=_stop("FAB-01", 0, 3000, 120),
        dropoff=_stop("DEST-01", 0, 15000, 300),
        massG=9_000,
        volumeMm3=8_000_000,
        priority=5,
    )
    heavy = light.model_copy(
        update={"id": "H", "massG": 13_000, "volumeMm3": 12_000_000, "priority": 4}
    )
    problem = RoutingProblem(
        vehicles=(small, large) if reverse else (large, small),
        shipments=(heavy, light),
        timeLimitMs=500,
    )
    plan = baseline(problem, ROADS, monotonic_ns() + 1_000_000_000)
    verify_plan(problem, ROADS, plan)
    assert not plan.unassigned
    assert {t.vehicleId: t.visits[0].shipmentId for t in plan.trips} == {
        "A": "H",
        "B": "L",
    }
