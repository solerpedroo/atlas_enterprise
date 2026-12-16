import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
test("PUR-01 | cotação versionada, alçada e capacidade concorrente", async ({
  page,
  browser,
  request,
}) => {
  const buyer = client(request, await login(page, "compras.demo"));
  const approver = await browser.newPage();
  const admin = client(request, await login(approver));
  const sku = "Q" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const productId = await admin.create("products", {
    sku,
    name: "Capacidade concorrente",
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
  const siteId = (await buyer.sites()).find((s) => s.code === "FAB-01")!.id;
  const supplierId = (
    (await (await buyer.get("suppliers")).json()) as Required<
      Model["Partner"]
    >[]
  ).find((c) => c.code === "FOR-03")!.id;
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Compras");
  await click("Comparar ofertas");
  await click("Nova cotação");
  await page
    .getByRole("combobox", { name: "Fornecedor", exact: true })
    .selectOption(supplierId);
  await page
    .getByRole("combobox", { name: "Produto", exact: true })
    .selectOption(productId);
  await page.getByLabel("Preço por unidade em centavos").fill("600");
  await page.getByLabel("Prazo em dias").fill("2");
  await page.getByLabel("Capacidade diária").fill("10");
  await page.getByLabel("Motivo da cotação").fill("Primeiro contrato");
  await click("Publicar revisão 1");
  await expect(
    page.getByRole("button", { name: "Publicar revisão 2" }),
  ).toBeVisible();
  await page.getByLabel("Preço por unidade em centavos").fill("550");
  await page.getByLabel("Motivo da cotação").fill("Condição renegociada");
  await click("Publicar revisão 2");
  await expect(
    page.getByRole("button", { name: "Publicar revisão 3" }),
  ).toBeVisible();
  const history =
    "offers/history?productId=" + productId + "&supplierId=" + supplierId;
  const prices = await (await buyer.get(history)).json();
  expect(prices).toMatchObject([
    { revision: 2, unitCents: 550 },
    { revision: 1, unitCents: 600 },
  ]);
  await click("Voltar ao ranking");
  await click("Histórico FOR-03 " + sku);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.screenshot({ path: "../../.local/quote.png", fullPage: true });
  const [offer] = await (
    await buyer.get("offers?productId=" + productId)
  ).json();
  expect(offer).toMatchObject({ revision: 2, unitCents: 550 });
  const reason = "Disputa de capacidade";
  const orders = await Promise.all(
    [1, 2].map(async () => {
      const id = await buyer.create("purchases", {
        siteId,
        offerId: offer.id,
        quantity: 8,
        dueOn: "2098-02-04",
        reason,
      });
      await admin.create("purchases/" + id + "/approve", {
        version: 1,
        reason,
      });
      return id;
    }),
  );
  const outcomes = await Promise.all(
    orders.map((id) =>
      buyer.post("purchases/" + id + "/order", { version: 2, reason }),
    ),
  );
  expect(outcomes.map((r) => r.status()).sort()).toEqual([200, 409]);
  const results = await Promise.all(
    orders.map(
      async (id) =>
        (await (await admin.get("purchases/" + id)).json()).purchase.status,
    ),
  );
  expect(results.sort()).toEqual(["APPROVED", "ORDERED"]);
  await approver.close();
  const outsider = await browser.newPage();
  const other = client(request, await login(outsider, "admin.lab"));
  expect(await (await other.get(history)).json()).toEqual([]);
  await outsider.close();
  console.log(
    "Revisões 600 → 550 centavos. Limite diário 10, duas emissões de 8, uma aceita e uma recusada.",
  );
});
