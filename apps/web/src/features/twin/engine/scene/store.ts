import { create } from "zustand";
import type {
  ActionLifecycle,
  FreshnessState,
  SceneEntityV2,
  TwinContext,
  TwinEventV2,
  TwinSceneType,
  TwinSnapshotV2,
} from "./contract";
import { reconciliation } from "./contract";
import type { CameraPreset } from "../camera/controller";
import type { Vec3 } from "../math/coordinates";

export interface TwinActionRecord {
  status: ActionLifecycle;
  message?: string;
  updatedAtMs: number;
}

export interface TwinStoreState {
  tenantId: string | null;
  siteId: string | null;
  sceneId: string | null;
  sceneType: TwinSceneType;
  context: TwinContext;
  sceneRevision: number;
  cursor: number | undefined;
  layoutVersion: string;
  assetManifestVersion: string;
  logicalTimeMs: number;
  playing: boolean;
  speed: number;
  freshness: FreshnessState;
  boundsM: { widthM: number; depthM: number; heightM: number };
  entitiesById: Record<string, SceneEntityV2>;
  entityOrder: string[];
  childrenByParent: Record<string, string[]>;
  selectedIds: string[];
  hoveredId: string | null;
  searchQuery: string;
  hiddenLayers: Record<string, boolean>;
  clipY: number | null;
  cameraPreset: CameraPreset;
  cameraTarget: Vec3 | null;
  cameraRequestSeq: number;
  actionState: TwinActionRecord;

  applySnapshot: (snapshot: TwinSnapshotV2) => void;
  applyEvent: (
    eventType: "snapshot" | "change",
    eventId: string,
    event: TwinEventV2,
  ) => "ignore" | "advance" | "refresh";
  select: (id: string | null) => void;
  toggleSelect: (id: string) => void;
  clearSelection: () => void;
  setHovered: (id: string | null) => void;
  setSearchQuery: (q: string) => void;
  toggleLayer: (layer: string) => void;
  setClipY: (y: number | null) => void;
  requestCamera: (preset: CameraPreset, target?: Vec3 | null) => void;
  setFreshness: (state: FreshnessState) => void;
  setClock: (patch: {
    logicalTimeMs?: number;
    playing?: boolean;
    speed?: number;
  }) => void;
  setActionState: (status: ActionLifecycle, message?: string) => void;
  resetScope: () => void;
}

const initialBounds = { widthM: 40, depthM: 30, heightM: 12 };

const initialData = () => ({
  tenantId: null as string | null,
  siteId: null as string | null,
  sceneId: null as string | null,
  sceneType: "FACTORY" as TwinSceneType,
  context: "OPERATIONAL" as TwinContext,
  sceneRevision: 0,
  cursor: undefined as number | undefined,
  layoutVersion: "",
  assetManifestVersion: "atlas-3d-v2",
  logicalTimeMs: 0,
  playing: false,
  speed: 1,
  freshness: "NA" as FreshnessState,
  boundsM: initialBounds,
  entitiesById: {} as Record<string, SceneEntityV2>,
  entityOrder: [] as string[],
  childrenByParent: {} as Record<string, string[]>,
  selectedIds: [] as string[],
  hoveredId: null as string | null,
  searchQuery: "",
  hiddenLayers: {} as Record<string, boolean>,
  clipY: null as number | null,
  cameraPreset: "iso" as CameraPreset,
  cameraTarget: null as Vec3 | null,
  cameraRequestSeq: 0,
  actionState: { status: "idle" as ActionLifecycle, updatedAtMs: 0 },
});

export const useTwinStore = create<TwinStoreState>((set, get) => ({
  ...initialData(),

  applySnapshot: (snapshot) => {
    const byId: Record<string, SceneEntityV2> = Object.create(null);
    const order: string[] = [];
    const children: Record<string, string[]> = Object.create(null);
    for (const ent of snapshot.entities) {
      if (Object.hasOwn(byId, ent.id)) throw Error("Entidade duplicada");
      byId[ent.id] = ent;
      order.push(ent.id);
      const key = ent.parentId ?? "__root__";
      (children[key] ??= []).push(ent.id);
    }
    const prev = get();
    const sameScene =
      prev.tenantId === snapshot.tenantId &&
      prev.sceneId === snapshot.sceneId &&
      prev.siteId === snapshot.siteId &&
      prev.context === snapshot.context &&
      prev.sceneType === snapshot.sceneType;
    const cursor = Number(snapshot.cursor);
    if (!Number.isSafeInteger(cursor) || cursor < 0)
      throw Error("Cursor inválido");
    if (sameScene && prev.cursor !== undefined && cursor < prev.cursor) return;
    const validSelected = sameScene
      ? prev.selectedIds.filter((id) => id in byId)
      : order[0]
        ? [order[0]]
        : [];
    set({
      ...(!sameScene ? initialData() : {}),
      tenantId: snapshot.tenantId,
      siteId: snapshot.siteId,
      sceneId: snapshot.sceneId,
      sceneType: snapshot.sceneType,
      context: snapshot.context,
      sceneRevision: snapshot.sceneRevision,
      cursor,
      layoutVersion: snapshot.layoutVersion,
      assetManifestVersion: snapshot.assetManifestVersion,
      logicalTimeMs: snapshot.logicalTimeMs,
      freshness: snapshot.freshness,
      boundsM: snapshot.boundsM,
      entitiesById: byId,
      entityOrder: order,
      childrenByParent: children,
      selectedIds: validSelected,
      hoveredId:
        sameScene && prev.hoveredId && prev.hoveredId in byId
          ? prev.hoveredId
          : null,
    });
  },

  applyEvent: (eventType, sseId, event) => {
    const state = get();
    if (
      state.tenantId !== event.tenantId ||
      state.siteId !== event.siteId ||
      event.context !== state.context ||
      event.aggregateId !== "site/" + state.siteId ||
      event.cursor !== String(event.sequence) ||
      event.eventId !==
        event.tenantId + "/" + event.aggregateId + "/" + event.cursor
    )
      return "ignore";
    if (state.cursor !== undefined && event.sequence <= state.cursor)
      return "ignore";
    return reconciliation(eventType, sseId, event.sequence, state.cursor);
  },

  select: (id) => set({ selectedIds: id ? [id] : [] }),
  toggleSelect: (id) =>
    set((s) => ({
      selectedIds: s.selectedIds.includes(id)
        ? s.selectedIds.filter((x) => x !== id)
        : [...s.selectedIds, id],
    })),
  clearSelection: () => set({ selectedIds: [] }),
  setHovered: (id) => set({ hoveredId: id }),
  setSearchQuery: (q) => set({ searchQuery: q }),
  toggleLayer: (layer) =>
    set((s) => ({
      hiddenLayers: { ...s.hiddenLayers, [layer]: !s.hiddenLayers[layer] },
    })),
  setClipY: (y) => set({ clipY: y }),
  requestCamera: (preset, target = null) =>
    set((s) => ({
      cameraPreset: preset,
      cameraTarget: target,
      cameraRequestSeq: s.cameraRequestSeq + 1,
    })),
  setFreshness: (freshness) => set({ freshness }),
  setClock: (patch) => set((s) => ({ ...s, ...patch })),
  setActionState: (status, message) =>
    set({ actionState: { status, message, updatedAtMs: Date.now() } }),
  resetScope: () => set(initialData()),
}));
