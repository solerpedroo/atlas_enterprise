const mechanical = !process.env.ATLAS_DISRUPTION;
const reference = mechanical ? "OS-KIT-CAMPO" : "RET-KIT-CAMPO";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Row<T extends keyof M> = Required<M[T]>;
type Api = ReturnType<typeof client>;
const saved = () =>
  JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
    trip: { trip: Row<"TripSummary"> };
    state: { orderId: string };
    after: Row<"Balance">;
  };
async function read<T>(api: Api, url: string) {
  const r = await api.get(url);
  expect(r.status(), url).toBe(200);
  return (await r.json()) as T;
}
async function incident(api: Api, resolved = false) {
  const { siteId, id } = saved().trip.trip;
  const rows = await read<Row<"TransportIncident">[]>(
    api,
    "transport/incidents?siteId=" + siteId + "&resolved=" + resolved,
  );
  return rows.find(
    (r) =>
      r.kind === (process.env.ATLAS_DISRUPTION ?? "BREAKDOWN") &&
      r.tripId === id,
  );
}
async function mission(driver: Api) {
  const rows = await read<Row<"RescueMission">[]>(driver, "driver/rescues");
  expect(rows).toHaveLength(1);
  return rows[0]!;
}
async function desk(page: Page) {
  const { siteId, vehicleCode } = saved().trip.trip;
  await page.getByRole("button", { name: "Transporte", exact: true }).click();
  await page.getByLabel("Base da frota").selectOption(siteId);
  await page.getByRole("button", { name: "Ocorrências", exact: true }).click();
  return page.getByRole("article", { name: "Ocorrência de " + vehicleCode });
}
async function fleet(api: Api, released: boolean) {
  const { driverId, vehicleId, siteId } = saved().trip.trip;
  for (const [kind, id] of [
    ["DRIVER", driverId],
    ["VEHICLE", vehicleId],
  ] as const) {
    const resources = await read<Row<"FleetResource">[]>(
      api,
      "transport/fleet?siteId=" + siteId + "&kind=" + kind,
    );
    expect(resources.find((r) => r.id === id)?.availability).toBe(
      released ? "AVAILABLE" : "RECOVERY",
    );
  }
}
async function verify(admin: Api, driver: Api) {
  const {
    trip: { trip },
    state,
    after,
  } = saved();
  expect(await incident(admin)).toBeUndefined();
  expect(await incident(admin, true)).toMatchObject({
    decision: "APPROVE",
    revision: 2,
    evidence: reference,
  });
  const m = await mission(driver);
  expect(m.original).toBe(true);
  const f = m.fieldReturn!;
  expect(f.route).toMatchObject({
    vertices: ["PORTARIA", "FAB-01"],
    meters: 50,
    seconds: 11,
  });
  expect(
    Date.parse(f.arrivedAt!) - Date.parse(f.departedAt!),
  ).toBeGreaterThanOrEqual(11000);
  expect(Date.parse(f.receivedAt!)).toBeGreaterThanOrEqual(
    Date.parse(f.arrivedAt!),
  );
  await fleet(admin, true);
  const q = "?siteId=" + trip.siteId;
  const original = await read<Row<"TripDetail">>(
    admin,
    "transport/trips/" + trip.id + q,
  );
  expect(original.trip).toMatchObject({ state: "FAILED", version: 5 });
  expect(original.execution.failure).toMatchObject({
    retained: 2,
    outstanding: 0,
  });
  const stock = await read<Row<"Balance">[]>(
    admin,
    "inventory/balances" + q + "&lot=KIT-FINAL",
  );
  expect(stock.find((b) => b.id === after.id)).toEqual(after);
  const order = await read<Row<"Detail">>(admin, "orders/" + state.orderId);
  expect(order.order.status).toBe("DELIVERED");
  expect(
    order.timeline.filter((e) => e.action === "OrderDelivered"),
  ).toHaveLength(1);
}
async function record(page: Page, api: Api, path: string, name: string) {
  const form = page.getByRole("form", { name: "Retorno do veículo original" });
  await form.getByLabel("Registro do retorno").fill(name);
  const button = form.getByRole("button", { name, exact: true });
  await expect(button).toBeDisabled();
  await form.getByRole("checkbox").check();
  const posted = page.waitForResponse(
    (r) => r.url().endsWith("/" + path) && r.request().method() === "POST",
    { timeout: 30000 },
  );
  await button.click({ timeout: 25000 });
  const result = await posted;
  expect(result.status(), await result.text()).toBe(200);
  const req = result.request();
  const body = req.postDataJSON();
  expect(
    await api.create(path, body, (await req.headerValue("idempotency-key"))!),
  ).toBe((await result.json()).id);
  expect((await api.post(path, body)).status()).toBe(409);
}
if (
  process.env.ATLAS_FIELD_RETURN_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Reparo em campo integrado | ordem independente, percurso e recepção", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(120000);
    const { siteId } = saved().trip.trip;
    const ops = client(request, await login(page, "transporte.demo"));
    const office = await browser.newPage();
    const admin = client(request, await login(office));
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const driver = client(request, await login(mobile, "motorista.demo"));
    const cab = await browser.newPage();
    const relief = client(request, await login(cab, "motorista2.demo"));
    const report = (await incident(admin))!;
    const root = "rescues/" + report.fieldReviewId + "/field-return";
    const drive = "driver/" + root;
    const receive = "transport/" + root;
    const reviews = "transport/incidents/" + report.id + "/reviews";
    const start = {
      action: "DEPART",
      repairId: crypto.randomUUID(),
      reason: "Inspeção e saída",
    };
    expect((await driver.post(drive, start)).status()).toBe(409);
    expect((await relief.post(drive, start)).status()).toBe(404);
    expect((await admin.post(drive, start)).status()).toBe(403);
    const item = await desk(page);
    const form = item.getByRole("form", {
      name: mechanical ? "Reparo no encontro" : "Retorno no encontro",
    });
    await form
      .getByLabel(mechanical ? "Ordem de serviço" : "Autorização de retorno")
      .fill(reference);
    await form
      .getByLabel("Justificativa")
      .fill("Veículo conferido na portaria");
    await form
      .getByRole("button", {
        name: mechanical ? "Propor reparo em campo" : "Propor retorno",
      })
      .click();
    await expect(item).toContainText("Outro operador precisa revisar");
    const approval = {
      decision: "APPROVE",
      siteId,
      revision: 1,
      reason: "Conferência da oficina",
      evidence: reference,
    };
    expect((await ops.post(reviews, approval)).status()).toBe(409);
    expect(
      (
        await admin.post(reviews, {
          ...approval,
          evidence: mechanical ? "OS-OUTRA" : "RET-OUTRA",
        })
      ).status(),
    ).toBe(409);
    const reviewer = await desk(office);
    await reviewer
      .getByLabel("Justificativa", { exact: true })
      .fill(approval.reason);
    await reviewer
      .getByRole("button", {
        name: mechanical ? "Aprovar reparo" : "Aprovar retorno",
      })
      .click();
    await expect(reviewer).toContainText(
      mechanical ? "Reparo aprovado" : "Retorno autorizado",
    );
    const { fieldReturn: f } = await mission(driver);
    expect(f?.route).toMatchObject({
      meters: 50,
      seconds: 11,
      vertices: ["PORTARIA", "FAB-01"],
    });
    const repairId = f!.repairId!;
    const receipt = { siteId, repairId, reason: "Recebimento na base" };
    expect((await admin.post(receive, receipt)).status()).toBe(409);
    expect((await driver.post(receive, receipt)).status()).toBe(403);
    expect(
      (
        await driver.post(drive, { ...start, repairId, action: "ARRIVE" })
      ).status(),
    ).toBe(409);
    await fleet(admin, false);
    await mobile.reload();
    await expect(
      mobile.getByRole("region", { name: "Recuperação do veículo original" }),
    ).toContainText("PORTARIA → FAB-01");
    await record(mobile, driver, drive, "Iniciar retorno vazio");
    expect(
      (
        await driver.post(drive, { ...start, repairId, action: "ARRIVE" })
      ).status(),
    ).toBe(409);
    await record(mobile, driver, drive, "Confirmar chegada à base");
    await fleet(admin, false);
    await reviewer.getByText("Equipe de socorro", { exact: true }).click();
    await record(office, admin, receive, "Receber equipe original");
    await expect(reviewer).toHaveCount(0);
    await verify(admin, driver);
    await Promise.all([mobile.close(), cab.close(), office.close()]);
    console.log(
      "TMS-07 KIT-A ordem em campo, autor e troca de referência 409, papéis 403/404, chegada antecipada 409, retorno vazio de 50 m em pelo menos 11 s, três reenvios 200, equipe liberada somente após recepção.",
    );
  });
  test("Reparo em campo persistido | pane resolvida sem reabrir a viagem", async ({
    page,
    browser,
    request,
  }) => {
    const admin = client(request, await login(page));
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const driver = client(request, await login(mobile, "motorista.demo"));
    await verify(admin, driver);
    const item = await desk(page);
    await page.getByRole("button", { name: "Resolvidas", exact: true }).click();
    await item.getByText("Equipe de socorro", { exact: true }).click();
    await expect(item).toContainText("Ocorrência encerrada.");
    const region = mobile.getByRole("region", {
      name: "Recuperação do veículo original",
    });
    await expect(region).toContainText("Ocorrência encerrada.");
    await expect(region.getByRole("form")).toHaveCount(0);
    expect(
      await mobile.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await region.screenshot({ path: "../../.local/field50.png" });
    await mobile.close();
    console.log(
      "TMS-07 KIT-A após reinício, ocorrência em Resolvidas, disponibilidade dos originais, saldo e pedido preservados, viagem FAILED v5.",
    );
  });
}
