import { z } from "./validation";
const n = z.int().nonnegative(),
  positive = z.int().positive();
const size = z.object({
  widthMm: positive.max(200000),
  depthMm: positive.max(200000),
  heightMm: positive.max(30000),
});
const place = size.extend({
  id: z.guid(),
  code: z.string().min(1),
  kind: z.enum(["BIN", "AISLE", "STAGING", "DOCK"]),
  area: z.string().min(1),
  rack: z.string().nullish(),
  tier: positive.max(100).nullish(),
  xMm: n,
  zMm: n,
  yMm: n,
  maxMassG: positive.nullish(),
  temperature: z.enum(["AMBIENT", "CHILLED", "FROZEN"]).nullish(),
  allowedSku: z.string().nullish(),
  usedMassG: n,
  usedVolumeMm3: n,
  lots: n,
  nearestExpiry: z.iso.date().nullish(),
  matches: z.boolean(),
});
const snapshot = z.object({
  siteId: z.guid(),
  time: z.iso.datetime({ offset: true }),
  siteDate: z.iso.date(),
  cursor: n,
  floor: size.extend({ revision: positive }).nullish(),
  places: z.array(place).max(5000),
});
export type Place = z.infer<typeof place>;
export type Vector = [number, number, number];
export const cube = (b: Place) => b.widthMm * b.heightMm * b.depthMm;
export function load(b: Place) {
  return b.maxMassG
    ? Math.max(b.usedMassG / b.maxMassG, b.usedVolumeMm3 / cube(b))
    : 0;
}
export function occupancyBand(ratio: number) {
  if (ratio >= 0.9) return "full";
  if (ratio >= 0.75) return "wh-high";
  if (ratio >= 0.5) return "wh-mid";
  return ratio > 0 ? "used" : "wh-vacant";
}
export function transform(b: Place) {
  const pose: Vector = [
    (b.xMm + b.widthMm / 2) / 1000,
    (b.yMm + b.heightMm / 2) / 1000,
    (b.zMm + b.depthMm / 2) / 1000,
  ];
  const dimensions: Vector = [
    b.widthMm / 1000,
    b.heightMm / 1000,
    b.depthMm / 1000,
  ];
  return {
    entityId: b.id,
    metadataRef: b.id,
    domainType: "LOCATION",
    geometryRef: b.kind,
    pose,
    dimensions,
    state: load(b),
    data: b,
  };
}
export type Element3D = ReturnType<typeof transform>;
export function warehouseScene(value: unknown, site: string) {
  const data = snapshot.parse(value);
  if (data.siteId !== site) throw new Error("Planta de outra unidade.");
  const floor = data.floor ?? undefined;
  const entities = new Map<string, Element3D>();
  for (const b of data.places) {
    const storage = b.kind === "BIN" || b.kind === "STAGING";
    if (
      !floor ||
      entities.has(b.id) ||
      b.xMm + b.widthMm > floor.widthMm ||
      b.yMm + b.heightMm > floor.heightMm ||
      b.zMm + b.depthMm > floor.depthMm ||
      (b.kind === "BIN") !== !!b.tier ||
      (b.kind === "BIN") !== !!b.rack ||
      storage !== !!b.maxMassG ||
      storage !== !!b.temperature ||
      !!b.lots !== !!b.usedMassG ||
      !!b.lots !== !!b.usedVolumeMm3 ||
      (!storage && b.lots > 0) ||
      load(b) > 1
    )
      throw new Error("Endereço inválido na planta.");
    entities.set(b.id, transform(b));
  }
  return {
    ...data,
    sceneId: "warehouse/" + site,
    context: "OPERATIONAL" as const,
    revision: floor?.revision ?? 0,
    floor,
    entities,
  };
}
export type WarehouseScene = ReturnType<typeof warehouseScene>;
export function expiry(p: Place, day: string) {
  if (!p.nearestExpiry) return "none";
  const days = (Date.parse(p.nearestExpiry) - Date.parse(day)) / 86400000;
  return days < 0 ? "expired" : days <= 7 ? "soon" : "valid";
}
