#!/usr/bin/env node
/**
 * High-Precision Headless Procedural glTF 2.0 (.glb) Industrial CAD Asset Pipeline v2.0 (ASSET-01..07).
 * Generates 40 detailed, proportional, multi-part articulated 3D asset families with:
 * - True smooth vertex normals on cylinders, spheres, toruses, structural struts & sweeping cable tubes
 * - Machined 45-degree beveled housings (bevelBox) that catch PBR IBL edge highlights
 * - Diagonal X-bracing trusses, tension tie-rods, corrugated walls, louvers, handrails & bolted flanges
 * - Calibrated industrial PBR material palette (chrome, brushed aluminum, cast iron, tinted/clear glass, LEDs)
 * - Strict LOD0/LOD1/LOD2 hierarchy, named rig joints, sockets, animation clips & deterministic SHA-256 manifest
 * Zero Blender runtime dependency (ADR 084). License: MIT (Atlas Enterprise Original Procedural Asset).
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

const MANIFEST_VERSION = "atlas-3d-v2";
const ASSET_VERSION = "2.0.0";
const GENERATOR_ID = "atlas-procedural-glb/2.0.0";
const LICENSE = "MIT (Atlas Enterprise Original Procedural Asset)";

// Exact IEC 61966-2-1 sRGB -> Linear RGB conversion per Khronos glTF 2.0 §3.9.2
// (glTF baseColorFactor & emissiveFactor MUST be linear; passing sRGB washes out darks & paints)
const lin = (c) =>
  Number((c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)).toFixed(4));
const srgb = (r, g, b, a = 1) => [lin(r), lin(g), lin(b), a];
const srgb3 = (r, g, b) => [lin(r), lin(g), lin(b)];

// Physically calibrated industrial PBR material palette in linear space (ASSET-07)
const MATERIALS = [
  { name: "steel_dark", color: srgb(0.18, 0.23, 0.29), metal: 0.78, rough: 0.36 },
  { name: "steel_mid", color: srgb(0.38, 0.45, 0.53), metal: 0.72, rough: 0.38 },
  { name: "steel_light", color: srgb(0.76, 0.81, 0.86), metal: 0.56, rough: 0.32 },
  { name: "chrome_polished", color: srgb(0.92, 0.94, 0.97), metal: 0.96, rough: 0.14 },
  { name: "brushed_alu", color: srgb(0.75, 0.79, 0.84), metal: 0.88, rough: 0.26 },
  { name: "cast_iron", color: srgb(0.21, 0.25, 0.3), metal: 0.82, rough: 0.5 },
  { name: "anodized_dark", color: srgb(0.12, 0.15, 0.19), metal: 0.82, rough: 0.28 },
  { name: "dark_grille", color: srgb(0.08, 0.1, 0.12), metal: 0.42, rough: 0.72 },
  { name: "safety_yellow", color: srgb(0.95, 0.7, 0.09), metal: 0.18, rough: 0.32 },
  { name: "safety_orange", color: srgb(0.92, 0.36, 0.07), metal: 0.2, rough: 0.32 },
  { name: "atlas_teal", color: srgb(0.09, 0.72, 0.6), metal: 0.24, rough: 0.3 },
  { name: "industrial_blue", color: srgb(0.11, 0.38, 0.68), metal: 0.28, rough: 0.34 },
  { name: "chassis_red", color: srgb(0.74, 0.15, 0.14), metal: 0.24, rough: 0.36 },
  { name: "glass_tinted", color: srgb(0.1, 0.28, 0.4, 0.74), metal: 0.18, rough: 0.06, blend: true },
  { name: "glass_clear", color: srgb(0.58, 0.8, 0.9, 0.34), metal: 0.1, rough: 0.05, blend: true },
  { name: "rubber_black", color: srgb(0.1, 0.11, 0.13), metal: 0.04, rough: 0.86 },
  { name: "wood_pallet", color: srgb(0.68, 0.5, 0.29), metal: 0.0, rough: 0.84 },
  { name: "cardboard", color: srgb(0.76, 0.58, 0.36), metal: 0.0, rough: 0.82 },
  { name: "hull_navy", color: srgb(0.11, 0.23, 0.35), metal: 0.36, rough: 0.44 },
  { name: "white_paint", color: srgb(0.9, 0.93, 0.96), metal: 0.14, rough: 0.3 },
  { name: "concrete", color: srgb(0.46, 0.49, 0.52), metal: 0.02, rough: 0.88 },
  { name: "asphalt", color: srgb(0.18, 0.2, 0.23), metal: 0.02, rough: 0.9 },
  { name: "led_green", color: srgb(0.14, 0.94, 0.48), metal: 0.08, rough: 0.2, emissive: srgb3(0.16, 0.88, 0.44) },
  { name: "led_red", color: srgb(0.95, 0.18, 0.16), metal: 0.08, rough: 0.2, emissive: srgb3(0.88, 0.16, 0.12) },
  { name: "led_cyan", color: srgb(0.2, 0.92, 0.92), metal: 0.08, rough: 0.2, emissive: srgb3(0.22, 0.86, 0.88) },
  { name: "hazard_amber", color: srgb(1.0, 0.66, 0.08), metal: 0.08, rough: 0.18, emissive: srgb3(0.95, 0.58, 0.06) },
  { name: "headlight_warm", color: srgb(1.0, 0.97, 0.88), metal: 0.05, rough: 0.12, emissive: srgb3(0.98, 0.93, 0.78) },
  { name: "copper_pipe", color: srgb(0.82, 0.48, 0.26), metal: 0.9, rough: 0.24 },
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

function vSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function vAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function vScale(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function vNorm(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
function triNormal(p0, p1, p2) {
  return vNorm(vCross(vSub(p1, p0), vSub(p2, p0)));
}

/** High-precision CAD mesh builder with smooth vertex normals, chamfers, trusses & tubes. */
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

  addSmoothQuad(b, p0, p1, p2, p3, n0, n1, n2, n3) {
    const base = b.pos.length / 3;
    b.pos.push(...p0, ...p1, ...p2, ...p3);
    b.norm.push(...n0, ...n1, ...n2, ...n3);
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
    this.addQuad(b, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
    this.addQuad(b, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
    this.addQuad(b, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
    this.addQuad(b, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
    this.addQuad(b, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
    this.addQuad(b, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
  }

  /**
   * Machined 45-degree chamfered industrial box (true 26-face beveled solid with crisp edge speculars).
   * Falls back cleanly to standard box when bevel is tiny.
   */
  bevelBox(cx, cy, cz, sx, sy, sz, bevel, matName) {
    const bv = Math.min(bevel, sx * 0.28, sy * 0.28, sz * 0.28);
    if (bv < 0.002) {
      this.box(cx, cy, cz, sx, sy, sz, matName);
      return;
    }
    const b = this._bucket(MAT[matName] ?? 0);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const ix = hx - bv, iy = hy - bv, iz = hz - bv;
    const p = (x, y, z) => [cx + x, cy + y, cz + z];
    const s2 = Math.SQRT1_2;
    const s3 = 1 / Math.sqrt(3);

    // 6 inset main faces
    this.addQuad(b, p(-ix, -iy, hz), p(ix, -iy, hz), p(ix, iy, hz), p(-ix, iy, hz), [0, 0, 1]);
    this.addQuad(b, p(ix, -iy, -hz), p(-ix, -iy, -hz), p(-ix, iy, -hz), p(ix, iy, -hz), [0, 0, -1]);
    this.addQuad(b, p(hx, -iy, iz), p(hx, -iy, -iz), p(hx, iy, -iz), p(hx, iy, iz), [1, 0, 0]);
    this.addQuad(b, p(-hx, -iy, -iz), p(-hx, -iy, iz), p(-hx, iy, iz), p(-hx, iy, -iz), [-1, 0, 0]);
    this.addQuad(b, p(-ix, hy, iz), p(ix, hy, iz), p(ix, hy, -iz), p(-ix, hy, -iz), [0, 1, 0]);
    this.addQuad(b, p(-ix, -hy, -iz), p(ix, -hy, -iz), p(ix, -hy, iz), p(-ix, -hy, iz), [0, -1, 0]);

    // 4 top edge bevels
    this.addQuad(b, p(-ix, iy, hz), p(ix, iy, hz), p(ix, hy, iz), p(-ix, hy, iz), [0, s2, s2]);
    this.addQuad(b, p(ix, iy, -hz), p(-ix, iy, -hz), p(-ix, hy, -iz), p(ix, hy, -iz), [0, s2, -s2]);
    this.addQuad(b, p(hx, iy, iz), p(hx, iy, -iz), p(ix, hy, -iz), p(ix, hy, iz), [s2, s2, 0]);
    this.addQuad(b, p(-hx, iy, -iz), p(-hx, iy, iz), p(-ix, hy, iz), p(-ix, hy, -iz), [-s2, s2, 0]);

    // 4 bottom edge bevels
    this.addQuad(b, p(-ix, -hy, iz), p(ix, -hy, iz), p(ix, -iy, hz), p(-ix, -iy, hz), [0, -s2, s2]);
    this.addQuad(b, p(ix, -hy, -iz), p(-ix, -hy, -iz), p(-ix, -iy, -hz), p(ix, -iy, -hz), [0, -s2, -s2]);
    this.addQuad(b, p(ix, -hy, iz), p(ix, -hy, -iz), p(hx, -iy, -iz), p(hx, -iy, iz), [s2, -s2, 0]);
    this.addQuad(b, p(-ix, -hy, -iz), p(-ix, -hy, iz), p(-hx, -iy, iz), p(-hx, -iy, -iz), [-s2, -s2, 0]);

    // 4 vertical edge bevels
    this.addQuad(b, p(ix, -iy, hz), p(hx, -iy, iz), p(hx, iy, iz), p(ix, iy, hz), [s2, 0, s2]);
    this.addQuad(b, p(hx, -iy, -iz), p(ix, -iy, -hz), p(ix, iy, -hz), p(hx, iy, -iz), [s2, 0, -s2]);
    this.addQuad(b, p(-ix, -iy, -hz), p(-hx, -iy, -iz), p(-hx, iy, -iz), p(-ix, iy, -hz), [-s2, 0, -s2]);
    this.addQuad(b, p(-hx, -iy, iz), p(-ix, -iy, hz), p(-ix, iy, hz), p(-hx, iy, iz), [-s2, 0, s2]);

    // 8 triangular corner chamfers
    this.addTri(b, p(ix, iy, hz), p(hx, iy, iz), p(ix, hy, iz), [s3, s3, s3]);
    this.addTri(b, p(-hx, iy, iz), p(-ix, iy, hz), p(-ix, hy, iz), [-s3, s3, s3]);
    this.addTri(b, p(hx, iy, -iz), p(ix, iy, -hz), p(ix, hy, -iz), [s3, s3, -s3]);
    this.addTri(b, p(-ix, iy, -hz), p(-hx, iy, -iz), p(-ix, hy, -iz), [-s3, s3, -s3]);
    this.addTri(b, p(hx, -iy, iz), p(ix, -iy, hz), p(ix, -hy, iz), [s3, -s3, s3]);
    this.addTri(b, p(-ix, -iy, hz), p(-hx, -iy, iz), p(-ix, -hy, iz), [-s3, -s3, s3]);
    this.addTri(b, p(ix, -iy, -hz), p(hx, -iy, -iz), p(ix, -hy, -iz), [s3, -s3, -s3]);
    this.addTri(b, p(-hx, -iy, -iz), p(-ix, -iy, -hz), p(-ix, -hy, -iz), [-s3, -s3, -s3]);
  }

  /** Smooth-shaded axis-aligned cylinder/cone along 'x', 'y', or 'z' with analytical outward normals. */
  cylinder(cx, cy, cz, rTop, rBot, h, segs, axis, matName) {
    const b = this._bucket(MAT[matName] ?? 0);
    const n = Math.max(5, segs);
    const hh = h / 2;
    const slope = (rBot - rTop) / Math.max(1e-5, h);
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
    const topN = mapN(0, 1, 0);
    const botN = mapN(0, -1, 0);
    const flip = axis === "x" || axis === "z";
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const pB0 = mapPt(c0 * rBot, -hh, s0 * rBot);
      const pB1 = mapPt(c1 * rBot, -hh, s1 * rBot);
      const pT1 = mapPt(c1 * rTop, hh, s1 * rTop);
      const pT0 = mapPt(c0 * rTop, hh, s0 * rTop);
      const n0 = mapN(c0, slope, s0);
      const n1 = mapN(c1, slope, s1);
      if (flip) {
        this.addSmoothQuad(b, pB1, pB0, pT0, pT1, n1, n0, n0, n1);
      } else {
        this.addSmoothQuad(b, pB0, pB1, pT1, pT0, n0, n1, n1, n0);
      }
      if (rTop > 1e-4) {
        if (flip) this.addTri(b, mapPt(0, hh, 0), pT1, pT0, topN);
        else this.addTri(b, mapPt(0, hh, 0), pT0, pT1, topN);
      }
      if (rBot > 1e-4) {
        if (flip) this.addTri(b, mapPt(0, -hh, 0), pB0, pB1, botN);
        else this.addTri(b, mapPt(0, -hh, 0), pB1, pB0, botN);
      }
    }
  }

  /** Smooth-shaded UV sphere (beacons, robot joints, dome sensors, bulbous bow). */
  sphere(cx, cy, cz, r, segs, rings, matName) {
    const b = this._bucket(MAT[matName] ?? 0);
    const s = Math.max(6, segs);
    const rg = Math.max(4, rings);
    for (let j = 0; j < rg; j++) {
      const phi0 = (j / rg) * Math.PI;
      const phi1 = ((j + 1) / rg) * Math.PI;
      const y0 = Math.cos(phi0), r0 = Math.sin(phi0);
      const y1 = Math.cos(phi1), r1 = Math.sin(phi1);
      for (let i = 0; i < s; i++) {
        const th0 = (i / s) * Math.PI * 2;
        const th1 = ((i + 1) / s) * Math.PI * 2;
        const n00 = [r0 * Math.cos(th0), y0, r0 * Math.sin(th0)];
        const n10 = [r0 * Math.cos(th1), y0, r0 * Math.sin(th1)];
        const n11 = [r1 * Math.cos(th1), y1, r1 * Math.sin(th1)];
        const n01 = [r1 * Math.cos(th0), y1, r1 * Math.sin(th0)];
        const pt = (n) => [cx + n[0] * r, cy + n[1] * r, cz + n[2] * r];
        this.addSmoothQuad(b, pt(n00), pt(n10), pt(n11), pt(n01), n00, n10, n11, n01);
      }
    }
  }

  /** Smooth-shaded torus (steering wheels, crane sheaves, pipe rings, tire sidewalls). */
  torus(cx, cy, cz, majorR, minorR, majorSegs, minorSegs, axis, matName) {
    const b = this._bucket(MAT[matName] ?? 0);
    const ms = Math.max(8, majorSegs);
    const ns = Math.max(6, minorSegs);
    const mapV = (u, v, w) => {
      if (axis === "x") return [v, u, w];
      if (axis === "z") return [u, w, v];
      return [u, v, w];
    };
    const evalPt = (u, v) => {
      const cu = Math.cos(u), su = Math.sin(u);
      const cv = Math.cos(v), sv = Math.sin(v);
      const rad = majorR + minorR * cv;
      const pLocal = mapV(rad * cu, minorR * sv, rad * su);
      const nLocal = mapV(cv * cu, sv, cv * su);
      return { pt: [cx + pLocal[0], cy + pLocal[1], cz + pLocal[2]], n: vNorm(nLocal) };
    };
    for (let i = 0; i < ms; i++) {
      const u0 = (i / ms) * Math.PI * 2;
      const u1 = ((i + 1) / ms) * Math.PI * 2;
      for (let j = 0; j < ns; j++) {
        const v0 = (j / ns) * Math.PI * 2;
        const v1 = ((j + 1) / ns) * Math.PI * 2;
        const a = evalPt(u0, v0);
        const c = evalPt(u1, v0);
        const d = evalPt(u1, v1);
        const e = evalPt(u0, v1);
        this.addSmoothQuad(b, a.pt, c.pt, d.pt, e.pt, a.n, c.n, d.n, e.n);
      }
    }
  }

  /** Arbitrary 3D cylindrical strut / tie-rod / hydraulic piston / cable connecting p0 -> p1. */
  strut(p0, p1, radius, segs, matName) {
    const dir = vSub(p1, p0);
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    if (len < 1e-4) return;
    const b = this._bucket(MAT[matName] ?? 0);
    const fwd = vScale(dir, 1 / len);
    const upRef = Math.abs(fwd[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    const right = vNorm(vCross(upRef, fwd));
    const up = vCross(fwd, right);
    const n = Math.max(5, segs);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const n0 = vAdd(vScale(right, Math.cos(a0)), vScale(up, Math.sin(a0)));
      const n1 = vAdd(vScale(right, Math.cos(a1)), vScale(up, Math.sin(a1)));
      const q0 = vAdd(p0, vScale(n0, radius));
      const q1 = vAdd(p0, vScale(n1, radius));
      const q2 = vAdd(p1, vScale(n1, radius));
      const q3 = vAdd(p1, vScale(n0, radius));
      this.addSmoothQuad(b, q0, q1, q2, q3, n0, n1, n1, n0);
    }
  }

  /** Arbitrary 3D rectangular structural steel truss beam connecting p0 -> p1. */
  boxBeam(p0, p1, w, h, matName) {
    const dir = vSub(p1, p0);
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    if (len < 1e-4) return;
    const b = this._bucket(MAT[matName] ?? 0);
    const fwd = vScale(dir, 1 / len);
    const upRef = Math.abs(fwd[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    const r = vNorm(vCross(upRef, fwd));
    const u = vCross(fwd, r);
    const hw = w / 2, hh = h / 2;
    const corner = (base, sr, su) => vAdd(base, vAdd(vScale(r, sr * hw), vScale(u, su * hh)));
    const a0 = corner(p0, -1, -1), a1 = corner(p0, 1, -1), a2 = corner(p0, 1, 1), a3 = corner(p0, -1, 1);
    const b0 = corner(p1, -1, -1), b1 = corner(p1, 1, -1), b2 = corner(p1, 1, 1), b3 = corner(p1, -1, 1);
    this.addQuad(b, a3, a2, b2, b3, u);
    this.addQuad(b, a1, a0, b0, b1, vScale(u, -1));
    this.addQuad(b, a2, a1, b1, b2, r);
    this.addQuad(b, a0, a3, b3, b0, vScale(r, -1));
    this.addQuad(b, a0, a1, a2, a3, vScale(fwd, -1));
    this.addQuad(b, b1, b0, b3, b2, fwd);
  }

  /** Sweeping smooth curved cable/hose/pipe along a 3D polyline. */
  tubePath(points, radius, segs, matName) {
    for (let i = 0; i < points.length - 1; i++) {
      this.strut(points[i], points[i + 1], radius, segs, matName);
      if (i > 0) this.sphere(points[i][0], points[i][1], points[i][2], radius * 1.05, Math.max(6, segs), 4, matName);
    }
  }

  /** Industrial safety handrail with vertical stanchions & dual horizontal bars. */
  railing(points, height, matName, segs = 6) {
    const rPost = 0.025;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      this.strut(p, [p[0], p[1] + height, p[2]], rPost, segs, matName);
      if (i < points.length - 1) {
        const q = points[i + 1];
        this.strut([p[0], p[1] + height, p[2]], [q[0], q[1] + height, q[2]], rPost, segs, matName);
        this.strut([p[0], p[1] + height * 0.52, p[2]], [q[0], q[1] + height * 0.52, q[2]], rPost * 0.85, segs, matName);
      }
    }
  }

  /** Ring of machined hex bolt heads around an industrial circular flange. */
  flangeBolts(cx, cy, cz, ringR, boltR, boltLen, count, axis, matName) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const u = Math.cos(a) * ringR, w = Math.sin(a) * ringR;
      if (axis === "y") this.cylinder(cx + u, cy, cz + w, boltR, boltR, boltLen, 6, "y", matName);
      else if (axis === "z") this.cylinder(cx + u, cy + w, cz, boltR, boltR, boltLen, 6, "z", matName);
      else this.cylinder(cx, cy + u, cz + w, boltR, boltR, boltLen, 6, "x", matName);
    }
  }

  /** Sloped wedge / tapered prism with true calculated outward face normals. */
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
    this.addQuad(b, b0, b1, t1, t0, triNormal(b0, b1, t1));
    this.addQuad(b, b2, b3, t3, t2, triNormal(b2, b3, t3));
    this.addQuad(b, b1, b2, t2, t1, triNormal(b1, b2, t2));
    this.addQuad(b, b3, b0, t0, t3, triNormal(b3, b0, t0));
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

/** Hierarchical articulated scene graph node inside a GLB asset. */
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

/** Compiles a RigNode tree + keyframe animations into spec-compliant Khronos glTF 2.0 .glb. */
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
  jsonHdr.writeUInt32LE(0x4e4f534a, 4);

  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(binBuf.length, 0);
  binHdr.writeUInt32LE(0x004e4942, 4);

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

/** Detailed multi-part industrial wheel with rubber tire, sidewall bead, recessed steel rim & hub bolts. */
function buildWheel(m, x, y, z, r, w, segs, lod) {
  m.cylinder(x, y, z, r, r, w, segs, "x", "rubber_black");
  if (lod === 0) {
    const outX = x >= 0 ? x + w * 0.42 : x - w * 0.42;
    m.torus(x, y, z, r * 0.86, w * 0.14, Math.min(20, segs), 6, "x", "rubber_black");
    m.cylinder(x, y, z, r * 0.56, r * 0.56, w * 1.03, segs, "x", "brushed_alu");
    m.cylinder(outX, y, z, r * 0.24, r * 0.24, 0.08, Math.max(8, segs - 4), "x", "steel_dark");
    m.flangeBolts(outX + (x >= 0 ? 0.03 : -0.03), y, z, r * 0.38, r * 0.045, 0.04, 6, "x", "chrome_polished");
  } else if (lod === 1) {
    m.cylinder(x, y, z, r * 0.54, r * 0.54, w * 1.04, segs, "x", "brushed_alu");
  }
}

const wheelSet = (m, positions, r, w, segs, lod = 0) => {
  for (const [x, y, z] of positions) buildWheel(m, x, y, z, r, w, segs, lod);
};

// ============================================================================
// 40 HIGH-DETAIL PROCEDURAL INDUSTRIAL ASSET FAMILIES
// ============================================================================
const FAMILIES = [
  // -------------------- INDUSTRIAL (9 incl. operator) --------------------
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
      const segs = lod === 0 ? 22 : lod === 1 ? 12 : 6;
      const root = new RigNode("robot_6axis");
      // Heavy cast-iron bolted pedestal base
      root.mesh.bevelBox(0, 0.075, 0, 1.18, 0.15, 1.18, lod === 0 ? 0.035 : 0, "cast_iron");
      root.mesh.cylinder(0, 0.34, 0, 0.43, 0.51, 0.38, segs, "y", "steel_dark");
      if (lod === 0) {
        root.mesh.flangeBolts(0, 0.16, 0, 0.48, 0.028, 0.04, 8, "y", "chrome_polished");
        root.mesh.bevelBox(-0.48, 0.28, 0.24, 0.24, 0.26, 0.34, 0.02, "anodized_dark");
        root.mesh.box(-0.6, 0.32, 0.24, 0.02, 0.06, 0.14, "led_cyan");
        root.mesh.cylinder(0, 0.52, 0, 0.45, 0.45, 0.04, segs, "y", "brushed_alu");
      }

      // J1 Turret housing with servo motor pods & counterbalance piston
      const turret = root.child("base_turret", [0, 0.53, 0]);
      turret.mesh.cylinder(0, 0.21, 0, 0.39, 0.42, 0.42, segs, "y", "safety_yellow");
      turret.mesh.bevelBox(-0.14, 0.32, 0, 0.52, 0.4, 0.52, lod === 0 ? 0.05 : 0, "safety_yellow");
      if (lod === 0) {
        // Side yoke cheeks + rear servo counterbalance cylinder
        for (const sz of [-0.24, 0.24]) {
          turret.mesh.bevelBox(0.06, 0.42, sz, 0.36, 0.34, 0.09, 0.02, "safety_yellow");
        }
        turret.mesh.cylinder(-0.44, 0.35, 0, 0.13, 0.13, 0.36, segs, "x", "anodized_dark");
        turret.mesh.cylinder(-0.63, 0.35, 0, 0.11, 0.11, 0.06, segs, "x", "chrome_polished");
        turret.mesh.flangeBolts(0.1, 0.42, 0.29, 0.14, 0.014, 0.02, 8, "z", "chrome_polished");
      }

      // J2 Shoulder arm with twin structural ribs + hydraulic assist rod + cable guide
      const shoulder = turret.child("shoulder_link", [0.1, 0.42, 0]);
      shoulder.mesh.cylinder(0, 0, 0, 0.23, 0.23, 0.58, segs, "z", "cast_iron");
      shoulder.mesh.bevelBox(0, 0.52, 0, 0.28, 1.04, 0.26, lod === 0 ? 0.045 : 0, "safety_yellow");
      if (lod === 0) {
        shoulder.mesh.cylinder(0, 0, 0.31, 0.16, 0.16, 0.12, segs, "z", "anodized_dark");
        shoulder.mesh.cylinder(0, 0, -0.31, 0.16, 0.16, 0.12, segs, "z", "anodized_dark");
        // Machined structural side ribs & cable carrier
        for (const sz of [-0.14, 0.14]) {
          shoulder.mesh.box(0.04, 0.52, sz, 0.12, 0.86, 0.04, "steel_dark");
        }
        shoulder.mesh.strut([-0.22, 0.05, 0.18], [-0.12, 0.72, 0.18], 0.042, 12, "anodized_dark");
        shoulder.mesh.strut([-0.12, 0.72, 0.18], [-0.08, 0.96, 0.18], 0.022, 10, "chrome_polished");
        // Flexible curved corrugated dress-pack cable loop
        shoulder.mesh.tubePath(
          [[-0.18, 0.08, -0.18], [-0.26, 0.45, -0.22], [-0.24, 0.85, -0.2], [-0.08, 1.12, -0.16]],
          0.036,
          10,
          "rubber_black",
        );
      }

      // J3 Elbow & forearm casting with rear inline servo motors
      const elbow = shoulder.child("elbow_link", [0, 1.04, 0]);
      elbow.mesh.cylinder(0, 0, 0, 0.21, 0.21, 0.48, segs, "z", "cast_iron");
      elbow.mesh.bevelBox(0.44, 0.06, 0, 0.94, 0.24, 0.24, lod === 0 ? 0.04 : 0, "safety_orange");
      if (lod === 0) {
        elbow.mesh.bevelBox(-0.18, 0.09, 0, 0.34, 0.28, 0.26, 0.035, "anodized_dark");
        elbow.mesh.cylinder(-0.38, 0.14, 0.07, 0.065, 0.065, 0.18, 12, "x", "brushed_alu");
        elbow.mesh.cylinder(-0.38, 0.14, -0.07, 0.065, 0.065, 0.18, 12, "x", "brushed_alu");
        elbow.mesh.flangeBolts(0, 0, 0.25, 0.15, 0.014, 0.02, 8, "z", "chrome_polished");
        elbow.mesh.tubePath(
          [[-0.08, 0.18, -0.16], [0.22, 0.24, -0.16], [0.58, 0.21, -0.13], [0.86, 0.14, -0.08]],
          0.03,
          10,
          "rubber_black",
        );
      }

      // J4/J5 Wrist assembly
      const wrist = elbow.child("wrist_pitch", [0.92, 0.06, 0]);
      wrist.mesh.cylinder(0, 0, 0, 0.135, 0.135, 0.3, segs, "z", "steel_mid");
      wrist.mesh.bevelBox(0.14, 0, 0, 0.25, 0.17, 0.19, lod === 0 ? 0.025 : 0, "anodized_dark");
      if (lod === 0) {
        wrist.mesh.cylinder(0.24, 0, 0, 0.085, 0.085, 0.04, segs, "x", "led_cyan");
      }

      // J6 Tool flange + pneumatic parallel gripper with precision finger pads
      const flange = wrist.child("gripper_flange", [0.28, 0, 0]);
      flange.mesh.cylinder(0, 0, 0, 0.105, 0.105, 0.09, segs, "x", "chrome_polished");
      flange.mesh.bevelBox(0.06, 0, 0, 0.08, 0.24, 0.18, lod === 0 ? 0.015 : 0, "steel_dark");
      flange.mesh.bevelBox(0.15, 0.105, 0, 0.22, 0.042, 0.13, lod === 0 ? 0.008 : 0, "atlas_teal");
      flange.mesh.bevelBox(0.15, -0.105, 0, 0.22, 0.042, 0.13, lod === 0 ? 0.008 : 0, "atlas_teal");
      if (lod === 0) {
        flange.mesh.box(0.21, 0.082, 0, 0.09, 0.014, 0.11, "rubber_black");
        flange.mesh.box(0.21, -0.082, 0, 0.09, 0.014, 0.11, "rubber_black");
      }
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
      const segs = lod === 0 ? 18 : 8;
      const root = new RigNode("cnc_mill");
      root.mesh.bevelBox(0, 0.42, 0, 3.22, 0.84, 2.26, lod === 0 ? 0.04 : 0, "cast_iron");
      root.mesh.box(0, 1.5, -0.95, 3.2, 1.45, 0.35, "steel_mid");
      root.mesh.bevelBox(-1.42, 1.5, 0.1, 0.38, 1.45, 2.12, lod === 0 ? 0.035 : 0, "white_paint");
      root.mesh.bevelBox(1.42, 1.5, 0.1, 0.38, 1.45, 2.12, lod === 0 ? 0.035 : 0, "white_paint");
      root.mesh.bevelBox(0, 2.34, 0, 3.26, 0.3, 2.3, lod === 0 ? 0.04 : 0, "industrial_blue");
      // Triple-tier status stacklight tower
      root.mesh.cylinder(1.38, 2.66, -0.75, 0.045, 0.05, 0.36, segs, "y", "chrome_polished");
      root.mesh.cylinder(1.38, 2.9, -0.75, 0.075, 0.075, 0.12, segs, "y", "led_green");
      if (lod === 0) {
        root.mesh.cylinder(1.38, 3.03, -0.75, 0.075, 0.075, 0.12, segs, "y", "hazard_amber");
        root.mesh.cylinder(1.38, 3.16, -0.75, 0.075, 0.075, 0.12, segs, "y", "led_red");
        // Side ATC automatic tool changer drum + coolant manifold + chip conveyor chute
        root.mesh.cylinder(-1.74, 1.65, -0.25, 0.42, 0.42, 0.32, segs, "x", "anodized_dark");
        root.mesh.flangeBolts(-1.91, 1.65, -0.25, 0.28, 0.025, 0.06, 10, "x", "chrome_polished");
        root.mesh.box(0, 2.12, 0, 1.9, 0.05, 0.32, "headlight_warm"); // Internal work light bar
        root.mesh.bevelBox(-1.92, 0.34, 0.45, 0.65, 0.48, 0.85, 0.03, "steel_dark"); // Chip bin
        // Articulated HMI swivel arm
        root.mesh.strut([1.58, 1.65, 0.45], [1.82, 1.52, 0.72], 0.04, 8, "steel_mid");
      }
      // HMI control pendant
      root.mesh.bevelBox(1.82, 1.42, 0.78, 0.44, 0.64, 0.16, lod === 0 ? 0.025 : 0, "anodized_dark");
      root.mesh.box(1.82, 1.54, 0.87, 0.34, 0.26, 0.02, "led_cyan");
      if (lod === 0) {
        root.mesh.cylinder(1.94, 1.24, 0.88, 0.032, 0.032, 0.04, 10, "z", "led_red"); // E-stop button
      }
      // T-slot precision worktable
      const table = root.child("worktable", [0, 0.96, 0]);
      table.mesh.bevelBox(0, 0, 0, 1.44, 0.16, 0.92, lod === 0 ? 0.02 : 0, "brushed_alu");
      if (lod === 0) {
        for (const tz of [-0.3, -0.1, 0.1, 0.3]) table.mesh.box(0, 0.085, tz, 1.38, 0.015, 0.03, "steel_dark");
      }
      // 5-axis spindle head + chrome tool holder cone
      const spindle = root.child("spindle_head", [0, 1.75, 0]);
      spindle.mesh.bevelBox(0, 0.18, 0, 0.4, 0.44, 0.4, lod === 0 ? 0.03 : 0, "steel_mid");
      spindle.mesh.cylinder(0, -0.1, 0, 0.11, 0.09, 0.18, segs, "y", "anodized_dark");
      spindle.mesh.cylinder(0, -0.25, 0, 0.065, 0.035, 0.16, segs, "y", "chrome_polished");
      // Framed sliding glass doors
      const dL = root.child("door_left", [-0.45, 1.35, 1.12]);
      dL.mesh.box(0, 0, 0, 0.86, 1.16, 0.05, "glass_tinted");
      if (lod < 2) {
        dL.mesh.box(0, 0.59, 0, 0.9, 0.06, 0.08, "anodized_dark");
        dL.mesh.box(0, -0.59, 0, 0.9, 0.06, 0.08, "anodized_dark");
        dL.mesh.box(-0.43, 0, 0, 0.06, 1.22, 0.08, "anodized_dark");
        dL.mesh.box(0.43, 0, 0, 0.06, 1.22, 0.08, "anodized_dark");
        dL.mesh.cylinder(0.37, 0, 0.07, 0.02, 0.02, 0.38, 8, "y", "safety_yellow");
      }
      const dR = root.child("door_right", [0.45, 1.35, 1.12]);
      dR.mesh.box(0, 0, 0, 0.86, 1.16, 0.05, "glass_tinted");
      if (lod < 2) {
        dR.mesh.box(0, 0.59, 0, 0.9, 0.06, 0.08, "anodized_dark");
        dR.mesh.box(0, -0.59, 0, 0.9, 0.06, 0.08, "anodized_dark");
        dR.mesh.box(-0.43, 0, 0, 0.06, 1.22, 0.08, "anodized_dark");
        dR.mesh.box(0.43, 0, 0, 0.06, 1.22, 0.08, "anodized_dark");
        dR.mesh.cylinder(-0.37, 0, 0.07, 0.02, 0.02, 0.38, 8, "y", "safety_yellow");
      }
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
      const segs = lod === 0 ? 18 : 8;
      const root = new RigNode("hydraulic_press");
      root.mesh.bevelBox(0, 0.36, 0, 3.04, 0.72, 2.24, lod === 0 ? 0.05 : 0, "cast_iron");
      root.mesh.bevelBox(-1.18, 1.62, 0, 0.56, 1.88, 1.92, lod === 0 ? 0.04 : 0, "industrial_blue");
      root.mesh.bevelBox(1.18, 1.62, 0, 0.56, 1.88, 1.92, lod === 0 ? 0.04 : 0, "industrial_blue");
      root.mesh.bevelBox(0, 2.78, 0, 3.12, 0.62, 2.14, lod === 0 ? 0.05 : 0, "white_paint");
      // Twin chrome hydraulic cylinders & guide columns
      root.mesh.cylinder(-0.46, 2.28, 0, 0.22, 0.22, 0.76, segs, "y", "chrome_polished");
      root.mesh.cylinder(0.46, 2.28, 0, 0.22, 0.22, 0.76, segs, "y", "chrome_polished");
      if (lod === 0) {
        // Overhead hydraulic power pack tank & copper pressure piping
        root.mesh.bevelBox(0, 3.35, -0.25, 1.85, 0.56, 1.15, 0.04, "steel_dark");
        root.mesh.cylinder(-0.55, 3.35, 0.42, 0.2, 0.2, 0.34, segs, "z", "industrial_blue");
        root.mesh.tubePath([[0.46, 3.1, 0], [0.46, 3.4, 0.4], [-0.46, 3.4, 0.4], [-0.46, 3.1, 0]], 0.035, 8, "copper_pipe");
        // Yellow optical light-curtain safety columns
        for (const sx of [-1.52, 1.52]) {
          root.mesh.bevelBox(sx, 1.52, 0.98, 0.1, 1.38, 0.1, 0.015, "safety_yellow");
          root.mesh.box(sx, 1.52, 1.035, 0.03, 1.24, 0.015, "led_red");
        }
        // Chrome precision guide tie-bars
        for (const sx of [-0.82, 0.82]) {
          for (const sz of [-0.66, 0.66]) root.mesh.cylinder(sx, 1.62, sz, 0.045, 0.045, 1.72, 10, "y", "chrome_polished");
        }
      }
      const bed = root.child("bolster_bed", [0, 0.84, 0]);
      bed.mesh.bevelBox(0, 0, 0, 1.74, 0.24, 1.5, lod === 0 ? 0.025 : 0, "brushed_alu");
      const ram = root.child("ram_slide", [0, 1.75, 0]);
      ram.mesh.bevelBox(0, 0, 0, 1.66, 0.32, 1.3, lod === 0 ? 0.03 : 0, "safety_yellow");
      ram.mesh.cylinder(0, 0.38, 0, 0.17, 0.17, 0.48, segs, "y", "chrome_polished");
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
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("conveyor_straight");
      for (const s of [-1, 1]) {
        root.mesh.bevelBox(0, 0.74, s * 0.46, 4.0, 0.14, 0.08, lod === 0 ? 0.012 : 0, "steel_mid");
        if (lod === 0) root.mesh.box(0, 0.84, s * 0.49, 3.96, 0.05, 0.025, "safety_yellow"); // Side guide rail
        for (const lx of [-1.75, 0, 1.75]) {
          root.mesh.box(lx, 0.35, s * 0.42, 0.08, 0.7, 0.08, "steel_dark");
          if (lod === 0) root.mesh.cylinder(lx, 0.02, s * 0.42, 0.07, 0.07, 0.04, 8, "y", "rubber_black");
        }
      }
      if (lod === 0) {
        for (const lx of [-1.75, 0, 1.75]) root.mesh.box(lx, 0.24, 0, 0.05, 0.05, 0.84, "steel_dark");
      }
      const drive = root.child("roller_drive", [0, 0.76, 0]);
      const step = lod === 0 ? 0.2 : lod === 1 ? 0.42 : 0.9;
      for (let x = -1.85; x <= 1.86; x += step) {
        drive.mesh.cylinder(x, 0, 0, 0.046, 0.046, 0.83, segs, "z", "brushed_alu");
      }
      if (lod < 2) {
        root.mesh.cylinder(-1.6, 0.56, 0.62, 0.13, 0.13, 0.32, segs, "x", "industrial_blue"); // Drive motor
        root.mesh.box(-1.38, 0.56, 0.58, 0.18, 0.22, 0.2, "steel_dark"); // Gearbox
      }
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
      const steps = lod === 0 ? 14 : lod === 1 ? 7 : 4;
      for (let i = 0; i <= steps; i++) {
        const ang = (i / steps) * (Math.PI / 2);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const pIn = [ca * 1.02, 0.76, sa * 1.02];
        const pOut = [ca * 1.88, 0.76, sa * 1.88];
        root.mesh.strut(pIn, pOut, 0.042, lod === 0 ? 10 : 5, "brushed_alu");
        if (i < steps) {
          const ang2 = ((i + 1) / steps) * (Math.PI / 2);
          const ca2 = Math.cos(ang2), sa2 = Math.sin(ang2);
          root.mesh.boxBeam([ca * 1.94, 0.76, sa * 1.94], [ca2 * 1.94, 0.76, sa2 * 1.94], 0.08, 0.15, "steel_mid");
          root.mesh.boxBeam([ca * 0.96, 0.76, sa * 0.96], [ca2 * 0.96, 0.76, sa2 * 0.96], 0.08, 0.15, "steel_mid");
        }
        if (i === 0 || i === steps || i === Math.floor(steps / 2)) {
          root.mesh.box(ca * 1.92, 0.36, sa * 1.92, 0.08, 0.72, 0.08, "steel_dark");
          root.mesh.box(ca * 0.98, 0.36, sa * 0.98, 0.08, 0.72, 0.08, "steel_dark");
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
      const segs = lod === 0 ? 14 : 6;
      const root = new RigNode("inspection_station");
      root.mesh.bevelBox(0, 0.68, 0, 2.22, 0.22, 1.02, lod === 0 ? 0.025 : 0, "steel_mid");
      for (const sx of [-0.96, 0.96]) {
        root.mesh.bevelBox(sx, 0.34, 0, 0.18, 0.68, 0.88, lod === 0 ? 0.02 : 0, "cast_iron");
        root.mesh.bevelBox(sx, 1.38, 0, 0.2, 1.58, 0.74, lod === 0 ? 0.025 : 0, "industrial_blue");
      }
      root.mesh.bevelBox(0, 2.14, 0, 2.28, 0.34, 0.86, lod === 0 ? 0.035 : 0, "white_paint");
      if (lod === 0) {
        // Vision tunnel side shields + optical calibration targets
        for (const sz of [-0.42, 0.42]) root.mesh.box(0, 1.48, sz, 1.72, 0.95, 0.03, "glass_clear");
      }
      const scanner = root.child("scanner_head", [0, 1.88, 0]);
      scanner.mesh.bevelBox(0, 0, 0, 1.38, 0.09, 0.58, lod === 0 ? 0.015 : 0, "anodized_dark");
      scanner.mesh.box(0, -0.05, 0, 1.24, 0.02, 0.44, "led_cyan");
      if (lod === 0) {
        for (const cx of [-0.42, 0, 0.42]) {
          scanner.mesh.cylinder(cx, -0.1, 0, 0.08, 0.055, 0.12, segs, "y", "chrome_polished");
          scanner.mesh.cylinder(cx, -0.17, 0, 0.045, 0.045, 0.02, segs, "y", "glass_tinted");
        }
      }
      root.mesh.cylinder(0.96, 2.48, -0.25, 0.065, 0.065, 0.34, segs, "y", "led_green");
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
      root.mesh.bevelBox(0, 0.88, 0, 2.12, 0.08, 0.96, lod === 0 ? 0.012 : 0, "wood_pallet");
      for (const sx of [-0.96, 0.96]) {
        for (const sz of [-0.4, 0.4]) root.mesh.box(sx, 0.42, sz, 0.07, 0.84, 0.07, "steel_dark");
        root.mesh.box(sx, 1.48, -0.42, 0.07, 1.18, 0.07, "steel_mid");
      }
      root.mesh.bevelBox(0, 2.04, -0.18, 2.06, 0.08, 0.54, lod === 0 ? 0.015 : 0, "white_paint");
      root.mesh.box(0, 1.98, -0.15, 1.64, 0.035, 0.18, "headlight_warm");
      if (lod < 2) {
        root.mesh.box(0, 1.44, -0.42, 1.96, 0.72, 0.03, "steel_mid"); // Perforated pegboard
        for (let i = -2; i <= 2; i++) {
          root.mesh.bevelBox(i * 0.34, 1.24, -0.34, 0.26, 0.16, 0.18, lod === 0 ? 0.015 : 0, i % 2 === 0 ? "industrial_blue" : "safety_yellow");
        }
        // Under-desk lockable tool drawer chest
        root.mesh.bevelBox(0.66, 0.54, 0, 0.56, 0.58, 0.76, lod === 0 ? 0.02 : 0, "industrial_blue");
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
      const segs = lod === 0 ? 12 : 6;
      root.mesh.bevelBox(0, 0.06, 0, 0.84, 0.12, 0.52, 0.015, "cast_iron");
      root.mesh.bevelBox(0, 0.96, 0, 0.78, 1.68, 0.46, 0.02, "steel_light");
      root.mesh.bevelBox(0, 1.32, 0.24, 0.52, 0.36, 0.03, 0.01, "anodized_dark");
      root.mesh.box(0, 1.32, 0.258, 0.44, 0.28, 0.01, "led_cyan");
      root.mesh.cylinder(0.24, 0.96, 0.25, 0.045, 0.045, 0.06, segs, "z", "led_red");
      root.mesh.cylinder(0.08, 0.96, 0.25, 0.028, 0.028, 0.04, segs, "z", "led_green");
      root.mesh.cylinder(-0.26, 2.02, 0, 0.035, 0.04, 0.42, segs, "y", "chrome_polished");
      root.mesh.cylinder(-0.26, 2.26, 0, 0.06, 0.06, 0.14, segs, "y", "led_green");
      return root;
    },
  },

  // -------------------- WAREHOUSE (9 incl. charger) --------------------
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
          if (lod === 0) {
            // Yellow anti-impact forklift column protector boot
            root.mesh.bevelBox(sx, 0.22, sz, 0.18, 0.44, 0.18, 0.02, "safety_yellow");
          }
        }
        // True diagonal zig-zag end-frame steel truss bracing
        if (lod < 2) {
          for (let y = 0.5; y < H - 0.8; y += 1.0) {
            root.mesh.boxBeam([sx, y, -D / 2], [sx, y, D / 2], 0.04, 0.04, "steel_mid");
            if (lod === 0) {
              root.mesh.boxBeam([sx, y, -D / 2], [sx, y + 0.95, D / 2], 0.035, 0.035, "steel_mid");
            }
          }
        }
      }
      for (const ly of [0.16, 1.6, 3.04, 4.42]) {
        for (const sz of [-D / 2, D / 2]) root.mesh.bevelBox(0, ly, sz, W, 0.12, 0.075, lod === 0 ? 0.012 : 0, "safety_orange");
        if (lod < 2) {
          for (let dx = -1.0; dx <= 1.01; dx += 0.5) root.mesh.box(dx, ly + 0.02, 0, 0.06, 0.04, D - 0.08, "brushed_alu");
        }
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
        root.mesh.box(sx, 0.015, 0, 0.14, 0.03, 1.0, "wood_pallet");
        for (const sz of [-0.42, 0, 0.42]) root.mesh.box(sx, 0.075, sz, 0.14, 0.09, 0.14, "wood_pallet");
      }
      const planks = lod === 0 ? 6 : 3;
      for (let i = 0; i < planks; i++) {
        const z = -0.43 + (i / (planks - 1)) * 0.86;
        root.mesh.box(0, 0.135, z, 1.2, 0.03, 0.12, "wood_pallet");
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
      if (lod === 2) {
        root.mesh.box(0, 0.275, 0, 0.6, 0.55, 0.45, "cardboard");
        return root;
      }
      root.mesh.bevelBox(0, 0.275, 0, 0.6, 0.55, 0.45, 0.012, "cardboard");
      root.mesh.box(0, 0.553, 0, 0.59, 0.008, 0.06, "steel_light");
      root.mesh.box(0.14, 0.34, 0.228, 0.18, 0.12, 0.008, "white_paint");
      root.mesh.box(0.14, 0.34, 0.233, 0.13, 0.04, 0.004, "anodized_dark"); // Barcode strip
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
      const segs = lod === 0 ? 18 : 8;
      const root = new RigNode("forklift_counterbalance");
      // Chamfered main body + sculpted cast-iron counterweight
      root.mesh.bevelBox(0, 0.62, -0.08, 1.18, 0.68, 1.82, lod === 0 ? 0.07 : 0, "safety_yellow");
      root.mesh.bevelBox(0, 0.68, -1.04, 1.16, 0.78, 0.46, lod === 0 ? 0.11 : 0, "cast_iron");
      if (lod === 0) {
        // Rear radiator intake grille + tail lights + flush side trim band
        root.mesh.box(0, 0.72, -1.27, 0.74, 0.32, 0.03, "dark_grille");
        root.mesh.box(0, 0.64, -0.05, 1.21, 0.09, 1.45, "anodized_dark");
        for (const sx of [-0.46, 0.46]) {
          root.mesh.box(sx, 0.92, -1.24, 0.14, 0.09, 0.04, "led_red");
        }
        // Front LED worklights mounted on ROPS pillars
        for (const sx of [-0.52, 0.52]) root.mesh.bevelBox(sx, 1.82, 0.62, 0.12, 0.1, 0.1, 0.015, "headlight_warm");
        // Contoured operator seat + backrest + steering column + tilted steering wheel + hydraulic levers
        root.mesh.bevelBox(0, 1.04, -0.32, 0.48, 0.14, 0.44, 0.03, "rubber_black");
        root.mesh.bevelBox(0, 1.32, -0.5, 0.46, 0.44, 0.12, 0.03, "rubber_black");
        root.mesh.strut([0, 0.95, 0.46], [0, 1.36, 0.26], 0.038, 10, "anodized_dark");
        root.mesh.torus(0, 1.38, 0.24, 0.16, 0.024, 16, 6, "y", "rubber_black");
        root.mesh.strut([0.22, 1.02, 0.34], [0.22, 1.28, 0.28], 0.014, 6, "chrome_polished");
        root.mesh.strut([0.28, 1.02, 0.34], [0.28, 1.26, 0.28], 0.014, 6, "chrome_polished");
        root.mesh.box(0, 1.22, 0.42, 0.26, 0.14, 0.05, "led_cyan");
      } else {
        root.mesh.box(0, 1.18, -0.25, 0.52, 0.42, 0.46, "rubber_black");
      }

      // Sloped 4-pillar ROPS overhead safety cage + roof louver slats + glowing amber beacon
      for (const sx of [-0.52, 0.52]) {
        root.mesh.boxBeam([sx, 0.96, -0.82], [sx, 2.08, -0.68], 0.065, 0.065, "anodized_dark");
        root.mesh.boxBeam([sx, 0.96, 0.58], [sx, 2.08, 0.42], 0.065, 0.065, "anodized_dark");
        root.mesh.boxBeam([sx, 2.08, -0.68], [sx, 2.08, 0.42], 0.065, 0.065, "anodized_dark");
      }
      root.mesh.box(0, 2.1, -0.14, 1.12, 0.05, 1.18, "anodized_dark");
      if (lod === 0) {
        for (let z = -0.58; z <= 0.32; z += 0.18) root.mesh.box(0, 2.13, z, 1.0, 0.025, 0.04, "steel_mid");
      }
      root.mesh.cylinder(0.38, 2.22, -0.62, 0.062, 0.068, 0.14, segs, "y", "hazard_amber");

      // Articulated wheels with deep rubber tires & 6-lug rims
      for (const [wName, wx, wy, wz, wr] of [
        ["wheel_fl", -0.64, 0.3, 0.58, 0.3],
        ["wheel_fr", 0.64, 0.3, 0.58, 0.3],
        ["wheel_rl", -0.58, 0.24, -0.78, 0.24],
        ["wheel_rr", 0.58, 0.24, -0.78, 0.24],
      ]) {
        const wn = root.child(wName, [wx, wy, wz]);
        buildWheel(wn.mesh, 0, 0, 0, wr, 0.22, segs, lod);
      }

      // Dual-stage mast rails + chrome hydraulic lift & tilt cylinders + chain pulleys
      for (const sx of [-0.35, 0.35]) {
        root.mesh.bevelBox(sx, 1.58, 0.96, 0.11, 2.78, 0.16, lod === 0 ? 0.015 : 0, "anodized_dark");
        if (lod === 0) {
          root.mesh.cylinder(sx * 0.65, 1.4, 0.88, 0.042, 0.042, 2.1, 10, "y", "chrome_polished");
          root.mesh.strut([sx * 0.82, 0.66, 0.45], [sx * 0.82, 0.82, 0.94], 0.036, 8, "chrome_polished");
          root.mesh.cylinder(sx * 0.72, 2.92, 0.96, 0.09, 0.09, 0.05, 12, "x", "steel_light");
        }
      }
      root.mesh.box(0, 2.92, 0.96, 0.8, 0.1, 0.14, "anodized_dark");

      // Carriage + load backrest guard + tapered forged steel forks
      const carriage = root.child("carriage_lift", [0, 0.12, 1.05]);
      carriage.mesh.bevelBox(0, 0.34, 0, 0.98, 0.46, 0.09, lod === 0 ? 0.015 : 0, "steel_mid");
      if (lod === 0) {
        // Load backrest guard grid
        carriage.mesh.box(0, 0.84, -0.02, 0.96, 0.05, 0.05, "anodized_dark");
        for (let gx = -0.44; gx <= 0.45; gx += 0.22) carriage.mesh.box(gx, 0.62, -0.02, 0.04, 0.48, 0.04, "anodized_dark");
      }
      for (const sx of [-0.28, 0.28]) {
        carriage.mesh.box(sx, 0.28, 0.06, 0.11, 0.52, 0.05, "steel_dark");
        carriage.mesh.box(sx, 0.04, 0.62, 0.11, 0.05, 1.18, "steel_dark");
      }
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
      const segs = lod === 0 ? 18 : 8;
      const root = new RigNode("amr_carrier");
      root.mesh.bevelBox(0, 0.19, 0, 1.06, 0.26, 1.32, lod === 0 ? 0.055 : 0, "white_paint");
      root.mesh.bevelBox(0, 0.11, 0, 1.12, 0.07, 1.38, lod === 0 ? 0.02 : 0, "anodized_dark");
      // 360-degree Atlas teal & cyan telemetry perimeter LED strip
      root.mesh.box(0, 0.19, 0, 1.09, 0.035, 1.35, "atlas_teal");
      root.mesh.box(0, 0.24, 0.66, 0.68, 0.03, 0.03, "led_cyan");
      root.mesh.box(0, 0.24, -0.66, 0.68, 0.03, 0.03, "led_red");
      // Recessed front & rear LIDAR laser safety scanners
      root.mesh.cylinder(0, 0.16, 0.65, 0.085, 0.085, 0.09, segs, "y", "anodized_dark");
      if (lod === 0) {
        root.mesh.cylinder(0, 0.16, 0.65, 0.089, 0.089, 0.03, segs, "y", "glass_tinted");
        root.mesh.cylinder(0, 0.16, -0.65, 0.075, 0.075, 0.08, segs, "y", "anodized_dark");
      }
      wheelSet(root.mesh, [[-0.5, 0.11, 0], [0.5, 0.11, 0]], 0.11, 0.08, segs, lod);
      const deck = root.child("lift_deck", [0, 0.34, 0]);
      deck.mesh.bevelBox(0, 0, 0, 0.9, 0.06, 1.06, lod === 0 ? 0.015 : 0, "brushed_alu");
      if (lod === 0) {
        deck.mesh.cylinder(0, -0.05, 0, 0.14, 0.14, 0.09, segs, "y", "chrome_polished");
        for (const [cx, cz] of [[-0.36, -0.44], [0.36, -0.44], [-0.36, 0.44], [0.36, 0.44]]) {
          deck.mesh.cylinder(cx, 0.04, cz, 0.04, 0.04, 0.025, 8, "y", "rubber_black");
        }
      }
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
      const segs = lod === 0 ? 14 : 6;
      const root = new RigNode("agv_tugger");
      root.mesh.bevelBox(0, 0.36, 0, 0.96, 0.54, 1.74, lod === 0 ? 0.05 : 0, "safety_orange");
      root.mesh.bevelBox(0, 0.78, 0.38, 0.86, 0.38, 0.72, lod === 0 ? 0.04 : 0, "anodized_dark");
      root.mesh.bevelBox(0, 0.16, 0.9, 0.98, 0.14, 0.12, lod === 0 ? 0.025 : 0, "safety_yellow");
      root.mesh.box(0, 0.32, -0.92, 0.18, 0.12, 0.22, "steel_mid");
      root.mesh.cylinder(0, 1.08, 0.38, 0.06, 0.06, 0.16, segs, "y", "led_green");
      if (lod === 0) {
        root.mesh.box(0, 0.82, 0.75, 0.52, 0.16, 0.02, "led_cyan");
        for (const sx of [-0.34, 0.34]) root.mesh.cylinder(sx, 0.48, 0.88, 0.05, 0.05, 0.04, 10, "z", "headlight_warm");
      }
      wheelSet(root.mesh, [[-0.48, 0.18, 0.52], [0.48, 0.18, 0.52], [-0.48, 0.18, -0.52], [0.48, 0.18, -0.52]], 0.18, 0.14, segs, lod);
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
      const segs = lod === 0 ? 14 : 6;
      const root = new RigNode("asrs_stacker_crane");
      root.mesh.bevelBox(0, 0.24, 0, 1.12, 0.44, 2.86, lod === 0 ? 0.04 : 0, "cast_iron");
      // Twin-post lattice mast with diagonal bracing
      for (const sz of [-0.76, -0.34]) root.mesh.box(0, 3.85, sz, 0.16, 7.2, 0.16, "safety_yellow");
      if (lod === 0) {
        for (let y = 0.6; y < 7.0; y += 0.9) {
          root.mesh.boxBeam([0, y, -0.76], [0, y + 0.85, -0.34], 0.06, 0.06, "anodized_dark");
          root.mesh.boxBeam([0, y, -0.34], [0, y + 0.85, -0.76], 0.06, 0.06, "anodized_dark");
        }
        // Floor rail guide wheels
        for (const sz of [-1.2, 1.2]) root.mesh.cylinder(0, 0.18, sz, 0.18, 0.18, 0.28, segs, "x", "brushed_alu");
        // Hoist motor drum & top pulley
        root.mesh.cylinder(0, 7.62, -0.55, 0.22, 0.22, 0.42, segs, "x", "industrial_blue");
      }
      root.mesh.bevelBox(0, 7.45, 0, 0.92, 0.24, 2.45, lod === 0 ? 0.03 : 0, "steel_mid");
      if (lod < 2) {
        root.mesh.bevelBox(0, 0.62, 1.05, 0.8, 0.78, 0.54, lod === 0 ? 0.03 : 0, "industrial_blue");
        root.mesh.box(0, 0.82, 1.33, 0.36, 0.22, 0.02, "led_cyan");
      }
      const elev = root.child("elevator_platform", [0, 0.6, 0]);
      elev.mesh.bevelBox(0, 0, 0.15, 1.08, 0.18, 1.44, lod === 0 ? 0.02 : 0, "steel_mid");
      const fork = elev.child("telescopic_fork", [0, 0.1, 0]);
      fork.mesh.bevelBox(0, 0, -0.24, 1.2, 0.08, 0.2, lod === 0 ? 0.012 : 0, "safety_orange");
      fork.mesh.bevelBox(0, 0, 0.24, 1.2, 0.08, 0.2, lod === 0 ? 0.012 : 0, "safety_orange");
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
        root.mesh.bevelBox(sx, 2.4, 0.35, 0.45, 3.6, 0.48, lod === 0 ? 0.03 : 0, "anodized_dark");
        root.mesh.bevelBox(sx * 0.84, 0.85, 0.62, 0.26, 0.48, 0.2, lod === 0 ? 0.025 : 0, "rubber_black");
      }
      root.mesh.bevelBox(0, 4.35, 0.35, 4.02, 0.46, 0.58, lod === 0 ? 0.03 : 0, "industrial_blue");
      if (lod === 0) {
        // Dock traffic light + safety bollards
        root.mesh.box(1.75, 3.3, 0.62, 0.18, 0.42, 0.12, "anodized_dark");
        root.mesh.cylinder(1.75, 3.4, 0.69, 0.045, 0.045, 0.04, 10, "z", "led_red");
        root.mesh.cylinder(1.75, 3.2, 0.69, 0.045, 0.045, 0.04, 10, "z", "led_green");
        for (const sx of [-2.05, 2.05]) root.mesh.cylinder(sx, 0.55, 0.72, 0.09, 0.09, 1.1, 10, "y", "safety_yellow");
      }
      const door = root.child("overhead_door", [0, 1.65, 0.25]);
      door.mesh.box(0, 0.9, 0, 3.0, 2.8, 0.08, "steel_light");
      if (lod === 0) {
        for (let py = -0.1; py <= 1.9; py += 0.5) door.mesh.box(0, py, 0.045, 2.98, 0.025, 0.015, "steel_mid");
        door.mesh.box(-0.7, 1.15, 0.05, 0.56, 0.34, 0.025, "glass_tinted");
        door.mesh.box(0.7, 1.15, 0.05, 0.56, 0.34, 0.025, "glass_tinted");
      }
      const leveler = root.child("dock_leveler", [0, 1.21, 0.45]);
      leveler.mesh.bevelBox(0, 0, 0.25, 2.12, 0.08, 0.74, lod === 0 ? 0.012 : 0, "safety_yellow");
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
      const segs = lod === 0 ? 18 : 8;
      const root = new RigNode("utility_van");
      root.mesh.bevelBox(0, 0.42, 0, 2.02, 0.28, 5.4, lod === 0 ? 0.04 : 0, "steel_dark");
      root.mesh.bevelBox(0, 1.48, -0.55, 2.06, 1.88, 3.85, lod === 0 ? 0.08 : 0, "white_paint");
      root.mesh.taperBox(0, 1.42, 1.92, 2.02, 1.24, 1.86, 0.88, 1.72, "white_paint");
      root.mesh.box(0, 1.66, 2.4, 1.78, 0.68, 0.08, "glass_tinted");
      root.mesh.bevelBox(0, 0.92, 2.64, 1.62, 0.38, 0.16, lod === 0 ? 0.03 : 0, "anodized_dark");
      if (lod === 0) {
        root.mesh.box(0, 1.48, -0.55, 2.09, 0.16, 3.6, "atlas_teal");
        for (const sx of [-0.74, 0.74]) {
          root.mesh.bevelBox(sx, 1.0, 2.66, 0.28, 0.16, 0.08, 0.015, "headlight_warm");
          root.mesh.box(sx, 1.0, -2.52, 0.16, 0.34, 0.06, "led_red");
          // Side mirrors
          root.mesh.strut([sx * 1.38, 1.56, 1.95], [sx * 1.55, 1.6, 2.02], 0.018, 6, "anodized_dark");
          root.mesh.bevelBox(sx * 1.58, 1.62, 2.02, 0.1, 0.26, 0.14, 0.015, "anodized_dark");
        }
        // Side cabin windows
        for (const sx of [-1.02, 1.02]) root.mesh.box(sx, 1.66, 1.58, 0.04, 0.62, 0.92, "glass_tinted");
      }
      wheelSet(root.mesh, [[-0.96, 0.38, 1.65], [0.96, 0.38, 1.65], [-0.96, 0.38, -1.65], [0.96, 0.38, -1.65]], 0.38, 0.26, segs, lod);
      const door = root.child("rear_door_left", [-0.98, 1.48, -2.48]);
      door.mesh.bevelBox(0.48, 0, 0, 0.96, 1.76, 0.06, lod === 0 ? 0.015 : 0, "steel_light");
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
      const segs = lod === 0 ? 18 : 8;
      const root = new RigNode("rigid_truck");
      root.mesh.bevelBox(0, 0.86, -0.1, 2.25, 0.36, 7.8, lod === 0 ? 0.04 : 0, "cast_iron");
      // Sculpted aerodynamic cab + wind deflector
      root.mesh.bevelBox(0, 2.05, 2.85, 2.42, 2.05, 2.1, lod === 0 ? 0.09 : 0, "safety_orange");
      root.mesh.taperBox(0, 3.3, 2.75, 2.34, 1.8, 2.18, 0.72, 0.5, "white_paint");
      root.mesh.box(0, 2.38, 3.88, 2.18, 0.78, 0.08, "glass_tinted");
      root.mesh.bevelBox(0, 1.38, 3.92, 1.88, 0.52, 0.09, lod === 0 ? 0.02 : 0, "dark_grille");
      // Cargo box with brushed aluminum corner extrusions & Atlas livery
      root.mesh.bevelBox(0, 2.48, -1.05, 2.48, 2.65, 5.6, lod === 0 ? 0.06 : 0, "white_paint");
      root.mesh.box(0, 2.48, -1.05, 2.51, 0.28, 5.4, "atlas_teal");
      if (lod === 0) {
        // Headlights, front bumper, chrome fuel tank, side mirrors, side underrun bars
        root.mesh.bevelBox(0, 0.94, 3.94, 2.44, 0.34, 0.22, 0.03, "anodized_dark");
        for (const sx of [-0.94, 0.94]) {
          root.mesh.bevelBox(sx, 0.98, 4.04, 0.32, 0.16, 0.06, 0.015, "headlight_warm");
          root.mesh.box(sx * 1.1, 0.84, -3.92, 0.28, 0.14, 0.06, "led_red");
          root.mesh.strut([sx * 1.28, 2.32, 3.55], [sx * 1.44, 2.36, 3.64], 0.02, 6, "anodized_dark");
          root.mesh.bevelBox(sx * 1.48, 2.34, 3.64, 0.1, 0.38, 0.16, 0.015, "anodized_dark");
        }
        for (let gy = 1.2; gy <= 1.56; gy += 0.09) root.mesh.box(0, gy, 3.97, 1.72, 0.022, 0.02, "chrome_polished");
        root.mesh.cylinder(1.06, 0.82, 0.45, 0.28, 0.28, 1.35, segs, "z", "brushed_alu"); // Fuel tank
        for (const sx of [-1.22, 1.22]) root.mesh.box(sx, 2.34, 2.95, 0.04, 0.72, 1.25, "glass_tinted");
      }
      wheelSet(root.mesh, [[-1.12, 0.52, 2.75], [1.12, 0.52, 2.75], [-1.12, 0.52, -2.35], [1.12, 0.52, -2.35]], 0.52, 0.32, segs, lod);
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
      const segs = lod === 0 ? 18 : 8;
      const root = new RigNode("tractor_unit");
      root.mesh.bevelBox(0, 0.88, -0.2, 2.1, 0.38, 6.2, lod === 0 ? 0.04 : 0, "cast_iron");
      root.mesh.bevelBox(0, 2.15, 1.45, 2.48, 2.2, 2.75, lod === 0 ? 0.1 : 0, "industrial_blue");
      root.mesh.taperBox(0, 3.48, 1.25, 2.42, 2.2, 2.2, 0.9, 0.62, "white_paint");
      root.mesh.box(0, 2.45, 2.84, 2.22, 0.82, 0.08, "glass_tinted");
      root.mesh.cylinder(0, 1.18, -1.75, 0.54, 0.54, 0.14, segs, "y", "steel_mid");
      if (lod === 0) {
        // Chrome radiator grille bars, LED headlights, amber cab roof markers, twin chrome fuel tanks & exhaust stacks
        root.mesh.bevelBox(0, 1.5, 2.84, 1.88, 0.72, 0.08, 0.02, "dark_grille");
        for (let gy = 1.24; gy <= 1.76; gy += 0.1) root.mesh.box(0, gy, 2.89, 1.72, 0.026, 0.02, "chrome_polished");
        root.mesh.bevelBox(0, 0.96, 2.9, 2.48, 0.36, 0.24, 0.03, "anodized_dark");
        for (const sx of [-0.94, 0.94]) {
          root.mesh.bevelBox(sx, 1.0, 3.01, 0.34, 0.18, 0.06, 0.015, "headlight_warm");
          root.mesh.cylinder(sx * 1.14, 0.88, -0.25, 0.3, 0.3, 1.45, segs, "z", "chrome_polished");
          root.mesh.strut([sx * 1.32, 2.4, 2.4], [sx * 1.48, 2.44, 2.48], 0.02, 6, "chrome_polished");
          root.mesh.bevelBox(sx * 1.52, 2.4, 2.48, 0.1, 0.42, 0.16, 0.015, "anodized_dark");
        }
        for (const mx of [-0.6, 0, 0.6]) root.mesh.box(mx, 3.24, 2.42, 0.14, 0.06, 0.06, "hazard_amber");
        for (const sx of [-1.26, 1.26]) {
          root.mesh.cylinder(sx, 2.35, 0.12, 0.075, 0.075, 2.45, segs, "y", "chrome_polished");
          root.mesh.box(sx * 0.99, 2.42, 1.75, 0.04, 0.74, 1.15, "glass_tinted");
        }
      } else if (lod === 1) {
        root.mesh.cylinder(-1.26, 2.2, 0.15, 0.07, 0.07, 2.2, segs, "y", "chrome_polished");
        root.mesh.cylinder(1.26, 2.2, 0.15, 0.07, 0.07, 2.2, segs, "y", "chrome_polished");
      }
      wheelSet(root.mesh, [
        [-1.16, 0.52, 1.9], [1.16, 0.52, 1.9],
        [-1.16, 0.52, -1.25], [1.16, 0.52, -1.25],
        [-1.16, 0.52, -2.5], [1.16, 0.52, -2.5],
      ], 0.52, 0.34, segs, lod);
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
      const segs = lod === 0 ? 16 : 8;
      const root = new RigNode("semi_trailer");
      root.mesh.box(0, 1.18, 0, 2.46, 0.28, 13.5, "cast_iron");
      root.mesh.bevelBox(0, 2.68, 0, 2.52, 2.75, 13.6, lod === 0 ? 0.06 : 0, "white_paint");
      root.mesh.box(0, 2.7, 0, 2.56, 0.32, 13.0, "industrial_blue");
      if (lod === 0) {
        // Side underrun aerodynamic skirts, reflective marker strip, vertical structural panel ribs
        for (const sx of [-1.25, 1.25]) {
          root.mesh.box(sx, 0.9, 0.2, 0.06, 0.44, 5.8, "steel_mid");
          for (let z = -6.0; z <= 6.0; z += 1.5) root.mesh.box(sx * 1.015, 2.68, z, 0.025, 2.55, 0.06, "steel_light");
        }
        // Front refrigeration / bulkhead header unit
        root.mesh.bevelBox(0, 3.25, 6.96, 1.85, 1.1, 0.38, 0.04, "steel_light");
        root.mesh.box(0, 3.25, 7.16, 1.35, 0.62, 0.04, "dark_grille");
        // Rear bumper + tail lights
        root.mesh.box(0, 0.72, -6.82, 2.44, 0.18, 0.16, "anodized_dark");
        for (const sx of [-0.95, 0.95]) root.mesh.box(sx, 0.92, -6.84, 0.34, 0.14, 0.05, "led_red");
      }
      for (const sx of [-0.88, 0.88]) {
        root.mesh.box(sx, 0.62, 3.6, 0.16, 1.0, 0.16, "steel_mid");
        if (lod === 0) root.mesh.box(sx, 0.12, 3.6, 0.34, 0.08, 0.38, "cast_iron");
      }
      wheelSet(root.mesh, [
        [-1.16, 0.52, -3.5], [1.16, 0.52, -3.5],
        [-1.16, 0.52, -4.8], [1.16, 0.52, -4.8],
        [-1.16, 0.52, -6.1], [1.16, 0.52, -6.1],
      ], 0.52, 0.34, segs, lod);
      const doors = root.child("rear_doors", [-1.22, 2.68, -6.82]);
      doors.mesh.box(1.22, 0, 0, 2.42, 2.62, 0.08, "steel_light");
      if (lod === 0) {
        for (const rx of [0.65, 1.05, 1.39, 1.79]) doors.mesh.cylinder(rx, 0, -0.06, 0.018, 0.018, 2.45, 8, "y", "chrome_polished");
      }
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
      const segs = lod === 0 ? 12 : 5;
      const root = new RigNode("road_signal");
      if (lod === 2) {
        root.mesh.box(0, 2.4, 0, 0.22, 4.8, 0.22, "steel_mid");
        root.mesh.box(0.85, 4.7, 0, 1.85, 0.16, 0.16, "steel_mid");
        root.mesh.box(1.55, 4.35, 0.06, 0.38, 0.96, 0.28, "steel_dark");
        root.mesh.box(1.55, 4.35, 0.22, 0.2, 0.72, 0.04, "led_green");
        return root;
      }
      root.mesh.bevelBox(0, 0.18, 0, 0.65, 0.36, 0.65, 0.03, "concrete");
      root.mesh.cylinder(0, 2.6, 0, 0.1, 0.13, 4.8, segs, "y", "brushed_alu");
      root.mesh.boxBeam([0, 4.7, 0], [1.78, 4.7, 0], 0.14, 0.14, "brushed_alu");
      if (lod === 0) root.mesh.boxBeam([0.08, 4.0, 0], [0.85, 4.7, 0], 0.08, 0.08, "steel_mid");
      root.mesh.bevelBox(1.55, 4.35, 0.06, 0.38, 0.98, 0.28, 0.02, "anodized_dark");
      root.mesh.cylinder(1.55, 4.65, 0.21, 0.1, 0.1, 0.06, segs, "z", "led_red");
      root.mesh.cylinder(1.55, 4.35, 0.21, 0.1, 0.1, 0.06, segs, "z", "hazard_amber");
      root.mesh.cylinder(1.55, 4.05, 0.21, 0.1, 0.1, 0.06, segs, "z", "led_green");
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
      root.mesh.box(0, H / 2, 0, L - 0.14, H - 0.14, W - 0.12, "atlas_teal");
      // Heavy structural corner posts & 8 ISO twist-lock corner castings
      for (const sx of [-L / 2 + 0.08, L / 2 - 0.08]) {
        for (const sz of [-W / 2 + 0.08, W / 2 - 0.08]) {
          root.mesh.box(sx, H / 2, sz, 0.16, H, 0.16, "steel_dark");
          if (lod === 0) {
            root.mesh.bevelBox(sx, 0.09, sz, 0.19, 0.18, 0.19, 0.015, "cast_iron");
            root.mesh.bevelBox(sx, H - 0.09, sz, 0.19, 0.18, 0.19, 0.015, "cast_iron");
          }
        }
      }
      root.mesh.box(0, H - 0.08, 0, L, 0.16, W, "atlas_teal");
      root.mesh.box(0, 0.08, 0, L, 0.16, W, "cast_iron");
      if (lod === 0) {
        // Full side & roof corrugated steel ribs
        for (let x = -2.64; x <= 2.65; x += 0.34) {
          root.mesh.box(x, H / 2, W / 2 - 0.01, 0.14, H - 0.34, 0.08, "atlas_teal");
          root.mesh.box(x, H / 2, -W / 2 + 0.01, 0.14, H - 0.34, 0.08, "atlas_teal");
          root.mesh.box(x, H + 0.015, 0, 0.14, 0.04, W - 0.34, "atlas_teal");
        }
        // Rear cargo door chrome locking rods + gasket center seam + ID plate
        root.mesh.box(L / 2 + 0.01, H / 2, 0, 0.03, H - 0.22, 0.04, "rubber_black");
        for (const sz of [-0.75, -0.35, 0.35, 0.75]) {
          root.mesh.cylinder(L / 2 + 0.04, H / 2, sz, 0.02, 0.02, H - 0.36, 8, "y", "chrome_polished");
        }
        root.mesh.box(1.85, 2.05, W / 2 + 0.038, 1.05, 0.42, 0.01, "white_paint");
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
      const segs = lod === 0 ? 14 : 6;
      const root = new RigNode("container_vessel");
      const L = 44, W = 11.5;
      root.mesh.bevelBox(-2, 2.8, 0, L * 0.84, 4.4, W, lod === 0 ? 0.25 : 0, "hull_navy");
      root.mesh.box(-2, 0.7, 0, L * 0.84, 1.4, W + 0.12, "chassis_red");
      // Flared tapered bow + underwater red bulbous bow
      root.mesh.taperBox(L * 0.41, 2.8, 0, 8.8, W, 3.2, 2.2, 4.4, "hull_navy");
      if (lod === 0) {
        root.mesh.sphere(L * 0.51, 0.9, 0, 1.35, 14, 8, "chassis_red");
        // Deck cargo bay coamings & hatch covers + lashing bridges
        for (const bx of [-8.5, -0.5, 7.5]) {
          root.mesh.bevelBox(bx, 5.38, 0, 6.8, 0.42, W - 1.2, 0.08, "steel_mid");
          root.mesh.box(bx + 3.8, 6.1, 0, 0.45, 1.8, W - 1.0, "steel_dark");
        }
        // Deck perimeter handrails & free-fall orange lifeboats on stern davits
        root.mesh.railing([[-13, 5.25, W / 2 - 0.2], [15, 5.25, W / 2 - 0.2]], 1.05, "white_paint", 5);
        root.mesh.railing([[-13, 5.25, -W / 2 + 0.2], [15, 5.25, -W / 2 + 0.2]], 1.05, "white_paint", 5);
        for (const sz of [-W * 0.46, W * 0.46]) {
          root.mesh.cylinder(-17.5, 7.2, sz, 0.55, 0.55, 3.4, 10, "x", "safety_orange");
        }
      }
      root.mesh.box(-2, 5.1, 0, L * 0.84, 0.28, W + 0.22, "steel_light");
      // Stepped accommodation superstructure + panoramic bridge wings + funnel & radar mast
      root.mesh.bevelBox(-17.5, 8.2, 0, 6.2, 6.0, W * 0.82, lod === 0 ? 0.14 : 0, "white_paint");
      root.mesh.bevelBox(-17.5, 11.8, 0, 5.6, 1.5, W * 1.12, lod === 0 ? 0.12 : 0, "white_paint");
      root.mesh.box(-14.65, 11.85, 0, 0.2, 0.92, W * 1.02, "glass_tinted");
      if (lod === 0) {
        for (const wy of [7.0, 8.5, 10.0]) root.mesh.box(-14.35, wy, 0, 0.1, 0.55, W * 0.68, "glass_tinted");
        root.mesh.cylinder(-19.5, 15.2, 0.4, 0.32, 0.32, 1.2, segs, "y", "anodized_dark");
        root.mesh.cylinder(-19.5, 15.2, -0.4, 0.32, 0.32, 1.2, segs, "y", "anodized_dark");
      }
      root.mesh.bevelBox(-19.5, 13.6, 0, 2.3, 3.0, 2.5, lod === 0 ? 0.12 : 0, "safety_orange");
      if (lod < 2) {
        root.mesh.cylinder(-17.5, 14.5, 0, 0.18, 0.26, 4.0, segs, "y", "white_paint");
        root.mesh.box(-17.5, 15.7, 0, 0.26, 0.24, 3.8, "white_paint");
        root.mesh.box(-17.5, 16.6, 0, 0.18, 0.16, 2.2, "anodized_dark"); // X-band radar scanner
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
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("sts_quay_crane");
      for (const sx of [-4.2, 4.2]) {
        // Portal sill beam + 4-wheel bogie clusters + leg diagonal X-bracing
        root.mesh.bevelBox(sx, 0.92, 0, 1.45, 1.25, 9.6, lod === 0 ? 0.08 : 0, "cast_iron");
        for (const sz of [-3.6, 3.6]) {
          root.mesh.bevelBox(sx, 7.6, sz, 0.84, 14.2, 0.84, lod === 0 ? 0.06 : 0, "safety_orange");
          if (lod === 0) {
            // Articulated quay rail wheel bogies & end buffers
            for (const wz of [-0.95, 0, 0.95]) {
              root.mesh.cylinder(sx, 0.36, sz + wz * 0.7, 0.36, 0.36, 0.42, segs, "x", "brushed_alu");
            }
          }
        }
        // Horizontal portal tie beam + diagonal truss braces
        root.mesh.box(sx, 8.2, 0, 0.65, 0.72, 7.8, "safety_orange");
        if (lod < 2) {
          root.mesh.boxBeam([sx, 1.5, -3.6], [sx, 8.2, 3.6], 0.36, 0.36, "safety_orange");
          root.mesh.boxBeam([sx, 1.5, 3.6], [sx, 8.2, -3.6], 0.36, 0.36, "safety_orange");
          root.mesh.boxBeam([sx, 8.2, -3.6], [sx, 14.6, 3.6], 0.32, 0.32, "safety_orange");
          root.mesh.boxBeam([sx, 8.2, 3.6], [sx, 14.6, -3.6], 0.32, 0.32, "safety_orange");
        }
        // Main cantilevered waterside boom & landside backreach girders
        root.mesh.bevelBox(sx, 14.6, -5.5, 0.78, 1.18, 28.0, lod === 0 ? 0.06 : 0, "safety_orange");
        // Angled A-frame apex towers
        root.mesh.boxBeam([sx, 14.8, -3.4], [sx, 22.5, 0], 0.56, 0.56, "safety_orange");
        root.mesh.boxBeam([sx, 14.8, 3.4], [sx, 22.5, 0], 0.56, 0.56, "safety_orange");
        // True diagonal forestay & backstay steel tension tie-rods from apex to boom!
        if (lod < 2) {
          root.mesh.strut([sx, 22.4, 0], [sx, 15.1, -18.8], 0.12, segs, "steel_light");
          root.mesh.strut([sx, 22.4, 0], [sx, 15.1, -11.5], 0.11, segs, "steel_light");
          root.mesh.strut([sx, 22.4, 0], [sx, 15.1, 8.2], 0.12, segs, "steel_light");
        }
      }
      // Cross-girders, apex headbeam & machinery house with cooling louvers + warning beacons
      root.mesh.bevelBox(0, 14.6, 0, 9.2, 1.12, 7.8, lod === 0 ? 0.08 : 0, "safety_orange");
      root.mesh.bevelBox(0, 22.5, 0, 9.2, 0.72, 0.84, lod === 0 ? 0.06 : 0, "white_paint");
      root.mesh.bevelBox(0, 16.5, 4.2, 5.4, 2.55, 4.8, lod === 0 ? 0.1 : 0, "white_paint");
      if (lod === 0) {
        // Transverse portal cross-bracing & boom end bumper
        root.mesh.boxBeam([-4.2, 8.2, -3.6], [4.2, 8.2, -3.6], 0.55, 0.55, "white_paint");
        root.mesh.boxBeam([-4.2, 8.2, 3.6], [4.2, 8.2, 3.6], 0.55, 0.55, "white_paint");
        root.mesh.boxBeam([-4.2, 14.6, -18.8], [4.2, 14.6, -18.8], 0.65, 0.75, "safety_yellow");
        root.mesh.boxBeam([-4.2, 14.6, 8.2], [4.2, 14.6, 8.2], 0.65, 0.75, "safety_yellow");
        // Machinery house louvers, HVAC & red aviation obstruction beacons
        for (const sx of [-2.72, 2.72]) root.mesh.box(sx, 16.6, 4.2, 0.06, 1.2, 2.8, "dark_grille");
        root.mesh.cylinder(-4.2, 23.1, 0, 0.18, 0.18, 0.36, 10, "y", "led_red");
        root.mesh.cylinder(4.2, 23.1, 0, 0.18, 0.18, 0.36, 10, "y", "led_red");
        // Boom catwalk railings
        root.mesh.railing([[4.75, 15.2, -18.4], [4.75, 15.2, 8.0]], 1.1, "safety_yellow", 5);
      } else if (lod === 1) {
        root.mesh.box(0, 14.6, -18.5, 9.2, 0.75, 0.75, "safety_yellow");
      }

      // Detailed trolley carriage with glass operator cabin & wheels
      const trolley = root.child("trolley_car", [0, 13.8, -11]);
      trolley.mesh.bevelBox(0, 0, 0, 8.6, 0.85, 3.0, lod === 0 ? 0.06 : 0, "steel_dark");
      trolley.mesh.bevelBox(0, -1.05, 0.2, 2.4, 1.35, 2.2, lod === 0 ? 0.08 : 0, "white_paint");
      trolley.mesh.box(0, -1.15, 0.25, 2.46, 0.92, 2.26, "glass_tinted");
      if (lod === 0) {
        for (const sx of [-3.9, 3.9]) {
          for (const sz of [-1.1, 1.1]) trolley.mesh.cylinder(sx, 0.35, sz, 0.28, 0.28, 0.24, 10, "x", "chrome_polished");
        }
      }

      // Telescopic ISO spreader with 4 wire ropes & twist-lock corner flippers
      const spreader = trolley.child("spreader_beam", [0, -6.5, 0]);
      spreader.mesh.bevelBox(0, 0, 0, 6.25, 0.56, 2.52, lod === 0 ? 0.05 : 0, "safety_yellow");
      for (const sx of [-2.55, 2.55]) {
        for (const sz of [-0.92, 0.92]) {
          spreader.mesh.strut([sx, 0.28, sz], [sx, 6.2, sz], 0.045, 6, "chrome_polished");
          if (lod === 0) spreader.mesh.box(sx * 1.14, -0.35, sz * 1.18, 0.28, 0.28, 0.28, "anodized_dark");
        }
      }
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
      const segs = lod === 0 ? 16 : 6;
      const root = new RigNode("rtg_yard_crane");
      for (const sx of [-7.2, 7.2]) {
        root.mesh.bevelBox(sx, 1.18, 0, 1.48, 1.18, 8.2, lod === 0 ? 0.08 : 0, "cast_iron");
        for (const sz of [-3.0, 3.0]) {
          // A-frame angled legs
          root.mesh.boxBeam([sx, 1.5, sz], [sx, 12.1, sz * 0.92], 0.68, 0.68, "safety_yellow");
          buildWheel(root.mesh, sx, 0.74, sz, 0.74, 0.52, segs, lod);
        }
        if (lod === 0) {
          // Extra mid tires & X-brace
          buildWheel(root.mesh, sx, 0.74, -1.4, 0.74, 0.52, segs, lod);
          buildWheel(root.mesh, sx, 0.74, 1.4, 0.74, 0.52, segs, lod);
          root.mesh.boxBeam([sx, 2.2, -2.9], [sx, 11.4, 2.9], 0.3, 0.3, "anodized_dark");
          root.mesh.boxBeam([sx, 2.2, 2.9], [sx, 11.4, -2.9], 0.3, 0.3, "anodized_dark");
        }
      }
      root.mesh.bevelBox(0, 12.1, -2.8, 15.8, 0.98, 0.76, lod === 0 ? 0.06 : 0, "safety_yellow");
      root.mesh.bevelBox(0, 12.1, 2.8, 15.8, 0.98, 0.76, lod === 0 ? 0.06 : 0, "safety_yellow");
      // Diesel genset house + exhaust
      root.mesh.bevelBox(-7.2, 2.48, 0, 1.72, 1.48, 3.4, lod === 0 ? 0.06 : 0, "industrial_blue");
      if (lod === 0) {
        root.mesh.box(-8.08, 2.48, 0, 0.05, 0.82, 2.2, "dark_grille");
        root.mesh.cylinder(-7.2, 3.65, -1.2, 0.1, 0.1, 0.95, 10, "y", "chrome_polished");
      }
      const trolley = root.child("rtg_trolley", [0, 11.2, 0]);
      trolley.mesh.bevelBox(0, 0, 0, 3.1, 0.88, 6.2, lod === 0 ? 0.06 : 0, "steel_mid");
      trolley.mesh.bevelBox(0, -1.0, 2.4, 1.8, 1.25, 1.8, lod === 0 ? 0.06 : 0, "glass_tinted");
      const spreader = trolley.child("rtg_spreader", [0, -5.0, 0]);
      spreader.mesh.bevelBox(0, 0, 0, 2.52, 0.52, 6.12, lod === 0 ? 0.05 : 0, "safety_orange");
      for (const sx of [-0.9, 0.9]) {
        for (const sz of [-2.4, 2.4]) spreader.mesh.strut([sx, 0.25, sz], [sx, 4.7, sz], 0.04, 6, "chrome_polished");
      }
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
      const segs = lod === 0 ? 16 : 6;
      const root = new RigNode("terminal_tractor");
      root.mesh.bevelBox(0, 0.72, 0, 2.25, 0.42, 4.9, lod === 0 ? 0.04 : 0, "cast_iron");
      // Offset single-operator port cab with panoramic wrap windows & beacon
      root.mesh.bevelBox(-0.32, 1.98, 1.25, 1.56, 2.05, 1.78, lod === 0 ? 0.08 : 0, "white_paint");
      root.mesh.box(-0.32, 2.32, 2.15, 1.38, 0.76, 0.08, "glass_tinted");
      root.mesh.box(-0.32, 2.32, 0.34, 1.28, 0.72, 0.08, "glass_tinted");
      root.mesh.bevelBox(0.55, 1.35, 1.25, 0.86, 0.84, 1.54, lod === 0 ? 0.05 : 0, "safety_yellow");
      root.mesh.cylinder(0, 1.12, -1.45, 0.48, 0.48, 0.16, segs, "y", "safety_orange");
      if (lod === 0) {
        root.mesh.cylinder(-0.32, 3.12, 1.25, 0.08, 0.09, 0.16, 10, "y", "hazard_amber");
        for (const sx of [-0.82, 0.82]) root.mesh.bevelBox(sx, 0.88, 2.46, 0.24, 0.14, 0.06, 0.015, "headlight_warm");
        root.mesh.cylinder(0.88, 2.15, 0.48, 0.06, 0.06, 1.65, 10, "y", "chrome_polished");
      }
      wheelSet(root.mesh, [[-1.08, 0.48, 1.45], [1.08, 0.48, 1.45], [-1.08, 0.48, -1.45], [1.08, 0.48, -1.45]], 0.48, 0.34, segs, lod);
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
      const segs = lod === 0 ? 18 : 8;
      const root = new RigNode("rail_locomotive");
      // Heavy steel sill frame + yellow side reflective band + underbody diesel fuel tank
      root.mesh.bevelBox(0, 1.16, 0, 3.06, 0.46, 14.85, lod === 0 ? 0.05 : 0, "cast_iron");
      root.mesh.box(0, 1.18, 0, 3.1, 0.12, 14.6, "safety_yellow");
      root.mesh.bevelBox(0, 0.62, 0, 2.18, 0.72, 4.6, lod === 0 ? 0.09 : 0, "anodized_dark");
      // Long engine hood (chamfered) + dynamic brake blisters + radiator louvers + 3 roof fans + exhaust
      root.mesh.bevelBox(0, 2.56, -1.55, 2.44, 2.36, 10.6, lod === 0 ? 0.14 : 0, "industrial_blue");
      // Wide-nose sculpted operator cab + short nose hood
      root.mesh.bevelBox(0, 2.86, 4.9, 2.94, 2.66, 2.88, lod === 0 ? 0.14 : 0, "safety_orange");
      root.mesh.bevelBox(0, 2.2, 6.72, 2.46, 1.24, 1.02, lod === 0 ? 0.12 : 0, "safety_orange");
      // Angled split windshields + side cab windows + illuminated number boards + headlights
      root.mesh.box(-0.62, 3.24, 6.35, 1.08, 0.78, 0.08, "glass_tinted");
      root.mesh.box(0.62, 3.24, 6.35, 1.08, 0.78, 0.08, "glass_tinted");
      root.mesh.box(0, 3.88, 6.32, 0.56, 0.24, 0.1, "headlight_warm");
      // Couplers
      root.mesh.bevelBox(0, 0.88, 7.58, 0.46, 0.36, 0.48, lod === 0 ? 0.04 : 0, "steel_mid");
      root.mesh.bevelBox(0, 0.88, -7.58, 0.46, 0.36, 0.48, lod === 0 ? 0.04 : 0, "steel_mid");

      if (lod === 0) {
        // V-shaped front/rear steel pilot snowplows
        root.mesh.taperBox(0, 0.56, 7.36, 2.82, 0.45, 2.65, 0.22, 0.72, "cast_iron");
        root.mesh.taperBox(0, 0.56, -7.36, 2.82, 0.45, 2.65, 0.22, 0.72, "cast_iron");
        // Low ditch headlights + number boards + 3-chime chrome rooftop air horn + HVAC
        for (const sx of [-0.92, 0.92]) {
          root.mesh.cylinder(sx, 1.68, 7.24, 0.11, 0.11, 0.08, 12, "z", "headlight_warm");
          root.mesh.box(sx * 0.95, 3.88, 6.34, 0.46, 0.2, 0.06, "led_cyan");
          root.mesh.box(sx * 1.59, 3.16, 4.95, 0.05, 0.72, 1.55, "glass_tinted"); // Cab side windows
        }
        root.mesh.bevelBox(0, 4.26, 4.85, 1.15, 0.24, 1.05, 0.03, "white_paint"); // Cab HVAC
        for (const hx of [-0.14, 0, 0.14]) root.mesh.cylinder(hx, 4.3, 5.7, 0.045, 0.02, 0.36, 8, "z", "chrome_polished");
        // Radiator intake louver grilles along both sides of engine hood
        for (const sx of [-1.24, 1.24]) {
          root.mesh.box(sx, 2.85, -4.6, 0.06, 1.05, 3.6, "dark_grille");
          for (let ly = 2.42; ly <= 3.28; ly += 0.14) root.mesh.box(sx + (sx > 0 ? 0.03 : -0.03), ly, -4.6, 0.02, 0.04, 3.5, "steel_light");
          root.mesh.box(sx, 2.6, 0.5, 0.06, 0.95, 2.2, "dark_grille");
        }
        // 3 rooftop radiator cooling fan shrouds + twin chrome exhaust stacks
        for (const fz of [-5.8, -4.2, -2.6]) {
          root.mesh.cylinder(0, 3.84, fz, 0.68, 0.72, 0.24, segs, "y", "anodized_dark");
          root.mesh.cylinder(0, 3.92, fz, 0.58, 0.58, 0.06, segs, "y", "dark_grille");
        }
        root.mesh.cylinder(0, 3.96, 1.2, 0.2, 0.22, 0.45, 12, "y", "chrome_polished");
        root.mesh.cylinder(0, 3.96, 2.2, 0.2, 0.22, 0.45, 12, "y", "chrome_polished");
        // Full-length steel walkway safety handrails + stanchions on both sides!
        const leftPts = [-7.1, -5.2, -3.2, -1.2, 0.8, 2.8, 4.8, 7.1].map((z) => [-1.46, 1.4, z]);
        const rightPts = [-7.1, -5.2, -3.2, -1.2, 0.8, 2.8, 4.8, 7.1].map((z) => [1.46, 1.4, z]);
        root.mesh.railing(leftPts, 1.02, "safety_yellow", 6);
        root.mesh.railing(rightPts, 1.02, "safety_yellow", 6);
      }

      // Detailed 3-axle Co-Co articulated bogies with coil spring packs & traction motors
      for (const [name, zOff] of [["bogie_front", 4.4], ["bogie_rear", -4.4]]) {
        const bogie = root.child(name, [0, 0.55, zOff]);
        bogie.mesh.bevelBox(0, 0.14, 0, 2.32, 0.42, 3.7, lod === 0 ? 0.04 : 0, "cast_iron");
        if (lod === 0) {
          for (const sx of [-1.18, 1.18]) {
            for (const sz of [-0.6, 0.6]) bogie.mesh.cylinder(sx, 0.12, sz, 0.14, 0.14, 0.34, 10, "y", "steel_light");
          }
        }
        for (const wz of [-1.2, 0, 1.2]) {
          bogie.mesh.cylinder(0, -0.08, wz, 0.1, 0.1, 1.9, 10, "x", "steel_mid");
          for (const wx of [-0.85, 0.85]) {
            bogie.mesh.cylinder(wx, -0.08, wz, 0.46, 0.46, 0.15, segs, "x", "brushed_alu");
            if (lod === 0) bogie.mesh.cylinder(wx + (wx > 0 ? -0.07 : 0.07), -0.08, wz, 0.51, 0.51, 0.03, segs, "x", "chrome_polished");
          }
        }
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
      const segs = lod === 0 ? 14 : 6;
      const root = new RigNode("rail_flatcar");
      root.mesh.bevelBox(0, 1.08, 0, 2.66, 0.32, 13.6, lod === 0 ? 0.03 : 0, "chassis_red");
      root.mesh.box(0, 1.22, 0, 1.15, 0.12, 13.4, "cast_iron");
      for (const sz of [-6.0, 0, 6.0]) root.mesh.bevelBox(0, 1.28, sz, 2.72, 0.15, 0.3, lod === 0 ? 0.02 : 0, "safety_yellow");
      if (lod === 0) {
        // Side container guide cones & brake wheel at end platform
        for (const sx of [-1.28, 1.28]) {
          for (const sz of [-6.0, -3.0, 0, 3.0, 6.0]) root.mesh.cylinder(sx, 1.4, sz, 0.05, 0.08, 0.16, 8, "y", "safety_yellow");
        }
        root.mesh.torus(0.95, 1.42, 6.72, 0.22, 0.025, 12, 6, "z", "safety_yellow");
      }
      root.mesh.bevelBox(0, 0.88, 7.05, 0.42, 0.32, 0.44, lod === 0 ? 0.03 : 0, "steel_mid");
      root.mesh.bevelBox(0, 0.88, -7.05, 0.42, 0.32, 0.44, lod === 0 ? 0.03 : 0, "steel_mid");
      for (const [name, zOff] of [["bogie_front", 4.6], ["bogie_rear", -4.6]]) {
        const bogie = root.child(name, [0, 0.52, zOff]);
        bogie.mesh.bevelBox(0, 0.1, 0, 2.22, 0.36, 2.45, lod === 0 ? 0.03 : 0, "cast_iron");
        for (const wz of [-0.8, 0.8]) {
          bogie.mesh.cylinder(0, -0.06, wz, 0.09, 0.09, 1.85, 8, "x", "steel_mid");
          for (const wx of [-0.85, 0.85]) bogie.mesh.cylinder(wx, -0.06, wz, 0.44, 0.44, 0.15, segs, "x", "brushed_alu");
        }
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
      root.mesh.taperBox(0.4, 0.06, 0, 4.6, 12.0, 4.1, 12.0, 0.14, "concrete"); // Ballast bed
      const tieStep = lod === 0 ? 0.65 : 1.5;
      for (let z = -5.6; z <= 5.6; z += tieStep) root.mesh.box(0.2, 0.15, z, 2.85, 0.1, 0.22, "cast_iron");
      for (const sx of [-0.75, 0.75]) {
        root.mesh.box(sx, 0.24, 0, 0.1, 0.14, 12.0, "chrome_polished");
      }
      const blade = root.child("switch_blade", [0.75, 0.24, -2.5]);
      blade.mesh.box(0.65, 0, 4.2, 0.1, 0.14, 8.4, "safety_yellow");
      root.mesh.bevelBox(2.1, 0.3, -2.5, 0.56, 0.44, 0.68, lod === 0 ? 0.03 : 0, "safety_orange");
      if (lod === 0) root.mesh.strut([0.8, 0.22, -2.5], [1.9, 0.22, -2.5], 0.03, 6, "chrome_polished");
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
      const segs = lod === 0 ? 12 : 5;
      const root = new RigNode("rail_signal");
      if (lod === 2) {
        root.mesh.box(0, 0.42, 0, 0.82, 0.84, 0.72, "steel_mid");
        root.mesh.box(0, 2.9, 0, 0.2, 4.4, 0.2, "steel_light");
        root.mesh.box(0, 4.65, 0.14, 0.46, 1.25, 0.28, "steel_dark");
        root.mesh.box(0, 4.65, 0.3, 0.24, 0.9, 0.04, "led_green");
        return root;
      }
      root.mesh.bevelBox(0, 0.42, 0, 0.84, 0.84, 0.74, 0.03, "steel_mid");
      root.mesh.cylinder(0, 2.9, 0, 0.09, 0.11, 4.4, segs, "y", "brushed_alu");
      root.mesh.bevelBox(0, 4.65, 0.14, 0.48, 1.28, 0.28, 0.03, "anodized_dark");
      root.mesh.cylinder(0, 5.0, 0.3, 0.12, 0.12, 0.08, segs, "z", "led_red");
      root.mesh.cylinder(0, 4.65, 0.3, 0.12, 0.12, 0.08, segs, "z", "hazard_amber");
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
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("dc_rack_42u");
      const W = 0.62, H = 2.1, D = 1.06;
      root.mesh.bevelBox(0, 0.07, 0, W, 0.08, D, lod === 0 ? 0.012 : 0, "anodized_dark");
      root.mesh.bevelBox(0, H - 0.04, 0, W, 0.08, D, lod === 0 ? 0.012 : 0, "anodized_dark");
      // 4 corner structural uprights + leveling casters
      for (const sx of [-W / 2 + 0.03, W / 2 - 0.03]) {
        for (const sz of [-D / 2 + 0.03, D / 2 - 0.03]) {
          root.mesh.box(sx, H / 2, sz, 0.055, H - 0.06, 0.055, "anodized_dark");
          if (lod === 0) root.mesh.cylinder(sx, 0.02, sz, 0.028, 0.028, 0.04, 8, "y", "chrome_polished");
        }
      }
      // Perforated rear backplane
      root.mesh.box(0, H / 2, -D / 2 + 0.02, W - 0.06, H - 0.14, 0.03, "steel_mid");
      if (lod === 0) {
        // 4 internal 19-inch EIA vertical brushed aluminum mounting rails
        for (const sx of [-0.24, 0.24]) {
          for (const sz of [-0.38, 0.38]) root.mesh.box(sx, H / 2, sz, 0.028, H - 0.18, 0.022, "brushed_alu");
        }
        // Dual redundant vertical A-feed (orange) & B-feed (blue) PDU strips with outlet blocks
        root.mesh.bevelBox(-W / 2 + 0.065, H / 2, -0.34, 0.045, H - 0.22, 0.065, 0.006, "safety_orange");
        root.mesh.bevelBox(W / 2 - 0.065, H / 2, -0.34, 0.045, H - 0.22, 0.065, 0.006, "industrial_blue");
        for (let y = 0.28; y <= 1.85; y += 0.18) {
          root.mesh.box(-W / 2 + 0.09, y, -0.34, 0.015, 0.05, 0.04, "anodized_dark");
          root.mesh.box(W / 2 - 0.09, y, -0.34, 0.015, 0.05, 0.04, "anodized_dark");
        }
        // Top exhaust cooling fan tray (4 circular fan grilles)
        for (const fx of [-0.14, 0.14]) {
          for (const fz of [-0.22, 0.22]) root.mesh.cylinder(fx, H + 0.01, fz, 0.1, 0.1, 0.03, segs, "y", "dark_grille");
        }
      } else if (lod === 1) {
        root.mesh.box(-W / 2 + 0.07, H / 2, -0.35, 0.04, H - 0.2, 0.06, "safety_orange");
        root.mesh.box(W / 2 - 0.07, H / 2, -0.35, 0.04, H - 0.2, 0.06, "industrial_blue");
      }
      // Framed smoked-glass hinged front door with chrome swing handle & cyan status bar
      const door = root.child("front_door", [-W / 2, H / 2, D / 2]);
      door.mesh.box(W / 2, 0, 0, W - 0.08, H - 0.16, 0.022, "glass_tinted");
      if (lod < 2) {
        door.mesh.box(0.025, 0, 0, 0.05, H - 0.08, 0.036, "anodized_dark");
        door.mesh.box(W - 0.025, 0, 0, 0.05, H - 0.08, 0.036, "anodized_dark");
        door.mesh.box(W / 2, H / 2 - 0.055, 0, W, 0.05, 0.036, "anodized_dark");
        door.mesh.box(W / 2, -H / 2 + 0.055, 0, W, 0.05, 0.036, "anodized_dark");
        door.mesh.box(W - 0.05, 0.05, 0.03, 0.025, 0.22, 0.025, "chrome_polished"); // Swing lock handle
      }
      door.mesh.box(W / 2, H / 2 - 0.09, 0.024, W * 0.72, 0.03, 0.018, "led_cyan");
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
      root.mesh.box(0, 0.044, 0, 0.482, 0.088, 0.74, "brushed_alu");
      root.mesh.box(0, 0.044, 0.375, 0.482, 0.086, 0.015, "anodized_dark");
      if (lod < 2) {
        // 8 hot-swap NVMe drive caddies + dual chrome rack pull handles + activity LEDs
        for (let i = -3; i <= 3; i++) {
          root.mesh.box(i * 0.054 - 0.02, 0.044, 0.384, 0.044, 0.064, 0.01, "steel_mid");
          if (lod === 0) root.mesh.box(i * 0.054 - 0.02, 0.068, 0.39, 0.012, 0.008, 0.004, "led_green");
        }
        for (const sx of [-0.23, 0.23]) root.mesh.box(sx, 0.044, 0.398, 0.016, 0.068, 0.03, "chrome_polished");
        root.mesh.box(0.195, 0.058, 0.388, 0.022, 0.012, 0.008, "led_cyan");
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
      root.mesh.box(0, 0.022, 0.235, 0.46, 0.036, 0.01, "anodized_dark");
      if (lod < 2) {
        for (let i = -4; i <= 2; i++) root.mesh.box(i * 0.042, 0.022, 0.242, 0.032, 0.02, 0.008, "brushed_alu");
        root.mesh.box(0.17, 0.022, 0.243, 0.055, 0.014, 0.008, "led_green");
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
      root.mesh.bevelBox(0, 0.98, 0, 0.86, 1.96, 0.96, lod === 0 ? 0.03 : 0, "anodized_dark");
      root.mesh.box(0, 1.56, 0.485, 0.44, 0.26, 0.025, "led_cyan");
      root.mesh.box(0, 1.84, 0.485, 0.72, 0.05, 0.025, "safety_yellow");
      if (lod < 2) {
        for (let y = 0.28; y <= 1.18; y += 0.22) {
          root.mesh.bevelBox(0, y, 0.485, 0.7, 0.14, 0.025, lod === 0 ? 0.008 : 0, "steel_mid");
          if (lod === 0) root.mesh.box(0.28, y, 0.5, 0.04, 0.018, 0.008, "led_green");
        }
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
      const segs = lod === 0 ? 14 : 6;
      const root = new RigNode("dc_crac_cooling");
      root.mesh.bevelBox(0, 1.12, 0, 1.66, 2.24, 0.96, lod === 0 ? 0.04 : 0, "white_paint");
      root.mesh.box(0, 1.12, 0.485, 1.38, 1.72, 0.04, "dark_grille");
      if (lod === 0) {
        for (let y = 0.36; y <= 1.88; y += 0.14) root.mesh.box(0, y, 0.505, 1.34, 0.03, 0.02, "brushed_alu");
        for (const fx of [-0.4, 0.4]) root.mesh.cylinder(fx, 2.52, 0, 0.32, 0.32, 0.1, segs, "y", "anodized_dark");
      }
      root.mesh.bevelBox(0, 2.36, 0, 1.58, 0.28, 0.88, lod === 0 ? 0.03 : 0, "atlas_teal");
      root.mesh.cylinder(-0.56, 2.66, -0.2, 0.08, 0.08, 0.58, segs, "y", "copper_pipe");
      root.mesh.cylinder(0.56, 2.66, -0.2, 0.08, 0.08, 0.58, segs, "y", "industrial_blue");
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
        for (let z = -D / 2 + 0.5; z <= D / 2; z += 4.5) root.mesh.box(sx, H / 2, z, 0.4, H, 0.4, "cast_iron");
        root.mesh.box(sx, H * 0.46, 0, 0.2, H * 0.88, D, "steel_light");
      }
      root.mesh.box(0, H * 0.46, -D / 2 + 0.15, W, H * 0.88, 0.22, "steel_light");
      root.mesh.box(0, H * 0.84, 0, W + 0.3, 0.55, D + 0.2, "atlas_teal"); // Perimeter fascia trim
      root.mesh.taperBox(0, H + 0.9, 0, W + 0.8, D + 0.6, 2.4, D + 0.6, 1.8, "steel_mid");
      if (lod < 2) {
        root.mesh.box(0, H + 1.84, 0, 2.2, 0.14, D - 1.2, "glass_tinted");
        if (lod === 0) {
          // Clerestory daylight windows + rooftop HVAC exhaust domes
          for (const sx of [-W / 2 - 0.04, W / 2 + 0.04]) root.mesh.box(sx, 6.4, 0, 0.08, 1.2, D - 2.4, "glass_tinted");
          for (const vz of [-4.5, 0, 4.5]) root.mesh.cylinder(4.2, H + 1.45, vz, 0.48, 0.52, 0.65, 12, "y", "brushed_alu");
        }
      }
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
      root.mesh.bevelBox(0, 0.35, 0, 14.5, 0.7, 10.5, lod === 0 ? 0.08 : 0, "concrete");
      root.mesh.bevelBox(0, 5.4, 0, 13.6, 9.5, 9.6, lod === 0 ? 0.12 : 0, "steel_light");
      for (const fy of [2.4, 5.2, 8.0]) {
        root.mesh.box(0, fy, 0, 13.8, 1.56, 9.8, "glass_tinted");
      }
      root.mesh.bevelBox(0, 10.35, 0, 14.0, 0.44, 10.0, lod === 0 ? 0.06 : 0, "anodized_dark");
      if (lod < 2) {
        root.mesh.bevelBox(-3.2, 11.0, 0, 2.8, 0.9, 2.2, lod === 0 ? 0.06 : 0, "steel_mid");
        root.mesh.bevelBox(0, 1.8, 5.3, 4.6, 0.22, 1.5, lod === 0 ? 0.04 : 0, "atlas_teal");
        if (lod === 0) {
          // Architectural vertical curtain-wall mullions
          for (let mx = -6.0; mx <= 6.0; mx += 2.0) root.mesh.box(mx, 5.3, 4.92, 0.12, 8.8, 0.12, "anodized_dark");
        }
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
      for (const sx of [-5.25, 5.25]) root.mesh.bevelBox(sx, 0.14, 0, 1.5, 0.24, 20.0, lod === 0 ? 0.03 : 0, "concrete");
      for (let z = -8.5; z <= 8.5; z += 3.4) root.mesh.box(0, 0.106, z, 0.16, 0.015, 1.8, "safety_yellow");
      if (lod < 2) {
        root.mesh.cylinder(5.1, 3.2, 0, 0.09, 0.13, 6.2, lod === 0 ? 12 : 6, "y", "brushed_alu");
        root.mesh.boxBeam([5.1, 6.2, 0], [3.3, 6.2, 0], 0.12, 0.14, "brushed_alu");
        root.mesh.bevelBox(3.45, 6.1, 0, 0.48, 0.1, 0.26, lod === 0 ? 0.02 : 0, "headlight_warm");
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
    build(lod) {
      const root = new RigNode("amr_charger");
      if (lod === 2) {
        root.mesh.box(0, 0.04, 0.25, 1.0, 0.08, 0.9, "steel_dark");
        root.mesh.box(0, 0.48, -0.25, 0.84, 0.92, 0.34, "white_paint");
        return root;
      }
      root.mesh.bevelBox(0, 0.04, 0.25, 1.0, 0.08, 0.9, 0.015, "cast_iron");
      root.mesh.bevelBox(0, 0.48, -0.25, 0.84, 0.92, 0.34, 0.03, "white_paint");
      root.mesh.box(0, 0.74, -0.07, 0.56, 0.12, 0.03, "led_green");
      root.mesh.bevelBox(0, 0.22, -0.04, 0.38, 0.14, 0.09, 0.015, "copper_pipe");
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
      const segs = lod === 0 ? 12 : 6;
      const root = new RigNode("operator_avatar");
      if (lod === 2) {
        root.mesh.box(0, 0.45, 0, 0.36, 0.9, 0.2, "steel_dark");
        root.mesh.box(0, 1.18, 0, 0.46, 0.56, 0.24, "safety_yellow");
        root.mesh.box(0, 1.62, 0, 0.26, 0.3, 0.26, "white_paint");
        return root;
      }
      root.mesh.cylinder(-0.11, 0.45, 0, 0.08, 0.07, 0.9, segs, "y", "steel_dark");
      root.mesh.cylinder(0.11, 0.45, 0, 0.08, 0.07, 0.9, segs, "y", "steel_dark");
      root.mesh.bevelBox(0, 1.18, 0, 0.44, 0.56, 0.24, 0.03, "safety_yellow");
      root.mesh.sphere(0, 1.58, 0, 0.12, segs, 6, "steel_light");
      root.mesh.sphere(0, 1.66, 0, 0.145, segs, 5, "white_paint"); // Safety hard-hat dome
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
      displayName: fam.displayName,
      familyGroup: fam.group,
      version: ASSET_VERSION,
      license: LICENSE,
      source: "scripts/3d/build_assets.mjs",
      unit: "m",
      upAxis: "Y",
      pivot: "bottom-center",
      bboxM: primaryBbox,
      colliderProxy: {
        shape: "box",
        halfExtentsM: primaryBbox.map((v) => Number((v / 2).toFixed(3))),
        offsetM: [0, Number((primaryBbox[1] / 2).toFixed(3)), 0],
      },
      articulated: fam.articulated,
      joints: fam.joints,
      sockets: fam.sockets,
      clips: fam.clips.map((c) => c.name),
      domainTypes: fam.domainTypes,
      lods: lodMeta,
    });
  }

  const manifest = {
    manifestVersion: MANIFEST_VERSION,
    generator: GENERATOR_ID,
    license: LICENSE,
    familyCount: entries.length,
    totalBytes,
    families: entries,
  };

  const manifestJson = JSON.stringify(manifest, null, 2);
  writeFileSync(resolve(MANIFEST_DIR, "catalog.json"), manifestJson);

  // Mirror generated binaries & manifest into apps/web/public/assets/3d so Vite serves them statically
  rmSync(PUBLIC_3D_DIR, { recursive: true, force: true });
  mkdirSync(PUBLIC_3D_DIR, { recursive: true });
  cpSync(GEN_DIR, resolve(PUBLIC_3D_DIR, "generated"), { recursive: true });
  cpSync(MANIFEST_DIR, resolve(PUBLIC_3D_DIR, "manifest"), { recursive: true });

  console.log(
    `Built ${entries.length} industrial 3D families (${entries.length * 3} GLBs, ${(totalBytes / 1024).toFixed(1)} KiB total) -> ${OUT_ROOT}`,
  );
}

main();
