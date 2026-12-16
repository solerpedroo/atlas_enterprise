import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Place = Required<components["schemas"]["WarehousePlace"]>;

test("WMS-01 | geometria, concorrência entre lotes, capacidade e isolamento", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(90000);
  const api = client(request, await login(page));
  const code = "WMS-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const siteId = await api.create("sites", {
    code,
    name: "Centro de distribuição",
    kind: "DC",
    zone: "America/Sao_Paulo",
    latitude: -23,
    longitude: -47,
  });
  const reason = "Conferência de endereçamento";
  const floor = {
    siteId,
    revision: 0,
    widthMm: 8000,
    depthMm: 6000,
    heightMm: 5000,
    reason,
  };
  const product = {
    sku: code,
    name: "Caixa local",
    uom: "UN",
    massG: 300,
    widthMm: 100,
    depthMm: 100,
    heightMm: 100,
    costCents: 500,
    safety: 0,
    leadDays: 2,
    packaging: "Caixa",
    temperature: "AMBIENT",
    maxStackG: 3000,
    perishable: false,
  };
  const productId = await api.create("products", product);
  const second = await api.create("products", { ...product, sku: code + "B" });
  const url = "warehouse/layout?siteId=" + siteId;
  const layout = async () => {
    const result = await api.get(url);
    expect(result.status(), await result.text()).toBe(200);
    return await result.json();
  };
  const save = "warehouse/places",
    receive = "inventory/receipts";
  const place = {
    siteId,
    reason,
    revision: 1,
    kind: "BIN",
    area: "A",
    rack: "R1",
    tier: 1,
    xMm: 0,
    yMm: 0,
    zMm: 0,
    widthMm: 1000,
    heightMm: 1000,
    depthMm: 1000,
    maxMassG: 3000,
    temperature: "AMBIENT",
    code: "R1-N1",
    allowedSku: code,
  };
  expect((await layout()).floor ?? null).toBeNull();
  const key = crypto.randomUUID();
  expect(await api.create("warehouse/floor", floor, key)).toBe(siteId);
  expect(await api.create("warehouse/floor", floor, key)).toBe(siteId);
  expect(
    (
      await api.post("warehouse/floor", { ...floor, widthMm: 5500 }, key)
    ).status(),
  ).toBe(409);
  expect((await api.post(save, { ...place, xMm: 7001 })).status()).toBe(422);
  const locationId = await api.create(save, place);
  const next = { ...place, revision: 2, rack: "R2", code: "R2-N1" };
  expect((await api.post(save, { ...next, xMm: 999 })).status()).toBe(409);
  expect(
    (await api.post(save, { ...next, temperature: "FROZEN" })).status(),
  ).toBe(422);
  const volume = await api.create(save, {
    ...next,
    xMm: 1000,
    widthMm: 100,
    heightMm: 100,
    depthMm: 100,
  });
  expect((await api.post(save, { ...next, xMm: 2000 })).status()).toBe(409);
  const receipt = {
    siteId,
    locationId,
    productId,
    reason,
    quantity: 6,
    quarantine: true,
  };
  expect(
    (
      await api.post(receive, {
        ...receipt,
        lot: "VOLUME",
        quantity: 2,
        locationId: volume,
      })
    ).status(),
  ).toBe(409);
  expect(
    (
      await api.post(receive, { ...receipt, lot: "OUTRO", productId: second })
    ).status(),
  ).toBe(409);
  const results = await Promise.all(
    ["A", "B"].map((lot) => api.post(receive, { ...receipt, lot })),
  );
  expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  const stockId = (await results.find((r) => r.status() === 200)!.json()).id;
  const bin = async () =>
    ((await layout()).places as Place[]).find((p) => p.id === locationId)!;
  expect(await bin()).toMatchObject({
    lots: 1,
    usedMassG: 1800,
    usedVolumeMm3: 6000000,
  });
  expect(
    (
      await api.post(save, { ...place, id: locationId, revision: 3, xMm: 2000 })
    ).status(),
  ).toBe(409);
  expect(
    (
      await api.post("warehouse/floor", {
        ...floor,
        revision: 3,
        widthMm: 1000,
      })
    ).status(),
  ).toBe(409);
  const detail = save + "/" + locationId + "?siteId=" + siteId;
  expect(await (await api.get(detail)).json()).toMatchObject([
    { stockId, physical: 6, blocked: 6, reserved: 0 },
  ]);
  const adminLab = await browser.newPage(),
    audit = await browser.newPage();
  const other = client(request, await login(adminLab, "admin.lab")),
    reader = client(request, await login(audit, "auditor.demo"));
  expect((await other.get(url)).status()).toBe(404);
  expect((await other.get(detail)).status()).toBe(404);
  expect((await reader.post(save, place)).status()).toBe(403);
  await adminLab.close();
  await audit.close();
  await page.getByRole("button", { name: "Estoque", exact: true }).click();
  await page.getByLabel("Unidade de estoque").selectOption(siteId);
  await page.getByRole("button", { name: "Planta do armazém" }).click();
  const info = page.getByTestId("warehouse-inspector");
  await expect(info).toContainText("R1-N1");
  await expect(info).toContainText("1,8 kg");
  await api.create(receive, {
    ...receipt,
    quantity: 4,
    lot: "FIM",
    quarantine: false,
  });
  await expect(info).toContainText("3 kg", { timeout: 12000 });
  await expect(info).toContainText("FIM");
  expect(await bin()).toMatchObject({
    lots: 2,
    usedMassG: 3000,
    usedVolumeMm3: 10000000,
  });
  await page.getByRole("button", { name: "Tabela", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "R1-N1" }),
  ).toContainText("100%");
  await page.getByRole("button", { name: "Planta", exact: true }).click();
  await page.mouse.move(0, 0);
  await page
    .locator(".warehouse")
    .screenshot({ path: "../../.local/warehouse-stock.png" });
  await page.getByLabel("Buscar SKU na planta").fill(code);
  await expect(page.getByText("1 posição com o SKU")).toBeVisible();
  await page.getByRole("button", { name: "Novo endereço" }).click();
  await page.getByLabel("Código do endereço").fill("D-03");
  await page.getByLabel("Tipo de endereço").selectOption("DOCK");
  await page.getByLabel("Zona do endereço").fill("SAIDA");
  await page.getByLabel("X (mm)", { exact: true }).fill("3500");
  await page.getByLabel("Motivo da alteração").fill(reason);
  await page.getByRole("button", { name: "Salvar endereço" }).click();
  await expect(info).toContainText("D-03");
  await expect(page.getByText("Revisão 4", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Editar endereço" }).click();
  await page.getByLabel("X (mm)", { exact: true }).fill("4500");
  await page.getByLabel("Motivo da alteração").fill(reason);
  await page.getByRole("button", { name: "Salvar endereço" }).click();
  await expect(page.getByText("Revisão 5", { exact: true })).toBeVisible();
  expect(
    (await layout()).places.find((p: Place) => p.code === "D-03").xMm,
  ).toBe(4500);
  await page
    .getByLabel("Unidade de estoque")
    .selectOption((await api.sites()).find((s) => s.code === "CD-01")!.id);
  await page
    .getByRole("button", { name: "Inspecionar R1-N1", exact: true })
    .click();
  await expect(info).toContainText("R1-N1");
  await page.mouse.move(0, 0);
  await page
    .locator(".warehouse")
    .screenshot({ path: "../../.local/warehouse-layout.png" });
  await page.setViewportSize({ width: 390, height: 850 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  console.log(
    "WMS-01",
    siteId,
    locationId,
    stockId,
    "dois lotes, 3000 g, 10000000 mm³. Disputa 200/409, isolamento 404, edição da doca na revisão 5.",
  );
});
