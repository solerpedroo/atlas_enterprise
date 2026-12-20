import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type Model = components["schemas"];
type Row<T extends keyof Model> = Required<Model[T]>;
type Api = ReturnType<typeof client>;

async function read<T>(api: Api, path: string) {
  const result = await api.get(path);
  expect(result.status(), path).toBe(200);
  return (await result.json()) as T;
}
async function inspect(ops: Api, driver: Api) {
  const saved = JSON.parse(
    readFileSync("../../.local/kit-dispatch.json", "utf8"),
  ) as {
    trip: { trip: Row<"TripSummary"> };
  };
  const { siteId, driverCode, vehicleCode } = saved.trip.trip;
  const missions = await read<Row<"RescueMission">[]>(driver, "driver/rescues");
  expect(missions).toHaveLength(1);
  const mission = missions[0]!;
  const base = "transport/rescues/" + mission.reviewId;
  const q = "?siteId=" + siteId;
  const progress = () =>
    read<Row<"RecoveryProgress">>(ops, base + "/execution" + q);
  const initial = await progress();
  const [complete, delivery] = initial.history;
  expect(complete?.action).toBe("COMPLETE");
  expect(delivery?.action).toBe("DELIVER");
  async function availability(released: boolean) {
    const from = Date.now() + 60000;
    const window =
      "&startsAt=" +
      new Date(from).toISOString() +
      "&endsAt=" +
      new Date(from + 60000).toISOString();
    expect(Date.parse(mission.endsAt)).toBeGreaterThan(from + 60000);
    for (const [kind, original, substitute] of [
      ["DRIVER", driverCode, "DRV-02"],
      ["VEHICLE", vehicleCode, "VEH-02"],
    ] as const) {
      for (const interval of ["", window]) {
        const items = await read<Row<"FleetResource">[]>(
          ops,
          "transport/fleet" + q + "&kind=" + kind + interval,
        );
        expect(items.find((r) => r.code === original)?.availability).toBe(
          "RECOVERY",
        );
        expect(items.find((r) => r.code === substitute)?.availability).toBe(
          released ? "AVAILABLE" : "RECOVERY",
        );
      }
    }
  }
  return {
    siteId,
    vehicleCode,
    progress,
    initial,
    availability,
    url: base + "/release",
    completionId: complete!.id!,
    deliveryId: delivery!.id!,
  };
}
async function open(page: Page, siteId: string, vehicle: string) {
  await page.getByRole("button", { name: "Transporte", exact: true }).click();
  await page.getByLabel("Base da frota").selectOption(siteId);
  await page.getByRole("button", { name: "Ocorrências", exact: true }).click();
  const item = page.getByRole("article", { name: "Ocorrência de " + vehicle });
  await item.getByText("Equipe de socorro", { exact: true }).click();
  return item.getByRole("region", { name: "Execução do socorro" });
}
if (
  process.env.ATLAS_RECOVERY_EXECUTION_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Liberação de socorro integrada | conferir a equipe na base", async ({
    page,
    browser,
    request,
  }) => {
    const ops = client(request, await login(page, "transporte.demo"));
    const mobile = await browser.newPage();
    const driver = client(request, await login(mobile, "motorista2.demo"));
    const {
      siteId,
      vehicleCode,
      progress,
      initial,
      availability,
      url,
      completionId,
      deliveryId,
    } = await inspect(ops, driver);
    const reason = "Conferência na base com compartimento vazio";
    const body = { siteId, completionId, reason };
    expect(initial.releasedAt).toBeFalsy();
    expect((await driver.post(url, body)).status()).toBe(403);
    expect((await ops.post(url, { ...body, reason: " " })).status()).toBe(400);
    expect(
      (await ops.post(url, { ...body, completionId: deliveryId })).status(),
    ).toBe(409);
    expect(await progress()).toEqual(initial);
    await availability(false);
    const section = await open(page, siteId, vehicleCode);
    const form = section.getByRole("form", { name: "Conferência de retorno" });
    const button = form.getByRole("button", {
      name: "Liberar equipe de socorro",
    });
    await form.getByLabel("Registro da conferência").fill(reason);
    await expect(button).toBeDisabled();
    await form.getByRole("checkbox").check();
    const posted = page.waitForResponse(
      (r) => r.url().endsWith("/" + url) && r.request().method() === "POST",
    );
    await button.click();
    const result = await posted;
    expect(result.status(), await result.text()).toBe(200);
    expect(result.request().postDataJSON()).toEqual(body);
    const key = (await result.request().headerValue("idempotency-key"))!;
    expect(await ops.create(url, body, key)).toBe((await result.json()).id);
    expect((await ops.post(url, body)).status()).toBe(409);
    expect(
      (
        await ops.post(url, { ...body, reason: "Outra conferência" }, key)
      ).status(),
    ).toBe(409);
    await expect(section).toContainText("Equipe de socorro liberada");
    await expect(form).toHaveCount(0);
    const after = await progress();
    expect(Date.parse(after.releasedAt)).toBeGreaterThanOrEqual(
      Date.parse(initial.history[0]!.occurredAt!),
    );
    expect(after).toEqual({ ...initial, releasedAt: after.releasedAt });
    await availability(true);
    await mobile.close();
    console.log(
      "TMS-07 KIT-A motorista 403, motivo vazio 400, entrega sem conclusão 409, conferência 200, replay 200, duplicação 409. Substitutos livres no turno e equipe original em recuperação.",
    );
  });
  test("Liberação de socorro persistida | agenda e pane original", async ({
    page,
    browser,
    request,
  }) => {
    const admin = client(request, await login(page));
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const driver = client(request, await login(mobile, "motorista2.demo"));
    const { siteId, vehicleCode, initial, availability } = await inspect(
      admin,
      driver,
    );
    expect(initial.releasedAt).toBeTruthy();
    const incidents = await read<Row<"TransportIncident">[]>(
      admin,
      "transport/incidents?siteId=" + siteId,
    );
    expect(
      incidents.some(
        (item) =>
          item.kind === (process.env.ATLAS_DISRUPTION ?? "BREAKDOWN") &&
          item.vehicle === vehicleCode &&
          !!item.fieldReviewId,
      ),
    ).toBe(true);
    expect(initial.outstanding).toBe(0);
    await availability(true);
    const section = await open(page, siteId, vehicleCode);
    await expect(section).toContainText("Equipe de socorro liberada");
    await expect(section.getByRole("form")).toHaveCount(0);
    const screen = mobile.getByRole("region", { name: "Execução do socorro" });
    await expect(screen).toContainText("Equipe de socorro liberada");
    await expect(screen).toContainText(
      "liberação do veículo original tem conferência própria",
    );
    expect(
      await mobile.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await screen.screenshot({ path: "../../.local/release49.png" });
    await mobile.close();
    console.log(
      "TMS-07 KIT-A após reinício, painel e portal preservam a liberação, agenda disponível e ocorrência original aberta.",
    );
  });
}
