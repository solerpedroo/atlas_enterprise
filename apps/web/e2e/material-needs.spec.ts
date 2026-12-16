import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
const submit = "purchases/from-need";
const runs = "manufacturing/runs";
const reason = "Planejamento de suprimentos";
test("PUR-01 MRP | planejamento envia e comprador solicita sem duplicar a necessidade", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(75000);
  const adminPage = await browser.newPage();
  const admin = client(request, await login(adminPage));
  const purchasing = await browser.newPage();
  const buyer = client(request, await login(purchasing, "compras.demo"));
  const planner = client(request, await login(page, "planejamento.demo"));
  const site = (await buyer.sites()).find((s) => s.code === "FAB-01")!;
  const siteId = site.id;
  const supplierId = (
    (await (await buyer.get("suppliers")).json()) as Required<
      Model["Partner"]
    >[]
  ).find((s) => s.code === "FOR-02")!.id;
  const sku = "N" + crypto.randomUUID().slice(0, 8).toUpperCase();
  async function source(code: string) {
    const productId = await admin.create("products", {
      sku: code,
      name: "Insumo planejado",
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
    const offerId = await buyer.create("offers", {
      productId,
      supplierId,
      reason,
      unitCents: 500,
      leadDays: 1,
      minimum: 1,
      multiple: 1,
      dailyLimit: 100,
      previousRevision: 0,
    });
    return { productId, offerId };
  }
  const { productId, offerId } = await source(sku);
  const wrong = await source(sku + "X");
  const { today } = await (
    await planner.get(
      "manufacturing/boms?siteId=" + siteId + "&productId=" + productId,
    )
  ).json();
  const day = 8 + ((8 - new Date(today).getUTCDay() + 6) % 7);
  const dueOn = new Date(Date.parse(today) + day * 86400000)
    .toISOString()
    .slice(0, 10);
  const reading = {
    siteId,
    productId,
    kind: "PLAN",
    quantity: 30,
    day: dueOn,
    version: 0,
    reason,
  };
  await planner.create("demand", reading);
  const calculate = async () => {
    const response = await planner.post(runs, {
      siteId,
      productId,
      horizon: 21,
      reason,
    });
    expect(response.status()).toBe(202);
    const { id } = await response.json();
    await expect
      .poll(
        async () =>
          (await (await planner.get(runs + "/" + id)).json()).job.state,
        { timeout: 12000 },
      )
      .toBe("SUCCEEDED");
    return id as string;
  };
  const first = await calculate();
  const release = (id: string) => runs + "/" + id + "/needs";
  const line = { sku, day, reason };
  expect((await admin.post(release(first), line)).status()).toBe(404);
  expect((await buyer.post(release(first), line)).status()).toBe(403);
  expect(
    (await planner.post(release(first), { ...line, day: day - 1 })).status(),
  ).toBe(422);
  const key = crypto.randomUUID();
  const obsolete = await planner.create(release(first), line, key);
  expect(await planner.create(release(first), line, key)).toBe(obsolete);
  expect((await planner.post(release(first), line)).status()).toBe(409);
  await admin.create("inventory/receipts", {
    productId,
    siteId,
    locationId: site.mainLocation,
    quantity: 5,
    quarantine: false,
    lot: sku,
    reason,
  });
  expect(
    (
      await buyer.post(submit, { needId: obsolete, offerId, dueOn, reason })
    ).status(),
  ).toBe(409);
  expect((await planner.get("purchases/needs")).status()).toBe(403);
  const run = await calculate();
  await page.getByRole("button", { name: "Produção", exact: true }).click();
  await page.getByLabel("Fábrica").selectOption(siteId);
  await page.getByLabel("Produto fabricado").selectOption(productId);
  await page.getByRole("button", { name: "Planejar materiais" }).click();
  await page
    .getByRole("button", { name: "Encaminhar " + sku + " a Compras" })
    .click();
  await page.getByLabel("Motivo do envio").fill(reason);
  await page.getByRole("button", { name: "Enviar a Compras" }).click();
  await expect(page.getByText("Enviado a Compras")).toBeVisible();
  const [need] = await (await planner.get(release(run))).json();
  expect(need).toMatchObject({ sku, quantity: 25, dueOn });
  const requestBody = { needId: need.id, offerId, dueOn, reason };
  expect(
    (
      await buyer.post(submit, { ...requestBody, offerId: wrong.offerId })
    ).status(),
  ).toBe(422);
  expect(
    (
      await buyer.post(submit, { ...requestBody, dueOn: "2099-01-01" })
    ).status(),
  ).toBe(422);
  expect((await planner.post(submit, requestBody)).status()).toBe(403);
  await purchasing
    .getByRole("button", { name: "Compras", exact: true })
    .click();
  await purchasing.getByRole("button", { name: "Necessidades do MRP" }).click();
  await expect(
    purchasing.getByRole("row").filter({ hasText: first.slice(0, 8) }),
  ).toContainText("Recalcular");
  const cotar = purchasing.getByRole("button", {
    name: "Cotar " + sku + " " + need.id.slice(0, 8),
  });
  await cotar.click();
  await purchasing.getByLabel("Oferta de compra").selectOption(offerId);
  await purchasing.getByLabel("Justificativa da compra").fill(reason);
  await purchasing.screenshot({
    path: "../../.local/material-purchase.png",
    fullPage: true,
  });
  const sent = purchasing.waitForResponse(
    (r) => r.url().endsWith("/" + submit) && r.request().method() === "POST",
  );
  await purchasing
    .getByRole("button", { name: "Solicitar compra", exact: true })
    .click();
  const issued = await sent;
  expect(issued.status(), await issued.text()).toBe(200);
  const { id } = await issued.json();
  await expect(
    purchasing.getByText("Origem MRP · " + run + " · Necessidade " + need.id),
  ).toBeVisible();
  const purchase = "purchases/" + id;
  expect((await (await admin.get(purchase)).json()).purchase).toMatchObject({
    id,
    needId: need.id,
    runId: run,
    quantity: 25,
    siteId,
    productId,
    offerId,
    status: "DRAFT",
  });
  expect(
    (await buyer.post(purchase + "/approve", { version: 1, reason })).status(),
  ).toBe(403);
  await admin.create(purchase + "/approve", { version: 1, reason });
  await buyer.create(purchase + "/order", { version: 2, reason });
  const after = await calculate();
  const periods = (await (await planner.get(runs + "/" + after)).json())
    .calculation.periods;
  expect(periods).toMatchObject([
    { sku, gross: 30, opening: 5, scheduled: 25, net: 0, planned: 0 },
  ]);
  expect((await planner.post(release(after), line)).status()).toBe(422);
  // A new unsupplied quantity is requested by concurrent commands with distinct keys.
  await planner.create("demand", { ...reading, quantity: 40, version: 1 });
  const last = await calculate();
  const needId = await planner.create(release(last), line);
  const attempts = await Promise.all(
    [crypto.randomUUID(), crypto.randomUUID()].map(async (k) => ({
      k,
      res: await buyer.post(submit, { ...requestBody, needId }, k),
    })),
  );
  expect(attempts.filter((a) => a.res.status() === 200)).toHaveLength(1);
  const accepted = attempts.find((a) => a.res.status() === 200)!;
  const rejected = attempts.find((a) => a.res.status() !== 200)!;
  expect([404, 409]).toContain(rejected.res.status());
  const receipt = await accepted.res.json();
  expect(
    await buyer.create(submit, { ...requestBody, needId }, accepted.k),
  ).toBe(receipt.id);
  expect(
    (await (await admin.get("purchases/" + receipt.id)).json()).purchase
      .quantity,
  ).toBe(10);
  await adminPage.close();
  await purchasing.close();
  console.log(
    "MRP → compra",
    run,
    id,
    sku,
    "30 - 5 livres = 25 solicitados e emitidos. Nova falta 10, disputa",
    accepted.res.status(),
    rejected.res.status(),
    "repetição idempotente e estado antigo recusado.",
  );
});
