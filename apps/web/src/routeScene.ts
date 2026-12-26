import { z } from "./validation";
const code = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  n = z.int().nonnegative(),
  pos = z.int().positive();
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const edge = z.object({ source: code, target: code, meters: n, seconds: n });
const vehicle = z.object({
  id: code,
  driverId: code,
  depot: code,
  returnToDepot: z.boolean(),
  payloadG: pos,
  volumeMm3: pos,
  fixedCents: n,
  kmCents: n,
  hourCents: n,
});
const trip = z.object({
  vehicleId: code,
  driverId: code,
  departureS: n,
  endS: n,
  meters: n,
  driveS: n,
  serviceS: n,
  emptyMeters: n,
  waitS: n,
  costCents: n,
  lateCents: n,
  visits: z
    .array(
      z.object({
        shipmentId: code,
        site: code,
        kind: z.enum(["PICKUP", "DROPOFF"]),
        startS: n,
        arrivalS: n,
        endS: n,
        meters: n,
        loadG: n,
        loadMm3: n,
      }),
    )
    .min(2)
    .max(128),
});
const plan = z.object({
  trips: z.array(trip).max(32),
  unassigned: z.array(z.object({ shipmentId: code, reason: code })).max(64),
  costCents: n,
  lateCents: n,
  omissionCents: n,
});
const detail = z.object({
  run: z.object({
    id: z.guid(),
    appointmentId: z.guid().nullish(),
    loadId: z.guid().nullish(),
    cargoId: z.guid().nullish(),
    siteId: z.guid(),
    origin: z.iso.datetime({ offset: true }),
    inputHash: hash,
  }),
  input: z.object({
    graph: z.object({
      version: code,
      notice: z.string(),
      nodes: z
        .array(
          z.object({
            code,
            lon: z.number().min(-180).max(180),
            lat: z.number().min(-90).max(90),
          }),
        )
        .max(2048),
      roads: z.array(edge).max(8192),
    }),
    closed: z.array(z.tuple([code, code])),
    problem: z.object({
      seed: n,
      timeLimitMs: pos,
      vehicles: z.array(vehicle).max(32),
      shipments: z
        .array(
          z.object({
            id: code,
            massG: pos,
            volumeMm3: pos,
            dropoff: z.object({ window: z.object({ endS: n }) }),
          }),
        )
        .max(64),
    }),
  }),
  result: z.object({
    inputHash: hash,
    geometry: z
      .array(edge.extend({ vertices: z.array(code).min(1).max(2048) }))
      .max(320),
    solution: z.object({
      algorithmId: z.literal("ALG-04"),
      version: z.union([z.literal(1), z.literal(2)]),
      seed: n,
      timeLimitMs: pos,
      reason: code.nullish(),
      selected: z.enum(["OR_TOOLS", "BASELINE"]),
      solverStatus: code,
      durationMs: n,
      baseline: plan,
      solver: plan.nullish(),
    }),
  }),
});
export type Point = [number, number];
export type Alternative = "BASELINE" | "OR_TOOLS";
export function routeScene(raw: unknown, id: string, site: string) {
  const data = detail.parse(raw),
    { run, input, result } = data;
  if (
    run.id !== id ||
    (run.appointmentId &&
      (!run.loadId ||
        !run.cargoId ||
        input.problem.shipments.length !== 1 ||
        input.problem.shipments[0]?.id !== run.appointmentId)) ||
    run.siteId !== site ||
    run.inputHash !== result.inputHash ||
    input.problem.timeLimitMs !== result.solution.timeLimitMs ||
    input.problem.seed !== result.solution.seed ||
    (result.solution.selected === "OR_TOOLS" && !result.solution.solver)
  )
    throw Error("A proposta não corresponde à execução.");
  const locations = new Map(
    input.graph.nodes.map((p) => [p.code, [p.lon, p.lat] as Point]),
  );
  const locate = (code: string) => {
    const xy = locations.get(code);
    if (!xy) throw Error("Nó ausente no grafo da execução.");
    return xy;
  };
  const network = new Map(
    input.graph.roads.map((r) => [r.source + ">" + r.target, r]),
  );
  const closed = new Set(input.closed.map((r) => r.join(">")));
  const paths = new Map(
    result.geometry.map((p) => [p.source + ">" + p.target, p]),
  );
  if (
    paths.size !== result.geometry.length ||
    locations.size !== input.graph.nodes.length
  )
    throw Error("Trecho ou nó duplicado.");
  for (const path of result.geometry) {
    let meters = 0,
      seconds = 0;
    const nodes = path.vertices;
    if (nodes[0] !== path.source || nodes.at(-1) !== path.target)
      throw Error("Extremos do trecho divergentes.");
    for (let i = 1; i < nodes.length; i++) {
      const key = nodes[i - 1] + ">" + nodes[i],
        road = network.get(key);
      if (!road || closed.has(key))
        throw Error("Trecho inexistente ou bloqueado.");
      meters += road.meters;
      seconds += road.seconds;
    }
    if (path.meters !== meters || path.seconds !== seconds)
      throw Error("Distância ou duração divergente.");
  }
  const vehicles = new Map(input.problem.vehicles.map((v) => [v.id, v]));
  function project(p: z.infer<typeof plan>) {
    const trips = p.trips.map((t) => {
      const truck = vehicles.get(t.vehicleId);
      if (!truck || truck.driverId !== t.driverId)
        throw Error("Recurso divergente.");
      let from = truck.depot,
        meters = 0,
        time = t.departureS;
      const segments = [
        ...t.visits.map((v) => v.site),
        ...(truck.returnToDepot ? [from] : []),
      ].map((to, i) => {
        const path = paths.get(from + ">" + to);
        if (!path) throw Error("Caminho indisponível na proposta.");
        meters += path.meters;
        time += path.seconds;
        const visit = t.visits[i];
        if (visit) {
          if (visit.meters !== meters || visit.arrivalS !== time)
            throw Error("Horário ou distância divergente na parada.");
          time = visit.endS;
        }
        from = to;
        return { ...path, coordinates: path.vertices.map(locate), visit };
      });
      if (meters !== t.meters || time !== t.endS)
        throw Error("Trajeto incompatível com o plano.");
      const distanceCents = Number(
        (BigInt(truck.kmCents) * BigInt(meters) + 999n) / 1000n,
      );
      const timeCents = Number(
        (BigInt(truck.hourCents) * BigInt(t.endS - t.departureS) + 3599n) /
          3600n,
      );
      const fixedCents = truck.fixedCents;
      if (
        t.endS < t.departureS ||
        t.costCents !== fixedCents + distanceCents + timeCents
      )
        throw Error("Tarifas divergentes do custo do trajeto.");
      return { ...t, segments, fixedCents, distanceCents, timeCents };
    });
    if (
      p.costCents !== trips.reduce((sum, t) => sum + t.costCents, 0) ||
      p.lateCents !== trips.reduce((sum, t) => sum + t.lateCents, 0)
    )
      throw Error("Custo da alternativa incompatível com os trajetos.");
    return { ...p, trips };
  }
  const { solution } = result;
  return {
    run,
    graph: input.graph,
    problem: input.problem,
    closed,
    locate,
    solution,
    plans: {
      BASELINE: project(solution.baseline),
      OR_TOOLS: solution.solver ? project(solution.solver) : null,
    },
  };
}
export type RouteScene = ReturnType<typeof routeScene>;
export type Trip = RouteScene["plans"]["BASELINE"]["trips"][number];
