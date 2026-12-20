import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";

type Model = components["schemas"];
type Row<T extends keyof Model> = Required<Model[T]>;
type Api = ReturnType<typeof client>;
const detour = process.env.ATLAS_DISRUPTION === "ROAD_CLOSED";
const distance = detour ? 260 : 190;
const returning = process.env.ATLAS_RECOVERY_EXECUTION_GATE === "1";
const saved = () =>
  JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
    trip: { trip: Row<"TripSummary"> };
    after: Row<"Balance">;
  };
async function read<T>(api: Api, path: string) {
  const r = await api.get(path);
  expect(r.status(), path).toBe(200);
  return (await r.json()) as T;
}
async function context(api: Api) {
  const [m] = await read<Row<"RescueMission">[]>(api, "driver/rescues");
  expect(m?.custody?.transferredAt).toBeTruthy();
  const root = "rescues/" + m!.reviewId;
  const url = "transport/" + root + "/plans";
  return {
    m: m!,
    url,
    query: url + "?siteId=" + saved().trip.trip.siteId,
    mobile: "driver/" + root + "/plan",
  };
}
async function desk(page: Page) {
  const { trip } = saved().trip;
  const nav = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await nav("Transporte");
  await page.getByLabel("Base da frota").selectOption(trip.siteId);
  await nav("Ocorrências");
  const item = page.getByRole("article", {
    name: "Ocorrência de " + trip.vehicleCode,
  });
  await item.getByText("Equipe de socorro", { exact: true }).click();
  const section = item.getByRole("region", { name: "Replanejar entregas" });
  await expect(section).toBeVisible();
  return section;
}
async function verify(admin: Api, driver: Api) {
  const { query, mobile, m } = await context(driver);
  const history = await read<Row<"RecoveryReview">[]>(admin, query);
  expect(history.map((r) => r.decision)).toEqual([
    "APPROVE",
    "PROPOSE",
    "REJECT",
    "PROPOSE",
  ]);
  const plan = history[0]!.plan;
  expect(plan).toEqual(history[1]!.plan);
  expect(
    (await read<Model["DriverRecovery"]>(driver, mobile)).approved,
  ).toEqual(plan);
  expect(plan).toMatchObject({
    meters: distance,
    missionMeters: distance + 50,
    stops: [
      {
        seq: 2,
        packages: 2,
        path: detour
          ? {
              vertices: ["PORTARIA", "DESVIO", "DEST-01"],
              meters: 140,
              seconds: 28,
            }
          : { vertices: ["PORTARIA", "DEST-01"], meters: 70, seconds: 15 },
      },
    ],
  });
  expect(plan.back).toMatchObject({
    vertices: ["DEST-01", "PORTARIA", "FAB-01"],
    seconds: 28,
    meters: 120,
  });

  expect(Date.parse(plan.finish!) - Date.parse(plan.departure!)).toBe(
    detour ? 60000 : 47000,
  );
  expect(Date.parse(plan.departure!)).toBeGreaterThan(
    Date.parse(m.custody!.transferredAt!),
  );
  expect(plan.costCents).toBeGreaterThan(0);
  const {
    trip: { trip },
    after,
  } = saved();
  const q = "?siteId=" + trip.siteId;
  const detail = await read<Row<"TripDetail">>(
    admin,
    "transport/trips/" + trip.id + q,
  );
  expect(detail.trip).toMatchObject({
    state: "FAILED",
    version: 5,
    driverId: trip.driverId,
    vehicleId: trip.vehicleId,
  });
  expect(detail.execution.parcels?.filter((p) => !p.receipt)).toHaveLength(2);
  const stock = await read<Row<"Balance">[]>(
    admin,
    "inventory/balances" + q + "&lot=KIT-FINAL",
  );
  expect(stock.find((s) => s.id === after.id)).toEqual(after);
}
if (
  process.env.ATLAS_RECOVERY_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Plano de socorro KIT integrado | revisões, conflito e aprovação independente", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(110000);
    const ops = client(request, await login(page, "transporte.demo"));
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const relief = client(request, await login(mobile, "motorista2.demo"));
    const office = await browser.newPage();
    const admin = client(request, await login(office));
    const cab = await browser.newPage();
    const owner = client(request, await login(cab, "motorista.demo"));
    const { m, url, query, mobile: driver } = await context(relief);
    expect((await owner.get(driver)).status()).toBe(404);
    expect((await relief.get(query)).status()).toBe(403);
    const start =
      Math.ceil(Date.now() / 60000) * 60000 + (returning ? 120000 : 240000);
    const cmd: Row<"RecoveryCommand"> = {
      siteId: saved().trip.trip.siteId,
      revision: 0,
      decision: "PROPOSE",
      reason: "Reprogramar os volumes retidos",
      departure: new Date(start).toISOString(),
    };
    expect((await relief.post(url, cmd)).status()).toBe(403);
    expect(
      (await ops.post(url, { ...cmd, departure: m.endsAt })).status(),
    ).toBe(409);
    expect(
      (await ops.post(url, { ...cmd, departure: m.departedAt })).status(),
    ).toBe(409);
    const race = await Promise.all([ops.post(url, cmd), ops.post(url, cmd)]);
    expect(race.map((r) => r.status()).sort()).toEqual([200, 409]);
    const approve = { ...cmd, decision: "APPROVE", revision: 1 };
    expect((await ops.post(url, approve)).status()).toBe(409);
    expect(
      (
        await admin.post(url, {
          ...approve,
          departure: new Date(start + 1000).toISOString(),
        })
      ).status(),
    ).toBe(409);
    expect(
      (await read<Model["DriverRecovery"]>(relief, driver)).approved,
    ).toBeFalsy();
    await admin.create(url, {
      ...approve,
      decision: "REJECT",
      reason: "Antecipar a saída em um minuto",
    });
    const section = await desk(page);
    await expect(section).toContainText("Plano recusado");
    const form = section.getByRole("form");
    const local = await page.evaluate((ts) => {
      const d = new Date(ts);
      return new Date(ts - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
    }, start - 60000);
    await form.getByLabel(/Partida do ponto de encontro/).fill(local);
    await form.getByLabel("Justificativa do plano").fill(cmd.reason);
    await form.getByRole("button", { name: "Propor plano de entrega" }).click();
    await expect(section).toContainText("Plano proposto · revisão 3");
    await expect(section).toContainText(
      "Aguardando revisão por outro operador",
    );
    const manager = await desk(office);
    await expect(manager).toContainText(distance + " m restantes");
    await manager
      .getByLabel("Justificativa do plano")
      .fill("Conferidos janela, custo e destino");
    const wait = office.waitForResponse(
      (r) => r.url().endsWith("/" + url) && r.request().method() === "POST",
    );
    await manager.getByRole("button", { name: "Aprovar plano" }).click();
    const response = await wait;
    expect(response.status(), await response.text()).toBe(200);
    const key = (await response.request().headerValue("idempotency-key"))!;
    const body = response.request().postDataJSON();
    expect(await admin.create(url, body, key)).toBe((await response.json()).id);
    expect((await admin.post(url, body)).status()).toBe(409);
    await expect(manager).toContainText("Plano aprovado · revisão 4");
    if (returning) {
      const execution = driver.replace(/plan$/, "execution");
      const first = await read<Row<"RecoveryProgress">>(relief, execution);
      expect(first).toMatchObject({
        version: 0,
        nextAction: "DEPART",
        outstanding: 2,
      });
      expect(Date.parse(first.earliest!)).toBeGreaterThan(Date.now());
      expect(
        (
          await relief.post(execution, {
            planId: first.planId,
            version: 0,
            action: "DEPART",
            labels: [],
            reason: "Partida antes da revisão",
          })
        ).status(),
      ).toBe(409);
    }
    await mobile.getByRole("button", { name: "Atualizar viagens" }).click();
    const plan = mobile.getByRole("region", {
      name: "Plano das entregas restantes",
    });
    await expect(plan).toContainText(
      detour ? "PORTARIA → DESVIO → DEST-01" : "PORTARIA → DEST-01",
      { timeout: 18000 },
    );
    expect(
      await mobile.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await verify(admin, relief);
    await plan.screenshot({ path: "../../.local/plan47.png" });
    await Promise.all([mobile.close(), office.close(), cab.close()]);
    console.log(
      "TMS-07 KIT-A " +
        (process.env.ATLAS_DISRUPTION ?? "BREAKDOWN") +
        " retorno de 120 m, missão de " +
        (distance + 50) +
        " m." +
        " Corrida 200/409, autor e troca de horário 409, motorista 403, revisão 4 aprovada e replay 200.",
    );
  });
  test("Plano de socorro KIT persistido | viagem original e saldo preservados", async ({
    page,
    request,
    browser,
  }) => {
    const admin = client(request, await login(page));
    const cab = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const relief = client(request, await login(cab, "motorista2.demo"));
    await verify(admin, relief);
    await expect(
      cab.getByRole("region", { name: "Plano das entregas restantes" }),
    ).toContainText(distance + " m restantes");
    const plan = cab.getByRole("region", {
      name: "Plano das entregas restantes",
    });
    await expect(plan.getByText("Atendimento", { exact: true })).toBeVisible();
    expect(
      await cab.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await plan.screenshot({ path: "../../.local/plan47-persisted.png" });
    await cab.close();
    console.log(
      "TMS-07 KIT-A após reinício, plano aprovado na portaria, viagem FAILED v5 mantida, dois volumes sem entrega e saldo sem alteração.",
    );
  });
}
