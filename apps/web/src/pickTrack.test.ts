import { it, expect } from "vitest";
import { graphSchema, poseAt, track } from "./pickTrack";

const id = "d160a93a-938e-44e3-ac48-01892f182abe";
const graph = graphSchema.parse({
  nodes: [
    { x: 0, z: 0 },
    { x: 3000, z: 0 },
    { x: 3000, z: 2000 },
  ],
  edges: [
    { a: 0, b: 1, aisle: 0 },
    { a: 1, b: 2, aisle: 1 },
  ],
  aisles: [
    { x: 0, z: 0, right: 3000, front: 500 },
    { x: 3000, z: 0, right: 3600, front: 2000 },
  ],
  depot: 0,
  tasks: [{ id, node: 2 }],
  maxMassG: 5000,
  maxVolumeMm3: 2000000,
});
const tour = { distanceMm: 10000, path: [0, 1, 2, 1, 0], tasks: [id] };
it("percorre arestas de comprimentos diferentes e retorna pelo mesmo caminho", () => {
  const route = track(graph, tour);
  expect(route.stops).toEqual([{ id, offset: 5000 }]);
  expect(poseAt(route, -5)).toMatchObject({ x: 0, z: 0 });
  expect(poseAt(route, 2000)).toMatchObject({ x: 2, z: 0 });
  expect(poseAt(route, 4000)).toMatchObject({ x: 3, z: 1, yaw: 0 });
  expect(poseAt(route, 6000)).toMatchObject({ x: 3, z: 1, yaw: Math.PI });
  expect(poseAt(route, 11000)).toMatchObject({ x: 0, z: 0 });
  expect(() => poseAt(route, Number.NaN)).toThrow();
});
it("recusa atalhos, tarefas ausentes, distância adulterada e corredor incompatível", () => {
  for (const changes of [
    { path: [0, 2, 0] },
    { path: [0, 1, 0], distanceMm: 6000 },
    { distanceMm: 9000 },
    { path: [0, 1, 2] },
  ])
    expect(() => track(graph, { ...tour, ...changes })).toThrow();
  expect(() =>
    track({ ...graph, aisles: graph.aisles.slice(0, 1) }, tour),
  ).toThrow();
  expect(() =>
    track(
      { ...graph, edges: [...graph.edges, { a: 0, b: 2, aisle: 0 }] },
      tour,
    ),
  ).toThrow();
});
it("admite coleta no próprio acesso sem criar movimento", () => {
  const line = track(
    { ...graph, tasks: [{ id, node: 0 }] },
    { distanceMm: 0, path: [0], tasks: [id] },
  );
  expect(poseAt(line, 0)).toEqual({ x: 0, z: 0, yaw: 0 });
});
