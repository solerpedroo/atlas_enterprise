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
export const change = z.object({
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
export type Frame = ReturnType<typeof normalize>;
export function sceneStore(site: string) {
  return createStore<{
    live?: Frame;
    selected?: string;
    choose: (id: string) => void;
    replace: (raw: unknown) => void;
    clear: () => void;
  }>((set) => ({
    choose: (selected) => set({ selected }),
    replace: (raw) => {
      const live = normalize(raw, site);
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
