import { z } from "../../../../validation";
import type { Quat, Vec3 } from "../math/coordinates";

export type TwinContext = "OPERATIONAL" | "SIMULATION" | "EDITOR_DRAFT";
export type Provenance = "OBSERVED" | "SIMULATED" | "ESTIMATED" | "STATIC";
export type EntityClassification = "OPERATIONAL" | "DECORATIVE";
export type FreshnessState =
  "LIVE" | "RECONNECTING" | "STALE" | "OFFLINE" | "NA";
export type ActionLifecycle =
  "idle" | "preview" | "pending" | "confirmed" | "rejected";
export type TwinSceneType =
  | "WORLD"
  | "FACTORY"
  | "WAREHOUSE"
  | "CARGO"
  | "PORT"
  | "RAIL"
  | "DATACENTER"
  | "CUSTOM";

export interface MotionSpanV2 {
  startMs: number;
  endMs: number;
  pathRef?: string | null;
  action: string;
  resourceIds: string[];
  interpolation: "LINEAR" | "PATH" | "STEP";
}

export interface SceneEntityV2 {
  id: string;
  domainRef?: { type: string; id: string } | null;
  assetRef: string;
  assetVersion: string;
  parentId?: string | null;
  classification: EntityClassification;
  pose: { positionM: Vec3; rotationQuat: Quat };
  bboxM: Vec3;
  state: string;
  provenance: Provenance;
  entityRevision: number;
  motion?: MotionSpanV2 | null;
  metadata?: Record<string, unknown>;
}

export interface TwinBoundsM {
  widthM: number;
  depthM: number;
  heightM: number;
}

export interface TwinSnapshotV2 {
  schemaVersion: 2;
  sceneId: string;
  tenantId: string;
  siteId: string;
  sceneType: TwinSceneType;
  context: TwinContext;
  sceneRevision: number;
  layoutVersion: string;
  cursor: string;
  logicalTimeMs: number;
  runId?: string | null;
  coordinateFrameId: string;
  assetManifestVersion: string;
  freshness: FreshnessState;
  boundsM: TwinBoundsM;
  entities: SceneEntityV2[];
}

export interface TwinEventV2 {
  schemaVersion: 2;
  eventId: string;
  eventType: string;
  tenantId: string;
  siteId?: string | null;
  aggregateId: string;
  context: TwinContext;
  sequence: number;
  cursor: string;
  logicalTimeMs: number;
  layoutVersion: string;
  assetManifestVersion: string;
  correlationId: string;
  cause: string;
}

export interface MetricReading {
  key: string;
  label: string;
  value: number | null;
  unit: string;
  timestampIso: string | null;
  provenance: Provenance;
  freshness: FreshnessState;
  definition: string;
}

const component = z.number().min(-100000).max(100000);
const vector = z.tuple([component, component, component]);
const unit = z.number().min(-1).max(1);
const revision = z.int().nonnegative();

export const entity = z.object({
  id: z.guid(),
  domainRef: z.object({ type: z.string().min(1), id: z.guid() }),
  classification: z.literal("OPERATIONAL"),
  assetRef: z.string().min(1),
  assetVersion: z.string().min(1),
  pose: z.object({
    positionM: vector,
    rotationQuat: z
      .tuple([unit, unit, unit, unit])
      .refine((q) => Math.abs(Math.hypot(...q) - 1) < 1e-4),
  }),
  bboxM: vector.refine((v) => v.every((n) => n > 0)),
  state: z.string().min(1),
  provenance: z.enum(["OBSERVED", "SIMULATED", "ESTIMATED", "STATIC"]),
  entityRevision: revision,
});

export const sceneEntityV2Schema = z.object({
  id: z.string().min(1),
  domainRef: z
    .object({ type: z.string().min(1), id: z.string().min(1) })
    .nullable()
    .optional(),
  assetRef: z.string().min(1),
  assetVersion: z.string().min(1),
  parentId: z.string().min(1).nullable().optional(),
  classification: z.enum(["OPERATIONAL", "DECORATIVE"]),
  pose: z.object({
    positionM: vector,
    rotationQuat: z
      .tuple([unit, unit, unit, unit])
      .refine((q) => Math.abs(Math.hypot(...q) - 1) < 1e-3),
  }),
  bboxM: vector.refine((v) => v.every((n) => n > 0)),
  state: z.string().min(1),
  provenance: z.enum(["OBSERVED", "SIMULATED", "ESTIMATED", "STATIC"]),
  entityRevision: revision,
  motion: z
    .object({
      startMs: z.number().nonnegative(),
      endMs: z.number().nonnegative(),
      pathRef: z.string().nullable().optional(),
      action: z.string().min(1),
      resourceIds: z.array(z.string()),
      interpolation: z.enum(["LINEAR", "PATH", "STEP"]),
    })
    .nullable()
    .optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const twinSnapshotV2Schema = z.object({
  schemaVersion: z.literal(2),
  sceneId: z.string().min(1),
  tenantId: z.guid(),
  siteId: z.guid(),
  sceneType: z.enum([
    "WORLD",
    "FACTORY",
    "WAREHOUSE",
    "CARGO",
    "PORT",
    "RAIL",
    "DATACENTER",
    "CUSTOM",
  ]),
  context: z.enum(["OPERATIONAL", "SIMULATION", "EDITOR_DRAFT"]),
  sceneRevision: revision,
  layoutVersion: z.string().min(1),
  cursor: z.string().regex(/^(0|[1-9]\d{0,15})$/),
  logicalTimeMs: z.number().int().min(0),
  runId: z.guid().nullable().optional(),
  coordinateFrameId: z.string().min(1),
  assetManifestVersion: z.string().min(1),
  freshness: z.enum(["LIVE", "RECONNECTING", "STALE", "OFFLINE", "NA"]),
  boundsM: z.object({
    widthM: z.number().positive(),
    depthM: z.number().positive(),
    heightM: z.number().positive(),
  }),
  entities: z.array(sceneEntityV2Schema),
});

export const twinEventV2Schema = z.object({
  schemaVersion: z.literal(2),
  eventId: z.string().min(1),
  eventType: z.string().min(1),
  tenantId: z.guid(),
  siteId: z.guid().nullable().optional(),
  aggregateId: z.string().min(1),
  context: z.enum(["OPERATIONAL", "SIMULATION", "EDITOR_DRAFT"]),
  sequence: revision,
  cursor: z.string().regex(/^(0|[1-9]\d{0,15})$/),
  logicalTimeMs: z.number().int().min(0),
  layoutVersion: z.string().min(1),
  assetManifestVersion: z.string().min(1),
  correlationId: z.string().min(1),
  cause: z.string(),
});

export type Scope = { tenant: string; site: string };
export function factoryContract({ tenant, site }: Scope) {
  const sceneId = "factory/" + site;
  const scope = z.object({
    schemaVersion: z.literal(2),
    tenantId: z.literal(z.guid().parse(tenant)),
    siteId: z.literal(z.guid().parse(site)),
    context: z.literal("OPERATIONAL"),
    cursor: z.string().regex(/^(0|[1-9]\d{0,15})$/),
    logicalTimeMs: z.int().min(0).max(8640000000000000),
    layoutVersion: z.literal("factory-grid-v1"),
    assetManifestVersion: z.literal("factory-procedural-v1"),
    cause: z.string(),
    runId: z.never().optional(),
  });
  return {
    snapshot: scope.extend({
      sceneId: z.literal(sceneId),
      coordinateFrameId: z.literal("site/" + site),
      sceneRevision: revision,
    }),
    invalidation: scope
      .extend({
        aggregateId: z.literal(sceneId),
        eventId: z.string(),
        correlationId: z.guid(),
        sequence: revision,
      })
      .refine(
        (e) =>
          e.cursor === String(e.sequence) &&
          e.eventId === tenant + "/" + sceneId + "/" + e.cursor,
      ),
  };
}

export function reconciliation(
  type: string | undefined,
  id: string | undefined,
  sequence: number,
  cursor?: number,
) {
  if ((type !== "snapshot" && type !== "change") || id !== String(sequence))
    throw new Error("Evento incompatível.");
  if (type === "snapshot") return "refresh";
  if (cursor !== undefined && sequence <= cursor) return "ignore";
  return cursor !== undefined && sequence === cursor + 1
    ? "advance"
    : "refresh";
}

/** Converts legacy v1 FactoryScene snapshots into normalized TwinSnapshotV2 (INT-02). */
export function fromV1FactorySnapshot(
  tenantId: string,
  v1: {
    sceneId: string;
    siteId: string;
    revision: number;
    time: string;
    entities: Array<{
      entityId: string;
      metadataRef: string;
      domainType: string;
      geometryRef: string;
      pose: Vec3;
      dimensions: Vec3;
      state: string;
    }>;
  },
): TwinSnapshotV2 {
  return {
    schemaVersion: 2,
    sceneId: v1.sceneId,
    tenantId,
    siteId: v1.siteId,
    sceneType: "FACTORY",
    context: "OPERATIONAL",
    sceneRevision: v1.revision,
    layoutVersion: "factory-grid-v1",
    cursor: String(v1.revision),
    logicalTimeMs: Date.parse(v1.time) || 0,
    runId: null,
    coordinateFrameId: `site/${v1.siteId}`,
    assetManifestVersion: "atlas-3d-v1",
    freshness: "LIVE",
    boundsM: { widthM: 36, depthM: 24, heightM: 10 },
    entities: v1.entities.map((m) => ({
      id: m.entityId,
      domainRef: { type: m.domainType, id: m.entityId },
      assetRef: m.geometryRef === "press" ? "hydraulic-press" : "robot-6axis",
      assetVersion: "1.0.0",
      parentId: null,
      classification: "OPERATIONAL",
      pose: { positionM: m.pose, rotationQuat: [0, 0, 0, 1] },
      bboxM: m.dimensions,
      state: m.state,
      provenance: "OBSERVED",
      entityRevision: v1.revision,
      motion: null,
      metadata: { code: m.metadataRef },
    })),
  };
}
