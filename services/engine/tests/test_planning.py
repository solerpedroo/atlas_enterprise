import json
from datetime import UTC, datetime
from hashlib import sha256
from uuid import uuid4

from hypothesis import given, settings
from hypothesis import strategies as st

from atlas_engine.material_events import MaterialInput
from atlas_engine.network_solver import (
    allocate_cpsat,
    allocate_greedy,
    verify_network_allocation,
)
from atlas_engine.planning import (
    PlanningBomEdge,
    PlanningDemand,
    PlanningLane,
    PlanningMachine,
    PlanningSnapshot,
    PlanningSupplierOffer,
    PlanningSupply,
)
from atlas_engine.planning_events import PlanningRequest, plan_integrated
from atlas_engine.planning_solver import (
    solve_integrated_plan,
    verify_integrated_alternative,
)


def _sample_snapshot() -> dict:
    return {
        "horizonDays": 10,
        "freezeDays": 0,
        "maxPasses": 3,
        "seed": 42,
        "timeLimitMs": 3000,
        "supplies": [
            {"site": "FAB-01", "sku": "COMP-A", "available": 10, "unitCostCents": 1000},
            {"site": "CD-SP", "sku": "KIT-A", "available": 2, "unitCostCents": 2500},
        ],
        "offers": [
            {
                "supplier": "FORN-01",
                "site": "FAB-01",
                "sku": "COMP-A",
                "leadDays": 1,
                "moq": 5,
                "multiple": 5,
                "capacity": 100,
                "unitCostCents": 1000,
            }
        ],
        "bom": [{"parentSku": "KIT-A", "componentSku": "COMP-A", "qtyPerUnit": 2}],
        "machines": [
            {
                "site": "FAB-01",
                "sku": "KIT-A",
                "minutesPerUnit": 30,
                "capacityMinutesPerDay": 240,
                "productionCostCents": 500,
                "unavailableDays": [],
            }
        ],
        "lanes": [
            {
                "id": "L-FAB-CD",
                "source": "FAB-01",
                "destination": "CD-SP",
                "mode": "ROAD",
                "transitDays": 1,
                "capacityUnitsPerDay": 8,
                "unitCostCents": 300,
                "blocked": False,
            },
            {
                "id": "L-FAB-PORT",
                "source": "FAB-01",
                "destination": "PORT-01",
                "mode": "ROAD",
                "transitDays": 1,
                "capacityUnitsPerDay": 8,
                "unitCostCents": 400,
                "blocked": False,
            },
        ],
        "demands": [
            {
                "orderId": "ORD-DOM-1",
                "site": "CD-SP",
                "sku": "KIT-A",
                "quantity": 10,
                "dueDay": 5,
                "priority": 5,
                "mode": "DOMESTIC",
                "frozen": False,
                "allowLate": True,
                "latenessPenaltyCents": 5000,
                "unmetPenaltyCents": 50000,
            },
            {
                "orderId": "ORD-EXP-1",
                "site": "PORT-01",
                "sku": "KIT-A",
                "quantity": 6,
                "dueDay": 6,
                "priority": 4,
                "mode": "EXPORT",
                "frozen": False,
                "allowLate": True,
                "latenessPenaltyCents": 5000,
                "unmetPenaltyCents": 50000,
            },
        ],
        "priorPlanOrderIds": [],
    }


def test_alg09_feasible_end_to_end_and_deterministic() -> None:
    raw = json.dumps(_sample_snapshot()).encode()
    r1 = solve_integrated_plan(raw)
    r2 = solve_integrated_plan(raw)
    assert r1.status == "FEASIBLE"
    assert r1.violations == []
    assert r1.selected in ("DECOMPOSED_CPSAT", "BASELINE_GREEDY")
    assert r1.proposal.score.lex_key() <= r1.baseline.score.lex_key()
    assert r1.proposal.score.fillRatePct == 100.0
    assert r1.proposal.score == r2.proposal.score
    assert r1.proposal.allocations == r2.proposal.allocations
    assert r1.inputHash == r2.inputHash


def test_alg03_cpsat_beats_or_matches_greedy_under_scarce_lane() -> None:
    snap = PlanningSnapshot(
        horizonDays=4,
        seed=42,
        supplies=[PlanningSupply(site="FAB-01", sku="KIT-A", available=10)],
        lanes=[
            PlanningLane(
                id="L-CHEAP",
                source="FAB-01",
                destination="CD-SP",
                mode="ROAD",
                transitDays=1,
                capacityUnitsPerDay=4,
                unitCostCents=100,
            ),
            PlanningLane(
                id="L-FAST",
                source="FAB-01",
                destination="CD-SP",
                mode="ROAD",
                transitDays=0,
                capacityUnitsPerDay=4,
                unitCostCents=500,
            ),
        ],
        demands=[
            PlanningDemand(
                orderId="D-URGENT",
                site="CD-SP",
                sku="KIT-A",
                quantity=4,
                dueDay=0,
                priority=5,
                latenessPenaltyCents=10000,
            ),
            PlanningDemand(
                orderId="D-LATER",
                site="CD-SP",
                sku="KIT-A",
                quantity=4,
                dueDay=2,
                priority=3,
                latenessPenaltyCents=10000,
            ),
        ],
    )
    supply = {("FAB-01", "KIT-A"): 10}
    ready = {("FAB-01", "KIT-A"): 0}
    greedy = allocate_greedy(snap, supply, ready, set())
    cpsat = allocate_cpsat(snap, supply, ready, set(), 2000)
    verify_network_allocation(snap, supply, greedy)
    verify_network_allocation(snap, supply, cpsat)
    # CP-SAT avoids lateness on D-URGENT using L-FAST (0 transit) and uses L-CHEAP for D-LATER
    cpsat_late = sum(a.lateDays for a in cpsat.allocations)
    greedy_late = sum(a.lateDays for a in greedy.allocations)
    assert cpsat_late <= greedy_late
    assert cpsat_late == 0


def test_alg09_infeasible_zero_supply_and_blocked_lanes() -> None:
    data = _sample_snapshot()
    data["supplies"] = []
    data["offers"] = []
    data["machines"] = []
    res = solve_integrated_plan(json.dumps(data).encode())
    assert res.status == "INFEASIBLE"
    assert res.selected is None
    assert res.reason == "NO_FEASIBLE_PLAN"
    assert len(res.proposal.unmet) == 2
    assert all(u.reasonCode == "NO_SUPPLY_OR_OFFER" for u in res.proposal.unmet)


def test_alg09_blocked_lane_diagnosis_and_replanning_freeze() -> None:
    data = _sample_snapshot()
    data["lanes"][1]["blocked"] = True
    data["freezeDays"] = 2
    data["demands"][0]["frozen"] = True
    data["priorPlanOrderIds"] = ["ORD-DOM-1"]
    res = solve_integrated_plan(json.dumps(data).encode())
    assert res.status == "FEASIBLE"
    assert res.violations == []
    dom = next(a for a in res.proposal.allocations if a.orderId == "ORD-DOM-1")
    exp = next(a for a in res.proposal.allocations if a.orderId == "ORD-EXP-1")
    assert dom.allocated == 10
    assert dom.frozenPreserved is True
    assert exp.unmet == 6
    assert any(
        u.orderId == "ORD-EXP-1" and u.reasonCode == "LANE_CAPACITY_OR_BLOCKED"
        for u in res.proposal.unmet
    )
    assert any("congelado" in e.lower() for e in res.proposal.explanations)


def test_independent_verifier_catches_corrupted_plan() -> None:
    raw = json.dumps(_sample_snapshot()).encode()
    snap = PlanningSnapshot.model_validate_json(raw)
    res = solve_integrated_plan(raw)
    corrupted = res.proposal.model_copy(
        update={
            "score": res.proposal.score.model_copy(
                update={"totalOperationalCostCents": 999999999}
            )
        }
    )
    violations = verify_integrated_alternative(snap, corrupted)
    assert any("score mismatch" in v for v in violations)


def test_planning_event_roundtrip() -> None:
    raw = json.dumps(_sample_snapshot())
    req = PlanningRequest(
        eventId=uuid4(),
        type="PlanningRequested",
        schemaVersion=1,
        aggregateVersion=1,
        tenantId=uuid4(),
        aggregateId=uuid4(),
        occurredAt=datetime.now(UTC),
        correlationId=uuid4(),
        causationId=uuid4(),
        payload=MaterialInput(snapshot=raw, inputHash=sha256(raw.encode()).hexdigest()),
    )
    resp = plan_integrated(req)
    assert resp.type == "PlanningCalculated"
    assert resp.payload.status == "FEASIBLE"
    assert resp.causationId == req.eventId


@settings(max_examples=20, deadline=None)
@given(
    stock=st.integers(min_value=0, max_value=20),
    cap=st.integers(min_value=1, max_value=10),
    dem1=st.integers(min_value=1, max_value=12),
    dem2=st.integers(min_value=1, max_value=12),
)
def test_alg03_property_conservation_and_monotonic_baseline(
    stock: int, cap: int, dem1: int, dem2: int
) -> None:
    snap = PlanningSnapshot(
        horizonDays=5,
        seed=42,
        supplies=[PlanningSupply(site="S1", sku="SKU1", available=stock)],
        lanes=[
            PlanningLane(
                id="L1",
                source="S1",
                destination="S2",
                mode="ROAD",
                transitDays=1,
                capacityUnitsPerDay=cap,
                unitCostCents=200,
            )
        ],
        demands=[
            PlanningDemand(
                orderId="O1", site="S1", sku="SKU1", quantity=dem1, dueDay=3, priority=5
            ),
            PlanningDemand(
                orderId="O2", site="S2", sku="SKU1", quantity=dem2, dueDay=4, priority=3
            ),
        ],
        bom=[PlanningBomEdge(parentSku="P", componentSku="C", qtyPerUnit=1)],
        machines=[
            PlanningMachine(
                site="S1", sku="P", minutesPerUnit=10, capacityMinutesPerDay=100
            )
        ],
        offers=[
            PlanningSupplierOffer(
                supplier="SUP",
                site="S1",
                sku="C",
                leadDays=1,
                moq=1,
                multiple=1,
                capacity=10,
                unitCostCents=100,
            )
        ],
    )
    res = solve_integrated_plan(snap.model_dump_json().encode())
    assert res.violations == []
    if res.status == "FEASIBLE":
        assert res.proposal.score.lex_key() <= res.baseline.score.lex_key()
    total_alloc = sum(a.allocated for a in res.proposal.allocations)
    assert total_alloc <= stock
