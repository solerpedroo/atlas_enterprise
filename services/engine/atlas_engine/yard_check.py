"""Validate a proposed sequence by replaying individual slots, independently of the planner."""

from .yard import Move, Position, Yard, YardScore


def replay(data: Yard, moves: list[Move], *, initial: bool = False) -> YardScore:
    blocks = {b.id: b for b in data.blocks}
    units = {u.id: u for u in data.containers}
    positions: dict[str, Position] = {}
    occupied: dict[tuple[str, int, int, int], str] = {}

    def place(uid: str, p: Position) -> None:
        b = blocks.get(p.block)
        u = units[uid]
        if not b or p.bay > b.bays or p.row > b.rows or p.tier > b.tiers:
            raise ValueError("invalid address")
        if u.feet != b.feet or u.grossG > b.maxGrossG or u.heightMm > b.maxHeightMm:
            raise ValueError("slot capacity")
        key = (p.block, p.bay, p.row, p.tier)
        if uid in positions or key in occupied:
            raise ValueError("overlap")
        if p.tier > 1 and (*key[:3], p.tier - 1) not in occupied:
            raise ValueError("unsupported tier")
        positions[uid] = p
        occupied[key] = uid

    for unit in sorted(
        data.containers, key=lambda u: u.position.tier if u.position else 0
    ):
        if unit.position:
            place(unit.id, unit.position)
    if initial:
        if moves:
            raise ValueError("unexpected initial movement")
        return YardScore(movements=0, rehandles=0, completed=0)
    cursor = extra = 0
    for move in moves:
        if cursor >= len(data.tasks):
            raise ValueError("unexpected move")
        task = data.tasks[cursor]
        uid = move.container
        if uid not in units or positions.get(uid) != move.source:
            raise ValueError("source mismatch")
        if move.kind == "REHANDLE":
            goal = positions.get(task.container)
            p = move.source
            if (
                task.kind != "RETRIEVE"
                or not goal
                or not p
                or (goal.block, goal.bay, goal.row) != (p.block, p.bay, p.row)
                or goal.tier >= p.tier
            ):
                raise ValueError("unrelated rearrangement")
            extra += 1
        elif move.kind != task.kind or uid != task.container:
            raise ValueError("unexpected task")
        else:
            cursor += 1
        if move.kind != "STORE":
            source = move.source
            if source is None:
                raise ValueError("missing source")
            key = (source.block, source.bay, source.row, source.tier)
            if (*key[:3], source.tier + 1) in occupied:
                raise ValueError("blocked container")
            del occupied[key]
            del positions[uid]
        if move.kind == "RETRIEVE":
            if move.target is not None:
                raise ValueError("retrieved container still in yard")
        else:
            if move.target is None or move.target == move.source:
                raise ValueError("missing destination")
            place(uid, move.target)
    if cursor != len(data.tasks):
        raise ValueError("incomplete yard plan")
    return YardScore(movements=len(moves), rehandles=extra, completed=cursor)
