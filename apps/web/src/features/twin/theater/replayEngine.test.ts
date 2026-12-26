import { describe, expect, it } from "vitest";
import {
  buildReplayTimeline,
  DT_SCENARIOS,
  seekReplayState,
} from "./replayEngine";

describe("3D Simulation Theater Replay Engine (SIM3D-01..05, PERF3D-07, DT-S00..S13)", () => {
  it("defines all 14 normative scenarios DT-S00 through DT-S13", () => {
    expect(DT_SCENARIOS.length).toBe(14);
    expect(DT_SCENARIOS[0]?.code).toBe("DT-S00");
    expect(DT_SCENARIOS[13]?.code).toBe("DT-S13");
  });

  it("rebuilds 10,000 events deterministically with identical eventHash and matching checkpoints", () => {
    const t1 = buildReplayTimeline("DT-S12", 42, 10000, 168);
    const t2 = buildReplayTimeline("DT-S12", 42, 10000, 168);
    expect(t1.eventCount).toBe(10000);
    expect(t1.eventHash).toBe(t2.eventHash);
    expect(t1.checkpoints).toEqual(t2.checkpoints);
    expect(t1.events).toEqual(t2.events);
  });

  it("executes 20 varied checkpoint+delta seeks over 10k events well below 2,000 ms p95 (PERF3D-07)", () => {
    const timeline = buildReplayTimeline("DT-S01", 7, 10000, 168);
    const targets = [
      1, 250, 3500, 5000, 9999, 1200, 4444, 7890, 500, 10000, 3501, 5500, 8123,
      2000, 6200, 9100, 120, 4100, 7000, 9800,
    ];
    const durations: number[] = [];
    for (const seq of targets) {
      const res = seekReplayState(timeline, seq);
      expect(res.seq).toBe(seq);
      durations.push(res.seekDurationMs);
    }
    const maxSeekMs = Math.max(...durations);
    expect(maxSeekMs).toBeLessThan(200); // << 2,000 ms PERF3D-07 budget
    // Fault window check on DT-S01: active at 4000, cleared after replan at 6000
    expect(seekReplayState(timeline, 4000).faultActive).toBe(true);
    expect(seekReplayState(timeline, 6000).faultActive).toBe(false);
  });
});
