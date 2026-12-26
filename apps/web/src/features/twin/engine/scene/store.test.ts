import { beforeEach, describe, expect, it } from "vitest";
import { useTwinStore } from "./store";
import {
  fromV1FactorySnapshot,
  type TwinEventV2,
  type TwinSnapshotV2,
} from "./contract";

const tenantA = "11111111-1111-1111-1111-111111111111";
const tenantB = "22222222-2222-2222-2222-222222222222";
const siteA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

const baseSnapshot: TwinSnapshotV2 = {
  schemaVersion: 2,
  sceneId: `factory/${siteA}`,
  tenantId: tenantA,
  siteId: siteA,
  sceneType: "FACTORY",
  context: "OPERATIONAL",
  sceneRevision: 5,
  layoutVersion: "factory-grid-v1",
  cursor: "5",
  logicalTimeMs: 1700000000000,
  runId: null,
  coordinateFrameId: `site/${siteA}`,
  assetManifestVersion: "atlas-3d-v1",
  freshness: "LIVE",
  boundsM: { widthM: 36, depthM: 24, heightM: 10 },
  entities: [
    {
      id: "e-1",
      domainRef: { type: "MACHINE", id: "e-1" },
      assetRef: "robot-6axis",
      assetVersion: "1.0.0",
      parentId: null,
      classification: "OPERATIONAL",
      pose: { positionM: [0, 0, 0], rotationQuat: [0, 0, 0, 1] },
      bboxM: [2, 2.5, 2],
      state: "RUNNING",
      provenance: "OBSERVED",
      entityRevision: 5,
      motion: null,
      metadata: { code: "MON-01" },
    },
    {
      id: "e-2",
      domainRef: { type: "MACHINE", id: "e-2" },
      assetRef: "hydraulic-press",
      assetVersion: "1.0.0",
      parentId: null,
      classification: "OPERATIONAL",
      pose: { positionM: [5, 0, 0], rotationQuat: [0, 0, 0, 1] },
      bboxM: [3, 2.8, 2.4],
      state: "IDLE",
      provenance: "OBSERVED",
      entityRevision: 5,
      motion: null,
      metadata: { code: "PRO-01" },
    },
  ],
};

function makeEvent(seq: number, tenant = tenantA): TwinEventV2 {
  return {
    schemaVersion: 2,
    eventId: `${tenant}/site/${siteA}/${seq}`,
    eventType: "ResourceStateChanged",
    tenantId: tenant,
    siteId: siteA,
    aggregateId: `site/${siteA}`,
    context: "OPERATIONAL",
    sequence: seq,
    cursor: String(seq),
    logicalTimeMs: 1700000000000 + seq * 1000,
    layoutVersion: "factory-grid-v1",
    assetManifestVersion: "atlas-3d-v1",
    correlationId: "33333333-3333-3333-3333-333333333333",
    cause: "Tick",
  };
}

describe("useTwinStore normalized scene state & event reconciliation (INT-02/06)", () => {
  beforeEach(() => {
    useTwinStore.getState().resetScope();
  });

  it("normalizes entities, preserves selection across updates, and resets on org switch", () => {
    useTwinStore.getState().applySnapshot(baseSnapshot);
    expect(useTwinStore.getState().entityOrder).toEqual(["e-1", "e-2"]);
    expect(useTwinStore.getState().selectedIds).toEqual(["e-1"]);

    useTwinStore.getState().select("e-2");
    useTwinStore
      .getState()
      .applySnapshot({ ...baseSnapshot, sceneRevision: 6, cursor: "6" });
    expect(useTwinStore.getState().selectedIds).toEqual(["e-2"]);

    // Switching tenant clears state cleanly
    useTwinStore.getState().resetScope();
    expect(useTwinStore.getState().entityOrder).toEqual([]);
    expect(useTwinStore.getState().selectedIds).toEqual([]);
  });

  it("deduplicates old/repeated events, advances contiguous events, and triggers refresh on gap", () => {
    useTwinStore.getState().applySnapshot(baseSnapshot);

    // Cross-tenant event is ignored
    expect(
      useTwinStore.getState().applyEvent("change", "6", makeEvent(6, tenantB)),
    ).toBe("ignore");
    // Old sequence is ignored
    expect(
      useTwinStore.getState().applyEvent("change", "5", makeEvent(5)),
    ).toBe("ignore");
    // Only an applied snapshot can acknowledge an invalidation.
    expect(
      useTwinStore.getState().applyEvent("change", "6", makeEvent(6)),
    ).toBe("advance");
    expect(useTwinStore.getState().cursor).toBe(5);
    expect(useTwinStore.getState().sceneRevision).toBe(5);
    expect(
      useTwinStore.getState().applyEvent("change", "6", makeEvent(6)),
    ).toBe("advance");
    useTwinStore.getState().applySnapshot({ ...baseSnapshot, cursor: "6" });
    expect(useTwinStore.getState().cursor).toBe(6);
    expect(useTwinStore.getState().sceneRevision).toBe(5);
    // Duplicate delivery of 6 is ignored
    expect(
      useTwinStore.getState().applyEvent("change", "6", makeEvent(6)),
    ).toBe("ignore");
    // Gap (6 -> 9) requests snapshot refresh
    expect(
      useTwinStore.getState().applyEvent("change", "9", makeEvent(9)),
    ).toBe("refresh");
  });

  it("ignora eventos de outro contexto, unidade e agregado sem mover o cursor", () => {
    const { applySnapshot, applyEvent } = useTwinStore.getState();
    applySnapshot(baseSnapshot);
    for (const patch of [
      { siteId: tenantB },
      { aggregateId: "layout/1" },
      { context: "SIMULATION" as const },
      { cursor: "7" },
      { eventId: "other" },
    ]) {
      expect(applyEvent("change", "6", { ...makeEvent(6), ...patch })).toBe(
        "ignore",
      );
    }
    expect(applyEvent("snapshot", "5", makeEvent(5))).toBe("ignore");
    expect(() => applyEvent("change", "7", makeEvent(6))).toThrow();
    expect(useTwinStore.getState().cursor).toBe(5);
  });
  it("mantém o último snapshot consistente, rejeita IDs duplicados e isola filtros", () => {
    const { applySnapshot, select, setSearchQuery, toggleLayer } =
      useTwinStore.getState();
    applySnapshot(baseSnapshot);
    select("e-2");
    setSearchQuery("PRO");
    toggleLayer("robot");
    applySnapshot({ ...baseSnapshot, cursor: "4", entities: [] });
    expect(useTwinStore.getState().entityOrder).toEqual(["e-1", "e-2"]);
    expect(() =>
      applySnapshot({ ...baseSnapshot, cursor: "9007199254740992" }),
    ).toThrow();
    expect(() =>
      applySnapshot({
        ...baseSnapshot,
        entities: [...baseSnapshot.entities, ...baseSnapshot.entities],
      }),
    ).toThrow();
    expect(useTwinStore.getState().selectedIds).toEqual(["e-2"]);
    applySnapshot({ ...baseSnapshot, tenantId: tenantB, cursor: "0" });
    expect(useTwinStore.getState()).toMatchObject({
      cursor: 0,
      searchQuery: "",
      hiddenLayers: {},
      selectedIds: ["e-1"],
    });
  });

  it("converts v1 FactoryScene snapshots into v2 contracts without data loss", () => {
    const v2 = fromV1FactorySnapshot(tenantA, {
      sceneId: `factory/${siteA}`,
      siteId: siteA,
      revision: 3,
      time: "2026-12-26T12:00:00Z",
      entities: [
        {
          entityId: "12345678-1234-1234-1234-123456789012",
          metadataRef: "PRO-01",
          domainType: "MACHINE",
          geometryRef: "press",
          pose: [-4, 0, 0],
          dimensions: [3.2, 2.5, 2.3],
          state: "IDLE",
        },
      ],
    });
    expect(v2.schemaVersion).toBe(2);
    expect(v2.entities[0]?.assetRef).toBe("hydraulic-press");
    expect(v2.entities[0]?.provenance).toBe("OBSERVED");
  });
});
