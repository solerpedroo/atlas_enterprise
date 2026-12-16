import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
const runs = "manufacturing/runs";

test("ALG-01 | dois pedidos, previsão, quarentena, material compartilhado e snapshot", async ({
  page,
  request,
  browser,
}) => {
  const api = client(request, await login(page));
  const products: Required<Model["Product"]>[] = [];
  for (let n = 0; n < 100; n++) {
    const rows = await (await api.get("products?page=" + n)).json();
    products.push(...rows);
    if (rows.length < 50) break;
  }
  const find = (sku: string) => products.find((p) => p.sku === sku)!.id;
  const productId = find("KIT-A"),
    a = find("COMP-A"),
    b = find("COMP-B");
  const code = "MRP-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const siteId = await api.create("sites", {
    code,
    name: "Montagem de kits",
    kind: "FACTORY",
    longitude: -47,
    latitude: -23,
    zone: "America/Sao_Paulo",
  });
  const { mainLocation: locationId } = (await api.sites()).find(
    (s) => s.id === siteId,
  )!;
  const customers = (await (await api.get("customers")).json()) as Required<
    Model["Partner"]
  >[];
  const customerId = customers.find((c) => c.code === "DEST-01")!.id;
  const route = "?siteId=" + siteId + "&productId=" + productId;
  const { today } = await (await api.get("manufacturing/boms" + route)).json();
  const promisedOn = new Date(Date.parse(today) + 10 * 86400000)
    .toISOString()
    .slice(0, 10);
  const bom = await api.create("manufacturing/boms", {
    siteId,
    productId,
    uom: "UN",
    version: 0,
    effectiveFrom: today,
    yieldBps: 10000,
    reason: "Montagem do kit",
    lines: [
      { componentId: a, uom: "UN", quantity: 2 },
      { componentId: b, uom: "UN", quantity: 1 },
    ],
  });
  const receive = async (
    productId: string,
    quantity: number,
    quarantine = false,
  ) =>
    api.create("inventory/receipts", {
      siteId,
      locationId,
      productId,
      quantity,
      quarantine,
      lot: crypto.randomUUID().toUpperCase(),
      reason: "Materiais para montagem",
    });
  await receive(a, 10);
  await receive(b, 5);
  await receive(a, 100, true);
  for (const quantity of [12, 8]) {
    const order = await api.create("orders", {
      siteId,
      customerId,
      promisedOn,
      priority: 1,
      mode: quantity === 12 ? "DOMESTIC" : "EXPORT",
      terms: "Montagem de kits",
      partial: false,
      lines: [{ productId, quantity }],
    });
    await api.create("orders/" + order + "/confirm", {
      version: 1,
      reason: "Confirmar montagem",
    });
  }
  await api.create("demand", {
    siteId,
    productId,
    day: promisedOn,
    kind: "PLAN",
    quantity: 20,
    version: 0,
    reason: "Previsão incluindo os pedidos",
  });
  const command = {
    siteId,
    productId,
    horizon: 14,
    reason: "Planejar materiais",
  };
  const key = crypto.randomUUID();
  const submit = async (k: string) => {
    const res = await api.post(runs, command, k);
    expect(res.status(), await res.text()).toBe(202);
    return res.json();
  };
  const job = await submit(key);
  expect((await submit(key)).id).toBe(job.id);
  expect(
    (await api.post(runs, { ...command, horizon: 15 }, key)).status(),
  ).toBe(409);
  expect((await api.post(runs, { ...command, horizon: 367 })).status()).toBe(
    400,
  );
  const read = async (id: string) =>
    await (await api.get(runs + "/" + id)).json();
  const complete = async (id: string) => {
    await expect
      .poll(async () => (await read(id)).job.state, { timeout: 12000 })
      .toBe("SUCCEEDED");
    return read(id);
  };
  const result = await complete(job.id);
  expect(result.calculation).toMatchObject({
    algorithmId: "ALG-01",
    inputHash: job.inputHash,
    status: "CALCULATED",
    periods: [
      {
        sku: "COMP-A",
        kind: "BUY",
        day: 8,
        opening: 10,
        gross: 40,
        planned: 30,
        closing: 0,
      },
      {
        sku: "COMP-B",
        kind: "BUY",
        day: 8,
        opening: 5,
        gross: 20,
        planned: 15,
        closing: 0,
      },
      {
        sku: "KIT-A",
        kind: "MAKE",
        day: 10,
        releaseDay: 8,
        gross: 20,
        planned: 20,
        starts: 20,
        bomId: bom,
      },
    ],
  });
  await page.getByRole("button", { name: "Produção", exact: true }).click();
  await page.getByLabel("Fábrica").selectOption(siteId);
  await page.getByLabel("Produto fabricado").selectOption(productId);
  await page.getByRole("button", { name: "Planejar materiais" }).click();
  await expect(page.getByText("Comprar 30", { exact: true })).toBeVisible();
  await expect(page.getByText("Comprar 15", { exact: true })).toBeVisible();
  await expect(page.getByText("Produzir 20", { exact: true })).toBeVisible();
  await page.screenshot({ path: "../../.local/mrp-kit.png", fullPage: true });
  await receive(a, 5);
  await page.getByLabel("Motivo do cálculo").fill("Novo saldo liberado");
  const launched = page.waitForResponse(
    (r) => r.url().endsWith("/" + runs) && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Calcular necessidades" }).click();
  const next = await (await launched).json();
  await expect(page.getByText("Comprar 25", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: new RegExp(job.id.slice(0, 8)) })
    .click();
  await expect(page.getByText("Comprar 30", { exact: true })).toBeVisible();
  expect(next.inputHash).not.toEqual(job.inputHash);
  const revised = await complete(next.id);
  expect(revised.calculation.periods[0].planned).toBe(25);
  expect(await read(job.id)).toEqual(result);
  expect(
    (await (await api.get(runs + route)).json()).map(
      (j: { id: string }) => j.id,
    ),
  ).toEqual([next.id, job.id]);
  const alt = await browser.newPage();
  const viewer = client(request, await login(alt, "auditor.demo"));
  expect((await viewer.post(runs, command)).status()).toBe(403);
  await alt.close();
  const other = await browser.newPage();
  const lab = client(request, await login(other, "admin.lab"));
  expect((await lab.get(runs + "/" + job.id)).status()).toBe(404);
  expect((await lab.post(runs, command)).status()).toBe(404);
  await other.close();
  console.log(
    "ALG-01",
    job.id,
    job.inputHash,
    "KIT-A 12 + 8, previsão 20, COMP-A 40 - 10 = 30, COMP-B 20 - 5 = 15, bloqueados 100 fora do cálculo. Nova entrada de 5 reduz a sugestão para 25 e preserva a anterior.",
  );
});
