import { describe, expect, it } from "vitest";
import {
  chunkCoordsForPosition,
  gToKg,
  isUnitQuat,
  localToWgs84,
  localToWorldPose,
  mmToM,
  mToMm,
  obbCornersXZ,
  obbIntersectsXZ,
  quatFromYaw,
  rebaseToChunk,
  unrebaseFromChunk,
  wgs84ToLocal,
  worldToLocalPose,
  yawFromQuat,
} from "./coordinates";

describe("coordinates and quaternion transforms (INT-05)", () => {
  it("round-trips WGS84 <-> local metric ENU around Campinas origin", () => {
    const origin = { latDeg: -22.9056, lonDeg: -47.0608, altM: 685 };
    const local = wgs84ToLocal(-22.9156, -47.0508, origin, 700);
    // Moving East (+lon) => +X, Moving South (-lat) => +Z, Moving up => +Y
    expect(local[0]).toBeGreaterThan(900);
    expect(local[1]).toBeCloseTo(15, 6);
    expect(local[2]).toBeGreaterThan(1000);

    const back = localToWgs84(local, origin);
    expect(back.latDeg).toBeCloseTo(-22.9156, 6);
    expect(back.lonDeg).toBeCloseTo(-47.0508, 6);
    expect(back.altM).toBeCloseTo(700, 6);
  });

  it("rebases regional coordinates into bounded float32 chunk space", () => {
    const world: [number, number, number] = [14250.5, 4.2, -9812.75];
    const chunk = chunkCoordsForPosition(world, 500);
    const local = rebaseToChunk(world, chunk, 500);
    expect(Math.abs(local[0])).toBeLessThanOrEqual(250);
    expect(Math.abs(local[2])).toBeLessThanOrEqual(250);
    const restored = unrebaseFromChunk(local, chunk, 500);
    expect(restored[0]).toBeCloseTo(world[0], 6);
    expect(restored[1]).toBeCloseTo(world[1], 6);
    expect(restored[2]).toBeCloseTo(world[2], 6);
  });

  it("preserves world pose when reparenting (localToWorld <-> worldToLocal)", () => {
    const parent = {
      positionM: [10, 2, -4] as [number, number, number],
      rotationQuat: quatFromYaw(Math.PI / 2),
    };
    const local = {
      positionM: [3, 1, 0] as [number, number, number],
      rotationQuat: quatFromYaw(Math.PI / 4),
    };
    const world = localToWorldPose(local, parent);
    expect(isUnitQuat(world.rotationQuat)).toBe(true);
    expect(yawFromQuat(world.rotationQuat)).toBeCloseTo((3 * Math.PI) / 4, 4);

    const back = worldToLocalPose(world, parent);
    expect(back.positionM[0]).toBeCloseTo(3, 5);
    expect(back.positionM[1]).toBeCloseTo(1, 5);
    expect(back.positionM[2]).toBeCloseTo(0, 5);
    expect(yawFromQuat(back.rotationQuat)).toBeCloseTo(Math.PI / 4, 4);
  });

  it("detects rotated OBB collisions accurately via SAT", () => {
    const a = obbCornersXZ(0, 0, 4, 2, 0);
    const bFar = obbCornersXZ(5, 0, 4, 2, 0);
    const bOverlap = obbCornersXZ(2.5, 0.5, 4, 2, Math.PI / 4);
    expect(obbIntersectsXZ(a, bFar)).toBe(false);
    expect(obbIntersectsXZ(a, bOverlap)).toBe(true);
  });

  it("converts exact mm/g to visual m/kg without drift", () => {
    expect(mmToM(1200)).toBe(1.2);
    expect(mToMm(1.2)).toBe(1200);
    expect(gToKg(2450)).toBe(2.45);
  });
});
