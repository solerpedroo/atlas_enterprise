import { expect, test, type Page } from "@playwright/test";
import { writeFileSync, readFileSync } from "node:fs";
const evidence = "../../.local/";
async function login(page: Page, name = "admin.demo") {
  await page.goto("/");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.locator("#username").fill(name);
  await page.locator("#password").fill(process.env.DEMO_PASSWORD!);
  const get = page.waitForRequest((r) =>
    r.url().endsWith("/api/v1/memberships"),
  );
  await page.locator("#kc-login").click();
  const req = await get;
  await expect(
    page.getByRole("heading", { name: "Execuções do motor" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      [localStorage, sessionStorage].some((s) =>
        JSON.stringify(s).includes("access_token"),
      ),
    ),
  ).toBe(false);
  const [membership] = await (await req.response())!.json();
  return {
    Authorization: (await req.headerValue("Authorization"))!,
    "X-Tenant-ID": membership.tenantId,
  };
}
test("G0 | autenticação, cálculo persistido, atualização e saída", async ({
  page,
  request,
}) => {
  expect((await request.get("/api/v1/memberships")).status()).toBe(401);
  const headers = await login(page);
  const response = page.waitForResponse((r) => r.url().endsWith("/jobs/smoke"));
  await page.getByLabel("Massas em gramas").fill("1200, 99, 1001");
  await page.getByRole("button", { name: "Executar", exact: true }).click();
  const post = await response;
  expect(post.status()).toBe(202);
  const job = await post.json();
  await expect(page.getByText("2.300 g", { exact: true })).toBeVisible();
  const current = await request.get("/api/v1/jobs/" + job.id, { headers });
  expect(await current.json()).toMatchObject({
    id: job.id,
    state: "SUCCEEDED",
    totalG: 2300,
  });
  const key = (await post.request().headerValue("Idempotency-Key"))!;
  const send = (massesG: number[]) =>
    request.post("/api/v1/jobs/smoke", {
      headers: { ...headers, "Idempotency-Key": key },
      data: { massesG },
    });
  expect((await (await send([1200, 99, 1001])).json()).id).toBe(job.id);
  expect((await send([100])).status()).toBe(409);
  expect((await send([-1])).status()).toBe(400);
  await page.reload();
  await expect(page.getByText(job.id, { exact: true })).toBeVisible();
  await page.screenshot({ path: evidence + "jobs.png", fullPage: true });
  writeFileSync(evidence + "job.id", job.id);
  console.log("job", job.id, "SUCCEEDED 2300 g");
  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page.getByRole("button", { name: "Entrar" })).toBeVisible();
});
test("G0 | separação de empresas e auditor sem mutação", async ({
  browser,
  request,
}) => {
  const a = await browser.newPage(),
    b = await browser.newPage(),
    audit = await browser.newPage();
  const [ha, hb, hc] = await Promise.all([
    login(a),
    login(b, "admin.lab"),
    login(audit, "auditor.demo"),
  ]);
  const create = (headers: Record<string, string>) =>
    request.post("/api/v1/jobs/smoke", {
      headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
      data: { massesG: [989] },
    });
  const job = await (await create(ha)).json();
  expect(
    (await request.get("/api/v1/jobs/" + job.id, { headers: hb })).status(),
  ).toBe(404);
  expect(
    (
      await request.get("/api/v1/jobs", {
        headers: { ...hb, "X-Tenant-ID": ha["X-Tenant-ID"] },
      })
    ).status(),
  ).toBe(403);
  expect((await create(hc)).status()).toBe(403);
  await expect(
    audit.getByRole("button", { name: "Executar", exact: true }),
  ).toHaveCount(0);
  await Promise.all([a.close(), b.close(), audit.close()]);
});
test("restart | resultado permanece após reinício", async ({
  page,
  request,
}) => {
  const headers = await login(page);
  const id = readFileSync(evidence + "job.id", "utf-8");
  expect(
    await (await request.get("/api/v1/jobs/" + id, { headers })).json(),
  ).toMatchObject({ id, state: "SUCCEEDED", totalG: 2300 });
  console.log("restored job", id);
});
