import { expect, type Page } from "@playwright/test";
export async function login(page: Page, name = "admin.demo") {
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
    page.getByRole("heading", {
      name: name.startsWith("motorista")
        ? "Minhas viagens"
        : name === "cliente.demo"
          ? "Meus pedidos"
          : name === "porto.demo"
            ? "Operações portuárias"
            : "Execuções do motor",
    }),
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
