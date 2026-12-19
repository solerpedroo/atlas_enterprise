import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type M = components["schemas"];
const saved = () =>
  JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
    trip: { trip: Required<M["TripSummary"]> };
  };
if (
  process.env.ATLAS_DELIVERY_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Telemetria KIT integrada | grafo, atraso e reconciliação no mapa", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(75000);
    const {
      trip: {
        trip: { id, siteId },
      },
    } = saved();
    const path = "transport/trips/" + id,
      endpoint = path + "/telemetry",
      q = "?siteId=" + siteId;
    const api = client(request, await login(page, "transporte.demo"));
    const read = async () => {
      const r = await api.get(endpoint + q);
      expect(r.status(), await r.text()).toBe(200);
      return (await r.json()) as Required<M["TelemetryFeed"]>;
    };
    const before = await (await api.get(path + q)).json();
    expect(before.trip.state).toBe("COMPLETED");
    const data = await read();
    expect(data.points).toHaveLength(0);
    expect(data.legs).toMatchObject([
      {
        leg: 2,
        origin: "FAB-01",
        destination: "DEST-01",
        seconds: 24,
        availableS: 24,
      },
      ...(process.env.ATLAS_RETURN_GATE === "1"
        ? [
            {
              leg: 3,
              origin: "DEST-01",
              destination: "FAB-01",
              seconds: 28,
              availableS: 28,
            },
          ]
        : []),
    ]);
    const driverPage = await browser.newPage();
    const driver = client(request, await login(driverPage, "motorista.demo"));
    const sample: M["TelemetryCommand"] = {
      siteId,
      leg: 2,
      elapsedS: 14,
      reason: "Amostra de telemetria simulada no grafo da viagem",
    };
    expect((await driver.get(endpoint + q)).status()).toBe(403);
    expect((await driver.post(endpoint, sample)).status()).toBe(403);
    await driverPage.close();
    expect((await api.get(endpoint + q + "&page=-1")).status()).toBe(400);
    expect(
      (await api.post(endpoint, { ...sample, elapsedS: 25 })).status(),
    ).toBe(409);
    const key = crypto.randomUUID();
    const receipt = await api.create(endpoint, sample, key);
    expect(await api.create(endpoint, sample, key)).toBe(receipt);
    expect((await api.post(endpoint, sample)).status()).toBe(409);
    expect(
      (await api.post(endpoint, { ...sample, elapsedS: 9 }, key)).status(),
    ).toBe(409);
    const first = (await read()).points[0]!;
    expect(first.source).toBe("SIMULATED_GRAPH");
    expect(first.quality).toBe("ESTIMATED");
    expect(first.longitude).toBeCloseTo(-47.0794, 7);
    expect(first.latitude).toBeCloseTo(-22.90986666667, 7);
    await page.getByRole("button", { name: "Transporte", exact: true }).click();
    await page.getByLabel("Base da frota").selectOption(siteId);
    await page.getByRole("button", { name: "Rotas", exact: true }).click();
    await page.getByLabel("Viagem registrada").selectOption(id);
    await page.getByRole("button", { name: "Ver telemetria simulada" }).click();
    const panel = page.getByRole("region", { name: "Telemetria simulada" });
    await expect(
      panel.getByRole("img", { name: "Posição simulada" }),
    ).toBeVisible();
    await panel.getByLabel("Trecho iniciado").selectOption("2");
    await panel.getByLabel(/Segundos desde a saída/).fill("9");
    const save = page.waitForResponse(
      (r) =>
        r.url().endsWith("/" + endpoint) && r.request().method() === "POST",
    );
    await panel.getByRole("button", { name: "Gerar amostra" }).click();
    const stored = await save;
    expect(stored.status(), await stored.text()).toBe(200);
    await expect(panel).toContainText("fora de ordem");
    const points = (await read()).points;
    expect(points.map((p) => p.elapsedS)).toEqual([14, 9]);
    expect(points[0]).toEqual(first);
    expect(points[1]).toMatchObject({
      outOfOrder: true,
      delayed: true,
      longitude: -47.0796,
      latitude: -22.9098,
    });
    await expect(panel).toContainText(
      "Última posição estimada · sequência " + first.sequenceNo,
    );
    await panel
      .getByRole("button", { name: String(points[1]!.sequenceNo), exact: true })
      .click();
    await expect(panel).toContainText("Posição histórica");
    await panel.screenshot({ path: "../../.local/telemetry37.png" });
    expect(await (await api.get(path + q)).json()).toEqual(before);
    console.log(
      "TMS-06 KIT-A telemetria simulada, portaria aos 9 s após amostra de 14 s, atraso e ordem sinalizados, mapa e recibo conferidos, viagem inalterada.",
    );
  });
  test("Telemetria KIT persistida | ordem temporal após reinício", async ({
    page,
    request,
  }) => {
    const {
      trip: {
        trip: { id, siteId },
      },
    } = saved();
    const api = client(request, await login(page, "transporte.demo"));
    const r = await api.get(
      "transport/trips/" + id + "/telemetry?siteId=" + siteId,
    );
    expect(r.status()).toBe(200);
    const data = (await r.json()) as Required<M["TelemetryFeed"]>;
    expect(data.points.map((p) => p.elapsedS)).toEqual([14, 9]);
    expect(data.points[1]?.outOfOrder).toBe(true);
  });
}
