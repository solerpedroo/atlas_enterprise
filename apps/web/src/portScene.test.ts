import { describe, expect, it } from "vitest";
import { buildPortScene, type PortTwinSnapshot } from "./portScene";

const sample: PortTwinSnapshot = {
  sceneId: "port-1",
  siteId: "site-1",
  context: "OPERATIONAL",
  revision: 4,
  time: "2026-12-25T15:00:00Z",
  blocks: [
    {
      id: "blk-1",
      code: "A20",
      bays: 4,
      rows: 2,
      tiers: 3,
      feet: 20,
      maxGrossG: 30000000,
      maxHeightMm: 2896,
    },
  ],
  assets: [
    { id: "b-1", kind: "BERTH", code: "B-01", lengthMm: 160000 },
    { id: "c-1", kind: "CRANE", code: "G-01", liftG: 40000000 },
    { id: "g-1", kind: "GATE", code: "P-01", lanes: 2 },
  ],
  containers: [
    {
      containerId: "cx-1",
      code: "CX-BASE",
      feet: 20,
      heightMm: 2591,
      grossG: 10000000,
      stage: "IN_YARD",
      blockId: "blk-1",
      block: "A20",
      bay: 1,
      row: 1,
      tier: 1,
      blocked: true,
    },
    {
      containerId: "cx-2",
      code: "CX-TOP",
      feet: 20,
      heightMm: 2591,
      grossG: 10000000,
      stage: "IN_YARD",
      blockId: "blk-1",
      block: "A20",
      bay: 1,
      row: 1,
      tier: 2,
      blocked: false,
    },
    {
      containerId: "cx-3",
      code: "CX-SHIP",
      feet: 20,
      heightMm: 2591,
      grossG: 12000000,
      stage: "ON_VESSEL",
      callId: "call-1",
      berthId: "b-1",
      vesselId: "v-1",
      blocked: false,
    },
  ],
  gateTrucks: [
    {
      appointmentId: "apt-1",
      gateId: "g-1",
      gate: "P-01",
      channel: 1,
      vehicle: "TRK-01",
      container: "CX-GATE",
      position: "AT_GATE",
      queueNumber: 1,
      arrivedAt: "2026-12-25T14:55:00Z",
    },
  ],
  berthVessels: [
    {
      callId: "call-1",
      callCode: "ESC-01",
      berthId: "b-1",
      craneId: "c-1",
      vesselId: "v-1",
      vessel: "NAV-01",
      lengthMm: 140000,
      teu: 100,
      startsAt: "2026-12-25T14:00:00Z",
      endsAt: "2026-12-25T20:00:00Z",
      voyageStage: "AT_BERTH",
    },
  ],
};

describe("portScene (TWIN-05)", () => {
  it("positions stacked yard containers with exact tier elevation and no overlap", () => {
    const model = buildPortScene(sample);
    const base = model.entities.find((e) => e.entityId === "cx-1")!;
    const top = model.entities.find((e) => e.entityId === "cx-2")!;
    expect(base.pose[0]).toBeCloseTo(top.pose[0], 5);
    expect(base.pose[2]).toBeCloseTo(top.pose[2], 5);
    expect(top.pose[1] - base.pose[1]).toBeCloseTo(2.591, 3);
  });

  it("places vessel containers on deck without duplicating meshes", () => {
    const model = buildPortScene(sample);
    const shipBoxes = model.entities.filter((e) => e.entityId === "cx-3");
    expect(shipBoxes).toHaveLength(1);
    expect(shipBoxes[0]!.pose[2]).toBeLessThan(0);
    expect(model.entities.some((e) => e.domainType === "TRUCK")).toBe(true);
    expect(model.focusTargets.length).toBeGreaterThanOrEqual(2);
  });
});
it("mantém fila longa no piso e separa volumes de comprimentos mistos no convés", () => {
  const unit = sample.containers.find((c) => c.stage === "ON_VESSEL")!;
  const model = buildPortScene({
    ...sample,
    gateTrucks: [{ ...sample.gateTrucks[0]!, queueNumber: 8 }],
    containers: Array.from({ length: 12 }, (_, i) => ({
      ...unit,
      containerId: "deck-" + i,
      feet: i % 2 ? 40 : 20,
      heightMm: i % 2 ? 2896 : 2591,
    })),
  });
  const truck = model.entities.find((e) => e.domainType === "TRUCK")!;
  expect(truck.pose[2] + truck.dimensions[2] / 2).toBeLessThan(model.depth);
  const deck = model.entities.filter((e) => e.domainType === "CONTAINER");
  expect(deck).toHaveLength(12);
  for (const [i, a] of deck.entries())
    for (const b of deck.slice(i + 1)) {
      expect(
        a.pose.some(
          (p, k) =>
            Math.abs(p - b.pose[k]!) + 1e-6 >=
            (a.dimensions[k]! + b.dimensions[k]!) / 2,
        ),
      ).toBe(true);
    }
});
