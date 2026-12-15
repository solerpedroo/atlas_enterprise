import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
test("IAM-03 | delegação limitada, revogação e troca de contexto", async ({
  page,
  browser,
  request,
}) => {
  const second = await browser.newPage();
  const [master, regional] = await Promise.all([
    login(page),
    login(second, "multi.demo"),
  ]);
  const admin = client(request, master);
  const viewer = client(request, regional);
  const list = async () => {
    const response = await admin.get("permissions");
    expect(response.status()).toBe(200);
    return ((await response.json()) as Required<Model["Account"]>[]).find(
      (u) => u.displayName === "multi.demo",
    )!;
  };
  const before = await list();
  const endpoint = "permissions/" + before.subject;
  const sites = (await (await admin.get("sites")).json()) as Required<
    Model["Site"]
  >[];
  const fab = sites.find((s) => s.code === "FAB-01")!;
  const body = {
    role: "WAREHOUSE",
    enabled: true,
    version: before.version,
    sites: [fab.id],
    reason: "Cobertura de turno",
  };
  expect((await viewer.get("permissions")).status()).toBe(403);
  expect((await viewer.post(endpoint, body)).status()).toBe(403);
  expect(
    (await admin.post(endpoint, { ...body, role: "ADMIN" })).status(),
  ).toBe(400);
  const memberships = (await (
    await viewer.get("memberships")
  ).json()) as Required<Model["Membership"]>[];
  expect(memberships).toHaveLength(2);
  const lab = memberships.find((t) => t.tenantId !== regional["X-Tenant-ID"])!;
  const labClient = client(request, {
    ...regional,
    "X-Tenant-ID": lab.tenantId,
  });
  const [labSite] = (await (await labClient.get("sites")).json()) as Required<
    Model["Site"]
  >[];
  expect(
    (await admin.post(endpoint, { ...body, sites: [labSite!.id] })).status(),
  ).toBe(403);
  await second.getByRole("button", { name: "Atlas Demo Industries" }).click();
  await second.getByLabel("Empresa ativa").selectOption(lab.tenantId);
  await second.getByRole("button", { name: "Estoque" }).click();
  await expect(second.getByLabel("Unidade de estoque")).toHaveValue(
    labSite!.id,
  );
  await second.getByRole("button", { name: lab.name }).click();
  await second
    .getByLabel("Empresa ativa")
    .selectOption(regional["X-Tenant-ID"]);
  await second.getByRole("button", { name: "Estoque" }).click();
  await expect(second.getByText("Nenhuma unidade autorizada.")).toBeVisible();
  try {
    await page.getByRole("button", { name: "Atlas Demo Industries" }).click();
    await page
      .getByRole("row")
      .filter({ hasText: "multi.demo" })
      .getByRole("button", { name: "Gerenciar" })
      .click();
    await page.getByLabel("Papel").selectOption("WAREHOUSE");
    await page.getByLabel(/FAB-01/).check();
    await page.getByLabel("Motivo da alteração").fill(body.reason);
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Aplicar permissões" }).click();
    await expect(page.getByText("Permissões atualizadas.")).toBeVisible();
    await page.screenshot({
      path: "../../.local/permissions.png",
      fullPage: true,
    });
    expect((await admin.post(endpoint, body)).status()).toBe(409);
    expect((await viewer.get("permissions")).status()).toBe(403);
    expect(await (await viewer.get("sites")).json()).toMatchObject([
      { id: fab.id },
    ]);
    await expect(second.getByLabel("Unidade de estoque")).toHaveValue(fab.id, {
      timeout: 16000,
    });
    await expect(
      second.getByRole("button", { name: "Receber lote" }),
    ).toBeVisible();
    const changed = await list();
    await admin.create(endpoint, {
      ...body,
      sites: [],
      enabled: false,
      version: changed.version,
    });
    expect((await viewer.get("sites")).status()).toBe(403);
    expect(
      (await viewer.get("inventory/balances?siteId=" + fab.id)).status(),
    ).toBe(403);
    expect((await labClient.get("sites")).status()).toBe(200);
    await expect(
      second.getByRole("button", { name: "Receber lote" }),
    ).toHaveCount(0, { timeout: 16000 });
    await expect(
      second.getByRole("button", { name: "Acessar Atlas Isolation Lab" }),
    ).toBeVisible({ timeout: 16000 });
  } finally {
    const current = await list();
    if (current.version !== before.version)
      await admin.create(endpoint, {
        role: before.role,
        enabled: before.enabled,
        sites: before.sites,
        version: current.version,
        reason: "Encerrar cobertura de turno",
      });
    await second.close();
  }
});
