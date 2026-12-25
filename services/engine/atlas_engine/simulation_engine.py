"""ALG-08: SimPy discrete-event supply-chain simulator with per-component RNG, checkpoints, S00-S09, and independent verifier."""

from __future__ import annotations

import json
import math
import random
from collections.abc import Generator
from dataclasses import dataclass
from hashlib import sha256
from time import monotonic_ns
from typing import Literal

import simpy

from .simulation import (
    SimCheckpoint,
    SimEvent,
    SimIntervention,
    SimKpiSummary,
    SimProposalSuggestion,
    SimReplicaStats,
    SimResult,
    SimScenarioCode,
    SimSnapshot,
)

ASSUMPTIONS = [
    "Modelo discreto SimPy com tempos de viagem determinísticos + variação limitada por stream de seed dedicado.",
    "Consumo de estoque, capacidade de máquinas, staging de CD, frota e berços portuários modelados por recursos SimPy sem física industrial/naval contínua.",
    "Simulação opera estritamente sobre snapshot congelado e nunca grava em tabelas operacionais.",
]


def preset_intervention(code: SimScenarioCode) -> SimIntervention:
    if code == "S01":
        return SimIntervention(supplierDelayHours=48)
    if code == "S02":
        return SimIntervention(machineOutageStartHour=24, machineOutageDurationHours=8)
    if code == "S03":
        return SimIntervention(vehicleUnavailableCount=1, vehicleUnavailableAtHour=4)
    if code == "S04":
        return SimIntervention(demandMultiplierPct=140)
    if code == "S05":
        return SimIntervention(cdStagingCapacityPct=70)
    if code == "S06":
        return SimIntervention(berthDelayHours=12)
    if code == "S07":
        return SimIntervention(blockedRoadLane=True)
    if code == "S08":
        return SimIntervention(
            supplierDelayHours=48,
            machineOutageStartHour=24,
            machineOutageDurationHours=8,
            vehicleUnavailableCount=1,
            vehicleUnavailableAtHour=4,
        )
    if code == "S09":
        return SimIntervention(infeasibleZeroSupply=True)
    return SimIntervention()


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = (len(ordered) - 1) * (pct / 100.0)
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return ordered[lo]
    return ordered[lo] + (ordered[hi] - ordered[lo]) * (idx - lo)


@dataclass
class _ReplicaRun:
    events: list[SimEvent]
    event_count: int
    events_truncated: bool
    normalized_hash: str
    checkpoints: list[SimCheckpoint]
    kpis: SimKpiSummary
    status: Literal["FEASIBLE", "INFEASIBLE"]
    reason_codes: list[str]


def _run_single_replica(
    snap: SimSnapshot, replica_seed: int, collect_events: bool
) -> _ReplicaRun:
    iv = snap.intervention
    # S09 / explicitly infeasible configuration
    if iv.infeasibleZeroSupply or (snap.machineCount == 0 and snap.baseStockUnits == 0):
        ev = SimEvent(
            seq=1,
            simTimeHours=0.0,
            entity="SYSTEM",
            source="INTERVENTION",
            kind="SCENARIO_INFEASIBLE",
            site="FAB-01",
            payload={"reason": "NO_CAPACITY_OR_SUPPLY"},
        )
        hasher = sha256()
        hasher.update(
            json.dumps(ev.model_dump(mode="json"), sort_keys=True).encode("utf-8")
        )
        cp = SimCheckpoint(
            simTimeHours=0.0,
            lastSeq=1,
            stateHash=sha256(b"INFEASIBLE:0").hexdigest()[:16],
            inventoryUnits=0,
            ordersCreated=1,
            ordersDelivered=0,
            ordersUnmet=1,
            factoryQueue=0,
            cdQueue=0,
            portQueue=0,
            vehiclesBusy=0,
            cumulativeCostCents=0,
            activeAlerts=["NO_CAPACITY_OR_SUPPLY"],
        )
        kpi = SimKpiSummary(
            otifPct=0.0,
            fillRatePct=0.0,
            avgLeadTimeHours=0.0,
            p95LeadTimeHours=0.0,
            throughputUnits=0,
            factoryUtilPct=0.0,
            cdQueueMax=0,
            portDwellAvgHours=0.0,
            finalStockUnits=0,
            unmetUnits=snap.initialOrderBatchQty,
            totalCostCents=0,
            cascadingImpacts=[
                "Cenário deliberadamente inviável: sem saldo nem capacidade produtiva"
            ],
        )
        return _ReplicaRun(
            events=[ev] if collect_events else [],
            event_count=1,
            events_truncated=False,
            normalized_hash=hasher.hexdigest(),
            checkpoints=[cp],
            kpis=kpi,
            status="INFEASIBLE",
            reason_codes=["NO_CAPACITY_OR_SUPPLY", "ZERO_BASE_STOCK"],
        )

    # Separate per-component RNG streams (ADR 006)
    rng_demand = random.Random(replica_seed ^ 0x1111)
    rng_factory = random.Random(replica_seed ^ 0x2222)
    rng_transport = random.Random(replica_seed ^ 0x3333)
    rng_port = random.Random(replica_seed ^ 0x4444)

    env = simpy.Environment()
    effective_staging = max(1, (snap.cdStagingSlots * iv.cdStagingCapacityPct) // 100)
    machines = simpy.Resource(env, capacity=max(1, snap.machineCount))
    cd_staging = simpy.Resource(env, capacity=effective_staging)
    vehicles = simpy.Resource(env, capacity=max(1, snap.vehicleCount))
    berths = simpy.Resource(env, capacity=max(1, snap.portBerthCount))

    # Mutable state tracked causally inside SimPy
    inventory = snap.baseStockUnits
    orders_created = 0
    orders_delivered = 0
    orders_unmet = 0
    units_ordered = 0
    units_delivered = 0
    units_unmet = 0
    on_time_orders = 0
    cumulative_cost = 0
    machine_busy_hours = 0.0
    cd_queue_max = 0
    port_dwell_samples: list[float] = []
    lead_time_samples: list[float] = []
    active_alerts: list[str] = []
    cascading: list[str] = []

    seq = 0
    hasher = sha256()
    stored_events: list[SimEvent] = []
    truncated = False
    checkpoints: list[SimCheckpoint] = []

    def emit(
        entity: str,
        source: Literal[
            "DEMAND",
            "SUPPLY",
            "FACTORY",
            "WAREHOUSE",
            "TRANSPORT",
            "PORT",
            "INTERVENTION",
        ],
        kind: str,
        site: str,
        payload: dict[str, int | float | str | bool],
    ) -> None:
        nonlocal seq, truncated
        seq += 1
        t = round(float(env.now), 4)
        ev = SimEvent(
            seq=seq,
            simTimeHours=t,
            entity=entity,
            source=source,
            kind=kind,
            site=site,
            payload=payload,
        )
        line = f"{seq}|{t:.4f}|{entity}|{source}|{kind}|{site}|{json.dumps(payload, sort_keys=True)}\n"
        hasher.update(line.encode("utf-8"))
        if collect_events:
            if len(stored_events) < snap.maxStoredEvents:
                stored_events.append(ev)
            else:
                truncated = True

    def record_checkpoint() -> None:
        t = round(float(env.now), 4)
        state_str = (
            f"{t:.4f}|{seq}|{inventory}|{orders_created}|{orders_delivered}|"
            f"{orders_unmet}|{len(machines.queue)}|{len(cd_staging.queue)}|"
            f"{len(berths.queue)}|{vehicles.count}|{cumulative_cost}"
        )
        checkpoints.append(
            SimCheckpoint(
                simTimeHours=t,
                lastSeq=seq,
                stateHash=sha256(state_str.encode("utf-8")).hexdigest()[:16],
                inventoryUnits=max(0, inventory),
                ordersCreated=orders_created,
                ordersDelivered=orders_delivered,
                ordersUnmet=orders_unmet,
                factoryQueue=len(machines.queue),
                cdQueue=len(cd_staging.queue),
                portQueue=len(berths.queue),
                vehiclesBusy=vehicles.count,
                cumulativeCostCents=cumulative_cost,
                activeAlerts=list(active_alerts),
            )
        )

    def replenishment_process() -> Generator[simpy.Event, None, None]:
        nonlocal inventory, cumulative_cost
        # Periodic replenishment every 24h; S01 delays first arrival by supplierDelayHours
        first_delay = float(iv.supplierDelayHours)
        if first_delay > 0:
            emit(
                "FORN-01",
                "INTERVENTION",
                "SUPPLIER_DELAY_REGISTERED",
                "FAB-01",
                {"delayHours": iv.supplierDelayHours},
            )
            active_alerts.append(f"SUPPLIER_DELAY_{iv.supplierDelayHours}H")
            cascading.append(
                f"Fornecedor atrasado {iv.supplierDelayHours}h elevou risco de ruptura inicial"
            )
        day = 0
        while env.now < snap.horizonHours:
            wait_h = (24.0 + first_delay) if day == 0 else 24.0
            yield env.timeout(wait_h)
            if env.now > snap.horizonHours:
                break
            qty = max(20, snap.initialOrderBatchQty * snap.ordersPerHour * 12)
            inventory += qty
            cumulative_cost += qty * snap.unitMaterialCostCents
            emit(
                f"SUP-LOT-{day + 1}",
                "SUPPLY",
                "REPLENISHMENT_ARRIVED",
                "FAB-01",
                {"quantity": qty, "inventoryAfter": inventory},
            )
            if (
                day == 0
                and first_delay > 0
                and f"SUPPLIER_DELAY_{iv.supplierDelayHours}H" in active_alerts
            ):
                active_alerts.remove(f"SUPPLIER_DELAY_{iv.supplierDelayHours}H")
            day += 1

    def machine_outage_process() -> Generator[simpy.Event, None, None]:
        if iv.machineOutageStartHour is None or iv.machineOutageDurationHours <= 0:
            return
        yield env.timeout(float(iv.machineOutageStartHour))
        if env.now >= snap.horizonHours:
            return
        emit(
            "MAQ-01",
            "INTERVENTION",
            "MACHINE_OUTAGE_STARTED",
            "FAB-01",
            {"durationHours": iv.machineOutageDurationHours},
        )
        active_alerts.append("MACHINE_OUTAGE")
        cascading.append(
            f"Parada de máquina às {iv.machineOutageStartHour}h por {iv.machineOutageDurationHours}h gerou fila fabril"
        )
        with machines.request() as req:
            yield req
            yield env.timeout(float(iv.machineOutageDurationHours))
        if "MACHINE_OUTAGE" in active_alerts:
            active_alerts.remove("MACHINE_OUTAGE")
        emit(
            "MAQ-01",
            "INTERVENTION",
            "MACHINE_OUTAGE_ENDED",
            "FAB-01",
            {"recoveredAtHour": round(float(env.now), 2)},
        )

    def vehicle_outage_process() -> Generator[simpy.Event, None, None]:
        if iv.vehicleUnavailableCount <= 0 or snap.vehicleCount <= 0:
            return
        yield env.timeout(float(iv.vehicleUnavailableAtHour))
        if env.now >= snap.horizonHours:
            return
        hold_n = min(iv.vehicleUnavailableCount, max(1, snap.vehicleCount - 1))
        emit(
            "FLEET-01",
            "INTERVENTION",
            "VEHICLE_UNAVAILABLE",
            "CD-SP",
            {"count": hold_n},
        )
        active_alerts.append("VEHICLE_UNAVAILABLE")
        cascading.append(
            f"{hold_n} veículo(s) indisponível(is) às {iv.vehicleUnavailableAtHour}h reatribuíram carga sem duplicação"
        )
        reqs = [vehicles.request() for _ in range(hold_n)]
        for r in reqs:
            yield r
        yield env.timeout(max(0.0, snap.horizonHours - env.now))
        for r in reqs:
            vehicles.release(r)

    def order_lifecycle(
        order_idx: int, qty: int, is_export: bool, due_hour: float
    ) -> Generator[simpy.Event, None, None]:
        nonlocal inventory, orders_delivered, orders_unmet, units_delivered, units_unmet
        nonlocal on_time_orders, cumulative_cost, machine_busy_hours, cd_queue_max
        oid = f"SIM-ORD-{order_idx:05d}"
        created_at = float(env.now)
        emit(
            oid,
            "DEMAND",
            "ORDER_CREATED",
            "CD-SP" if not is_export else "PORT-01",
            {"quantity": qty, "export": is_export, "dueHour": round(due_hour, 2)},
        )

        # 1. Factory production if stock is low or needs conversion
        if inventory < qty:
            # Wait briefly for replenishment if within horizon, otherwise mark unmet
            if iv.supplierDelayHours > 0 and env.now + 6.0 < snap.horizonHours:
                yield env.timeout(min(6.0, snap.horizonHours - env.now))
            if inventory < qty:
                orders_unmet += 1
                units_unmet += qty
                emit(
                    oid,
                    "FACTORY",
                    "ORDER_STOCKOUT",
                    "FAB-01",
                    {"shortage": qty, "available": inventory},
                )
                return

        inventory -= qty
        with machines.request() as m_req:
            yield m_req
            proc_h = max(0.2, 0.35 * qty + rng_factory.uniform(0.0, 0.15))
            if env.now + proc_h > snap.horizonHours:
                orders_unmet += 1
                units_unmet += qty
                inventory += qty
                return
            yield env.timeout(proc_h)
            machine_busy_hours += proc_h
            cumulative_cost += qty * snap.unitConversionCostCents
        emit(
            oid,
            "FACTORY",
            "PRODUCTION_COMPLETED",
            "FAB-01",
            {"quantity": qty},
        )

        # 2. Warehouse CD staging
        with cd_staging.request() as cd_req:
            if len(cd_staging.queue) > cd_queue_max:
                cd_queue_max = len(cd_staging.queue)
            yield cd_req
            stage_h = 0.25 + (0.15 if iv.cdStagingCapacityPct < 100 else 0.0)
            yield env.timeout(stage_h)
        emit(oid, "WAREHOUSE", "STAGING_COMPLETED", "CD-SP", {"quantity": qty})

        # 3. Road transport (S07 blocked road lane adds detour or marks unmet if beyond horizon)
        detour_mult = 1.8 if iv.blockedRoadLane else 1.0
        detour_cost_mult = 2 if iv.blockedRoadLane else 1
        with vehicles.request() as v_req:
            yield v_req
            drive_h = snap.roadTransitHours * detour_mult + rng_transport.uniform(
                0.0, 0.5
            )
            if env.now + drive_h > snap.horizonHours:
                orders_unmet += 1
                units_unmet += qty
                emit(
                    oid,
                    "TRANSPORT",
                    "TRANSIT_EXCEEDED_HORIZON",
                    "CD-SP",
                    {"blockedLane": iv.blockedRoadLane},
                )
                return
            yield env.timeout(drive_h)
            cumulative_cost += qty * snap.unitTransportCostCents * detour_cost_mult
        emit(
            oid,
            "TRANSPORT",
            "ROAD_ARRIVED",
            "PORT-01" if is_export else "DEST-01",
            {"detour": iv.blockedRoadLane, "hours": round(drive_h, 2)},
        )

        # 4. Port & Maritime leg for export orders (S06 berth delay)
        if is_export:
            port_in = float(env.now)
            with berths.request() as b_req:
                yield b_req
                berth_h = 1.5 + float(iv.berthDelayHours) + rng_port.uniform(0.0, 0.5)
                if env.now + berth_h + snap.seaTransitHours > snap.horizonHours:
                    orders_unmet += 1
                    units_unmet += qty
                    emit(
                        oid,
                        "PORT",
                        "VESSEL_WINDOW_MISSED",
                        "PORT-01",
                        {"berthDelayHours": iv.berthDelayHours},
                    )
                    return
                yield env.timeout(berth_h)
                cumulative_cost += snap.portHandlingCents
            dwell = float(env.now) - port_in
            port_dwell_samples.append(dwell)
            emit(
                oid,
                "PORT",
                "VESSEL_LOADED",
                "PORT-01",
                {"dwellHours": round(dwell, 2)},
            )
            yield env.timeout(snap.seaTransitHours)

        lead_h = float(env.now) - created_at
        lead_time_samples.append(lead_h)
        orders_delivered += 1
        units_delivered += qty
        if env.now <= due_hour:
            on_time_orders += 1
        emit(
            oid,
            "PORT" if is_export else "TRANSPORT",
            "ORDER_DELIVERED",
            "PORT-02" if is_export else "DEST-01",
            {
                "quantity": qty,
                "leadHours": round(lead_h, 2),
                "onTime": env.now <= due_hour,
            },
        )

    def demand_generator() -> Generator[simpy.Event, None, None]:
        nonlocal orders_created, units_ordered
        if iv.blockedRoadLane:
            emit(
                "LANE-ROAD-01",
                "INTERVENTION",
                "ROAD_LANE_BLOCKED",
                "CD-SP",
                {"detourMultiplier": 1.8},
            )
            active_alerts.append("ROAD_LANE_BLOCKED")
            cascading.append(
                "Lane rodoviária bloqueada exigiu rota alternativa com custo 2x e +80% de trânsito"
            )
        if iv.berthDelayHours > 0:
            emit(
                "BERTH-01",
                "INTERVENTION",
                "BERTH_DELAY_ACTIVE",
                "PORT-01",
                {"delayHours": iv.berthDelayHours},
            )
            active_alerts.append(f"BERTH_DELAY_{iv.berthDelayHours}H")
            cascading.append(
                f"Atraso de berço de {iv.berthDelayHours}h elevou dwell portuário e risco de perda de janela"
            )
        if iv.cdStagingCapacityPct < 100:
            emit(
                "CD-SP",
                "INTERVENTION",
                "CD_STAGING_REDUCED",
                "CD-SP",
                {"capacityPct": iv.cdStagingCapacityPct, "slots": effective_staging},
            )
            active_alerts.append("CD_STAGING_REDUCED")
            cascading.append(
                f"Capacidade de staging do CD reduzida para {iv.cdStagingCapacityPct}% ({effective_staging} posições)"
            )
        if iv.demandMultiplierPct > 100:
            emit(
                "MARKET",
                "INTERVENTION",
                "DEMAND_SURGE",
                "CD-SP",
                {"multiplierPct": iv.demandMultiplierPct},
            )
            active_alerts.append("DEMAND_SURGE")
            cascading.append(
                f"Demanda elevada para {iv.demandMultiplierPct}% aumentou fila e backlog"
            )

        base_rate = snap.ordersPerHour * (iv.demandMultiplierPct / 100.0)
        interval = max(0.01, 1.0 / max(0.1, base_rate))
        idx = 0
        while env.now < snap.horizonHours - 2.0:
            idx += 1
            orders_created += 1
            qty = snap.initialOrderBatchQty
            units_ordered += qty
            is_export = idx % 3 == 0
            due_h = float(env.now) + (
                snap.roadTransitHours + snap.seaTransitHours + 12.0
                if is_export
                else snap.roadTransitHours + 8.0
            )
            env.process(order_lifecycle(idx, qty, is_export, due_h))
            jitter = rng_demand.uniform(0.85, 1.15)
            yield env.timeout(interval * jitter)

    def checkpoint_ticker() -> Generator[simpy.Event, None, None]:
        record_checkpoint()
        while env.now < snap.horizonHours:
            step = min(float(snap.checkpointIntervalHours), snap.horizonHours - env.now)
            if step <= 0:
                break
            yield env.timeout(step)
            record_checkpoint()

    env.process(checkpoint_ticker())
    env.process(replenishment_process())
    env.process(machine_outage_process())
    env.process(vehicle_outage_process())
    env.process(demand_generator())
    env.run(until=float(snap.horizonHours))
    if not checkpoints or checkpoints[-1].simTimeHours < float(snap.horizonHours):
        record_checkpoint()

    otif_pct = (
        round((on_time_orders * 100.0) / orders_created, 2)
        if orders_created > 0
        else 100.0
    )
    fill_pct = (
        round((units_delivered * 100.0) / units_ordered, 2)
        if units_ordered > 0
        else 100.0
    )
    avg_lt = (
        round(sum(lead_time_samples) / len(lead_time_samples), 2)
        if lead_time_samples
        else 0.0
    )
    p95_lt = round(_percentile(lead_time_samples, 95.0), 2)
    cap_hours = max(1.0, snap.horizonHours * max(1, snap.machineCount))
    util_pct = round(min(100.0, (machine_busy_hours * 100.0) / cap_hours), 2)
    dwell_avg = (
        round(sum(port_dwell_samples) / len(port_dwell_samples), 2)
        if port_dwell_samples
        else 0.0
    )

    kpi = SimKpiSummary(
        otifPct=otif_pct,
        fillRatePct=fill_pct,
        avgLeadTimeHours=avg_lt,
        p95LeadTimeHours=p95_lt,
        throughputUnits=units_delivered,
        factoryUtilPct=util_pct,
        cdQueueMax=cd_queue_max,
        portDwellAvgHours=dwell_avg,
        finalStockUnits=max(0, inventory),
        unmetUnits=units_unmet,
        totalCostCents=cumulative_cost,
        cascadingImpacts=cascading,
    )
    return _ReplicaRun(
        events=stored_events,
        event_count=seq,
        events_truncated=truncated,
        normalized_hash=hasher.hexdigest(),
        checkpoints=checkpoints,
        kpis=kpi,
        status="FEASIBLE",
        reason_codes=[],
    )


def verify_simulation_result(snap: SimSnapshot, res: SimResult) -> list[str]:
    """Independent verifier: monotonic seq & time, intervention causality, bounds, and infeasible semantics."""
    violations: list[str] = []
    if res.algorithmId != "ALG-08" or res.version != 1:
        violations.append("invalid algorithm header")
    prev_seq = 0
    prev_t = -1.0
    for ev in res.events:
        if ev.seq <= prev_seq:
            violations.append(f"non-monotonic seq {ev.seq} <= {prev_seq}")
        if ev.simTimeHours < prev_t:
            violations.append(f"non-monotonic simTime {ev.simTimeHours} < {prev_t}")
        if ev.simTimeHours < 0.0 or ev.simTimeHours > float(snap.horizonHours) + 1e-6:
            violations.append(f"event outside horizon {ev.simTimeHours}")
        if (
            ev.kind == "MACHINE_OUTAGE_STARTED"
            and snap.intervention.machineOutageStartHour is not None
            and ev.simTimeHours + 1e-6 < float(snap.intervention.machineOutageStartHour)
        ):
            violations.append("machine outage emitted before scheduled logical time")
        if ev.kind == "VEHICLE_UNAVAILABLE" and ev.simTimeHours + 1e-6 < float(
            snap.intervention.vehicleUnavailableAtHour
        ):
            violations.append("vehicle outage emitted before scheduled logical time")
        prev_seq = ev.seq
        prev_t = ev.simTimeHours

    if not res.checkpoints:
        violations.append("missing checkpoints")
    else:
        last_cp_t = -1.0
        for cp in res.checkpoints:
            if cp.simTimeHours < last_cp_t:
                violations.append("non-monotonic checkpoint time")
            if cp.ordersDelivered + cp.ordersUnmet > cp.ordersCreated:
                violations.append("delivered + unmet exceeds created orders")
            last_cp_t = cp.simTimeHours

    if res.status == "INFEASIBLE":
        if not res.reasonCodes:
            violations.append("infeasible missing reasonCodes")
        if res.proposal is not None:
            violations.append("infeasible must not produce applicable proposal")
    return violations


def run_simulation(source: bytes) -> SimResult:
    started = monotonic_ns()
    if len(source) > 1_000_000:
        raise ValueError("oversize simulation snapshot")
    snap = SimSnapshot.model_validate_json(source)
    digest = sha256(source).hexdigest()

    seeds = [snap.seed + i for i in range(snap.replicas)]
    primary = _run_single_replica(snap, seeds[0], collect_events=True)
    otifs = [primary.kpis.otifPct]
    costs = [float(primary.kpis.totalCostCents)]
    unmets = [float(primary.kpis.unmetUnits)]

    for extra_seed in seeds[1:]:
        rep = _run_single_replica(snap, extra_seed, collect_events=False)
        otifs.append(rep.kpis.otifPct)
        costs.append(float(rep.kpis.totalCostCents))
        unmets.append(float(rep.kpis.unmetUnits))

    stats = SimReplicaStats(
        replicas=snap.replicas,
        seeds=seeds,
        otifMean=round(sum(otifs) / len(otifs), 2),
        otifP10=round(_percentile(otifs, 10.0), 2),
        otifP50=round(_percentile(otifs, 50.0), 2),
        otifP90=round(_percentile(otifs, 90.0), 2),
        costMeanCents=int(round(sum(costs) / len(costs))),
        costP10Cents=int(round(_percentile(costs, 10.0))),
        costP50Cents=int(round(_percentile(costs, 50.0))),
        costP90Cents=int(round(_percentile(costs, 90.0))),
        unmetMean=round(sum(unmets) / len(unmets), 2),
    )

    proposal: SimProposalSuggestion | None = None
    if primary.status == "FEASIBLE":
        proposal = SimProposalSuggestion(
            summary=(
                f"Proposta derivada de {snap.scenarioCode} (seed {snap.seed}): "
                f"repor {max(0, primary.kpis.unmetUnits)} un., OTIF simulado {primary.kpis.otifPct:.1f}%"
            ),
            suggestedReplenishmentUnits=max(0, primary.kpis.unmetUnits),
            suggestedFreezeDays=1
            if snap.intervention.machineOutageDurationHours > 0
            else 0,
            blockedLaneHint=snap.intervention.blockedRoadLane,
        )

    duration_ms = (monotonic_ns() - started) // 1_000_000
    res = SimResult(
        scenarioCode=snap.scenarioCode,
        inputHash=digest,
        seed=snap.seed,
        durationMs=duration_ms,
        status=primary.status,
        normalizedEventHash=primary.normalized_hash,
        eventCount=primary.event_count,
        eventsTruncated=primary.events_truncated,
        events=primary.events,
        checkpoints=primary.checkpoints,
        kpis=primary.kpis,
        replicaStats=stats,
        reasonCodes=primary.reason_codes,
        proposal=proposal,
        assumptions=ASSUMPTIONS,
    )
    violations = verify_simulation_result(snap, res)
    if violations:
        raise ValueError("simulation verification failed: " + "; ".join(violations))
    return res
