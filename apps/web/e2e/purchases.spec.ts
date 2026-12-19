import { test, expect } from "@playwright/test";
import { randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
// Repeated suites share the supplier daily limit, including historical orders.
function deliveryDate(day: 6 | 7) {
  const week = randomInt(5200);
  return new Date(Date.UTC(2098, 0, day + 7 * week)).toISOString().slice(0, 10);
}
type Offer = Required<components["schemas"]["Offer"]>;
test("PUR-01 a PUR-03 | aprovação, recebimentos concorrentes, custo e devolução", async ({
  page,
  browser,
  request,
}) => {
  const admin = client(request, await login(page));
  const buyerPage = await browser.newPage();
  const buyer = client(request, await login(buyerPage, "compras.demo"));
  const offers = async (weights: string) => {
    const res = await buyer.get("offers?" + weights);
    expect(res.status(), await res.text()).toBe(200);
    return ((await res.json()) as Offer[]).filter((o) => o.sku === "COMP-A");
  };
  const byPrice = await offers("price=100&lead=0&quality=0");
  expect(byPrice[0]?.supplier).toBe("FOR-03");
  expect(byPrice[0]?.score).toBe(100);
  expect(byPrice[0]?.otif).toBeNull();
  expect((await offers("price=0&lead=100&quality=0"))[0]?.supplier).toBe(
    "FOR-02",
  );
  expect((await buyer.get("offers?price=0&lead=0&quality=0")).status()).toBe(
    400,
  );
  const offer = byPrice.find((o) => o.supplier === "FOR-01")!;
  const site = (await buyer.sites()).find((s) => s.code === "FAB-01")!;
  const reason = "Compra de componentes";
  const draft = {
    siteId: site.id,
    offerId: offer.id,
    quantity: 30,
    dueOn: deliveryDate(6),
    reason,
  };
  const create = () => buyer.create("purchases", draft);
  for (const input of [
    { quantity: 4 },
    { quantity: 7 },
    { quantity: 505 },
    { dueOn: "2098-01-04" },
    { dueOn: "2020-01-01" },
  ])
    expect(
      (await buyer.post("purchases", { ...draft, ...input })).status(),
      JSON.stringify(input),
    ).toBe(409);
  const id = await create();
  const path = "purchases/" + id;
  const detail = async () => await (await admin.get(path)).json();
  const decision = { version: 1, reason };
  expect((await buyer.post(path + "/approve", decision)).status()).toBe(403);
  expect((await buyer.post(path + "/order", decision)).status()).toBe(409);
  await admin.create(path + "/approve", decision);
  expect((await detail()).purchase.status).toBe("APPROVED");
  await buyer.create(path + "/order", { version: 2, reason });
  const code = "R" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const delivery = {
    version: 3,
    document: code,
    lot: code,
    locationId: site.mainLocation,
    quantity: 12,
    reason: "Parcial, faltam 18 unidades",
  };
  const receipt = path + "/receipts";
  const replay = crypto.randomUUID();
  const attempts = await Promise.all([
    buyer.post(receipt, delivery, replay),
    buyer.post(receipt, delivery, replay),
  ]);
  expect(attempts.map((r) => r.status())).toEqual([200, 200]);
  const first = await detail();
  expect(first.purchase).toMatchObject({
    version: 4,
    received: 12,
    totalCents: 6000,
    status: "PARTIAL_RECEIPT",
  });
  expect(first.entries).toHaveLength(1);
  const balance = async () =>
    (
      await (
        await admin.get("inventory/balances?siteId=" + site.id + "&lot=" + code)
      ).json()
    )[0];
  expect(await balance()).toMatchObject({
    physical: 12,
    available: 0,
    blocked: 12,
  });
  expect(
    (await buyer.post(receipt, { ...delivery, version: 4 })).status(),
  ).toBe(409);
  expect(
    (
      await buyer.post(receipt, {
        ...delivery,
        version: 4,
        quantity: 19,
        document: code + "B",
      })
    ).status(),
  ).toBe(409);
  expect(
    (await buyer.post(path + "/cancel", { version: 4, reason })).status(),
  ).toBe(409);
  expect((await detail()).entries).toHaveLength(1);
  expect((await balance()).physical).toBe(12);
  const note = {
    entryId: first.entries[0].id,
    version: 4,
    quarantined: true,
    document: code + "D",
    quantity: 2,
    reason: "Duas unidades com avaria",
  };
  await buyer.create(path + "/returns", note);
  expect((await detail()).purchase).toMatchObject({
    received: 12,
    returned: 2,
    totalCents: 5000,
  });
  expect(await balance()).toMatchObject({
    physical: 10,
    available: 0,
    blocked: 10,
  });
  expect(
    (
      await buyer.post(path + "/returns", {
        ...note,
        version: 5,
        quantity: 11,
        document: code + "E",
      })
    ).status(),
  ).toBe(409);
  const race = await Promise.all(
    ["B", "C"].map((suffix) =>
      buyer.post(receipt, {
        ...delivery,
        version: 5,
        document: code + suffix,
        quantity: 18,
      }),
    ),
  );
  expect(race.map((r) => r.status()).sort()).toEqual([200, 409]);
  const last = await detail();
  expect(last.purchase).toMatchObject({
    status: "RECEIVED",
    received: 30,
    returned: 2,
    totalCents: 14000,
    version: 6,
  });
  expect(
    last.entries.map((e: { amountCents: number }) => e.amountCents),
  ).toEqual([6000, -1000, 9000]);
  expect(await balance()).toMatchObject({
    physical: 28,
    available: 0,
    blocked: 28,
  });
  const cancelled = "purchases/" + (await create());
  await buyer.create(cancelled + "/cancel", decision);
  expect(
    (
      await buyer.post(cancelled + "/receipts", { ...delivery, version: 2 })
    ).status(),
  ).toBe(409);
  const labPage = await browser.newPage();
  const lab = client(request, await login(labPage, "admin.lab"));
  expect((await lab.get(path)).status()).toBe(404);
  expect((await lab.post(receipt, delivery)).status()).toBe(404);
  await labPage.close();
  await buyerPage.close();
  writeFileSync("../../.local/po.json", JSON.stringify(last));
  console.log(
    "PO",
    id,
    "12 + 18 recebidos, 2 devolvidos, 28 bloqueados, 14000 centavos. Concorrência 200/409.",
  );
});
test("restart | custos, situação e movimentos de compra persistem", async ({
  page,
  request,
}) => {
  const previous = JSON.parse(readFileSync("../../.local/po.json", "utf8"));
  const db = client(request, await login(page));
  const restored = await (
    await db.get("purchases/" + previous.purchase.id)
  ).json();
  expect(restored).toEqual(previous);
  console.log("PO restaurada", previous.purchase.id);
});

test("PUR-02 | duas sessões solicitam, aprovam, recebem e devolvem pela interface", async ({
  page,
  browser,
  request,
}) => {
  const buyer = client(request, await login(page, "compras.demo"));
  const site = (await buyer.sites()).find((s) => s.code === "FAB-01")!;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const reason = () =>
    page.getByLabel("Motivo ou divergência", { exact: true });
  await button("Compras");
  await button("Comparar ofertas");
  const row = page
    .getByRole("row")
    .filter({ hasText: "FOR-01" })
    .filter({ hasText: "COMP-B" });
  await expect(row).toContainText("Insuficiente");
  await page.screenshot({ path: "../../.local/ranking.png", fullPage: true });
  await row.getByRole("button", { name: "Solicitar" }).click();
  await page.getByLabel("Receber em").selectOption(site.id);
  await page.getByLabel("Quantidade", { exact: true }).fill("15");
  await page.getByLabel("Previsão de chegada").fill(deliveryDate(7));
  await reason().fill("Repor componentes");
  const result = page.waitForResponse(
    (r) => r.url().endsWith("/purchases") && r.request().method() === "POST",
  );
  await button("Enviar para aprovação");
  const created = await result;
  expect(created.status(), await created.text()).toBe(200);
  const { id } = await created.json();
  await expect(page.getByText("Compra · " + id)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Aprovar solicitação" }),
  ).toHaveCount(0);
  const approver = await browser.newPage();
  await login(approver);
  await approver.getByRole("button", { name: "Compras", exact: true }).click();
  await expect(approver.getByText("Compra · " + id)).toBeVisible();
  await approver.getByRole("button", { name: "Aprovar solicitação" }).click();
  await approver
    .getByLabel("Motivo ou divergência", { exact: true })
    .fill("Orçamento verificado");
  await approver.getByRole("button", { name: "Confirmar aprovação" }).click();
  await expect(
    approver.getByRole("heading", { name: "COMP-B · Aprovada" }),
  ).toBeVisible();
  await approver.close();
  await button("Atualizar");
  await button("Emitir compra");
  await reason().fill("Contrato aceito");
  await button("Confirmar emissão");
  const doc = "NF" + crypto.randomUUID().slice(0, 8).toUpperCase();
  await button("Receber material");
  await page.getByLabel("Lote", { exact: true }).fill(doc);
  await page.getByLabel("Documento", { exact: true }).fill(doc);
  await page.getByLabel("Quantidade", { exact: true }).fill("5");
  await reason().fill("Chegaram 5 das 15 unidades");
  await button("Registrar entrada");
  await expect(
    page.getByRole("heading", { name: "COMP-B · Recebimento parcial" }),
  ).toBeVisible();
  await button("Devolver ao fornecedor");
  await page.getByLabel("Documento", { exact: true }).fill(doc + "D");
  await page.getByLabel("Quantidade", { exact: true }).fill("1");
  await reason().fill("Avaria na embalagem");
  await button("Registrar devolução");
  await expect(
    page.getByText("Avaria na embalagem", { exact: false }),
  ).toBeVisible();
  await expect(page.locator("strong").last()).toContainText(/40,00/);
  await page.screenshot({ path: "../../.local/po-ui.png", fullPage: true });
  const state = await (await buyer.get("purchases/" + id)).json();
  expect(state.purchase).toMatchObject({
    status: "PARTIAL_RECEIPT",
    received: 5,
    returned: 1,
    totalCents: 4000,
  });
  console.log(
    "PO na interface",
    id,
    "5 de 15 recebidas, 1 devolvida, 4000 centavos",
  );
});
