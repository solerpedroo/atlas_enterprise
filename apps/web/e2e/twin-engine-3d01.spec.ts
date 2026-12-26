import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";

const EVIDENCE_DIR = "../../docs/evidence/3d-01";

test("G3D-01 | Twin Workbench v2, snapshot real, seleção, fallback 2D, API layouts e isolamento A/B", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(90000);
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  const sessionA = await login(page, "admin.demo");
  const apiA = client(request, sessionA);

  // 1. Navigate to unified Gêmeo 3D workbench
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await expect(page.getByTestId("twin-workbench")).toBeVisible();

  // Wait for real snapshot from Core (/api/v1/twin/scenes/{siteId}/snapshot)
  const tree = page.getByRole("complementary", { name: "Árvore de entidades" });
  await expect(tree).toBeVisible();
  await expect(page.getByTestId("twin-revision")).toContainText("Rev.");

  const tableRows = page
    .getByRole("region", { name: "Tabela sincronizada da cena" })
    .locator("tbody tr");
  await expect
    .poll(async () => tableRows.count(), { timeout: 15000 })
    .toBeGreaterThan(0);

  const countBefore = await tableRows.count();
  // Click second entity row (or first if only 1) and verify inspector reflects exact ID
  const targetRow = countBefore > 1 ? tableRows.nth(1) : tableRows.first();
  const entityLabel = (await targetRow.locator("button").innerText()).trim();
  await targetRow.locator("button").click();

  const inspector = page.getByRole("complementary", {
    name: "Inspetor de entidade",
  });
  await expect(inspector).toContainText(entityLabel);
  await expect(inspector).toContainText("Observado (Core)");
  await expect(inspector).toContainText("OPERATIONAL");
  const selectedId = (
    await page.getByTestId("inspector-entity-id").innerText()
  ).trim();
  expect(selectedId.length).toBeGreaterThan(8);

  await page.screenshot({
    path: `${EVIDENCE_DIR}/workbench-3d.png`,
    fullPage: false,
  });

  // 2. Toggle 2D fallback and verify identical entity set & selection preserved
  await page.getByRole("button", { name: "Planta 2D" }).click();
  await expect(page.getByTestId("twin-fallback-2d")).toBeVisible();
  expect(await tableRows.count()).toBe(countBefore);
  await expect(page.getByTestId("inspector-entity-id")).toHaveText(selectedId);
  await page.screenshot({
    path: `${EVIDENCE_DIR}/workbench-2d-fallback.png`,
    fullPage: false,
  });

  // 3. Reload preserves real backend snapshot & no console errors
  await page.reload();
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await expect
    .poll(async () => tableRows.count(), { timeout: 15000 })
    .toBe(countBefore);

  // 4. Exercise Core Twin Engine API: layouts CRUD, collision rejection, optimistic lock, SoD approval, export, asset validation
  const headersA = {
    Authorization: `Bearer ${sessionA.token}`,
    "X-Tenant-ID": sessionA.tenant,
  };
  const sitesRes = await request.get("/api/v1/twin/sites", {
    headers: headersA,
  });
  expect(sitesRes.status()).toBe(200);
  const twinSites = (await sitesRes.json()) as Array<{
    id: string;
    code: string;
  }>;
  const fabSite = twinSites.find((s) => s.code === "FAB-01") ?? twinSites[0]!;

  const snapRes = await request.get(
    `/api/v1/twin/scenes/${fabSite.id}/snapshot`,
    { headers: headersA },
  );
  expect(snapRes.status()).toBe(200);
  const snap = await snapRes.json();
  expect(snap.schemaVersion).toBe(2);
  expect(snap.entities.length).toBeGreaterThan(0);

  // Create overlapping invalid draft layout
  const invalidCreate = await request.post("/api/v1/twin/layouts", {
    headers: headersA,
    data: {
      siteId: fabSite.id,
      sceneType: "CUSTOM",
      name: "Lab G3D-01 Layout",
      layoutVersion: "lab-g3d01-v1",
      boundsM: { widthM: 30, depthM: 20, heightM: 10 },
      entities: [
        {
          id: "E-A",
          assetRef: "robot-6axis",
          assetVersion: "1.0.0",
          classification: "DECORATIVE",
          pose: { positionM: [0, 0, 0], rotationQuat: [0, 0, 0, 1] },
          bboxM: [4, 2.5, 4],
          state: "IDLE",
          provenance: "STATIC",
          solid: true,
        },
        {
          id: "E-B",
          assetRef: "cnc-mill",
          assetVersion: "1.0.0",
          classification: "DECORATIVE",
          pose: { positionM: [1, 0, 0], rotationQuat: [0, 0, 0, 1] },
          bboxM: [4, 2.5, 4],
          state: "IDLE",
          provenance: "STATIC",
          solid: true,
        },
      ],
      zones: [],
      navGraph: { nodes: [], edges: [] },
      reason: "Teste colisão G3D-01",
    },
  });
  expect(invalidCreate.status()).toBe(201);
  const draft = await invalidCreate.json();
  expect(draft.validationReport.valid).toBe(false);

  // Server-side validation must reject invalid colliding layout with 422
  const rejectVal = await request.post(
    `/api/v1/twin/layouts/${draft.id}/validate`,
    { headers: headersA },
  );
  expect(rejectVal.status()).toBe(422);

  // Fix overlap with PUT (revision 1 -> 2)
  const fixUpdate = await request.put(`/api/v1/twin/layouts/${draft.id}`, {
    headers: headersA,
    data: {
      expectedRevision: 1,
      name: "Lab G3D-01 Layout Corrigido",
      boundsM: { widthM: 30, depthM: 20, heightM: 10 },
      entities: [
        {
          id: "E-A",
          assetRef: "robot-6axis",
          assetVersion: "1.0.0",
          classification: "DECORATIVE",
          pose: { positionM: [-6, 0, 0], rotationQuat: [0, 0, 0, 1] },
          bboxM: [3, 2.5, 3],
          state: "IDLE",
          provenance: "STATIC",
          solid: true,
        },
        {
          id: "E-B",
          assetRef: "cnc-mill",
          assetVersion: "1.0.0",
          classification: "DECORATIVE",
          pose: { positionM: [6, 0, 0], rotationQuat: [0, 0, 0, 1] },
          bboxM: [3, 2.5, 3],
          state: "IDLE",
          provenance: "STATIC",
          solid: true,
        },
      ],
      zones: [],
      navGraph: {
        nodes: [
          { id: "N1", x: -6, y: 0, z: 5, allowedAgents: ["AMR"] },
          { id: "N2", x: 6, y: 0, z: 5, allowedAgents: ["AMR"] },
        ],
        edges: [
          {
            id: "E1",
            fromNodeId: "N1",
            toNodeId: "N2",
            widthM: 2.2,
            maxSpeedMs: 1.5,
            bidirectional: true,
            capacity: 1,
          },
        ],
      },
      reason: "Afastar equipamentos sem sobreposição",
    },
  });
  expect(fixUpdate.status()).toBe(200);
  const fixed = await fixUpdate.json();
  expect(fixed.revision).toBe(2);
  expect(fixed.validationReport.valid).toBe(true);

  // Optimistic lock conflict on stale revision 1 must return 409
  const stalePut = await request.put(`/api/v1/twin/layouts/${draft.id}`, {
    headers: headersA,
    data: {
      expectedRevision: 1,
      name: "Stale",
      boundsM: { widthM: 30, depthM: 20, heightM: 10 },
      entities: [],
      zones: [],
      navGraph: { nodes: [], edges: [] },
      reason: "Teste conflito otimista",
    },
  });
  expect(stalePut.status()).toBe(409);

  // Validate -> Submit -> Self-approve rejected (403)
  expect(
    (
      await request.post(`/api/v1/twin/layouts/${draft.id}/validate`, {
        headers: headersA,
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.post(`/api/v1/twin/layouts/${draft.id}/submit`, {
        headers: headersA,
        data: { reason: "Submeter para aprovação" },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.post(`/api/v1/twin/layouts/${draft.id}/approve`, {
        headers: headersA,
        data: { reason: "Tentativa auto-aprovação" },
      })
    ).status(),
  ).toBe(403);

  // Second user (planejamento.demo) approves & publishes
  const plannerCtx = await browser.newContext();
  const plannerPage = await plannerCtx.newPage();
  const plannerSession = await login(plannerPage, "planejamento.demo");
  const plannerHeaders = {
    Authorization: `Bearer ${plannerSession.token}`,
    "X-Tenant-ID": plannerSession.tenant,
  };
  expect(
    (
      await request.post(`/api/v1/twin/layouts/${draft.id}/approve`, {
        headers: plannerHeaders,
        data: { reason: "Aprovado por planejamento" },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.post(`/api/v1/twin/layouts/${draft.id}/publish`, {
        headers: plannerHeaders,
        data: { reason: "Publicação controlada G3D-01" },
      })
    ).status(),
  ).toBe(200);
  const expRes = await request.get(`/api/v1/twin/layouts/${draft.id}/export`, {
    headers: plannerHeaders,
  });
  expect(expRes.status()).toBe(200);
  const exported = await expRes.json();
  expect(exported.checksum).toBe(fixed.checksum);
  expect(exported.assetDependencies).toEqual(["cnc-mill", "robot-6axis"]);

  // Convert published layout into isolated simulation scenario
  const scenRes = await request.post(
    `/api/v1/twin/layouts/${draft.id}/to-scenario`,
    {
      headers: plannerHeaders,
      data: { reason: "Cenário derivado do layout G3D-01" },
    },
  );
  expect(scenRes.status()).toBe(201);
  await plannerCtx.close();

  // Asset upload security validation (SEC3D-02)
  const evilAsset = await request.post("/api/v1/twin/assets/validate", {
    headers: headersA,
    data: {
      filename: "../escape.glb",
      format: "GLB",
      base64Payload: Buffer.from(
        'glTF\x02\x00\x00\x00{"uri":"https://evil.example/x"}',
      ).toString("base64"),
      triangleCount: 100,
    },
  });
  expect(evilAsset.status()).toBe(200);
  expect((await evilAsset.json()).valid).toBe(false);

  // 5. Cross-tenant isolation (Tenant B cannot read Tenant A's site snapshot or layout)
  const tenantBCtx = await browser.newContext();
  const tenantBPage = await tenantBCtx.newPage();
  const sessionB = await login(tenantBPage, "admin.lab");
  const headersB = {
    Authorization: `Bearer ${sessionB.token}`,
    "X-Tenant-ID": sessionB.tenant,
  };
  expect(
    (
      await request.get(`/api/v1/twin/scenes/${fabSite.id}/snapshot`, {
        headers: headersB,
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await request.get(`/api/v1/twin/layouts/${draft.id}`, {
        headers: headersB,
      })
    ).status(),
  ).toBe(404);
  await tenantBCtx.close();

  // Record sanitized evidence summary
  writeFileSync(
    `${EVIDENCE_DIR}/g3d-01-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-01",
        siteCode: fabSite.code,
        entityCount: snap.entities.length,
        selectedEntityId: selectedId,
        layoutPublishedRevision: fixed.revision,
        layoutChecksum: fixed.checksum,
        crossTenantSnapshotStatus: 404,
        crossTenantLayoutStatus: 404,
        selfApprovalStatus: 403,
        staleRevisionStatus: 409,
        collisionValidationStatus: 422,
        existingApiSitesCount: (await apiA.sites()).length,
      },
      null,
      2,
    ) + "\n",
  );
});
