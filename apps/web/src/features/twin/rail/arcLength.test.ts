import { describe, expect, it } from "vitest";
import {
  polylineLength,
  sampleConsistPoses,
  samplePolylineByArcLength,
} from "./arcLength";

describe("Rail Arc-Length Curve & Consist Spacing (RAIL-04)", () => {
  const curvedTrack: Array<[number, number, number]> = [
    [-30, 0, 0],
    [-15, 0, 0],
    [0, 0, 10],
    [30, 0, 10],
  ];

  it("samples curved track smoothly by exact arc-length and preserves inter-wagon spacing", () => {
    const total = polylineLength(curvedTrack);
    expect(total).toBeGreaterThan(60);

    const head = samplePolylineByArcLength(curvedTrack, total);
    expect(head.position[0]).toBeCloseTo(30, 4);
    expect(head.position[2]).toBeCloseTo(10, 4);

    // 1 locomotive (15.5m) + 2 flatcars (14.2m each), couplerGap = 0.8m
    const poses = sampleConsistPoses(
      curvedTrack,
      total,
      [15.5, 14.2, 14.2],
      0.8,
    );
    expect(poses.length).toBe(3);
    // Distance along curve between center of loco and center of wagon 1 = 15.5/2 + 0.8 + 14.2/2 = 15.65m
    expect(poses[0]!.distanceM - poses[1]!.distanceM).toBeCloseTo(15.65, 2);
    expect(poses[1]!.distanceM - poses[2]!.distanceM).toBeCloseTo(15.0, 2);
  });
});
