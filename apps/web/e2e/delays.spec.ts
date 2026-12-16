import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
test("PUR-03 | prazo revisado afeta a promessa e preserva o preço e a data contratados", async ({
  browser,
  request,
  page,
}) => {
  const admin = client(request, await login(page));
  const buyerPage = await browser.newPage();
  const buyer = client(request, await login(buyerPage, "compras.demo"));
  const reason = "Interrupção no fornecedor";
  const sku = "Z" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const productId = await admin.create("products", {
    sku,
    name: "Insumo com risco de atraso",
    uom: "UN",
    massG: 100,
    widthMm: 100,
    heightMm: 100,
    depthMm: 100,
    packaging: "Caixa",
    temperature: "AMBIENT",
    maxStackG: 1000,
    costCents: 500,
    safety: 0,
    leadDays: 1,
    perishable: false,
  });
  const site = (await buyer.sites()).find((s) => s.code === "FAB-01")!;
  const siteId = site.id;
  const customerId = (
    (await (await admin.get("customers")).json()) as Required<
      Model["Partner"]
    >[]
  ).find((c) => c.code === "DEST-01")!.id;
  const supplierId = (
    (await (await buyer.get("suppliers")).json()) as Required<
      Model["Partner"]
    >[]
  ).find((c) => c.code === "FOR-02")!.id;
  const quote = {
    productId,
    supplierId,
    reason,
    unitCents: 700,
    leadDays: 1,
    minimum: 1,
    multiple: 1,
    dailyLimit: 10,
    previousRevision: 0,
  };
  const offerId = await buyer.create("offers", quote);
  expect((await buyer.post("offers", quote)).status()).toBe(409);
  const dueOn = "2098-01-06";
  const id = await buyer.create("purchases", {
    siteId,
    offerId,
    dueOn,
    quantity: 10,
    reason,
  });
  const path = "purchases/" + id;
  const info = async () => await (await admin.get(path)).json();
  await admin.create(path + "/approve", { version: 1, reason });
  await buyer.create(path + "/order", { version: 2, reason });
  await buyer.create("offers", {
    ...quote,
    unitCents: 900,
    previousRevision: 1,
  });
  const order = await admin.create("orders", {
    siteId,
    customerId,
    terms: "Entrega na data prometida",
    priority: 1,
    mode: "DOMESTIC",
    partial: true,
    promisedOn: dueOn,
    lines: [{ productId, quantity: 8 }],
  });
  await admin.create("orders/" + order + "/confirm", { version: 1, reason });
  const status = async () =>
    (await (await admin.get("orders/" + order)).json()).lines[0];
  expect(await status()).toMatchObject({
    planned: 10,
    available: 0,
    backorder: 8,
    supplyRisk: false,
  });
  expect(
    (
      await buyer.post(path + "/delays", {
        expectedOn: dueOn,
        version: 3,
        reason,
      })
    ).status(),
  ).toBe(422);
  expect(
    (
      await buyer.post(path + "/delays", {
        expectedOn: "2098-01-11",
        version: 3,
        reason,
      })
    ).status(),
  ).toBe(409);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Compras");
  await click("Informar atraso");
  await page.getByLabel("Nova previsão de chegada").fill("2098-01-08");
  await page.getByLabel("Motivo ou divergência").fill(reason);
  await click("Registrar atraso");
  await expect(
    page.getByText("Pedido " + order, { exact: false }),
  ).toBeVisible();
  const incident = await info();
  expect(incident.purchase).toMatchObject({
    dueOn,
    expectedOn: "2098-01-08",
    unitCents: 700,
    delayed: true,
    version: 4,
  });
  expect(incident.atRisk).toMatchObject([
    { orderId: order, backorder: 8, promisedOn: dueOn },
  ]);
  expect(await status()).toMatchObject({
    planned: 0,
    available: 0,
    backorder: 8,
    supplyRisk: true,
  });
  await page.screenshot({ path: "../../.local/delay.png", fullPage: true });
  await click("Pedidos");
  await expect(page.getByText("Risco de atraso no fornecimento")).toBeVisible();
  const portalPage = await browser.newPage();
  const portal = client(request, await login(portalPage, "cliente.demo"));
  expect((await portal.get(path)).status()).toBe(403);
  const line = (await (await portal.get("orders/" + order)).json()).lines[0];
  expect(line.supplyRisk).toBeNull();
  expect(line.planned).toBeNull();
  await portalPage.close();
  await buyer.create(path + "/receipts", {
    document: sku,
    lot: sku,
    quantity: 10,
    locationId: site.mainLocation,
    version: 4,
    reason: "Entrega antecipada após revisão",
  });
  const closed = await info();
  expect(closed.purchase).toMatchObject({
    incidentId: incident.purchase.incidentId,
    delayed: false,
    totalCents: 7000,
    received: 10,
  });
  expect(closed.atRisk).toEqual([]);
  expect(await status()).toMatchObject({
    available: 0,
    backorder: 8,
    supplyRisk: false,
  });
  await buyerPage.close();
  console.log(
    "Compra",
    id,
    "incidente",
    incident.purchase.incidentId,
    "10 previstas → 0, 8 em risco, contrato preservado, recebimento encerrou o risco.",
  );
});
