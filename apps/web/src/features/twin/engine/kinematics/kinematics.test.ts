import { describe, expect, it } from "vitest";
import { forwardKinematics6Axis, solveRobot6AxisIK } from "./ikSolver";
import { evaluateMechanismPose } from "./motionEvaluator";

describe("6-DOF Robot IK Solver & MotionSpan Rig Evaluator (ASSET-04, PHY-03..04)", () => {
  it("solves reachable 3D targets accurately within 0.01m tip tolerance", () => {
    const target: [number, number, number] = [1.45, 1.35, -0.4];
    const res = solveRobot6AxisIK(target);
    expect(res.reachable).toBe(true);
    expect(res.angles).toBeDefined();
    expect(res.tipErrorM).toBeLessThan(0.01);

    const fk = forwardKinematics6Axis(res.angles!);
    expect(fk.tipM[0]).toBeCloseTo(target[0], 2);
    expect(fk.tipM[1]).toBeCloseTo(target[1], 2);
    expect(fk.tipM[2]).toBeCloseTo(target[2], 2);
  });

  it("rejects out-of-envelope, below-floor, and obstacle-interfering targets explicitly", () => {
    const tooFar = solveRobot6AxisIK([5.0, 2.0, 0]);
    expect(tooFar.reachable).toBe(false);
    expect(tooFar.reason).toMatch(/envelope/i);

    const floorHit = solveRobot6AxisIK([1.2, 0.05, 0]);
    expect(floorHit.reachable).toBe(false);
    expect(floorHit.reason).toMatch(/piso/i);

    const blocked = solveRobot6AxisIK(
      [1.45, 1.35, 0],
      [{ id: "SAFETY_FENCE", min: [1.2, 1.0, -0.5], max: [1.8, 1.8, 0.5] }],
    );
    expect(blocked.reachable).toBe(false);
    expect(blocked.reason).toMatch(/SAFETY_FENCE/);
  });

  it("reconstructs exact clock-driven poses and freezes deterministically upon interruption", () => {
    const span = {
      assetRef: "sts-quay-crane",
      startMs: 1000,
      endMs: 5000,
      state: "RUNNING" as const,
    };
    const mid = evaluateMechanismPose(span, 3600);
    expect(mid.phase).toBe("trolley_transfer");
    expect(mid.payloadAttached).toBe(true);

    // Seeking back to same time produces identical overrides
    const replay = evaluateMechanismPose(span, 3600);
    expect(replay).toEqual(mid);

    // Interrupting at t=2500 freezes pose even when logicalTime advances to t=4900
    const interrupted = evaluateMechanismPose(
      { ...span, state: "INTERRUPTED", interruptedAtMs: 2500 },
      4900,
    );
    const atInterrupt = evaluateMechanismPose(span, 2500);
    expect(interrupted.jointOverrides).toEqual(atInterrupt.jointOverrides);
    expect(interrupted.progress).toBeCloseTo(atInterrupt.progress, 5);
  });
});
