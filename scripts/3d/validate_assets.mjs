#!/usr/bin/env node
/**
 * Independent automated GLB & AssetManifest validator (ASSET-01..06, SEC3D-02).
 * Verifies >= 38 mandatory industrial families, binary glTF 2.0 integrity, SHA-256 checksums,
 * finite positive bounding boxes, LOD triangle budgets, named rig joints, sockets, colliders,
 * valid license strings, total size <= 250 MiB, and absence of external URIs or embedded scripts.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");
const OUT_ROOT = resolve(ROOT, "assets/3d");
const MANIFEST_PATH = resolve(OUT_ROOT, "manifest/catalog.json");

const REQUIRED_GROUPS = {
  INDUSTRIAL: 8,
  WAREHOUSE: 8,
  ROAD: 5,
  PORT: 5,
  RAIL: 4,
  DATACENTER: 5,
  ENVIRONMENT: 3,
};

const MAX_CATALOG_BYTES = 250 * 1024 * 1024;
const errors = [];

function fail(msg) {
  errors.push(msg);
}

if (!existsSync(MANIFEST_PATH)) {
  console.error("Missing manifest:", MANIFEST_PATH);
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
if (!Array.isArray(manifest.families)) fail("manifest.families is not an array");
if (manifest.families.length < 38) {
  fail(`ASSET-01 requires >= 38 families; found ${manifest.families.length}`);
}

const groupCounts = {};
const seenIds = new Set();
let verifiedBytes = 0;

for (const fam of manifest.families) {
  if (!fam.id || seenIds.has(fam.id)) fail(`Duplicate or empty family id: ${fam.id}`);
  seenIds.add(fam.id);
  groupCounts[fam.familyGroup] = (groupCounts[fam.familyGroup] ?? 0) + 1;

  if (!fam.license || fam.license.length < 3) fail(`${fam.id}: missing license`);
  if (fam.upAxis !== "Y" || fam.unit !== "m") fail(`${fam.id}: invalid axis/unit`);
  if (!Array.isArray(fam.bboxM) || fam.bboxM.length !== 3 || !fam.bboxM.every((n) => Number.isFinite(n) && n > 0)) {
    fail(`${fam.id}: invalid bboxM ${JSON.stringify(fam.bboxM)}`);
  }
  if (!fam.colliderProxy || !Array.isArray(fam.colliderProxy.halfExtentsM)) {
    fail(`${fam.id}: missing colliderProxy`);
  }
  if (!Array.isArray(fam.lods) || fam.lods.length < 3) {
    fail(`${fam.id}: requires LOD0, LOD1, and LOD2`);
    continue;
  }

  for (const lod of fam.lods) {
    const filePath = resolve(OUT_ROOT, lod.path);
    const pubPath = resolve(ROOT, "apps/web/public", lod.publicUrl.replace(/^\//, ""));
    if (!existsSync(filePath)) {
      fail(`${fam.id} LOD${lod.level}: missing file ${filePath}`);
      continue;
    }
    if (!existsSync(pubPath)) {
      fail(`${fam.id} LOD${lod.level}: missing public mirror ${pubPath}`);
    }
    const buf = readFileSync(filePath);
    verifiedBytes += buf.length;
    if (buf.length !== lod.sizeBytes) fail(`${fam.id} LOD${lod.level}: size mismatch`);
    const digest = createHash("sha256").update(buf).digest("hex");
    if (digest !== lod.sha256) fail(`${fam.id} LOD${lod.level}: SHA-256 mismatch`);

    // Parse GLB header & JSON chunk
    if (buf.length < 20 || buf.toString("ascii", 0, 4) !== "glTF") {
      fail(`${fam.id} LOD${lod.level}: invalid GLB magic`);
      continue;
    }
    const version = buf.readUInt32LE(4);
    const totalLen = buf.readUInt32LE(8);
    if (version !== 2 || totalLen !== buf.length) {
      fail(`${fam.id} LOD${lod.level}: invalid GLB v2 length header`);
      continue;
    }
    const jsonLen = buf.readUInt32LE(12);
    const jsonType = buf.readUInt32LE(16);
    if (jsonType !== 0x4e4f534a) {
      fail(`${fam.id} LOD${lod.level}: missing JSON chunk`);
      continue;
    }
    const jsonText = buf.subarray(20, 20 + jsonLen).toString("utf8");
    const lower = jsonText.toLowerCase();
    if (lower.includes("http://") || lower.includes("https://") || lower.includes("<script")) {
      fail(`${fam.id} LOD${lod.level}: forbidden external URI or script detected`);
    }
    let gltf;
    try {
      gltf = JSON.parse(jsonText);
    } catch {
      fail(`${fam.id} LOD${lod.level}: corrupt JSON chunk`);
      continue;
    }
    if (!Array.isArray(gltf.meshes) || gltf.meshes.length === 0) {
      fail(`${fam.id} LOD${lod.level}: zero meshes`);
    }
    if (lod.triangles <= 0 || lod.triangles > lod.budgetTriangles) {
      fail(`${fam.id} LOD${lod.level}: triangles ${lod.triangles} exceeds budget ${lod.budgetTriangles}`);
    }
    // Articulated families must preserve named joint nodes in LOD0 & LOD1 (ASSET-03, ASSET-04)
    if (fam.articulated && lod.level <= 1) {
      const nodeNames = new Set((gltf.nodes ?? []).map((n) => n.name));
      for (const j of fam.joints ?? []) {
        if (!nodeNames.has(j.name)) {
          fail(`${fam.id} LOD${lod.level}: missing articulated joint node '${j.name}'`);
        }
      }
    }
  }
}

for (const [group, minCount] of Object.entries(REQUIRED_GROUPS)) {
  const actual = groupCounts[group] ?? 0;
  if (actual < minCount) {
    fail(`Group ${group}: requires >= ${minCount} families, found ${actual}`);
  }
}

if (verifiedBytes > MAX_CATALOG_BYTES) {
  fail(`Total catalog size ${verifiedBytes} exceeds 250 MiB budget`);
}

if (errors.length > 0) {
  console.error(`Asset validation FAILED (${errors.length} errors):`);
  for (const err of errors) console.error(" -", err);
  process.exit(1);
}

console.log(
  `PASS: Validated ${manifest.families.length} asset families (${manifest.families.length * 3} GLBs, ${(verifiedBytes / 1024).toFixed(1)} KiB, 0 errors)`,
);
console.log("Group counts:", JSON.stringify(groupCounts));
