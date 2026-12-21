import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
const kit =
  process.env.ATLAS_EXPORT_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_");
test("PRT-02 | agenda de portões por terminal e isolamento do operador", async ({
  page,
  request,
}) => {
  const api = client(request, await login(page, "porto.demo"));
  const terminals = (await (
    await api.get("port/terminals")
  ).json()) as Required<M["TerminalSite"]>[];
  const site = terminals.find((t) => t.code === "PORT-01")!.id;
  const url = "port/gates?siteId=" + site;
  const read = async (suffix: string) => {
    const response = await api.get(url + suffix);
    expect(response.status(), await response.text()).toBe(200);
    return response.json() as Promise<Required<M["GateReservation"]>[]>;
  };
  expect(
    (await api.get("port/gates?siteId=" + crypto.randomUUID())).status(),
  ).toBe(404);
  expect((await api.get(url + "&page=-1")).status()).toBe(400);
  expect((await api.get(url + "&page=10001")).status()).toBe(400);
  expect(
    (await api.get("transport/exports/boxes?terminalId=" + site)).status(),
  ).toBe(403);
  expect(await read("&gateId=" + crypto.randomUUID())).toEqual([]);
  const active = await read("");
  const history = await read("&history=true");
  await page
    .getByRole("combobox", { name: "Terminal", exact: true })
    .selectOption(site);
  const panel = page.getByRole("region", { name: "Agenda de portões" });
  await expect(panel).toContainText(terminals.find((t) => t.id === site)!.zone);
  await expect(panel.getByText("Consultando janelas…")).toHaveCount(0);
  await expect(panel.getByRole("alert")).toHaveCount(0);
  if (kit) {
    const gate = (
      (await (await api.get("port/assets?siteId=" + site)).json()) as Required<
        M["PortAsset"]
      >[]
    ).find((g) => g.kind === "GATE" && g.code === "G-01")!;
    const row = {
      gate: "G-01",
      channel: 1,
      container: "CX-KIT-08",
      vehicle: "TRUCK-KIT",
      grossG: 2209000,
    };
    expect(active).toMatchObject([{ ...row, status: "PLANNED" }]);
    expect(history).toMatchObject([{ ...row, status: "RELEASED" }]);
    expect(await read("&gateId=" + gate.id)).toEqual(active);
    expect(Object.keys(active[0]!).sort()).toEqual([
      "channel",
      "container",
      "endsAt",
      "gate",
      "grossG",
      "id",
      "startsAt",
      "status",
      "vehicle",
    ]);
    await panel.getByLabel("Portão de entrada").selectOption(gate.id);
    await expect(panel.getByRole("cell", { name: "Agendada" })).toBeVisible();
    await expect(panel.getByRole("cell", { name: "CX-KIT-08" })).toBeVisible();
    await panel.screenshot({ path: "../../.local/port-schedule.png" });
    await panel.getByLabel("Período da agenda").selectOption("past");
    await expect(panel.getByRole("cell", { name: "Liberada" })).toBeVisible();
    await page
      .getByRole("combobox", { name: "Terminal", exact: true })
      .selectOption(terminals.find((t) => t.code === "PORT-02")!.id);
    await expect(panel).toContainText("Nenhuma reserva");
    await expect(panel).not.toContainText("CX-KIT-08");
    console.log(
      "PRT-02 Agendada e liberada em PORT-01. PORT-02 sem reserva, acesso ao transporte 403.",
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
