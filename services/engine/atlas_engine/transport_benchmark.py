"""PERF-02 and PERF-04, run sequentially on the local CPU against versioned inputs."""

import json
from importlib.metadata import version
from math import ceil
from os import cpu_count
from pathlib import Path
from platform import python_version, release, system
from random import Random
from statistics import median
from time import monotonic
from typing import cast

from . import cargo, routing
from .cargo_check import verify_cargo
from .cargo_solver import solve as pack
from .road_matrix import RoadGraph, RoadMatrix
from .routing_check import verify_plan
from .routing_solver import solve as route

GRAPH = Path(__file__).resolve().parents[3] / "data/road-graph/micro.json"


def shipment_fixture(seed: int, limit: int) -> routing.RoutingProblem:
    shift = routing.Window(startS=0, endS=43200)
    vehicles = tuple(
        routing.Vehicle(
            id=f"V{i}",
            driverId=f"D{i}",
            depot="FAB-01" if i % 2 == 0 else "CD-01",
            shift=shift,
            payloadG=300000,
            volumeMm3=3000000000,
            fixedCents=8500 + i * 100,
            kmCents=215 + i,
            hourCents=3200,
        )
        for i in range(20)
    )
    shipments = tuple(
        routing.Shipment(
            id=f"S{i}",
            pickup=routing.Stop(
                site=vehicles[i % 20].depot,
                window=routing.Window(startS=0, endS=28000),
                serviceS=120,
            ),
            dropoff=routing.Stop(
                site="DEST-01" if i % 3 else "PORT-01", window=shift, serviceS=180
            ),
            massG=30000 + 500 * i,
            volumeMm3=300000000 + i * 1000000,
            priority=1 + i % 5,
            eligibleVehicles=(f"V{i % 20}", f"V{(i + 2) % 20}"),
        )
        for i in range(50)
    )
    return routing.RoutingProblem(
        vehicles=vehicles, shipments=shipments, seed=seed, timeLimitMs=limit
    )


def cargo_fixture(seed: int) -> cargo.CargoInput:
    v = cargo.Vehicle(
        id="VAN",
        widthMm=2000,
        heightMm=1800,
        depthMm=4000,
        payloadG=2000000,
        temperature="AMBIENT",
    )
    rng = Random(seed)
    items = [
        cargo.Item(
            id=f"P{i:03}",
            widthMm=2200 if i == 199 else 200,
            heightMm=200,
            depthMm=200,
            orientation="FIXED",
            temperature="AMBIENT",
            grossG=3000000 if i == 198 else rng.randint(800, 2900),
            fragile=False,
            maxStackG=40000,
            stop=rng.randint(1, 5),
            priority=rng.randint(1, 5),
        )
        for i in range(200)
    ]
    return cargo.CargoInput(
        vehicle=v,
        items=items,
        seed=seed,
        requireAccess=True,
        zones=[cargo.Zone(endMm=i * 2000, maxMassG=1000000) for i in (1, 2)],
    )


def measure_route(seed: int, limit: int = 30000) -> dict[str, object]:
    data = shipment_fixture(seed, limit)
    matrix = RoadMatrix(RoadGraph.model_validate_json(GRAPH.read_bytes()))
    start = monotonic()
    result = route(data, matrix)
    elapsed = monotonic() - start
    if not result.baseline or not result.solver:
        raise ValueError(
            f"missing routing result {result.solverStatus} {result.reason}"
        )
    start = monotonic()
    for plan in (result.baseline, result.solver):
        verify_plan(data, matrix, plan)
    validation = monotonic() - start
    chosen = result.solver if result.selected == "OR_TOOLS" else result.baseline
    if (
        elapsed > 40
        or validation > 5
        or chosen.unassigned
        or chosen.key() > result.baseline.key()
    ):
        raise ValueError("route benchmark failed")
    return dict(
        seed=seed,
        hash=result.inputHash,
        seconds=elapsed,
        validation=validation,
        stops=sum(len(t.visits) for t in chosen.trips),
        vehicles=len(data.vehicles),
        selected=result.selected,
        baselineCents=result.baseline.costCents,
        solverCents=result.solver.costCents,
        solverStatus=result.solverStatus,
        solverOmissions=len(result.solver.unassigned),
    )


def measure_cargo(seed: int) -> dict[str, object]:
    data = cargo_fixture(seed)
    start = monotonic()
    result = pack(data)
    for plan in (result.baseline, result.proposal):
        verify_cargo(data, plan)
    elapsed = monotonic() - start
    if (
        elapsed > 10
        or result.termination != "COMPLETED"
        or {x.id: x.reason for x in result.proposal.omitted}
        != {"P198": "MASS_LIMIT", "P199": "DIMENSIONS"}
    ):
        raise ValueError("cargo benchmark failed")
    return dict(
        seed=seed,
        hash=result.inputHash,
        seconds=elapsed,
        placed=len(result.proposal.placements),
        omitted=[x.model_dump() for x in result.proposal.omitted],
    )


def stats(seconds: list[float]) -> dict[str, float]:
    return dict(
        median=median(seconds),
        worst=max(seconds),
        p95=sorted(seconds)[ceil(len(seconds) * 0.95) - 1],
    )


def main() -> None:
    start = monotonic()
    measure_route(42, 15000)
    while monotonic() - start < 30:
        measure_cargo(42)
    warmup = monotonic() - start
    routes: list[dict[str, object]] = []
    runs: list[dict[str, object]] = []
    load = monotonic()
    for seed in (42, 43, 44):
        epoch = monotonic()
        routes.append(measure_route(seed))
        times: list[float] = []
        while not times or monotonic() - epoch < 40:
            record = measure_cargo(seed)
            times.append(cast(float, record["seconds"]))
        runs.append(dict(record, iterations=len(times), stats=stats(times)))
    print(
        json.dumps(
            dict(
                os=system(),
                kernel=release(),
                logicalCPUs=cpu_count(),
                python=python_version(),
                ortools=version("ortools"),
                concurrency=1,
                warmupS=warmup,
                loadS=monotonic() - load,
                routing=routes,
                routeSeconds=stats([cast(float, row["seconds"]) for row in routes]),
                cargo=runs,
            ),
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
