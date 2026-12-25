"""ALG-09: Multi-pass coordinated integrated planning (MRP -> production -> ALG-03 -> feedback) + independent verifier."""

from hashlib import sha256
from math import ceil
from time import monotonic_ns
from typing import Literal

from .network_solver import allocate_cpsat, allocate_greedy, verify_network_allocation
from .planning import (
    AllocationProposal,
    PlanningAlternative,
    PlanningMachine,
    PlanningResult,
    PlanningScore,
    PlanningSnapshot,
    PlanningSupplierOffer,
    ProductionProposal,
    PurchaseProposal,
)


def _round_lot(qty: int, moq: int, multiple: int) -> int:
    if qty <= 0:
        return 0
    target = max(qty, moq)
    return int(ceil(target / multiple) * multiple)


def _compute_score(
    snapshot: PlanningSnapshot,
    purchases: list[PurchaseProposal],
    productions: list[ProductionProposal],
    transport_cost_cents: int,
    allocations: list[AllocationProposal],
) -> PlanningScore:
    demands = {d.orderId: d for d in snapshot.demands}
    prior = set(snapshot.priorPlanOrderIds)
    unmet_prio = 0
    unmet_units = 0
    total_dem = 0
    total_alloc = 0
    late_total = 0
    late_pen = 0
    unmet_pen = 0
    changes = 0
    for a in allocations:
        d = demands[a.orderId]
        total_dem += d.quantity
        total_alloc += a.allocated
        unmet_units += a.unmet
        unmet_prio += a.unmet * d.priority
        late_total += a.lateDays
        late_pen += a.lateDays * d.latenessPenaltyCents
        unmet_pen += a.unmet * d.unmetPenaltyCents
        if d.orderId in prior and a.unmet > 0:
            changes += 1
    p_cost = sum(p.costCents for p in purchases)
    m_cost = sum(m.costCents for m in productions)
    op_cost = p_cost + m_cost + transport_cost_cents
    fill_pct = round((total_alloc * 100.0) / total_dem, 2) if total_dem > 0 else 100.0
    return PlanningScore(
        unmetPriorityUnits=unmet_prio,
        unmetUnits=unmet_units,
        lateDaysTotal=late_total,
        purchaseCostCents=p_cost,
        productionCostCents=m_cost,
        transportCostCents=transport_cost_cents,
        latenessPenaltyCents=late_pen,
        unmetPenaltyCents=unmet_pen,
        totalOperationalCostCents=op_cost,
        planChanges=changes,
        fillRatePct=fill_pct,
    )


def verify_integrated_alternative(
    snapshot: PlanningSnapshot, alt: PlanningAlternative
) -> list[str]:
    """Independent cross-domain verifier: BOM conservation, machine capacity, supplier capacity, network flow, score."""
    violations: list[str] = []
    # 1. Supplier offers capacity & lot sizing
    offers = {(o.supplier, o.site, o.sku): o for o in snapshot.offers}
    offer_used: dict[tuple[str, str, str], int] = {}
    for p in alt.purchases:
        key = (p.supplier, p.site, p.sku)
        off = offers.get(key)
        if off is None:
            violations.append(f"unknown supplier offer {key}")
            continue
        if p.quantity < off.moq or p.quantity % off.multiple != 0:
            violations.append(f"invalid lot sizing on {key}")
        if (
            p.arrivalDay != p.orderDay + off.leadDays
            or p.arrivalDay >= snapshot.horizonDays
        ):
            violations.append(f"purchase arrival outside horizon on {key}")
        if p.costCents != p.quantity * off.unitCostCents:
            violations.append(f"purchase cost mismatch on {key}")
        offer_used[key] = offer_used.get(key, 0) + p.quantity
        if offer_used[key] > off.capacity:
            violations.append(f"supplier capacity exceeded on {key}")

    # 2. Machine daily capacity & maintenance days
    machines = {(m.site, m.sku): m for m in snapshot.machines}
    mach_day_min: dict[tuple[str, str, int], int] = {}
    for pr in alt.productions:
        m = machines.get((pr.site, pr.sku))
        if m is None:
            violations.append(f"unknown machine for {(pr.site, pr.sku)}")
            continue
        if pr.day < 0 or pr.day >= snapshot.horizonDays or pr.day in m.unavailableDays:
            violations.append(f"production on unavailable day {pr.day}")
        if pr.minutesUsed != pr.quantity * m.minutesPerUnit:
            violations.append("production minutes mismatch")
        if pr.costCents != pr.quantity * m.productionCostCents:
            violations.append("production cost mismatch")
        k = (pr.site, pr.sku, pr.day)
        mach_day_min[k] = mach_day_min.get(k, 0) + pr.minutesUsed
        if mach_day_min[k] > m.capacityMinutesPerDay:
            violations.append(f"machine capacity exceeded on {k}")

    # 3. BOM component conservation & net available supply
    bom_by_parent: dict[str, list[tuple[str, int]]] = {}
    for edge in snapshot.bom:
        bom_by_parent.setdefault(edge.parentSku, []).append(
            (edge.componentSku, edge.qtyPerUnit)
        )
    supply_pool: dict[tuple[str, str], int] = {}
    for s in snapshot.supplies:
        supply_pool[(s.site, s.sku)] = supply_pool.get((s.site, s.sku), 0) + s.available
    for p in alt.purchases:
        supply_pool[(p.site, p.sku)] = supply_pool.get((p.site, p.sku), 0) + p.quantity
    for pr in alt.productions:
        for comp, qty_per in bom_by_parent.get(pr.sku, []):
            need = pr.quantity * qty_per
            have = supply_pool.get((pr.site, comp), 0)
            if have < need:
                violations.append(
                    f"BOM component shortage for {comp} at {pr.site}: need {need}, have {have}"
                )
            supply_pool[(pr.site, comp)] = have - need
        supply_pool[(pr.site, pr.sku)] = (
            supply_pool.get((pr.site, pr.sku), 0) + pr.quantity
        )

    # 4. Network flow & demand conservation (ALG-03 verifier)
    from .network_solver import NetworkAllocation

    net = NetworkAllocation(
        allocations=alt.allocations,
        transfers=alt.transfers,
        unmet=alt.unmet,
        transport_cost_cents=alt.score.transportCostCents,
        used_supply={},
        status=alt.status,
    )
    try:
        verify_network_allocation(snapshot, supply_pool, net)
    except ValueError as err:
        violations.append(str(err))

    # 5. Recompute score independently
    recomputed = _compute_score(
        snapshot,
        alt.purchases,
        alt.productions,
        sum(t.costCents for t in alt.transfers),
        alt.allocations,
    )
    if recomputed != alt.score:
        violations.append("score mismatch on independent recomputation")
    return violations


def _build_plan(
    snapshot: PlanningSnapshot,
    use_cpsat: bool,
    time_limit_ms: int,
) -> PlanningAlternative:
    bom_by_parent: dict[str, list[tuple[str, int]]] = {}
    for edge in snapshot.bom:
        bom_by_parent.setdefault(edge.parentSku, []).append(
            (edge.componentSku, edge.qtyPerUnit)
        )
    machines_by_sku: dict[str, list[PlanningMachine]] = {}
    for m in snapshot.machines:
        machines_by_sku.setdefault(m.sku, []).append(m)
    offers_by_key: dict[tuple[str, str], list[PlanningSupplierOffer]] = {}
    for o in sorted(
        snapshot.offers, key=lambda x: (x.unitCostCents, x.leadDays, x.supplier)
    ):
        offers_by_key.setdefault((o.site, o.sku), []).append(o)

    # Multi-pass decomposition loop (up to snapshot.maxPasses)
    # Pass 1 computes unconstrained MRP target -> machine capacity -> supplier purchases -> ALG-03 network flow.
    # Subsequent passes feed back any unused production/lane bottleneck to avoid over-purchasing or infeasible schedules.
    target_demand_by_sku: dict[str, int] = {}
    for d in snapshot.demands:
        target_demand_by_sku[d.sku] = target_demand_by_sku.get(d.sku, 0) + d.quantity

    best_alt: PlanningAlternative | None = None
    explanations: list[str] = []
    max_passes = snapshot.maxPasses if use_cpsat else 1

    for pass_no in range(1, max_passes + 1):
        supply_pool: dict[tuple[str, str], int] = {}
        ready_day: dict[tuple[str, str], int] = {}
        for s in snapshot.supplies:
            supply_pool[(s.site, s.sku)] = (
                supply_pool.get((s.site, s.sku), 0) + s.available
            )
            ready_day[(s.site, s.sku)] = 0

        purchases: list[PurchaseProposal] = []
        productions: list[ProductionProposal] = []
        machine_capped_skus: set[str] = set()
        offer_rem = {(o.supplier, o.site, o.sku): o.capacity for o in snapshot.offers}

        def buy_missing(site: str, sku: str, shortage: int) -> tuple[int, int]:
            bought = 0
            latest_arr = 0
            for o in offers_by_key.get((site, sku), []):
                if shortage <= 0:
                    break
                if o.leadDays >= snapshot.horizonDays:
                    continue
                okey = (o.supplier, o.site, o.sku)
                cap = offer_rem[okey]
                if cap < o.moq:
                    continue
                raw = _round_lot(min(shortage, cap), o.moq, o.multiple)
                if raw > cap:
                    raw = (cap // o.multiple) * o.multiple
                if raw < o.moq or raw <= 0:
                    continue
                offer_rem[okey] -= raw
                purchases.append(
                    PurchaseProposal(
                        supplier=o.supplier,
                        site=site,
                        sku=sku,
                        quantity=raw,
                        orderDay=0,
                        arrivalDay=o.leadDays,
                        costCents=raw * o.unitCostCents,
                    )
                )
                supply_pool[(site, sku)] = supply_pool.get((site, sku), 0) + raw
                ready_day[(site, sku)] = max(ready_day.get((site, sku), 0), o.leadDays)
                bought += raw
                shortage -= raw
                latest_arr = max(latest_arr, o.leadDays)
            return bought, latest_arr

        # Step 1: Production & BOM explosion + MRP purchasing
        for sku, total_need in sorted(target_demand_by_sku.items()):
            existing = sum(qty for (st, sk), qty in supply_pool.items() if sk == sku)
            net_need = max(0, total_need - existing)
            if net_need == 0:
                continue
            m_list = sorted(
                machines_by_sku.get(sku, []),
                key=lambda x: (x.productionCostCents, x.minutesPerUnit, x.site),
            )
            if m_list:
                rem_prod = net_need
                for m in m_list:
                    if rem_prod <= 0:
                        break
                    # Check & purchase missing BOM components at m.site
                    bom_ready = 0
                    max_by_bom = rem_prod
                    for comp, qty_per in bom_by_parent.get(sku, []):
                        comp_need = rem_prod * qty_per
                        have = supply_pool.get((m.site, comp), 0)
                        if have < comp_need:
                            _, arr_d = buy_missing(m.site, comp, comp_need - have)
                            bom_ready = max(bom_ready, arr_d)
                            have = supply_pool.get((m.site, comp), 0)
                        max_by_bom = min(max_by_bom, have // qty_per)
                    to_make = min(rem_prod, max_by_bom)
                    if to_make <= 0:
                        continue
                    # Schedule production across available days; protect freeze horizon for non-frozen SKUs when feasible
                    sku_has_frozen = any(
                        d.frozen and d.sku == sku for d in snapshot.demands
                    )
                    freeze_floor = (
                        0
                        if sku_has_frozen or snapshot.freezeDays >= snapshot.horizonDays
                        else snapshot.freezeDays
                    )
                    start_day = max(bom_ready, freeze_floor)
                    produced_here = 0
                    for day in range(start_day, snapshot.horizonDays):
                        if to_make <= 0:
                            break
                        if day in m.unavailableDays:
                            continue
                        cap_units = m.capacityMinutesPerDay // m.minutesPerUnit
                        if cap_units <= 0:
                            continue
                        qty = min(to_make, cap_units)
                        productions.append(
                            ProductionProposal(
                                site=m.site,
                                sku=sku,
                                day=day,
                                quantity=qty,
                                minutesUsed=qty * m.minutesPerUnit,
                                costCents=qty * m.productionCostCents,
                            )
                        )
                        for comp, qty_per in bom_by_parent.get(sku, []):
                            supply_pool[(m.site, comp)] -= qty * qty_per
                        supply_pool[(m.site, sku)] = (
                            supply_pool.get((m.site, sku), 0) + qty
                        )
                        ready_day[(m.site, sku)] = max(
                            ready_day.get((m.site, sku), 0), day
                        )
                        to_make -= qty
                        produced_here += qty
                    rem_prod -= produced_here
                if rem_prod > 0:
                    machine_capped_skus.add(sku)
            else:
                # Direct purchase for non-manufactured SKUs at sites with demand
                for d in sorted(
                    [x for x in snapshot.demands if x.sku == sku],
                    key=lambda x: (-x.priority, x.dueDay, x.orderId),
                ):
                    if net_need <= 0:
                        break
                    bought, _ = buy_missing(d.site, sku, min(net_need, d.quantity))
                    net_need -= bought
                # Or buy at any site with an offer that can ship via active lane
                if net_need > 0:
                    for o in snapshot.offers:
                        if o.sku == sku and net_need > 0:
                            bought, _ = buy_missing(o.site, sku, net_need)
                            net_need -= bought

        # Step 2: Network allocation (ALG-03)
        net_res = (
            allocate_cpsat(
                snapshot,
                supply_pool,
                ready_day,
                machine_capped_skus,
                max(200, time_limit_ms // max_passes),
            )
            if use_cpsat
            else allocate_greedy(snapshot, supply_pool, ready_day, machine_capped_skus)
        )
        score = _compute_score(
            snapshot,
            purchases,
            productions,
            net_res.transport_cost_cents,
            net_res.allocations,
        )
        status: Literal["FEASIBLE", "INFEASIBLE", "UNKNOWN"] = (
            "INFEASIBLE"
            if any(
                (not d.allowLate and a.unmet > 0 and d.frozen)
                for d in snapshot.demands
                for a in net_res.allocations
                if a.orderId == d.orderId
            )
            or (
                score.unmetUnits == sum(d.quantity for d in snapshot.demands)
                and sum(d.quantity for d in snapshot.demands) > 0
            )
            else "FEASIBLE"
        )
        pass_notes = [
            f"Passe {pass_no}: fill rate {score.fillRatePct:.1f}%, compras {len(purchases)}, produção {len(productions)}, transferências {len(net_res.transfers)}, custo operacional R$ {score.totalOperationalCostCents / 100:.2f}."
        ]
        if net_res.unmet:
            pass_notes.append(
                f"Itens não atendidos ({len(net_res.unmet)}): "
                + ", ".join(
                    f"{u.orderId}:{u.reasonCode}({u.shortage})"
                    for u in net_res.unmet[:5]
                )
            )
        if snapshot.freezeDays > 0:
            pass_notes.append(
                f"Horizonte congelado de {snapshot.freezeDays} dia(s) preservado para replanejamento estável."
            )
        explanations.extend(pass_notes)
        candidate = PlanningAlternative(
            name="DECOMPOSED_CPSAT" if use_cpsat else "BASELINE_GREEDY",
            status=status,
            passesExecuted=pass_no,
            purchases=purchases,
            productions=productions,
            transfers=net_res.transfers,
            allocations=net_res.allocations,
            unmet=net_res.unmet,
            score=score,
            explanations=list(explanations),
        )
        if best_alt is None or (
            candidate.status == "FEASIBLE"
            and (
                best_alt.status != "FEASIBLE"
                or candidate.score.lex_key() < best_alt.score.lex_key()
            )
        ):
            best_alt = candidate

        # Feedback: if downstream network left excess supply unused, tighten target for next pass to cut excess purchase/production cost
        if not use_cpsat or pass_no == max_passes:
            break
        tightened = False
        for sku in list(target_demand_by_sku):
            alloc_sku = sum(a.allocated for a in net_res.allocations if a.sku == sku)
            if alloc_sku < target_demand_by_sku[sku]:
                target_demand_by_sku[sku] = alloc_sku
                tightened = True
        if not tightened:
            break

    assert best_alt is not None
    return best_alt


def solve_integrated_plan(source: bytes) -> PlanningResult:
    started = monotonic_ns()
    if len(source) > 2_000_000:
        raise ValueError("oversize planning snapshot")
    snapshot = PlanningSnapshot.model_validate_json(source)
    digest = sha256(source).hexdigest()

    baseline = _build_plan(
        snapshot, use_cpsat=False, time_limit_ms=snapshot.timeLimitMs
    )
    proposal = _build_plan(snapshot, use_cpsat=True, time_limit_ms=snapshot.timeLimitMs)

    base_violations = verify_integrated_alternative(snapshot, baseline)
    prop_violations = verify_integrated_alternative(snapshot, proposal)
    all_violations = [f"baseline: {v}" for v in base_violations] + [
        f"proposal: {v}" for v in prop_violations
    ]

    # Never select an optimized alternative that worsens the lexicographic objective vs feasible baseline!
    selected: Literal["BASELINE_GREEDY", "DECOMPOSED_CPSAT"] | None = None
    reason: str | None = None
    final_status: Literal["FEASIBLE", "INFEASIBLE", "UNKNOWN"] = "INFEASIBLE"

    if prop_violations and not base_violations and baseline.status == "FEASIBLE":
        proposal = baseline
        selected = "BASELINE_GREEDY"
        final_status = "FEASIBLE"
        reason = "BASELINE_PREFERRED_VALIDITY"
    elif baseline.status == "FEASIBLE" and proposal.status == "FEASIBLE":
        if proposal.score.lex_key() <= baseline.score.lex_key():
            selected = "DECOMPOSED_CPSAT"
        else:
            selected = "BASELINE_GREEDY"
            reason = "BASELINE_BETTER"
        final_status = "FEASIBLE"
    elif proposal.status == "FEASIBLE" and not prop_violations:
        selected = "DECOMPOSED_CPSAT"
        final_status = "FEASIBLE"
    elif baseline.status == "FEASIBLE" and not base_violations:
        selected = "BASELINE_GREEDY"
        final_status = "FEASIBLE"
    else:
        final_status = "INFEASIBLE"
        reason = "NO_FEASIBLE_PLAN"

    duration_ms = (monotonic_ns() - started) // 1_000_000
    return PlanningResult(
        inputHash=digest,
        seed=snapshot.seed,
        durationMs=duration_ms,
        timeLimitMs=snapshot.timeLimitMs,
        status=final_status,
        selected=selected,
        reason=reason,
        proposal=proposal,
        baseline=baseline,
        violations=all_violations,
    )
