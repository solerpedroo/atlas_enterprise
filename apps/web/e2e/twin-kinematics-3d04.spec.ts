import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { login } from "./login";

const EVIDENCE_DIR = "../../docs/evidence/3d-04";

test("G3D-04 | Rigs articulados, IK 6-DOF (alvo válido e rejeitado), interrupção MotionSpan e carga única", async ({
  page,
}) => {
  test.setTimeout(90000);
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: /Mecanismos & IK/i }).click();
  await expect(page.getByTestId("mechanism-viewer")).toBeVisible();
  await expect(page.getByTestId("mechanism-canvas")).toBeVisible();

  // Verify clock-driven pick/place cycle carries unique payload
  await expect(page.getByTestId("mech-phase")).toContainText("carry_payload");
  await expect(page.getByTestId("mech-payload-status")).toContainText(
    "SIM (1 única)",
  );

  // Interrupt at current logical time -> freezes pose cleanly
  await page.getByRole("button", { name: /Interromper em t/i }).click();
  await expect(page.getByTestId("mechanism-viewer")).toContainText(
    "INTERRUPTED",
  );

  // Enable 6-DOF analytical IK -> verify valid target solved and unreachable target rejected
  await page.getByRole("button", { name: /Ativar Alvo IK 6-DOF/i }).click();
  await expect(page.getByTestId("ik-validation-status")).toContainText(
    "Alcançável",
  );
  await page.waitForTimeout(450);
  await page.screenshot({
    path: `${EVIDENCE_DIR}/mechanism-robot-ik-valid.png`,
  });

  await page.getByRole("button", { name: "Alvo Inalcançável" }).click();
  await expect(page.getByTestId("ik-validation-status")).toContainText(
    "Rejeitado",
  );
  await page.waitForTimeout(350);
  await page.screenshot({
    path: `${EVIDENCE_DIR}/mechanism-robot-ik-rejected.png`,
  });

  // Switch to STS Quay Crane articulated mechanism
  await page
    .getByLabel("Selecionar mecanismo articulado")
    .selectOption("sts-quay-crane");
  await expect(page.getByTestId("mech-phase")).toContainText("hoist_container");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${EVIDENCE_DIR}/mechanism-sts-crane.png` });

  writeFileSync(
    `${EVIDENCE_DIR}/g3d-04-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-04",
        ikReachableVerified: true,
        ikUnreachableRejected: true,
        interruptionFreezeVerified: true,
        mechanismsChecked: ["robot-6axis", "sts-quay-crane"],
      },
      null,
      2,
    ) + "\n",
  );
});
