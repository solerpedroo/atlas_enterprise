import { test, expect } from "@playwright/test";
import { login } from "./login";
test("Navegação por módulo, tema, teclado e larguras de operação", async ({
  page,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  const nav = page.getByRole("navigation", { name: "Principal" });
  await nav.getByRole("button", { name: "Recolher menu" }).click();
  await expect(
    nav.getByRole("button", { name: "Torre", exact: true }),
  ).toBeVisible();
  await nav.getByRole("button", { name: "Expandir menu" }).click();
  for (const name of [
    "Execuções",
    "Estoque",
    "Pedidos",
    "Produção",
    "Transporte",
    "Compras",
    "Porto",
    "Planejamento",
    "Simulação",
    "Financeiro",
    "Cadastros",
    "Torre",
  ]) {
    const button = nav.getByRole("button", { name, exact: true });
    await button.focus();
    await button.press("Enter");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("main h1").first()).toBeVisible();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
          message: name + " em " + width,
        })
        .toBeLessThanOrEqual(width);
    }
  }
  await nav.getByRole("button", { name: "Alternar tema" }).click();
  await expect(page.locator("html")).toHaveClass(/light/);
  await expect(
    page
      .getByRole("progressbar", { name: "OTIF" })
      .or(page.getByText("Sem pedidos no período", { exact: true })),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/light/);
  await expect(
    page.getByRole("heading", { name: "Execuções do motor" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("Troca entre gêmeos preserva a inspeção e desmonta os rótulos", async ({
  page,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await login(page);
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  for (const [name, select, next, id] of [
    ["Porto", "", [], "port-canvas"],
    ["Produção", "Fábrica", ["Fábrica 3D"], "factory-canvas"],
    [
      "Estoque",
      "Unidade de estoque",
      ["Planta do armazém", "3D"],
      "warehouse-canvas",
    ],
    ["Transporte", "Base da frota", ["Mapa da rede"], "network-map"],
  ] as const) {
    await click(name);
    if (select) {
      const field = page.getByRole("combobox", { name: select, exact: true });
      const fab = await field
        .locator("option")
        .filter({ hasText: "FAB-01" })
        .first()
        .getAttribute("value");
      expect(fab).toBeTruthy();
      await field.selectOption(fab!);
    }
    for (const label of next) await click(label);
    const panel = page.getByTestId(id);
    await expect(panel.locator("canvas").first()).toBeVisible({
      timeout: 30000,
    });
    if (name === "Porto") {
      await click("Topo");
      await page.getByLabel("Inspecionar entidade").selectOption({ index: 1 });
      await expect(
        page.getByRole("region", { name: "Inspetor 3D do porto" }),
      ).toBeVisible();
      await expect(panel.locator(".scene-label").first()).toBeAttached();
    }
  }
  await click("Torre");
  await expect(page.locator(".scene-label")).toHaveCount(0);
  await expect(page.getByText("OTIF / Pedidos")).toBeVisible();
  expect(errors).toEqual([]);
});
