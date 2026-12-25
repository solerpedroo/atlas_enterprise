"""PERF-05 & S00-S09 benchmark: 7-day >=10,000 events <= 60s and worker peak RSS <= 2 GiB."""

import json
import resource
from time import monotonic

from .simulation import SimScenarioCode, SimSnapshot
from .simulation_engine import preset_intervention, run_simulation


def main() -> None:
    scenarios: list[SimScenarioCode] = [
        "S00",
        "S01",
        "S02",
        "S03",
        "S04",
        "S05",
        "S06",
        "S07",
        "S08",
        "S09",
    ]
    report: dict[str, object] = {}
    for code in scenarios:
        snap = SimSnapshot(
            scenarioCode=code,
            horizonHours=168,
            seed=42,
            replicas=10 if code in ("S00", "S08") else 3,
            ordersPerHour=2,
            baseStockUnits=120,
            intervention=preset_intervention(code),
        )
        res = run_simulation(snap.model_dump_json().encode())
        # Verify determinism on repeat
        res2 = run_simulation(snap.model_dump_json().encode())
        assert res.normalizedEventHash == res2.normalizedEventHash
        assert res.kpis == res2.kpis
        report[code] = {
            "status": res.status,
            "events": res.eventCount,
            "hash": res.normalizedEventHash[:16],
            "otifPct": res.kpis.otifPct,
            "fillRatePct": res.kpis.fillRatePct,
            "unmetUnits": res.kpis.unmetUnits,
            "totalCostCents": res.kpis.totalCostCents,
            "replicas": res.replicaStats.replicas,
            "durationMs": res.durationMs,
        }

    # PERF-05: 7-day run producing >= 10,000 events
    t0 = monotonic()
    perf_snap = SimSnapshot(
        scenarioCode="S00",
        horizonHours=168,
        seed=42,
        replicas=1,
        ordersPerHour=25,
        baseStockUnits=20000,
        machineCount=16,
        cdStagingSlots=24,
        vehicleCount=24,
        portBerthCount=8,
    )
    perf_res = run_simulation(perf_snap.model_dump_json().encode())
    elapsed_s = round(monotonic() - t0, 3)
    rss_kb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    rss_mib = round(rss_kb / 1024.0, 2)
    assert perf_res.eventCount >= 10_000, (
        f"expected >= 10000 events, got {perf_res.eventCount}"
    )
    assert elapsed_s <= 60.0, f"PERF-05 exceeded 60s: {elapsed_s}s"
    assert rss_mib <= 2048.0, f"PERF-05 exceeded 2 GiB: {rss_mib} MiB"
    report["PERF-05"] = {
        "eventCount": perf_res.eventCount,
        "elapsedSeconds": elapsed_s,
        "peakRssMiB": rss_mib,
        "normalizedHash": perf_res.normalizedEventHash[:16],
        "pass": True,
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
