"""Bounded, non-preemptive quay calls. Integer seconds from a common origin."""

from typing import Literal

from pydantic import Field, model_validator

from .jobs import Strict
from .scheduling import Code, Second, Window


class Resource(Strict):
    id: Code
    unavailable: list[Window] = Field(max_length=128)


class Berth(Resource):
    lengthMm: int = Field(ge=1000, le=1_000_000)


class Crane(Resource):
    liftG: int = Field(ge=1, le=200_000_000)
    berths: list[Code] = Field(min_length=1, max_length=32)


class Vessel(Resource):
    lengthMm: int = Field(ge=1000, le=1_000_000)
    teu: int = Field(ge=1, le=50_000)


class Lift(Strict):
    container: Code
    feet: Literal[20, 40]
    grossG: int = Field(ge=1, le=100_000_000)
    seconds: int = Field(ge=1, le=86400)


class Call(Strict):
    id: Code
    vessel: Code
    arrival: Second
    latestEnd: Second
    lifts: list[Lift] = Field(min_length=1, max_length=500)


class Quay(Strict):
    horizon: int = Field(ge=1, le=2_678_400)
    seed: int = Field(ge=0, le=999_999_999)
    timeLimitMs: int = Field(ge=1, le=30000)
    berths: list[Berth] = Field(min_length=1, max_length=32)
    cranes: list[Crane] = Field(min_length=1, max_length=64)
    vessels: list[Vessel] = Field(min_length=1, max_length=100)
    calls: list[Call] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def validate_resources(self) -> "Quay":
        assets = [*self.berths, *self.cranes, *self.vessels]
        if len(set(x.id for x in assets)) != len(assets):
            raise ValueError("duplicate resource")
        for asset in assets:
            last = 0
            for span in sorted(asset.unavailable, key=lambda w: w.start):
                if not last <= span.start < span.end <= self.horizon:
                    raise ValueError("invalid or overlapping blackouts")
                last = span.end
        berth_ids = {b.id for b in self.berths}
        for crane in self.cranes:
            if (
                len(set(crane.berths)) != len(crane.berths)
                or not set(crane.berths) <= berth_ids
            ):
                raise ValueError("invalid reach")
        if len({c.id for c in self.calls}) != len(self.calls):
            raise ValueError("duplicate call")
        vessels = {v.id for v in self.vessels}
        units = set()
        for call in self.calls:
            if (
                not call.arrival < call.latestEnd <= self.horizon
                or call.vessel not in vessels
            ):
                raise ValueError("invalid call")
            for lift in call.lifts:
                if lift.container in units:
                    raise ValueError("duplicate container")
                units.add(lift.container)
        if (
            len(units) > 5000
            or len(self.calls) * sum(len(c.berths) for c in self.cranes) > 6000
        ):
            raise ValueError("quay model size limit")
        return self


class Allocation(Strict):
    call: Code
    berth: Code
    crane: Code
    start: Second
    end: Second


class QuayScore(Strict):
    waitingS: int
    movements: int
    makespanS: int

    def key(self) -> tuple[int, int]:
        return self.waitingS, self.makespanS


class QuayPlan(Strict):
    algorithmId: Literal["ALG-07-QUAY"] = "ALG-07-QUAY"
    version: Literal[1] = 1
    inputHash: str
    durationMs: int
    seed: int
    timeLimitMs: int
    status: Literal["OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN"]
    reason: Literal["TIME_LIMIT", "NO_SCHEDULE", "BASELINE_BETTER"] | None
    selected: Literal["FIRST_AVAILABLE", "CP_SAT"] | None
    allocations: list[Allocation]
    baseline: list[Allocation]
    score: QuayScore | None
    baselineScore: QuayScore | None
    missing: list[Code]
    objectiveBound: float | None
