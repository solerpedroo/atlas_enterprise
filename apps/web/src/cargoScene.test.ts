import { describe, expect, it } from "vitest";
import { cargoScene, transformCargo, type CargoPose } from "./cargoScene";
const id = "20880e86-1241-4330-a814-bd3dacc32fb4",
  second = "56880e86-1241-4330-a814-bd3dacc32fb4";
const pose: CargoPose = {
  id,
  x: 201,
  y: 0,
  z: 200,
  widthMm: 301,
  heightMm: 200,
  depthMm: 100,
  rotation: "ZYX",
  supportIds: [],
  supportAreaMm2: 30100,
  topLoadG: 0,
};
const item = {
  ...pose,
  widthMm: 100,
  depthMm: 301,
  grossG: 10,
  maxStackG: 0,
  orientation: "UPRIGHT",
  fragile: true,
  stop: 1,
  priority: 3,
};
const input = {
  vehicle: {
    id,
    widthMm: 600,
    heightMm: 200,
    depthMm: 300,
    temperature: "AMBIENT",
    payloadG: 20,
  },
  items: [item, { ...item, id: second }],
  zones: [{ endMm: 300, maxMassG: 20 }],
  door: { x: 0, widthMm: 600, heightMm: 200 },
  requireAccess: true,
};
const plan = {
  placements: [pose],
  unloadOrder: [id],
  omitted: [{ id: second, reason: "NO_POSITION" }],
  zoneMassG: [10],
  massG: 10,
  volumeMm3: 6020000,
  usableVolumeMm3: 36000000,
  massFillPpm: 500000,
  volumeFillPpm: 167222,
};
const inputHash = "a".repeat(64);
const data = {
  input,
  destinations: ["DEST-01"],
  run: {
    id,
    inputHash,
    loadVersion: 1,
    current: true,
    state: "PARTIAL",
    createdAt: "2026-12-15T10:00:00Z",
  },
  result: {
    inputHash,
    algorithmId: "ALG-05",
    selected: "FIRST_FIT",
    termination: "COMPLETED",
    baseline: plan,
    proposal: plan,
  },
};
describe("projeção da carga", () => {
  it("conserva meias unidades e dimensões já rotacionadas", () => {
    expect(transformCargo(pose)).toMatchObject({
      pose: [0.3515, 0.1, 0.25],
      dimensions: [0.301, 0.2, 0.1],
    });
    expect(
      cargoScene(data, id, id, id).entities.map((b) => b.entityId),
    ).toEqual([id]);
  });
  it("rejeita sobreposição, cópia, limite, hash e perda de volume", () => {
    for (const proposal of [
      {
        ...plan,
        placements: [pose, { ...pose, id: second }],
        unloadOrder: [second, id],
        omitted: [],
      },
      { ...plan, omitted: [{ id, reason: "MASS_LIMIT" }] },
      { ...plan, placements: [{ ...pose, x: 300 }] },
      { ...plan, omitted: [] },
    ]) {
      expect(() =>
        cargoScene(
          { ...data, result: { ...data.result, proposal } },
          id,
          id,
          id,
        ),
      ).toThrow();
    }
    expect(() =>
      cargoScene(
        { ...data, result: { ...data.result, inputHash: "f".repeat(64) } },
        id,
        id,
        id,
      ),
    ).toThrow();
  });
});
