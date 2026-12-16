"""Reproducible PERF-03 fixture and independent validation of both candidates."""

from importlib.metadata import version
from platform import python_version
from time import monotonic_ns

from .schedule_check import check_schedule
from .schedule_solver import schedule
from .scheduling import Choice, Machine, Operation, Shop, Window, Work


def reference() -> Shop:
    horizon = 24 * 3600
    machines = [
        Machine(
            id=f"M{i:02}",
            capacity=30,
            family="F0",
            shifts=[Window(start=0, end=36000), Window(start=39600, end=horizon)],
            unavailable=[Window(start=3000 + i * 120, end=3600 + i * 120)],
        )
        for i in range(12)
    ]
    orders = []
    for k in range(25):
        operations = []
        for step in range(4):
            primary = 3 * step + k % 3
            secondary = 3 * step + (k + 1) % 3
            operations.append(
                Operation(
                    id=f"W{k:02}-{step}",
                    alternatives=[
                        Choice(
                            machine=machines[primary].id,
                            unitS=20 + (k * 3 + step) % 9,
                            setupS=120,
                        ),
                        Choice(
                            machine=machines[secondary].id,
                            unitS=30 + (k + step) % 9,
                            setupS=90,
                        ),
                    ],
                )
            )
        orders.append(
            Work(
                id=f"W{k:02}",
                quantity=10 + k % 7,
                family=f"F{k % 4}",
                release=60 * k,
                due=2400 + 90 * k,
                hardDue=False,
                operations=operations,
            )
        )
    return Shop(
        horizon=horizon, seed=42, timeLimitMs=30000, machines=machines, orders=orders
    )


def main() -> None:
    shop = reference()
    source = shop.model_dump_json().encode()
    start = monotonic_ns()
    result = schedule(source)
    elapsed = (monotonic_ns() - start) / 1e6
    if not result.score or not result.baseline or len(result.slots) != 100:
        raise ValueError("missing schedule")
    if result.score != check_schedule(
        shop, result.slots
    ) or result.baseline != check_schedule(shop, result.baselineSlots):
        raise ValueError("unverified result")
    if result.score.key() > result.baseline.key() or elapsed > 40000:
        raise ValueError("performance or baseline regression")
    print(
        f"PERF-03 python={python_version()} ortools={version('ortools')} operations=100 machines=12 seed=42 elapsedMs={elapsed:.2f}"
    )
    print(result.model_dump_json())


if __name__ == "__main__":
    main()
