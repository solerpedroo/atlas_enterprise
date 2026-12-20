"""Bounded first-fit and departure-order heuristics for discrete container stacks."""

from hashlib import sha256
from time import monotonic_ns
from typing import Literal

from .yard import Move, Position, Yard, YardPlan
from .yard_check import replay

type Column = tuple[str, int, int]


def _generate(data: Yard, deadline: int, ordered: bool) -> list[Move]:
    units = {u.id: u for u in data.containers}
    blocks = {b.id: b for b in data.blocks}
    columns: dict[Column, list[str]] = {
        (b.id, bay, row): []
        for b in sorted(data.blocks, key=lambda b: b.id)
        for bay in range(1, b.bays + 1)
        for row in range(1, b.rows + 1)
    }
    locations: dict[str, Position] = {}
    for unit in sorted(
        units.values(), key=lambda u: u.position.tier if u.position else 0
    ):
        if p := unit.position:
            columns[(p.block, p.bay, p.row)].append(unit.id)
            locations[unit.id] = p
    exit_order = {
        t.container: i for i, t in enumerate(data.tasks) if t.kind == "RETRIEVE"
    }
    last = len(data.tasks)
    moves = []

    def place(uid: str, avoid: Column | None) -> bool:
        unit = units[uid]
        best: tuple[int, int, Column] | None = None
        for key, stack in columns.items():
            if monotonic_ns() >= deadline:
                raise TimeoutError
            block = blocks[key[0]]
            if (
                key == avoid
                or block.feet != unit.feet
                or len(stack) >= block.tiers
                or unit.grossG > block.maxGrossG
                or unit.heightMm > block.maxHeightMm
            ):
                continue
            # Avoid covering an earlier departure, then prefer the lowest tier.
            conflicts = (
                sum(exit_order.get(x, last) < exit_order.get(uid, last) for x in stack)
                if ordered
                else 0
            )
            rank = (conflicts, len(stack), key)
            if best is None or rank < best:
                best = rank
            if not ordered:
                break
        if best is None:
            return False
        chosen = best[2]
        target = Position(
            block=chosen[0], bay=chosen[1], row=chosen[2], tier=len(columns[chosen]) + 1
        )
        moves.append(
            Move(
                kind="REHANDLE" if avoid else "STORE",
                container=uid,
                source=locations.get(uid),
                target=target,
            )
        )
        locations[uid] = target
        columns[chosen].append(uid)
        return True

    for task in data.tasks:
        if monotonic_ns() >= deadline:
            raise TimeoutError
        uid = task.container
        if task.kind == "STORE":
            if not place(uid, None):
                return []
        else:
            p = locations[uid]
            key = p.block, p.bay, p.row
            stack = columns[key]
            while stack[-1] != uid:
                if not place(stack.pop(), key):
                    return []
            stack.pop()
            moves.append(
                Move(
                    kind="RETRIEVE",
                    container=uid,
                    source=locations.pop(uid),
                    target=None,
                )
            )
    return moves


def plan_yard(source: bytes) -> YardPlan:
    started = monotonic_ns()
    if len(source) > 1_048_576:
        raise ValueError("oversize yard snapshot")
    data = Yard.model_validate_json(source)
    deadline = started + data.timeLimitMs * 1_000_000
    replay(data, [], initial=True)
    baseline: list[Move] = []
    candidate: list[Move] = []
    expired = False
    try:
        baseline = _generate(data, deadline, False)
        candidate = _generate(data, deadline, True)
    except TimeoutError:
        expired = True
    base_score = replay(data, baseline) if baseline else None
    score = replay(data, candidate) if candidate else None
    selection: Literal["FIRST_AVAILABLE", "DEPARTURE_ORDER"] | None = (
        "DEPARTURE_ORDER" if score else None
    )
    if base_score and (not score or score.rehandles >= base_score.rehandles):
        candidate, score, selection = baseline, base_score, "FIRST_AVAILABLE"
    return YardPlan(
        inputHash=sha256(source).hexdigest(),
        durationMs=(monotonic_ns() - started) // 1_000_000,
        timeLimitMs=data.timeLimitMs,
        status="FEASIBLE" if score else "UNKNOWN",
        selected=selection,
        reason="TIME_LIMIT" if expired else None if score else "NO_PLACEMENT_FOUND",
        moves=candidate,
        score=score,
        baseline=baseline,
        baselineScore=base_score,
        pending=[] if score else data.tasks,
    )
