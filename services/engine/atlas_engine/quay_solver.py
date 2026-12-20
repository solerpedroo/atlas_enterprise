"""Assign one compatible berth and one crane for the ordered lifts of each call."""

from hashlib import sha256
from time import monotonic_ns
from typing import Literal

from ortools.sat.python import cp_model as cp

from .quay import Allocation, Call, Quay, QuayPlan
from .quay_check import check_quay


def _remaining(deadline: int) -> float:
    remaining = (deadline - monotonic_ns()) / 1e9
    if remaining <= 0:
        raise TimeoutError
    return remaining


def _options(data: Quay, call: Call) -> list[tuple[str, str]]:
    vessel = next(v for v in data.vessels if v.id == call.vessel)
    if sum(lift.feet // 20 for lift in call.lifts) > vessel.teu:
        return []
    heaviest = max(lift.grossG for lift in call.lifts)
    usable = {b.id for b in data.berths if b.lengthMm >= vessel.lengthMm}
    return sorted(
        (b, c.id)
        for c in data.cranes
        if c.liftG >= heaviest
        for b in c.berths
        if b in usable
    )


def first_available(data: Quay, deadline: int) -> list[Allocation]:
    busy = {
        r.id: [(s.start, s.end) for s in r.unavailable]
        for r in [*data.berths, *data.cranes, *data.vessels]
    }
    result = []
    for call in sorted(data.calls, key=lambda c: (c.arrival, c.latestEnd, c.id)):
        duration = sum(x.seconds for x in call.lifts)
        best: tuple[int, str, str] | None = None
        for berth, crane in _options(data, call):
            _remaining(deadline)
            start = call.arrival
            for a, b in sorted(busy[berth] + busy[crane] + busy[call.vessel]):
                if start + duration <= a:
                    break
                start = max(start, b)
            if start + duration <= call.latestEnd:
                option = (start, berth, crane)
                best = min(best, option) if best else option
        if best is None:
            return []
        start, berth, crane = best
        for key in (call.vessel, berth, crane):
            busy[key].append((start, start + duration))
        result.append(
            Allocation(
                call=call.id,
                berth=berth,
                crane=crane,
                start=start,
                end=start + duration,
            )
        )
    return result


def _solve(
    data: Quay, deadline: int
) -> tuple[cp.CpSolverStatus, list[Allocation], float | None]:
    model = cp.CpModel()
    calendars: dict[str, list[cp.IntervalVar]] = {}
    for resource in [*data.berths, *data.cranes, *data.vessels]:
        _remaining(deadline)
        calendars[resource.id] = [
            model.new_fixed_size_interval_var(w.start, w.end - w.start, "")
            for w in resource.unavailable
        ]
    choices = []
    starts = []
    ends = []
    for call in data.calls:
        _remaining(deadline)
        duration = sum(x.seconds for x in call.lifts)
        start = model.new_int_var(call.arrival, call.latestEnd, "")
        end = model.new_int_var(call.arrival, call.latestEnd, "")
        starts.append(start)
        ends.append(end)
        calendars[call.vessel].append(model.new_interval_var(start, duration, end, ""))
        flags = []
        for berth, crane in _options(data, call):
            _remaining(deadline)
            used = model.new_bool_var("")
            interval = model.new_optional_interval_var(start, duration, end, used, "")
            flags.append(used)
            calendars[berth].append(interval)
            calendars[crane].append(interval)
            choices.append((call.id, berth, crane, start, end, used))
        model.add_exactly_one(flags)
    for intervals in calendars.values():
        model.add_no_overlap(intervals)
    horizon = data.horizon
    makespan = model.new_int_var(0, horizon, "")
    model.add_max_equality(makespan, ends)
    total_wait = sum(starts) - sum(c.arrival for c in data.calls)
    objective = total_wait * (horizon + 1) + makespan
    model.minimize(objective)
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = data.seed
    solver.parameters.max_time_in_seconds = _remaining(deadline)
    status = solver.solve(model)
    if status == cp.MODEL_INVALID:
        raise ValueError("invalid quay model")
    if status not in (cp.OPTIMAL, cp.FEASIBLE):
        return status, [], None
    plan = [
        Allocation(
            call=cid, berth=b, crane=q, start=solver.value(a), end=solver.value(z)
        )
        for cid, b, q, a, z, use in choices
        if solver.boolean_value(use)
    ]
    score = check_quay(data, plan)
    # The double-valued display objective can be below an exact integer by one ULP.
    exact = solver.value(objective)
    if score.waitingS * (horizon + 1) + score.makespanS != exact:
        raise ValueError("inconsistent objective")
    return (
        status,
        sorted(plan, key=lambda s: (s.start, s.call)),
        float(exact)
        if status == cp.OPTIMAL
        else max(0.0, float(int(solver.best_objective_bound))),
    )


def plan_quay(source: bytes) -> QuayPlan:
    started = monotonic_ns()
    if len(source) > 1_048_576:
        raise ValueError("oversize quay snapshot")
    data = Quay.model_validate_json(source)
    deadline = started + data.timeLimitMs * 1_000_000
    reference: list[Allocation] = []
    try:
        reference = first_available(data, deadline)
        status, plan, bound = _solve(data, deadline)
    except TimeoutError:
        status, plan, bound = cp.UNKNOWN, [], None
    baseline = check_quay(data, reference) if reference else None
    score = check_quay(data, plan) if plan else None
    selected: Literal["FIRST_AVAILABLE", "CP_SAT"] | None = "CP_SAT" if score else None
    reason: Literal["TIME_LIMIT", "NO_SCHEDULE", "BASELINE_BETTER"] | None = None
    if status in (cp.UNKNOWN, cp.FEASIBLE):
        reason = "TIME_LIMIT"
    elif status == cp.INFEASIBLE:
        reason = "NO_SCHEDULE"
    if baseline and (not score or score.key() > baseline.key()):
        if status in (cp.INFEASIBLE, cp.OPTIMAL):
            raise ValueError("solver contradicts verified baseline")
        if score:
            reason = "BASELINE_BETTER"
        plan, score, selected = reference, baseline, "FIRST_AVAILABLE"
    return QuayPlan(
        inputHash=sha256(source).hexdigest(),
        seed=data.seed,
        timeLimitMs=data.timeLimitMs,
        durationMs=(monotonic_ns() - started) // 1_000_000,
        status="OPTIMAL"
        if status == cp.OPTIMAL
        else "FEASIBLE"
        if score
        else "INFEASIBLE"
        if status == cp.INFEASIBLE
        else "UNKNOWN",
        reason=reason,
        selected=selected,
        allocations=plan,
        score=score,
        baseline=reference,
        baselineScore=baseline,
        missing=[] if plan else [c.id for c in data.calls],
        objectiveBound=bound,
    )
