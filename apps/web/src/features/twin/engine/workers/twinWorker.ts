import {
  obbCornersXZ,
  obbIntersectsXZ,
  yawFromQuat,
} from "../math/coordinates";
import type {
  TwinWorkerRequest,
  TwinWorkerResponse,
  WorkerBounds,
  WorkerSpatialEntity,
  WorkerValidationIssue,
} from "./protocol";

/**
 * Pure deterministic spatial check executed inside the worker (or inline fallback in jsdom).
 * Mirrors server-side TwinLayoutValidator OBB & bounds checks for responsive live previews (EDT-05).
 */
export function evaluateSpatialChecks(
  bounds: WorkerBounds,
  entities: WorkerSpatialEntity[],
): WorkerValidationIssue[] {
  const issues: WorkerValidationIssue[] = [];
  const halfW = bounds.widthM / 2;
  const halfD = bounds.depthM / 2;
  const eps = 1e-4;

  const cornersMap = new Map<string, Array<[number, number]>>();
  for (const e of entities) {
    const [x, y, z] = e.positionM;
    const [w, h, d] = e.bboxM;
    if (y < -0.05) {
      issues.push({
        code: "BELOW_FLOOR",
        entityId: e.id,
        message: `${e.id} penetra o piso operacional.`,
      });
    }
    const corners = obbCornersXZ(x, z, w, d, yawFromQuat(e.rotationQuat));
    cornersMap.set(e.id, corners);
    const out = corners.some(
      ([cx, cz]) =>
        cx < -halfW - eps ||
        cx > halfW + eps ||
        cz < -halfD - eps ||
        cz > halfD + eps,
    );
    if (out || y + h > bounds.heightM + eps) {
      issues.push({
        code: "OUT_OF_BOUNDS",
        entityId: e.id,
        message: `${e.id} excede os limites da cena.`,
      });
    }
  }

  const solids = entities.filter((e) => e.solid);
  for (let i = 0; i < solids.length; i++) {
    const a = solids[i]!;
    const aCorners = cornersMap.get(a.id)!;
    const ay0 = a.positionM[1];
    const ay1 = ay0 + a.bboxM[1];
    for (let j = i + 1; j < solids.length; j++) {
      const b = solids[j]!;
      if (a.parentId === b.id || b.parentId === a.id) continue;
      const by0 = b.positionM[1];
      const by1 = by0 + b.bboxM[1];
      if (ay1 <= by0 + eps || by1 <= ay0 + eps) continue;
      const bCorners = cornersMap.get(b.id)!;
      if (obbIntersectsXZ(aCorners, bCorners, eps)) {
        issues.push({
          code: "ENTITY_COLLISION",
          entityId: a.id,
          message: `Colisão entre ${a.id} e ${b.id}.`,
        });
      }
    }
  }
  return issues;
}

if (
  typeof self !== "undefined" &&
  typeof (self as unknown as Worker).postMessage === "function"
) {
  const cancelled = new Set<string>();
  (self as unknown as Worker).onmessage = (
    ev: MessageEvent<TwinWorkerRequest>,
  ) => {
    const req = ev.data;
    if (req.type === "CANCEL") {
      cancelled.add(req.requestId);
      const reply: TwinWorkerResponse = {
        type: "CANCELLED",
        requestId: req.requestId,
        version: req.version,
      };
      (self as unknown as Worker).postMessage(reply);
      return;
    }
    if (req.type === "PING") {
      const reply: TwinWorkerResponse = {
        type: "PONG",
        requestId: req.requestId,
        version: req.version,
        timestampMs: Date.now(),
      };
      (self as unknown as Worker).postMessage(reply);
      return;
    }
    if (req.type === "VALIDATE_SPATIAL") {
      if (cancelled.delete(req.requestId)) return;
      const t0 = performance.now();
      const issues = evaluateSpatialChecks(req.bounds, req.entities);
      const reply: TwinWorkerResponse = {
        type: "SPATIAL_RESULT",
        requestId: req.requestId,
        version: req.version,
        valid: issues.length === 0,
        issues,
        durationMs: performance.now() - t0,
      };
      (self as unknown as Worker).postMessage(reply);
    }
  };
}
