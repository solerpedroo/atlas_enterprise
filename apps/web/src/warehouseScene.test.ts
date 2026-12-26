import { warehouseMap } from "./warehouseMap";
import { describe, expect, it } from "vitest";
import { warehouseScene, expiry, occupancyBand } from "./warehouseScene";
const site = "311a0a64-5537-4a8a-83be-6f63837b706f";
const bin = {
  id: "ae298ec1-d66b-4ba6-b005-e181a2223176",
  kind: "BIN",
  code: "A",
  rack: "R",
  tier: 2,
  area: "A",
  xMm: 2000,
  yMm: 1500,
  zMm: 3000,
  widthMm: 800,
  heightMm: 500,
  depthMm: 1200,
  temperature: "AMBIENT",
  maxMassG: 2000,
  usedMassG: 1400,
  usedVolumeMm3: 2000000,
  lots: 1,
  matches: true,
  nearestExpiry: "2030-06-02",
};
const frame = {
  siteId: site,
  siteDate: "2030-05-30",
  time: "2030-05-30T18:12:00Z",
  cursor: 87,
  floor: { widthMm: 2800, depthMm: 4200, heightMm: 2000, revision: 2 },
  places: [bin],
};
describe("endereço físico do armazém", () => {
  it("converte o canto em centro X/Y/Z e mede o recurso limitante", () => {
    const scene = warehouseScene(frame, site);
    expect(scene.entities.get(bin.id)).toMatchObject({
      pose: [2.4, 1.75, 3.6],
      dimensions: [0.8, 0.5, 1.2],
      state: 0.7,
    });
    expect(expiry(scene.places[0]!, scene.siteDate)).toBe("soon");
    expect(expiry(scene.places[0]!, "2030-06-02")).toBe("soon");
    expect(expiry(scene.places[0]!, "2030-06-03")).toBe("expired");
    expect(warehouseScene({ ...frame, places: [] }, site).entities.size).toBe(
      0,
    );
  });
  it("recusa repetição, organização espacial inválida e unidade divergente", () => {
    for (const places of [
      [bin, bin],
      [{ ...bin, zMm: 3001 }],
      [{ ...bin, heightMm: 501 }],
      [{ ...bin, usedMassG: 2001 }],
      [{ ...bin, xMm: -1 }],
      [{ ...bin, usedVolumeMm3: 480000001 }],
    ])
      expect(() => warehouseScene({ ...frame, places }, site)).toThrow();
    expect(() => warehouseScene(frame, bin.id)).toThrow();
  });
});

it("usa as mesmas faixas de ocupação na planta e no 3D", () => {
  expect(
    [0, 0.00001, 0.49999, 0.5, 0.749, 0.75, 0.899, 0.9, 1].map(occupancyBand),
  ).toEqual([
    "wh-vacant",
    "used",
    "used",
    "wh-mid",
    "wh-mid",
    "wh-high",
    "wh-high",
    "full",
    "full",
  ]);
});

it("projeta os endereços apenas na unidade e na revisão de origem", () => {
  const scene = warehouseScene(frame, site);
  const shape = {
    type: "Feature" as const,
    properties: {
      siteId: site,
      revision: 2,
      width: 2.8,
      depth: 4.2,
      height: 2,
    },
    geometry: {
      type: "Polygon" as const,
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ] as [number, number][],
      ],
    },
  };
  const result = warehouseMap(shape, scene);
  expect(result.occupied).toBe(1);
  expect(result.bins).toBe(1);
  const parts = result.data.features.filter((f) => f.properties.code === "A");
  expect(parts.length).toBe(6);
  for (const f of parts) {
    expect(f.properties.base).toBeGreaterThanOrEqual(1.5);
    expect(f.properties.top).toBeLessThanOrEqual(2);
    for (const [x, z] of f.geometry.coordinates[0]!) {
      expect(x).toBeGreaterThanOrEqual(0.71);
      expect(x).toBeLessThanOrEqual(1.000001);
      expect(z).toBeLessThanOrEqual(0.29);
      expect(z).toBeGreaterThanOrEqual(-0.000001);
    }
  }
  expect(() => warehouseMap(shape, { ...scene, revision: 3 })).toThrow();
  expect(() => warehouseMap(shape, { ...scene, siteId: "other" })).toThrow();
});
