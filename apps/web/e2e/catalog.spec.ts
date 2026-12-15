import { expect, test } from "@playwright/test";
import { login } from "./login";
import { readFileSync } from "node:fs";
test("E2E-01 | site, produto, prévia e importação atômica de CSV", async ({
  page,
  request,
  browser,
}) => {
  const headers = await login(page);
  const id = "A" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const nav = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await nav("Cadastros");
  await nav("Unidades");
  await nav("Nova unidade");
  await page.getByLabel("Código da unidade").fill(id);
  await page.getByLabel("Nome da unidade").fill("CD " + id);
  await page.getByLabel("Longitude").fill("-47.1");
  await page.getByLabel("Latitude").fill("-22.9");
  await nav("Salvar unidade");
  await expect(page.getByText(id, { exact: true })).toBeVisible();
  await nav("Produtos");
  await nav("Novo produto");
  await page.getByLabel("SKU", { exact: true }).fill(id);
  await page.getByLabel("Nome do produto").fill("=1+1");
  for (const field of [
    "Massa (g)",
    "Altura (mm)",
    "Largura (mm)",
    "Profundidade (mm)",
    "Custo (centavos)",
  ])
    await page.getByLabel(field, { exact: true }).fill("100");
  await nav("Salvar produto");
  await expect(page.getByText(id, { exact: true })).toBeVisible();
  await nav("Importar CSV");
  const file = (csv: string) =>
    page.getByLabel("Arquivo de produtos").setInputFiles({
      name: "produtos.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
  const template = await (await request.get("/produtos.csv")).text();
  const valid = template.replace("EXEMPLO-A", id + "-B");
  const invalid =
    valid +
    id +
    "-C,Inválido,UN,-1,120,100,80,500,5,2,Caixa,2000,AMBIENT,false\r\n";
  await file(invalid);
  await nav("Validar arquivo");
  await expect(
    page.getByText("Registro 3 · Campos inválidos: massG"),
  ).toBeVisible();
  const submit = (csv: string, key: string = crypto.randomUUID()) =>
    request.post("/api/v1/products/import?dryRun=false", {
      headers: { ...headers, "Idempotency-Key": key },
      data: { csv },
    });
  expect(await (await submit(invalid)).json()).toMatchObject({
    applied: false,
  });
  const exported = async () =>
    (await request.get("/api/v1/products/export", { headers })).text();
  expect(await exported()).not.toContain(id + "-B");
  await file(valid);
  await nav("Validar arquivo");
  await expect(page.getByText(/Arquivo válido/)).toBeVisible();
  expect(await exported()).not.toContain(id + "-B");
  const importing = page.waitForResponse((r) =>
    r.url().includes("import?dryRun=false"),
  );
  await nav("Importar 1 produto(s)");
  const applied = await importing;
  await expect(page.getByText(/Importação concluída/)).toBeVisible();
  await expect(page.getByText(id + "-B", { exact: true })).toBeVisible();
  const key = await applied.request().headerValue("Idempotency-Key");
  expect(await (await submit(valid, key!)).json()).toEqual(
    await applied.json(),
  );
  expect(
    (await submit(valid.replace(id + "-B", id + "-D"), key!)).status(),
  ).toBe(409);
  const dup = valid.replace(id + "-B", id + "-D") + valid.split("\n")[1] + "\n";
  expect((await submit(dup)).status()).toBe(409);
  expect(await exported()).not.toContain(id + "-D");
  const download = page.waitForEvent("download");
  await nav("Exportar página");
  const text = readFileSync(await (await download).path(), "utf-8");
  expect(text).toContain(id + ",'=1+1,");
  expect(text).toContain(id + "-B");
  await page.screenshot({ path: "../../.local/catalog.png", fullPage: true });
  const lab = await browser.newPage();
  const other = await login(lab, "admin.lab");
  const get = (path: string, h: Record<string, string>) =>
    request.get("/api/v1/" + path, { headers: h });
  expect(
    (
      await get("products/export", {
        ...other,
        "X-Tenant-ID": headers["X-Tenant-ID"],
      })
    ).status(),
  ).toBe(403);
  expect(await (await get("products/export", other)).text()).not.toContain(id);
  expect(await (await get("sites", other)).text()).not.toContain(id);
  await lab.close();
  await nav("Auditoria");
  await expect(page.getByText("ProductsImported").first()).toBeVisible();
  await expect(page.getByText("SiteCreated").first()).toBeVisible();
});
