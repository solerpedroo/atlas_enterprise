"""Bounded daily material requirements. Receipts are proposals, never stock events."""

from datetime import date
from graphlib import CycleError, TopologicalSorter
from time import monotonic_ns
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator

from .jobs import Strict

MAX_QUANTITY = 9_007_199_254_740_991
Quantity = Annotated[int, Field(ge=0, le=MAX_QUANTITY)]
Positive = Annotated[int, Field(ge=1, le=1_000_000)]
Sku = Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9._-]+$")]


class CyclicHorizon(ValueError):
    pass


class Lot(Strict):
    free: Quantity
    lastDay: int = Field(ge=0, le=366)


class Demand(Strict):
    day: int = Field(ge=0, lt=366)
    required: Quantity
    scheduled: Quantity


class Recipe(Strict):
    id: UUID
    start: int = Field(ge=0, lt=366)
    yieldBps: int = Field(ge=1, le=10000)
    components: dict[Sku, Positive] = Field(min_length=1, max_length=100)


class Material(Strict):
    productId: UUID | None = None
    offerId: UUID | None = None
    sku: Sku
    leadDays: int = Field(ge=0, le=3650)
    safety: Quantity
    minimum: Positive
    multiple: Positive
    lots: list[Lot] = Field(max_length=367)
    demand: list[Demand] = Field(max_length=366)
    recipes: list[Recipe] = Field(max_length=366)


class Snapshot(Strict):
    start: date
    horizon: int = Field(ge=1, le=366)
    seed: int = Field(ge=0, le=999999999)
    timeLimitMs: int = Field(ge=1, le=10000)
    items: list[Material] = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def dimensions(self) -> "Snapshot":
        known = {m.sku for m in self.items}
        if len(known) != len(self.items) or len(known) * self.horizon > 20000:
            raise ValueError("duplicate SKU or excessive matrix")
        ids: set[UUID] = set()
        edges = 0
        for m in self.items:
            days = {r.day for r in m.demand}
            if len(days) != len(m.demand) or any(d >= self.horizon for d in days):
                raise ValueError("invalid demand calendar")
            if any(lot.lastDay > self.horizon for lot in m.lots):
                raise ValueError("expiry beyond snapshot")
            last = -1
            for b in m.recipes:
                if (
                    b.start <= last
                    or b.start >= self.horizon
                    or b.id in ids
                    or not known.issuperset(b.components)
                ):
                    raise ValueError("invalid BOM revision or reference")
                ids.add(b.id)
                last = b.start
                edges += len(b.components)
        if edges > 10000:
            raise ValueError("excessive BOM")
        return self


class Period(Strict):
    sku: Sku
    day: int
    opening: Quantity
    expired: Quantity
    scheduled: Quantity
    gross: Quantity
    net: Quantity
    planned: Quantity
    closing: Quantity
    unmet: Quantity
    kind: Literal["BUY", "MAKE", "NONE"]
    releaseDay: int | None
    bomId: UUID | None
    starts: Quantity
    warning: Literal["LEAD_TIME", "NO_EFFECTIVE_BOM"] | None


def check_time(deadline: int) -> None:
    if monotonic_ns() >= deadline:
        raise TimeoutError("material requirements time limit")


def explode(snapshot: Snapshot, deadline: int) -> list[Period]:
    items = {m.sku: m for m in snapshot.items}
    order: TopologicalSorter[str] = TopologicalSorter()
    for sku in sorted(items):
        order.add(sku)
        for recipe in items[sku].recipes:
            for component in sorted(recipe.components):
                order.add(component, sku)
    try:
        sequence = list(order.static_order())
    except CycleError as exc:
        raise CyclicHorizon("cyclic dependencies across planning horizon") from exc
    gross = {sku: [0] * snapshot.horizon for sku in items}
    result = []
    for sku in sequence:
        item = items[sku]
        days = {r.day: r for r in item.demand}
        lots = [0] * (snapshot.horizon + 1)
        for lot in item.lots:
            lots[lot.lastDay] += lot.free
        balance = sum(lots)
        index = 0
        recipe_index = -1
        for day in range(snapshot.horizon):
            check_time(deadline)
            opening = balance
            expired = lots[day - 1] if day else 0
            if day:
                lots[day - 1] = 0
            index = max(index, day)
            demand = days.get(day)
            required = gross[sku][day] + (demand.required if demand else 0)
            incoming = demand.scheduled if demand else 0
            available = opening - expired + incoming
            net = max(0, required + item.safety - available)
            planned = starts = 0
            kind: Literal["BUY", "MAKE", "NONE"] = "NONE"
            warning: Literal["LEAD_TIME", "NO_EFFECTIVE_BOM"] | None = None
            release = None
            recipe_id = None
            if net:
                size = max(net, item.minimum)
                planned = ((size + item.multiple - 1) // item.multiple) * item.multiple
                release = day - item.leadDays
                if release < 0:
                    warning = "LEAD_TIME"
                if item.recipes:
                    kind = "MAKE"
                    # Freeze the recipe effective at the earliest possible start.
                    start = max(release, 0)
                    while (
                        recipe_index + 1 < len(item.recipes)
                        and item.recipes[recipe_index + 1].start <= start
                    ):
                        recipe_index += 1
                    if recipe_index < 0:
                        warning = "NO_EFFECTIVE_BOM"
                        planned = 0
                    else:
                        recipe = item.recipes[recipe_index]
                        recipe_id = recipe.id
                        starts = (
                            planned * 10000 + recipe.yieldBps - 1
                        ) // recipe.yieldBps
                        for child, units in recipe.components.items():
                            gross[child][start] += starts * units
                else:
                    kind = "BUY"
            lots[-1] += incoming + planned
            left = required
            while left and index < len(lots):
                used = min(lots[index], left)
                lots[index] -= used
                left -= used
                if not lots[index]:
                    index += 1
            # A depleted non-expiring bucket may receive stock again tomorrow.
            index = min(index, snapshot.horizon)
            balance = available + planned - required + left
            if max(opening, required, planned, starts, balance) > MAX_QUANTITY:
                raise OverflowError("unsafe material quantity")
            if expired or incoming or required or net:
                result.append(
                    Period(
                        sku=sku,
                        day=day,
                        opening=opening,
                        expired=expired,
                        scheduled=incoming,
                        gross=required,
                        net=net,
                        planned=planned,
                        closing=balance,
                        unmet=left,
                        kind=kind,
                        releaseDay=release,
                        bomId=recipe_id,
                        starts=starts,
                        warning=warning,
                    )
                )
    return sorted(result, key=lambda r: (r.day, r.sku))
