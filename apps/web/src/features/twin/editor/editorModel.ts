import {
  IDENTITY_QUAT,
  localToWorldPose,
  quatFromYaw,
  worldToLocalPose,
  yawFromQuat,
  type Pose3D,
  type Quat,
  type Vec3,
} from "../engine/math/coordinates";

export interface EditorEntity {
  id: string;
  domainRef?: { type: string; id: string } | null;
  assetRef: string;
  assetVersion: string;
  parentId?: string | null;
  classification: "OPERATIONAL" | "DECORATIVE";
  pose: { positionM: Vec3; rotationQuat: Quat };
  bboxM: Vec3;
  state: string;
  provenance: "OBSERVED" | "SIMULATED" | "ESTIMATED" | "STATIC";
  solid: boolean;
  properties: Record<string, unknown>;
}

export interface EditorZone {
  id: string;
  name: string;
  kind: "WORK_ZONE" | "INTERDICTED" | "SAFETY_EXCLUSION" | "STAGING";
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  heightM: number;
}

export interface EditorNavNode {
  id: string;
  x: number;
  y: number;
  z: number;
  allowedAgents: string[];
}

export interface EditorNavEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  widthM: number;
  maxSpeedMs: number;
  bidirectional: boolean;
  capacity: number;
}

export interface EditorSceneDoc {
  name: string;
  layoutVersion: string;
  sceneType:
    | "WORLD"
    | "FACTORY"
    | "WAREHOUSE"
    | "CARGO"
    | "PORT"
    | "RAIL"
    | "DATACENTER"
    | "CUSTOM";
  boundsM: { widthM: number; depthM: number; heightM: number };
  entities: EditorEntity[];
  zones: EditorZone[];
  navGraph: { nodes: EditorNavNode[]; edges: EditorNavEdge[] };
}

export interface AxisLock {
  x: boolean;
  y: boolean;
  z: boolean;
}

export function snapNumber(val: number, step: number): number {
  if (!Number.isFinite(step) || step <= 0) return val;
  return Math.round(val / step) * step;
}

export function createTemplateDoc(
  template: "empty" | "industrial-lab" | "warehouse-cell",
  name = "Site de Laboratório 3D",
  version = "lab-v1",
): EditorSceneDoc {
  if (template === "empty") {
    return {
      name,
      layoutVersion: version,
      sceneType: "CUSTOM",
      boundsM: { widthM: 40, depthM: 30, heightM: 12 },
      entities: [],
      zones: [],
      navGraph: { nodes: [], edges: [] },
    };
  }
  if (template === "warehouse-cell") {
    return {
      name,
      layoutVersion: version,
      sceneType: "WAREHOUSE",
      boundsM: { widthM: 44, depthM: 32, heightM: 12 },
      entities: [
        makeEntity("RACK-01", "pallet-rack", [-10, 0, -6], [2.7, 4.6, 1.1]),
        makeEntity("RACK-02", "pallet-rack", [-6, 0, -6], [2.7, 4.6, 1.1]),
        makeEntity("RACK-03", "pallet-rack", [-10, 0, 6], [2.7, 4.6, 1.1]),
        makeEntity("RACK-04", "pallet-rack", [-6, 0, 6], [2.7, 4.6, 1.1]),
        makeEntity(
          "ASRS-01",
          "asrs-stacker-crane",
          [2, 0, -6],
          [1.2, 7.6, 2.8],
        ),
        makeEntity("AMR-01", "amr-carrier", [2, 0, 2], [1.1, 0.45, 1.35]),
        makeEntity(
          "FORK-01",
          "forklift-counterbalance",
          [8, 0, 2],
          [1.5, 2.9, 3.4],
        ),
        makeEntity("DOCK-01", "loading-dock", [14, 0, 0], [4.2, 4.6, 2.6]),
        makeEntity("PAL-01", "euro-pallet", [8, 0, -5], [1.2, 0.15, 1.0]),
        makeEntity("CHG-01", "amr-charger", [-14, 0, 0], [1.0, 0.95, 1.0]),
      ],
      zones: [
        {
          id: "Z-STAGING",
          name: "Área de Staging",
          kind: "STAGING",
          minX: 6,
          maxX: 12,
          minZ: -8,
          maxZ: -2,
          heightM: 4,
        },
      ],
      navGraph: {
        nodes: [
          { id: "N-CH", x: -12, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
          {
            id: "N-AISLE-1",
            x: -6,
            y: 0,
            z: 0,
            allowedAgents: ["AMR", "FORKLIFT"],
          },
          {
            id: "N-AISLE-2",
            x: 2,
            y: 0,
            z: 0,
            allowedAgents: ["AMR", "FORKLIFT"],
          },
          {
            id: "N-DOCK",
            x: 10,
            y: 0,
            z: 0,
            allowedAgents: ["AMR", "FORKLIFT"],
          },
        ],
        edges: [
          {
            id: "E-1",
            fromNodeId: "N-CH",
            toNodeId: "N-AISLE-1",
            widthM: 3.0,
            maxSpeedMs: 1.6,
            bidirectional: true,
            capacity: 1,
          },
          {
            id: "E-2",
            fromNodeId: "N-AISLE-1",
            toNodeId: "N-AISLE-2",
            widthM: 3.0,
            maxSpeedMs: 1.6,
            bidirectional: true,
            capacity: 1,
          },
          {
            id: "E-3",
            fromNodeId: "N-AISLE-2",
            toNodeId: "N-DOCK",
            widthM: 3.2,
            maxSpeedMs: 1.8,
            bidirectional: true,
            capacity: 2,
          },
        ],
      },
    };
  }
  // industrial-lab: 10 distinct entities across 6+ families with connected nav graph (Gate G3D-05 template!)
  return {
    name,
    layoutVersion: version,
    sceneType: "FACTORY",
    boundsM: { widthM: 48, depthM: 32, heightM: 12 },
    entities: [
      makeEntity("CNC-01", "cnc-mill", [-12, 0, -6], [3.2, 2.5, 2.3]),
      makeEntity("PRESS-01", "hydraulic-press", [-12, 0, 5], [3.1, 3.0, 2.2]),
      makeEntity("ROB-01", "robot-6axis", [-5, 0, -6], [2.1, 2.2, 1.2]),
      makeEntity("ROB-02", "robot-6axis", [-5, 0, 5], [2.1, 2.2, 1.2]),
      makeEntity("CONV-01", "conveyor-straight", [1, 0, -6], [4.0, 0.9, 1.0]),
      makeEntity("CONV-02", "conveyor-straight", [1, 0, 5], [4.0, 0.9, 1.0]),
      makeEntity("INSP-01", "inspection-station", [7, 0, -6], [2.2, 2.5, 1.0]),
      makeEntity("BENCH-01", "assembly-workbench", [7, 0, 5], [2.1, 2.1, 1.0]),
      makeEntity("RACK-BUF", "pallet-rack", [14, 0, -5], [2.7, 4.6, 1.1]),
      makeEntity("AMR-01", "amr-carrier", [14, 0, 4], [1.1, 0.45, 1.35]),
    ],
    zones: [
      {
        id: "Z-SAFETY-1",
        name: "Exclusão Robô",
        kind: "WORK_ZONE",
        minX: -7,
        maxX: -3,
        minZ: -8,
        maxZ: -4,
        heightM: 3,
      },
    ],
    navGraph: {
      nodes: [
        { id: "N-IN", x: -16, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
        { id: "N-MID", x: 0, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
        { id: "N-OUT", x: 14, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
      ],
      edges: [
        {
          id: "E-IN-MID",
          fromNodeId: "N-IN",
          toNodeId: "N-MID",
          widthM: 3.0,
          maxSpeedMs: 1.5,
          bidirectional: true,
          capacity: 1,
        },
        {
          id: "E-MID-OUT",
          fromNodeId: "N-MID",
          toNodeId: "N-OUT",
          widthM: 3.0,
          maxSpeedMs: 1.5,
          bidirectional: true,
          capacity: 1,
        },
      ],
    },
  };
}

export function makeEntity(
  id: string,
  assetRef: string,
  positionM: Vec3,
  bboxM: Vec3,
  classification: "OPERATIONAL" | "DECORATIVE" = "DECORATIVE",
): EditorEntity {
  return {
    id,
    domainRef: null,
    assetRef,
    assetVersion: "1.0.0",
    parentId: null,
    classification,
    pose: { positionM: [...positionM], rotationQuat: [...IDENTITY_QUAT] },
    bboxM: [...bboxM],
    state: "IDLE",
    provenance: "STATIC",
    solid: true,
    properties: { code: id },
  };
}

export function getWorldPose(
  entities: EditorEntity[],
  entityId: string,
): Pose3D {
  const map = new Map(entities.map((e) => [e.id, e]));
  const chain: EditorEntity[] = [];
  const seen = new Set<string>();
  let cur = map.get(entityId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.push(cur);
    cur = cur.parentId ? map.get(cur.parentId) : undefined;
  }
  let pose: Pose3D = { positionM: [0, 0, 0], rotationQuat: [...IDENTITY_QUAT] };
  for (let i = chain.length - 1; i >= 0; i--) {
    pose = localToWorldPose(chain[i]!.pose, pose);
  }
  return pose;
}

/** Prevents hierarchy cycles and optionally preserves world transform when reparenting (EDT-02). */
export function reparentEntity(
  doc: EditorSceneDoc,
  entityId: string,
  newParentId: string | null,
  preserveWorld = true,
): { ok: boolean; doc: EditorSceneDoc; error?: string } {
  if (entityId === newParentId) {
    return { ok: false, doc, error: "Entidade não pode ser pai de si mesma." };
  }
  const byId = new Map(doc.entities.map((e) => [e.id, e]));
  const target = byId.get(entityId);
  if (!target) return { ok: false, doc, error: "Entidade não encontrada." };

  if (newParentId) {
    if (!byId.has(newParentId)) {
      return { ok: false, doc, error: "Entidade pai inexistente." };
    }
    // Walk up from newParentId: if we reach entityId, reparenting would introduce a cycle
    const seen = new Set<string>();
    let cursor: string | null | undefined = newParentId;
    while (cursor && !seen.has(cursor)) {
      if (cursor === entityId) {
        return {
          ok: false,
          doc,
          error: `Ciclo hierárquico bloqueado (${entityId} -> ${newParentId}).`,
        };
      }
      seen.add(cursor);
      cursor = byId.get(cursor)?.parentId;
    }
  }

  const nextPose = preserveWorld
    ? newParentId
      ? worldToLocalPose(
          getWorldPose(doc.entities, entityId),
          getWorldPose(doc.entities, newParentId),
        )
      : getWorldPose(doc.entities, entityId)
    : target.pose;

  return {
    ok: true,
    doc: {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === entityId ? { ...e, parentId: newParentId, pose: nextPose } : e,
      ),
    },
  };
}

export function transformEntity(
  doc: EditorSceneDoc,
  entityId: string,
  patch: {
    positionM?: Vec3;
    yawDeg?: number;
    bboxM?: Vec3;
  },
  opts: {
    snapLinearM?: number;
    snapAngleDeg?: number;
    axisLock?: AxisLock;
    allowOperationalResize?: boolean;
  } = {},
): { ok: boolean; doc: EditorSceneDoc; error?: string } {
  const target = doc.entities.find((e) => e.id === entityId);
  if (!target) return { ok: false, doc, error: "Entidade não encontrada." };

  if (
    patch.bboxM &&
    target.classification === "OPERATIONAL" &&
    !opts.allowOperationalResize
  ) {
    return {
      ok: false,
      doc,
      error:
        "Dimensões físicas de entidade OPERATIONAL exigem variante validada (escala livre bloqueada).",
    };
  }

  const lock = opts.axisLock ?? { x: false, y: false, z: false };
  const nextPos: Vec3 = patch.positionM
    ? [
        lock.x
          ? target.pose.positionM[0]
          : snapNumber(patch.positionM[0], opts.snapLinearM ?? 0),
        lock.y
          ? target.pose.positionM[1]
          : Math.max(0, snapNumber(patch.positionM[1], opts.snapLinearM ?? 0)),
        lock.z
          ? target.pose.positionM[2]
          : snapNumber(patch.positionM[2], opts.snapLinearM ?? 0),
      ]
    : target.pose.positionM;

  const nextQuat: Quat =
    patch.yawDeg !== undefined
      ? quatFromYaw(
          (snapNumber(patch.yawDeg, opts.snapAngleDeg ?? 0) * Math.PI) / 180,
        )
      : target.pose.rotationQuat;

  const nextBbox: Vec3 = patch.bboxM
    ? [
        Math.max(0.2, patch.bboxM[0]),
        Math.max(0.2, patch.bboxM[1]),
        Math.max(0.2, patch.bboxM[2]),
      ]
    : target.bboxM;

  return {
    ok: true,
    doc: {
      ...doc,
      entities: doc.entities.map((e) =>
        e.id === entityId
          ? {
              ...e,
              pose: { positionM: nextPos, rotationQuat: nextQuat },
              bboxM: nextBbox,
            }
          : e,
      ),
    },
  };
}

export function alignEntities(
  doc: EditorSceneDoc,
  ids: string[],
  mode: "minX" | "centerX" | "maxX" | "minZ" | "centerZ" | "maxZ",
): EditorSceneDoc {
  const chosen = doc.entities.filter((e) => ids.includes(e.id));
  if (chosen.length < 2) return doc;

  const xs = chosen.map((e) => e.pose.positionM[0]);
  const zs = chosen.map((e) => e.pose.positionM[2]);
  const targetVal =
    mode === "minX"
      ? Math.min(...xs)
      : mode === "maxX"
        ? Math.max(...xs)
        : mode === "centerX"
          ? (Math.min(...xs) + Math.max(...xs)) / 2
          : mode === "minZ"
            ? Math.min(...zs)
            : mode === "maxZ"
              ? Math.max(...zs)
              : (Math.min(...zs) + Math.max(...zs)) / 2;

  const isX = mode.endsWith("X");
  return {
    ...doc,
    entities: doc.entities.map((e) =>
      ids.includes(e.id)
        ? {
            ...e,
            pose: {
              ...e.pose,
              positionM: isX
                ? [targetVal, e.pose.positionM[1], e.pose.positionM[2]]
                : [e.pose.positionM[0], e.pose.positionM[1], targetVal],
            },
          }
        : e,
    ),
  };
}

export function distributeEntities(
  doc: EditorSceneDoc,
  ids: string[],
  axis: "x" | "z",
): EditorSceneDoc {
  const chosen = doc.entities
    .filter((e) => ids.includes(e.id))
    .sort((a, b) =>
      axis === "x"
        ? a.pose.positionM[0] - b.pose.positionM[0]
        : a.pose.positionM[2] - b.pose.positionM[2],
    );
  if (chosen.length < 3) return doc;
  const idx = axis === "x" ? 0 : 2;
  const start = chosen[0]!.pose.positionM[idx];
  const end = chosen[chosen.length - 1]!.pose.positionM[idx];
  const step = (end - start) / (chosen.length - 1);
  const nextValById = new Map<string, number>();
  chosen.forEach((e, i) => nextValById.set(e.id, start + i * step));

  return {
    ...doc,
    entities: doc.entities.map((e) => {
      const v = nextValById.get(e.id);
      if (v === undefined) return e;
      const pos: Vec3 = [...e.pose.positionM];
      pos[idx] = Number(v.toFixed(3));
      return { ...e, pose: { ...e.pose, positionM: pos } };
    }),
  };
}

export function entityYawDeg(ent: EditorEntity): number {
  return Math.round((yawFromQuat(ent.pose.rotationQuat) * 180) / Math.PI);
}

/** Validates imported scene JSON rejecting scripts, external URIs, or broken schema (EDT-03, INT-08). */
export function parseImportedSceneJson(
  rawText: string,
): { ok: true; doc: EditorSceneDoc } | { ok: false; error: string } {
  const lower = rawText.toLowerCase();
  if (
    lower.includes("<script") ||
    lower.includes("javascript:") ||
    lower.includes("http://") ||
    lower.includes("https://")
  ) {
    return {
      ok: false,
      error:
        "JSON rejeitado: URI externa ou conteúdo potencialmente inseguro detectado.",
    };
  }
  try {
    const parsed = JSON.parse(rawText) as Partial<EditorSceneDoc>;
    if (
      !parsed ||
      !parsed.boundsM ||
      !Array.isArray(parsed.entities) ||
      !Number.isFinite(parsed.boundsM.widthM)
    ) {
      return {
        ok: false,
        error: "Schema JSON de cena inválido ou incompleto.",
      };
    }
    return {
      ok: true,
      doc: {
        name: parsed.name?.trim() || "Cena Importada",
        layoutVersion: parsed.layoutVersion?.trim() || "import-v1",
        sceneType: parsed.sceneType ?? "CUSTOM",
        boundsM: parsed.boundsM,
        entities: parsed.entities,
        zones: Array.isArray(parsed.zones) ? parsed.zones : [],
        navGraph:
          parsed.navGraph &&
          Array.isArray(parsed.navGraph.nodes) &&
          Array.isArray(parsed.navGraph.edges)
            ? parsed.navGraph
            : { nodes: [], edges: [] },
      },
    };
  } catch {
    return { ok: false, error: "Arquivo JSON malformado." };
  }
}
