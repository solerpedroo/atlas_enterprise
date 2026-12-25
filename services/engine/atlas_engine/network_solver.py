"""ALG-03: Capacitated network flow allocation via OR-Tools CP-SAT + greedy baseline + independent verifier."""

from dataclasses import dataclass

from ortools.sat.python import cp_model

from .planning import (
    AllocationProposal,
    PlanningDemand,
    PlanningLane,
    PlanningSnapshot,
    TransferProposal,
    UnmetReason,
)


@dataclass(frozen=True)
class NetworkAllocation:
    allocations: list[AllocationProposal]
    transfers: list[TransferProposal]
    unmet: list[UnmetReason]
    transport_cost_cents: int
    used_supply: dict[tuple[str, str], int]
    status: str


def verify_network_allocation(
    snapshot: PlanningSnapshot,
    available_supply: dict[tuple[str, str], int],
    result: NetworkAllocation,
) -> None:
    """Independent checker: flow conservation, lane daily capacity, blocked lanes, demand bounds, cost."""
    lanes = {ln.id: ln for ln in snapshot.lanes}
    demands = {d.orderId: d for d in snapshot.demands}
    lane_day_use: dict[tuple[str, int], int] = {}
    inflow: dict[tuple[str, str], int] = {}
    outflow: dict[tuple[str, str], int] = {}
    recomputed_cost = 0

    for tr in result.transfers:
        ln = lanes.get(tr.laneId)
        if ln is None or ln.blocked:
            raise ValueError(f"blocked or unknown lane {tr.laneId}")
        if tr.source != ln.source or tr.destination != ln.destination:
            raise ValueError("lane endpoints mismatch")
        if tr.day < 0 or tr.day >= snapshot.horizonDays:
            raise ValueError("transfer day out of horizon")
        if tr.arrivalDay != tr.day + ln.transitDays:
            raise ValueError("transfer arrivalDay mismatch")
        if tr.quantity <= 0:
            raise ValueError("non-positive transfer")
        if tr.costCents != tr.quantity * ln.unitCostCents:
            raise ValueError("transfer cost mismatch")
        recomputed_cost += tr.costCents
        key = (tr.laneId, tr.day)
        lane_day_use[key] = lane_day_use.get(key, 0) + tr.quantity
        if lane_day_use[key] > ln.capacityUnitsPerDay:
            raise ValueError(
                f"lane daily capacity exceeded on {tr.laneId} day {tr.day}"
            )
        outflow[(tr.source, tr.sku)] = outflow.get((tr.source, tr.sku), 0) + tr.quantity
        inflow[(tr.destination, tr.sku)] = (
            inflow.get((tr.destination, tr.sku), 0) + tr.quantity
        )

    if recomputed_cost != result.transport_cost_cents:
        raise ValueError("transport cost total mismatch")

    consumed: dict[tuple[str, str], int] = {}
    seen_orders: set[str] = set()
    for alloc in result.allocations:
        d = demands.get(alloc.orderId)
        if d is None or alloc.orderId in seen_orders:
            raise ValueError("unknown or duplicate demand allocation")
        seen_orders.add(alloc.orderId)
        if alloc.allocated + alloc.unmet != d.quantity:
            raise ValueError("demand conservation failed")
        if not d.allowLate and alloc.lateDays > 0:
            raise ValueError("late delivery on strict order")
        consumed[(alloc.site, alloc.sku)] = (
            consumed.get((alloc.site, alloc.sku), 0) + alloc.allocated
        )
    if len(seen_orders) != len(demands):
        raise ValueError("missing demand in allocation")

    all_nodes = set(available_supply) | set(inflow) | set(outflow) | set(consumed)
    for node in all_nodes:
        net_avail = available_supply.get(node, 0) + inflow.get(node, 0)
        net_used = consumed.get(node, 0) + outflow.get(node, 0)
        if net_used > net_avail:
            raise ValueError(
                f"supply conservation violated at {node}: {net_used} > {net_avail}"
            )


def _diagnose_shortage(
    d: PlanningDemand,
    snapshot: PlanningSnapshot,
    available_supply: dict[tuple[str, str], int],
    machine_capped_skus: set[str],
) -> UnmetReason:
    if d.sku in machine_capped_skus:
        return UnmetReason(
            orderId=d.orderId,
            sku=d.sku,
            shortage=d.quantity,
            reasonCode="MACHINE_CAPACITY",
            explanation=f"Capacidade produtiva insuficiente no horizonte para {d.sku}",
        )
    other_supply = sum(
        qty
        for (site, sku), qty in available_supply.items()
        if sku == d.sku and site != d.site and qty > 0
    )
    if other_supply > 0:
        lanes_to_dest = [
            ln for ln in snapshot.lanes if ln.destination == d.site and not ln.blocked
        ]
        if not lanes_to_dest:
            return UnmetReason(
                orderId=d.orderId,
                sku=d.sku,
                shortage=d.quantity,
                reasonCode="LANE_CAPACITY_OR_BLOCKED",
                explanation=f"Sem lane ativa até {d.site} para transferir {d.sku}",
            )
        return UnmetReason(
            orderId=d.orderId,
            sku=d.sku,
            shortage=d.quantity,
            reasonCode="LANE_CAPACITY_OR_BLOCKED",
            explanation=f"Capacidade ou trânsito das lanes até {d.site} restringiu o atendimento",
        )
    return UnmetReason(
        orderId=d.orderId,
        sku=d.sku,
        shortage=d.quantity,
        reasonCode="NO_SUPPLY_OR_OFFER",
        explanation=f"Saldo e ofertas insuficientes para {d.sku} no horizonte de {snapshot.horizonDays} dias",
    )


def allocate_greedy(
    snapshot: PlanningSnapshot,
    available_supply: dict[tuple[str, str], int],
    ready_day: dict[tuple[str, str], int],
    machine_capped_skus: set[str],
) -> NetworkAllocation:
    """Deterministic feasible baseline: prioritize high-priority & earliest-due orders using cheapest valid path."""
    rem_supply = dict(available_supply)
    lane_cap: dict[tuple[str, int], int] = {
        (ln.id, day): ln.capacityUnitsPerDay
        for ln in snapshot.lanes
        if not ln.blocked
        for day in range(snapshot.horizonDays)
    }
    lanes_by_dest: dict[str, list[PlanningLane]] = {}
    for ln in sorted(
        snapshot.lanes, key=lambda x: (x.unitCostCents, x.transitDays, x.id)
    ):
        if not ln.blocked:
            lanes_by_dest.setdefault(ln.destination, []).append(ln)

    ordered = sorted(
        snapshot.demands,
        key=lambda d: (-int(d.frozen), -d.priority, d.dueDay, d.orderId),
    )
    allocs: list[AllocationProposal] = []
    transfers: list[TransferProposal] = []
    unmet_list: list[UnmetReason] = []
    used_supply: dict[tuple[str, str], int] = {}
    total_cost = 0

    for d in ordered:
        need = d.quantity
        got = 0
        latest_delivery = 0
        # 1. Local stock first
        local_key = (d.site, d.sku)
        local_avail = rem_supply.get(local_key, 0)
        local_ready = ready_day.get(local_key, 0)
        if local_avail > 0 and (d.allowLate or local_ready <= d.dueDay):
            take = min(need, local_avail)
            rem_supply[local_key] = local_avail - take
            used_supply[local_key] = used_supply.get(local_key, 0) + take
            got += take
            need -= take
            latest_delivery = max(latest_delivery, local_ready)
        # 2. Inbound active lanes sorted by unitCostCents
        if need > 0:
            for ln in lanes_by_dest.get(d.site, []):
                src_key = (ln.source, d.sku)
                src_avail = rem_supply.get(src_key, 0)
                if src_avail <= 0:
                    continue
                ship_day = max(0, ready_day.get(src_key, 0))
                while need > 0 and src_avail > 0 and ship_day < snapshot.horizonDays:
                    arr = ship_day + ln.transitDays
                    if arr >= snapshot.horizonDays:
                        break
                    if not d.allowLate and arr > d.dueDay:
                        break
                    cap = lane_cap.get((ln.id, ship_day), 0)
                    if cap > 0:
                        qty = min(need, src_avail, cap)
                        lane_cap[(ln.id, ship_day)] = cap - qty
                        rem_supply[src_key] = src_avail - qty
                        used_supply[src_key] = used_supply.get(src_key, 0) + qty
                        src_avail -= qty
                        cost = qty * ln.unitCostCents
                        total_cost += cost
                        transfers.append(
                            TransferProposal(
                                laneId=ln.id,
                                source=ln.source,
                                destination=ln.destination,
                                sku=d.sku,
                                day=ship_day,
                                arrivalDay=arr,
                                quantity=qty,
                                costCents=cost,
                            )
                        )
                        got += qty
                        need -= qty
                        latest_delivery = max(latest_delivery, arr)
                    ship_day += 1
        late = max(0, latest_delivery - d.dueDay) if got > 0 else 0
        allocs.append(
            AllocationProposal(
                orderId=d.orderId,
                site=d.site,
                sku=d.sku,
                allocated=got,
                unmet=need,
                deliveryDay=latest_delivery if got > 0 else None,
                lateDays=late,
                frozenPreserved=d.frozen and got == d.quantity,
            )
        )
        if need > 0:
            diag = _diagnose_shortage(
                d, snapshot, available_supply, machine_capped_skus
            )
            unmet_list.append(diag.model_copy(update={"shortage": need}))

    res = NetworkAllocation(
        allocations=allocs,
        transfers=transfers,
        unmet=unmet_list,
        transport_cost_cents=total_cost,
        used_supply=used_supply,
        status="FEASIBLE",
    )
    verify_network_allocation(snapshot, available_supply, res)
    return res


def allocate_cpsat(
    snapshot: PlanningSnapshot,
    available_supply: dict[tuple[str, str], int],
    ready_day: dict[tuple[str, str], int],
    machine_capped_skus: set[str],
    time_limit_ms: int,
) -> NetworkAllocation:
    """ALG-03 CP-SAT solver optimizing lexicographic priority unmet -> lateness -> transport cost."""
    model = cp_model.CpModel()
    active_lanes = [ln for ln in snapshot.lanes if not ln.blocked]
    lanes_by_dest: dict[str, list[PlanningLane]] = {}
    for ln in active_lanes:
        lanes_by_dest.setdefault(ln.destination, []).append(ln)

    # Decision vars per demand: local take + transfer per (lane, day)
    local_vars: dict[str, cp_model.IntVar] = {}
    transfer_vars: dict[tuple[str, str, int], cp_model.IntVar] = {}
    unmet_vars: dict[str, cp_model.IntVar] = {}
    late_vars: dict[str, cp_model.IntVar] = {}

    supply_uses: dict[tuple[str, str], list[cp_model.IntVar]] = {}
    lane_day_uses: dict[tuple[str, int], list[cp_model.IntVar]] = {}
    lane_lookup = {ln.id: ln for ln in active_lanes}

    for d in snapshot.demands:
        max_q = d.quantity
        u_var = model.new_int_var(0, max_q, f"unmet_{d.orderId}")
        unmet_vars[d.orderId] = u_var
        delivery_terms: list[cp_model.IntVar] = []
        late_var = model.new_int_var(0, snapshot.horizonDays, f"late_{d.orderId}")
        late_vars[d.orderId] = late_var

        local_key = (d.site, d.sku)
        loc_avail = available_supply.get(local_key, 0)
        loc_ready = ready_day.get(local_key, 0)
        if loc_avail > 0 and (d.allowLate or loc_ready <= d.dueDay):
            lv = model.new_int_var(0, min(max_q, loc_avail), f"loc_{d.orderId}")
            local_vars[d.orderId] = lv
            delivery_terms.append(lv)
            supply_uses.setdefault(local_key, []).append(lv)
            if loc_ready > d.dueDay:
                used_b = model.new_bool_var(f"loc_b_{d.orderId}")
                model.add(lv >= 1).only_enforce_if(used_b)
                model.add(lv == 0).only_enforce_if(~used_b)
                model.add(late_var >= loc_ready - d.dueDay).only_enforce_if(used_b)

        for ln in lanes_by_dest.get(d.site, []):
            src_key = (ln.source, d.sku)
            src_avail = available_supply.get(src_key, 0)
            if src_avail <= 0:
                continue
            start_day = max(0, ready_day.get(src_key, 0))
            for day in range(start_day, snapshot.horizonDays):
                arr = day + ln.transitDays
                if arr >= snapshot.horizonDays:
                    break
                if not d.allowLate and arr > d.dueDay:
                    break
                ub = min(max_q, src_avail, ln.capacityUnitsPerDay)
                tv = model.new_int_var(0, ub, f"tr_{d.orderId}_{ln.id}_{day}")
                transfer_vars[(d.orderId, ln.id, day)] = tv
                delivery_terms.append(tv)
                supply_uses.setdefault(src_key, []).append(tv)
                lane_day_uses.setdefault((ln.id, day), []).append(tv)
                if arr > d.dueDay:
                    tb = model.new_bool_var(f"tr_b_{d.orderId}_{ln.id}_{day}")
                    model.add(tv >= 1).only_enforce_if(tb)
                    model.add(tv == 0).only_enforce_if(~tb)
                    model.add(late_var >= arr - d.dueDay).only_enforce_if(tb)

        model.add(sum(delivery_terms) + u_var == max_q)

    for key, vars_list in supply_uses.items():
        model.add(sum(vars_list) <= available_supply.get(key, 0))
    for (lane_id, day), vars_list in lane_day_uses.items():
        model.add(sum(vars_list) <= lane_lookup[lane_id].capacityUnitsPerDay)

    # Hierarchical weighted objective with explicit scale separation:
    # Priority unmet >> lateness penalty >> transport cost
    # Scale factors bounded to prevent int64 overflow.
    prior_ids = set(snapshot.priorPlanOrderIds)
    obj_terms = []
    for d in snapshot.demands:
        frozen_bonus = 1 if (d.frozen or d.orderId in prior_ids) else 0
        obj_terms.append(
            unmet_vars[d.orderId] * ((d.priority * 10 + frozen_bonus) * 1_000_000)
        )
        obj_terms.append(late_vars[d.orderId] * max(1, d.latenessPenaltyCents) * 100)
    for (_oid, lane_id, _day), tv in transfer_vars.items():
        obj_terms.append(tv * max(1, lane_lookup[lane_id].unitCostCents))
    model.minimize(sum(obj_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max(0.1, time_limit_ms / 1000.0)
    solver.parameters.random_seed = snapshot.seed
    solver.parameters.num_search_workers = 1
    status = solver.solve(model)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return allocate_greedy(
            snapshot, available_supply, ready_day, machine_capped_skus
        )

    # Aggregate transfers by (laneId, sku, day) for clean output
    agg_transfers: dict[tuple[str, str, int], int] = {}
    allocs: list[AllocationProposal] = []
    unmet_list: list[UnmetReason] = []
    used_supply: dict[tuple[str, str], int] = {}

    for d in sorted(snapshot.demands, key=lambda x: (-x.priority, x.dueDay, x.orderId)):
        got = 0
        latest = 0
        if d.orderId in local_vars:
            loc_qty = int(solver.value(local_vars[d.orderId]))
            if loc_qty > 0:
                got += loc_qty
                latest = max(latest, ready_day.get((d.site, d.sku), 0))
                used_supply[(d.site, d.sku)] = (
                    used_supply.get((d.site, d.sku), 0) + loc_qty
                )
        for ln in lanes_by_dest.get(d.site, []):
            for day in range(snapshot.horizonDays):
                tr_var = transfer_vars.get((d.orderId, ln.id, day))
                if tr_var is None:
                    continue
                qty = int(solver.value(tr_var))
                if qty > 0:
                    got += qty
                    latest = max(latest, day + ln.transitDays)
                    src_key = (ln.source, d.sku)
                    used_supply[src_key] = used_supply.get(src_key, 0) + qty
                    tk = (ln.id, d.sku, day)
                    agg_transfers[tk] = agg_transfers.get(tk, 0) + qty
        need = d.quantity - got
        late = max(0, latest - d.dueDay) if got > 0 else 0
        allocs.append(
            AllocationProposal(
                orderId=d.orderId,
                site=d.site,
                sku=d.sku,
                allocated=got,
                unmet=need,
                deliveryDay=latest if got > 0 else None,
                lateDays=late,
                frozenPreserved=d.frozen and got == d.quantity,
            )
        )
        if need > 0:
            diag = _diagnose_shortage(
                d, snapshot, available_supply, machine_capped_skus
            )
            unmet_list.append(diag.model_copy(update={"shortage": need}))

    transfers: list[TransferProposal] = []
    total_cost = 0
    for (lane_id, sku, day), qty in sorted(agg_transfers.items()):
        ln = lane_lookup[lane_id]
        cost = qty * ln.unitCostCents
        total_cost += cost
        transfers.append(
            TransferProposal(
                laneId=lane_id,
                source=ln.source,
                destination=ln.destination,
                sku=sku,
                day=day,
                arrivalDay=day + ln.transitDays,
                quantity=qty,
                costCents=cost,
            )
        )

    res = NetworkAllocation(
        allocations=allocs,
        transfers=transfers,
        unmet=unmet_list,
        transport_cost_cents=total_cost,
        used_supply=used_supply,
        status="OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE",
    )
    verify_network_allocation(snapshot, available_supply, res)
    return res
