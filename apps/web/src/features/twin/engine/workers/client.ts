import { evaluateSpatialChecks } from "./twinWorker";
import type {
  TwinWorkerRequest,
  TwinWorkerResponse,
  WorkerBounds,
  WorkerSpatialEntity,
  WorkerValidationIssue,
} from "./protocol";

export interface SpatialValidationResult {
  version: number;
  valid: boolean;
  issues: WorkerValidationIssue[];
  durationMs: number;
  stale: boolean;
}

/**
 * Typed Web Worker harness with request versioning, cancellation, stale-response drop,
 * crash recovery, and clean disposal on scene/org switch (INT-06, REL3D-01).
 */
export class TwinWorkerClient {
  private worker: Worker | null = null;
  private latestVersion = 0;
  private disposed = false;
  private pending = new Map<
    string,
    {
      version: number;
      resolve: (res: TwinWorkerResponse) => void;
      reject: (err: Error) => void;
    }
  >();

  constructor(private readonly useWebWorker = typeof Worker !== "undefined") {
    if (this.useWebWorker) {
      this.spawn();
    }
  }

  private spawn(): void {
    try {
      this.worker = new Worker(new URL("./twinWorker.ts", import.meta.url), {
        type: "module",
      });
      this.worker.onmessage = (ev: MessageEvent<TwinWorkerResponse>) => {
        const res = ev.data;
        const entry = this.pending.get(res.requestId);
        if (!entry) return;
        this.pending.delete(res.requestId);
        entry.resolve(res);
      };
      this.worker.onerror = () => {
        for (const [, entry] of this.pending) {
          entry.reject(new Error("Worker espacial reiniciado após erro."));
        }
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    } catch {
      this.worker = null;
    }
  }

  public cancelAll(): void {
    this.latestVersion += 1;
    for (const [requestId, entry] of this.pending) {
      if (this.worker) {
        const msg: TwinWorkerRequest = {
          type: "CANCEL",
          requestId,
          version: entry.version,
        };
        this.worker.postMessage(msg);
      }
      entry.resolve({
        type: "CANCELLED",
        requestId,
        version: entry.version,
      });
    }
    this.pending.clear();
  }

  public async validateSpatial(
    bounds: WorkerBounds,
    entities: WorkerSpatialEntity[],
  ): Promise<SpatialValidationResult> {
    if (this.disposed) {
      throw new Error("TwinWorkerClient encerrado.");
    }
    const version = ++this.latestVersion;
    const requestId = `spatial-${version}-${Math.random().toString(36).slice(2, 8)}`;

    if (!this.worker) {
      const t0 = performance.now();
      const issues = evaluateSpatialChecks(bounds, entities);
      return {
        version,
        valid: issues.length === 0,
        issues,
        durationMs: performance.now() - t0,
        stale: version < this.latestVersion,
      };
    }

    const response = await new Promise<TwinWorkerResponse>(
      (resolve, reject) => {
        this.pending.set(requestId, { version, resolve, reject });
        const msg: TwinWorkerRequest = {
          type: "VALIDATE_SPATIAL",
          requestId,
          version,
          bounds,
          entities,
        };
        this.worker!.postMessage(msg);
      },
    );

    if (response.type === "SPATIAL_RESULT") {
      return {
        version: response.version,
        valid: response.valid,
        issues: response.issues,
        durationMs: response.durationMs,
        stale: response.version < this.latestVersion,
      };
    }
    return {
      version,
      valid: true,
      issues: [],
      durationMs: 0,
      stale: true,
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.cancelAll();
    this.worker?.terminate();
    this.worker = null;
  }
}
