import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
const path = "driver/trips";
test("TMS-06 | motorista móvel, isolamento de perfis e de organizações", async ({
  page,
  browser,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const headers = await login(page, "motorista.demo"),
    driver = client(request, headers);
  const trips = await driver.get(path);
  expect(trips.status(), await trips.text()).toBe(200);
  expect(
    ((await trips.json()) as Row<"DriverTrip">[]).every(
      (t) => t.driver === "DRV-01",
    ),
  ).toBeTruthy();
  await expect(page.getByRole("button", { name: "Pedidos" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Transporte" })).toHaveCount(0);
  for (const url of [
    "orders",
    "jobs",
    "sites",
    "audit",
    "transport/trips?siteId=" + crypto.randomUUID(),
  ]) {
    expect((await driver.get(url)).status(), url).toBe(403);
  }
  expect((await driver.get(path + "/" + crypto.randomUUID())).status()).toBe(
    404,
  );
  expect((await driver.get(path + "?page=-1")).status()).toBe(400);
  const labPage = await browser.newPage();
  const lab = await login(labPage, "admin.lab");
  expect((await client(request, lab).get(path)).status()).toBe(403);
  expect(
    (
      await client(request, {
        ...headers,
        "X-Tenant-ID": lab["X-Tenant-ID"],
      }).get(path)
    ).status(),
  ).toBe(403);
  await labPage.close();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  console.log(
    "TMS-06 motorista em 390 px, rotas restritas 403, outra organização 403 e viagem desconhecida 404.",
  );
});

if (
  process.env.ATLAS_DRIVER_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Motorista KIT integrado | custódia, replay, incidente e indisponibilidade", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(75000);
    const {
      trip: { trip },
    } = JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
      trip: { trip: Row<"TripSummary"> };
    };
    const url = path + "/" + trip.id;
    const otherPage = await browser.newPage();
    const other = client(request, await login(otherPage, "motorista2.demo"));
    const custody = {
      version: trip.version,
      kind: "CUSTODY",
      reason: "Conferi as duas caixas de seis kits",
    };
    expect((await other.get(url)).status()).toBe(404);
    expect((await other.post(url + "/reports", custody)).status()).toBe(404);
    expect(
      ((await (await other.get(path)).json()) as Row<"DriverTrip">[]).some(
        (t) => t.id === trip.id,
      ),
    ).toBe(false);
    await otherPage.close();
    await page.setViewportSize({ width: 390, height: 844 });
    const api = client(request, await login(page, "motorista.demo"));
    await page.getByLabel("Viagem atribuída").selectOption(trip.id);
    const route = page.getByRole("region", { name: "Roteiro atribuído" });
    await expect(route).toContainText("2 vol. · 13 kg");
    await expect(route).toContainText("DEST-01");
    await expect(route).toContainText(trip.vehicleCode);
    expect(
      (
        await api.get("transport/trips/" + trip.id + "?siteId=" + trip.siteId)
      ).status(),
    ).toBe(403);
    expect(
      (await api.post(url + "/reports", { ...custody, version: 2 })).status(),
    ).toBe(409);
    await page.getByLabel("Observação").fill(custody.reason);
    const pending = page.waitForResponse(
      (r) =>
        r.url().endsWith("/" + url + "/reports") &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: "Confirmar recebimento da carga" })
      .click();
    const accepted = await pending;
    expect(accepted.status(), await accepted.text()).toBe(200);
    const key = (await accepted.request().headerValue("idempotency-key"))!;
    const event = (await accepted.json()) as { id: string };
    expect(await api.create(url + "/reports", custody, key)).toBe(event.id);
    expect(
      (
        await api.post(url + "/reports", { ...custody, kind: "DELAY" }, key)
      ).status(),
    ).toBe(409);
    expect((await api.post(url + "/reports", custody)).status()).toBe(409);
    await expect(
      page.getByRole("heading", { name: "Carga recebida" }),
    ).toBeVisible();
    await page
      .getByRole("combobox", { name: "Registro", exact: true })
      .selectOption("BREAKDOWN");
    await page.getByLabel("Observação").fill("Falha de partida na doca");
    await page.getByRole("button", { name: "Registrar ocorrência" }).click();
    await expect(page.getByText("Em aberto")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Falha de partida na doca")).toBeVisible();
    const result = (await (await api.get(url)).json()) as Row<"DriverDetail">;
    expect(result.reports.map((n) => n.kind)).toEqual(["BREAKDOWN", "CUSTODY"]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: "../../.local/driver35.png",
      fullPage: true,
    });
    const opsPage = await browser.newPage();
    const ops = client(request, await login(opsPage, "transporte.demo"));
    const vehicles = (await (
      await ops.get("transport/fleet?siteId=" + trip.siteId + "&kind=VEHICLE")
    ).json()) as Row<"FleetResource">[];
    expect(vehicles.find((v) => v.id === trip.vehicleId)?.availability).toBe(
      "BREAKDOWN",
    );
    await opsPage
      .getByRole("button", { name: "Transporte", exact: true })
      .click();
    await opsPage.getByLabel("Base da frota").selectOption(trip.siteId);
    await opsPage.getByRole("button", { name: "Rotas", exact: true }).click();
    await opsPage.getByLabel("Viagem registrada").selectOption(trip.id);
    await expect(
      opsPage.getByRole("region", { name: "Viagens da base" }),
    ).toContainText("Falha de partida na doca");
    await opsPage.close();
    console.log(
      "TMS-06 KIT-A",
      trip.id,
      "390 px, isolamento entre motoristas, custódia única, falha visível após recarga e veículo bloqueado.",
    );
  });

  test("Motorista KIT persistido | custódia, falha e escopo após reinício", async ({
    page,
    browser,
    request,
  }) => {
    const {
      trip: { trip },
    } = JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
      trip: { trip: Row<"TripSummary"> };
    };
    const url = path + "/" + trip.id;
    await page.setViewportSize({ width: 390, height: 844 });
    const owner = client(request, await login(page, "motorista.demo"));
    await page.getByLabel("Viagem atribuída").selectOption(trip.id);
    await expect(
      page.getByRole("heading", { name: "Carga recebida" }),
    ).toBeVisible();
    await expect(page.getByText("Falha de partida na doca")).toBeVisible();
    await expect(
      page
        .getByRole("combobox", { name: "Registro", exact: true })
        .locator("option"),
    ).toHaveCount(2);
    const data = (await (await owner.get(url)).json()) as Row<"DriverDetail">;
    expect(data.trip.version).toBe(trip.version);
    expect(data.reports.map((r) => r.kind)).toEqual(["BREAKDOWN", "CUSTODY"]);
    const second = await browser.newPage();
    const other = client(request, await login(second, "motorista2.demo"));
    expect((await other.get(url)).status()).toBe(404);
    await second.close();
    await expect(page.getByText(/Veículo bloqueado por falha/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Confirmar partida" }),
    ).toHaveCount(0);
    expect(
      (
        await owner.post(url + "/execution", {
          action: "DEPART",
          units: [],
          reason: "Partida bloqueada",
          version: trip.version,
        })
      ).status(),
    ).toBe(409);
    const unchanged = (await (
      await owner.get(url)
    ).json()) as Row<"DriverDetail">;
    expect(unchanged.execution.history).toHaveLength(0);
    expect(unchanged.stops.every((s) => s.state === "PENDING")).toBe(true);
    const opsPage = await browser.newPage();
    await login(opsPage, "transporte.demo");
    await opsPage
      .getByRole("button", { name: "Transporte", exact: true })
      .click();
    await opsPage.getByLabel("Base da frota").selectOption(trip.siteId);
    await opsPage.getByRole("button", { name: "Cargas", exact: true }).click();
    const failed = opsPage
      .getByLabel("Veículo da carga")
      .locator('option[value="' + trip.vehicleId + '"]');
    await expect(failed).toBeDisabled();
    await expect(failed).toContainText("Falha em aberto");
    await opsPage.close();
    await page.screenshot({
      path: "../../.local/blocked38.png",
      fullPage: true,
    });
    console.log(
      "TMS-07 KIT-A partida recusada 409, paradas pendentes, falha visível e veículo desabilitado em Cargas.",
    );
    console.log(
      "TMS-06 KIT-A após reinício, custódia e falha únicas, acesso restrito ao titular.",
    );
  });
}
