import { expect, it } from "vitest";
import { networkScene, position, type Site, type Lane } from "./networkScene";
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
