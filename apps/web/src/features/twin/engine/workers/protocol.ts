import type { Quat, Vec3 } from "../math/coordinates";

export interface WorkerSpatialEntity {
  id: string;
  parentId?: string | null;
  positionM: Vec3;
  rotationQuat: Quat;
  bboxM: Vec3;
  solid: boolean;
}

export interface WorkerBounds {
  widthM: number;
  depthM: number;
  heightM: number;
}

export interface WorkerValidationIssue {
  code: string;
  entityId: string;
  message: string;
}

export type TwinWorkerRequest =
  | {
      type: "PING";
      requestId: string;
      version: number;
    }
  | {
      type: "VALIDATE_SPATIAL";
      requestId: string;
      version: number;
      bounds: WorkerBounds;
      entities: WorkerSpatialEntity[];
    }
  | {
      type: "CANCEL";
      requestId: string;
      version: number;
    };

export type TwinWorkerResponse =
  | {
      type: "PONG";
      requestId: string;
      version: number;
      timestampMs: number;
    }
  | {
      type: "SPATIAL_RESULT";
      requestId: string;
      version: number;
      valid: boolean;
      issues: WorkerValidationIssue[];
      durationMs: number;
    }
  | {
      type: "CANCELLED";
      requestId: string;
      version: number;
    }
  | {
      type: "ERROR";
      requestId: string;
      version: number;
      message: string;
    };
