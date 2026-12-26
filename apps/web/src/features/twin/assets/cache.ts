import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Group } from "three";
import { disposeObject3D } from "../engine/renderer/adapter";

interface CacheEntry {
  url: string;
  gltf: GLTF;
  refCount: number;
  lastUsedMs: number;
}

/**
 * Reference-counted GLB asset cache with TTL eviction and deterministic GPU disposal (ASSET-07, PERF3D-09).
 * Clones scene graphs for instances while sharing underlying geometries/materials until refCount reaches 0.
 */
export class GlbAssetCache {
  private readonly loader = new GLTFLoader();
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<GLTF>>();

  constructor(private readonly ttlMs = 60_000) {}

  public async acquire(url: string): Promise<{
    scene: Group;
    animations: GLTF["animations"];
    release: () => void;
  }> {
    if (!url.startsWith("/assets/3d/")) {
      throw new Error(
        "URL de asset 3D fora do prefixo local autorizado /assets/3d/.",
      );
    }
    let entry = this.entries.get(url);
    if (!entry) {
      let pending = this.inflight.get(url);
      if (!pending) {
        pending = new Promise<GLTF>((resolve, reject) => {
          this.loader.load(url, resolve, undefined, (err) => {
            reject(
              err instanceof Error
                ? err
                : new Error(`Falha ao carregar GLB ${url}`),
            );
          });
        });
        this.inflight.set(url, pending);
      }
      try {
        const gltf = await pending;
        entry = { url, gltf, refCount: 0, lastUsedMs: Date.now() };
        this.entries.set(url, entry);
      } finally {
        this.inflight.delete(url);
      }
    }
    entry.refCount += 1;
    entry.lastUsedMs = Date.now();
    const cloned = entry.gltf.scene.clone(true);
    let released = false;
    return {
      scene: cloned,
      animations: entry.gltf.animations,
      release: () => {
        if (released) return;
        released = true;
        const cur = this.entries.get(url);
        if (cur) {
          cur.refCount = Math.max(0, cur.refCount - 1);
          cur.lastUsedMs = Date.now();
        }
      },
    };
  }

  public evictExpired(nowMs = Date.now()): number {
    let removed = 0;
    for (const [url, entry] of this.entries.entries()) {
      if (entry.refCount === 0 && nowMs - entry.lastUsedMs >= this.ttlMs) {
        disposeObject3D(entry.gltf.scene);
        this.entries.delete(url);
        removed += 1;
      }
    }
    return removed;
  }

  public clearAll(): void {
    for (const entry of this.entries.values()) {
      disposeObject3D(entry.gltf.scene);
    }
    this.entries.clear();
    this.inflight.clear();
  }

  public stats(): { cached: number; activeRefs: number } {
    let activeRefs = 0;
    for (const entry of this.entries.values()) activeRefs += entry.refCount;
    return { cached: this.entries.size, activeRefs };
  }
}

export const sharedGlbCache = new GlbAssetCache();
