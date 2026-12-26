import { z } from "./validation";
const mm = z.int().nonnegative().max(200000);
const node = z.int().nonnegative();
const point = z.object({ x: mm, z: mm });
export const graphSchema = z.object({
  nodes: z.array(point).min(1).max(2048),
  edges: z.array(z.object({ a: node, b: node, aisle: node })).max(4096),
  aisles: z
    .array(point.extend({ right: mm, front: mm }))
    .min(1)
    .max(512),
  depot: node,
  tasks: z.array(z.object({ id: z.guid(), node })).max(128),
  maxMassG: z.int().positive(),
  maxVolumeMm3: z.int().positive(),
});
type Graph = z.infer<typeof graphSchema>;
type Point = z.infer<typeof point>;
type Tour = { path: number[]; distanceMm: number; tasks: string[] };
export type Track = {
  points: Point[];
  offsets: number[];
  stops: { id: string; offset: number }[];
  distanceMm: number;
};

function check(ok: unknown): asserts ok {
  if (!ok)
    throw new Error("O trajeto não corresponde aos corredores da planta.");
}
export function track(graph: Graph, tour: Tour): Track {
  const edges = new Set<number>();
  for (const { a, b, aisle } of graph.edges) {
    const box = graph.aisles[aisle],
      left = graph.nodes[a],
      right = graph.nodes[b];
    check(box && left && right && a !== b);
    check(
      [left, right].every(
        (p) =>
          p.x >= box.x && p.x <= box.right && p.z >= box.z && p.z <= box.front,
      ),
    );
    check((left.x === right.x) !== (left.z === right.z));
    edges.add(a * 2048 + b);
    edges.add(b * 2048 + a);
  }
  const { path, distanceMm } = tour;
  check(
    path[0] === graph.depot &&
      path.at(-1) === graph.depot &&
      tour.tasks.length > 0,
  );
  const offsets: number[] = [];
  let length = 0;
  const points = path.map((index, i) => {
    const p = graph.nodes[index];
    check(p);
    if (i) {
      const prev = path[i - 1]!;
      check(edges.has(prev * 2048 + index));
      const a = graph.nodes[prev]!;
      length += Math.abs(p.x - a.x) + Math.abs(p.z - a.z);
    }
    offsets.push(length);
    return p;
  });
  check(length === distanceMm);
  const nodes = new Map(graph.tasks.map((t) => [t.id, t.node]));
  let cursor = 0;
  const stops = tour.tasks.map((id) => {
    const at = nodes.get(id);
    check(at !== undefined);
    cursor = path.indexOf(at, cursor);
    check(cursor !== -1);
    return { id, offset: offsets[cursor]! };
  });
  return { points, offsets, stops, distanceMm };
}

// Busca binária pelo comprimento acumulado. A interpolação nunca corta esquinas.
export function poseAt(line: Track, mm: number) {
  const { points, offsets, distanceMm } = line;
  check(Number.isFinite(mm));
  const distance = Math.min(distanceMm, Math.max(0, mm));
  let lo = 0,
    hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (offsets[mid]! <= distance) lo = mid;
    else hi = mid;
  }
  const a = points[lo]!,
    b = points[hi]!,
    dx = b.x - a.x,
    dz = b.z - a.z;
  const alpha = distanceMm
    ? (distance - offsets[lo]!) / (offsets[hi]! - offsets[lo]!)
    : 0;
  return {
    x: (a.x + alpha * dx) / 1000,
    z: (a.z + alpha * dz) / 1000,
    yaw: Math.atan2(dx, dz),
  };
}
