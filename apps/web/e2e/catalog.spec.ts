import { expect, test } from "@playwright/test";
import { login } from "./login";
import { readFileSync } from "node:fs";
test("E2E-01 | site, produto, prévia e importação atômica de CSV", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(90000);
  const headers = await login(page);
  const id = "Z" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const nav = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const save = async (path: "sites" | "products", name: string) => {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/v1/" + path,
      ),
      nav(name),
    ]);
    expect(response.status(), await response.text()).toBe(200);
  };
  const listing = async (
    path: "sites" | "products",
    n: number,
    auth = headers,
  ) => {
    const result = await request.get("/api/v1/" + path + "?page=" + n, {
      headers: auth,
    });
    expect(result.status()).toBe(200);
    return (await result.json()) as { code?: string; sku?: string }[];
  };
  async function locate(path: "sites" | "products", value: string, from = 0) {
    for (let n = from; n <= 10000; n++) {
      const rows = await listing(path, n);
      if (rows.some((r) => (r.code ?? r.sku) === value)) {
        await expect(
          page.getByRole("cell", { name: value, exact: true }),
        ).toBeVisible();
        return n;
      }
      expect(rows.length, value).toBe(50);
      await nav("Próxima");
      await expect(
        page.getByText("Página " + (n + 2), { exact: true }),
      ).toBeVisible();
    }
    throw new Error("Cadastro ausente: " + value);
  }
  await nav("Cadastros");
  await nav("Unidades");
  await nav("Nova unidade");
  await page.getByLabel("Código da unidade").fill(id);
  await page.getByLabel("Nome da unidade").fill("CD " + id);
  await page.getByLabel("Longitude").fill("-47.1");
  await page.getByLabel("Latitude").fill("-22.9");
  await save("sites", "Salvar unidade");
  await locate("sites", id);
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
  await save("products", "Salvar produto");
  const productPage = await locate("products", id);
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
  const exported = async (auth = headers) => {
    const pages: string[] = [];
    for (let n = 0; n <= 10000; n++) {
      const result = await request.get("/api/v1/products/export?page=" + n, {
        headers: auth,
      });
      expect(result.status()).toBe(200);
      pages.push(await result.text());
      if ((await listing("products", n, auth)).length < 50) break;
    }
    return pages.join("\n");
  };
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
  const downloadPage = async () => {
    const download = page.waitForEvent("download");
    await nav("Exportar página");
    return readFileSync(await (await download).path(), "utf-8");
  };
  const text = await downloadPage();
  expect(text).toContain(id + ",'=1+1,");
  const importedPage = await locate("products", id + "-B", productPage);
  expect(importedPage === productPage ? text : await downloadPage()).toContain(
    id + "-B",
  );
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
  expect(await exported(other)).not.toContain(id);
  expect(await (await get("sites", other)).text()).not.toContain(id);
  await lab.close();
  await nav("Auditoria");
  await expect(page.getByText("ProductsImported").first()).toBeVisible();
  await expect(page.getByText("SiteCreated").first()).toBeVisible();
});
