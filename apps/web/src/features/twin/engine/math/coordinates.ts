export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export interface GeoOrigin {
  latDeg: number;
  lonDeg: number;
  altM?: number;
}

export interface Pose3D {
  positionM: Vec3;
  rotationQuat: Quat;
}

export const EARTH_RADIUS_M = 6378137;
export const IDENTITY_QUAT: Quat = [0, 0, 0, 1];
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Converts WGS84 (latDeg, lonDeg, altM) to local metric Atlas Three.js frame:
 * +X = East, +Y = Up, +Z = South (right-handed, matching Factory/Warehouse/Port scenes).
 */
export function wgs84ToLocal(
  latDeg: number,
  lonDeg: number,
  origin: GeoOrigin,
  altM = 0,
): Vec3 {
  const latRad = origin.latDeg * DEG_TO_RAD;
  const dLat = (latDeg - origin.latDeg) * DEG_TO_RAD;
  const dLon = (lonDeg - origin.lonDeg) * DEG_TO_RAD;
  const xEast = dLon * Math.cos(latRad) * EARTH_RADIUS_M;
  const zSouth = -dLat * EARTH_RADIUS_M;
  const yUp = altM - (origin.altM ?? 0);
  return [xEast, yUp, zSouth];
}

export function localToWgs84(
  local: Vec3,
  origin: GeoOrigin,
): { latDeg: number; lonDeg: number; altM: number } {
  const latRad = origin.latDeg * DEG_TO_RAD;
  const cosLat = Math.max(1e-6, Math.cos(latRad));
  const dLat = (-local[2] / EARTH_RADIUS_M) * RAD_TO_DEG;
  const dLon = (local[0] / (EARTH_RADIUS_M * cosLat)) * RAD_TO_DEG;
  return {
    latDeg: origin.latDeg + dLat,
    lonDeg: origin.lonDeg + dLon,
    altM: (origin.altM ?? 0) + local[1],
  };
}

/**
 * Origin rebasing for regional Network World chunks (INT-05):
 * Keeps WebGL float32 vertex coordinates bounded inside [-chunkSizeM/2, +chunkSizeM/2].
 */
export function chunkCoordsForPosition(
  pos: Vec3,
  chunkSizeM = 500,
): { cx: number; cz: number; key: string } {
  const cx = Math.floor((pos[0] + chunkSizeM / 2) / chunkSizeM);
  const cz = Math.floor((pos[2] + chunkSizeM / 2) / chunkSizeM);
  return { cx, cz, key: `${cx}:${cz}` };
}

export function rebaseToChunk(
  worldPos: Vec3,
  chunk: { cx: number; cz: number },
  chunkSizeM = 500,
): Vec3 {
  return [
    worldPos[0] - chunk.cx * chunkSizeM,
    worldPos[1],
    worldPos[2] - chunk.cz * chunkSizeM,
  ];
}

export function unrebaseFromChunk(
  localPos: Vec3,
  chunk: { cx: number; cz: number },
  chunkSizeM = 500,
): Vec3 {
  return [
    localPos[0] + chunk.cx * chunkSizeM,
    localPos[1],
    localPos[2] + chunk.cz * chunkSizeM,
  ];
}

export function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(len) || len < 1e-12) return [...IDENTITY_QUAT];
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function isUnitQuat(q: Quat, tol = 1e-4): boolean {
  if (!q.every(Number.isFinite)) return false;
  return Math.abs(Math.hypot(q[0], q[1], q[2], q[3]) - 1) <= tol;
}

export function quatFromYaw(yawRad: number): Quat {
  const half = yawRad / 2;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

export function yawFromQuat(q: Quat): number {
  const [x, y, z, w] = normalizeQuat(q);
  const sinyCosp = 2 * (w * y + z * x);
  const cosyCosp = 1 - 2 * (y * y + z * z);
  return Math.atan2(sinyCosp, cosyCosp);
}

export function quatConjugate(q: Quat): Quat {
  const n = normalizeQuat(q);
  return [-n[0], -n[1], -n[2], n[3]];
}

export function quatMultiply(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return normalizeQuat([
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]);
}

export function rotateVec3ByQuat(v: Vec3, q: Quat): Vec3 {
  const [qx, qy, qz, qw] = normalizeQuat(q);
  const [vx, vy, vz] = v;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

export function localToWorldPose(local: Pose3D, parentWorld: Pose3D): Pose3D {
  const rotated = rotateVec3ByQuat(local.positionM, parentWorld.rotationQuat);
  return {
    positionM: [
      parentWorld.positionM[0] + rotated[0],
      parentWorld.positionM[1] + rotated[1],
      parentWorld.positionM[2] + rotated[2],
    ],
    rotationQuat: quatMultiply(parentWorld.rotationQuat, local.rotationQuat),
  };
}

export function worldToLocalPose(world: Pose3D, parentWorld: Pose3D): Pose3D {
  const invParent = quatConjugate(parentWorld.rotationQuat);
  const delta: Vec3 = [
    world.positionM[0] - parentWorld.positionM[0],
    world.positionM[1] - parentWorld.positionM[1],
    world.positionM[2] - parentWorld.positionM[2],
  ];
  return {
    positionM: rotateVec3ByQuat(delta, invParent),
    rotationQuat: quatMultiply(invParent, world.rotationQuat),
  };
}

export function obbCornersXZ(
  cx: number,
  cz: number,
  widthM: number,
  depthM: number,
  yawRad: number,
): Array<[number, number]> {
  const hw = widthM / 2;
  const hd = depthM / 2;
  const cos = Math.cos(yawRad);
  const sin = Math.sin(yawRad);
  const local: Array<[number, number]> = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map(([lx, lz]) => [
    cx + lx * cos + lz * sin,
    cz - lx * sin + lz * cos,
  ]);
}

function hasSeparatingAxis(
  a: Array<[number, number]>,
  b: Array<[number, number]>,
  eps: number,
): boolean {
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i]!;
    const p2 = a[(i + 1) % a.length]!;
    let ax = -(p2[1] - p1[1]);
    let az = p2[0] - p1[0];
    const len = Math.hypot(ax, az);
    if (len < 1e-9) continue;
    ax /= len;
    az /= len;
    let aMin = Infinity;
    let aMax = -Infinity;
    for (const p of a) {
      const proj = p[0] * ax + p[1] * az;
      if (proj < aMin) aMin = proj;
      if (proj > aMax) aMax = proj;
    }
    let bMin = Infinity;
    let bMax = -Infinity;
    for (const p of b) {
      const proj = p[0] * ax + p[1] * az;
      if (proj < bMin) bMin = proj;
      if (proj > bMax) bMax = proj;
    }
    if (aMax <= bMin + eps || bMax <= aMin + eps) return true;
  }
  return false;
}

export function obbIntersectsXZ(
  a: Array<[number, number]>,
  b: Array<[number, number]>,
  eps = 1e-4,
): boolean {
  return !hasSeparatingAxis(a, b, eps) && !hasSeparatingAxis(b, a, eps);
}

/** Exact integer mm/g ↔ visual m/kg helpers for packing (INT-05). */
export function mmToM(mm: number): number {
  return mm / 1000;
}

export function mToMm(m: number): number {
  return Math.round(m * 1000);
}

export function gToKg(g: number): number {
  return g / 1000;
}
