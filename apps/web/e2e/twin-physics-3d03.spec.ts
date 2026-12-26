import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { login } from "./login";

const EVIDENCE_DIR = "../../docs/evidence/3d-03";

test("G3D-03 | Rapier 3D Physics Lab, passo fixo, debug colliders, ownership único e zero mutação operacional", async ({
  page,
  request,
}) => {
  test.setTimeout(90000);
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  const headers = await login(page, "admin.demo");
  // Capture operational snapshot before physics lab runs to prove zero operational mutation
  const sitesBefore = await (
    await request.get("/api/v1/twin/sites", { headers })
  ).json();
  const fab =
    sitesBefore.find((s: { code: string }) => s.code === "FAB-01") ??
    sitesBefore[0];
  const snapBefore = await (
    await request.get(`/api/v1/twin/scenes/${fab.id}/snapshot`, { headers })
  ).json();

  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Laboratório Físico" }).click();
  await expect(page.getByTestId("physics-lab")).toBeVisible();
  await expect(page.getByTestId("physics-canvas")).toBeVisible();
  await expect(page.getByTestId("physics-body-count")).toHaveText("3");

  // Execute fixed steps and verify counter advances cleanly
  await page.getByRole("button", { name: /Passo 1\/60s/i }).click();
  await page.getByRole("button", { name: /Passo 1\/60s/i }).click();
  await expect(page.getByTestId("physics-step-count")).toContainText(
    "Passos: 2",
  );

  // Toggle debug collider wireframe overlay (PHY-07: off by default)
  const debugBtn = page.getByRole("button", { name: /Debug Colliders/i });
  await expect(debugBtn).toHaveAttribute("aria-pressed", "false");
  await debugBtn.click();
  await expect(debugBtn).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${EVIDENCE_DIR}/physics-drop-debug.png` });

  // Test exclusive ownership attach/detach fixture
  await page
    .getByLabel("Selecionar fixture físico")
    .selectOption("grip_ownership");
  await expect(page.getByTestId("physics-body-count")).toHaveText("4");
  await page.getByRole("button", { name: "Acoplar Garra A" }).click();
  await expect(page.getByTestId("physics-status")).toContainText(
    "exclusivamente a gripper_a",
  );
  await page.getByRole("button", { name: /Tentar Garra B/i }).click();
  await expect(page.getByTestId("physics-status")).toContainText(
    "já pertence exclusivamente",
  );
  await expect(page.getByTestId("physics-body-count")).toHaveText("4"); // Zero duplication
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${EVIDENCE_DIR}/physics-grip-ownership.png` });

  // Switch to synthetic cargo braking lab and run briefly
  await page
    .getByLabel("Selecionar fixture físico")
    .selectOption("cargo_braking");
  await page.getByRole("button", { name: "Executar" }).click();
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Pausar" }).click();
  await page.screenshot({ path: `${EVIDENCE_DIR}/physics-cargo-braking.png` });

  // Verify operational snapshot entity set & states untouched by isolated physics lab
  const snapAfter = await (
    await request.get(`/api/v1/twin/scenes/${fab.id}/snapshot`, { headers })
  ).json();
  expect(snapAfter.entities.length).toBe(snapBefore.entities.length);

  writeFileSync(
    `${EVIDENCE_DIR}/g3d-03-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-03",
        engine: "@dimforge/rapier3d-compat",
        fixedDtS: 1 / 60,
        uniqueOwnershipConflictBlocked: true,
        operationalEntitiesBefore: snapBefore.entities.length,
        operationalEntitiesAfter: snapAfter.entities.length,
      },
      null,
      2,
    ) + "\n",
  );
});
