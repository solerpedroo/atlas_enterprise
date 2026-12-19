"""ALG-04: immutable snapshot. Integer seconds relative to a common UTC origin."""

from hashlib import sha256
from typing import Annotated, Literal

from pydantic import ConfigDict, Field, model_validator

from .jobs import Strict
from .road_matrix import Code

Second = Annotated[int, Field(ge=0, le=2_678_400)]
Mass = Annotated[int, Field(gt=0, le=1_000_000_000)]
Volume = Annotated[int, Field(gt=0, le=1_000_000_000_000)]
Kind = Literal["PICKUP", "DROPOFF"]
Reason = Literal[
    "NO_ELIGIBLE_VEHICLE",
    "CAPACITY",
    "NO_PATH",
    "TIME_WINDOW",
    "SHIFT_OR_TRIP_LIMIT",
    "NOT_SELECTED",
]

# LCM(1,000 m/km, 3,600 s/h). Retain fractions until trip close.
SCALE = 18_000


class Value(Strict):
    model_config = ConfigDict(frozen=True)


class Window(Value):
    startS: Second
    endS: Second

    @model_validator(mode="after")
    def ordered(self) -> "Window":
        if self.startS >= self.endS:
            raise ValueError("empty or reversed window")
        return self


class Vehicle(Value):
    """One trip per prequalified pair. Blocks include breaks and maintenance."""

    id: Code
    driverId: Code
    depot: Code
    shift: Window
    unavailable: tuple[Window, ...] = Field(default=(), max_length=32)
    payloadG: Mass
    volumeMm3: Volume
    fixedCents: int = Field(ge=0, le=100_000_000)
    kmCents: int = Field(ge=0, le=1_000_000)
    hourCents: int = Field(ge=0, le=1_000_000)
    returnToDepot: bool = True
    maxTripS: int = Field(default=86_400, gt=0, le=86_400)
    maxDriveS: int = Field(default=86_400, gt=0, le=86_400)
    maxMeters: int = Field(default=2_000_000, gt=0, le=10_000_000)

    @model_validator(mode="after")
    def one_day(self) -> "Vehicle":
        if self.shift.endS - self.shift.startS > 86_400:
            raise ValueError("shift exceeds 24 h")
        return self


class Stop(Value):
    site: Code
    window: Window  # Entire service must fit, unless late completion is priced.
    serviceS: int = Field(gt=0, le=86_400)
    lateCentsPerS: int = Field(default=0, ge=0, le=10_000)


class Shipment(Value):
    id: Code
    pickup: Stop
    dropoff: Stop
    massG: Mass
    volumeMm3: Volume
    priority: int = Field(default=1, ge=1, le=100)
    # None allows the entire fleet; () explicitly allows nobody.
    eligibleVehicles: tuple[Code, ...] | None = Field(default=None, max_length=32)

    def allows(self, vehicle: Vehicle) -> bool:
        return self.eligibleVehicles is None or vehicle.id in self.eligibleVehicles


class RoutingProblem(Value):
    vehicles: tuple[Vehicle, ...] = Field(min_length=1, max_length=32)
    shipments: tuple[Shipment, ...] = Field(min_length=1, max_length=64)
    timeLimitMs: int = Field(default=5_000, ge=1, le=30_000)
    seed: int = Field(default=42, ge=0, le=999_999_999)

    @model_validator(mode="after")
    def references(self) -> "RoutingProblem":
        ids = {v.id for v in self.vehicles}
        if len(ids) != len(self.vehicles) or len(
            {v.driverId for v in self.vehicles}
        ) != len(ids):
            raise ValueError("duplicate vehicle or driver")
        if len({s.id for s in self.shipments}) != len(self.shipments):
            raise ValueError("duplicate shipment")
        for s in self.shipments:
            allowed = s.eligibleVehicles or ()
            if len(set(allowed)) != len(allowed) or not ids.issuperset(allowed):
                raise ValueError("invalid vehicle eligibility")
        if len(self.sites()) > 128:
            raise ValueError("road matrix site limit")
        # Leave headroom for signed int64 search arithmetic.
        if (
            self.omission_cents()
            * (1 + sum(s.priority for s in self.shipments))
            * SCALE
            >= 2**61
        ):
            raise ValueError("routing objective overflow")
        return self

    def sites(self) -> tuple[str, ...]:
        return tuple(
            sorted(
                {v.depot for v in self.vehicles}
                | {p.site for s in self.shipments for p in (s.pickup, s.dropoff)}
            )
        )

    def digest(self, road_hash: str) -> str:
        return sha256((road_hash + self.model_dump_json()).encode()).hexdigest()

    def omission_cents(self) -> int:
        """One missed priority point outweighs all possible operating and late costs."""
        bound = 1
        for v in self.vehicles:
            bound += (
                v.fixedCents
                + (v.kmCents * v.maxMeters + 999) // 1000
                + (v.hourCents * v.maxTripS + 3599) // 3600
            )
        last = max(v.shift.endS for v in self.vehicles)
        return bound + sum(
            max(0, last - p.window.endS) * p.lateCentsPerS
            for s in self.shipments
            for p in (s.pickup, s.dropoff)
        )


class Visit(Value):
    shipmentId: Code
    kind: Kind
    site: Code
    arrivalS: Second
    startS: Second
    endS: Second
    meters: int
    loadG: int
    loadMm3: int


class Trip(Value):
    vehicleId: Code
    driverId: Code
    departureS: Second
    endS: Second
    visits: tuple[Visit, ...] = Field(min_length=2, max_length=128)
    meters: int
    emptyMeters: int
    driveS: int
    waitS: int
    serviceS: int
    costCents: int
    lateCents: int


class Unassigned(Value):
    shipmentId: Code  # Covers both stops; partial service is never allowed.
    reason: Reason


class Plan(Value):
    trips: tuple[Trip, ...] = Field(max_length=32)
    unassigned: tuple[Unassigned, ...] = Field(max_length=64)
    costCents: int
    lateCents: int
    omissionCents: int
    objectiveScaled: int

    def key(self) -> tuple[int, int, int]:
        return self.omissionCents, self.lateCents, self.costCents


class Proposal(Value):
    algorithmId: Literal["ALG-04"] = "ALG-04"
    version: Literal[1, 2] = 2
    notice: Literal["Rede sintética — não utilizar para navegação"] = (
        "Rede sintética — não utilizar para navegação"
    )
    inputHash: str
    roadHash: str
    seed: int
    timeLimitMs: int
    durationMs: int
    status: Literal["FEASIBLE", "PARTIAL", "UNKNOWN"]
    solverStatus: str
    selected: Literal["BASELINE", "OR_TOOLS"] | None
    reason: Literal["TIME_LIMIT", "BASELINE_BETTER", "NO_GAIN", "NO_SOLUTION"] | None
    baseline: Plan | None
    solver: Plan | None
