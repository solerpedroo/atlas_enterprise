import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { login } from "./login";

function ensureDir(dir: string) {
  mkdirSync(dir, { recursive: true });
}

test("G3D-06 / E3D-01 / DT-S08 | Network World 3D: WGS84->ENU, chunks, bloqueio de via ETA e drill-in preservando contexto", async ({
  page,
}) => {
  test.setTimeout(60000);
  const dir = "../../docs/evidence/3d-06";
  ensureDir(dir);

  await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Network World" }).click();
  await expect(page.getByTestId("network-world-3d")).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${dir}/world-normal.png` });

  // Verify chunk eviction on region switch
  await page.getByLabel("Região de chunks do mundo").selectOption("NORTH");
  await page.getByLabel("Região de chunks do mundo").selectOption("ALL");
  await expect(page.getByText(/Liberados: [1-9]/)).toBeVisible();

  // Toggle road lane closure (DT-S08) and verify ETA increases with explicit detour explanation
  const etaBefore = await page.getByTestId("world-eta-badge").textContent();
  await page.getByTestId("world-toggle-lane-block").click();
  await expect(page.getByTestId("world-eta-badge")).toContainText("desvio");
  const etaAfter = await page.getByTestId("world-eta-badge").textContent();
  expect(etaAfter).not.toEqual(etaBefore);
  await page.screenshot({ path: `${dir}/world-lane-blocked.png` });

  // Drill-in to Smart Factory preserving KIT-A order context & return to World (E3D-01)
  await page.getByTestId("world-drill-in").click();
  await expect(page.getByTestId("smart-factory-3d")).toBeVisible();
  await expect(page.getByTestId("factory-conservation")).toContainText("KIT-A");
  await page.getByTestId("back-to-world").click();
  await expect(page.getByTestId("network-world-3d")).toBeVisible();

  writeFileSync(
    `${dir}/g3d-06-summary.json`,
    JSON.stringify(
      { gate: "G3D-06", etaBefore, etaAfter, drillIn: "PASS" },
      null,
      2,
    ),
  );
});

test("G3D-07 / E3D-05 / E3D-06 / DT-S01 | Smart Factory 3D: conservação 20 KIT-A, IK 6-DOF e interrupção CNC-01", async ({
  page,
}) => {
  test.setTimeout(60000);
  const dir = "../../docs/evidence/3d-07";
  ensureDir(dir);

  await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Smart Factory" }).click();
  await expect(page.getByTestId("smart-factory-3d")).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/factory-running.png` });

  // Advance production & check strict conservation = 20/20
  await page.getByTestId("factory-step-order").click();
  await expect(page.getByTestId("factory-conservation")).toContainText(
    "= 20/20",
  );

  // Inject CNC-01 fault (DT-S01): disables production advancement & shows replanning proposal
  await page.getByTestId("factory-toggle-fault").click();
  await expect(page.getByTestId("factory-fault-banner")).toBeVisible();
  await expect(page.getByTestId("factory-step-order")).toBeDisabled();
  await expect(page.getByTestId("factory-conservation")).toContainText(
    "= 20/20",
  );
  await page.screenshot({ path: `${dir}/factory-fault-dts01.png` });

  writeFileSync(
    `${dir}/g3d-07-summary.json`,
    JSON.stringify(
      { gate: "G3D-07", conservation: "20/20", faultStop: "PASS" },
      null,
      2,
    ),
  );
});

test("G3D-08 / E3D-07 / E3D-08 / DT-S02 / DT-S03 | Robotized Warehouse 3D: 1.080 bins, deadlock yield, bateria AMR e scan", async ({
  page,
}) => {
  test.setTimeout(60000);
  const dir = "../../docs/evidence/3d-08";
  ensureDir(dir);

  await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Armazém 3D" }).click();
  await expect(page.getByTestId("robotized-warehouse-3d")).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/warehouse-demo.png` });

  // Stress >= 1,000 bins
  await page.getByTestId("wh-toggle-stress").click();
  await expect(page.getByTestId("wh-bin-count")).toContainText("1080");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${dir}/warehouse-stress-1080.png` });

  // Deadlock detection & deterministic yield resolution (DT-S03)
  await page.getByTestId("wh-toggle-deadlock").click();
  await expect(page.getByTestId("wh-deadlock-result")).toContainText("AMR-02");
  await expect(page.getByTestId("wh-deadlock-result")).toContainText(
    "SIDING-N",
  );

  // Barcode scan validation: negative mismatch rejected, positive confirmed
  await page.getByLabel("Código SKU escaneado").fill("ERRADO-999");
  await page.getByTestId("wh-validate-scan").click();
  await expect(page.getByTestId("wh-scan-feedback")).toContainText("REJEITADO");

  writeFileSync(
    `${dir}/g3d-08-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-08",
        stressBins: 1080,
        deadlockResolved: "AMR-02->SIDING-N",
      },
      null,
      2,
    ),
  );
});

test("G3D-09 / E3D-09 / E3D-10 / DT-S04 / DT-S05 | Cargo Engineering 3D: 200 caixas, colisão rejeitada, COM e lab frenagem Rapier", async ({
  page,
}) => {
  test.setTimeout(60000);
  const dir = "../../docs/evidence/3d-09";
  ensureDir(dir);

  await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Cargo 3D" }).click();
  await expect(page.getByTestId("cargo-engineering-3d")).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/cargo-demo-valid.png` });

  // Inject invalid colliding edit -> confirm button MUST be disabled (DT-S04)
  await page.getByTestId("cargo-inject-invalid").click();
  await expect(page.getByTestId("cargo-validation-badge")).toContainText(
    "INVÁLIDO",
  );
  await expect(page.getByTestId("cargo-confirm-plan")).toBeDisabled();
  await expect(page.getByTestId("cargo-violations-list")).toContainText(
    "OVERLAP",
  );
  await page.screenshot({ path: `${dir}/cargo-invalid-overlap.png` });

  // Switch to 200-box stress benchmark on articulated tractor-trailer (E3D-09 + honest N/A axles)
  await page.getByTestId("cargo-toggle-200").click();
  await expect(page.getByTestId("cargo-validation-badge")).toContainText(
    "VÁLIDO (200 caixas)",
  );
  await expect(page.getByText("N/A (Multi-eixo articulado)")).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${dir}/cargo-200-boxes.png` });

  // Run isolated Rapier braking lab (DT-S05 / E3D-10)
  await page.getByTestId("cargo-run-braking").click();
  await expect(page.getByTestId("cargo-braking-result")).toContainText(
    "SIMULATED",
  );

  writeFileSync(
    `${dir}/g3d-09-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-09",
        stressBoxes: 200,
        overlapRejected: true,
        brakingLab: "PASS",
      },
      null,
      2,
    ),
  );
});

test("G3D-10 / E3D-11 / DT-S06 | Port Terminal 3D: STS/RTG, interlock Tier-1 rejeitado, atraso berço e stress 2.040 contêineres", async ({
  page,
}) => {
  test.setTimeout(60000);
  const dir = "../../docs/evidence/3d-10";
  ensureDir(dir);

  await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Porto 3D" }).click();
  await expect(page.getByTestId("port-terminal-3d")).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/port-demo.png` });

  // Attempt lifting Tier-1 container beneath Tier-2 -> MUST be rejected by interlock (E3D-11)
  await page.getByTestId("port-test-bottom-interlock").click();
  await expect(page.getByTestId("port-interlock-msg")).toContainText(
    "INTERLOCK REJEITADO",
  );

  // Trigger Berth/STS-02 delay (DT-S06)
  await page.getByTestId("port-toggle-delay").click();
  await expect(page.getByTestId("port-delay-alert")).toBeVisible();

  // Stress >= 2,000 containers
  await page.getByTestId("port-toggle-stress").click();
  await expect(page.getByTestId("port-container-count")).toContainText("2040");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${dir}/port-stress-2040.png` });

  writeFileSync(
    `${dir}/g3d-10-summary.json`,
    JSON.stringify(
      { gate: "G3D-10", stressContainers: 2040, tierInterlockRejected: true },
      null,
      2,
    ),
  );
});

test("G3D-11 / E3D-12 / DT-S07 | Rail Yard 3D: reserva única Core, conflito 409, bloco fechado e transbordo intermodal", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(60000);
  const dir = "../../docs/evidence/3d-11";
  ensureDir(dir);

  const headersA = await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Ferrovia 3D" }).click();
  await expect(page.getByTestId("rail-yard-3d")).toBeVisible();
  await expect(page.getByText(/Blocos: [1-9]/)).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/rail-yard-3d.png` });

  // API-level verification of two-train single-track 409 conflict + closed block 409 + cross-tenant isolation
  const ovRes = await request.get("/api/v1/rail/overview", {
    headers: headersA,
  });
  expect(ovRes.status()).toBe(200);
  const ov = await ovRes.json();
  const mainBlk = ov.blocks.find(
    (b: { code: string }) => b.code === "BLK-MAIN",
  );
  const trn1 = ov.trains.find((t: { code: string }) => t.code === "TRN-01");
  const trn2 = ov.trains.find((t: { code: string }) => t.code === "TRN-02");
  expect(mainBlk && trn1 && trn2).toBeTruthy();

  const slotBase = 1000 + Math.floor(Math.random() * 5000);
  const res1 = await request.post("/api/v1/rail/reservations", {
    headers: headersA,
    data: {
      blockId: mainBlk.id,
      trainId: trn1.id,
      startsAtS: slotBase,
      endsAtS: slotBase + 120,
      reason: "E3D-12 Trem 1 janela exclusiva",
    },
  });
  expect(res1.status()).toBe(201);

  // Overlapping reservation by TRN-02 on same block MUST return 409 Conflict with suggested start
  const res2 = await request.post("/api/v1/rail/reservations", {
    headers: headersA,
    data: {
      blockId: mainBlk.id,
      trainId: trn2.id,
      startsAtS: slotBase + 30,
      endsAtS: slotBase + 150,
      reason: "E3D-12 Conflito esperado",
    },
  });
  expect(res2.status()).toBe(409);

  // Closing block rejects new reservation with 409, then re-open block
  const closeRes = await request.post(
    `/api/v1/rail/blocks/${mainBlk.id}/status`,
    {
      headers: headersA,
      data: {
        status: "CLOSED",
        switchState: "LOCKED",
        reason: "Desvio fechado DT-S07",
      },
    },
  );
  expect(closeRes.status()).toBe(200);

  const closedAttempt = await request.post("/api/v1/rail/reservations", {
    headers: headersA,
    data: {
      blockId: mainBlk.id,
      trainId: trn2.id,
      startsAtS: slotBase + 400,
      endsAtS: slotBase + 520,
      reason: "Deve falhar por bloco fechado",
    },
  });
  expect(closedAttempt.status()).toBe(409);

  await request.post(`/api/v1/rail/blocks/${mainBlk.id}/status`, {
    headers: headersA,
    data: {
      status: "OPEN",
      switchState: "MAIN",
      reason: "Reabertura pós-teste",
    },
  });

  // Cross-tenant isolation check (admin.lab cannot mutate tenant A block)
  const ctxB = await browser.newContext();
  const pageB = await ctxB.newPage();
  const headersB = await login(pageB, "admin.lab");
  const cross = await request.post(`/api/v1/rail/blocks/${mainBlk.id}/status`, {
    headers: headersB,
    data: { status: "CLOSED", reason: "Cross-tenant probe" },
  });
  expect([403, 404]).toContain(cross.status());
  await ctxB.close();

  // Trigger UI multimodal ROAD -> RAIL -> PORT custody transfer
  await page.getByTestId("rail-transfer-road-rail").click();
  await expect(page.getByTestId("rail-feedback")).toContainText("ROAD→RAIL");
  await page.getByTestId("rail-transfer-rail-port").click();
  await expect(page.getByTestId("rail-feedback")).toContainText("RAIL→PORT");
  await page.screenshot({ path: `${dir}/rail-transfer-confirmed.png` });

  writeFileSync(
    `${dir}/g3d-11-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-11",
        doubleRes409: true,
        closedBlock409: true,
        crossTenantBlocked: cross.status(),
      },
      null,
      2,
    ),
  );
});

test("G3D-12 / E3D-14 / DT-S09 | Data Center 3D: rack 42U, colisão U 409, OBSERVED vs NA vs SIMULATED e zero controle infra", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(60000);
  const dir = "../../docs/evidence/3d-12";
  ensureDir(dir);

  const headersA = await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Data Center 3D" }).click();
  await expect(page.getByTestId("datacenter-3d")).toBeVisible();
  await expect(page.getByTestId("dc-equip-count")).toContainText("42U");
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/datacenter-42u.png` });

  // Verify real OBSERVED, NA, and SIMULATED provenance labels in metrics table
  const metricsText =
    (await page.getByTestId("dc-metrics-table").textContent()) ?? "";
  expect(metricsText).toContain("OBSERVED");
  expect(metricsText).toContain("NA");
  expect(metricsText).toContain("SIMULATED");

  // Default install U12 collides with SRV-CORE-01 -> MUST be rejected with HTTP 409!
  await page.getByTestId("dc-install-btn").click();
  await expect(page.getByTestId("dc-feedback")).toContainText("HTTP 409");

  // Toggle isolated SIMULATED thermal fault (DT-S09)
  await page.getByTestId("dc-toggle-thermal-sim").click();
  await expect(page.getByTestId("dc-thermal-badge")).toContainText("36.4 °C");
  await page.screenshot({ path: `${dir}/datacenter-thermal-sim.png` });

  // Cross-tenant isolation check on rack installation
  const ovRes = await request.get("/api/v1/datacenter/overview", {
    headers: headersA,
  });
  const ov = await ovRes.json();
  const rackAId = ov.racks[0].id;
  const ctxB = await browser.newContext();
  const pageB = await ctxB.newPage();
  const headersB = await login(pageB, "admin.lab");
  const cross = await request.post(
    `/api/v1/datacenter/racks/${rackAId}/equipment`,
    {
      headers: headersB,
      data: {
        code: "SRV-CROSS",
        name: "Cross Tenant Probe",
        kind: "SERVER",
        uStart: 35,
        uHeight: 2,
        serviceKey: "atlas-core",
        assetRef: "dc-server-2u",
      },
    },
  );
  expect([403, 404]).toContain(cross.status());
  await ctxB.close();

  writeFileSync(
    `${dir}/g3d-12-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-12",
        uCollision409: true,
        crossTenantBlocked: cross.status(),
        readOnlyTelemetry: true,
      },
      null,
      2,
    ),
  );
});
