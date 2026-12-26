/* global URL, process, document, performance, requestAnimationFrame, console */
// Run in apps/web with node scripts/benchmark.mjs. No API or session required.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const server = createServer(async (req, res) => {
  if (req.url === "/") {
    res.setHeader("Content-Type", "text/html");
    res.end("<!doctype html><title>Atlas · PERF-06</title>");
    return;
  }
  if (!["/three.module.js", "/three.core.js"].includes(req.url)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader("Content-Type", "text/javascript");
  res.end(
    await readFile(
      new URL("../node_modules/three/build" + req.url, import.meta.url),
    ),
  );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE,
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await page.goto("http://127.0.0.1:" + server.address().port);
  const stats = await page.evaluate(async () => {
    const T = await import("/three.module.js");
    const renderer = new T.WebGLRenderer({ antialias: false });
    document.body.appendChild(renderer.domElement);
    renderer.setSize(1440, 900);
    const gl = renderer.getContext();
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const device = gl.getParameter(dbg?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const scene = new T.Scene(),
      camera = new T.OrthographicCamera(-44, 44, 27.5, -27.5, 0.1, 200);
    camera.position.set(22, 94, 54);
    camera.lookAt(0, 0, 0);
    const light = new T.DirectionalLight(0xfff2de, 2.36);
    light.position.set(-0.7, 1.6, 0.6);
    scene.add(new T.HemisphereLight(0xe6f4ff, 0x7992ac, 1.65), light);
    const geometry = new T.BoxGeometry(0.88, 1, 0.85),
      material = new T.MeshStandardMaterial({
        metalness: 0.19,
        roughness: 0.58,
      });
    const fixed = new T.InstancedMesh(geometry, material, 2000),
      moving = new T.InstancedMesh(geometry, material, 100);
    scene.add(fixed, moving);
    const matrix = new T.Matrix4();
    for (let i = 0; i < 2000; i++)
      fixed.setMatrixAt(
        i,
        matrix.makeTranslation((i % 50) - 24.5, 0, Math.floor(i / 50) - 19.5),
      );
    const samples = [];
    let previous;
    for (let frame = 0; frame < 70; frame++) {
      const time = await new Promise(requestAnimationFrame);
      if (frame >= 10) samples.push(time - previous);
      previous = time;
      for (let i = 0; i < 100; i++)
        moving.setMatrixAt(
          i,
          matrix.makeTranslation(
            (i % 50) - 24.5,
            1.5,
            Math.sin(frame * 0.05 + (i % 50) * 0.1) * 7 + (i < 50 ? -10 : 10),
          ),
        );
      moving.instanceMatrix.needsUpdate = true;
      moving.computeBoundingSphere();
      renderer.render(scene, camera);
    }
    samples.sort((a, b) => a - b);
    const median = (samples[29] + samples[30]) / 2;
    const result = {
      device,
      width: 1440,
      height: 900,
      fixed: fixed.count,
      moving: moving.count,
      frames: samples.length,
      medianMs: +median.toFixed(2),
      medianFps: +(1000 / median).toFixed(1),
      p95Ms: +samples[56].toFixed(2),
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      resources: { ...renderer.info.memory },
      jsHeapBytes: performance.memory?.usedJSHeapSize,
    };
    fixed.dispose();
    moving.dispose();
    geometry.dispose();
    material.dispose();
    result.afterDispose = { ...renderer.info.memory };
    renderer.dispose();
    return result;
  });
  console.log(
    JSON.stringify({ browser: browser.version(), ...stats }, null, 2),
  );
  if (
    stats.calls !== 2 ||
    stats.triangles !== 25200 ||
    stats.afterDispose.geometries !== 0
  )
    process.exitCode = 1;
} finally {
  await browser?.close();
  server.close();
}
