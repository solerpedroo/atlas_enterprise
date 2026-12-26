import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

test("TWIN-01 | extrusão da planta cadastrada, revisão e seleção da unidade", async ({
  page,
  request,
}) => {
  test.setTimeout(75000);
  const api = client(request, await login(page));
  const sites = await api.sites();
  const fab = sites.find((s) => s.code === "FAB-01")!;
  const result = await api.get("warehouse/layout?siteId=" + fab.id);
  expect(result.status()).toBe(200);
  const { floor } =
    (await result.json()) as components["schemas"]["WarehouseLayout"];
  expect(floor).toBeTruthy();
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Transporte");
  await page.getByLabel("Base da frota").selectOption(fab.id);
  await click("Mapa da rede");
  const panel = page.getByRole("region", { name: "Central da rede" });
  const map = panel.getByTestId("network-map");
  const site = panel.getByLabel("Unidade da rede");
  await site.selectOption(fab.id);
  await click("Ver armazém em 3D");
  await expect(map).toHaveAttribute("data-warehouse", /siteId/, {
    timeout: 20000,
  });
  const rendered = JSON.parse((await map.getAttribute("data-warehouse"))!);
  expect(rendered).toEqual({
    siteId: fab.id,
    revision: floor!.revision,
    width: floor!.widthMm! / 1000,
    depth: floor!.depthMm! / 1000,
    height: floor!.heightMm! / 1000,
  });
  expect(Number(await map.getAttribute("data-pitch"))).toBeCloseTo(52, 6);
  await expect(panel).toContainText("Armazém · revisão " + floor!.revision);
  await panel.screenshot({ path: "../../.local/network-warehouse.png" });
  const inside = panel.getByRole("button", { name: "Interior", exact: true });
  await expect(inside).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByText(/posições com lotes/)).toBeAttached();
  await inside.click();
  await expect(inside).toHaveAttribute("aria-pressed", "false");
  await inside.click();
  await expect(inside).toHaveAttribute("aria-pressed", "true");
  await click("Voltar à rede");
  await expect(map).not.toHaveAttribute("data-warehouse", /siteId/);
  await click("Planta do armazém");
  await expect(page.getByRole("heading", { name: /Pé-direito/ })).toBeVisible();
  await click("Planta do armazém");
  await click("Ver armazém em 3D");
  await expect(map).toHaveAttribute("data-warehouse", /siteId/, {
    timeout: 20000,
  });
  const dest = sites.find((s) => s.code === "DEST-01")!;
  await site.selectOption(dest.id);
  await expect(map).not.toHaveAttribute("data-warehouse", /siteId/);
  await expect(
    panel.getByRole("button", { name: "Ver armazém em 3D" }),
  ).toHaveCount(0);
  console.log(
    "TWIN-01 planta projetada em metros e conferida na camada renderizada",
    JSON.stringify(rendered),
  );
});
