import type { Vec3 } from "../math/coordinates";

export interface Robot6DofParams {
  baseHeightM: number; // 0.95 (0.53 turret + 0.42 shoulder offset)
  shoulderOffsetXM: number; // 0.10
  upperArmM: number; // 1.04
  forearmM: number; // 0.92
  wristLengthM: number; // 0.50 (0.28 flange + 0.22 grip socket)
  limits: {
    baseYaw: [number, number];
    shoulderPitch: [number, number];
    elbowPitch: [number, number];
    wristPitch: [number, number];
  };
}

export const ATLAS_ROBOT_6DOF: Robot6DofParams = {
  baseHeightM: 0.95,
  shoulderOffsetXM: 0.1,
  upperArmM: 1.04,
  forearmM: 0.92,
  wristLengthM: 0.5,
  limits: {
    baseYaw: [-3.0, 3.0],
    shoulderPitch: [-1.4, 1.4],
    elbowPitch: [-2.1, 1.5],
    wristPitch: [-2.0, 2.0],
  },
};

export interface ExclusionBox {
  id: string;
  min: Vec3;
  max: Vec3;
}

export interface RobotJointAngles {
  baseYaw: number;
  shoulderPitch: number;
  elbowPitch: number;
  wristPitch: number;
}

export interface IkResult {
  reachable: boolean;
  reason?: string;
  angles?: RobotJointAngles;
  tipPositionM?: Vec3;
  tipErrorM?: number;
}

function clampCheck(val: number, [min, max]: [number, number]): boolean {
  return Number.isFinite(val) && val >= min - 1e-4 && val <= max + 1e-4;
}

function pointInBox(p: Vec3, box: ExclusionBox): boolean {
  return (
    p[0] >= box.min[0] &&
    p[0] <= box.max[0] &&
    p[1] >= box.min[1] &&
    p[1] <= box.max[1] &&
    p[2] >= box.min[2] &&
    p[2] <= box.max[2]
  );
}

/**
 * Forward kinematics for ATLAS_ROBOT_6DOF (PHY-04, ASSET-04).
 * Conventions match the GLB rig nodes in scripts/3d/build_assets.mjs:
 * - baseYaw rotates around +Y (0 aligns +X)
 * - shoulderPitch tilts arm in local radial-Y plane (0 = straight up +Y, positive = tilts toward +radial)
 * - elbowPitch bends forearm relative to upper arm (0 = perpendicular forward +radial when shoulder=0)
 */
export function forwardKinematics6Axis(
  angles: RobotJointAngles,
  params: Robot6DofParams = ATLAS_ROBOT_6DOF,
): { elbowM: Vec3; wristM: Vec3; tipM: Vec3 } {
  const cosY = Math.cos(angles.baseYaw);
  const sinY = Math.sin(angles.baseYaw);

  // Upper arm from shoulder at (r = shoulderOffsetXM, y = baseHeightM)
  const rElbow =
    params.shoulderOffsetXM + params.upperArmM * Math.sin(angles.shoulderPitch);
  const yElbow =
    params.baseHeightM + params.upperArmM * Math.cos(angles.shoulderPitch);

  // Forearm angle relative to horizontal (+radial)
  const forearmHorizAngle = angles.shoulderPitch + angles.elbowPitch;
  const rWrist = rElbow + params.forearmM * Math.cos(forearmHorizAngle);
  const yWrist = yElbow - params.forearmM * Math.sin(forearmHorizAngle);

  const toolAngle = forearmHorizAngle + angles.wristPitch;
  const rTip = rWrist + params.wristLengthM * Math.cos(toolAngle);
  const yTip = yWrist - params.wristLengthM * Math.sin(toolAngle);

  const toWorld = (r: number, y: number): Vec3 => [r * cosY, y, -r * sinY];
  return {
    elbowM: toWorld(rElbow, yElbow),
    wristM: toWorld(rWrist, yWrist),
    tipM: toWorld(rTip, yTip),
  };
}

/**
 * Analytical Inverse Kinematics solver for 6-axis industrial arm with reachability,
 * floor clearance, joint limits, and exclusion-zone interference rejection (PHY-04).
 */
export function solveRobot6AxisIK(
  targetM: Vec3,
  exclusions: ExclusionBox[] = [],
  params: Robot6DofParams = ATLAS_ROBOT_6DOF,
): IkResult {
  if (!targetM.every(Number.isFinite)) {
    return { reachable: false, reason: "Alvo contém coordenadas não finitas." };
  }
  const [tx, ty, tz] = targetM;
  if (ty < 0.25) {
    return {
      reachable: false,
      reason: "Alvo abaixo da folga mínima de segurança do piso (Y < 0,25 m).",
    };
  }
  for (const box of exclusions) {
    if (pointInBox(targetM, box)) {
      return {
        reachable: false,
        reason: `Alvo invade zona de interferência proibida (${box.id}).`,
      };
    }
  }

  const baseYaw = Math.atan2(-tz, tx);
  if (!clampCheck(baseYaw, params.limits.baseYaw)) {
    return {
      reachable: false,
      reason: `Ângulo de base (${baseYaw.toFixed(2)} rad) excede limites da junta.`,
    };
  }

  const rTarget = Math.hypot(tx, tz);
  // Keep end-effector horizontal (toolAngle = 0) so wrist center sits wristLengthM behind target radially
  const rWrist = rTarget - params.wristLengthM;
  const dr = rWrist - params.shoulderOffsetXM;
  const dy = ty - params.baseHeightM;
  const dist = Math.hypot(dr, dy);
  const L1 = params.upperArmM;
  const L2 = params.forearmM;
  const maxReach = L1 + L2 - 0.02;
  const minReach = Math.abs(L1 - L2) + 0.08;

  if (rWrist <= 0.1 || dist > maxReach || dist < minReach) {
    return {
      reachable: false,
      reason: `Alvo fora do envelope de alcance do braço (distância ${dist.toFixed(2)} m, faixa [${minReach.toFixed(2)}, ${maxReach.toFixed(2)}] m).`,
    };
  }

  // Law of cosines for elbow-up industrial configuration
  const cosAlpha = Math.max(
    -1,
    Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)),
  );
  const alpha = Math.acos(cosAlpha);
  const angleToWristFromUp = Math.atan2(dr, dy); // 0 = straight up, PI/2 = +radial
  const shoulderPitch = angleToWristFromUp - alpha;

  const rElbow = params.shoulderOffsetXM + L1 * Math.sin(shoulderPitch);
  const yElbow = params.baseHeightM + L1 * Math.cos(shoulderPitch);
  const forearmHorizAngle = Math.atan2(yElbow - ty, rWrist - rElbow);
  const elbowPitch = forearmHorizAngle - shoulderPitch;
  const wristPitch = -forearmHorizAngle; // keep tool horizontal

  if (
    !clampCheck(shoulderPitch, params.limits.shoulderPitch) ||
    !clampCheck(elbowPitch, params.limits.elbowPitch) ||
    !clampCheck(wristPitch, params.limits.wristPitch)
  ) {
    return {
      reachable: false,
      reason: "Solução excede os limites angulares mecânicos das juntas.",
    };
  }

  const angles: RobotJointAngles = {
    baseYaw,
    shoulderPitch,
    elbowPitch,
    wristPitch,
  };
  const fk = forwardKinematics6Axis(angles, params);

  for (const box of exclusions) {
    if (pointInBox(fk.elbowM, box) || pointInBox(fk.wristM, box)) {
      return {
        reachable: false,
        reason: `Trajetória dos elos colide com obstáculo modelado (${box.id}).`,
      };
    }
  }

  const tipErrorM = Math.hypot(
    fk.tipM[0] - tx,
    fk.tipM[1] - ty,
    fk.tipM[2] - tz,
  );
  return {
    reachable: true,
    angles,
    tipPositionM: fk.tipM,
    tipErrorM: Number(tipErrorM.toFixed(5)),
  };
}
