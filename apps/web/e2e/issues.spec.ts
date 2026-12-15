import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
test("INV-06 | consumo, devolução vinculada, filtros, cobertura e descarte", async ({
  page,
  request,
}) => {
  const { post, get, create } = client(
    request,
    await login(page, "estoque.demo"),
  );
  const [site] = (await (await get("sites")).json()) as Required<
    Model["Site"]
  >[];
  const siteId = site!.id;
  const sku = "01" + crypto.randomUUID().slice(0, 7).toUpperCase();
  const admin = await page.context().browser()!.newPage();
  const productId = await client(request, await login(admin)).create(
    "products",
    {
      sku,
      name: "Insumo de laboratório",
      uom: "UN",
      massG: 50,
      widthMm: 50,
      heightMm: 50,
      depthMm: 50,
      costCents: 200,
      packaging: "Caixa",
      temperature: "AMBIENT",
      leadDays: 5,
      safety: 4,
      perishable: false,
      maxStackG: 100,
    },
  );
  await admin.close();
  const receipt = {
    siteId,
    productId,
    locationId: site!.mainLocation,
    quantity: 60,
    quarantine: false,
    lot: sku,
    reason: "Entrada para teste",
  };
  const stockId = await create("inventory/receipts", receipt);
  const risk = async () =>
    (
      (await (
        await get("inventory/risks?siteId=" + siteId)
      ).json()) as Required<Model["Risk"]>[]
    ).find((r) => r.productId === productId)!;
  expect((await risk()).coverageDays ?? null).toBeNull();
  const nav = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await nav("Estoque");
  await page.getByLabel("Prefixo do SKU").fill(sku.toLowerCase());
  await page.getByLabel("Prefixo do lote").fill(sku);
  await nav("Filtrar");
  await expect(page.getByRole("heading", { name: "60 UN" })).toBeVisible();
  await nav("Consumo e descarte");
  await page.getByLabel("Quantidade do movimento").fill("30");
  await page.getByLabel("Motivo do movimento").fill("Consumo para manutenção");
  page.once("dialog", (d) => d.accept());
  await nav("Confirmar movimento");
  await expect(page.getByRole("heading", { name: "30 UN" })).toBeVisible();
  expect(await risk()).toMatchObject({
    available: 30,
    usage30: 30,
    coverageDays: 30,
    excess: 21,
  });
  await nav("Validade e segurança");
  const row = page.getByRole("row").filter({ hasText: sku + " (UN)" });
  await expect(row).toContainText("30 dias");
  await row.getByRole("button").click();
  await page.getByText("Consumo para manutenção", { exact: true }).click();
  await page.getByLabel("Quantidade devolvida").fill("7");
  await page.getByLabel("Motivo da devolução").fill("Sobra identificada");
  page.once("dialog", (d) => d.accept());
  await nav("Devolver à quarentena");
  await expect(page.getByText(/Devolução registrada/)).toBeVisible();
  const query = "inventory/movements?siteId=" + siteId + "&stockId=" + stockId;
  const history = (await (await get(query)).json()) as Required<
    Model["Movement"]
  >[];
  expect(history.map((m) => m.kind)).toEqual(["RETURN", "CONSUME", "RECEIVE"]);
  expect(history[0]).toMatchObject({
    reference: history[1]!.id,
    physicalDelta: 7,
    blockedDelta: 7,
  });
  expect(
    (
      await post("inventory/issues/" + history[1]!.id + "/returns", {
        siteId,
        stockId,
        version: 3,
        quantity: 24,
        reason: "Acima da saída",
      })
    ).status(),
  ).toBe(409);
  expect(
    (await get(query + "&fromDate=2026-01-02&toDate=2026-01-01")).status(),
  ).toBe(400);
  await page.getByLabel("Até a data").fill("2000-01-01");
  await nav("Filtrar");
  await expect(page.getByText("Nenhum registro nesta página.")).toBeVisible();
  await nav("Limpar filtros");
  await nav(sku);
  await expect(
    page.getByText("Sobra identificada", { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: "../../.local/issues.png", fullPage: true });
  const output = {
    siteId,
    stockId,
    kind: "SCRAP",
    quantity: 1,
    reason: "Defeito",
    version: 3,
  };
  const key = crypto.randomUUID();
  expect(await create("inventory/issues", output, key)).toBe(
    await create("inventory/issues", output, key),
  );
  expect((await post("inventory/issues", output)).status()).toBe(409);
  expect(await risk()).toMatchObject({
    usage30: 30,
    available: 29,
    coverageDays: 29,
    excess: 20,
  });
  const stale = await create("inventory/receipts", {
    ...receipt,
    lot: sku + "E",
    expiresOn: "2000-01-01",
  });
  expect(
    (
      await post("inventory/issues", {
        ...output,
        stockId: stale,
        version: 1,
        kind: "CONSUME",
      })
    ).status(),
  ).toBe(409);
  expect((await risk()).expired).toBe(60);
});
