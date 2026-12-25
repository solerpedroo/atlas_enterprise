"""Strict contracts for ALG-08 discrete-event simulation (SimPy, SIM-01..06, S00..S09)."""

from typing import Annotated, Literal

from pydantic import Field

from .jobs import Strict

NonNeg = Annotated[int, Field(ge=0, le=1_000_000_000)]
Pos = Annotated[int, Field(ge=1, le=1_000_000_000)]

SimScenarioCode = Literal[
    "S00", "S01", "S02", "S03", "S04", "S05", "S06", "S07", "S08", "S09", "CUSTOM"
]


class SimIntervention(Strict):
    supplierDelayHours: Annotated[int, Field(ge=0, le=336)] = 0
    machineOutageStartHour: Annotated[int, Field(ge=0, le=720)] | None = None
    machineOutageDurationHours: Annotated[int, Field(ge=0, le=168)] = 0
    vehicleUnavailableCount: Annotated[int, Field(ge=0, le=50)] = 0
    vehicleUnavailableAtHour: Annotated[int, Field(ge=0, le=720)] = 0
    demandMultiplierPct: Annotated[int, Field(ge=10, le=500)] = 100
    cdStagingCapacityPct: Annotated[int, Field(ge=10, le=200)] = 100
    berthDelayHours: Annotated[int, Field(ge=0, le=168)] = 0
    blockedRoadLane: bool = False
    infeasibleZeroSupply: bool = False


class SimSnapshot(Strict):
    scenarioCode: SimScenarioCode = "S00"
    horizonHours: Annotated[int, Field(ge=4, le=720)] = 168
    seed: int = 42
    replicas: Annotated[int, Field(ge=1, le=30)] = 1
    checkpointIntervalHours: Annotated[int, Field(ge=1, le=168)] = 24
    maxStoredEvents: Annotated[int, Field(ge=50, le=5000)] = 400
    ordersPerHour: Annotated[int, Field(ge=1, le=50)] = 1
    baseStockUnits: NonNeg = 80
    initialOrderBatchQty: Pos = 4
    machineCount: Annotated[int, Field(ge=0, le=50)] = 2
    cdStagingSlots: Annotated[int, Field(ge=1, le=100)] = 4
    vehicleCount: Annotated[int, Field(ge=0, le=50)] = 3
    portBerthCount: Annotated[int, Field(ge=1, le=20)] = 2
    roadTransitHours: Annotated[float, Field(ge=0.5, le=72.0)] = 4.0
    seaTransitHours: Annotated[float, Field(ge=1.0, le=240.0)] = 18.0
    unitMaterialCostCents: NonNeg = 2000
    unitConversionCostCents: NonNeg = 500
    unitTransportCostCents: NonNeg = 300
    portHandlingCents: NonNeg = 1500
    intervention: SimIntervention = Field(default_factory=SimIntervention)


class SimEvent(Strict):
    seq: Pos
    simTimeHours: float
    entity: str
    source: Literal[
        "DEMAND",
        "SUPPLY",
        "FACTORY",
        "WAREHOUSE",
        "TRANSPORT",
        "PORT",
        "INTERVENTION",
    ]
    kind: str
    site: str
    payload: dict[str, int | float | str | bool]


class SimCheckpoint(Strict):
    simTimeHours: float
    lastSeq: NonNeg
    stateHash: str
    inventoryUnits: NonNeg
    ordersCreated: NonNeg
    ordersDelivered: NonNeg
    ordersUnmet: NonNeg
    factoryQueue: NonNeg
    cdQueue: NonNeg
    portQueue: NonNeg
    vehiclesBusy: NonNeg
    cumulativeCostCents: NonNeg
    activeAlerts: list[str]


class SimKpiSummary(Strict):
    otifPct: float
    fillRatePct: float
    avgLeadTimeHours: float
    p95LeadTimeHours: float
    throughputUnits: NonNeg
    factoryUtilPct: float
    cdQueueMax: NonNeg
    portDwellAvgHours: float
    finalStockUnits: NonNeg
    unmetUnits: NonNeg
    totalCostCents: NonNeg
    cascadingImpacts: list[str]


class SimReplicaStats(Strict):
    replicas: Pos
    seeds: list[int]
    otifMean: float
    otifP10: float
    otifP50: float
    otifP90: float
    costMeanCents: NonNeg
    costP10Cents: NonNeg
    costP50Cents: NonNeg
    costP90Cents: NonNeg
    unmetMean: float
    uncertaintyNote: Literal[
        "Percentis empíricos entre réplicas pareadas; não representam intervalo de confiança paramétrico"
    ] = "Percentis empíricos entre réplicas pareadas; não representam intervalo de confiança paramétrico"


class SimProposalSuggestion(Strict):
    summary: str
    suggestedReplenishmentUnits: NonNeg
    suggestedFreezeDays: NonNeg
    blockedLaneHint: bool
    requiresHumanApproval: Literal[True] = True


class SimResult(Strict):
    algorithmId: Literal["ALG-08"] = "ALG-08"
    version: Literal[1] = 1
    scenarioCode: SimScenarioCode
    inputHash: str
    seed: int
    durationMs: NonNeg
    status: Literal["FEASIBLE", "INFEASIBLE"]
    normalizedEventHash: str
    eventCount: NonNeg
    eventsTruncated: bool
    events: list[SimEvent]
    checkpoints: list[SimCheckpoint]
    kpis: SimKpiSummary
    replicaStats: SimReplicaStats
    reasonCodes: list[str]
    proposal: SimProposalSuggestion | None
    assumptions: list[str]
