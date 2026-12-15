import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Schema = components["schemas"];
test("NET-01 e NET-02 | calendário, parceiros, versões e isolamento da rede", async ({
  page,
  request,
  browser,
}) => {
  const { create, get, post } = client(request, await login(page));
  const code = "0" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const site = {
    code,
    name: "Origem regional",
    kind: "SUPPLIER",
    zone: "America/Sao_Paulo",
    longitude: -47,
    latitude: -23,
  };
  const source = await create("sites", site);
  const destination = await create("sites", {
    ...site,
    code: code + "D",
    kind: "DESTINATION",
    name: "Destino regional",
  });
  const product = {
    sku: code,
    name: "Insumo teste",
    massG: 100,
    widthMm: 120,
    heightMm: 80,
    depthMm: 60,
    costCents: 250,
    packaging: "Caixa",
    temperature: "AMBIENT",
    leadDays: 1,
    safety: 2,
    perishable: true,
    uom: "UN",
    maxStackG: 100,
  };
  const productId = await create("products", product);
  const nav = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const row = page
    .getByRole("row")
    .filter({ has: page.getByText(code, { exact: true }) });
  const edit = () => row.getByRole("button", { name: "Editar · v1" }).click();
  await nav("Cadastros");
  await edit();
  await page.getByLabel("Nome do produto").fill("Insumo revisado");
  await page.getByLabel("Justificativa").fill("Novo nome comercial");
  await nav("Salvar produto");
  await expect(row).toContainText("Insumo revisado");
  await expect(row).toContainText("Editar · v2");
  const revision = {
    product,
    version: 1,
    reason: "Versão obsoleta",
    active: true,
  };
  expect(
    (await post("products/" + productId + "/revise", revision)).status(),
  ).toBe(409);
  expect(
    (
      await post("products/" + productId + "/revise", {
        ...revision,
        version: 2,
        product: { ...product, uom: "G" },
      })
    ).status(),
  ).toBe(422);
  await nav("Fornecedores");
  await expect(row).toContainText("Origem regional");
  await nav("Clientes");
  await expect(page.getByText(code + "D", { exact: true })).toBeVisible();
  await nav("Unidades");
  await edit();
  await page.getByLabel("Capacidade (kg)").fill("3500");
  await page.getByLabel("Sáb").check();
  await page.getByLabel("Justificativa").fill("Turno de sábado");
  await nav("Atualizar unidade");
  await expect(row).toContainText("Editar · v2");
  await expect(row).toContainText("Sáb");
  const schedule = {
    name: site.name,
    latitude: site.latitude,
    longitude: site.longitude,
    zone: site.zone,
    version: 2,
    capacityKg: 3500,
    weekdays: "123456",
    opens: "08:00",
    closes: "18:00",
    active: false,
    reason: "Suspensão temporária",
  };
  const configure = "sites/" + source + "/configure";
  for (const override of [{ weekdays: "112" }, { opens: "20:00" }])
    expect((await post(configure, { ...schedule, ...override })).status()).toBe(
      422,
    );
  expect((await post(configure, { ...schedule, version: 1 })).status()).toBe(
    409,
  );
  const link = {
    source,
    destination,
    mode: "SEA",
    durationS: 1800,
    costCents: 120,
    capacityKg: 500,
  };
  expect((await post("lanes", link)).status()).toBe(422);
  await nav("Ligações");
  await nav("Nova ligação");
  await page
    .getByRole("combobox", { name: "Origem", exact: true })
    .selectOption(source);
  await page
    .getByRole("combobox", { name: "Destino", exact: true })
    .selectOption(destination);
  await page.getByLabel("Duração (s)").fill("1800");
  await page.getByLabel("Capacidade (kg)").fill("500");
  await page.getByLabel("Custo (centavos)").fill("120");
  await nav("Salvar ligação");
  await expect(row).toContainText("Disponível");
  await edit();
  await page.getByLabel("Duração (s)").fill("1900");
  await page.getByLabel("Justificativa").fill("Tempo observado");
  await nav("Salvar ligação");
  await expect(row).toContainText("1900 s");
  await page.screenshot({ path: "../../.local/network.png", fullPage: true });
  const lanes = async () =>
    (await (await get("lanes")).json()) as Required<Schema["Lane"]>[];
  const current = (await lanes()).find((r) => r.source === source)!;
  expect(current.version).toBe(2);
  await create(configure, schedule);
  expect((await lanes()).find((r) => r.source === source)?.eligible).toBe(
    false,
  );
  const otherPage = await browser.newPage();
  const lab = client(request, await login(otherPage, "admin.lab"));
  expect((await lab.post(configure, schedule)).status()).toBe(404);
  expect(
    (await lab.post("products/" + productId + "/revise", revision)).status(),
  ).toBe(404);
  expect(await (await lab.get("lanes")).text()).not.toContain(current.id);
  await otherPage.close();
  const sites = (await (await get("sites")).json()) as Required<
    Schema["Site"]
  >[];
  const fab = sites.find((s) => s.code === "FAB-01")!;
  expect(
    (
      await post("sites/" + fab.id + "/configure", {
        ...schedule,
        version: fab.version,
      })
    ).status(),
  ).toBe(409);
  const audit = (await (await get("audit")).json()) as Required<
    Schema["Entry"]
  >[];
  expect(
    audit.filter((r) => r.resource === source && r.action === "SiteConfigured"),
  ).toHaveLength(2);
});
