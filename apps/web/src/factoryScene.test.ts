import { test, expect } from "vitest";
import { extent, normalize, sceneStore, type Station } from "./factoryScene";
const id = crypto.randomUUID(),
  site = crypto.randomUUID();
const press: Station = {
  entityId: id,
  metadataRef: "P-01",
  domainType: "MACHINE",
  geometryRef: "press",
  pose: [-4, 0, 0],
  dimensions: [3.6, 3, 2.6],
  state: "idle",
  center: "CENTRO-01",
  capacity: 20,
  onShift: true,
  pending: 0,
  queuedUnits: 0,
  queue: [],
};
const frame = {
  sceneId: "factory/" + site,
  siteId: site,
  context: "OPERATIONAL",
  revision: 1,
  cursor: 1,
  schemaVersion: 1,
  time: "2026-01-01T12:00:00Z",
  cause: "Initial",
  entities: [press],
  totals: { pending: 0, passed: 0, failed: 0, scrap: 0 },
};
test("reject repeated IDs, invalid dimensions, wrong context, site and cursor", () => {
  for (const patch of [
    { entities: [press, press] },
    { entities: [{ ...press, dimensions: [2, 0, 3] }] },
    { context: "SCENARIO" },
    { siteId: crypto.randomUUID() },
    { cursor: 5 },
    { schemaVersion: 2 },
  ]) {
    expect(() => normalize({ ...frame, ...patch }, site)).toThrow();
  }
});
test("snapshots reconcile gaps, remove absent stations and ignore duplicate and old revisions", () => {
  const store = sceneStore(site);
  const { replace, choose, clear } = store.getState();
  replace(frame);
  choose(id);
  const old = store.getState().live;
  replace(frame);
  expect(store.getState().live).toBe(old);
  replace({ ...frame, cursor: 4, revision: 4, entities: [] });
  replace(frame);
  expect(store.getState().live?.byId.size).toBe(0);
  expect(store.getState().selected).toBeUndefined();
  clear();
  expect(store.getState().live).toBeUndefined();
});
test("local XZ floor contains the bounding boxes of every cell", () => {
  const stations = Array.from({ length: 64 }, (_, i): Station => ({
    ...press,
    pose: [
      (i % 2 ? 1 : -1) * (4 + 6 * Math.floor(i / 12)),
      0,
      (Math.floor(i / 2) % 6) * 5,
    ],
  }));
  const floor = extent(stations);
  for (const m of stations) {
    const [x, y, z] = m.pose,
      [w, h, d] = m.dimensions;
    expect(y).toBe(0);
    expect(h).toBeGreaterThan(0);
    expect(x - w / 2).toBeGreaterThan(floor.left);
    expect(x + w / 2).toBeLessThan(floor.right);
    expect(z - d / 2).toBeGreaterThan(floor.back);
    expect(z + d / 2).toBeLessThan(floor.front);
    for (const other of stations)
      if (other !== m)
        expect(
          Math.abs(other.pose[0] - x) >= w || Math.abs(other.pose[2] - z) >= d,
        ).toBe(true);
  }
});
