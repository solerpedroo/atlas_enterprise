import { expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import type axe from "axe-core";
import { login } from "./login";

const axeScript = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

async function inspect(page: Page, name: string) {
  await expect(page.locator("main .loading")).toHaveCount(0);
  const violations = await page.evaluate(async () => {
    await document.fonts.ready;
    const runner = (window as Window & { axe?: typeof axe }).axe;
    if (!runner) throw new Error("axe-core indisponível");
    const { violations } = await runner.run({
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      },
    });
    return violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map((node) => node.target),
    }));
  });
  expect.soft(violations, name).toEqual([]);
  expect
    .soft(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      name,
    )
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ path: axeScript });
});

test("WCAG A e AA na entrada, nos módulos administrativos e na organização", async ({
  page,
}) => {
  test.setTimeout(240000);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Entrar" })).toBeVisible();
  await inspect(page, "Entrada");
  await login(page);
  const nav = page.getByRole("navigation", { name: "Principal" });
  const modules = nav.locator(".modules button, .account button[aria-pressed]");
  await expect(modules).toHaveCount(14);
  for (const button of await modules.all()) {
    const label = await button.getAttribute("aria-label");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("main h1").first()).toBeVisible();
    await inspect(page, label ?? "módulo");
  }
});

for (const role of ["motorista", "cliente", "porto"]) {
  test("WCAG A e AA no acesso de " + role, async ({ page }) => {
    test.setTimeout(100000);
    await login(page, role + ".demo");
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await inspect(page, role + " " + width);
      if (process.env.ATLAS_CAPTURE_UI === "1")
        await page.screenshot({
          path: "../../.local/updated/acesso-" + role + width + ".png",
        });
    }
  });
}
