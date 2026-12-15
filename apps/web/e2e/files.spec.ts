import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
test("E2E-02 | arquivo exportado verifica integridade, papel e organização", async ({
  page,
  request,
  browser,
}) => {
  const headers = await login(page);
  const owner = client(request, headers);
  const nav = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await nav("Cadastros");
  await nav("Arquivos CSV");
  const result = page.waitForResponse((r) =>
    r.url().endsWith("/products/exports"),
  );
  await nav("Arquivar página 1");
  const response = await result;
  expect(response.status()).toBe(200);
  const { id } = await response.json();
  await expect(page.getByText("Página arquivada · " + id)).toBeVisible();
  const key = await response.request().headerValue("Idempotency-Key");
  expect(await owner.create("products/exports", { page: 0 }, key!)).toBe(id);
  expect(
    (await owner.post("products/exports", { page: 1 }, key!)).status(),
  ).toBe(409);
  const ready = page.waitForEvent("download");
  await page.getByRole("button", { name: "Baixar CSV" }).first().click();
  const bytes = readFileSync(await (await ready).path());
  const hash = createHash("sha256").update(bytes).digest("hex");
  expect(bytes.equals(await (await owner.get("products/export")).body())).toBe(
    true,
  );
  const path = "files/" + id;
  const direct = await owner.get(path);
  expect(direct.headers()["x-checksum-sha256"]).toBe(hash);
  expect(direct.headers()["cache-control"]).toContain("no-store");
  const listing = await (await owner.get("files")).json();
  expect(listing[0]).toMatchObject({
    id,
    sha256: hash,
    byteCount: bytes.length,
    page: 0,
  });
  expect(
    Date.parse(listing[0].expiresAt) - Date.parse(listing[0].createdAt),
  ).toBe(86400000);
  const other = await browser.newPage();
  const lab = await login(other, "admin.lab");
  expect((await client(request, lab).get(path)).status()).toBe(404);
  expect(
    (
      await client(request, {
        ...lab,
        "X-Tenant-ID": headers["X-Tenant-ID"],
      }).get(path)
    ).status(),
  ).toBe(403);
  await other.close();
  const audit = await browser.newPage();
  const reader = client(request, await login(audit, "auditor.demo"));
  expect((await reader.get(path)).status()).toBe(403);
  expect((await reader.post("products/exports", { page: 0 })).status()).toBe(
    403,
  );
  await audit.close();
  expect((await request.get("/api/v1/" + path)).status()).toBe(401);
  writeFileSync("../../.local/archive.json", JSON.stringify({ id, hash }));
});
test("restart | arquivo preserva conteúdo e checksum", async ({
  page,
  request,
}) => {
  const { id, hash } = JSON.parse(
    readFileSync("../../.local/archive.json", "utf8"),
  );
  const res = await client(request, await login(page)).get("files/" + id);
  expect(res.status()).toBe(200);
  expect(
    createHash("sha256")
      .update(await res.body())
      .digest("hex"),
  ).toBe(hash);
  console.log("restored export", id, hash);
});
