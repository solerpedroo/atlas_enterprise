import { expect, test } from "@playwright/test";
import { client } from "./client";
import { login } from "./login";
test.use({ launchOptions: { args: ["--disable-webgl"] } });
test("TWIN-03 | WebGL desabilitado desde o início mantém a planta operável", async ({
  page,
  request,
}) => {
  const api = client(request, await login(page));
  const site = (await api.sites()).find((s) => s.code === "CD-01")!;
  await page.getByRole("button", { name: "Estoque", exact: true }).click();
  await page.getByLabel("Unidade de estoque").selectOption(site.id);
  await page.getByRole("button", { name: "Planta do armazém" }).click();
  expect(
    await page.evaluate(
      () => !!document.createElement("canvas").getContext("webgl2"),
    ),
  ).toBe(false);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByText(/WebGL indisponível/)).toBeVisible();
  await page.getByRole("button", { name: "Planta", exact: true }).click();
  await page
    .getByRole("button", { name: "Inspecionar R3-N1", exact: true })
    .click();
  await expect(page.getByTestId("warehouse-inspector")).toContainText("R3-N1");
});
