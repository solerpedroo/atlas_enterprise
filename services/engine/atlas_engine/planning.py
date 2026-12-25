"""Strict contracts for ALG-03 (network allocation) and ALG-09 (integrated multi-pass planning)."""

from typing import Annotated, Literal

from pydantic import Field, model_validator

from .jobs import Strict
from .scheduling import Code

NonNeg = Annotated[int, Field(ge=0, le=1_000_000_000)]
Pos = Annotated[int, Field(ge=1, le=1_000_000_000)]


class PlanningSupply(Strict):
    site: Code
    sku: Code
    available: NonNeg
    unitCostCents: NonNeg = 0


class PlanningSupplierOffer(Strict):
    supplier: Code
    site: Code
    sku: Code
    leadDays: Annotated[int, Field(ge=0, le=365)]
    moq: Pos = 1
    multiple: Pos = 1
    capacity: NonNeg
    unitCostCents: NonNeg


class PlanningBomEdge(Strict):
    parentSku: Code
    componentSku: Code
    qtyPerUnit: Pos


class PlanningMachine(Strict):
    site: Code
    sku: Code
    minutesPerUnit: Pos
    capacityMinutesPerDay: Pos
    productionCostCents: NonNeg = 0
    unavailableDays: list[Annotated[int, Field(ge=0, le=365)]] = Field(
        default_factory=list
    )


class PlanningLane(Strict):
    id: Code
    source: Code
    destination: Code
    mode: Literal["ROAD", "SEA"]
    transitDays: Annotated[int, Field(ge=0, le=90)]
    capacityUnitsPerDay: Pos
    unitCostCents: NonNeg
    blocked: bool = False


class PlanningDemand(Strict):
    orderId: Code
    site: Code
    sku: Code
    quantity: Pos
    dueDay: Annotated[int, Field(ge=0, le=365)]
    priority: Annotated[int, Field(ge=1, le=5)]
    mode: Literal["DOMESTIC", "EXPORT"] = "DOMESTIC"
    frozen: bool = False
    allowLate: bool = True
    latenessPenaltyCents: NonNeg = 5000
    unmetPenaltyCents: NonNeg = 50000


class PlanningSnapshot(Strict):
    horizonDays: Annotated[int, Field(ge=1, le=90)]
    freezeDays: Annotated[int, Field(ge=0, le=30)] = 0
    maxPasses: Annotated[int, Field(ge=1, le=5)] = 3
    seed: int = 42
    timeLimitMs: Annotated[int, Field(ge=100, le=30000)] = 5000
    supplies: list[PlanningSupply] = Field(default_factory=list, max_length=2000)
    offers: list[PlanningSupplierOffer] = Field(default_factory=list, max_length=2000)
    bom: list[PlanningBomEdge] = Field(default_factory=list, max_length=1000)
    machines: list[PlanningMachine] = Field(default_factory=list, max_length=500)
    lanes: list[PlanningLane] = Field(default_factory=list, max_length=1000)
    demands: list[PlanningDemand] = Field(min_length=1, max_length=2000)
    priorPlanOrderIds: list[Code] = Field(default_factory=list, max_length=2000)

    @model_validator(mode="after")
    def validate_unique(self) -> "PlanningSnapshot":
        if len({d.orderId for d in self.demands}) != len(self.demands):
            raise ValueError("duplicate demand orderId")
        if len({ln.id for ln in self.lanes}) != len(self.lanes):
            raise ValueError("duplicate lane id")
        return self


class PurchaseProposal(Strict):
    supplier: Code
    site: Code
    sku: Code
    quantity: Pos
    orderDay: int
    arrivalDay: int
    costCents: NonNeg


class ProductionProposal(Strict):
    site: Code
    sku: Code
    day: int
    quantity: Pos
    minutesUsed: Pos
    costCents: NonNeg


class TransferProposal(Strict):
    laneId: Code
    source: Code
    destination: Code
    sku: Code
    day: int
    arrivalDay: int
    quantity: Pos
    costCents: NonNeg


class AllocationProposal(Strict):
    orderId: Code
    site: Code
    sku: Code
    allocated: NonNeg
    unmet: NonNeg
    deliveryDay: int | None
    lateDays: NonNeg
    frozenPreserved: bool = False


class UnmetReason(Strict):
    orderId: Code
    sku: Code
    shortage: Pos
    reasonCode: Literal[
        "NO_SUPPLY_OR_OFFER",
        "MACHINE_CAPACITY",
        "LANE_CAPACITY_OR_BLOCKED",
        "HORIZON_LEAD_TIME",
        "FROZEN_LOCKED",
    ]
    explanation: str


class PlanningScore(Strict):
    unmetPriorityUnits: NonNeg
    unmetUnits: NonNeg
    lateDaysTotal: NonNeg
    purchaseCostCents: NonNeg
    productionCostCents: NonNeg
    transportCostCents: NonNeg
    latenessPenaltyCents: NonNeg
    unmetPenaltyCents: NonNeg
    totalOperationalCostCents: NonNeg
    planChanges: NonNeg
    fillRatePct: float

    def lex_key(self) -> tuple[int, int, int, int]:
        return (
            self.unmetPriorityUnits,
            self.latenessPenaltyCents,
            self.totalOperationalCostCents,
            self.planChanges,
        )


class PlanningAlternative(Strict):
    name: Literal["BASELINE_GREEDY", "DECOMPOSED_CPSAT"]
    status: Literal["FEASIBLE", "INFEASIBLE", "UNKNOWN"]
    passesExecuted: int
    purchases: list[PurchaseProposal]
    productions: list[ProductionProposal]
    transfers: list[TransferProposal]
    allocations: list[AllocationProposal]
    unmet: list[UnmetReason]
    score: PlanningScore
    explanations: list[str]


class PlanningResult(Strict):
    algorithmId: Literal["ALG-09"] = "ALG-09"
    version: Literal[1] = 1
    inputHash: str
    seed: int
    durationMs: NonNeg
    timeLimitMs: Pos
    status: Literal["FEASIBLE", "INFEASIBLE", "UNKNOWN"]
    selected: Literal["BASELINE_GREEDY", "DECOMPOSED_CPSAT"] | None
    reason: str | None
    decompositionNotice: Literal[
        "Decomposição coordenada por horizonte (até 3 passes); sem garantia de ótimo global"
    ] = "Decomposição coordenada por horizonte (até 3 passes); sem garantia de ótimo global"
    proposal: PlanningAlternative
    baseline: PlanningAlternative
    violations: list[str]
