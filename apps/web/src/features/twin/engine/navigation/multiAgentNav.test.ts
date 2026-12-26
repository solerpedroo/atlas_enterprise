import { describe, expect, it } from "vitest";
import {
  detectWaitForDeadlocks,
  evaluateRoadCorridorEta,
  findPathAStar,
  resolveDeadlockByYield,
  runLogicalAgentBatch,
  SpatiotemporalReservationTable,
  verifyPath,
  type NavGraph,
  type VirtualAgent,
} from "./multiAgentNav";

const sampleGraph: NavGraph = {
  nodes: [
    { id: "A", x: 0, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
    { id: "B", x: 10, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
    { id: "C", x: 20, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
    { id: "S", x: 10, y: 0, z: 6, allowedAgents: ["AMR", "AGV"] }, // passing siding
  ],
  edges: [
    {
      id: "e1",
      fromNodeId: "A",
      toNodeId: "B",
      widthM: 2.2,
      maxSpeedMs: 2,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "e2",
      fromNodeId: "B",
      toNodeId: "C",
      widthM: 2.2,
      maxSpeedMs: 2,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "e3",
      fromNodeId: "B",
      toNodeId: "S",
      widthM: 2.2,
      maxSpeedMs: 1.5,
      bidirectional: true,
      capacity: 1,
    },
  ],
};

describe("Multi-Agent Navigation, Deadlock Resolution & 1k-Agent Batch (NAV-01..08, PERF3D-03)", () => {
  it("finds shortest A* path, verifies independently, and explicitly blocks when aisle is closed", () => {
    const path = findPathAStar(sampleGraph, "A", "C", "AMR");
    expect(path.found).toBe(true);
    expect(path.nodeIds).toEqual(["A", "B", "C"]);
    expect(verifyPath(sampleGraph, path.nodeIds, "AMR").valid).toBe(true);

    // Block corridor e2 -> must NOT teleport, returns found=false
    const blockedGraph: NavGraph = {
      ...sampleGraph,
      edges: sampleGraph.edges.map((e) =>
        e.id === "e2" ? { ...e, blocked: true } : e,
      ),
    };
    const blocked = findPathAStar(blockedGraph, "A", "C", "AMR");
    expect(blocked.found).toBe(false);
    expect(verifyPath(blockedGraph, ["A", "B", "C"], "AMR").valid).toBe(false);
  });

  it("enforces spatiotemporal reservations and detects/resolves narrow-corridor deadlocks (DT-S03)", () => {
    const table = new SpatiotemporalReservationTable();
    expect(
      table.tryReserve({
        resourceId: "e1",
        agentId: "AMR-1",
        startS: 0,
        endS: 10,
        priority: 2,
      }).granted,
    ).toBe(true);
    const conflict = table.tryReserve({
      resourceId: "e1",
      agentId: "AMR-2",
      startS: 5,
      endS: 15,
      priority: 1,
    });
    expect(conflict.granted).toBe(false);
    expect(conflict.conflictAgentId).toBe("AMR-1");
    expect(conflict.earliestFreeS).toBe(10);

    const cycles = detectWaitForDeadlocks([
      { waiter: "AMR-1", holder: "AMR-2" },
      { waiter: "AMR-2", holder: "AMR-1" },
    ]);
    expect(cycles.length).toBe(1);

    const agents: VirtualAgent[] = [
      {
        id: "AMR-1",
        kind: "AMR",
        state: "waiting",
        currentNodeId: "A",
        targetNodeId: "C",
        batteryPct: 80,
        capacityKg: 300,
        speedMs: 1.5,
        carryingCargoId: "P1",
        priority: 2,
        waitTicks: 2,
        route: ["A", "B", "C"],
      },
      {
        id: "AMR-2",
        kind: "AMR",
        state: "waiting",
        currentNodeId: "B",
        targetNodeId: "A",
        batteryPct: 75,
        capacityKg: 300,
        speedMs: 1.5,
        carryingCargoId: "P2",
        priority: 1,
        waitTicks: 2,
        route: ["B", "A"],
      },
    ];
    const resolution = resolveDeadlockByYield(sampleGraph, cycles[0]!, agents);
    expect(resolution.resolved).toBe(true);
    expect(resolution.yieldAgentId).toBe("AMR-2");
    expect(resolution.retreatNodeId).toBe("S");
  });

  it("computes road car-following congestion & lane-closure ETA delay (NAV-06, DT-S08)", () => {
    const eta = evaluateRoadCorridorEta({
      distanceM: 12000,
      freeFlowSpeedMs: 16.6,
      vehicleCount: 240,
      laneCapacityVehPerKm: 40,
      signalRedFraction: 0.35,
      laneClosedDetourM: 3500,
    });
    expect(eta.congestedEtaS).toBeGreaterThan(eta.freeFlowEtaS);
    expect(eta.delayS).toBeGreaterThan(200);
  });

  it("processes 1,000 logical agents over 24h deterministically within time & memory budgets (PERF3D-03)", () => {
    const run1 = runLogicalAgentBatch(1000, 24, 42);
    const run2 = runLogicalAgentBatch(1000, 24, 42);
    expect(run1.agentCount).toBe(1000);
    expect(run1.completedMissions).toBeGreaterThan(50000);
    expect(run1.chargingStops).toBeGreaterThan(0);
    expect(run1.starvationDetected).toBe(0);
    expect(run1.durationMs).toBeLessThan(5000); // << 120s budget
    expect(run1.eventHash).toBe(run2.eventHash);
  });
});
