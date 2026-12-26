import RAPIER from "@dimforge/rapier3d-compat";
import type { Quat, Vec3 } from "../math/coordinates";

export const FIXED_DT = 1 / 60;
export const GRAVITY_Y = -9.80665;
export const MAX_SUBSTEPS = 4;

export type BodyKind = "STATIC" | "KINEMATIC" | "DYNAMIC";
export type ColliderShape = "box" | "capsule" | "cylinder";

export const COLLISION_LAYER = {
  STATIC_ENV: 0x0001,
  DYNAMIC_CARGO: 0x0002,
  EQUIPMENT: 0x0004,
  SENSOR: 0x0008,
  ALL: 0xffff,
} as const;

export interface BodySpec {
  id: string;
  label: string;
  kind: BodyKind;
  shape: ColliderShape;
  halfExtents: Vec3; // [hx, hy, hz] for box; [radius, halfHeight, radius] for capsule/cylinder
  position: Vec3;
  rotation?: Quat;
  massKg?: number;
  friction?: number;
  restitution?: number;
  ccd?: boolean;
  sensor?: boolean;
  layer?: number;
  mask?: number;
  color: string;
  initialVelocity?: Vec3;
}

export interface JointSpec {
  id: string;
  kind: "prismatic" | "revolute";
  bodyA: string;
  bodyB: string;
  anchorA: Vec3;
  anchorB: Vec3;
  axis: Vec3;
  minLimit: number;
  maxLimit: number;
}

export interface BodySnapshot {
  id: string;
  label: string;
  kind: BodyKind;
  shape: ColliderShape;
  halfExtents: Vec3;
  position: Vec3;
  rotation: Quat;
  linearVelocity: Vec3;
  sleeping: boolean;
  sensor: boolean;
  color: string;
  ownerId: string | null;
}

export interface PhysicsFrameSnapshot {
  provenance: "SIMULATED";
  simTimeS: number;
  stepCount: number;
  lagClamped: boolean;
  activeContacts: number;
  bodies: BodySnapshot[];
  joints: JointSpec[];
  owners: Record<string, string>;
}

let rapierReady: Promise<void> | null = null;

export async function ensureRapier(): Promise<typeof RAPIER> {
  if (!rapierReady) {
    rapierReady = RAPIER.init();
  }
  await rapierReady;
  return RAPIER;
}

/**
 * Isolated Rapier 3D WASM physics simulation world (PHY-01..07).
 * Strictly SIMULATED provenance: never mutates operational Core records.
 * Enforces fixed 1/60s timestep, clamped accumulator, collision layers, joint limits,
 * and unique-ownership cargo grip without entity duplication.
 */
export class RapierPhysicsWorld {
  private world: RAPIER.World | null;
  private readonly bodies = new Map<
    string,
    {
      spec: BodySpec;
      rb: RAPIER.RigidBody;
      collider: RAPIER.Collider;
    }
  >();
  private readonly joints: JointSpec[] = [];
  private readonly ownerByCargo = new Map<
    string,
    { holderId: string; offset: Vec3 }
  >();
  private simTimeS = 0;
  private stepCount = 0;
  private accumulator = 0;
  private lagClamped = false;

  private constructor(world: RAPIER.World) {
    this.world = world;
  }

  public static async create(
    gravityY = GRAVITY_Y,
  ): Promise<RapierPhysicsWorld> {
    const rapier = await ensureRapier();
    const world = new rapier.World({ x: 0, y: gravityY, z: 0 });
    world.timestep = FIXED_DT;
    return new RapierPhysicsWorld(world);
  }

  private assertAlive(): RAPIER.World {
    if (!this.world) throw new Error("RapierPhysicsWorld já encerrado.");
    return this.world;
  }

  public addBody(spec: BodySpec): void {
    const world = this.assertAlive();
    if (this.bodies.has(spec.id)) {
      throw new Error(`Corpo físico duplicado: ${spec.id}`);
    }
    const rbDesc =
      spec.kind === "STATIC"
        ? RAPIER.RigidBodyDesc.fixed()
        : spec.kind === "KINEMATIC"
          ? RAPIER.RigidBodyDesc.kinematicPositionBased()
          : RAPIER.RigidBodyDesc.dynamic();
    rbDesc.setTranslation(spec.position[0], spec.position[1], spec.position[2]);
    if (spec.rotation) {
      rbDesc.setRotation({
        x: spec.rotation[0],
        y: spec.rotation[1],
        z: spec.rotation[2],
        w: spec.rotation[3],
      });
    }
    if (spec.ccd && spec.kind === "DYNAMIC") {
      rbDesc.setCcdEnabled(true);
    }
    if (spec.initialVelocity && spec.kind === "DYNAMIC") {
      rbDesc.setLinvel(
        spec.initialVelocity[0],
        spec.initialVelocity[1],
        spec.initialVelocity[2],
      );
    }
    const rb = world.createRigidBody(rbDesc);

    const [hx, hy, hz] = spec.halfExtents;
    const colDesc =
      spec.shape === "capsule"
        ? RAPIER.ColliderDesc.capsule(hy, hx)
        : spec.shape === "cylinder"
          ? RAPIER.ColliderDesc.cylinder(hy, hx)
          : RAPIER.ColliderDesc.cuboid(hx, hy, hz);
    colDesc.setFriction(spec.friction ?? 0.55);
    colDesc.setRestitution(spec.restitution ?? 0.12);
    if (spec.massKg && spec.kind === "DYNAMIC") {
      colDesc.setMass(spec.massKg);
    }
    if (spec.sensor) {
      colDesc.setSensor(true);
    }
    const layer =
      spec.layer ??
      (spec.kind === "STATIC"
        ? COLLISION_LAYER.STATIC_ENV
        : COLLISION_LAYER.DYNAMIC_CARGO);
    const mask = spec.mask ?? COLLISION_LAYER.ALL;
    colDesc.setCollisionGroups(((layer & 0xffff) << 16) | (mask & 0xffff));

    const collider = world.createCollider(colDesc, rb);
    this.bodies.set(spec.id, { spec, rb, collider });
  }

  public addJoint(spec: JointSpec): void {
    const world = this.assertAlive();
    const a = this.bodies.get(spec.bodyA);
    const b = this.bodies.get(spec.bodyB);
    if (!a || !b) throw new Error(`Corpos inexistentes para junta ${spec.id}`);
    const anchor1 = {
      x: spec.anchorA[0],
      y: spec.anchorA[1],
      z: spec.anchorA[2],
    };
    const anchor2 = {
      x: spec.anchorB[0],
      y: spec.anchorB[1],
      z: spec.anchorB[2],
    };
    const axis = { x: spec.axis[0], y: spec.axis[1], z: spec.axis[2] };
    const params =
      spec.kind === "prismatic"
        ? RAPIER.JointData.prismatic(anchor1, anchor2, axis)
        : RAPIER.JointData.revolute(anchor1, anchor2, axis);
    params.limitsEnabled = true;
    params.limits = [spec.minLimit, spec.maxLimit];
    world.createImpulseJoint(params, a.rb, b.rb, true);
    this.joints.push(spec);
  }

  public setKinematicPosition(bodyId: string, pos: Vec3): void {
    const entry = this.bodies.get(bodyId);
    if (!entry || entry.spec.kind !== "KINEMATIC") return;
    entry.rb.setNextKinematicTranslation({ x: pos[0], y: pos[1], z: pos[2] });
  }

  public applyImpulse(bodyId: string, impulse: Vec3): void {
    const entry = this.bodies.get(bodyId);
    if (!entry || entry.spec.kind !== "DYNAMIC") return;
    entry.rb.applyImpulse(
      { x: impulse[0], y: impulse[1], z: impulse[2] },
      true,
    );
  }

  /**
   * Exclusive-ownership attach (PHY-03, PHY-06).
   * Guarantees zero payload duplication and rejects double-ownership explicitly.
   */
  public attachCargo(
    holderId: string,
    cargoId: string,
    offset: Vec3 = [0, -0.55, 0],
  ): { ok: boolean; error?: string } {
    const holder = this.bodies.get(holderId);
    const cargo = this.bodies.get(cargoId);
    if (!holder || !cargo)
      return { ok: false, error: "Entidade inexistente para acoplamento." };
    const current = this.ownerByCargo.get(cargoId);
    if (current && current.holderId !== holderId) {
      return {
        ok: false,
        error: `Carga ${cargoId} já pertence exclusivamente a ${current.holderId}.`,
      };
    }
    this.ownerByCargo.set(cargoId, { holderId, offset });
    cargo.rb.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    cargo.spec.kind = "KINEMATIC";
    const hp = holder.rb.translation();
    cargo.rb.setNextKinematicTranslation({
      x: hp.x + offset[0],
      y: hp.y + offset[1],
      z: hp.z + offset[2],
    });
    return { ok: true };
  }

  public detachCargo(
    holderId: string,
    cargoId: string,
  ): { ok: boolean; error?: string } {
    const current = this.ownerByCargo.get(cargoId);
    if (!current || current.holderId !== holderId) {
      return {
        ok: false,
        error: `Carga ${cargoId} não está acoplada a ${holderId}.`,
      };
    }
    const cargo = this.bodies.get(cargoId);
    this.ownerByCargo.delete(cargoId);
    if (cargo) {
      cargo.rb.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      cargo.rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      cargo.rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
      cargo.spec.kind = "DYNAMIC";
    }
    return { ok: true };
  }

  /** Executes exactly one fixed timestep of 1/60 s. */
  public stepFixed(): void {
    const world = this.assertAlive();
    // Synchronize attached cargo positions to their exclusive holder before stepping
    for (const [cargoId, link] of this.ownerByCargo.entries()) {
      const holder = this.bodies.get(link.holderId);
      const cargo = this.bodies.get(cargoId);
      if (holder && cargo) {
        const hp = holder.rb.translation();
        cargo.rb.setNextKinematicTranslation({
          x: hp.x + link.offset[0],
          y: hp.y + link.offset[1],
          z: hp.z + link.offset[2],
        });
      }
    }
    world.step();
    this.simTimeS += FIXED_DT;
    this.stepCount += 1;
  }

  /**
   * Advances simulation with a clamped fixed-timestep accumulator (PHY-01).
   * Never feeds raw frame delta directly to Rapier; reports lagClamped if frame exceeds budget.
   */
  public advanceFrame(frameDeltaS: number): number {
    const clampedDelta = Math.max(0, frameDeltaS);
    const maxBudget = FIXED_DT * MAX_SUBSTEPS;
    this.lagClamped = clampedDelta > maxBudget;
    this.accumulator += Math.min(clampedDelta, maxBudget);
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
      this.stepFixed();
      this.accumulator -= FIXED_DT;
      steps += 1;
    }
    return steps;
  }

  public snapshot(): PhysicsFrameSnapshot {
    const world = this.assertAlive();
    let activeContacts = 0;
    const bodyList: BodySnapshot[] = [];
    for (const [id, entry] of this.bodies.entries()) {
      const t = entry.rb.translation();
      const r = entry.rb.rotation();
      const v = entry.rb.linvel();
      world.contactPairsWith(entry.collider, () => {
        activeContacts += 1;
      });
      bodyList.push({
        id,
        label: entry.spec.label,
        kind: entry.spec.kind,
        shape: entry.spec.shape,
        halfExtents: entry.spec.halfExtents,
        position: [t.x, t.y, t.z],
        rotation: [r.x, r.y, r.z, r.w],
        linearVelocity: [v.x, v.y, v.z],
        sleeping: entry.rb.isSleeping(),
        sensor: !!entry.spec.sensor,
        color: entry.spec.color,
        ownerId: this.ownerByCargo.get(id)?.holderId ?? null,
      });
    }
    const owners: Record<string, string> = {};
    for (const [cid, link] of this.ownerByCargo.entries()) {
      owners[cid] = link.holderId;
    }
    return {
      provenance: "SIMULATED",
      simTimeS: Number(this.simTimeS.toFixed(4)),
      stepCount: this.stepCount,
      lagClamped: this.lagClamped,
      activeContacts: Math.floor(activeContacts / 2),
      bodies: bodyList,
      joints: [...this.joints],
      owners,
    };
  }

  public dispose(): void {
    if (this.world) {
      this.world.free();
      this.world = null;
      this.bodies.clear();
      this.ownerByCargo.clear();
    }
  }
}

export type PhysicsFixtureId =
  | "drop_and_rest"
  | "collision_ccd"
  | "prismatic_limits"
  | "grip_ownership"
  | "cargo_braking";

export interface BrakingLabParams {
  massKg: number;
  friction: number;
  restitution: number;
  decelerationMs2: number;
}

export async function buildPhysicsFixture(
  fixture: PhysicsFixtureId,
  params: BrakingLabParams = {
    massKg: 120,
    friction: 0.35,
    restitution: 0.1,
    decelerationMs2: 5.5,
  },
): Promise<RapierPhysicsWorld> {
  const world = await RapierPhysicsWorld.create();
  // Common floor plane
  world.addBody({
    id: "floor",
    label: "Piso Estático",
    kind: "STATIC",
    shape: "box",
    halfExtents: [12, 0.2, 12],
    position: [0, -0.2, 0],
    friction: params.friction,
    restitution: 0.05,
    color: "#2b4257",
  });

  if (fixture === "drop_and_rest") {
    world.addBody({
      id: "pallet_drop",
      label: "Carga em Queda (10 kg)",
      kind: "DYNAMIC",
      shape: "box",
      halfExtents: [0.6, 0.4, 0.5],
      position: [-1.4, 4.4, 0],
      massKg: 10,
      friction: 0.6,
      restitution: params.restitution,
      color: "#ffbb54",
    });
    world.addBody({
      id: "pallet_rest",
      label: "Apoio Estático (25 kg)",
      kind: "DYNAMIC",
      shape: "box",
      halfExtents: [0.6, 0.4, 0.5],
      position: [1.4, 0.4, 0],
      massKg: 25,
      friction: 0.7,
      restitution: 0.02,
      color: "#42c19e",
    });
  } else if (fixture === "collision_ccd") {
    world.addBody({
      id: "barrier_wall",
      label: "Barreira Rígida",
      kind: "STATIC",
      shape: "box",
      halfExtents: [0.25, 1.5, 2.5],
      position: [3.0, 1.5, 0],
      friction: 0.4,
      restitution: 0.35,
      color: "#f4685d",
    });
    world.addBody({
      id: "fast_projectile",
      label: "Volume Rápido (CCD)",
      kind: "DYNAMIC",
      shape: "box",
      halfExtents: [0.4, 0.4, 0.4],
      position: [-4.0, 0.5, 0],
      massKg: 8,
      friction: 0.1,
      restitution: 0.45,
      ccd: true,
      initialVelocity: [18, 0, 0],
      color: "#519eff",
    });
  } else if (fixture === "prismatic_limits") {
    world.addBody({
      id: "mast_column",
      label: "Coluna do Mastro",
      kind: "STATIC",
      shape: "box",
      halfExtents: [0.25, 2.5, 0.25],
      position: [0, 2.5, 0],
      color: "#4d6b82",
    });
    world.addBody({
      id: "lift_carriage",
      label: "Carro Elevador [0.5..3.0m]",
      kind: "DYNAMIC",
      shape: "box",
      halfExtents: [0.55, 0.25, 0.45],
      position: [0.85, 1.5, 0],
      massKg: 40,
      friction: 0.2,
      color: "#ffb341",
    });
    world.addJoint({
      id: "mast_prismatic",
      kind: "prismatic",
      bodyA: "mast_column",
      bodyB: "lift_carriage",
      anchorA: [0.85, -1.0, 0],
      anchorB: [0, 0, 0],
      axis: [0, 1, 0],
      minLimit: -1.0,
      maxLimit: 1.5,
    });
  } else if (fixture === "grip_ownership") {
    world.addBody({
      id: "gripper_a",
      label: "Garra Robô A",
      kind: "KINEMATIC",
      shape: "box",
      halfExtents: [0.35, 0.2, 0.35],
      position: [-1.5, 1.4, 0],
      color: "#5ef3d3",
    });
    world.addBody({
      id: "gripper_b",
      label: "Garra Robô B",
      kind: "KINEMATIC",
      shape: "box",
      halfExtents: [0.35, 0.2, 0.35],
      position: [1.5, 1.4, 0],
      color: "#519eff",
    });
    world.addBody({
      id: "cargo_unit_1",
      label: "Palete KIT-A #1",
      kind: "DYNAMIC",
      shape: "box",
      halfExtents: [0.45, 0.35, 0.45],
      position: [-1.5, 0.35, 0],
      massKg: 15,
      friction: 0.6,
      color: "#e29e4c",
    });
  } else if (fixture === "cargo_braking") {
    // Vehicle flatbed + front bulkhead + synthetic cargo boxes subjected to deceleration impulse
    world.addBody({
      id: "truck_bed",
      label: "Assoalho Veículo",
      kind: "STATIC",
      shape: "box",
      halfExtents: [1.25, 0.15, 3.2],
      position: [0, 0.15, 0],
      friction: params.friction,
      restitution: 0.05,
      color: "#364e64",
    });
    world.addBody({
      id: "front_bulkhead",
      label: "Antepara Frontal",
      kind: "STATIC",
      shape: "box",
      halfExtents: [1.25, 1.1, 0.12],
      position: [0, 1.25, 3.15],
      friction: 0.5,
      restitution: 0.15,
      color: "#ff8339",
    });
    const v0 = Math.max(1, params.decelerationMs2);
    world.addBody({
      id: "cargo_front",
      label: "Volume Frontal",
      kind: "DYNAMIC",
      shape: "box",
      halfExtents: [0.55, 0.45, 0.55],
      position: [-0.45, 0.76, 0.8],
      massKg: params.massKg,
      friction: params.friction,
      restitution: params.restitution,
      ccd: true,
      initialVelocity: [0, 0, v0],
      color: "#42c19e",
    });
    world.addBody({
      id: "cargo_rear",
      label: "Volume Traseiro",
      kind: "DYNAMIC",
      shape: "box",
      halfExtents: [0.55, 0.45, 0.55],
      position: [0.45, 0.76, -0.8],
      massKg: params.massKg,
      friction: params.friction,
      restitution: params.restitution,
      ccd: true,
      initialVelocity: [0, 0, v0],
      color: "#ffbb54",
    });
  }

  return world;
}
