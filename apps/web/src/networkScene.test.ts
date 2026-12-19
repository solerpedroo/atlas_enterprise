import { expect, it } from "vitest";
import {
  networkScene,
  warehouseShape,
  position,
  type Site,
  type Lane,
} from "./networkScene";
const hub: Site = {
  id: "a",
  code: "A",
  kind: "DC",
  name: "Base",
  active: true,
  latitude: -23,
  longitude: -47,
  zone: "UTC",
  mainLocation: "1",
  opens: "09:00",
  closes: "19:00",
  capacityKg: 200,
  version: 1,
  weekdays: "12345",
};
const sites = [
  hub,
  { ...hub, id: "b", code: "B" },
  { ...hub, id: "c", code: "C", active: false },
];
const road: Lane = {
  id: "ab",
  source: "a",
  destination: "b",
  mode: "ROAD",
  active: true,
  eligible: true,
  costCents: 10,
  durationS: 36,
  capacityKg: 10,
  version: 1,
};
const lanes = [
  road,
  {
    ...road,
    id: "bc",
    source: "b",
    destination: "c",
    mode: "SEA",
    eligible: false,
  },
];
it("mantém direção e contexto das extremidades de uma ligação indisponível", () => {
  const sea = networkScene(sites, lanes, "SEA", "INACTIVE");
  expect(sea.nodes.map((s) => s.code)).toEqual(["B", "C"]);
  expect(sea.links.map((l) => [l.source.code, l.destination.code])).toEqual([
    ["B", "C"],
  ]);
  expect(
    networkScene(sites, lanes, "ALL", "ACTIVE").links.map((l) => l.lane.id),
  ).toEqual(["ab"]);
  expect(networkScene(sites, [], "ALL", "ALL").nodes).toHaveLength(3);
  expect(position(hub)).toEqual([-47, -23]);
});
it("recusa divergência de versão observável, duplicações e projeção inválida", () => {
  expect(() => networkScene([hub], lanes, "ALL", "ALL")).toThrow();
  expect(() => networkScene(sites, [road, road], "ROAD", "ALL")).toThrow();
  expect(() =>
    networkScene(sites, [{ ...road, eligible: false }], "ALL", "ALL"),
  ).toThrow();
  expect(() => position({ ...hub, latitude: 89 })).toThrow();
});

it("projeta o símbolo da planta em metros na latitude da unidade", () => {
  const floor = { widthMm: 16000, depthMm: 14000, heightMm: 5000, revision: 2 };
  const shape = warehouseShape(hub, { siteId: hub.id, floor })!;
  expect(shape.properties).toEqual({
    siteId: hub.id,
    revision: 2,
    width: 16,
    depth: 14,
    height: 5,
  });
  const ring = shape.geometry.coordinates[0]!;
  expect(ring[0]).toEqual(ring[4]);
  const [west, south] = ring[0]!,
    [east, north] = ring[2]!;
  expect((east + west) / 2).toBeCloseTo(hub.longitude, 8);
  expect((north + south) / 2).toBeCloseTo(hub.latitude, 8);
  expect(
    (east - west) * 111195 * Math.cos((hub.latitude * Math.PI) / 180),
  ).toBeCloseTo(16, 3);
  expect((north - south) * 111195).toBeCloseTo(14, 3);
});
it("recusa planta divergente ou fora da projeção e não inventa dimensões", () => {
  const floor = {
    widthMm: 200000,
    depthMm: 14000,
    heightMm: 5000,
    revision: 1,
  };
  expect(warehouseShape(hub, { siteId: hub.id })).toBeNull();
  expect(() => warehouseShape(hub, { siteId: "b", floor })).toThrow(
    /incompatível/,
  );
  for (const heightMm of [undefined, 0, 1.5, 30001])
    expect(() =>
      warehouseShape(hub, { siteId: hub.id, floor: { ...floor, heightMm } }),
    ).toThrow(/inválidas/);
  expect(() =>
    warehouseShape({ ...hub, longitude: 180 }, { siteId: hub.id, floor }),
  ).toThrow(/limites/);
});
