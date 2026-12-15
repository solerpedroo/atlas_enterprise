import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
test("ORD-01 a ORD-03 | reserva parcial, cancelamento e portal do cliente", async ({
  page,
  request,
  browser,
}) => {
  const admin = client(request, await login(page));
  const sku = "P" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const siteId = await admin.create("sites", {
    code: sku,
    kind: "DC",
    name: "Centro de atendimento",
    longitude: -47,
    latitude: -23,
    zone: "America/Sao_Paulo",
  });
  const other = await admin.create("sites", {
    code: sku + "D",
    kind: "DESTINATION",
    name: "Outro destinatário",
    longitude: -46,
    latitude: -23,
    zone: "America/Sao_Paulo",
  });
  const site = (await admin.sites()).find((s) => s.id === siteId)!;
  const productId = await admin.create("products", {
    sku,
    name: "Insumo comercial",
    uom: "UN",
    massG: 250,
    widthMm: 120,
    heightMm: 100,
    depthMm: 50,
    packaging: "Caixa",
    temperature: "AMBIENT",
    maxStackG: 1000,
    costCents: 500,
    safety: 0,
    leadDays: 1,
    perishable: true,
  });
  const customers = (await (await admin.get("customers")).json()) as Required<
    Model["Partner"]
  >[];
  const customerId = customers.find((c) => c.code === "DEST-01")!.id;
  const another = customers.find((c) => c.siteId === other)!.id;
  const input = {
    productId,
    siteId,
    locationId: site.mainLocation,
    reason: "Reposição",
    quantity: 6,
    quarantine: false,
    expiresOn: "2099-01-01",
    lot: sku,
  };
  await admin.create("inventory/receipts", input);
  await admin.create("inventory/receipts", {
    ...input,
    lot: sku + "B",
    expiresOn: "2097-12-31",
  });
  const nav = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await nav("Pedidos");
  await nav("Novo pedido");
  await page.getByLabel("Cliente e destino").selectOption(customerId);
  await page.getByLabel("Unidade de atendimento").selectOption(siteId);
  await page.getByLabel("Data prometida").fill("2098-01-01");
  await page.getByLabel("Condições").fill("Entrega agendada");
  await page.getByLabel("Permitir atendimento parcial").check();
  await page.getByLabel("Produto 1").selectOption(productId);
  await page.getByLabel("Quantidade 1").fill("10");
  const result = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/v1/orders") && r.request().method() === "POST",
  );
  await nav("Salvar rascunho");
  const created = await result;
  expect(created.status(), await created.text()).toBe(200);
  const { id } = await created.json();
  const path = "orders/" + id;
  const order = async () => await (await admin.get(path)).json();
  await expect(page.getByText("Pedido · " + id)).toBeVisible();
  await page.getByLabel("Motivo da operação").fill("Confirmar entrega");
  const confirmation = page.waitForResponse((r) =>
    r.url().endsWith("/confirm"),
  );
  await nav("Confirmar pedido");
  const confirmed = await confirmation;
  expect(confirmed.status(), await confirmed.text()).toBe(200);
  await expect(
    page.getByRole("heading", { name: /Reserva parcial/ }),
  ).toBeVisible();
  const state = await order();
  expect(state.lines).toMatchObject([
    { quantity: 10, allocated: 6, backorder: 4, available: 0 },
  ]);
  expect(state.timeline.map((e: { action: string }) => e.action)).toEqual([
    "OrderCreated",
    "OrderConfirmed",
  ]);
  const replay = { version: 1, reason: "Confirmar entrega" };
  expect(
    await admin.create(
      path + "/confirm",
      replay,
      (await confirmed.request().headerValue("Idempotency-Key"))!,
    ),
  ).toBe(id);
  expect((await admin.post(path + "/confirm", replay)).status()).toBe(409);
  const reservations = async () =>
    await (await admin.get("reservations?siteId=" + siteId)).json();
  const [hold] = await reservations();
  expect(hold.orderLineId).toBe(state.lines[0].id);
  expect(
    (
      await admin.post("reservations/" + hold.id + "/release", {
        siteId,
        reason: "Operação indevida",
      })
    ).status(),
  ).toBe(409);
  await page.screenshot({
    path: "../../.local/order-partial.png",
    fullPage: true,
  });
  const draft = {
    siteId,
    customerId: another,
    mode: "EXPORT",
    priority: 1,
    promisedOn: "2098-01-01",
    terms: "Pedido de outro cliente",
    partial: false,
    lines: [{ productId, quantity: 8 }],
  };
  const foreign = await admin.create("orders", draft);
  await admin.create("orders/" + foreign + "/confirm", replay);
  expect(
    (await (await admin.get("orders/" + foreign)).json()).lines[0].backorder,
  ).toBe(8);
  const portal = await browser.newPage();
  const customer = client(request, await login(portal, "cliente.demo"));
  expect((await customer.get("orders/" + foreign)).status()).toBe(404);
  expect((await customer.get("products")).status()).toBe(403);
  expect((await customer.get("jobs")).status()).toBe(403);
  expect(
    (
      await customer.post(path + "/cancel", {
        version: 2,
        reason: "Sem autorização",
      })
    ).status(),
  ).toBe(403);
  expect(
    (await (await customer.get(path)).json()).lines[0].available ?? null,
  ).toBeNull();
  await portal.getByLabel("ID do pedido").fill(id);
  await portal.getByRole("button", { name: "Pesquisar" }).click();
  await expect(portal.getByText("Pedido · " + id)).toBeVisible();
  await expect(portal.getByText("Pedido de outro cliente")).toHaveCount(0);
  await expect(
    portal.getByRole("button", { name: "Cancelar pedido" }),
  ).toHaveCount(0);
  await portal.screenshot({
    path: "../../.local/order-portal.png",
    fullPage: true,
  });
  await portal.close();
  await admin.create("inventory/receipts", {
    ...input,
    lot: sku + "C",
    quantity: 4,
  });
  await page.getByLabel("Motivo da operação").fill("Reposição disponível");
  await nav("Tentar nova reserva");
  await expect(
    page.getByRole("heading", { name: /· Reservado/ }),
  ).toBeVisible();
  expect((await order()).lines[0]).toMatchObject({
    allocated: 10,
    backorder: 0,
  });
  await page.getByLabel("Motivo da operação").fill("Cancelamento comercial");
  page.once("dialog", (dialog) => dialog.accept());
  await nav("Cancelar pedido");
  await expect(
    page.getByRole("heading", { name: /· Cancelado/ }),
  ).toBeVisible();
  expect((await order()).lines[0]).toMatchObject({
    allocated: 0,
    available: 10,
    backorder: 0,
  });
  expect(await reservations()).toEqual([]);
  const third = await admin.create("orders", {
    ...draft,
    lines: [{ productId, quantity: 11 }],
  });
  await admin.create("orders/" + third + "/confirm", replay);
  expect(
    (await (await admin.get("orders/" + third)).json()).lines[0],
  ).toMatchObject({ allocated: 0, backorder: 11, available: 10 });
  expect(
    (
      await admin.post("orders", {
        ...draft,
        lines: [...draft.lines, ...draft.lines],
      })
    ).status(),
  ).toBe(422);
  console.log(
    "ATP 6 de 10; falta 4; reposição 4; cancelamento liberou 10; integral 11 sem alocação parcial",
  );
});
