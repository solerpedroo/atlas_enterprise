import { z } from "./validation";
const n = z.int().nonnegative(),
  pos = z.int().positive(),
  id = z.guid();
const size = z.object({
  widthMm: pos.max(20000),
  heightMm: pos.max(20000),
  depthMm: pos.max(30000),
});
const input = z.object({
  vehicle: size.extend({ id, payloadG: pos, temperature: z.string() }),
  items: z
    .array(
      size.extend({
        id,
        stop: pos,
        priority: pos,
        fragile: z.boolean(),
        orientation: z.enum(["FREE", "UPRIGHT", "FIXED"]),
        grossG: pos,
        maxStackG: n,
      }),
    )
    .min(1)
    .max(200),
  zones: z
    .array(z.object({ endMm: pos, maxMassG: pos }))
    .min(1)
    .max(2),
  door: z.object({ x: n, widthMm: pos, heightMm: pos }),
  requireAccess: z.literal(true),
});
const placement = size.extend({
  id,
  x: n,
  y: n,
  z: n,
  rotation: z.enum(["XYZ", "ZYX", "XZY", "YXZ", "YZX", "ZXY"]),
  supportIds: z.array(id),
  supportAreaMm2: pos,
  topLoadG: n,
});
const plan = z.object({
  placements: z.array(placement).max(200),
  unloadOrder: z.array(id).max(200),
  omitted: z.array(z.object({ id, reason: z.string().min(1) })).max(200),
  zoneMassG: z.array(n),
  massG: n,
  volumeMm3: n,
  usableVolumeMm3: pos,
  massFillPpm: n.max(1000000),
  volumeFillPpm: n.max(1000000),
  centerMm: z.object({ x: z.number(), y: z.number(), z: z.number() }).nullish(),
});
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const detail = z.object({
  run: z.object({
    id,
    loadVersion: pos,
    state: z.enum(["SUCCEEDED", "PARTIAL", "TIMED_OUT", "QUEUED"]),
    current: z.boolean(),
    inputHash: hash,
    createdAt: z.iso.datetime({ offset: true }),
  }),
  destinations: z.array(z.string().min(1)).min(1).max(32),
  input,
  result: z
    .object({
      inputHash: hash,
      algorithmId: z.literal("ALG-05"),
      selected: z.enum(["FIRST_FIT", "EXTREME_VOLUME", "EXTREME_MASS"]),
      termination: z.enum(["COMPLETED", "TIME_LIMIT"]),
      baseline: plan,
      proposal: plan,
    })
    .nullish(),
});
export type CargoPose = z.infer<typeof placement>;
export type Vector = [number, number, number];
export function transformCargo(p: CargoPose) {
  const pose: Vector = [
    (p.x + p.widthMm / 2) / 1000,
    (p.y + p.heightMm / 2) / 1000,
    (p.z + p.depthMm / 2) / 1000,
  ];
  const dimensions: Vector = [
    p.widthMm / 1000,
    p.heightMm / 1000,
    p.depthMm / 1000,
  ];
  return {
    entityId: p.id,
    metadataRef: p.id,
    domainType: "HANDLING_UNIT",
    geometryRef: "BOX",
    pose,
    dimensions,
    data: p,
  };
}
export function cargoScene(
  raw: unknown,
  siteId: string,
  runId: string,
  vehicleId: string,
  reference = false,
) {
  const data = detail.parse(raw);
  const { run, input, result, destinations } = data;
  const v = input.vehicle;
  const fail = () => {
    throw Error("A geometria recebida diverge da carga. Atualize o histórico.");
  };
  if (
    run.id !== runId ||
    vehicleId !== v.id ||
    !result ||
    run.inputHash !== result.inputHash
  )
    throw Error("Resultado de carga ausente ou incompatível.");
  const plan = reference ? result.baseline : result.proposal;
  const items = new Map(input.items.map((i) => [i.id, i]));
  const remaining = new Set(items.keys());
  if (
    remaining.size !== input.items.length ||
    plan.zoneMassG.length !== input.zones.length ||
    plan.placements.length !== plan.unloadOrder.length
  )
    fail();
  const entities = plan.placements.map((p, index) => {
    const item = items.get(p.id);
    if (
      !item ||
      !remaining.delete(p.id) ||
      destinations.length < item.stop ||
      plan.unloadOrder[plan.placements.length - index - 1] !== p.id ||
      p.x + p.widthMm > v.widthMm ||
      p.y + p.heightMm > v.heightMm ||
      p.z + p.depthMm > v.depthMm
    )
      throw Error("Posição incompatível com o veículo.");
    for (let i = 0; i < index; i++) {
      const b = plan.placements[i]!;
      if (
        b.x < p.x + p.widthMm &&
        p.x < b.x + b.widthMm &&
        b.y < p.y + p.heightMm &&
        p.y < b.y + b.heightMm &&
        b.z < p.z + p.depthMm &&
        p.z < b.z + b.depthMm
      )
        fail();
    }
    return {
      ...transformCargo(p),
      item,
      destination: destinations[item.stop - 1]!,
      state: "PLACED",
    };
  });
  for (const o of plan.omitted) if (!remaining.delete(o.id)) fail();
  if (remaining.size) fail();
  return {
    sceneId: run.id,
    siteId,
    context: "PLANNING",
    revision: run.loadVersion,
    cursor: run.id,
    time: run.createdAt,
    entities,
    items,
    plan,
    input,
    run,
    result,
    destinations,
  };
}
export type CargoScene = ReturnType<typeof cargoScene>;
