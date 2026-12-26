import {
  entity,
  factoryContract,
  type Scope,
} from "./features/twin/engine/scene/contract";
import { z } from "./validation";
import { createStore } from "zustand/vanilla";

const count = z.int().nonnegative();
const time = z.iso.datetime({ offset: true });
const vector = z.tuple([z.number(), z.number(), z.number()]);
const operation = z.object({
  orderId: z.guid(),
  orderCode: z.string(),
  position: z.int().positive(),
  quantity: z.int().positive(),
  planned: time,
  started: time.nullish(),
  paused: time.nullish(),
});
const station = z.object({
  entityId: z.guid(),
  metadataRef: z.string().min(1),
  domainType: z.literal("MACHINE"),
  geometryRef: z.enum(["press", "assembly"]),
  pose: vector,
  dimensions: vector.refine((v) => v.every((n) => n > 0)),
  state: z.enum(["idle", "running", "blocked", "maintenance", "fault"]),
  center: z.string(),
  capacity: z.int().positive(),
  onShift: z.boolean(),
  stopReason: z.string().nullish(),
  stopStart: time.nullish(),
  stopEnd: time.nullish(),
  pending: count,
  queuedUnits: count,
  queue: z.array(operation).max(20),
});
const change = z.object({
  siteId: z.guid(),
  schemaVersion: z.literal(1),
  revision: count,
  time,
  cause: z.string(),
});
const frame = change.extend({
  sceneId: z.string(),
  context: z.literal("OPERATIONAL"),
  cursor: count,
  entities: z.array(station).max(64),
  totals: z.object({
    pending: count,
    passed: count,
    failed: count,
    scrap: count,
  }),
});
export type Station = z.infer<typeof station>;
export function normalize(raw: unknown, site: string) {
  const { entities, ...data } = frame.parse(raw);
  const byId = new Map(entities.map((m) => [m.entityId, m]));
  if (
    data.siteId !== site ||
    data.sceneId !== "factory/" + site ||
    data.cursor !== data.revision ||
    byId.size !== entities.length
  )
    throw new Error("Revisão incompatível.");
  return { ...data, byId };
}
export type Frame = Omit<ReturnType<typeof normalize>, "schemaVersion"> & {
  schemaVersion: 1 | 2;
};
const v2Station = entity
  .extend({
    domainRef: z.object({ type: z.literal("MACHINE"), id: z.guid() }),
    assetRef: station.shape.geometryRef,
    assetVersion: z.literal("1"),
    state: station.shape.state,
    provenance: z.literal("OBSERVED"),
    details: station.omit({
      entityId: true,
      domainType: true,
      geometryRef: true,
      pose: true,
      dimensions: true,
      state: true,
    }),
  })
  .refine(
    (m) =>
      m.id === m.domainRef.id &&
      m.pose.positionM[1] === 0 &&
      m.pose.rotationQuat.every((v, i) => v === (i === 3 ? 1 : 0)) &&
      m.bboxM.every((n, i) => n === [3.6, 3, 2.6][i]),
  );

export function decodeFactory(scope: Scope) {
  const contract = factoryContract(scope).snapshot.extend({
    entities: z.array(v2Station).max(64),
    totals: frame.shape.totals,
  });
  return (raw: unknown): Frame => {
    const data = contract.parse(raw);
    if (
      data.cursor !== String(data.sceneRevision) ||
      data.entities.some((m) => m.entityRevision !== data.sceneRevision)
    )
      throw new Error("Revisão incompatível.");
    const byId = new Map<string, Station>();
    for (const m of data.entities) {
      if (byId.has(m.id)) throw new Error("Máquina duplicada.");
      byId.set(m.id, {
        ...m.details,
        entityId: m.id,
        domainType: m.domainRef.type,
        geometryRef: m.assetRef,
        state: m.state,
        pose: m.pose.positionM,
        dimensions: m.bboxM,
      });
    }
    return {
      schemaVersion: 2,
      sceneId: data.sceneId,
      siteId: data.siteId,
      context: data.context,
      revision: data.sceneRevision,
      cursor: data.sceneRevision,
      time: new Date(data.logicalTimeMs).toISOString(),
      cause: data.cause,
      totals: data.totals,
      byId,
    };
  };
}

export function sceneStore(
  site: string,
  decode: (raw: unknown) => Frame = (raw) => normalize(raw, site),
) {
  return createStore<{
    live?: Frame;
    selected?: string;
    choose: (id: string) => void;
    replace: (raw: unknown) => void;
    clear: () => void;
  }>((set) => ({
    choose: (selected) => set({ selected }),
    replace: (raw) => {
      const live = decode(raw);
      set((old) =>
        old.live && old.live.cursor >= live.cursor
          ? old
          : {
              live,
              selected:
                old.selected && live.byId.has(old.selected)
                  ? old.selected
                  : undefined,
            },
      );
    },
    clear: () => set({ live: undefined, selected: undefined }),
  }));
}
export const states = {
  idle: "Livre",
  running: "Em produção",
  blocked: "Bloqueada",
  maintenance: "Manutenção",
  fault: "Falha",
};
export const colors = {
  idle: "#59dcc4",
  running: "#69adff",
  blocked: "#aec1dc",
  maintenance: "#fbb354",
  fault: "#ff736b",
};
export function extent(items: Station[]) {
  const x = items.map((m) => m.pose[0]),
    z = items.map((m) => m.pose[2]);
  const left = Math.min(-4, ...x) - 7,
    right = Math.max(4, ...x) + 11,
    back = Math.min(0, ...z) - 4,
    front = Math.max(5, ...z) + 4;
  return {
    left,
    right,
    front,
    back,
    width: right - left,
    depth: front - back,
    cx: (left + right) / 2,
    cz: (front + back) / 2,
  };
}
