import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
test("ORD-04 | revisão, previsão, consumo pelos pedidos e isolamento", async ({
  page,
  browser,
  request,
}) => {
  const planner = client(request, await login(page, "planejamento.demo"));
  const adminPage = await browser.newPage();
  const admin = client(request, await login(adminPage));
  const site = (await planner.sites()).find((s) => s.code === "FAB-01")!;
  const siteId = site.id;
  const sku = "D" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const productId = await admin.create("products", {
    sku,
    name: "Componente de previsão",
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
    leadDays: 2,
    perishable: false,
  });
  const query =
    "demand?siteId=" +
    siteId +
    "&productId=" +
    productId +
    "&window=2&horizon=3&history=4";
  const load = async () => {
    const response = await planner.get(query);
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const initial = await load();
  expect(initial.mae).toBeNull();
  expect(initial.wape).toBeNull();
  expect(initial.buckets[0].baseline).toBeNull();
  const common = {
    siteId,
    productId,
    kind: "OBSERVED",
    reason: "Conferência da série comercial",
    version: 0,
  };
  const reading = { ...common, day: initial.history[0].day, quantity: 10 };
  const replay = crypto.randomUUID();
  const rev = await planner.create("demand", reading, replay);
  expect(await planner.create("demand", reading, replay)).toBe(rev);
  expect(
    (await planner.post("demand", { ...reading, quantity: 12 })).status(),
  ).toBe(409);
  expect(
    (await planner.post("demand", { ...reading, quantity: -1 })).status(),
  ).toBe(400);
  expect(
    (await planner.post("demand", { ...reading, day: initial.today })).status(),
  ).toBe(422);
  expect(
    (await planner.get(query.replace("window=2", "window=0"))).status(),
  ).toBe(400);
  for (const [index, quantity] of [20, 30].entries())
    await planner.create("demand", {
      ...common,
      day: initial.history[index + 1].day,
      quantity,
    });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await button("Pedidos");
  await button("Demanda e previsão");
  await page
    .getByRole("combobox", { name: "Unidade", exact: true })
    .selectOption(siteId);
  await page
    .getByRole("combobox", { name: "Produto", exact: true })
    .selectOption(productId);
  for (const [field, value] of [
    ["Janela", "2"],
    ["Horizonte", "3"],
    ["Histórico", "4"],
  ] as const)
    await page.getByLabel(field + " em dias").fill(value);
  await button("Calcular demanda");
  await button("Observado e previsto");
  const label = (day: string) => day.split("-").reverse().join("/");
  await button("Informar " + label(initial.history[3].day));
  await page.getByLabel("Quantidade observada").fill("10");
  await page.getByLabel("Motivo da revisão").fill("Volume observado ontem");
  await button("Salvar revisão");
  await expect(page.getByText("Revisão registrada.")).toBeVisible();
  await expect(page.getByText("75%", { exact: true })).toBeVisible();
  const series = await load();
  expect(series).toMatchObject({ comparisons: 2, mae: 15, wape: 0.75 });
  expect(series.buckets[0]).toMatchObject({
    baseline: 20,
    requirement: 20,
    shortage: 20,
  });
  await page.screenshot({
    path: "../../.local/demand-history.png",
    fullPage: true,
  });
  const customers = (await (await admin.get("customers")).json()) as Required<
    Model["Partner"]
  >[];
  const customerId = customers.find((c) => c.code === "DEST-01")!.id;
  await admin.create("inventory/receipts", {
    siteId,
    productId,
    locationId: site.mainLocation,
    lot: sku,
    quantity: 4,
    quarantine: false,
    reason: "Disponibilidade parcial",
  });
  const order = await admin.create("orders", {
    siteId,
    customerId,
    promisedOn: initial.today,
    priority: 1,
    mode: "DOMESTIC",
    terms: "Consumo de previsão",
    partial: true,
    lines: [{ productId, quantity: 12 }],
  });
  await admin.create("orders/" + order + "/confirm", {
    version: 1,
    reason: "Confirmar demanda",
  });
  expect((await load()).buckets[0]).toMatchObject({
    confirmed: 12,
    allocated: 4,
    independent: 8,
    requirement: 16,
    shortage: 16,
  });
  await button("Necessidades");
  await button("Ajustar " + label(initial.today));
  await page.getByLabel("Quantidade planejada").fill("9");
  await page
    .getByLabel("Motivo da revisão")
    .fill("Ajustar demanda independente");
  await button("Salvar revisão");
  await expect(page.getByText("Revisão registrada.")).toBeVisible();
  expect((await load()).buckets[0]).toMatchObject({
    baseline: 20,
    plan: 9,
    version: 1,
    confirmed: 12,
    allocated: 4,
    independent: 0,
    requirement: 8,
    shortage: 8,
  });
  await page.screenshot({
    path: "../../.local/demand-plan.png",
    fullPage: true,
  });
  const auditPage = await browser.newPage();
  const audit = client(request, await login(auditPage, "auditor.demo"));
  expect((await audit.get(query)).status()).toBe(200);
  expect((await audit.post("demand", reading)).status()).toBe(403);
  await auditPage.close();
  const labPage = await browser.newPage();
  const lab = client(request, await login(labPage, "admin.lab"));
  expect((await lab.get(query)).status()).toBe(404);
  expect((await lab.post("demand", reading)).status()).toBe(404);
  await labPage.close();
  await admin.create("orders/" + order + "/cancel", {
    version: 2,
    reason: "Liberar o saldo do ensaio",
  });
  expect((await load()).buckets[0]).toMatchObject({
    confirmed: 0,
    allocated: 0,
    independent: 9,
    requirement: 9,
    shortage: 5,
  });
  await adminPage.close();
  console.log(
    "MAE 15, WAPE 75%, média 20. Faltas projetadas 20, 16, 8 e 5. Versão antiga 409, auditor 403, empresa B 404.",
  );
});
