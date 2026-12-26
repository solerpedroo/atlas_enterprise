import type { Vec3 } from "../engine/math/coordinates";

export interface ArcSample {
  position: Vec3;
  yawRad: number;
  distanceM: number;
}

/**
 * Arc-length curve sampler for curved railway track blocks (RAIL-04).
 * Ensures constant spacing between locomotive and wagons and tangentially aligned bogies
 * without teleporting across curve segments.
 */
export function polylineLength(points: Vec3[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return total;
}

export function samplePolylineByArcLength(
  points: Vec3[],
  distanceM: number,
): ArcSample {
  if (points.length === 0) {
    return { position: [0, 0, 0], yawRad: 0, distanceM: 0 };
  }
  if (points.length === 1) {
    return { position: [...points[0]!], yawRad: 0, distanceM: 0 };
  }

  const total = polylineLength(points);
  const clamped = Math.max(0, Math.min(total, distanceM));
  let acc = 0;

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (segLen < 1e-6) continue;
    if (acc + segLen >= clamped || i === points.length - 1) {
      const t = Math.max(0, Math.min(1, (clamped - acc) / segLen));
      const pos: Vec3 = [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
      ];
      // Yaw aligning +Z locomotive forward axis with track tangent (dx, dz)
      const yawRad = Math.atan2(b[0] - a[0], b[2] - a[2]);
      return { position: pos, yawRad, distanceM: clamped };
    }
    acc += segLen;
  }

  const last = points[points.length - 1]!;
  return { position: [...last], yawRad: 0, distanceM: total };
}

/** Computes exact world poses of locomotive + N coupled wagons spaced cleanly along a curved rail spline. */
export function sampleConsistPoses(
  trackPoints: Vec3[],
  headDistanceM: number,
  unitLengthsM: number[],
  couplerGapM = 0.8,
): ArcSample[] {
  const poses: ArcSample[] = [];
  let cursor = headDistanceM;
  for (let i = 0; i < unitLengthsM.length; i++) {
    const len = unitLengthsM[i]!;
    const centerDist = cursor - len / 2;
    poses.push(samplePolylineByArcLength(trackPoints, Math.max(0, centerDist)));
    cursor -= len + couplerGapM;
  }
  return poses;
}
