import type { JointPoseOverride } from "../../assets/GlbEntityMesh";

export type MechanismState = "IDLE" | "RUNNING" | "PAUSED" | "INTERRUPTED";

export interface MechanismMotionSpan {
  assetRef: string;
  startMs: number;
  endMs: number;
  state: MechanismState;
  interruptedAtMs?: number | null;
}

export interface EvaluatedMechanismPose {
  progress: number; // [0..1]
  phase: string;
  payloadAttached: boolean;
  jointOverrides: JointPoseOverride[];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

/**
 * Deterministic, interruption-aware, clock-driven MotionSpan rig evaluator (ASSET-04, SIM3D-02).
 * Never advances production on its own: pause/seek/interrupt reconstruct exact repeatable joint poses.
 */
export function evaluateMechanismPose(
  span: MechanismMotionSpan,
  logicalTimeMs: number,
): EvaluatedMechanismPose {
  const duration = Math.max(1, span.endMs - span.startMs);
  const effectiveTime =
    span.state === "INTERRUPTED" && span.interruptedAtMs != null
      ? Math.min(logicalTimeMs, span.interruptedAtMs)
      : logicalTimeMs;
  const rawT =
    span.state === "IDLE"
      ? 0
      : clamp01((effectiveTime - span.startMs) / duration);

  switch (span.assetRef) {
    case "robot-6axis": {
      // 4 phases: approach_pick (0..0.25), carry_to_place (0.25..0.65), release (0.65..0.8), return (0.8..1.0)
      let yaw = -0.7;
      let shoulder = -0.25;
      let elbow = 0.45;
      let phase = "idle";
      let payloadAttached = false;
      if (rawT > 0 && rawT <= 0.25) {
        const u = rawT / 0.25;
        yaw = lerp(-0.7, -0.7, u);
        shoulder = lerp(-0.2, -0.52, u);
        elbow = lerp(0.35, 0.72, u);
        phase = "pick_approach";
      } else if (rawT > 0.25 && rawT <= 0.65) {
        const u = (rawT - 0.25) / 0.4;
        yaw = lerp(-0.7, 0.75, u);
        shoulder = lerp(-0.52, -0.28, Math.sin(u * Math.PI));
        elbow = lerp(0.72, 0.42, Math.sin(u * Math.PI));
        phase = "carry_payload";
        payloadAttached = true;
      } else if (rawT > 0.65 && rawT <= 0.8) {
        const u = (rawT - 0.65) / 0.15;
        yaw = 0.75;
        shoulder = lerp(-0.28, -0.48, u);
        elbow = lerp(0.42, 0.68, u);
        phase = "place_detach";
        payloadAttached = u < 0.7;
      } else if (rawT > 0.8) {
        const u = (rawT - 0.8) / 0.2;
        yaw = lerp(0.75, -0.7, u);
        shoulder = lerp(-0.48, -0.2, u);
        elbow = lerp(0.68, 0.35, u);
        phase = "return_home";
      }
      return {
        progress: rawT,
        phase,
        payloadAttached,
        jointOverrides: [
          { nodeName: "base_turret", rotationEuler: [0, yaw, 0] },
          { nodeName: "shoulder_link", rotationEuler: [0, 0, shoulder] },
          { nodeName: "elbow_link", rotationEuler: [0, 0, elbow] },
        ],
      };
    }

    case "hydraulic-press": {
      const stroke = rawT <= 0.5 ? rawT * 2 : (1 - rawT) * 2;
      return {
        progress: rawT,
        phase: rawT === 0 ? "idle" : rawT < 0.5 ? "pressing" : "retracting",
        payloadAttached: false,
        jointOverrides: [
          { nodeName: "ram_slide", positionOffset: [0, -0.58 * stroke, 0] },
        ],
      };
    }

    case "cnc-mill": {
      const doorOpen =
        rawT < 0.2 ? rawT / 0.2 : rawT > 0.8 ? (1 - rawT) / 0.2 : 0;
      const machining = rawT >= 0.2 && rawT <= 0.8;
      const spindleDrop = machining
        ? 0.3 * Math.sin(((rawT - 0.2) / 0.6) * Math.PI)
        : 0;
      return {
        progress: rawT,
        phase: rawT === 0 ? "idle" : machining ? "machining" : "door_cycle",
        payloadAttached: false,
        jointOverrides: [
          { nodeName: "door_left", positionOffset: [-0.5 * doorOpen, 0, 0] },
          { nodeName: "door_right", positionOffset: [0.5 * doorOpen, 0, 0] },
          { nodeName: "spindle_head", positionOffset: [0, -spindleDrop, 0] },
        ],
      };
    }

    case "forklift-counterbalance": {
      const liftY =
        rawT <= 0.5 ? lerp(0, 2.1, rawT * 2) : lerp(2.1, 0, (rawT - 0.5) * 2);
      return {
        progress: rawT,
        phase: rawT === 0 ? "idle" : rawT < 0.5 ? "lifting" : "lowering",
        payloadAttached: rawT >= 0.15 && rawT <= 0.85,
        jointOverrides: [
          { nodeName: "carriage_lift", positionOffset: [0, liftY, 0] },
        ],
      };
    }

    case "asrs-stacker-crane": {
      const elevY = lerp(0, 4.2, Math.min(1, rawT * 2));
      const forkExt =
        rawT >= 0.45 && rawT <= 0.75
          ? Math.sin(((rawT - 0.45) / 0.3) * Math.PI) * 0.95
          : 0;
      return {
        progress: rawT,
        phase:
          rawT === 0
            ? "idle"
            : rawT < 0.45
              ? "elevating"
              : rawT <= 0.75
                ? "shuttle_fork"
                : "returning",
        payloadAttached: rawT >= 0.55 && rawT <= 0.92,
        jointOverrides: [
          { nodeName: "elevator_platform", positionOffset: [0, elevY, 0] },
          { nodeName: "telescopic_fork", positionOffset: [forkExt, 0, 0] },
        ],
      };
    }

    case "sts-quay-crane": {
      // Vessel pickup -> hoist up -> trolley to quay -> hoist down -> detach
      let trolleyZ = 0;
      let spreaderY = 0;
      let attached = false;
      let phase = "idle";
      if (rawT > 0 && rawT <= 0.25) {
        const u = rawT / 0.25;
        trolleyZ = 0;
        spreaderY = lerp(0, -3.2, u);
        phase = "lower_to_vessel";
      } else if (rawT > 0.25 && rawT <= 0.5) {
        const u = (rawT - 0.25) / 0.25;
        trolleyZ = 0;
        spreaderY = lerp(-3.2, 2.8, u);
        attached = true;
        phase = "hoist_container";
      } else if (rawT > 0.5 && rawT <= 0.8) {
        const u = (rawT - 0.5) / 0.3;
        trolleyZ = lerp(0, 14.0, u);
        spreaderY = 2.8;
        attached = true;
        phase = "trolley_transfer";
      } else if (rawT > 0.8) {
        const u = (rawT - 0.8) / 0.2;
        trolleyZ = 14.0;
        spreaderY = lerp(2.8, -2.6, u);
        attached = u < 0.85;
        phase = "lower_to_apron";
      }
      return {
        progress: rawT,
        phase,
        payloadAttached: attached,
        jointOverrides: [
          { nodeName: "trolley_car", positionOffset: [0, 0, trolleyZ] },
          { nodeName: "spreader_beam", positionOffset: [0, spreaderY, 0] },
        ],
      };
    }

    case "loading-dock": {
      const open = rawT <= 0.5 ? rawT * 2 : (1 - rawT) * 2;
      return {
        progress: rawT,
        phase: open > 0.1 ? "dock_open" : "dock_closed",
        payloadAttached: false,
        jointOverrides: [
          { nodeName: "overhead_door", positionOffset: [0, 2.3 * open, 0] },
          { nodeName: "dock_leveler", rotationEuler: [-0.12 * open, 0, 0] },
        ],
      };
    }

    default:
      return {
        progress: rawT,
        phase: span.state.toLowerCase(),
        payloadAttached: false,
        jointOverrides: [],
      };
  }
}
