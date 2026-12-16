import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { cpus, totalmem, release } from "node:os";
import { client } from "./client";
import { login } from "./login";
import { normalize } from "../src/factoryScene";

if (process.env.ATLAS_SCENE_BENCHMARK === "1") {
  test("PERF-08 | comandos reais de capacidade até o inspector da fábrica", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(255000);
    const api = client(request, await login(page));
    const siteId = await api.create("sites", {
      code: "PERF-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
      name: "Medição de atualização",
      kind: "FACTORY",
      latitude: -23,
      longitude: -47,
      zone: "America/Sao_Paulo",
    });
    const machine = "LINHA-01",
      reason = "Ensaio controlado de capacidade";
    const resource = await api.create("manufacturing/factory/machines", {
      siteId,
      code: machine,
      center: "PROCESSO",
      capacity: 500,
      reason,
      shifts: Array.from({ length: 7 }, (_, i) => ({
        weekday: i + 1,
        startMin: 0,
        endMin: 1440,
      })),
    });
    await page.getByRole("button", { name: "Produção", exact: true }).click();
    await page
      .getByRole("combobox", { name: "Fábrica", exact: true })
      .selectOption(siteId);
    await page.getByRole("button", { name: "Fábrica 3D", exact: true }).click();
    await expect(page.getByText("Ao vivo", { exact: true })).toBeVisible();
    await expect(
      page.getByTestId("factory-canvas").locator("canvas"),
    ).toBeVisible();
    let version = 1;
    const write = async () => {
      const capacity = 500 + version;
      await api.create("manufacturing/factory/capacity", {
        siteId,
        machine,
        capacity,
        version,
        reason,
      });
      version++;
      return capacity;
    };
    const wait = async (capacity: number) =>
      page.waitForFunction(
        (n) =>
          document.querySelector(".twin aside dd")?.textContent === String(n),
        capacity,
        { timeout: 12000 },
      );
    const samples: number[] = [];
    const pace = 1200;
    const bench = async (n: number, record: boolean) => {
      const origin = performance.now();
      for (let i = 0; i < n; i++) {
        const start = performance.now();
        const capacity = await write();
        await wait(capacity);
        if (record) samples.push(Math.round(performance.now() - start));
        const remaining = origin + (i + 1) * pace - performance.now();
        if (remaining > 0)
          await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      return Math.round(performance.now() - origin);
    };
    const warmup = await bench(25, false);
    const duration = await bench(100, true);
    const sorted = [...samples].sort((a, b) => a - b);
    const pct = (n: number) =>
      sorted[Math.ceil((n * sorted.length) / 100) - 1]!;
    await page.context().setOffline(true);
    try {
      await expect(
        page.getByText("Reconectando…", { exact: true }),
      ).toBeVisible({ timeout: 70000 });
      await write();
      await write();
      await write();
    } finally {
      await page.context().setOffline(false);
    }
    await wait(499 + version);
    const frame = normalize(
      await (await api.get("manufacturing/scene?siteId=" + siteId)).json(),
      siteId,
    );
    expect(frame.byId.get(resource)?.capacity).toBe(499 + version);
    await expect(page.getByTestId("frame-number")).toHaveText(
      "Revisão " + frame.revision,
    );
    const result = {
      profile: "lite",
      os: release(),
      cpu: cpus()[0]?.model,
      threads: cpus().length,
      memoryBytes: totalmem(),
      browser: browser.version(),
      siteId,
      resource,
      viewport: page.viewportSize(),
      warmupMs: warmup,
      durationMs: duration,
      concurrentUsers: 1,
      intervalMs: pace,
      measured:
        "Antes de POST da capacidade até mudança visível do valor no DOM, relógio monotônico do processo Playwright",
      samplesMs: samples,
      p50Ms: pct(50),
      p95Ms: pct(95),
      p99Ms: pct(99),
      maxMs: pct(100),
      missedWhileOffline: 3,
      recoveredRevision: frame.revision,
    };
    writeFileSync(
      "../../.local/factory-latency.json",
      JSON.stringify(result, null, 2) + "\n",
    );
    console.log(
      "PERF-08",
      duration,
      "ms",
      samples.length,
      "eventos, p95",
      pct(95),
      "ms, reconexão na revisão",
      frame.revision,
    );
    expect(pct(95)).toBeLessThanOrEqual(2000);
  });
}
