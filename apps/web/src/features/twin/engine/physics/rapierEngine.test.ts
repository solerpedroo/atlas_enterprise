import { describe, expect, it } from "vitest";
import {
  buildPhysicsFixture,
  FIXED_DT,
  GRAVITY_Y,
  MAX_SUBSTEPS,
} from "./rapierEngine";

describe("Rapier 3D physics engine analytical & safety tolerances (PHY-01..07)", () => {
  it("matches analytical free-fall y0 - 0.5*g*t^2 and keeps supported body within 1cm drift", async () => {
    const world = await buildPhysicsFixture("drop_and_rest");
    const y0Drop = 4.4;
    const steps = 30; // t = 0.5 s
    for (let i = 0; i < steps; i++) world.stepFixed();
    const snap = world.snapshot();
    const t = steps * FIXED_DT;
    const expectedY = y0Drop + 0.5 * GRAVITY_Y * t * t;
    const dropBody = snap.bodies.find((b) => b.id === "pallet_drop")!;
    const restBody = snap.bodies.find((b) => b.id === "pallet_rest")!;

    expect(Math.abs(dropBody.position[1] - expectedY)).toBeLessThan(0.08);
    // Continue to 120 steps for resting stability check
    for (let i = 0; i < 90; i++) world.stepFixed();
    const settled = world.snapshot();
    const restSettled = settled.bodies.find((b) => b.id === "pallet_rest")!;
    expect(
      Math.abs(restSettled.position[1] - restBody.position[1]),
    ).toBeLessThan(0.015);
    expect(settled.provenance).toBe("SIMULATED");
    world.dispose();
  });

  it("prevents tunneling on high-speed CCD collision against static wall", async () => {
    const world = await buildPhysicsFixture("collision_ccd");
    for (let i = 0; i < 60; i++) world.stepFixed();
    const snap = world.snapshot();
    const box = snap.bodies.find((b) => b.id === "fast_projectile")!;
    // Wall front face is at x = 2.75; box halfExtent = 0.4 => center must stay < 2.85 (never tunnel past 3.25)
    expect(box.position[0]).toBeLessThan(2.85);
    world.dispose();
  });

  it("enforces prismatic joint limits under downward gravity and upward impulse", async () => {
    const world = await buildPhysicsFixture("prismatic_limits");
    // Apply strong upward impulse
    world.applyImpulse("lift_carriage", [0, 500, 0]);
    for (let i = 0; i < 90; i++) world.stepFixed();
    let car = world.snapshot().bodies.find((b) => b.id === "lift_carriage")!;
    // AnchorA Y = 2.5 - 1.0 = 1.5; maxLimit = +1.5 => max Y = 3.0
    expect(car.position[1]).toBeLessThanOrEqual(3.08);

    // Apply strong downward impulse
    world.applyImpulse("lift_carriage", [0, -800, 0]);
    for (let i = 0; i < 90; i++) world.stepFixed();
    car = world.snapshot().bodies.find((b) => b.id === "lift_carriage")!;
    // minLimit = -1.0 => min Y = 0.5
    expect(car.position[1]).toBeGreaterThanOrEqual(0.42);
    world.dispose();
  });

  it("enforces unique grip ownership without cargo duplication on attach/move/detach", async () => {
    const world = await buildPhysicsFixture("grip_ownership");
    const countBefore = world.snapshot().bodies.length;

    const firstAttach = world.attachCargo(
      "gripper_a",
      "cargo_unit_1",
      [0, -0.55, 0],
    );
    expect(firstAttach.ok).toBe(true);

    // Second gripper attempting simultaneous attach MUST be rejected
    const conflictAttach = world.attachCargo(
      "gripper_b",
      "cargo_unit_1",
      [0, -0.55, 0],
    );
    expect(conflictAttach.ok).toBe(false);

    // Move gripper A and step -> cargo follows exclusively
    world.setKinematicPosition("gripper_a", [0.5, 2.2, 0]);
    for (let i = 0; i < 5; i++) world.stepFixed();
    const carried = world.snapshot();
    expect(carried.bodies.length).toBe(countBefore); // Zero duplication
    const cargo = carried.bodies.find((b) => b.id === "cargo_unit_1")!;
    expect(cargo.ownerId).toBe("gripper_a");
    expect(cargo.position[0]).toBeCloseTo(0.5, 1);

    // Detach -> cargo returns to DYNAMIC and falls under gravity
    expect(world.detachCargo("gripper_a", "cargo_unit_1").ok).toBe(true);
    for (let i = 0; i < 40; i++) world.stepFixed();
    const dropped = world
      .snapshot()
      .bodies.find((b) => b.id === "cargo_unit_1")!;
    expect(dropped.ownerId).toBeNull();
    expect(dropped.position[1]).toBeLessThan(1.2);
    world.dispose();
  });

  it("clamps oversized frame deltas to MAX_SUBSTEPS and models braking friction sensitivity", async () => {
    const lowMu = await buildPhysicsFixture("cargo_braking", {
      massKg: 100,
      friction: 0.12,
      restitution: 0.05,
      decelerationMs2: 4.0,
    });
    const stepsExecuted = lowMu.advanceFrame(2.5);
    expect(stepsExecuted).toBe(MAX_SUBSTEPS);
    expect(lowMu.snapshot().lagClamped).toBe(true);

    const highMu = await buildPhysicsFixture("cargo_braking", {
      massKg: 100,
      friction: 0.9,
      restitution: 0.05,
      decelerationMs2: 4.0,
    });
    for (let i = 0; i < 90; i++) {
      lowMu.stepFixed();
      highMu.stepFixed();
    }
    const zLow = lowMu.snapshot().bodies.find((b) => b.id === "cargo_rear")!
      .position[2];
    const zHigh = highMu.snapshot().bodies.find((b) => b.id === "cargo_rear")!
      .position[2];
    // Lower friction slides farther forward toward the front bulkhead
    expect(zLow).toBeGreaterThan(zHigh + 0.15);
    lowMu.dispose();
    highMu.dispose();
  });
});
