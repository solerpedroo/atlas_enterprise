#!/usr/bin/env node
/**
 * Reproducible headless procedural glTF 2.0 (.glb) industrial asset pipeline (ASSET-01..07).
 * Generates 40 recognizable, proportional, multi-part articulated 3D asset families
 * with LOD0/LOD1/LOD2, shared PBR metallic-roughness materials, named rig nodes,
 * animation clips, collider proxies, sockets, and SHA-256 verified AssetManifest.
 * Zero Blender runtime dependency (ADR 083). License of all generated assets: MIT (Atlas Enterprise).
 */
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");
const OUT_ROOT = resolve(ROOT, "assets/3d");
const GEN_DIR = resolve(OUT_ROOT, "generated");
const MANIFEST_DIR = resolve(OUT_ROOT, "manifest");
const PUBLIC_3D_DIR = resolve(ROOT, "apps/web/public/assets/3d");

const MANIFEST_VERSION = "atlas-3d-v1";
const ASSET_VERSION = "1.0.0";
const GENERATOR_ID = "atlas-procedural-glb/1.0.0";
const LICENSE = "MIT (Atlas Enterprise Original Procedural Asset)";

// Shared industrial PBR material palette (ASSET-07: minimal material count, realistic roughness/metalness)
const MATERIALS = [
  { name: "steel_dark", color: [0.11, 0.17, 0.23, 1], metal: 0.72, rough: 0.44 },
  { name: "steel_mid", color: [0.27, 0.36, 0.45, 1], metal: 0.65, rough: 0.46 },
  { name: "steel_light", color: [0.76, 0.82, 0.87, 1], metal: 0.45, rough: 0.38 },
  { name: "safety_yellow", color: [0.96, 0.72, 0.14, 1], metal: 0.18, rough: 0.42 },
  { name: "safety_orange", color: [0.94, 0.42, 0.12, 1], metal: 0.2, rough: 0.42 },
  { name: "atlas_teal", color: [0.15, 0.74, 0.63, 1], metal: 0.25, rough: 0.36 },
  { name: "industrial_blue", color: [0.14, 0.38, 0.64, 1], metal: 0.3, rough: 0.45 },
  { name: "chassis_red", color: [0.72, 0.18, 0.16, 1], metal: 0.25, rough: 0.46 },
  { name: "glass_tinted", color: [0.1, 0.26, 0.36, 0.88], metal: 0.1, rough: 0.12, blend: true },
  { name: "rubber_black", color: [0.08, 0.09, 0.1, 1], metal: 0.05, rough: 0.88 },
  { name: "wood_pallet", color: [0.68, 0.5, 0.3, 1], metal: 0.0, rough: 0.85 },
  { name: "cardboard", color: [0.76, 0.58, 0.38, 1], metal: 0.0, rough: 0.82 },
  { name: "hull_navy", color: [0.09, 0.2, 0.3, 1], metal: 0.35, rough: 0.52 },
  { name: "white_paint", color: [0.9, 0.93, 0.95, 1], metal: 0.15, rough: 0.38 },
  { name: "concrete", color: [0.42, 0.46, 0.5, 1], metal: 0.02, rough: 0.9 },
  { name: "asphalt", color: [0.16, 0.18, 0.2, 1], metal: 0.02, rough: 0.92 },
  { name: "led_green", color: [0.15, 0.88, 0.48, 1], metal: 0.1, rough: 0.25, emissive: [0.08, 0.55, 0.28] },
  { name: "led_red", color: [0.92, 0.2, 0.18, 1], metal: 0.1, rough: 0.25, emissive: [0.6, 0.1, 0.08] },
  { name: "led_cyan", color: [0.22, 0.9, 0.88, 1], metal: 0.1, rough: 0.25, emissive: [0.1, 0.5, 0.55] },
  { name: "copper_pipe", color: [0.72, 0.42, 0.24, 1], metal: 0.85, rough: 0.32 },
];

const MAT = Object.fromEntries(MATERIALS.map((m, i) => [m.name, i]));

const BUDGET_TRIS = {
  small: [1500, 400, 100],
  modular: [8000, 2000, 400],
  machine: [35000, 9000, 1500],
  vehicle: [60000, 15000, 2000],
  heavy: [100000, 25000, 4000],
  building: [30000, 7000, 1000],
};

/** Accumulates geometry primitives per material inside a named articulated rig node. */
class MeshBuilder {
  constructor() {
    this.byMat = new Map();
  }

  _bucket(matIdx) {
    let b = this.byMat.get(matIdx);
    if (!b) {
      b = { pos: [], norm: [], idx: [] };
      this.byMat.set(matIdx, b);
    }
    return b;
  }

  addQuad(b, p0, p1, p2, p3, n) {
    const base = b.pos.length / 3;
    b.pos.push(...p0, ...p1, ...p2, ...p3);
    b.norm.push(...n, ...n, ...n, ...n);
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  addTri(b, p0, p1, p2, n) {
    const base = b.pos.length / 3;
    b.pos.push(...p0, ...p1, ...p2);
    b.norm.push(...n, ...n, ...n);
    b.idx.push(base, base + 1, base + 2);
  }

  box(cx, cy, cz, sx, sy, sz, matName) {
    const b = this._bucket(MAT[matName] ?? 0);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    // +Z front
    this.addQuad(b, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
    // -Z back
    this.addQuad(b, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
    // +X right
    this.addQuad(b, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
    // -X left
    this.addQuad(b, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
    // +Y top
    this.addQuad(b, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
    // -Y bottom
    this.addQuad(b, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
  }

  /** Axis-aligned cylinder along 'x', 'y', or 'z' with proper caps and outward normals. */
  cylinder(cx, cy, cz, rTop, rBot, h, segs, axis, matName) {
    const b = this._bucket(MAT[matName] ?? 0);
    const n = Math.max(4, segs);
    const hh = h / 2;
    const mapPt = (u, v, w) => {
      if (axis === "x") return [cx + v, cy + u, cz + w];
      if (axis === "z") return [cx + u, cy + w, cz + v];
      return [cx + u, cy + v, cz + w];
    };
    const mapN = (u, v, w) => {
      const len = Math.hypot(u, v, w) || 1;
      const nu = u / len, nv = v / len, nw = w / len;
      if (axis === "x") return [nv, nu, nw];
      if (axis === "z") return [nu, nw, nv];
      return [nu, nv, nw];
    };
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const pB0 = mapPt(c0 * rBot, -hh, s0 * rBot);
      const pB1 = mapPt(c1 * rBot, -hh, s1 * rBot);
      const pT1 = mapPt(c1 * rTop, hh, s1 * rTop);
      const pT0 = mapPt(c0 * rTop, hh, s0 * rTop);
      const cm = Math.cos((a0 + a1) / 2), sm = Math.sin((a0 + a1) / 2);
      this.addQuad(b, pB0, pB1, pT1, pT0, mapN(cm, 0, sm));
      // Top cap
      if (rTop > 1e-4) {
        this.addTri(b, mapPt(0, hh, 0), pT0, pT1, mapN(0, 1, 0));
      }
      // Bottom cap
      if (rBot > 1e-4) {
        this.addTri(b, mapPt(0, -hh, 0), pB1, pB0, mapN(0, -1, 0));
      }
    }
  }

  /** Sloped wedge / tapered prism (great for windshields, ship bows, crane booms, ramps). */
  taperBox(cx, cy, cz, sxBot, szBot, sxTop, szTop, sy, matName) {
    const b = this._bucket(MAT[matName] ?? 0);
    const hy = sy / 2;
    const b0 = [cx - sxBot / 2, cy - hy, cz + szBot / 2];
    const b1 = [cx + sxBot / 2, cy - hy, cz + szBot / 2];
    const b2 = [cx + sxBot / 2, cy - hy, cz - szBot / 2];
    const b3 = [cx - sxBot / 2, cy - hy, cz - szBot / 2];
    const t0 = [cx - sxTop / 2, cy + hy, cz + szTop / 2];
    const t1 = [cx + sxTop / 2, cy + hy, cz + szTop / 2];
    const t2 = [cx + sxTop / 2, cy + hy, cz - szTop / 2];
    const t3 = [cx - sxTop / 2, cy + hy, cz - szTop / 2];
    this.addQuad(b, b0, b1, t1, t0, [0, 0.2, 0.98]);
    this.addQuad(b, b2, b3, t3, t2, [0, 0.2, -0.98]);
    this.addQuad(b, b1, b2, t2, t1, [0.98, 0.2, 0]);
    this.addQuad(b, b3, b0, t0, t3, [-0.98, 0.2, 0]);
    this.addQuad(b, t0, t1, t2, t3, [0, 1, 0]);
    this.addQuad(b, b3, b2, b1, b0, [0, -1, 0]);
  }

  isEmpty() {
    return this.byMat.size === 0;
  }

  triangleCount() {
    let total = 0;
    for (const b of this.byMat.values()) total += b.idx.length / 3;
    return total;
  }
}

/** Represents a hierarchical articulated scene graph node inside an asset. */
class RigNode {
  constructor(name, translation = [0, 0, 0]) {
    this.name = name;
    this.translation = translation;
    this.mesh = new MeshBuilder();
    this.children = [];
  }
  child(name, translation = [0, 0, 0]) {
    const n = new RigNode(name, translation);
    this.children.push(n);
    return n;
  }
}

/** Compiles a RigNode tree + optional keyframe animations into a spec-compliant Khronos glTF 2.0 .glb Buffer. */
function compileGlb(rootNode, clips = []) {
  const nodes = [];
  const meshes = [];
  const bufferViews = [];
  const accessors = [];
  const binChunks = [];
  let byteOffset = 0;

  const pushBuffer = (typedArray, target) => {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (raw.length % 4)) % 4;
    const viewIndex = bufferViews.length;
    const view = { buffer: 0, byteOffset, byteLength: raw.length };
    if (target) view.target = target;
    bufferViews.push(view);
    binChunks.push(raw);
    if (pad > 0) binChunks.push(Buffer.alloc(pad));
    byteOffset += raw.length + pad;
    return viewIndex;
  };

  const nodeIndexByName = new Map();
  let totalTriangles = 0;
  const globalMin = [Infinity, Infinity, Infinity];
  const globalMax = [-Infinity, -Infinity, -Infinity];

  const visit = (rn, worldOffset) => {
    const idx = nodes.length;
    const nodeDef = { name: rn.name };
    if (rn.translation.some((v) => Math.abs(v) > 1e-6)) {
      nodeDef.translation = rn.translation.map((v) => Number(v.toFixed(5)));
    }
    const nextWorld = [
      worldOffset[0] + rn.translation[0],
      worldOffset[1] + rn.translation[1],
      worldOffset[2] + rn.translation[2],
    ];
    nodes.push(nodeDef);
    nodeIndexByName.set(rn.name, idx);

    if (!rn.mesh.isEmpty()) {
      const primitives = [];
      for (const [matIdx, bucket] of rn.mesh.byMat.entries()) {
        const posArr = new Float32Array(bucket.pos);
        const normArr = new Float32Array(bucket.norm);
        const useU32 = posArr.length / 3 > 65535;
        const idxArr = useU32 ? new Uint32Array(bucket.idx) : new Uint16Array(bucket.idx);
        totalTriangles += bucket.idx.length / 3;

        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < posArr.length; i += 3) {
          for (let k = 0; k < 3; k++) {
            const v = posArr[i + k];
            if (v < min[k]) min[k] = v;
            if (v > max[k]) max[k] = v;
            const wv = v + nextWorld[k];
            if (wv < globalMin[k]) globalMin[k] = wv;
            if (wv > globalMax[k]) globalMax[k] = wv;
          }
        }

        const posView = pushBuffer(posArr, 34962);
        const posAcc = accessors.length;
        accessors.push({
          bufferView: posView,
          componentType: 5126,
          count: posArr.length / 3,
          type: "VEC3",
          min: min.map((v) => Number(v.toFixed(5))),
          max: max.map((v) => Number(v.toFixed(5))),
        });

        const normView = pushBuffer(normArr, 34962);
        const normAcc = accessors.length;
        accessors.push({
          bufferView: normView,
          componentType: 5126,
          count: normArr.length / 3,
          type: "VEC3",
        });

        const idxView = pushBuffer(idxArr, 34963);
        const idxAcc = accessors.length;
        accessors.push({
          bufferView: idxView,
          componentType: useU32 ? 5125 : 5123,
          count: idxArr.length,
          type: "SCALAR",
        });

        primitives.push({
          attributes: { POSITION: posAcc, NORMAL: normAcc },
          indices: idxAcc,
          material: matIdx,
        });
      }
      const meshIdx = meshes.length;
      meshes.push({ name: `${rn.name}_mesh`, primitives });
      nodeDef.mesh = meshIdx;
    }

    if (rn.children.length > 0) {
      nodeDef.children = rn.children.map((ch) => visit(ch, nextWorld));
    }
    return idx;
  };

  visit(rootNode, [0, 0, 0]);

  const animations = [];
  for (const clip of clips) {
    const samplers = [];
    const channels = [];
    for (const track of clip.tracks) {
      const targetNode = nodeIndexByName.get(track.node);
      if (targetNode === undefined) continue;
      const times = new Float32Array(track.times);
      const tView = pushBuffer(times);
      const tAcc = accessors.length;
      accessors.push({
        bufferView: tView,
        componentType: 5126,
        count: times.length,
        type: "SCALAR",
        min: [times[0]],
        max: [times[times.length - 1]],
      });

      const vals = new Float32Array(track.values.flat());
      const vView = pushBuffer(vals);
      const vAcc = accessors.length;
      accessors.push({
        bufferView: vView,
        componentType: 5126,
        count: track.values.length,
        type: track.path === "rotation" ? "VEC4" : "VEC3",
      });

      const samplerIdx = samplers.length;
      samplers.push({ input: tAcc, output: vAcc, interpolation: "LINEAR" });
      channels.push({
        sampler: samplerIdx,
        target: { node: targetNode, path: track.path },
      });
    }
    if (channels.length > 0) {
      animations.push({ name: clip.name, samplers, channels });
    }
  }

  const binBuf = Buffer.concat(binChunks);
  const gltf = {
    asset: { version: "2.0", generator: GENERATOR_ID, copyright: LICENSE },
    scene: 0,
    scenes: [{ name: rootNode.name, nodes: [0] }],
    nodes,
    meshes,
    materials: MATERIALS.map((m) => ({
      name: m.name,
      pbrMetallicRoughness: {
        baseColorFactor: m.color,
        metallicFactor: m.metal,
        roughnessFactor: m.rough,
      },
      ...(m.blend ? { alphaMode: "BLEND" } : {}),
      ...(m.emissive ? { emissiveFactor: m.emissive } : {}),
    })),
    bufferViews,
    accessors,
    buffers: [{ byteLength: binBuf.length }],
    ...(animations.length > 0 ? { animations } : {}),
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), "utf8");
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad > 0) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.write("glTF", 0, 4, "ascii");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonHdr.writeUInt32LE(0x4e4f534a, 4); // JSON

  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(binBuf.length, 0);
  binHdr.writeUInt32LE(0x004e4942, 4); // BIN

  const glb = Buffer.concat([header, jsonHdr, jsonBuf, binHdr, binBuf]);
  const bboxM = [
    Number(Math.max(0.05, globalMax[0] - globalMin[0]).toFixed(3)),
    Number(Math.max(0.05, globalMax[1] - globalMin[1]).toFixed(3)),
    Number(Math.max(0.05, globalMax[2] - globalMin[2]).toFixed(3)),
  ];
  return { glb, triangles: totalTriangles, bboxM };
}

const qY = (rad) => [0, Math.sin(rad / 2), 0, Math.cos(rad / 2)];
const qZ = (rad) => [0, 0, Math.sin(rad / 2), Math.cos(rad / 2)];
const qX = (rad) => [Math.sin(rad / 2), 0, 0, Math.cos(rad / 2)];

const wheelSet = (m, positions, r, w, segs) => {
  for (const [x, y, z] of positions) {
    m.cylinder(x, y, z, r, r, w, segs, "x", "rubber_black");
    if (segs >= 8) m.cylinder(x + (x >= 0 ? w * 0.45 : -w * 0.45), y, z, r * 0.52, r * 0.52, 0.05, segs, "x", "steel_light");
  }
};

// ============================================================================
// 40 PROCEDURAL INDUSTRIAL ASSET FAMILIES (38 MANDATORY + 2 BONUS SHOULD)
// ============================================================================
const FAMILIES = [
  // -------------------- INDUSTRIAL (8) --------------------
  {
    id: "robot-6axis",
    displayName: "Robô Articulado 6 Eixos",
    group: "INDUSTRIAL",
    budget: "machine",
    domainTypes: ["MACHINE", "ROBOT"],
    articulated: true,
    joints: [
      { name: "base_turret", type: "revolute", axis: "Y", min: -3.0, max: 3.0 },
      { name: "shoulder_link", type: "revolute", axis: "Z", min: -1.4, max: 1.4 },
      { name: "elbow_link", type: "revolute", axis: "Z", min: -2.1, max: 1.5 },
      { name: "wrist_pitch", type: "revolute", axis: "Z", min: -2.0, max: 2.0 },
    ],
    sockets: [{ name: "grip", parentNode: "gripper_flange", localPosM: [0.22, 0, 0] }],
    clips: [
      {
        name: "pick_place_cycle",
        tracks: [
          { node: "base_turret", path: "rotation", times: [0, 1, 2, 3], values: [qY(-0.6), qY(0), qY(0.7), qY(-0.6)] },
          { node: "shoulder_link", path: "rotation", times: [0, 1, 2, 3], values: [qZ(-0.2), qZ(-0.45), qZ(-0.15), qZ(-0.2)] },
          { node: "elbow_link", path: "rotation", times: [0, 1, 2, 3], values: [qZ(0.4), qZ(0.75), qZ(0.3), qZ(0.4)] },
        ],
      },
    ],
    build(lod) {
      const segs = lod === 0 ? 14 : lod === 1 ? 8 : 5;
      const root = new RigNode("robot_6axis");
      root.mesh.box(0, 0.08, 0, 1.15, 0.16, 1.15, "steel_dark");
      root.mesh.cylinder(0, 0.34, 0, 0.42, 0.48, 0.38, segs, "y", "steel_mid");

      const turret = root.child("base_turret", [0, 0.53, 0]);
      turret.mesh.cylinder(0, 0.22, 0, 0.36, 0.38, 0.44, segs, "y", "safety_yellow");
      turret.mesh.box(-0.12, 0.3, 0, 0.45, 0.38, 0.48, "safety_yellow");

      const shoulder = turret.child("shoulder_link", [0.1, 0.42, 0]);
      shoulder.mesh.cylinder(0, 0, 0, 0.22, 0.22, 0.52, segs, "z", "steel_dark");
      shoulder.mesh.box(0, 0.52, 0, 0.26, 1.04, 0.26, "safety_yellow");
      if (lod === 0) shoulder.mesh.box(-0.16, 0.45, 0, 0.1, 0.72, 0.14, "steel_dark");

      const elbow = shoulder.child("elbow_link", [0, 1.04, 0]);
      elbow.mesh.cylinder(0, 0, 0, 0.2, 0.2, 0.44, segs, "z", "steel_dark");
      elbow.mesh.box(0.46, 0.06, 0, 0.92, 0.22, 0.22, "safety_orange");

      const wrist = elbow.child("wrist_pitch", [0.92, 0.06, 0]);
      wrist.mesh.cylinder(0, 0, 0, 0.13, 0.13, 0.28, segs, "z", "steel_mid");
      wrist.mesh.box(0.14, 0, 0, 0.24, 0.16, 0.18, "steel_dark");

      const flange = wrist.child("gripper_flange", [0.28, 0, 0]);
      flange.mesh.cylinder(0, 0, 0, 0.1, 0.1, 0.08, segs, "x", "steel_light");
      flange.mesh.box(0.12, 0.1, 0, 0.22, 0.04, 0.14, "atlas_teal");
      flange.mesh.box(0.12, -0.1, 0, 0.22, 0.04, 0.14, "atlas_teal");
      return root;
    },
  },
  {
    id: "cnc-mill",
    displayName: "Centro de Usinagem CNC Enclausurado",
    group: "INDUSTRIAL",
    budget: "machine",
    domainTypes: ["MACHINE", "CNC"],
    articulated: true,
    joints: [
      { name: "door_left", type: "prismatic", axis: "X", min: -0.65, max: 0 },
      { name: "door_right", type: "prismatic", axis: "X", min: 0, max: 0.65 },
      { name: "spindle_head", type: "prismatic", axis: "Y", min: -0.35, max: 0.25 },
    ],
    sockets: [{ name: "load", parentNode: "worktable", localPosM: [0, 0.18, 0] }],
    clips: [
      {
        name: "machining_cycle",
        tracks: [
          { node: "door_left", path: "translation", times: [0, 0.8, 2.2, 3], values: [[-0.45, 1.35, 1.12], [-0.95, 1.35, 1.12], [-0.45, 1.35, 1.12], [-0.45, 1.35, 1.12]] },
          { node: "spindle_head", path: "translation", times: [0, 1.2, 2.0, 3], values: [[0, 1.75, 0], [0, 1.4, 0], [0, 1.75, 0], [0, 1.75, 0]] },
        ],
      },
    ],
    build(lod) {
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("cnc_mill");
      root.mesh.box(0, 0.42, 0, 3.2, 0.84, 2.25, "steel_dark");
      root.mesh.box(0, 1.5, -0.95, 3.2, 1.45, 0.35, "steel_mid");
      root.mesh.box(-1.42, 1.5, 0.1, 0.36, 1.45, 2.1, "white_paint");
      root.mesh.box(1.42, 1.5, 0.1, 0.36, 1.45, 2.1, "white_paint");
      root.mesh.box(0, 2.34, 0, 3.24, 0.28, 2.28, "industrial_blue");
      // Status stacklight
      root.mesh.cylinder(1.38, 2.68, -0.75, 0.05, 0.05, 0.45, segs, "y", "steel_dark");
      root.mesh.cylinder(1.38, 2.98, -0.75, 0.08, 0.08, 0.18, segs, "y", "led_green");
      // HMI control pendant
      root.mesh.box(1.78, 1.42, 0.72, 0.42, 0.62, 0.16, "steel_dark");
      root.mesh.box(1.78, 1.52, 0.81, 0.32, 0.24, 0.02, "led_cyan");
      const table = root.child("worktable", [0, 0.96, 0]);
      table.mesh.box(0, 0, 0, 1.4, 0.16, 0.9, "steel_light");
      const spindle = root.child("spindle_head", [0, 1.75, 0]);
      spindle.mesh.box(0, 0.18, 0, 0.38, 0.42, 0.38, "steel_mid");
      spindle.mesh.cylinder(0, -0.14, 0, 0.08, 0.05, 0.28, segs, "y", "steel_light");
      const dL = root.child("door_left", [-0.45, 1.35, 1.12]);
      dL.mesh.box(0, 0, 0, 0.88, 1.16, 0.06, "glass_tinted");
      if (lod < 2) dL.mesh.box(0.38, 0, 0.05, 0.05, 0.36, 0.05, "safety_yellow");
      const dR = root.child("door_right", [0.45, 1.35, 1.12]);
      dR.mesh.box(0, 0, 0, 0.88, 1.16, 0.06, "glass_tinted");
      if (lod < 2) dR.mesh.box(-0.38, 0, 0.05, 0.05, 0.36, 0.05, "safety_yellow");
      return root;
    },
  },
  {
    id: "hydraulic-press",
    displayName: "Prensa Hidráulica Industrial",
    group: "INDUSTRIAL",
    budget: "machine",
    domainTypes: ["MACHINE", "PRESS"],
    articulated: true,
    joints: [{ name: "ram_slide", type: "prismatic", axis: "Y", min: 1.05, max: 1.75 }],
    sockets: [{ name: "load", parentNode: "bolster_bed", localPosM: [0, 0.15, 0] }],
    clips: [
      {
        name: "press_stroke",
        tracks: [
          { node: "ram_slide", path: "translation", times: [0, 0.8, 1.3, 2.2], values: [[0, 1.75, 0], [0, 1.15, 0], [0, 1.15, 0], [0, 1.75, 0]] },
        ],
      },
    ],
    build(lod) {
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("hydraulic_press");
      root.mesh.box(0, 0.36, 0, 3.0, 0.72, 2.2, "steel_dark");
      root.mesh.box(-1.18, 1.62, 0, 0.56, 1.85, 1.9, "industrial_blue");
      root.mesh.box(1.18, 1.62, 0, 0.56, 1.85, 1.9, "industrial_blue");
      root.mesh.box(0, 2.75, 0, 3.08, 0.58, 2.1, "white_paint");
      root.mesh.cylinder(-0.45, 2.25, 0, 0.22, 0.22, 0.72, segs, "y", "steel_light");
      root.mesh.cylinder(0.45, 2.25, 0, 0.22, 0.22, 0.72, segs, "y", "steel_light");
      if (lod === 0) {
        root.mesh.box(-1.52, 1.5, 0.95, 0.08, 1.2, 0.08, "safety_yellow");
        root.mesh.box(1.52, 1.5, 0.95, 0.08, 1.2, 0.08, "safety_yellow");
      }
      const bed = root.child("bolster_bed", [0, 0.84, 0]);
      bed.mesh.box(0, 0, 0, 1.72, 0.24, 1.48, "steel_mid");
      const ram = root.child("ram_slide", [0, 1.75, 0]);
      ram.mesh.box(0, 0, 0, 1.64, 0.3, 1.28, "safety_yellow");
      ram.mesh.cylinder(0, 0.36, 0, 0.16, 0.16, 0.45, segs, "y", "steel_light");
      return root;
    },
  },
  {
    id: "conveyor-straight",
    displayName: "Esteira de Roletes Reta",
    group: "INDUSTRIAL",
    budget: "modular",
    domainTypes: ["CONVEYOR"],
    articulated: true,
    joints: [{ name: "roller_drive", type: "revolute", axis: "Z", min: -6.28, max: 6.28 }],
    sockets: [
      { name: "infeed", parentNode: "conveyor_straight", localPosM: [-2.0, 0.82, 0] },
      { name: "outfeed", parentNode: "conveyor_straight", localPosM: [2.0, 0.82, 0] },
    ],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 10 : 5;
      const root = new RigNode("conveyor_straight");
      for (const s of [-1, 1]) {
        root.mesh.box(0, 0.74, s * 0.46, 4.0, 0.14, 0.08, "steel_mid");
        for (const lx of [-1.75, 0, 1.75]) {
          root.mesh.box(lx, 0.35, s * 0.42, 0.08, 0.7, 0.08, "steel_dark");
        }
      }
      const drive = root.child("roller_drive", [0, 0.76, 0]);
      const step = lod === 0 ? 0.22 : lod === 1 ? 0.44 : 0.9;
      for (let x = -1.85; x <= 1.86; x += step) {
        drive.mesh.cylinder(x, 0, 0, 0.045, 0.045, 0.82, segs, "z", "steel_light");
      }
      if (lod < 2) root.mesh.box(-1.6, 0.56, 0.58, 0.36, 0.24, 0.22, "industrial_blue");
      return root;
    },
  },
  {
    id: "conveyor-curved",
    displayName: "Esteira Curva 90°",
    group: "INDUSTRIAL",
    budget: "modular",
    domainTypes: ["CONVEYOR"],
    articulated: false,
    joints: [],
    sockets: [
      { name: "infeed", parentNode: "conveyor_curved", localPosM: [0, 0.82, 1.5] },
      { name: "outfeed", parentNode: "conveyor_curved", localPosM: [1.5, 0.82, 0] },
    ],
    clips: [],
    build(lod) {
      const root = new RigNode("conveyor_curved");
      const steps = lod === 0 ? 10 : lod === 1 ? 6 : 4;
      for (let i = 0; i <= steps; i++) {
        const ang = (i / steps) * (Math.PI / 2);
        const cx = Math.cos(ang) * 1.45;
        const cz = Math.sin(ang) * 1.45;
        root.mesh.box(cx, 0.76, cz, 0.42, 0.12, 0.42, "steel_light");
        root.mesh.box(Math.cos(ang) * 1.92, 0.78, Math.sin(ang) * 1.92, 0.16, 0.18, 0.16, "steel_mid");
        root.mesh.box(Math.cos(ang) * 0.98, 0.78, Math.sin(ang) * 0.98, 0.14, 0.18, 0.14, "steel_mid");
        if (i === 0 || i === steps || i === Math.floor(steps / 2)) {
          root.mesh.box(cx, 0.36, cz, 0.1, 0.72, 0.1, "steel_dark");
        }
      }
      return root;
    },
  },
  {
    id: "inspection-station",
    displayName: "Estação de Inspeção Óptica",
    group: "INDUSTRIAL",
    budget: "machine",
    domainTypes: ["INSPECTION", "MACHINE"],
    articulated: true,
    joints: [{ name: "scanner_head", type: "prismatic", axis: "Y", min: 1.5, max: 1.95 }],
    sockets: [{ name: "inspect", parentNode: "inspection_station", localPosM: [0, 0.82, 0] }],
    clips: [],
    build(lod) {
      const root = new RigNode("inspection_station");
      root.mesh.box(0, 0.68, 0, 2.2, 0.22, 1.0, "steel_mid");
      for (const sx of [-0.95, 0.95]) {
        root.mesh.box(sx, 0.34, 0, 0.16, 0.68, 0.85, "steel_dark");
        root.mesh.box(sx, 1.38, 0, 0.18, 1.56, 0.72, "industrial_blue");
      }
      root.mesh.box(0, 2.12, 0, 2.24, 0.32, 0.82, "white_paint");
      const scanner = root.child("scanner_head", [0, 1.88, 0]);
      scanner.mesh.box(0, 0, 0, 1.35, 0.08, 0.56, "led_cyan");
      if (lod === 0) scanner.mesh.cylinder(0, -0.09, 0, 0.12, 0.08, 0.14, 10, "y", "steel_dark");
      root.mesh.cylinder(0.96, 2.48, -0.25, 0.07, 0.07, 0.34, 8, "y", "led_green");
      return root;
    },
  },
  {
    id: "assembly-workbench",
    displayName: "Bancada de Montagem Industrial",
    group: "INDUSTRIAL",
    budget: "modular",
    domainTypes: ["WORKBENCH", "STATION"],
    articulated: false,
    joints: [],
    sockets: [{ name: "load", parentNode: "assembly_workbench", localPosM: [0, 0.92, 0] }],
    clips: [],
    build(lod) {
      const root = new RigNode("assembly_workbench");
      root.mesh.box(0, 0.88, 0, 2.1, 0.08, 0.95, "wood_pallet");
      for (const sx of [-0.96, 0.96]) {
        for (const sz of [-0.4, 0.4]) root.mesh.box(sx, 0.42, sz, 0.07, 0.84, 0.07, "steel_dark");
        root.mesh.box(sx, 1.48, -0.42, 0.07, 1.18, 0.07, "steel_mid");
      }
      root.mesh.box(0, 2.04, -0.18, 2.04, 0.08, 0.52, "white_paint");
      root.mesh.box(0, 1.98, -0.15, 1.6, 0.04, 0.18, "led_cyan");
      if (lod < 2) {
        for (let i = -2; i <= 2; i++) root.mesh.box(i * 0.34, 1.32, -0.36, 0.26, 0.16, 0.18, i % 2 === 0 ? "industrial_blue" : "safety_yellow");
      }
      return root;
    },
  },
  {
    id: "control-panel",
    displayName: "Painel CLP e Sensor Industrial",
    group: "INDUSTRIAL",
    budget: "small",
    domainTypes: ["SENSOR", "PANEL"],
    articulated: false,
    joints: [],
    sockets: [],
    clips: [],
    build(lod) {
      const root = new RigNode("control_panel");
      if (lod === 2) {
        root.mesh.box(0, 0.96, 0, 0.84, 1.8, 0.52, "steel_light");
        root.mesh.box(-0.26, 2.1, 0, 0.14, 0.36, 0.14, "led_green");
        return root;
      }
      root.mesh.box(0, 0.06, 0, 0.84, 0.12, 0.52, "steel_dark");
      root.mesh.box(0, 0.96, 0, 0.78, 1.68, 0.46, "steel_light");
      root.mesh.box(0, 1.32, 0.24, 0.48, 0.32, 0.03, "led_cyan");
      root.mesh.cylinder(0.24, 0.96, 0.25, 0.045, 0.045, 0.06, lod === 0 ? 8 : 5, "z", "led_red");
      root.mesh.cylinder(-0.26, 2.02, 0, 0.04, 0.04, 0.42, 6, "y", "steel_dark");
      root.mesh.cylinder(-0.26, 2.26, 0, 0.06, 0.06, 0.14, 6, "y", "led_green");
      return root;
    },
  },

  // -------------------- WAREHOUSE (8) --------------------
  {
    id: "pallet-rack",
    displayName: "Rack Porta-Paletes 3 Níveis",
    group: "WAREHOUSE",
    budget: "modular",
    domainTypes: ["BIN", "RACK"],
    articulated: false,
    joints: [],
    sockets: [
      { name: "slot_1", parentNode: "pallet_rack", localPosM: [0, 0.22, 0] },
      { name: "slot_2", parentNode: "pallet_rack", localPosM: [0, 1.65, 0] },
      { name: "slot_3", parentNode: "pallet_rack", localPosM: [0, 3.08, 0] },
    ],
    clips: [],
    build(lod) {
      const root = new RigNode("pallet_rack");
      const W = 2.7, D = 1.1, H = 4.6;
      for (const sx of [-W / 2, W / 2]) {
        for (const sz of [-D / 2, D / 2]) {
          root.mesh.box(sx, H / 2, sz, 0.09, H, 0.09, "industrial_blue");
          if (lod === 0) root.mesh.box(sx, 0.02, sz, 0.18, 0.04, 0.18, "safety_yellow");
        }
        if (lod < 2) {
          for (let y = 0.6; y < H; y += 1.0) root.mesh.box(sx, y, 0, 0.05, 0.05, D, "steel_mid");
        }
      }
      for (const ly of [0.16, 1.6, 3.04, 4.42]) {
        for (const sz of [-D / 2, D / 2]) root.mesh.box(0, ly, sz, W, 0.12, 0.07, "safety_orange");
        if (lod < 2) root.mesh.box(0, ly + 0.04, 0, W - 0.16, 0.03, D - 0.1, "steel_light");
      }
      return root;
    },
  },
  {
    id: "euro-pallet",
    displayName: "Palete Padrão EPAL/PBR",
    group: "WAREHOUSE",
    budget: "small",
    domainTypes: ["PALLET"],
    articulated: false,
    joints: [],
    sockets: [{ name: "load", parentNode: "euro_pallet", localPosM: [0, 0.15, 0] }],
    clips: [],
    build(lod) {
      const root = new RigNode("euro_pallet");
      if (lod === 2) {
        root.mesh.box(0, 0.075, 0, 1.2, 0.15, 1.0, "wood_pallet");
        return root;
      }
      for (const sx of [-0.52, 0, 0.52]) {
        root.mesh.box(sx, 0.02, 0, 0.14, 0.03, 1.0, "wood_pallet");
        for (const sz of [-0.42, 0, 0.42]) root.mesh.box(sx, 0.075, sz, 0.14, 0.08, 0.14, "wood_pallet");
      }
      const planks = lod === 0 ? 5 : 3;
      for (let i = 0; i < planks; i++) {
        const z = -0.42 + (i / (planks - 1)) * 0.84;
        root.mesh.box(0, 0.135, z, 1.2, 0.03, 0.14, "wood_pallet");
      }
      return root;
    },
  },
  {
    id: "shipping-box",
    displayName: "Caixa de Expedição / Volume HU",
    group: "WAREHOUSE",
    budget: "small",
    domainTypes: ["BOX", "PACKAGE", "HANDLING_UNIT"],
    articulated: false,
    joints: [],
    sockets: [{ name: "top", parentNode: "shipping_box", localPosM: [0, 0.55, 0] }],
    clips: [],
    build(lod) {
      const root = new RigNode("shipping_box");
      root.mesh.box(0, 0.275, 0, 0.6, 0.55, 0.45, "cardboard");
      if (lod < 2) {
        root.mesh.box(0, 0.553, 0, 0.605, 0.008, 0.06, "steel_light");
        root.mesh.box(0.14, 0.34, 0.228, 0.18, 0.12, 0.008, "white_paint");
      }
      return root;
    },
  },
  {
    id: "forklift-counterbalance",
    displayName: "Empilhadeira Contrabalançada",
    group: "WAREHOUSE",
    budget: "machine",
    domainTypes: ["FORKLIFT", "AGENT"],
    articulated: true,
    joints: [
      { name: "carriage_lift", type: "prismatic", axis: "Y", min: 0.08, max: 3.2 },
      { name: "wheel_fl", type: "revolute", axis: "X", min: -6.28, max: 6.28 },
    ],
    sockets: [{ name: "load", parentNode: "carriage_lift", localPosM: [0, 0.08, 1.55] }],
    clips: [
      {
        name: "lift_pallet",
        tracks: [
          { node: "carriage_lift", path: "translation", times: [0, 1.2, 2.4], values: [[0, 0.12, 1.05], [0, 2.2, 1.05], [0, 0.12, 1.05]] },
        ],
      },
    ],
    build(lod) {
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("forklift_counterbalance");
      root.mesh.box(0, 0.64, -0.15, 1.18, 0.72, 1.95, "safety_yellow");
      root.mesh.box(0, 0.68, -1.05, 1.18, 0.78, 0.42, "steel_dark");
      // Overhead ROPS safety cage
      for (const sx of [-0.52, 0.52]) {
        root.mesh.box(sx, 1.5, -0.82, 0.07, 1.1, 0.07, "steel_dark");
        root.mesh.box(sx, 1.5, 0.55, 0.07, 1.1, 0.07, "steel_dark");
      }
      root.mesh.box(0, 2.06, -0.14, 1.14, 0.07, 1.48, "steel_dark");
      root.mesh.box(0, 1.18, -0.25, 0.52, 0.42, 0.46, "rubber_black");
      root.mesh.cylinder(0.38, 2.18, -0.7, 0.06, 0.06, 0.14, segs, "y", "safety_orange");
      for (const [wName, wx, wy, wz, wr] of [
        ["wheel_fl", -0.64, 0.3, 0.58, 0.3],
        ["wheel_fr", 0.64, 0.3, 0.58, 0.3],
        ["wheel_rl", -0.58, 0.24, -0.78, 0.24],
        ["wheel_rr", 0.58, 0.24, -0.78, 0.24],
      ]) {
        const wn = root.child(wName, [wx, wy, wz]);
        wn.mesh.cylinder(0, 0, 0, wr, wr, 0.22, segs, "x", "rubber_black");
        if (segs >= 8) wn.mesh.cylinder(wx >= 0 ? 0.1 : -0.1, 0, 0, wr * 0.5, wr * 0.5, 0.04, segs, "x", "steel_light");
      }
      // Mast rails
      for (const sx of [-0.34, 0.34]) root.mesh.box(sx, 1.58, 0.96, 0.1, 2.75, 0.14, "steel_dark");
      const carriage = root.child("carriage_lift", [0, 0.12, 1.05]);
      carriage.mesh.box(0, 0.36, 0, 0.96, 0.52, 0.09, "steel_mid");
      for (const sx of [-0.28, 0.28]) carriage.mesh.box(sx, 0.04, 0.58, 0.11, 0.05, 1.16, "steel_dark");
      return root;
    },
  },
  {
    id: "amr-carrier",
    displayName: "Robô Móvel Autônomo (AMR)",
    group: "WAREHOUSE",
    budget: "machine",
    domainTypes: ["AMR", "AGENT"],
    articulated: true,
    joints: [{ name: "lift_deck", type: "prismatic", axis: "Y", min: 0.34, max: 0.52 }],
    sockets: [{ name: "load", parentNode: "lift_deck", localPosM: [0, 0.06, 0] }],
    clips: [
      {
        name: "deck_lift",
        tracks: [
          { node: "lift_deck", path: "translation", times: [0, 0.8, 1.6], values: [[0, 0.34, 0], [0, 0.5, 0], [0, 0.34, 0]] },
        ],
      },
    ],
    build(lod) {
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("amr_carrier");
      root.mesh.taperBox(0, 0.19, 0, 1.08, 1.32, 0.96, 1.18, 0.28, "white_paint");
      root.mesh.box(0, 0.12, 0, 1.12, 0.07, 1.34, "atlas_teal");
      root.mesh.cylinder(0, 0.19, 0.65, 0.09, 0.09, 0.08, segs, "y", "steel_dark");
      root.mesh.box(0, 0.25, 0.62, 0.62, 0.04, 0.04, "led_cyan");
      wheelSet(root.mesh, [[-0.5, 0.11, 0], [0.5, 0.11, 0]], 0.11, 0.08, segs);
      const deck = root.child("lift_deck", [0, 0.34, 0]);
      deck.mesh.box(0, 0, 0, 0.88, 0.06, 1.02, "steel_mid");
      return root;
    },
  },
  {
    id: "agv-tugger",
    displayName: "AGV Rebocador Industrial",
    group: "WAREHOUSE",
    budget: "machine",
    domainTypes: ["AGV", "AGENT"],
    articulated: false,
    joints: [],
    sockets: [{ name: "tow", parentNode: "agv_tugger", localPosM: [0, 0.32, -0.95] }],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 10 : 6;
      const root = new RigNode("agv_tugger");
      root.mesh.box(0, 0.36, 0, 0.95, 0.54, 1.72, "safety_orange");
      root.mesh.box(0, 0.78, 0.38, 0.86, 0.38, 0.72, "steel_dark");
      root.mesh.box(0, 0.16, 0.88, 0.96, 0.14, 0.1, "safety_yellow");
      root.mesh.box(0, 0.32, -0.92, 0.18, 0.12, 0.2, "steel_mid");
      root.mesh.cylinder(0, 1.08, 0.38, 0.06, 0.06, 0.16, segs, "y", "led_green");
      wheelSet(root.mesh, [[-0.48, 0.18, 0.52], [0.48, 0.18, 0.52], [-0.48, 0.18, -0.52], [0.48, 0.18, -0.52]], 0.18, 0.14, segs);
      return root;
    },
  },
  {
    id: "asrs-stacker-crane",
    displayName: "Transelevador AS/RS Stacker Crane",
    group: "WAREHOUSE",
    budget: "heavy",
    domainTypes: ["ASRS", "CRANE"],
    articulated: true,
    joints: [
      { name: "elevator_platform", type: "prismatic", axis: "Y", min: 0.4, max: 6.2 },
      { name: "telescopic_fork", type: "prismatic", axis: "X", min: -1.1, max: 1.1 },
    ],
    sockets: [{ name: "load", parentNode: "telescopic_fork", localPosM: [0, 0.14, 0] }],
    clips: [
      {
        name: "asrs_retrieve",
        tracks: [
          { node: "elevator_platform", path: "translation", times: [0, 1.2, 2.4, 3.2], values: [[0, 0.6, 0], [0, 4.4, 0], [0, 4.4, 0], [0, 0.6, 0]] },
          { node: "telescopic_fork", path: "translation", times: [0, 1.2, 1.8, 2.4, 3.2], values: [[0, 0.1, 0], [0, 0.1, 0], [0.95, 0.1, 0], [0, 0.1, 0], [0, 0.1, 0]] },
        ],
      },
    ],
    build(lod) {
      const root = new RigNode("asrs_stacker_crane");
      root.mesh.box(0, 0.24, 0, 1.1, 0.44, 2.8, "steel_dark");
      root.mesh.box(0, 3.85, -0.55, 0.42, 7.2, 0.48, "safety_yellow");
      root.mesh.box(0, 7.45, 0, 0.9, 0.24, 2.4, "steel_mid");
      if (lod < 2) {
        root.mesh.box(0, 0.55, 1.05, 0.78, 0.72, 0.52, "industrial_blue");
      }
      const elev = root.child("elevator_platform", [0, 0.6, 0]);
      elev.mesh.box(0, 0, 0.15, 1.05, 0.18, 1.4, "steel_mid");
      const fork = elev.child("telescopic_fork", [0, 0.1, 0]);
      fork.mesh.box(0, 0, -0.24, 1.18, 0.08, 0.2, "safety_orange");
      fork.mesh.box(0, 0, 0.24, 1.18, 0.08, 0.2, "safety_orange");
      return root;
    },
  },
  {
    id: "loading-dock",
    displayName: "Doca com Porta Seccional e Niveladora",
    group: "WAREHOUSE",
    budget: "modular",
    domainTypes: ["DOCK"],
    articulated: true,
    joints: [
      { name: "overhead_door", type: "prismatic", axis: "Y", min: 1.6, max: 4.1 },
      { name: "dock_leveler", type: "revolute", axis: "X", min: -0.18, max: 0.18 },
    ],
    sockets: [{ name: "dock_bay", parentNode: "loading_dock", localPosM: [0, 0, 1.6] }],
    clips: [
      {
        name: "door_open",
        tracks: [
          { node: "overhead_door", path: "translation", times: [0, 1.2, 2.4], values: [[0, 1.65, 0], [0, 3.9, 0], [0, 1.65, 0]] },
        ],
      },
    ],
    build(lod) {
      const root = new RigNode("loading_dock");
      root.mesh.box(0, 0.6, -0.6, 4.2, 1.2, 2.2, "concrete");
      for (const sx of [-1.75, 1.75]) {
        root.mesh.box(sx, 2.4, 0.35, 0.45, 3.6, 0.45, "steel_dark");
        root.mesh.box(sx * 0.85, 0.85, 0.6, 0.26, 0.46, 0.18, "rubber_black");
      }
      root.mesh.box(0, 4.35, 0.35, 4.0, 0.45, 0.55, "industrial_blue");
      const door = root.child("overhead_door", [0, 1.65, 0.25]);
      door.mesh.box(0, 0.9, 0, 3.0, 2.8, 0.08, "steel_light");
      if (lod === 0) {
        door.mesh.box(-0.7, 1.15, 0.05, 0.55, 0.32, 0.02, "glass_tinted");
        door.mesh.box(0.7, 1.15, 0.05, 0.55, 0.32, 0.02, "glass_tinted");
      }
      const leveler = root.child("dock_leveler", [0, 1.21, 0.45]);
      leveler.mesh.box(0, 0, 0.25, 2.1, 0.08, 0.72, "safety_yellow");
      return root;
    },
  },

  // -------------------- ROAD (5) --------------------
  {
    id: "utility-van",
    displayName: "Furgão Utilitário de Entregas",
    group: "ROAD",
    budget: "vehicle",
    domainTypes: ["VEHICLE", "VAN"],
    articulated: true,
    joints: [{ name: "rear_door_left", type: "revolute", axis: "Y", min: -2.4, max: 0 }],
    sockets: [{ name: "cargo_bay", parentNode: "utility_van", localPosM: [0, 0.55, -0.4] }],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("utility_van");
      root.mesh.box(0, 0.42, 0, 2.02, 0.28, 5.4, "steel_dark");
      root.mesh.box(0, 1.48, -0.55, 2.06, 1.88, 3.85, "white_paint");
      root.mesh.taperBox(0, 1.42, 1.92, 2.02, 1.2, 1.9, 0.92, 1.72, "white_paint");
      root.mesh.box(0, 1.66, 2.4, 1.8, 0.68, 0.08, "glass_tinted");
      root.mesh.box(0, 0.96, 2.66, 1.6, 0.38, 0.14, "steel_dark");
      wheelSet(root.mesh, [[-0.96, 0.38, 1.65], [0.96, 0.38, 1.65], [-0.96, 0.38, -1.65], [0.96, 0.38, -1.65]], 0.38, 0.26, segs);
      const door = root.child("rear_door_left", [-0.98, 1.48, -2.48]);
      door.mesh.box(0.48, 0, 0, 0.96, 1.76, 0.06, "steel_light");
      return root;
    },
  },
  {
    id: "rigid-truck",
    displayName: "Caminhão Rígido Baú",
    group: "ROAD",
    budget: "vehicle",
    domainTypes: ["VEHICLE", "TRUCK"],
    articulated: true,
    joints: [{ name: "rear_rollup", type: "prismatic", axis: "Y", min: 0, max: 2.1 }],
    sockets: [{ name: "cargo_bay", parentNode: "rigid_truck", localPosM: [0, 1.05, -0.95] }],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("rigid_truck");
      root.mesh.box(0, 0.86, -0.1, 2.25, 0.36, 7.8, "steel_dark");
      // Cab
      root.mesh.box(0, 2.05, 2.85, 2.42, 2.05, 2.1, "safety_orange");
      root.mesh.box(0, 2.38, 3.88, 2.2, 0.78, 0.08, "glass_tinted");
      root.mesh.box(0, 1.38, 3.92, 1.85, 0.48, 0.08, "steel_dark");
      // Cargo box
      root.mesh.box(0, 2.48, -1.05, 2.48, 2.65, 5.6, "white_paint");
      root.mesh.box(0, 2.48, -1.05, 2.51, 0.24, 5.4, "atlas_teal");
      wheelSet(root.mesh, [[-1.12, 0.52, 2.75], [1.12, 0.52, 2.75], [-1.12, 0.52, -2.35], [1.12, 0.52, -2.35]], 0.52, 0.32, segs);
      const rollup = root.child("rear_rollup", [0, 2.45, -3.86]);
      rollup.mesh.box(0, 0, 0, 2.28, 2.45, 0.06, "steel_light");
      return root;
    },
  },
  {
    id: "tractor-unit",
    displayName: "Cavalo Mecânico 6×4",
    group: "ROAD",
    budget: "vehicle",
    domainTypes: ["VEHICLE", "TRACTOR"],
    articulated: false,
    joints: [],
    sockets: [{ name: "fifth_wheel", parentNode: "tractor_unit", localPosM: [0, 1.22, -1.75] }],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("tractor_unit");
      root.mesh.box(0, 0.88, -0.2, 2.1, 0.38, 6.2, "steel_dark");
      root.mesh.box(0, 2.15, 1.45, 2.48, 2.2, 2.75, "industrial_blue");
      root.mesh.taperBox(0, 3.48, 1.25, 2.42, 2.2, 2.2, 0.9, 0.62, "white_paint");
      root.mesh.box(0, 2.45, 2.84, 2.24, 0.82, 0.08, "glass_tinted");
      root.mesh.cylinder(0, 1.18, -1.75, 0.52, 0.52, 0.14, segs, "y", "steel_mid");
      if (lod < 2) {
        root.mesh.cylinder(-1.26, 2.2, 0.15, 0.07, 0.07, 2.2, segs, "y", "steel_light");
        root.mesh.cylinder(1.26, 2.2, 0.15, 0.07, 0.07, 2.2, segs, "y", "steel_light");
      }
      wheelSet(root.mesh, [
        [-1.16, 0.52, 1.9], [1.16, 0.52, 1.9],
        [-1.16, 0.52, -1.25], [1.16, 0.52, -1.25],
        [-1.16, 0.52, -2.5], [1.16, 0.52, -2.5],
      ], 0.52, 0.34, segs);
      return root;
    },
  },
  {
    id: "semi-trailer",
    displayName: "Semirreboque Carga Seca 13,6 m",
    group: "ROAD",
    budget: "vehicle",
    domainTypes: ["TRAILER", "VEHICLE"],
    articulated: true,
    joints: [{ name: "rear_doors", type: "revolute", axis: "Y", min: -2.5, max: 0 }],
    sockets: [
      { name: "kingpin", parentNode: "semi_trailer", localPosM: [0, 1.18, 5.2] },
      { name: "cargo_bay", parentNode: "semi_trailer", localPosM: [0, 1.3, 0] },
    ],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("semi_trailer");
      root.mesh.box(0, 1.18, 0, 2.46, 0.28, 13.5, "steel_dark");
      root.mesh.box(0, 2.68, 0, 2.52, 2.75, 13.6, "white_paint");
      root.mesh.box(0, 2.7, 0, 2.56, 0.28, 13.0, "industrial_blue");
      // Landing gear legs
      for (const sx of [-0.88, 0.88]) root.mesh.box(sx, 0.62, 3.6, 0.16, 1.0, 0.16, "steel_mid");
      wheelSet(root.mesh, [
        [-1.16, 0.52, -3.5], [1.16, 0.52, -3.5],
        [-1.16, 0.52, -4.8], [1.16, 0.52, -4.8],
        [-1.16, 0.52, -6.1], [1.16, 0.52, -6.1],
      ], 0.52, 0.34, segs);
      const doors = root.child("rear_doors", [-1.22, 2.68, -6.82]);
      doors.mesh.box(1.22, 0, 0, 2.42, 2.62, 0.08, "steel_light");
      return root;
    },
  },
  {
    id: "road-signal",
    displayName: "Semáforo e Sinalização Viária",
    group: "ROAD",
    budget: "small",
    domainTypes: ["SIGNAL", "TRAFFIC_LIGHT"],
    articulated: false,
    joints: [],
    sockets: [],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 8 : 5;
      const root = new RigNode("road_signal");
      if (lod === 2) {
        root.mesh.box(0, 2.4, 0, 0.22, 4.8, 0.22, "steel_mid");
        root.mesh.box(0.85, 4.7, 0, 1.85, 0.16, 0.16, "steel_mid");
        root.mesh.box(1.55, 4.35, 0.06, 0.38, 0.96, 0.28, "steel_dark");
        root.mesh.box(1.55, 4.35, 0.22, 0.2, 0.72, 0.04, "led_green");
        return root;
      }
      root.mesh.box(0, 0.18, 0, 0.65, 0.36, 0.65, "concrete");
      root.mesh.cylinder(0, 2.6, 0, 0.1, 0.12, 4.8, segs, "y", "steel_mid");
      root.mesh.box(0.85, 4.7, 0, 1.85, 0.14, 0.14, "steel_mid");
      root.mesh.box(1.55, 4.35, 0.06, 0.36, 0.96, 0.26, "steel_dark");
      root.mesh.cylinder(1.55, 4.65, 0.2, 0.1, 0.1, 0.06, segs, "z", "led_red");
      root.mesh.cylinder(1.55, 4.35, 0.2, 0.1, 0.1, 0.06, segs, "z", "safety_yellow");
      root.mesh.cylinder(1.55, 4.05, 0.2, 0.1, 0.1, 0.06, segs, "z", "led_green");
      return root;
    },
  },

  // -------------------- PORT (5) --------------------
  {
    id: "iso-container",
    displayName: "Contêiner ISO 20' / 40'",
    group: "PORT",
    budget: "modular",
    domainTypes: ["CONTAINER"],
    articulated: false,
    joints: [],
    sockets: [
      { name: "twistlock_top", parentNode: "iso_container", localPosM: [0, 2.59, 0] },
      { name: "twistlock_bottom", parentNode: "iso_container", localPosM: [0, 0, 0] },
    ],
    clips: [],
    build(lod) {
      const root = new RigNode("iso_container");
      const L = 6.058, H = 2.591, W = 2.438;
      root.mesh.box(0, H / 2, 0, L - 0.12, H - 0.12, W - 0.1, "atlas_teal");
      // Corner frame beams & castings
      for (const sx of [-L / 2 + 0.08, L / 2 - 0.08]) {
        for (const sz of [-W / 2 + 0.08, W / 2 - 0.08]) {
          root.mesh.box(sx, H / 2, sz, 0.16, H, 0.16, "steel_dark");
        }
      }
      root.mesh.box(0, H - 0.08, 0, L, 0.16, W, "atlas_teal");
      root.mesh.box(0, 0.08, 0, L, 0.16, W, "steel_dark");
      if (lod === 0) {
        for (let x = -2.6; x <= 2.6; x += 0.42) {
          root.mesh.box(x, H / 2, W / 2, 0.14, H - 0.34, 0.06, "atlas_teal");
          root.mesh.box(x, H / 2, -W / 2, 0.14, H - 0.34, 0.06, "atlas_teal");
        }
        for (const sz of [-0.55, 0.55]) root.mesh.box(L / 2 + 0.02, H / 2, sz, 0.04, H - 0.35, 0.06, "steel_light");
      }
      return root;
    },
  },
  {
    id: "container-vessel",
    displayName: "Navio Porta-Contêineres",
    group: "PORT",
    budget: "heavy",
    domainTypes: ["VESSEL"],
    articulated: false,
    joints: [],
    sockets: [
      { name: "deck_bay_1", parentNode: "container_vessel", localPosM: [-8, 5.2, 0] },
      { name: "deck_bay_2", parentNode: "container_vessel", localPosM: [0, 5.2, 0] },
      { name: "deck_bay_3", parentNode: "container_vessel", localPosM: [8, 5.2, 0] },
    ],
    clips: [],
    build(lod) {
      const root = new RigNode("container_vessel");
      const L = 44, W = 11.5;
      root.mesh.box(-2, 2.8, 0, L * 0.84, 4.4, W, "hull_navy");
      root.mesh.box(-2, 0.7, 0, L * 0.84, 1.4, W + 0.12, "chassis_red");
      // Tapered bow
      root.mesh.taperBox(L * 0.41, 2.8, 0, 8.5, W, 3.2, 2.2, 4.4, "hull_navy");
      root.mesh.box(-2, 5.1, 0, L * 0.84, 0.28, W + 0.2, "steel_light");
      // Superstructure & bridge at stern
      root.mesh.box(-17.5, 8.2, 0, 6.2, 6.0, W * 0.82, "white_paint");
      root.mesh.box(-17.5, 11.8, 0, 5.6, 1.4, W * 1.06, "white_paint");
      root.mesh.box(-14.65, 11.8, 0, 0.2, 0.9, W * 0.95, "glass_tinted");
      root.mesh.box(-19.5, 13.6, 0, 2.2, 3.0, 2.4, "safety_orange");
      if (lod < 2) {
        root.mesh.cylinder(-17.5, 14.4, 0, 0.2, 0.26, 3.8, 8, "y", "white_paint");
        root.mesh.box(-17.5, 15.6, 0, 0.25, 0.25, 3.6, "white_paint");
      }
      return root;
    },
  },
  {
    id: "sts-quay-crane",
    displayName: "Guindaste Portuário STS",
    group: "PORT",
    budget: "heavy",
    domainTypes: ["CRANE", "STS"],
    articulated: true,
    joints: [
      { name: "trolley_car", type: "prismatic", axis: "Z", min: -16, max: 6 },
      { name: "spreader_beam", type: "prismatic", axis: "Y", min: -11, max: -1.5 },
    ],
    sockets: [{ name: "grip", parentNode: "spreader_beam", localPosM: [0, -0.35, 0] }],
    clips: [
      {
        name: "sts_cycle",
        tracks: [
          { node: "trolley_car", path: "translation", times: [0, 1.5, 3.0, 4.5], values: [[0, 13.8, -11], [0, 13.8, 3.5], [0, 13.8, 3.5], [0, 13.8, -11]] },
          { node: "spreader_beam", path: "translation", times: [0, 0.7, 1.5, 2.3, 3.0, 4.5], values: [[0, -8.0, 0], [0, -2.5, 0], [0, -2.5, 0], [0, -9.2, 0], [0, -2.5, 0], [0, -8.0, 0]] },
        ],
      },
    ],
    build(lod) {
      const root = new RigNode("sts_quay_crane");
      for (const sx of [-4.2, 4.2]) {
        for (const sz of [-3.6, 3.6]) {
          root.mesh.box(sx, 7.2, sz, 0.78, 14.4, 0.78, "safety_orange");
          root.mesh.box(sx, 0.72, sz, 2.2, 1.44, 1.35, "steel_dark");
        }
        root.mesh.box(sx, 8.2, 0, 0.65, 0.72, 7.8, "safety_orange");
        root.mesh.box(sx, 14.6, -5.5, 0.72, 1.15, 28.0, "safety_orange");
        root.mesh.box(sx, 18.6, 0, 0.58, 7.6, 0.62, "safety_orange");
      }
      root.mesh.box(0, 14.6, 0, 9.2, 1.1, 7.8, "safety_orange");
      root.mesh.box(0, 22.4, 0, 9.0, 0.65, 0.75, "white_paint");
      root.mesh.box(0, 16.4, 4.2, 5.2, 2.4, 4.6, "white_paint");
      if (lod < 2) {
        root.mesh.box(0, 14.6, -18.5, 9.2, 0.75, 0.75, "safety_yellow");
      }
      const trolley = root.child("trolley_car", [0, 13.8, -11]);
      trolley.mesh.box(0, 0, 0, 3.8, 0.95, 2.8, "steel_dark");
      trolley.mesh.box(0, -0.85, 0, 2.2, 1.1, 1.8, "glass_tinted");
      const spreader = trolley.child("spreader_beam", [0, -6.5, 0]);
      spreader.mesh.box(0, 0, 0, 6.2, 0.55, 2.5, "safety_yellow");
      for (const sx of [-2.4, 2.4]) spreader.mesh.box(sx, 3.1, 0, 0.1, 6.2, 0.1, "steel_light");
      return root;
    },
  },
  {
    id: "rtg-yard-crane",
    displayName: "Pórtico RTG de Pátio",
    group: "PORT",
    budget: "heavy",
    domainTypes: ["CRANE", "RTG"],
    articulated: true,
    joints: [
      { name: "rtg_trolley", type: "prismatic", axis: "X", min: -5.5, max: 5.5 },
      { name: "rtg_spreader", type: "prismatic", axis: "Y", min: -8.5, max: -1.5 },
    ],
    sockets: [{ name: "grip", parentNode: "rtg_spreader", localPosM: [0, -0.35, 0] }],
    clips: [
      {
        name: "rtg_stack",
        tracks: [
          { node: "rtg_trolley", path: "translation", times: [0, 1.5, 3.0], values: [[-4.0, 11.2, 0], [4.0, 11.2, 0], [-4.0, 11.2, 0]] },
        ],
      },
    ],
    build(lod) {
      const segs = lod === 0 ? 10 : 6;
      const root = new RigNode("rtg_yard_crane");
      for (const sx of [-7.2, 7.2]) {
        root.mesh.box(sx, 1.1, 0, 1.4, 1.2, 7.6, "steel_dark");
        for (const sz of [-2.8, 2.8]) {
          root.mesh.box(sx, 6.6, sz, 0.65, 10.6, 0.65, "safety_yellow");
          root.mesh.cylinder(sx, 0.72, sz, 0.72, 0.72, 0.48, segs, "x", "rubber_black");
        }
      }
      root.mesh.box(0, 12.1, -2.8, 15.6, 0.95, 0.72, "safety_yellow");
      root.mesh.box(0, 12.1, 2.8, 15.6, 0.95, 0.72, "safety_yellow");
      root.mesh.box(-7.2, 2.4, 0, 1.6, 1.4, 3.2, "industrial_blue");
      const trolley = root.child("rtg_trolley", [0, 11.2, 0]);
      trolley.mesh.box(0, 0, 0, 3.0, 0.85, 6.2, "steel_mid");
      const spreader = trolley.child("rtg_spreader", [0, -5.0, 0]);
      spreader.mesh.box(0, 0, 0, 2.5, 0.5, 6.1, "safety_orange");
      return root;
    },
  },
  {
    id: "terminal-tractor",
    displayName: "Terminal Tractor Portuário",
    group: "PORT",
    budget: "vehicle",
    domainTypes: ["VEHICLE", "TRACTOR"],
    articulated: false,
    joints: [],
    sockets: [{ name: "tow", parentNode: "terminal_tractor", localPosM: [0, 1.15, -1.6] }],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 10 : 6;
      const root = new RigNode("terminal_tractor");
      root.mesh.box(0, 0.72, 0, 2.25, 0.42, 4.9, "steel_dark");
      // Offset one-man terminal cab
      root.mesh.box(-0.32, 1.98, 1.25, 1.55, 2.05, 1.75, "white_paint");
      root.mesh.box(-0.32, 2.32, 2.14, 1.38, 0.76, 0.08, "glass_tinted");
      root.mesh.box(0.55, 1.35, 1.25, 0.85, 0.82, 1.5, "safety_yellow");
      root.mesh.cylinder(0, 1.12, -1.45, 0.48, 0.48, 0.16, segs, "y", "safety_orange");
      wheelSet(root.mesh, [[-1.08, 0.48, 1.45], [1.08, 0.48, 1.45], [-1.08, 0.48, -1.45], [1.08, 0.48, -1.45]], 0.48, 0.34, segs);
      return root;
    },
  },

  // -------------------- RAIL (4) --------------------
  {
    id: "rail-locomotive",
    displayName: "Locomotiva Diesel-Elétrica de Carga",
    group: "RAIL",
    budget: "vehicle",
    domainTypes: ["TRAIN", "LOCOMOTIVE"],
    articulated: true,
    joints: [
      { name: "bogie_front", type: "revolute", axis: "Y", min: -0.35, max: 0.35 },
      { name: "bogie_rear", type: "revolute", axis: "Y", min: -0.35, max: 0.35 },
    ],
    sockets: [
      { name: "coupler_front", parentNode: "rail_locomotive", localPosM: [0, 0.88, 7.6] },
      { name: "coupler_rear", parentNode: "rail_locomotive", localPosM: [0, 0.88, -7.6] },
    ],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("rail_locomotive");
      root.mesh.box(0, 1.15, 0, 3.05, 0.45, 14.8, "steel_dark");
      root.mesh.box(0, 2.55, -1.5, 2.45, 2.35, 10.6, "industrial_blue");
      root.mesh.box(0, 2.85, 4.9, 2.95, 2.65, 2.85, "safety_orange");
      root.mesh.box(0, 3.25, 6.34, 2.5, 0.82, 0.08, "glass_tinted");
      root.mesh.box(0, 2.25, 6.7, 2.4, 1.15, 0.95, "safety_orange");
      root.mesh.box(0, 0.88, 7.55, 0.45, 0.36, 0.45, "steel_mid");
      root.mesh.box(0, 0.88, -7.55, 0.45, 0.36, 0.45, "steel_mid");
      root.mesh.box(0, 3.88, 6.32, 0.52, 0.24, 0.1, "led_cyan");
      for (const [name, zOff] of [["bogie_front", 4.4], ["bogie_rear", -4.4]]) {
        const bogie = root.child(name, [0, 0.55, zOff]);
        bogie.mesh.box(0, 0.12, 0, 2.3, 0.42, 3.6, "steel_dark");
        wheelSet(bogie.mesh, [
          [-0.85, -0.08, -1.2], [0.85, -0.08, -1.2],
          [-0.85, -0.08, 0], [0.85, -0.08, 0],
          [-0.85, -0.08, 1.2], [0.85, -0.08, 1.2],
        ], 0.46, 0.16, segs);
      }
      return root;
    },
  },
  {
    id: "rail-flatcar",
    displayName: "Vagão Plataforma Intermodal",
    group: "RAIL",
    budget: "vehicle",
    domainTypes: ["WAGON", "RAIL_WAGON"],
    articulated: true,
    joints: [
      { name: "bogie_front", type: "revolute", axis: "Y", min: -0.35, max: 0.35 },
      { name: "bogie_rear", type: "revolute", axis: "Y", min: -0.35, max: 0.35 },
    ],
    sockets: [
      { name: "coupler_front", parentNode: "rail_flatcar", localPosM: [0, 0.88, 7.1] },
      { name: "coupler_rear", parentNode: "rail_flatcar", localPosM: [0, 0.88, -7.1] },
      { name: "load", parentNode: "rail_flatcar", localPosM: [0, 1.24, 0] },
    ],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 10 : 5;
      const root = new RigNode("rail_flatcar");
      root.mesh.box(0, 1.08, 0, 2.65, 0.32, 13.6, "chassis_red");
      root.mesh.box(0, 1.22, 0, 1.15, 0.12, 13.4, "steel_dark");
      for (const sz of [-6.0, 0, 6.0]) root.mesh.box(0, 1.28, sz, 2.68, 0.14, 0.28, "safety_yellow");
      root.mesh.box(0, 0.88, 7.05, 0.4, 0.3, 0.42, "steel_mid");
      root.mesh.box(0, 0.88, -7.05, 0.4, 0.3, 0.42, "steel_mid");
      for (const [name, zOff] of [["bogie_front", 4.6], ["bogie_rear", -4.6]]) {
        const bogie = root.child(name, [0, 0.52, zOff]);
        bogie.mesh.box(0, 0.1, 0, 2.2, 0.36, 2.4, "steel_dark");
        wheelSet(bogie.mesh, [[-0.85, -0.06, -0.8], [0.85, -0.06, -0.8], [-0.85, -0.06, 0.8], [0.85, -0.06, 0.8]], 0.44, 0.15, segs);
      }
      return root;
    },
  },
  {
    id: "rail-track-switch",
    displayName: "Trilho Ferroviário com AMV (Desvio)",
    group: "RAIL",
    budget: "modular",
    domainTypes: ["TRACK", "SWITCH"],
    articulated: true,
    joints: [{ name: "switch_blade", type: "revolute", axis: "Y", min: 0, max: 0.18 }],
    sockets: [
      { name: "track_in", parentNode: "rail_track_switch", localPosM: [0, 0.22, -6] },
      { name: "track_main", parentNode: "rail_track_switch", localPosM: [0, 0.22, 6] },
      { name: "track_diverge", parentNode: "rail_track_switch", localPosM: [2.2, 0.22, 6] },
    ],
    clips: [],
    build(lod) {
      const root = new RigNode("rail_track_switch");
      root.mesh.box(0.4, 0.06, 0, 4.4, 0.12, 12.0, "concrete");
      const tieStep = lod === 0 ? 0.75 : 1.5;
      for (let z = -5.6; z <= 5.6; z += tieStep) {
        root.mesh.box(0.2, 0.14, z, 2.8, 0.1, 0.24, "steel_dark");
      }
      for (const sx of [-0.75, 0.75]) root.mesh.box(sx, 0.24, 0, 0.1, 0.14, 12.0, "steel_light");
      const blade = root.child("switch_blade", [0.75, 0.24, -2.5]);
      blade.mesh.box(0.65, 0, 4.2, 0.1, 0.14, 8.4, "safety_yellow");
      root.mesh.box(2.1, 0.28, -2.5, 0.55, 0.42, 0.65, "safety_orange");
      return root;
    },
  },
  {
    id: "rail-signal",
    displayName: "Sinal Ferroviário de Bloco",
    group: "RAIL",
    budget: "small",
    domainTypes: ["RAIL_SIGNAL"],
    articulated: false,
    joints: [],
    sockets: [],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 8 : 5;
      const root = new RigNode("rail_signal");
      if (lod === 2) {
        root.mesh.box(0, 0.42, 0, 0.82, 0.84, 0.72, "steel_mid");
        root.mesh.box(0, 2.9, 0, 0.2, 4.4, 0.2, "steel_light");
        root.mesh.box(0, 4.65, 0.14, 0.46, 1.25, 0.28, "steel_dark");
        root.mesh.box(0, 4.65, 0.3, 0.24, 0.9, 0.04, "led_green");
        return root;
      }
      root.mesh.box(0, 0.42, 0, 0.82, 0.84, 0.72, "steel_mid");
      root.mesh.cylinder(0, 2.9, 0, 0.09, 0.11, 4.4, segs, "y", "steel_light");
      root.mesh.box(0, 4.65, 0.14, 0.46, 1.25, 0.28, "steel_dark");
      root.mesh.cylinder(0, 5.0, 0.3, 0.12, 0.12, 0.08, segs, "z", "led_red");
      root.mesh.cylinder(0, 4.65, 0.3, 0.12, 0.12, 0.08, segs, "z", "safety_yellow");
      root.mesh.cylinder(0, 4.3, 0.3, 0.12, 0.12, 0.08, segs, "z", "led_green");
      return root;
    },
  },

  // -------------------- DATACENTER (5) --------------------
  {
    id: "dc-rack-42u",
    displayName: "Rack de Data Center 42U",
    group: "DATACENTER",
    budget: "building",
    domainTypes: ["DC_RACK"],
    articulated: true,
    joints: [{ name: "front_door", type: "revolute", axis: "Y", min: -2.1, max: 0 }],
    sockets: [{ name: "u01", parentNode: "dc_rack_42u", localPosM: [0, 0.14, 0] }],
    clips: [
      {
        name: "rack_door_open",
        tracks: [
          { node: "front_door", path: "rotation", times: [0, 1.0, 2.0], values: [qY(0), qY(-1.8), qY(0)] },
        ],
      },
    ],
    build(lod) {
      const root = new RigNode("dc_rack_42u");
      const W = 0.62, H = 2.1, D = 1.05;
      root.mesh.box(0, 0.05, 0, W, 0.1, D, "steel_dark");
      root.mesh.box(0, H - 0.04, 0, W, 0.08, D, "steel_dark");
      for (const sx of [-W / 2 + 0.03, W / 2 - 0.03]) {
        for (const sz of [-D / 2 + 0.03, D / 2 - 0.03]) root.mesh.box(sx, H / 2, sz, 0.06, H, 0.06, "steel_dark");
      }
      root.mesh.box(0, H / 2, -D / 2 + 0.02, W - 0.06, H - 0.14, 0.03, "steel_mid");
      if (lod < 2) {
        root.mesh.box(-W / 2 + 0.07, H / 2, -0.35, 0.04, H - 0.2, 0.06, "safety_orange");
        root.mesh.box(W / 2 - 0.07, H / 2, -0.35, 0.04, H - 0.2, 0.06, "industrial_blue");
      }
      const door = root.child("front_door", [-W / 2, H / 2, D / 2]);
      door.mesh.box(W / 2, 0, 0, W, H - 0.08, 0.03, "glass_tinted");
      door.mesh.box(W / 2, H / 2 - 0.08, 0.02, W * 0.7, 0.04, 0.02, "led_cyan");
      return root;
    },
  },
  {
    id: "dc-server-2u",
    displayName: "Servidor Rackmount 2U",
    group: "DATACENTER",
    budget: "small",
    domainTypes: ["DC_SERVER"],
    articulated: false,
    joints: [],
    sockets: [],
    clips: [],
    build(lod) {
      const root = new RigNode("dc_server_2u");
      root.mesh.box(0, 0.044, 0, 0.482, 0.088, 0.74, "steel_mid");
      root.mesh.box(0, 0.044, 0.375, 0.482, 0.086, 0.015, "steel_dark");
      if (lod < 2) {
        for (let i = -3; i <= 2; i++) root.mesh.box(i * 0.065, 0.044, 0.384, 0.052, 0.064, 0.008, "steel_light");
        root.mesh.box(0.205, 0.06, 0.386, 0.022, 0.014, 0.01, "led_green");
        root.mesh.box(0.205, 0.03, 0.386, 0.022, 0.014, 0.01, "led_cyan");
      }
      return root;
    },
  },
  {
    id: "dc-network-switch",
    displayName: "Switch Top-of-Rack 1U",
    group: "DATACENTER",
    budget: "small",
    domainTypes: ["DC_SWITCH"],
    articulated: false,
    joints: [],
    sockets: [],
    clips: [],
    build(lod) {
      const root = new RigNode("dc_network_switch");
      root.mesh.box(0, 0.022, 0, 0.482, 0.044, 0.46, "industrial_blue");
      root.mesh.box(0, 0.022, 0.235, 0.46, 0.036, 0.01, "steel_dark");
      if (lod < 2) {
        root.mesh.box(-0.08, 0.022, 0.242, 0.26, 0.02, 0.008, "steel_light");
        root.mesh.box(0.16, 0.022, 0.242, 0.06, 0.014, 0.008, "led_green");
      }
      return root;
    },
  },
  {
    id: "dc-ups-unit",
    displayName: "Unidade UPS Modular",
    group: "DATACENTER",
    budget: "modular",
    domainTypes: ["DC_UPS"],
    articulated: false,
    joints: [],
    sockets: [],
    clips: [],
    build(lod) {
      const root = new RigNode("dc_ups_unit");
      root.mesh.box(0, 0.98, 0, 0.85, 1.96, 0.95, "steel_dark");
      root.mesh.box(0, 1.56, 0.48, 0.42, 0.26, 0.03, "led_cyan");
      root.mesh.box(0, 1.84, 0.48, 0.72, 0.05, 0.03, "safety_yellow");
      if (lod < 2) {
        for (let y = 0.28; y <= 1.15; y += 0.22) root.mesh.box(0, y, 0.48, 0.68, 0.14, 0.02, "steel_mid");
      }
      return root;
    },
  },
  {
    id: "dc-crac-cooling",
    displayName: "Unidade de Refrigeração CRAC",
    group: "DATACENTER",
    budget: "modular",
    domainTypes: ["DC_COOLING"],
    articulated: false,
    joints: [],
    sockets: [],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 10 : 5;
      const root = new RigNode("dc_crac_cooling");
      root.mesh.box(0, 1.12, 0, 1.65, 2.24, 0.95, "white_paint");
      root.mesh.box(0, 1.12, 0.48, 1.38, 1.72, 0.04, "steel_mid");
      root.mesh.box(0, 2.36, 0, 1.55, 0.28, 0.88, "atlas_teal");
      root.mesh.cylinder(-0.55, 2.65, -0.2, 0.08, 0.08, 0.55, segs, "y", "copper_pipe");
      root.mesh.cylinder(0.55, 2.65, -0.2, 0.08, 0.08, 0.55, segs, "y", "industrial_blue");
      return root;
    },
  },

  // -------------------- ENVIRONMENT (3) --------------------
  {
    id: "industrial-hall",
    displayName: "Galpão Industrial Modular",
    group: "ENVIRONMENT",
    budget: "building",
    domainTypes: ["BUILDING", "HALL"],
    articulated: false,
    joints: [],
    sockets: [],
    clips: [],
    build(lod) {
      const root = new RigNode("industrial_hall");
      const W = 24, D = 16, H = 8.5;
      root.mesh.box(0, 0.12, 0, W, 0.24, D, "concrete");
      for (const sx of [-W / 2 + 0.25, W / 2 - 0.25]) {
        for (let z = -D / 2 + 0.5; z <= D / 2; z += 4.5) root.mesh.box(sx, H / 2, z, 0.38, H, 0.38, "steel_dark");
        root.mesh.box(sx, H * 0.46, 0, 0.18, H * 0.88, D, "steel_light");
      }
      root.mesh.box(0, H * 0.46, -D / 2 + 0.15, W, H * 0.88, 0.2, "steel_light");
      root.mesh.taperBox(0, H + 0.9, 0, W + 0.8, D + 0.6, 2.4, D + 0.6, 1.8, "steel_mid");
      if (lod < 2) root.mesh.box(0, H + 1.82, 0, 2.2, 0.12, D - 1.2, "glass_tinted");
      return root;
    },
  },
  {
    id: "office-building",
    displayName: "Edifício Administrativo / Torre",
    group: "ENVIRONMENT",
    budget: "building",
    domainTypes: ["BUILDING", "OFFICE"],
    articulated: false,
    joints: [],
    sockets: [],
    clips: [],
    build(lod) {
      const root = new RigNode("office_building");
      root.mesh.box(0, 0.35, 0, 14.5, 0.7, 10.5, "concrete");
      root.mesh.box(0, 5.4, 0, 13.6, 9.5, 9.6, "steel_light");
      for (const fy of [2.4, 5.2, 8.0]) {
        root.mesh.box(0, fy, 0, 13.78, 1.55, 9.78, "glass_tinted");
      }
      root.mesh.box(0, 10.35, 0, 13.9, 0.42, 9.9, "steel_dark");
      if (lod < 2) {
        root.mesh.box(-3.2, 11.0, 0, 2.8, 0.9, 2.2, "steel_mid");
        root.mesh.box(0, 1.8, 5.3, 4.4, 0.2, 1.4, "atlas_teal");
      }
      return root;
    },
  },
  {
    id: "modular-road",
    displayName: "Via Rodoviária e Calçada Modular",
    group: "ENVIRONMENT",
    budget: "modular",
    domainTypes: ["ROAD", "INFRA"],
    articulated: false,
    joints: [],
    sockets: [
      { name: "lane_in", parentNode: "modular_road", localPosM: [0, 0.12, -10] },
      { name: "lane_out", parentNode: "modular_road", localPosM: [0, 0.12, 10] },
    ],
    clips: [],
    build(lod) {
      const root = new RigNode("modular_road");
      root.mesh.box(0, 0.05, 0, 9.0, 0.1, 20.0, "asphalt");
      for (const sx of [-5.25, 5.25]) root.mesh.box(sx, 0.14, 0, 1.5, 0.24, 20.0, "concrete");
      for (let z = -8.5; z <= 8.5; z += 3.4) root.mesh.box(0, 0.106, z, 0.16, 0.015, 1.8, "safety_yellow");
      if (lod < 2) {
        root.mesh.cylinder(5.1, 3.2, 0, 0.09, 0.12, 6.2, 6, "y", "steel_mid");
        root.mesh.box(4.2, 6.2, 0, 1.8, 0.12, 0.18, "steel_light");
        root.mesh.box(3.45, 6.1, 0, 0.45, 0.08, 0.24, "led_cyan");
      }
      return root;
    },
  },

  // -------------------- BONUS SHOULD FAMILIES (+2 => 40 TOTAL) --------------------
  {
    id: "amr-charger",
    displayName: "Estação de Recarga AMR",
    group: "WAREHOUSE",
    budget: "small",
    domainTypes: ["CHARGER"],
    articulated: false,
    joints: [],
    sockets: [{ name: "dock", parentNode: "amr_charger", localPosM: [0, 0, 0.65] }],
    clips: [],
    build() {
      const root = new RigNode("amr_charger");
      root.mesh.box(0, 0.04, 0.25, 1.0, 0.08, 0.9, "steel_dark");
      root.mesh.box(0, 0.48, -0.25, 0.84, 0.92, 0.34, "white_paint");
      root.mesh.box(0, 0.72, -0.07, 0.56, 0.12, 0.03, "led_green");
      root.mesh.box(0, 0.22, -0.05, 0.36, 0.14, 0.08, "copper_pipe");
      return root;
    },
  },
  {
    id: "operator-avatar",
    displayName: "Operador Industrial Sintético",
    group: "INDUSTRIAL",
    budget: "small",
    domainTypes: ["OPERATOR"],
    articulated: true,
    joints: [
      { name: "arm_left", type: "revolute", axis: "X", min: -2.2, max: 1.0 },
      { name: "arm_right", type: "revolute", axis: "X", min: -2.2, max: 1.0 },
    ],
    sockets: [],
    clips: [],
    build(lod) {
      const segs = lod === 0 ? 10 : 6;
      const root = new RigNode("operator_avatar");
      if (lod === 2) {
        root.mesh.box(0, 0.45, 0, 0.36, 0.9, 0.2, "steel_dark");
        root.mesh.box(0, 1.18, 0, 0.46, 0.56, 0.24, "safety_yellow");
        root.mesh.box(0, 1.62, 0, 0.26, 0.3, 0.26, "white_paint");
        return root;
      }
      root.mesh.cylinder(-0.11, 0.45, 0, 0.08, 0.07, 0.9, segs, "y", "steel_dark");
      root.mesh.cylinder(0.11, 0.45, 0, 0.08, 0.07, 0.9, segs, "y", "steel_dark");
      root.mesh.box(0, 1.18, 0, 0.42, 0.56, 0.24, "safety_yellow");
      root.mesh.cylinder(0, 1.6, 0, 0.12, 0.12, 0.22, segs, "y", "steel_light");
      root.mesh.cylinder(0, 1.72, 0, 0.15, 0.16, 0.1, segs, "y", "white_paint");
      const aL = root.child("arm_left", [-0.27, 1.4, 0]);
      aL.mesh.cylinder(0, -0.26, 0, 0.06, 0.055, 0.52, segs, "y", "industrial_blue");
      const aR = root.child("arm_right", [0.27, 1.4, 0]);
      aR.mesh.cylinder(0, -0.26, 0, 0.06, 0.055, 0.52, segs, "y", "industrial_blue");
      return root;
    },
  },
];

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function main() {
  rmSync(GEN_DIR, { recursive: true, force: true });
  mkdirSync(GEN_DIR, { recursive: true });
  mkdirSync(MANIFEST_DIR, { recursive: true });

  const entries = [];
  let totalBytes = 0;

  for (const fam of FAMILIES) {
    const famDir = resolve(GEN_DIR, fam.id);
    mkdirSync(famDir, { recursive: true });
    const lodMeta = [];
    let primaryBbox = [1, 1, 1];
    const [b0, b1, b2] = BUDGET_TRIS[fam.budget];
    const limits = [b0, b1, b2];

    for (let lod = 0; lod < 3; lod++) {
      const rigRoot = fam.build(lod);
      const { glb, triangles, bboxM } = compileGlb(rigRoot, lod < 2 ? fam.clips : []);
      const filename = `lod${lod}.glb`;
      const relPath = `generated/${fam.id}/${filename}`;
      writeFileSync(resolve(famDir, filename), glb);
      if (lod === 0) primaryBbox = bboxM;
      totalBytes += glb.length;
      lodMeta.push({
        level: lod,
        path: relPath,
        publicUrl: `/assets/3d/${relPath}`,
        triangles,
        budgetTriangles: limits[lod],
        sizeBytes: glb.length,
        sha256: sha256(glb),
      });
    }

    entries.push({
      id: fam.id,
      version: ASSET_VERSION,
      displayName: fam.displayName,
      familyGroup: fam.group,
      budgetCategory: fam.budget,
      domainTypes: fam.domainTypes,
      author: "Atlas Enterprise Procedural Pipeline",
      license: LICENSE,
      source: "scripts/3d/build_assets.mjs",
      unit: "m",
      upAxis: "Y",
      pivot: [0, 0, 0],
      bboxM: primaryBbox,
      articulated: fam.articulated,
      joints: fam.joints,
      sockets: fam.sockets,
      clips: fam.clips.map((c) => c.name),
      colliderProxy: {
        shape: "box",
        halfExtentsM: primaryBbox.map((v) => Number((v / 2).toFixed(3))),
        centerOffsetM: [0, Number((primaryBbox[1] / 2).toFixed(3)), 0],
      },
      lods: lodMeta,
    });
  }

  const manifest = {
    schemaVersion: 1,
    manifestVersion: MANIFEST_VERSION,
    generator: GENERATOR_ID,
    license: LICENSE,
    familyCount: entries.length,
    totalBytes,
    families: entries,
  };

  const manifestJson = JSON.stringify(manifest, null, 2) + "\n";
  writeFileSync(resolve(MANIFEST_DIR, "catalog.json"), manifestJson, "utf8");

  // Mirror to Vite public folder for zero-external-URI local serving
  rmSync(PUBLIC_3D_DIR, { recursive: true, force: true });
  mkdirSync(PUBLIC_3D_DIR, { recursive: true });
  cpSync(GEN_DIR, resolve(PUBLIC_3D_DIR, "generated"), { recursive: true });
  cpSync(MANIFEST_DIR, resolve(PUBLIC_3D_DIR, "manifest"), { recursive: true });

  console.log(
    `Built ${entries.length} industrial 3D families (120 GLBs, ${(totalBytes / 1024).toFixed(1)} KiB total) -> assets/3d/manifest/catalog.json`,
  );
}

main();
