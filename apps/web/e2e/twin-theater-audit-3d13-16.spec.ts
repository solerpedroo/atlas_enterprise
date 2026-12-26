import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { client } from "./client";
import { login } from "./login";

test("G3D-13 / E3D-08 | Multi-Agent Navigation Lab: deadlock yield, tráfego ETA e lote determinístico 1.000 agentes", async ({
  page,
}) => {
  test.setTimeout(60000);
  const dir = "../../docs/evidence/3d-13";
  mkdirSync(dir, { recursive: true });

  await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Navegação & 1k Agentes" }).click();
  await expect(page.getByTestId("multiagent-nav-lab")).toBeVisible();
  await expect(page.getByTestId("nav-batch-badge")).toContainText("1000");
  await expect(page.getByTestId("nav-deadlock-resolution")).toContainText(
    "AGV-B recua →",
  );

  const hashBefore = await page.getByTestId("nav-hash").textContent();
  await page.getByTestId("nav-run-batch").click();
  const hashAfter = await page.getByTestId("nav-hash").textContent();
  expect(hashBefore?.split(" · ")[0]).toBe(hashAfter?.split(" · ")[0]);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${dir}/nav-1k-agents.png` });

  writeFileSync(
    `${dir}/g3d-13-ui-summary.json`,
    JSON.stringify(
      { gate: "G3D-13", hash: hashAfter, deterministic: true },
      null,
      2,
    ),
  );
});

test("G3D-15 / E3D-15 / DT-S00, DT-S12 e DT-S13 | Simulation Theater 3D: 10k eventos, seek checkpoint+delta, comparação baseline, cancelamento e leituras do Core", async ({
  page,
  request,
}) => {
  test.setTimeout(60000);
  const dir = "../../docs/evidence/3d-15";
  mkdirSync(dir, { recursive: true });

  const api = client(request, await login(page, "admin.demo"));
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Simulation Theater 3D" }).click();
  await expect(page.getByTestId("simulation-theater-3d")).toBeVisible();
  await expect(page.getByTestId("theater-hash-badge")).toContainText(
    "10000 eventos",
  );
  const badge = page.getByTestId("theater-op-invariance");
  await expect(page.getByTestId("twin-mode")).toHaveText(
    "Simulação de laboratório",
  );
  await expect(page.getByTestId("simulation-theater-3d")).toContainText(
    "Eventos locais e indicadores de cenário",
  );
  await expect(badge).toContainText("Referência coletada");
  const compare = page.getByRole("button", { name: "Comparar com o Core" });
  const read = async () => {
    const res = await api.get("simulation/operational-fingerprint");
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const { fingerprint } = (await res.json()) as { fingerprint: string };
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
    return fingerprint;
  };
  const before = await read();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${dir}/theater-dts12-3d.png` });

  // Step & Seek across 10,000 events and verify fault injection vs recovery
  await page.getByTestId("theater-step").click();
  const slider = page.getByTestId("theater-seek-slider");
  await slider.fill("3500");
  await expect(page.getByTestId("theater-last-event")).toContainText("DT-S12");
  await slider.fill("7500");
  await expect(page.getByTestId("theater-seek-badge")).toContainText("ms");

  // Switch to DT-S13 fallback 2D mode
  await page
    .getByLabel("Selecionar cenário de simulação 3D")
    .selectOption("DT-S13");
  await expect(page.getByTestId("theater-2d-fallback")).toBeVisible();
  await page.screenshot({ path: `${dir}/theater-dts13-2d.png` });

  // Switch to DT-S00 baseline and test Play + Cancel
  await page
    .getByLabel("Selecionar cenário de simulação 3D")
    .selectOption("DT-S00");
  await page.getByTestId("theater-play-pause").click();
  await page.waitForTimeout(300);
  await page.getByTestId("theater-cancel").click();
  await expect(page.getByText("RUN CANCELADO PELO OPERADOR")).toBeVisible();

  await compare.click();
  await expect(badge).toContainText("Sem alteração entre leituras");
  const after = await read();
  expect(after).toBe(before);
  await page
    .getByTestId("simulation-theater-3d")
    .screenshot({ path: "../../.local/comparison.png" });

  // Independent, authorized write in a synthetic site. This must change the reading.
  const siteId = await api.create("sites", {
    code: "COMP-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
    kind: "FACTORY",
    name: "Laboratório de comparação",
    latitude: -23,
    longitude: -47,
    zone: "America/Sao_Paulo",
  });
  await api.create("manufacturing/factory/machines", {
    siteId,
    code: "PRO-01",
    center: "PROCESSO",
    capacity: 100,
    reason: "Controle positivo de mudança de capacidade",
    shifts: [{ weekday: 1, startMin: 60, endMin: 180 }],
  });
  const changed = await read();
  expect(changed).not.toBe(before);
  await compare.click();
  await expect(badge).toContainText("Alteração detectada entre leituras");
  await page.route("**/simulation/operational-fingerprint", (route) =>
    route.abort(),
  );
  await compare.click();
  await expect(badge).toContainText("Leitura indisponível");
  writeFileSync(
    `${dir}/g3d-15-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-15",
        scope: "simulation-inputs-v1",
        events: 10000,
        unchanged: before === after,
        externalChangeDetected: before !== changed,
        scenariosOpened: ["DT-S12", "DT-S13", "DT-S00"],
      },
      null,
      2,
    ),
  );
});

test("G3D-16 / E3D-16 / E3D-17 / REL3D-05 | Auditoria visual tema claro/escuro, responsividade 390x844, clima/dia-noite e RBAC sem edição", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(90000);
  const dir = "../../docs/evidence/3d-16";
  mkdirSync(dir, { recursive: true });

  const headersA = await login(page, "admin.demo");
  const sitesRes = await request.get("/api/v1/twin/sites", {
    headers: headersA,
  });
  const siteIdA = ((await sitesRes.json()) as Array<{ id: string }>)[0]?.id;
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Network World" }).click();
  await expect(page.getByTestId("network-world-3d")).toBeVisible();

  // Dusk/night + RAIN illustrative atmosphere audit
  await page.getByLabel("Hora solar ilustrativa").fill("20");
  await page.getByLabel("Clima ilustrativo").selectOption("RAIN");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${dir}/world-night-rain-dark.png` });

  // Toggle light theme for contrast & readability audit (UX3D-01, G3D-16)
  await page.getByRole("button", { name: "Alternar tema" }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/world-light-theme.png` });

  // Mobile 390x844 responsive inspection audit (REL3D-05)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/mobile-390x844.png` });
  const hasHorizontalBlowout = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 40,
  );
  expect(hasHorizontalBlowout).toBe(false);

  // Restore theme & viewport
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "Alternar tema" }).click();

  // E3D-16: Non-editor role (cliente.demo / motorista.demo) MUST receive 403 on twin/rail/datacenter APIs
  const ctxC = await browser.newContext();
  const pageC = await ctxC.newPage();
  const headersDriver = await login(pageC, "motorista.demo");
  const railForbidden = await request.get("/api/v1/rail/overview", {
    headers: headersDriver,
  });
  const dcForbidden = await request.get("/api/v1/datacenter/overview", {
    headers: headersDriver,
  });
  const twinWriteForbidden = await request.post("/api/v1/twin/layouts", {
    headers: headersDriver,
    data: {
      siteId: siteIdA,
      name: "Unauthorized",
      layoutVersion: "v1-probe",
      sceneType: "FACTORY",
      boundsM: { widthM: 20, heightM: 10, depthM: 20 },
      entities: [],
      zones: [],
      navGraph: { nodes: [], edges: [] },
      reason: "RBAC 403 negative probe",
    },
  });
  expect(railForbidden.status()).toBe(403);
  expect(dcForbidden.status()).toBe(403);
  expect(twinWriteForbidden.status()).toBe(403);
  await ctxC.close();

  writeFileSync(
    `${dir}/g3d-16-audit.json`,
    JSON.stringify(
      {
        gate: "G3D-16",
        themes: ["dark", "light"],
        mobile390x844NoOverflow: !hasHorizontalBlowout,
        rbac403: {
          rail: railForbidden.status(),
          datacenter: dcForbidden.status(),
          twinWrite: twinWriteForbidden.status(),
        },
      },
      null,
      2,
    ),
  );
});
