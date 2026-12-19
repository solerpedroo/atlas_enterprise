import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import { readFileSync } from "node:fs";
import type { components } from "../src/schema";
type M = components["schemas"];

test("TWIN-01 | rede autorizada, terminais, legenda e perda de contexto", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(90000);
  const api = client(request, await login(page));
  const code = "ZZ-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const terminal = {
    code,
    kind: "TERMINAL",
    zone: "America/Sao_Paulo",
    latitude: -23.97,
    longitude: -46.31,
    name: "Terminal de origem",
  };
  const source = await api.create("sites", terminal);
  const destination = await api.create("sites", {
    ...terminal,
    code: code + "-D",
    name: "Terminal de destino",
    longitude: -48.65,
    latitude: -26.9,
  });
  const fab = (await api.sites()).find((s) => s.code === "FAB-01")!;
  const link = {
    source,
    destination,
    mode: "SEA",
    capacityKg: 4000,
    costCents: 5800,
    durationS: 28800,
  };
  await api.create("lanes", link);
  await api.create("lanes", {
    ...link,
    mode: "ROAD",
    source: fab.id,
    destination: source,
  });
  const external: string[] = [];
  const origin = new URL(page.url()).origin;
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin)
      external.push(new URL(r.url()).origin);
  });
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Transporte");
  await page.getByLabel("Base da frota").selectOption(fab.id);
  await click("Mapa da rede");
  const panel = page.getByRole("region", { name: "Central da rede" });
  const map = panel.getByTestId("network-map");
  const unit = panel.getByLabel("Unidade da rede");
  await expect(map).toHaveAttribute(
    "data-sites",
    String((await api.sites()).length),
    { timeout: 18000 },
  );
  await expect(map.locator("canvas")).toBeVisible();
  await expect(unit).toHaveValue(fab.id);
  await click("Gêmeo da fábrica");
  await expect(page.getByTestId("frame-number")).toBeVisible();
  await click("Gêmeo da fábrica");
  await unit.selectOption(source);
  await expect(panel).toContainText("FAB-01 → " + code);
  await panel.getByLabel("Operação").selectOption("SEA");
  await expect(panel.getByRole("complementary")).not.toContainText(
    "FAB-01 → " + code,
  );
  await expect(map).toHaveAttribute("data-links", /^[1-9]/);
  await expect(panel).toContainText(code + " → " + code + "-D");
  await panel.getByRole("button", { name: new RegExp(code + " → ") }).click();
  await expect(unit).toHaveValue(destination);
  await click("Inclinar");
  await expect(map).toHaveAttribute("data-pitch", /^50(\.0+)?$/);
  await click("Recentrar");
  await expect(map).toHaveAttribute("data-pitch", "0");
  await panel.screenshot({ path: "../../.local/network-sea.png" });
  await panel.getByLabel("Operação").selectOption("ALL");
  await expect(map).toHaveAttribute(
    "data-sites",
    String((await api.sites()).length),
    { timeout: 15000 },
  );
  await panel.screenshot({ path: "../../.local/network-hubs.png" });
  await map
    .locator("canvas")
    .evaluate((el) =>
      (el as HTMLCanvasElement)
        .getContext("webgl2")
        ?.getExtension("WEBGL_lose_context")
        ?.loseContext(),
    );
  await expect(panel).toContainText("Mapa indisponível");
  await unit.selectOption(fab.id);
  await expect(panel.getByRole("complementary")).toContainText(fab.name);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(external).toEqual([]);
  const other = await browser.newPage();
  const user = client(request, await login(other, "admin.lab"));
  expect(
    (await user.sites()).some((s) => s.id === source || s.id === destination),
  ).toBe(false);
  await other.close();
  console.log(
    "TWIN-01 terminais e ligações reais do laboratório, filtros marítimos, câmera, gêmeo local, acesso por teclado, sem solicitações externas e lista após perda de WebGL.",
  );
});

if (
  process.env.ATLAS_DELIVERY_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Central KIT persistida | camada de rota, amostra e veículo", async ({
    page,
  }) => {
    const {
      state,
      visitId,
      trip: { trip },
    } = JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
      state: { orderId: string };
      visitId: string;
      trip: { trip: Required<M["TripSummary"]> };
    };
    await login(page, "transporte.demo");
    await page.getByRole("button", { name: "Transporte", exact: true }).click();
    await page.getByLabel("Base da frota").selectOption(trip.siteId);
    await page
      .getByRole("button", { name: "Mapa da rede", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "Central da rede" });
    await panel.getByLabel("Viagem de FAB-01").selectOption(trip.id);
    const map = panel.getByTestId("network-map");
    const withReturn = process.env.ATLAS_RETURN_GATE === "1";
    const legs = withReturn ? "2" : "1";
    await expect(map).toHaveAttribute("data-legs", legs, { timeout: 15000 });
    const side = panel.getByRole("complementary");
    await side.getByRole("button", { name: "Unidade", exact: true }).click();
    await map
      .getByRole("button", { name: trip.vehicleCode + " · Simulação" })
      .click();
    await expect(side).toContainText("Última estimativa simulada");
    await expect(side).toContainText("Viagem " + trip.id.slice(0, 8));
    await expect(side).toContainText(
      "Carga " +
        trip.loadId.slice(0, 8) +
        (withReturn ? " · 0,24 km" : " · 0,12 km"),
    );
    await expect(side).toContainText("Recebimento da carga");
    await panel.screenshot({ path: "../../.local/network-truck.png" });
    await side.getByLabel("Caminho do pedido").selectOption(visitId);
    const path = side.getByRole("group", {
      name: "Trajeto planejado do pedido",
    });
    await expect(path).toContainText(state.orderId);
    await expect(path).toContainText("2 volumes · 0,12 km a bordo no plano");
    await expect(path).toContainText("FAB-01 → DEST-01");
    await expect(map).toHaveAttribute("data-legs", "1");
    await panel.screenshot({ path: "../../.local/network-order.png" });
    await side.getByLabel("Caminho do pedido").selectOption("");
    await expect(path).toHaveCount(0);
    await expect(map).toHaveAttribute("data-legs", legs);
    console.log(
      "TWIN-01 KIT-A pedido ligado à visita, 2 volumes e 120 m até DEST-01, retorno à viagem completa.",
    );
    console.log(
      "TWIN-01 KIT-A sobreposição de viagem e amostra simulada persistida, seleção do veículo exibe a viagem, " +
        (withReturn ? "240" : "120") +
        " m, carga e relato.",
    );
  });
}
