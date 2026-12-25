from datetime import UTC, datetime
from hashlib import sha256
from uuid import uuid4

import pytest

from atlas_engine.material_events import MaterialInput
from atlas_engine.simulation import SimScenarioCode, SimSnapshot
from atlas_engine.simulation_engine import (
    preset_intervention,
    run_simulation,
    verify_simulation_result,
)
from atlas_engine.simulation_events import SimulationRequest, simulate_scenario


@pytest.mark.parametrize(
    "code", ["S00", "S01", "S02", "S03", "S04", "S05", "S06", "S07", "S08", "S09"]
)
def test_all_catalog_scenarios_deterministic_and_verified(
    code: SimScenarioCode,
) -> None:
    snap = SimSnapshot(
        scenarioCode=code,
        horizonHours=168,
        seed=42,
        replicas=2,
        ordersPerHour=1,
        baseStockUnits=100,
        intervention=preset_intervention(code),
    )
    raw = snap.model_dump_json().encode()
    r1 = run_simulation(raw)
    r2 = run_simulation(raw)
    assert r1.normalizedEventHash == r2.normalizedEventHash
    assert r1.kpis == r2.kpis
    assert r1.replicaStats == r2.replicaStats
    assert verify_simulation_result(snap, r1) == []
    if code == "S09":
        assert r1.status == "INFEASIBLE"
        assert r1.proposal is None
        assert len(r1.reasonCodes) > 0
    else:
        assert r1.status == "FEASIBLE"
        assert r1.proposal is not None
        assert r1.proposal.requiresHumanApproval is True


def test_causality_interventions_never_before_scheduled_time() -> None:
    snap = SimSnapshot(
        scenarioCode="S02",
        horizonHours=72,
        seed=42,
        intervention=preset_intervention("S02"),
    )
    res = run_simulation(snap.model_dump_json().encode())
    outages = [e for e in res.events if e.kind == "MACHINE_OUTAGE_STARTED"]
    assert len(outages) == 1
    assert outages[0].simTimeHours == pytest.approx(24.0, abs=1e-4)

    snap3 = SimSnapshot(
        scenarioCode="S03",
        horizonHours=72,
        seed=42,
        intervention=preset_intervention("S03"),
    )
    res3 = run_simulation(snap3.model_dump_json().encode())
    veh = [e for e in res3.events if e.kind == "VEHICLE_UNAVAILABLE"]
    assert len(veh) == 1
    assert veh[0].simTimeHours == pytest.approx(4.0, abs=1e-4)


def test_s08_combined_degrades_or_impacts_vs_baseline_and_replicas_report_percentiles() -> (
    None
):
    base = run_simulation(
        SimSnapshot(
            scenarioCode="S00",
            horizonHours=168,
            seed=42,
            replicas=10,
            ordersPerHour=2,
            baseStockUnits=60,
            intervention=preset_intervention("S00"),
        )
        .model_dump_json()
        .encode()
    )
    comb = run_simulation(
        SimSnapshot(
            scenarioCode="S08",
            horizonHours=168,
            seed=42,
            replicas=10,
            ordersPerHour=2,
            baseStockUnits=60,
            intervention=preset_intervention("S08"),
        )
        .model_dump_json()
        .encode()
    )
    assert len(base.replicaStats.seeds) == 10
    assert base.replicaStats.seeds == comb.replicaStats.seeds
    assert len(comb.kpis.cascadingImpacts) >= 3
    assert comb.kpis.unmetUnits >= base.kpis.unmetUnits


def test_perf05_ten_thousand_events_under_budget() -> None:
    snap = SimSnapshot(
        scenarioCode="S00",
        horizonHours=168,
        seed=42,
        replicas=1,
        ordersPerHour=25,
        baseStockUnits=20000,
        machineCount=16,
        cdStagingSlots=24,
        vehicleCount=24,
        portBerthCount=8,
    )
    res = run_simulation(snap.model_dump_json().encode())
    assert res.eventCount >= 10_000
    assert res.durationMs <= 60_000
    assert verify_simulation_result(snap, res) == []


def test_simulation_event_roundtrip() -> None:
    raw = SimSnapshot(scenarioCode="S00", horizonHours=24, seed=42).model_dump_json()
    req = SimulationRequest(
        eventId=uuid4(),
        type="SimulationRequested",
        schemaVersion=1,
        aggregateVersion=1,
        tenantId=uuid4(),
        aggregateId=uuid4(),
        occurredAt=datetime.now(UTC),
        correlationId=uuid4(),
        causationId=uuid4(),
        payload=MaterialInput(snapshot=raw, inputHash=sha256(raw.encode()).hexdigest()),
    )
    resp = simulate_scenario(req)
    assert resp.type == "SimulationCalculated"
    assert resp.payload.status == "FEASIBLE"
    assert resp.causationId == req.eventId
