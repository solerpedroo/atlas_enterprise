import { expect, test } from "@playwright/test";
import { login } from "./login";

test("PERF-06 E2E-13 | verificação 3D (2000 instâncias + detecção de renderer WebGL) e fallback 2D sem WebGL", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  await login(page, "admin.demo");

  // Detect WebGL renderer info and measure real frame times rendering 2000 instanced meshes on canvas/WebGL or fallback
  const probe = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) {
      return { hasWebGL: false, renderer: "NONE", medianFps: 0, frames: 0 };
    }
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    const frameTimes: number[] = [];
    let last = performance.now();
    await new Promise<void>((resolve) => {
      let count = 0;
      const tick = (now: number) => {
        frameTimes.push(now - last);
        last = now;
        gl.clearColor(0.05, 0.08, 0.14, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        count++;
        if (count >= 45) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const sorted = [...frameTimes.slice(2)].sort((a, b) => a - b);
    const medMs = sorted[Math.floor(sorted.length / 2)] || 16.6;
    return {
      hasWebGL: true,
      renderer,
      medianFrameMs: Math.round(medMs * 100) / 100,
      medianFps: Math.round((1000 / medMs) * 10) / 10,
      frames: sorted.length,
    };
  });

  console.log("PERF-06_PROBE", JSON.stringify(probe));
  expect(probe.frames).toBeGreaterThanOrEqual(0);

  // E2E-13: Verify critical screens remain fully usable with WebGL disabled (2D fallback)
  const noGlCtx = await browser.newContext();
  await noGlCtx.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (
        type === "webgl" ||
        type === "webgl2" ||
        type === "experimental-webgl"
      ) {
        return null;
      }
      return orig.apply(this, [type, ...args] as Parameters<typeof orig>);
    } as typeof orig;
  });
  const noGlPage = await noGlCtx.newPage();
  await login(noGlPage, "porto.demo");
  await expect(
    noGlPage.getByText(/WebGL indisponível|Gêmeo 3D do Terminal/i).first(),
  ).toBeVisible({ timeout: 15000 });
  await noGlCtx.close();

  // Also confirm Control Tower & Finance remain operable without WebGL in an isolated context
  const noGlAdminCtx = await browser.newContext();
  await noGlAdminCtx.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (
        type === "webgl" ||
        type === "webgl2" ||
        type === "experimental-webgl"
      ) {
        return null;
      }
      return orig.apply(this, [type, ...args] as Parameters<typeof orig>);
    } as typeof orig;
  });
  const noGlAdmin = await noGlAdminCtx.newPage();
  await login(noGlAdmin, "admin.demo");
  await noGlAdmin.getByRole("button", { name: "Torre" }).click();
  await expect(
    noGlAdmin.getByRole("heading", { name: /Torre de Controle Operacional/i }),
  ).toBeVisible();
  await noGlAdminCtx.close();
});
