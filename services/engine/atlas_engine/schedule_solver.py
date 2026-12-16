"""Non-preemptive job-shop with alternative resources and sequence-dependent setups."""

from collections import defaultdict
from dataclasses import dataclass
from hashlib import sha256
from time import monotonic_ns
from typing import Literal

from ortools.sat.python import cp_model as cp

from .jobs import Strict
from .schedule_check import check_schedule
from .scheduling import Choice, Machine, Score, Shop, Slot


class Proposal(Strict):
    algorithmId: Literal["ALG-02"] = "ALG-02"
    version: Literal[1] = 1
    inputHash: str
    status: Literal["OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN"]
    selected: Literal["EDD", "CP_SAT"] | None
    reason: Literal["TIME_LIMIT", "NO_SCHEDULE", "BASELINE_BETTER"] | None
    durationMs: int
    slots: list[Slot]
    score: Score | None
    baseline: Score | None
    baselineSlots: list[Slot]
    missing: list[str]
    objectiveBound: float | None


def _budget(deadline: int) -> float:
    left = deadline - monotonic_ns()
    if left <= 0:
        raise TimeoutError
    return left / 1e9


def _open(machine: Machine) -> list[tuple[int, int]]:
    windows = []
    blocks = sorted(machine.unavailable, key=lambda w: w.start)
    for shift in sorted(machine.shifts, key=lambda w: w.start):
        cursor = shift.start
        for block in blocks:
            if block.start >= shift.end:
                break
            if block.start > cursor:
                windows.append((cursor, block.start))
            cursor = max(cursor, block.end)
        if cursor < shift.end:
            windows.append((cursor, shift.end))
    return windows


def earliest_due(shop: Shop, deadline: int) -> list[Slot] | None:
    machines = {m.id: m for m in shop.machines}
    open_time = {m.id: _open(m) for m in shop.machines}
    free = {m.id: 0 for m in shop.machines}
    families = {m.id: m.family for m in shop.machines}
    slots = []
    for order in sorted(shop.orders, key=lambda o: (o.due, o.release, o.id)):
        ready = order.release
        for op in order.operations:
            _budget(deadline)
            options = []
            for alt in op.alternatives:
                key = alt.machine
                if machines[key].capacity < order.quantity:
                    continue
                setup = 0 if families[key] == order.family else alt.setupS
                for begin, stop in open_time[key]:
                    start = max(begin, ready, free[key])
                    end = start + setup + order.quantity * alt.unitS
                    if end <= stop and (not order.hardDue or end <= order.due):
                        options.append((end, start, key, setup))
                        break
            if not options:
                return None
            ready, start, key, setup = min(options)
            slots.append(
                Slot(operation=op.id, machine=key, start=start, setupS=setup, end=ready)
            )
            families[key] = order.family
            free[key] = ready
    return slots


@dataclass(frozen=True)
class Assignment:
    operation: str
    family: str
    option: Choice
    use: cp.IntVar
    start: cp.IntVar
    end: cp.IntVar
    setup: cp.IntVar
    interval: cp.IntervalVar


def _sequence(
    model: cp.CpModel, machine: Machine, options: list[Assignment], deadline: int
) -> None:
    if not options:
        return
    model.add_no_overlap([x.interval for x in options])
    # The circuit includes a dummy node 0. An unused option loops back to itself.
    empty = model.new_bool_var("")
    arcs: list[tuple[int, int, cp.LiteralT]] = [(0, 0, empty)]
    for i, cur in enumerate(options, 1):
        _budget(deadline)
        first = model.new_bool_var("")
        arcs.extend([(i, i, ~cur.use), (0, i, first), (i, 0, model.new_bool_var(""))])
        model.add_implication(empty, ~cur.use)
        setup = cur.option.setupS
        model.add(
            cur.setup == (0 if machine.family == cur.family else setup)
        ).only_enforce_if(first)
        for j, prev in enumerate(options, 1):
            if i == j:
                continue
            follows = model.new_bool_var("")
            arcs.append((j, i, follows))
            model.add(cur.start >= prev.end).only_enforce_if(follows)
            model.add(
                cur.setup == (0 if cur.family == prev.family else setup)
            ).only_enforce_if(follows)
    model.add_circuit(arcs)


def _optimize(
    shop: Shop, baseline: list[Slot] | None, deadline: int
) -> tuple[cp.CpSolverStatus, list[Slot], float | None]:
    model = cp.CpModel()
    horizon = shop.horizon
    machines = {m.id: m for m in shop.machines}
    availability = {m.id: _open(m) for m in shop.machines}
    candidates: dict[str, list[Assignment]] = defaultdict(list)
    completions = []
    late = []
    hint = {r.operation: r for r in baseline or []}
    for order in shop.orders:
        ready: cp.IntVar | int = order.release
        for op in order.operations:
            _budget(deadline)
            begin = model.new_int_var(0, horizon, "")
            end = model.new_int_var(0, horizon, "")
            model.add(begin >= ready)
            uses = []
            if op.id in hint:
                model.add_hint(begin, hint[op.id].start)
                model.add_hint(end, hint[op.id].end)
            for a in op.alternatives:
                processing = a.unitS * order.quantity
                if (
                    machines[a.machine].capacity < order.quantity
                    or processing > horizon
                ):
                    continue
                use = model.new_bool_var("")
                uses.append(use)
                setup = model.new_int_var(0, a.setupS, "")
                if op.id in hint:
                    chosen = hint[op.id].machine == a.machine
                    model.add_hint(use, int(chosen))
                    if chosen:
                        model.add_hint(setup, hint[op.id].setupS)
                interval = model.new_optional_interval_var(
                    begin, processing + setup, end, use, ""
                )
                candidates[a.machine].append(
                    Assignment(op.id, order.family, a, use, begin, end, setup, interval)
                )
                windows = []
                for first, last in availability[a.machine]:
                    if last - first < processing:
                        continue
                    fits = model.new_bool_var("")
                    windows.append(fits)
                    model.add(begin >= first).only_enforce_if(fits)
                    model.add(end <= last).only_enforce_if(fits)
                model.add(sum(windows) == use)
            model.add_exactly_one(uses)
            ready = end
        completions.append(ready)
        if order.hardDue:
            model.add(ready <= order.due)
        else:
            delay = model.new_int_var(0, horizon, "")
            model.add_max_equality(delay, [0, ready - order.due])
            late.append(delay)
    for machine in shop.machines:
        _sequence(model, machine, candidates[machine.id], deadline)
    makespan = model.new_int_var(0, horizon, "")
    model.add_max_equality(makespan, completions)
    # One second of total tardiness outweighs any change in makespan.
    model.minimize(sum(late) * (horizon + 1) + makespan)
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = shop.seed
    solver.parameters.max_time_in_seconds = _budget(deadline)
    status = solver.solve(model)
    if status == cp.MODEL_INVALID:
        raise ValueError("invalid scheduling model")
    if status not in (cp.OPTIMAL, cp.FEASIBLE):
        return status, [], None
    solution = [
        Slot(
            operation=x.operation,
            machine=key,
            start=solver.value(x.start),
            end=solver.value(x.end),
            setupS=solver.value(x.setup),
        )
        for key, choices in candidates.items()
        for x in choices
        if solver.boolean_value(x.use)
    ]
    return (
        status,
        sorted(solution, key=lambda s: (s.start, s.machine, s.operation)),
        solver.best_objective_bound,
    )


def schedule(source: bytes) -> Proposal:
    start = monotonic_ns()
    if len(source) > 1_048_576:
        raise ValueError("oversize schedule")
    shop = Shop.model_validate_json(source)
    deadline = start + shop.timeLimitMs * 1_000_000
    baseline = None
    base_score = None
    try:
        baseline = earliest_due(shop, deadline)
        base_score = check_schedule(shop, baseline) if baseline else None
        status, slots, bound = _optimize(shop, baseline, deadline)
    except TimeoutError:
        status, slots, bound = cp.UNKNOWN, [], None
    score = check_schedule(shop, slots) if slots else None
    if status == cp.INFEASIBLE and baseline:
        raise ValueError("solver contradicts validated baseline")
    selected: Literal["EDD", "CP_SAT"] | None = "CP_SAT" if score else None
    reason: Literal["TIME_LIMIT", "NO_SCHEDULE", "BASELINE_BETTER"] | None = None
    if status in (cp.UNKNOWN, cp.FEASIBLE):
        reason = "TIME_LIMIT"
    if status == cp.INFEASIBLE:
        reason = "NO_SCHEDULE"
    if base_score and (not score or base_score.key() < score.key()):
        if status == cp.OPTIMAL:
            raise ValueError("solver objective contradicts baseline")
        if score:
            reason = "BASELINE_BETTER"
        slots, score, selected = baseline or [], base_score, "EDD"
    return Proposal(
        inputHash=sha256(source).hexdigest(),
        durationMs=(monotonic_ns() - start) // 1_000_000,
        status="OPTIMAL"
        if status == cp.OPTIMAL
        else "FEASIBLE"
        if score
        else "INFEASIBLE"
        if status == cp.INFEASIBLE
        else "UNKNOWN",
        selected=selected,
        reason=reason,
        slots=slots,
        score=score,
        baseline=base_score,
        baselineSlots=baseline or [],
        missing=[] if slots else [o.id for o in shop.orders],
        objectiveBound=bound,
    )
