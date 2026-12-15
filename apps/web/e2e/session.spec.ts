import { test, expect } from "@playwright/test";
import { login } from "./login";
test("IAM-01 | renovação automática e rejeição da credencial expirada", async ({
  page,
  request,
}) => {
  test.setTimeout(430000);
  const original = await login(page, "auditor.demo");
  const check = (headers: Record<string, string>) =>
    request.get("/api/v1/memberships", { headers });
  expect((await check(original)).status()).toBe(200);
  const start = Date.now();
  const refresh = await page.waitForResponse(
    (r) =>
      r.url().endsWith("/protocol/openid-connect/token") &&
      r.request().method() === "POST",
    { timeout: 310000 },
  );
  expect(refresh.status()).toBe(200);
  const renewed = await page.waitForRequest(
    (r) => r.url().endsWith("/api/v1/memberships"),
    { timeout: 22000 },
  );
  const authorization = await renewed.headerValue("Authorization");
  expect(
    Boolean(authorization && authorization !== original.Authorization),
  ).toBe(true);
  expect((await renewed.response())?.status()).toBe(200);
  expect(
    await page.evaluate(() =>
      [sessionStorage, localStorage].every(
        (store) =>
          !/(access_token|refresh_token|id_token|eyJ[\w-]{50})/.test(
            JSON.stringify(store),
          ),
      ),
    ),
  ).toBe(true);
  const time = Date.now() - start;
  await expect
    .poll(async () => (await check(original)).status(), {
      timeout: 390000 - time,
      intervals: [5000],
    })
    .toBe(401);
  expect(
    (await check({ ...original, Authorization: authorization! })).status(),
  ).toBe(200);
  console.log(
    "OIDC renewed ms",
    time,
    "previous credential denied ms",
    Date.now() - start,
  );
  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page.getByRole("button", { name: "Entrar" })).toBeVisible();
});
