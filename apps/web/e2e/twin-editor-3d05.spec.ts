import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { login } from "./login";

const EVIDENCE_DIR = "../../docs/evidence/3d-05";

test("G3D-05 / E3D-03 / E3D-04 | Scene Studio: 10 objetos, transform, undo/redo, colisão rejeitada, conflito 409, salvar/reabrir e publicar", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(90000);
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  const headersA = await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Scene Studio" }).click();
  await expect(page.getByTestId("scene-studio")).toBeVisible();
  await expect(page.getByTestId("studio-canvas")).toBeVisible();

  // Template starts with 10 industrial objects across 6+ families + connected nav graph
  await expect(page.getByText("Hierarquia (10 entidades)")).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${EVIDENCE_DIR}/scene-studio-template.png` });

  // Transform entity CNC-01 numerically + rotate + verify Undo/Redo
  const posX = page.getByLabel("Posição X");
  const yaw = page.getByLabel("Rotação Yaw");
  await posX.fill("-10");
  await yaw.fill("45");
  await expect(page.getByTestId("studio-undo-depth")).toContainText("Undo: 2");

  // Undo & Redo preserve precision
  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(yaw).toHaveValue("0");
  await page.getByRole("button", { name: "Refazer" }).click();
  await expect(yaw).toHaveValue("45");

  // Save draft to real Core PostgreSQL
  await page.getByRole("button", { name: "Salvar Rascunho" }).click();
  await expect(page.getByTestId("studio-feedback")).toContainText(
    "Rascunho salvo no Core",
  );
  await expect(page.getByTestId("studio-state-badge")).toContainText("DRAFT");

  // Move CNC-01 directly on top of ROB-01 (-5, 0, -6) to trigger live spatial collision + server 422 rejection
  await posX.fill("-5");
  await expect(page.getByTestId("studio-validation-list")).toContainText(
    "ENTITY_COLLISION",
  );
  await page.screenshot({ path: `${EVIDENCE_DIR}/scene-studio-collision.png` });

  // Undo collision back to valid position -> save update (rev 1 -> 2) -> validate Core -> submit
  await page.getByRole("button", { name: "Desfazer" }).click();
  await page.getByRole("button", { name: "Salvar Rascunho" }).click();
  await expect(page.getByTestId("studio-state-badge")).toContainText("Rev. 2");

  await page.getByRole("button", { name: "Validar Core" }).click();
  await expect(page.getByTestId("studio-state-badge")).toContainText(
    "VALIDATED",
  );

  // Simulate concurrent edit by another session on the same layout to trigger 409 Conflict banner (DT-S10)
  const listRes = await request.get("/api/v1/twin/layouts", {
    headers: headersA,
  });
  const layouts = (await listRes.json()) as Array<{
    id: string;
    name: string;
    revision: number;
  }>;
  const created = layouts.find((l) => l.name === "Site de Laboratório 3D")!;
  expect(created).toBeTruthy();

  const detailRes = await request.get(`/api/v1/twin/layouts/${created.id}`, {
    headers: headersA,
  });
  const detail = await detailRes.json();
  // Concurrent PUT advances revision 2 -> 3 behind UI's back
  const concurrentPut = await request.put(
    `/api/v1/twin/layouts/${created.id}`,
    {
      headers: headersA,
      data: {
        expectedRevision: detail.revision,
        name: detail.name,
        boundsM: detail.boundsM,
        entities: detail.entities,
        zones: detail.zones,
        navGraph: detail.navGraph,
        reason: "Edição concorrente simulada",
      },
    },
  );
  expect(concurrentPut.status()).toBe(200);

  // UI tries to save stale revision 2 -> MUST display 409 Conflict banner without silent overwrite!
  await page.getByRole("button", { name: "Salvar Rascunho" }).click();
  await expect(page.getByTestId("studio-conflict-banner")).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE_DIR}/scene-studio-conflict.png` });

  // Reload current revision cleanly -> validate -> submit -> second user approves & publishes
  await page.getByRole("button", { name: "Recarregar revisão atual" }).click();
  await expect(page.getByTestId("studio-state-badge")).toContainText("Rev. 3");
  await page.getByRole("button", { name: "Validar Core" }).click();
  await page.getByRole("button", { name: "Submeter" }).click();
  await expect(page.getByTestId("studio-state-badge")).toContainText(
    "PENDING_APPROVAL",
  );

  // Second user (planejamento.demo) approves & publishes via Core API (separation of duties)
  const ctx2 = await browser.newContext();
  const p2 = await ctx2.newPage();
  const h2 = await login(p2, "planejamento.demo");
  expect(
    (
      await request.post(`/api/v1/twin/layouts/${created.id}/approve`, {
        headers: h2,
        data: { reason: "Aprovação Scene Studio E3D-04" },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.post(`/api/v1/twin/layouts/${created.id}/publish`, {
        headers: h2,
        data: { reason: "Publicação Scene Studio E3D-04" },
      })
    ).status(),
  ).toBe(200);
  await ctx2.close();

  // Switch to 2D editor fallback to verify non-GPU equivalence (EDT-08)
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.getByTestId("twin-fallback-2d")).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE_DIR}/scene-studio-2d.png` });

  writeFileSync(
    `${EVIDENCE_DIR}/g3d-05-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-05",
        layoutId: created.id,
        entitiesCount: 10,
        collisionDetectedLive: true,
        optimisticLockConflictHandled409: true,
        separationOfDutiesApprovedAndPublished: true,
        fallback2dVerified: true,
      },
      null,
      2,
    ) + "\n",
  );
});
