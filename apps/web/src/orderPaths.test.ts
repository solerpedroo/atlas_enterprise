import { expect, it } from "vitest";
import { orderPaths } from "./orderPaths";
const units = [
  { unitId: "1", visitId: "a", orderId: "A", destination: "Y" },
  { unitId: "2", visitId: "b", orderId: "B", destination: "X" },
  { unitId: "3", visitId: "a", orderId: "A", destination: "Y" },
];
const visits = [
  { shipmentId: "a", kind: "PICKUP", site: "O" },
  { shipmentId: "b", kind: "PICKUP", site: "O" },
  { shipmentId: "b", kind: "DROPOFF", site: "X" },
  { shipmentId: "a", kind: "DROPOFF", site: "Y" },
] as const;
const stops = visits.map((v, i) => ({
  seq: i + 1,
  visitId: v.shipmentId,
  kind: v.kind,
  siteCode: v.site,
}));
const legs = ["O", "O", "X", "Y", "O"].map((target, i) => ({
  source: visits[i - 1]?.site ?? "O",
  target,
  meters: [0, 0, 300, 180, 500][i]!,
  coordinates: [],
}));
it("agrupa por remessa e exclui o retorno vazio e os trechos após a entrega", () => {
  expect(orderPaths(units, stops, [...visits], legs)).toMatchObject([
    { order: "B", count: 1, sites: ["O", "X"], meters: 300 },
    { order: "A", count: 2, sites: ["O", "O", "X", "Y"], meters: 480 },
  ]);
});
it("recusa coleta ausente, troca de parada, volume duplicado e destino divergente", () => {
  expect(() =>
    orderPaths(
      units,
      stops.slice(1).map((s, i) => ({ ...s, seq: i + 1 })),
      visits.slice(1),
      legs.slice(1),
    ),
  ).toThrow(/sem coleta/);
  expect(() =>
    orderPaths(units, [...stops].reverse(), [...visits], legs),
  ).toThrow(/Parada/);
  expect(() =>
    orderPaths([...units, units[0]!], stops, [...visits], legs),
  ).toThrow(/duplicado/);
  expect(() =>
    orderPaths(
      units.map((u) => ({ ...u, destination: "Z" })),
      stops,
      [...visits],
      legs,
    ),
  ).toThrow(/destino/);
});
