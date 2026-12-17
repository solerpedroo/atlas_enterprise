"""ALG-05. Integer mm and g; x across, y up, z away from the door."""

from typing import Annotated, Literal, Self

from pydantic import ConfigDict, Field, model_validator

from .jobs import Strict

Key = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
Coord = Annotated[int, Field(ge=0, le=30000)]
Length = Annotated[int, Field(gt=0, le=30000)]
Side = Annotated[int, Field(gt=0, le=5000)]
Temperature = Literal["AMBIENT", "CHILLED", "FROZEN"]
Rotation = Literal["XYZ", "ZYX", "XZY", "YXZ", "YZX", "ZXY"]
Reason = Literal[
    "TEMPERATURE",
    "MASS_LIMIT",
    "DIMENSIONS",
    "ORIENTATION",
    "DOOR",
    "ZONE_LIMIT",
    "NO_POSITION",
    "TIME_LIMIT",
]
Method = Literal["FIRST_FIT", "EXTREME_VOLUME", "EXTREME_MASS"]


class Record(Strict):
    model_config = ConfigDict(revalidate_instances="always")


class Vehicle(Record):
    id: Key
    widthMm: Side
    heightMm: Side
    depthMm: Length
    payloadG: int = Field(gt=0, le=100_000_000)
    temperature: Temperature


class Item(Record):
    id: Key
    widthMm: int = Field(gt=0, le=20000)
    heightMm: int = Field(gt=0, le=20000)
    depthMm: int = Field(gt=0, le=20000)
    grossG: int = Field(gt=0, le=1_000_000_000)
    fragile: bool
    orientation: Literal["FIXED", "UPRIGHT", "FREE"]
    maxStackG: int = Field(ge=0, le=1_000_000_000)
    temperature: Temperature
    stackGroup: Key = "DEFAULT"
    minSupportPercent: int = Field(default=100, ge=100, le=100)
    stop: int = Field(default=1, ge=1, le=10000)
    priority: int = Field(default=0, ge=0, le=1000)

    @model_validator(mode="after")
    def check_fragile(self) -> Self:
        if self.fragile and self.maxStackG:
            raise ValueError("fragile unit cannot carry a top load")
        return self


class Door(Record):
    """Floor-level opening at z=0. Omission means a full-width, full-height door."""

    x: Coord = 0
    widthMm: Side
    heightMm: Side


class Zone(Record):
    """Half-open longitudinal bands starting at zero or the preceding endMm."""

    endMm: Length
    maxMassG: int = Field(ge=0, le=100_000_000)


class Box(Record):
    x: Coord
    y: Coord
    z: Coord
    widthMm: Side
    heightMm: Side
    depthMm: Length


class CargoInput(Record):
    vehicle: Vehicle
    items: list[Item] = Field(min_length=1, max_length=200)
    door: Door | None = None
    obstacles: list[Box] = Field(default_factory=list, max_length=32)
    zones: list[Zone] = Field(default_factory=list, max_length=16)
    requireAccess: bool = True
    seed: int = Field(default=42, ge=0, le=999999999)
    timeLimitMs: int = Field(default=10000, ge=1, le=30000)

    @model_validator(mode="after")
    def check_layout(self) -> Self:
        if len({i.id for i in self.items}) != len(self.items):
            raise ValueError("duplicate unit")
        v = self.vehicle
        if self.door and (
            self.door.x + self.door.widthMm > v.widthMm
            or self.door.heightMm > v.heightMm
        ):
            raise ValueError("door outside compartment")
        end = 0
        for zone in self.zones:
            if zone.endMm <= end:
                raise ValueError("zones must be strictly ordered")
            end = zone.endMm
        if self.zones and end != v.depthMm:
            raise ValueError("zones must cover compartment")
        for index, b in enumerate(self.obstacles):
            if (
                b.x + b.widthMm > v.widthMm
                or b.y + b.heightMm > v.heightMm
                or b.z + b.depthMm > v.depthMm
            ):
                raise ValueError("obstacle outside compartment")
            for a in self.obstacles[:index]:
                if (
                    a.x < b.x + b.widthMm
                    and b.x < a.x + a.widthMm
                    and a.y < b.y + b.heightMm
                    and b.y < a.y + a.heightMm
                    and a.z < b.z + b.depthMm
                    and b.z < a.z + a.depthMm
                ):
                    raise ValueError("overlapping obstacles")
        return self


class Pose(Box):
    id: Key
    rotation: Rotation


class Placement(Pose):
    """The plan lists placements in loading order."""

    supportIds: list[Key] = Field(max_length=200)
    supportAreaMm2: int = Field(gt=0)
    topLoadG: int = Field(ge=0)


class Omission(Record):
    id: Key
    reason: Reason


class Center(Record):
    x: float
    y: float
    z: float


class Objective(Record):
    missedPriority: int = Field(ge=0)
    missingCount: int = Field(ge=0)
    missingVolumeMm3: int = Field(ge=0)

    def key(self) -> tuple[int, int, int]:
        return self.missedPriority, self.missingCount, self.missingVolumeMm3


class CargoPlan(Record):
    placements: list[Placement] = Field(max_length=200)
    unloadOrder: list[Key] = Field(max_length=200)
    omitted: list[Omission] = Field(max_length=200)
    massG: int = Field(ge=0)
    volumeMm3: int = Field(ge=0)
    usableVolumeMm3: int = Field(ge=0)
    massFillPpm: int = Field(ge=0, le=1_000_000)
    volumeFillPpm: int | None = Field(ge=0, le=1_000_000)
    centerMm: Center | None
    zoneMassG: list[int] = Field(min_length=1, max_length=16)
    objective: Objective


class CargoResult(Record):
    algorithmId: Literal["ALG-05"] = "ALG-05"
    version: Literal["1.0"] = "1.0"
    inputHash: str = Field(pattern=r"^[a-f0-9]{64}$")
    seed: int
    timeLimitMs: int
    status: Literal["FEASIBLE", "PARTIAL", "UNKNOWN"]
    termination: Literal["COMPLETED", "TIME_LIMIT"]
    selected: Method
    baseline: CargoPlan
    proposal: CargoPlan
    checks: list[str]
