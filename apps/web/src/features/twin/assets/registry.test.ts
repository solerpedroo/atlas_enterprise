import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GlbAssetCache } from "./cache";
import { selectLodLevel, type AssetCatalogManifest } from "./registry";

describe("3D Asset Registry & GLB Cache (ASSET-01..07)", () => {
  it("contains >= 38 validated industrial families covering all 7 mandatory groups", () => {
    const manifestPath = resolve(
      process.cwd(),
      "../../assets/3d/manifest/catalog.json",
    );
    const catalog = JSON.parse(
      readFileSync(manifestPath, "utf8"),
    ) as AssetCatalogManifest;

    expect(catalog.families.length).toBeGreaterThanOrEqual(38);
    expect(catalog.totalBytes).toBeLessThan(250 * 1024 * 1024);

    const byGroup = new Map<string, number>();
    for (const fam of catalog.families) {
      byGroup.set(fam.familyGroup, (byGroup.get(fam.familyGroup) ?? 0) + 1);
      expect(fam.lods.length).toBe(3);
      expect(fam.license.length).toBeGreaterThan(3);
      expect(fam.bboxM.every((n) => Number.isFinite(n) && n > 0)).toBe(true);
    }
    expect(byGroup.get("INDUSTRIAL")).toBeGreaterThanOrEqual(8);
    expect(byGroup.get("WAREHOUSE")).toBeGreaterThanOrEqual(8);
    expect(byGroup.get("ROAD")).toBeGreaterThanOrEqual(5);
    expect(byGroup.get("PORT")).toBeGreaterThanOrEqual(5);
    expect(byGroup.get("RAIL")).toBeGreaterThanOrEqual(4);
    expect(byGroup.get("DATACENTER")).toBeGreaterThanOrEqual(5);
    expect(byGroup.get("ENVIRONMENT")).toBeGreaterThanOrEqual(3);
  });

  it("selects LOD level monotonically by distance and rejects non-local GLB URLs", async () => {
    expect(selectLodLevel(10, 1)).toBe(0);
    expect(selectLodLevel(45, 1)).toBe(1);
    expect(selectLodLevel(120, 1)).toBe(2);

    const cache = new GlbAssetCache();
    await expect(
      cache.acquire("https://evil.example/model.glb"),
    ).rejects.toThrow();
    expect(cache.stats()).toEqual({ cached: 0, activeRefs: 0 });
  });
});
