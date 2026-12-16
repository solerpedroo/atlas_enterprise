import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type Model = components["schemas"];
const path = "manufacturing/boms";
const route = (siteId: string, productId: string) =>
  path + "?" + new URLSearchParams({ siteId, productId });
async function product(api: ReturnType<typeof client>) {
  const sku = "M" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const id = await api.create("products", {
    sku,
    name: "Material de montagem",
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
  return { id, sku };
}

test("MFG-01 | vigência, ciclos futuros, conflitos e escopo da BOM", async ({
  page,
  request,
  browser,
}) => {
  const api = client(request, await login(page));
  const places = await api.sites();
  const siteId = places.find((s) => s.code === "FAB-01")!.id;
  const a = await product(api),
    b = await product(api),
    c = await product(api),
    d = await product(api),
    e = await product(api);
  const history = async (id: string) => {
    const response = await api.get(route(siteId, id));
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()) as Required<Model["BomHistory"]>;
  };
  const { today } = await history(a.id);
  const next = new Date(Date.parse(today) + 86400000)
    .toISOString()
    .slice(0, 10);
  const body = (
    productId: string,
    componentId: string,
    effectiveFrom = today,
    version = 0,
  ): Model["PublishBom"] => ({
    siteId,
    productId,
    effectiveFrom,
    uom: "UN",
    yieldBps: 9800,
    version,
    reason: "Revisão de engenharia",
    lines: [{ componentId, uom: "UN", quantity: 2 }],
  });
  const first = body(a.id, b.id);
  for (const [data, status] of [
    [
      { ...first, lines: [{ componentId: b.id, uom: "UN", quantity: "2" }] },
      400,
    ],
    [
      { ...first, lines: [{ componentId: b.id, uom: "UN", quantity: 1.5 }] },
      400,
    ],
    [{ ...first, yieldBps: 0 }, 400],
    [{ ...first, lines: [] }, 400],
    [{ ...first, lines: [...first.lines, ...first.lines] }, 422],
    [{ ...first, uom: "G" }, 422],
    [{ ...first, lines: [{ componentId: b.id, uom: "ML", quantity: 1 }] }, 422],
    [body(a.id, a.id), 422],
    [{ ...first, effectiveFrom: "2020-01-01" }, 422],
    [{ ...first, siteId: places.find((s) => s.code === "CD-01")!.id }, 404],
  ] as const)
    expect((await api.post(path, data)).status(), JSON.stringify(data)).toBe(
      status,
    );
  expect((await history(a.id)).latest).toBe(0);
  const replay = crypto.randomUUID();
  const id = await api.create(path, first, replay);
  expect(await api.create(path, first, replay)).toBe(id);
  expect((await api.post(path, first)).status()).toBe(409);
  await api.create(path, body(b.id, c.id, next));
  expect((await api.post(path, body(c.id, a.id))).status()).toBe(422);
  expect((await history(c.id)).latest).toBe(0);
  await api.create(path, body(a.id, d.id, next, 1));
  await api.create(path, body(c.id, a.id));
  const revisions = await history(a.id);
  expect(revisions.rows).toMatchObject([
    { version: 2, currentVersion: false, componentId: d.id },
    { version: 1, currentVersion: true, componentId: b.id, id },
  ]);
  const raced = await Promise.all([
    api.post(path, body(d.id, e.id)),
    api.post(path, body(e.id, d.id)),
  ]);
  expect(raced.map((r) => r.status()).sort()).toEqual([200, 422]);
  const second = await browser.newPage();
  const planner = client(request, await login(second, "planejamento.demo"));
  expect((await planner.get(route(siteId, a.id))).status()).toBe(200);
  expect((await planner.post(path, first)).status()).toBe(403);
  const other = await browser.newPage();
  const lab = client(request, await login(other, "admin.lab"));
  expect((await lab.get(route(siteId, a.id))).status()).toBe(404);
  expect((await lab.post(path, first)).status()).toBe(404);
  console.log(
    "BOM",
    id,
    "ciclo futuro 422, períodos disjuntos aceitos, corrida 200/422, planejador 403, outra empresa 404",
  );
  await second.close();
  await other.close();
});

test("MFG-01 | compor, revisar e consultar a versão anterior na fábrica", async ({
  page,
  request,
  browser,
}) => {
  const api = client(request, await login(page));
  const p = await product(api);
  const factory = (await api.sites()).find((s) => s.code === "FAB-01")!;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await button("Produção");
  await page
    .getByRole("combobox", { name: "Fábrica", exact: true })
    .selectOption(factory.id);
  const table = page.getByRole("table");
  await expect(table).toContainText("COMP-A");
  await expect(table).toContainText("COMP-B");
  await page.screenshot({ path: "../../.local/bom-kit.png", fullPage: true });
  await page.getByLabel("Produto fabricado").selectOption(p.id);
  await button("Criar composição");
  const choose = async (index: number, sku: string) => {
    const select = page.getByRole("combobox", {
      name: "Componente " + index,
      exact: true,
    });
    const id = await select
      .locator("option")
      .filter({ hasText: sku + " ·" })
      .getAttribute("value");
    await select.selectOption(id!);
  };
  await choose(1, "COMP-A");
  await page.getByLabel("Quantidade 1").fill("2");
  await button("Adicionar componente");
  await choose(2, "COMP-B");
  await page.getByLabel("Motivo da revisão").fill("Primeira montagem");
  await page.screenshot({
    path: "../../.local/bom-editor.png",
    fullPage: true,
  });
  await button("Publicar versão 1");
  await expect(page.getByRole("status")).toContainText("Versão publicada");
  await expect(table.getByRole("row")).toHaveCount(3);
  await button("Revisar versão 1");
  await page.getByLabel("Rendimento (%)").fill("95.25");
  await page.getByLabel("Motivo da revisão").fill("Ajuste após ensaio");
  await button("Remover componente 2");
  await button("Publicar versão 2");
  await expect(page.getByText("95,25%")).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(2);
  await page.getByRole("button", { name: /V1 ·/ }).click();
  await expect(page.getByText("100%")).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(3);
  const data = await (await api.get(route(factory.id, p.id))).json();
  expect(data.rows).toMatchObject([
    {
      version: 2,
      currentVersion: true,
      yieldBps: 9525,
      sku: "COMP-A",
      quantity: 2,
    },
    { version: 1, currentVersion: false, sku: "COMP-A" },
    { version: 1, currentVersion: false, sku: "COMP-B" },
  ]);
  const viewer = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  await login(viewer, "planejamento.demo");
  await viewer.getByRole("button", { name: "Produção" }).click();
  await viewer
    .getByRole("combobox", { name: "Fábrica", exact: true })
    .selectOption(factory.id);
  await viewer.getByLabel("Produto fabricado").selectOption(p.id);
  await expect(viewer.getByText("95,25%")).toBeVisible();
  await expect(viewer.getByRole("button", { name: /Revisar/ })).toHaveCount(0);
  expect(
    await viewer.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await viewer.screenshot({
    path: "../../.local/bom-mobile.png",
    fullPage: true,
  });
  await viewer.close();
  console.log(
    "Fábrica",
    factory.code,
    p.sku,
    "duas versões na mesma data, 100% e 95,25%, histórico conferido no perfil de leitura",
  );
});
