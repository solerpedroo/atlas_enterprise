"""Discrete yard columns, one-based coordinates and indivisible container moves."""

from typing import Annotated, Literal

from pydantic import Field, model_validator

from .jobs import Strict
from .scheduling import Code

Feet = Literal[20, 40]
Mass = Annotated[int, Field(ge=1, le=100_000_000)]


class Block(Strict):
    id: Code
    bays: int = Field(ge=1, le=100)
    rows: int = Field(ge=1, le=32)
    tiers: int = Field(ge=1, le=10)
    feet: Feet
    maxGrossG: Mass
    maxHeightMm: int = Field(ge=2591, le=4000)


class Position(Strict):
    block: Code
    bay: int = Field(ge=1, le=100)
    row: int = Field(ge=1, le=32)
    tier: int = Field(ge=1, le=10)


class Unit(Strict):
    id: Code
    feet: Feet
    heightMm: Literal[2591, 2896]
    grossG: Mass
    position: Position | None


class Task(Strict):
    kind: Literal["STORE", "RETRIEVE"]
    container: Code


class Yard(Strict):
    blocks: list[Block] = Field(min_length=1, max_length=64)
    containers: list[Unit] = Field(min_length=1, max_length=10000)
    tasks: list[Task] = Field(min_length=1, max_length=500)
    timeLimitMs: int = Field(ge=1, le=10000)

    @model_validator(mode="after")
    def consistency(self) -> "Yard":
        if (
            len({b.id for b in self.blocks}) != len(self.blocks)
            or sum(b.bays * b.rows for b in self.blocks) > 8192
        ):
            raise ValueError("duplicate block or yard too large")
        units = {u.id: u for u in self.containers}
        if len(units) != len(self.containers):
            raise ValueError("duplicate container")
        stored = {u.id for u in self.containers if u.position}
        seen = set(stored)
        for task in self.tasks:
            if task.container not in units:
                raise ValueError("unknown container")
            if task.kind == "STORE":
                if task.container in seen:
                    raise ValueError("duplicate store")
                seen.add(task.container)
                stored.add(task.container)
            else:
                if task.container not in stored:
                    raise ValueError("not in yard")
                stored.remove(task.container)
        if seen != units.keys():
            raise ValueError("unassigned inbound container")
        return self


class Move(Strict):
    kind: Literal["STORE", "RETRIEVE", "REHANDLE"]
    container: Code
    source: Position | None
    target: Position | None


class YardScore(Strict):
    movements: int
    rehandles: int
    completed: int


class YardPlan(Strict):
    algorithmId: Literal["ALG-07-YARD"] = "ALG-07-YARD"
    version: Literal[1] = 1
    inputHash: str
    durationMs: int
    timeLimitMs: int
    status: Literal["FEASIBLE", "UNKNOWN"]
    selected: Literal["FIRST_AVAILABLE", "DEPARTURE_ORDER"] | None
    reason: Literal["TIME_LIMIT", "NO_PLACEMENT_FOUND"] | None
    moves: list[Move]
    score: YardScore | None
    baseline: list[Move]
    baselineScore: YardScore | None
    pending: list[Task]
