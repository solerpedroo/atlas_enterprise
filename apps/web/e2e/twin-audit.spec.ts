import { test, expect, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";

const file = (name: string) => "../../.local/twin-" + name;
function diagnostics(page: Page) {
  const counts = {
    exceptions: 0,
    errors: 0,
    warnings: 0,
    httpFailures: 0,
    requests: 0,
  };
  page.on("pageerror", () => counts.exceptions++);
  page.on("console", (m) => {
    if (m.type() === "error") counts.errors++;
    if (m.type() === "warning") counts.warnings++;
  });
  page.on("response", (r) => {
    counts.requests++;
    if (r.status() >= 400) counts.httpFailures++;
  });
  return counts;
}

if (process.env.ATLAS_3D_AUDIT === "1") {
  test("G3D-00 | torre, fábrica, comandos de câmera e draw calls", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(120000);
    const counts = diagnostics(page);
    const api = client(request, await login(page));
    const site = (await api.sites()).find((s) => s.code === "FAB-01")!;
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Torre");
    await expect(
      page.getByRole("heading", { name: /Torre de Controle Operacional/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Alertas operacionais/ }),
    ).toBeVisible();
    await page.screenshot({ path: file("tower.png") });
    await click("Produção");
    await page
      .getByRole("combobox", { name: "Fábrica", exact: true })
      .selectOption(site.id);
    // Instrument real native draws only on the target WebGL2 canvas.
    const start = await page.evaluate(() => {
      const proto = WebGL2RenderingContext.prototype;
      const stats = { calls: 0, first: 0, instances: 0 };
      Object.assign(window, { atlasProbe: stats });
      for (const method of [
        "drawElements",
        "drawArrays",
        "drawArraysInstanced",
        "drawElementsInstanced",
      ] as const) {
        Reflect.set(
          proto,
          method,
          new Proxy(proto[method], {
            apply(fn, gl: WebGL2RenderingContext, args: number[]) {
              if (
                gl.canvas instanceof HTMLCanvasElement &&
                gl.canvas.closest('[data-testid="factory-canvas"]')
              ) {
                stats.first ||= performance.now();
                stats.calls++;
                if (method.endsWith("Instanced"))
                  stats.instances = Math.max(stats.instances, args.at(-1)!);
              }
              return Reflect.apply(fn, gl, args);
            },
          }),
        );
      }
      return performance.now();
    });
    await click("Fábrica 3D");
    const canvas = page.getByTestId("factory-canvas").locator("canvas");
    await expect(canvas).toBeVisible();
    await click("PRO-01");
    await expect(
      page.getByRole("complementary", { name: "Detalhe da máquina" }),
    ).toContainText("PRO-01");
    await page.waitForFunction(
      () => Reflect.get(window, "atlasProbe").calls > 0,
    );
    await page.locator(".twin-room").screenshot({ path: file("factory.png") });
    const profile = await page.getByLabel("Qualidade gráfica").inputValue();
    const measurement = await canvas.evaluate(async (node, origin) => {
      const gl = (node as HTMLCanvasElement).getContext("webgl2")!;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const stats: { calls: number; first: number; instances: number } =
        Reflect.get(window, "atlasProbe");
      const sample = async (ms: number) => {
        const times: number[] = [],
          draws: number[] = [];
        let previous = stats.calls,
          last = performance.now();
        const begin = last;
        const actions = ["Vista superior", "Vista isométrica inicial"];
        let index = 0;
        do {
          const action = actions[index++ % 2]!;
          document
            .querySelector<HTMLButtonElement>(
              '.twin button[title="' + action + '"]',
            )!
            .click();
          do {
            await new Promise(requestAnimationFrame);
            if (performance.now() - last > 5000)
              throw Error("Sem render após comando");
          } while (stats.calls === previous);
          const now = performance.now();
          draws.push(stats.calls - previous);
          times.push(now - last);
          previous = stats.calls;
          last = now;
        } while (last - begin < ms);
        return { times, draws };
      };
      await sample(2000);
      const run = await sample(8000);
      return {
        renderer: String(
          gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
        ),
        dpr: devicePixelRatio,
        buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        firstDrawMs: stats.first - origin,
        maxBatch: stats.instances,
        routeBytes: performance
          .getEntriesByType("resource")
          .filter(
            (r): r is PerformanceResourceTiming =>
              r instanceof PerformanceResourceTiming &&
              r.startTime >= origin &&
              r.name.includes("/assets/"),
          )
          .reduce((sum, r) => sum + r.transferSize, 0),
        ...run,
      };
    }, start);
    const session = await page.context().newCDPSession(page);
    const { usedSize } = await session.send("Runtime.getHeapUsage");
    await session.detach();
    const machines = await page
      .getByRole("table", { name: "Máquinas da fábrica" })
      .locator("tbody tr")
      .count();
    const report = {
      browser: browser.version(),
      profile,
      machines,
      viewport: page.viewportSize(),
      jsHeapBytes: usedSize,
      counts,
      ...measurement,
    };
    writeFileSync(file("draws.json"), JSON.stringify(report, null, 2) + "\n");
    expect(machines).toBeGreaterThan(0);
    expect(measurement.maxBatch).toBeGreaterThan(machines);
    expect(counts.exceptions).toBe(0);
    expect(counts.httpFailures).toBe(0);
  });

  for (const scene of ["port", "theater"] as const) {
    test("G3D-00 | captura " + scene, async ({ page }) => {
      const counts = diagnostics(page);
      const port = scene === "port";
      await login(page, port ? "porto.demo" : "planejamento.demo");
      if (!port) await page.getByRole("button", { name: "Simulação" }).click();
      if (!port)
        await page
          .getByRole("row")
          .filter({ hasText: "S00 · Base 7 dias" })
          .first()
          .getByRole("button", { name: "Abrir teatro" })
          .click();
      const target = page.locator(
        port ? '[data-testid="port-canvas"]' : "#sim-result",
      );
      await expect(
        target.locator(port ? "canvas" : ".history-plot"),
      ).toBeVisible();
      if (port) await expect(target).toHaveAttribute("data-entities", /^[1-9]/);
      await target.screenshot({ path: file(scene + ".png") });
      console.log(scene, counts);
      expect(counts.exceptions).toBe(0);
      expect(counts.httpFailures).toBe(0);
    });
  }
}
