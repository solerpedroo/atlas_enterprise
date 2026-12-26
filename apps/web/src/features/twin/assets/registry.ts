export interface AssetLodEntry {
  level: 0 | 1 | 2;
  path: string;
  publicUrl: string;
  triangles: number;
  budgetTriangles: number;
  sizeBytes: number;
  sha256: string;
}

export interface AssetJointSpec {
  name: string;
  type: "revolute" | "prismatic";
  axis: "X" | "Y" | "Z";
  min: number;
  max: number;
}

export interface AssetSocketSpec {
  name: string;
  parentNode: string;
  localPosM: [number, number, number];
}

export interface AssetFamilyEntry {
  id: string;
  version: string;
  displayName: string;
  familyGroup:
    | "INDUSTRIAL"
    | "WAREHOUSE"
    | "ROAD"
    | "PORT"
    | "RAIL"
    | "DATACENTER"
    | "ENVIRONMENT";
  budgetCategory: string;
  domainTypes: string[];
  author: string;
  license: string;
  source: string;
  unit: "m";
  upAxis: "Y";
  pivot: [number, number, number];
  bboxM: [number, number, number];
  articulated: boolean;
  joints: AssetJointSpec[];
  sockets: AssetSocketSpec[];
  clips: string[];
  colliderProxy: {
    shape: "box";
    halfExtentsM: [number, number, number];
    centerOffsetM: [number, number, number];
  };
  lods: AssetLodEntry[];
}

export interface AssetCatalogManifest {
  schemaVersion: number;
  manifestVersion: string;
  generator: string;
  license: string;
  familyCount: number;
  totalBytes: number;
  families: AssetFamilyEntry[];
}

let cachedCatalog: AssetCatalogManifest | null = null;
let inflightCatalog: Promise<AssetCatalogManifest> | null = null;

/**
 * Loads the locally served, SHA-256 verified AssetManifest (ASSET-02, ASSET-07).
 * Zero external URLs; cached in memory with explicit reset support.
 */
export async function loadAssetCatalog(): Promise<AssetCatalogManifest> {
  if (cachedCatalog) return cachedCatalog;
  if (!inflightCatalog) {
    inflightCatalog = fetch("/assets/3d/manifest/catalog.json")
      .then((res) => {
        if (!res.ok)
          throw new Error(`Manifesto 3D indisponível (HTTP ${res.status})`);
        return res.json() as Promise<AssetCatalogManifest>;
      })
      .then((data) => {
        cachedCatalog = data;
        return data;
      })
      .finally(() => {
        inflightCatalog = null;
      });
  }
  return inflightCatalog;
}

export function clearAssetCatalogCache(): void {
  cachedCatalog = null;
  inflightCatalog = null;
}

export function selectLodLevel(
  distanceM: number,
  lodDistanceScale = 1,
): 0 | 1 | 2 {
  const scaled = distanceM / Math.max(0.25, lodDistanceScale);
  if (scaled < 28) return 0;
  if (scaled < 75) return 1;
  return 2;
}
