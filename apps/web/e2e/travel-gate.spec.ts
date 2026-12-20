import { test, expect, type Page } from "@playwright/test";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type Mission = Required<components["schemas"]["RescueMission"]>;
type Api = ReturnType<typeof client>;
const root = "driver/rescues";
const card = (page: Page) =>
  page.getByRole("region", { name: "Socorro com VEH-02" });
async function read(api: Api) {
  const response = await api.get(root);
  expect(response.status()).toBe(200);
  const all = (await response.json()) as Mission[];
  expect(all).toHaveLength(1);
  return all[0]!;
}
if (
  process.env.ATLAS_TRAVEL_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Deslocamento KIT integrado | encontro confirmado, trajeto e tempo real", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(145000);
    await page.setViewportSize({ width: 390, height: 844 });
    const owner = client(request, await login(page, "motorista.demo"));
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const relief = client(request, await login(mobile, "motorista2.demo"));
    const detail = await read(owner);
    expect(detail).toMatchObject({
      original: true,
      base: "FAB-01",
      vehicle: "VEH-02",
    });
    expect(detail.checkpoints).toContain("PORTARIA");
    const url = root + "/" + detail.reviewId + "/steps";
    const locate = {
      action: "LOCATE",
      point: "PORTARIA",
      reason: "Carga retida na portaria",
    };
    const depart = {
      action: "DEPART",
      point: "PORTARIA",
      reason: "Equipe a caminho",
    };
    const arrive = {
      action: "ARRIVE",
      point: "PORTARIA",
      reason: "Equipe no local",
    };
    expect((await relief.post(url, locate)).status()).toBe(403);
    expect((await owner.post(url, depart)).status()).toBe(403);
    expect((await relief.post(url, depart)).status()).toBe(409);
    expect(
      (await owner.post(url, { ...locate, point: "DESCONHECIDO" })).status(),
    ).toBe(409);
    if (!detail.checkpoints.includes("DEST-01"))
      expect(
        (await owner.post(url, { ...locate, point: "DEST-01" })).status(),
      ).toBe(409);
    const act = async (p: Page, name: string, reason: string, api: Api) => {
      const form = card(p);
      await form.getByLabel("Nota do socorro").fill(reason);
      const posted = p.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().endsWith("/" + url),
        { timeout: 105000 },
      );
      await form.getByRole("button", { name }).click({ timeout: 100000 });
      const response = await posted;
      expect(response.status(), await response.text()).toBe(200);
      const body = response.request().postDataJSON();
      const key = (await response.request().headerValue("idempotency-key"))!;
      expect(await api.create(url, body, key)).toBe((await response.json()).id);
      expect((await api.post(url, body)).status()).toBe(409);
    };
    await card(page)
      .getByLabel("Ponto de encontro")
      .selectOption({ label: "PORTARIA" });
    await act(page, "Confirmar ponto de encontro", locate.reason, owner);
    const planned = await read(relief);
    expect(planned).toMatchObject({
      original: false,
      point: "PORTARIA",
      vertices: ["FAB-01", "PORTARIA"],
      meters: 50,
      seconds: 9,
    });
    expect(
      (await relief.post(url, { ...depart, point: "DEST-01" })).status(),
    ).toBe(409);
    expect((await relief.post(url, arrive)).status()).toBe(409);
    expect(Date.parse(planned.startsAt)).toBeGreaterThan(Date.now());
    expect((await relief.post(url, depart)).status()).toBe(409);
    await mobile.getByRole("button", { name: "Atualizar viagens" }).click();
    await expect(card(mobile)).toContainText("50 m");
    await act(mobile, "Partir para o socorro", depart.reason, relief);
    expect((await relief.post(url, arrive)).status()).toBe(409);
    await act(mobile, "Confirmar chegada ao encontro", arrive.reason, relief);
    await expect(card(mobile)).toContainText("Equipe no ponto de encontro");
    const done = await read(owner);
    expect(
      Date.parse(done.arrivedAt) - Date.parse(done.departedAt),
    ).toBeGreaterThanOrEqual(9000);
    expect(
      await mobile.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await card(mobile).screenshot({ path: "../../.local/travel45.png" });
    await mobile.close();
    console.log(
      "TMS-07 KIT-A portaria a 50 m, 9 s mínimos, papéis 403, ponto inválido 409, saída e chegada antecipadas 409, três reenvios 200.",
    );
  });
  test("Deslocamento KIT persistido | equipe no ponto e custódia original", async ({
    page,
    request,
  }) => {
    const driver = client(request, await login(page, "motorista2.demo"));
    const done = await read(driver);
    expect(done.point).toBe("PORTARIA");
    expect(
      Date.parse(done.arrivedAt) - Date.parse(done.departedAt),
    ).toBeGreaterThanOrEqual(9000);
    await expect(card(page)).toContainText(
      "A carga permanece com o motorista original",
    );
    await expect(card(page).getByLabel("Nota do socorro")).toHaveCount(0);
    console.log(
      "TMS-07 KIT-A chegada confirmada após reinício, sem transferência de carga.",
    );
  });
}
