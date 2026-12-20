import { test, expect, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Api = ReturnType<typeof client>;
const saved = () =>
  (
    JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
      trip: { trip: Row<"TripSummary"> };
    }
  ).trip.trip;
const path = "transport/incidents";
async function read<T>(api: Api, url: string) {
  const response = await api.get(url);
  expect(response.status(), url).toBe(200);
  return (await response.json()) as T;
}
async function incident(api: Api) {
  const trip = saved();
  const rows = await read<Row<"TransportIncident">[]>(
    api,
    path + "?siteId=" + trip.siteId,
  );
  const report = rows.find(
    (r) =>
      r.tripId === trip.id &&
      r.kind === (process.env.ATLAS_DISRUPTION ?? "BREAKDOWN"),
  )!;
  expect(report.state).toBe("FAILED");
  return path + "/" + report.id + "/rescue";
}
async function fleet(api: Api, kind: string, code: string, window = "") {
  const rows = await read<Row<"FleetResource">[]>(
    api,
    "transport/fleet?kind=" + kind + "&siteId=" + saved().siteId + window,
  );
  return rows.find((r) => r.code === code)!;
}
async function open(page: Page) {
  await page.getByRole("button", { name: "Transporte", exact: true }).click();
  await page.getByLabel("Base da frota").selectOption(saved().siteId);
  await page.getByRole("button", { name: "Ocorrências", exact: true }).click();
  const item = page.getByRole("article", {
    name: "Ocorrência de " + saved().vehicleCode,
  });
  await item.getByText("Equipe de socorro", { exact: true }).click();
  return item;
}
async function verify(api: Api) {
  const trip = saved();
  const url = await incident(api);
  const history = await read<Row<"RescueReview">[]>(
    api,
    url + "?siteId=" + trip.siteId,
  );
  expect(history.map((r) => r.decision)).toEqual(["APPROVE", "PROPOSE"]);
  const approved = history[0]!;
  expect(approved).toMatchObject({
    revision: 2,
    vehicle: "VEH-02",
    driver: "DRV-02",
  });
  const window =
    "&startsAt=" + approved.startsAt + "&endsAt=" + approved.endsAt;
  expect((await fleet(api, "VEHICLE", "VEH-02", window)).availability).toBe(
    "ASSIGNED",
  );
  expect((await fleet(api, "DRIVER", "DRV-02", window)).availability).toBe(
    "ASSIGNED",
  );
  expect((await fleet(api, "VEHICLE", trip.vehicleCode)).availability).toBe(
    "CUSTODY",
  );
  expect((await fleet(api, "DRIVER", trip.driverCode)).availability).toBe(
    "CUSTODY",
  );
  const current = await read<Row<"TripDetail">>(
    api,
    "transport/trips/" + trip.id + "?siteId=" + trip.siteId,
  );
  expect(current.trip).toMatchObject({
    state: "FAILED",
    version: 5,
    vehicleId: trip.vehicleId,
    driverId: trip.driverId,
  });
  expect(current.execution.failure?.retained).toBe(2);
}
if (
  process.env.ATLAS_RESCUE_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Socorro KIT integrado | conflito entre proposta e aprovação da reserva", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(100000);
    const trip = saved();
    const siteId = trip.siteId;
    const ops = client(request, await login(page, "transporte.demo"));
    const desk = await browser.newPage();
    const admin = client(request, await login(desk));
    const url = await incident(ops);
    const vehicle = await fleet(ops, "VEHICLE", "VEH-02");
    const driver = await fleet(ops, "DRIVER", "DRV-02");
    const start =
      process.env.ATLAS_TRAVEL_GATE === "1"
        ? Math.ceil((Date.now() + 25000) / 60000) * 60000
        : Math.ceil(Date.now() / 60000) * 60000 + 3600000;
    const startsAt = new Date(start).toISOString();
    const retry = process.env.ATLAS_RETRY_GATE === "1";
    const endsAt = new Date(start + (retry ? 480000 : 3600000)).toISOString();
    if (retry)
      writeFileSync("../../.local/kit-deadline", String(Date.parse(endsAt)));
    const reason = "Reserva da equipe para atendimento em campo";
    const time = { siteId, startsAt, endsAt, reason };
    const cmd: Row<"RescueCommand"> = {
      ...time,
      revision: 0,
      decision: "PROPOSE",
      driverId: driver.id,
      vehicleId: vehicle.id,
    };
    expect((await ops.post(url, cmd)).status()).toBe(409);
    const driverAgenda = "transport/fleet/" + driver.id + "/calendar";
    const vehicleAgenda = "transport/fleet/" + vehicle.id + "/calendar";
    const shift = await admin.create(driverAgenda, {
      ...time,
      endsAt: new Date(start + 3600000).toISOString(),
      version: driver.version,
      kind: "SHIFT",
    });
    expect(
      (await ops.post(url, { ...cmd, vehicleId: trip.vehicleId })).status(),
    ).toBe(409);
    const item = await open(page);
    const local = async (instant: string) =>
      page.evaluate((value) => {
        const t = new Date(value);
        return new Date(t.getTime() - t.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16);
      }, instant);
    await item.getByLabel(/Início do socorro/).fill(await local(startsAt));
    await item.getByLabel(/Fim do socorro/).fill(await local(endsAt));
    await item.getByLabel("Veículo de socorro").selectOption(vehicle.id);
    await item.getByLabel("Motorista de socorro").selectOption(driver.id);
    await item.getByLabel("Justificativa do socorro").fill(reason);
    await item.getByRole("button", { name: "Propor equipe" }).click();
    await expect(item).toContainText("Aguardando revisão de outro operador");
    const approval = { ...cmd, decision: "APPROVE", revision: 1 };
    expect((await ops.post(url, approval)).status()).toBe(409);
    expect(
      (
        await admin.post(url, {
          ...approval,
          endsAt: new Date(start + 1800000).toISOString(),
        })
      ).status(),
    ).toBe(409);
    const maintenance = {
      ...time,
      version: vehicle.version,
      kind: "MAINTENANCE",
    };
    const unavailable = await admin.create(vehicleAgenda, maintenance);
    expect((await admin.post(url, approval)).status()).toBe(409);
    await admin.create(vehicleAgenda + "/" + unavailable + "/cancel", {
      siteId,
      version: vehicle.version + 1,
      reason: "Revisão de oficina remarcada",
    });
    const panel = await open(desk);
    await panel.getByLabel("Justificativa do socorro").fill(reason);
    const pending = desk.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/" + url),
    );
    await panel.getByRole("button", { name: "Aprovar reserva" }).click();
    const response = await pending;
    expect(response.status(), await response.text()).toBe(200);
    const key = (await response.request().headerValue("idempotency-key"))!;
    expect(
      await admin.create(url, response.request().postDataJSON(), key),
    ).toBe((await response.json()).id);
    expect((await admin.post(url, approval)).status()).toBe(409);
    await expect(panel).toContainText("Reserva aprovada");
    await panel.screenshot({ path: "../../.local/rescue44.png" });
    expect(
      (
        await admin.post(vehicleAgenda, {
          ...maintenance,
          version: vehicle.version + 2,
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await admin.post(driverAgenda + "/" + shift + "/cancel", {
          siteId,
          reason,
          version: driver.version + 1,
        })
      ).status(),
    ).toBe(409);
    await verify(admin);
    await desk.close();
    console.log(
      "TMS-07 KIT-A sem turno 409, autor 409, horário adulterado 409, manutenção concorrente 409, aprovação 200, replay 200, nova chave 409, calendário protegido.",
    );
  });
  test("Socorro KIT persistido | pane, custódia e agenda após reinício", async ({
    page,
    request,
    browser,
  }) => {
    const api = client(request, await login(page));
    await verify(api);
    const panel = await open(page);
    await expect(panel).toContainText("Reserva aprovada");
    const trip = saved();
    const url = await incident(api);
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const relief = client(request, await login(mobile, "motorista2.demo"));
    const command = {
      siteId: trip.siteId,
      version: 5,
      kind: "CUSTODY",
      reason: "Equipe sem transferência física",
    };
    const original = "driver/trips/" + trip.id;
    expect((await relief.get(original)).status()).toBe(404);
    expect((await relief.post(original + "/reports", command)).status()).toBe(
      404,
    );
    expect((await relief.get(url + "?siteId=" + trip.siteId)).status()).toBe(
      403,
    );
    await mobile.close();
    await verify(api);
    console.log(
      "TMS-07 KIT-A equipe de socorro sem acesso à viagem original 404, custódia indevida 404, revisões restritas 403.",
    );
    console.log(
      "TMS-07 KIT-A reserva VEH-02 e DRV-02 persistida, ocorrência aberta, viagem FAILED v5 e dois volumes com os recursos originais.",
    );
  });
}
