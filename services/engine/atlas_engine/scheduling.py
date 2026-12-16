"""Finite-capacity shop model. Times are integer seconds from the schedule origin."""

from typing import Annotated

from pydantic import Field, model_validator

from .jobs import Strict

Code = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9._-]+$")]
Second = Annotated[int, Field(ge=0, le=2_678_400)]


class Window(Strict):
    start: Second
    end: Second


class Machine(Strict):
    id: Code
    family: Code | None
    capacity: int = Field(ge=1, le=1_000_000)
    shifts: list[Window] = Field(max_length=100)
    unavailable: list[Window] = Field(max_length=100)


class Choice(Strict):
    machine: Code
    unitS: int = Field(ge=1, le=86400)
    setupS: int = Field(ge=0, le=86400)


class Operation(Strict):
    id: Code
    alternatives: list[Choice] = Field(min_length=1, max_length=16)


class Work(Strict):
    id: Code
    family: Code
    quantity: int = Field(ge=1, le=1_000_000)
    release: Second
    due: Second
    hardDue: bool
    operations: list[Operation] = Field(min_length=1, max_length=32)


class Shop(Strict):
    horizon: int = Field(ge=1, le=2_678_400)
    seed: int = Field(ge=0, le=999999999)
    timeLimitMs: int = Field(ge=1, le=30000)
    machines: list[Machine] = Field(min_length=1, max_length=64)
    orders: list[Work] = Field(min_length=1, max_length=150)

    @model_validator(mode="after")
    def dimensions(self) -> "Shop":
        counts = {m.id: 0 for m in self.machines}
        if len(counts) != len(self.machines) or len({j.id for j in self.orders}) != len(
            self.orders
        ):
            raise ValueError("duplicate machine or job")
        for m in self.machines:
            for span in m.shifts + m.unavailable:
                if span.start >= span.end or span.end > self.horizon:
                    raise ValueError("invalid machine calendar")
            shifts = sorted(m.shifts, key=lambda w: w.start)
            if any(a.end > b.start for a, b in zip(shifts, shifts[1:])):
                raise ValueError("overlapping shifts")
        ids = set()
        for job in self.orders:
            if job.release > self.horizon or job.due > self.horizon:
                raise ValueError("outside horizon")
            for op in job.operations:
                options = {x.machine for x in op.alternatives}
                if (
                    op.id in ids
                    or len(options) != len(op.alternatives)
                    or not counts.keys() >= options
                ):
                    raise ValueError("invalid operation or alternatives")
                ids.add(op.id)
                for key in options:
                    counts[key] += 1
        if (
            len(ids) > 150
            or sum(counts.values()) > 600
            or sum(n * n for n in counts.values()) > 50000
        ):
            raise ValueError("model size limit")
        return self


class Slot(Strict):
    operation: Code
    machine: Code
    start: Second
    setupS: Second
    end: Second


class Score(Strict):
    tardinessS: int
    makespanS: int

    def key(self) -> tuple[int, int]:
        return self.tardinessS, self.makespanS
