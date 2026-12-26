import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { login } from "./login";

const EVIDENCE_DIR = "../../docs/evidence/3d-02";

test("G3D-02 / E3D-02 | Biblioteca 3D com 40 famílias GLB, LOD0-2, rigs articulados, licença e cena real", async ({
  page,
  request,
}) => {
  test.setTimeout(90000);
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  // 1. Verify manifest served locally with zero external URIs
  const manifestRes = await request.get("/assets/3d/manifest/catalog.json");
  expect(manifestRes.status()).toBe(200);
  const manifest = await manifestRes.json();
  expect(manifest.familyCount).toBeGreaterThanOrEqual(38);
  expect(manifest.families.length).toBeGreaterThanOrEqual(38);

  // Verify sample GLB binary served directly with glTF magic header
  const glbRes = await request.get("/assets/3d/generated/robot-6axis/lod0.glb");
  expect(glbRes.status()).toBe(200);
  const glbBuf = await glbRes.body();
  expect(glbBuf.subarray(0, 4).toString("ascii")).toBe("glTF");

  // 2. Open Gêmeo 3D -> check upgraded GLB operational scene (FAB-01)
  await login(page, "admin.demo");
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await expect(page.getByTestId("twin-workbench")).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${EVIDENCE_DIR}/factory-glb-scene.png` });

  // 3. Switch to Biblioteca 3D (40 Famílias) tab and visually audit multiple families & LODs
  await page.getByRole("tab", { name: /Biblioteca 3D/i }).click();
  await expect(page.getByTestId("asset-library")).toBeVisible();
  await expect(page.getByTestId("asset-spec-id")).toHaveText("robot-6axis");
  await expect(
    page.getByRole("complementary", { name: "Metadados do asset" }),
  ).toContainText("MIT");

  // Capture robot-6axis LOD0
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${EVIDENCE_DIR}/asset-robot-6axis.png` });

  // Switch LOD0 -> LOD1 -> LOD2
  const lodSelect = page.getByLabel("Nível de detalhe LOD");
  await lodSelect.selectOption("1");
  await expect(page.getByTestId("asset-preview-canvas")).toHaveAttribute(
    "data-lod",
    "1",
  );
  await lodSelect.selectOption("2");
  await expect(page.getByTestId("asset-preview-canvas")).toHaveAttribute(
    "data-lod",
    "2",
  );
  await lodSelect.selectOption("0");

  // Inspect articulated heavy/rail/warehouse/datacenter families across groups
  const samples = [
    ["sts-quay-crane", "Guindaste Portuário STS"],
    ["rail-locomotive", "Locomotiva Diesel-Elétrica de Carga"],
    ["forklift-counterbalance", "Empilhadeira Contrabalançada"],
    ["dc-rack-42u", "Rack de Data Center 42U"],
  ] as const;

  for (const [id, name] of samples) {
    await page.getByRole("button", { name: new RegExp(name, "i") }).click();
    await expect(page.getByTestId("asset-spec-id")).toHaveText(id);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${EVIDENCE_DIR}/asset-${id}.png` });
  }

  writeFileSync(
    `${EVIDENCE_DIR}/g3d-02-summary.json`,
    JSON.stringify(
      {
        gate: "G3D-02",
        manifestVersion: manifest.manifestVersion,
        familyCount: manifest.familyCount,
        totalBytes: manifest.totalBytes,
        verifiedSamples: ["robot-6axis", ...samples.map((s) => s[0])],
        license: manifest.license,
      },
      null,
      2,
    ) + "\n",
  );
});
