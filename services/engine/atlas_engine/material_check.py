"""Validate proposed orders against the original data, without running the solver."""

from collections import Counter
from time import monotonic_ns

from .materials import Period, Snapshot


def verify(snapshot: Snapshot, rows: list[Period], deadline: int) -> None:
    items = {m.sku: m for m in snapshot.items}
    # Remove terminal materials first. An irreducible remainder has a cycle.
    graph = {
        m.sku: {c for b in m.recipes for c in b.components} for m in items.values()
    }
    while graph:
        if monotonic_ns() >= deadline:
            raise TimeoutError("verification deadline")
        leaves = {k for k, children in graph.items() if not children}
        if not leaves:
            raise ValueError("cyclic BOM")
        graph = {k: v - leaves for k, v in graph.items() if k not in leaves}
    remaining = {(r.sku, r.day): r for r in rows}
    if len(remaining) != len(rows):
        raise ValueError("duplicate period")
    demand: Counter[tuple[str, int]] = Counter()
    for item in items.values():
        for b in item.demand:
            demand[item.sku, b.day] += b.required
    for row in rows:
        if monotonic_ns() >= deadline:
            raise TimeoutError("verification deadline")
        if row.sku not in items or not 0 <= row.day < snapshot.horizon:
            raise ValueError("unexpected period")
        m = items[row.sku]
        if not row.net:
            if (
                row.planned,
                row.starts,
                row.kind,
                row.releaseDay,
                row.bomId,
                row.warning,
            ) != (0, 0, "NONE", None, None, None):
                raise ValueError("unexpected supply")
            continue
        release = row.day - m.leadDays
        start = max(0, release)
        recipe = next((b for b in reversed(m.recipes) if b.start <= start), None)
        if row.releaseDay != release or row.kind != ("MAKE" if m.recipes else "BUY"):
            raise ValueError("invalid supply source or offset")
        if m.recipes and recipe is None:
            if (row.warning, row.bomId, row.starts, row.planned) != (
                "NO_EFFECTIVE_BOM",
                None,
                0,
                0,
            ):
                raise ValueError("missing recipe")
            continue
        if row.warning != ("LEAD_TIME" if release < 0 else None):
            raise ValueError("missing lead time violation")
        if (
            row.planned % m.multiple
            or not row.planned - m.multiple < max(m.minimum, row.net) <= row.planned
        ):
            raise ValueError("invalid lot size")
        if recipe:
            if (
                row.bomId != recipe.id
                or not (row.starts - 1) * recipe.yieldBps
                < row.planned * 10000
                <= row.starts * recipe.yieldBps
            ):
                raise ValueError("invalid revision or yield")
            for child, qty in recipe.components.items():
                demand[child, start] += qty * row.starts
        elif row.starts or row.bomId:
            raise ValueError("unexpected production")
    for m in snapshot.items:
        inventory: Counter[int] = Counter()
        for lot in m.lots:
            inventory[lot.lastDay] += lot.free
        receipts = {r.day: r.scheduled for r in m.demand}
        for day in range(snapshot.horizon):
            if monotonic_ns() >= deadline:
                raise TimeoutError("verification deadline")
            opening = inventory.total()
            expired = inventory.pop(day - 1, 0)
            incoming = receipts.get(day, 0)
            inventory[snapshot.horizon] += incoming
            gross = demand[m.sku, day]
            required = max(0, gross + m.safety - inventory.total())
            if not any((expired, incoming, gross, required)):
                continue
            r = remaining.pop((m.sku, day), None)
            if r is None or (r.gross, r.scheduled, r.expired, r.opening, r.net) != (
                gross,
                incoming,
                expired,
                opening,
                required,
            ):
                raise ValueError("missing period or invalid net requirement")
            inventory[snapshot.horizon] += r.planned
            unused = gross
            for expiry in sorted(inventory):
                take = min(unused, inventory[expiry])
                inventory[expiry] -= take
                unused -= take
                if unused == 0:
                    break
            if (
                r.unmet != unused
                or r.closing != inventory.total()
                or (unused and r.warning != "NO_EFFECTIVE_BOM")
            ):
                raise ValueError("material balance")
    if remaining:
        raise ValueError("extraneous periods")
