import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type M = components["schemas"];
const saved = "../../.local/kit-route.json";
const route = "transport/routes",
  fleet = "transport/fleet";
const reason = "Propor entrega de 12 kits";
if (
  process.env.ATLAS_ROUTE_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Rota KIT integrada | turno, bloqueio de via, verificação de horários e custos", async ({
    page,
    request,
    browser,
  }) => {
    const api = client(request, await login(page));
    const {
      state: { siteId, visit },
    } = JSON.parse(readFileSync("../../.local/warehouse-kit.json", "utf8")) as {
      state: { siteId: string; visit: string };
    };
    const query = "?siteId=" + siteId;
    const candidates = (await (
      await api.get("transport/loads/candidates" + query)
    ).json()) as Required<M["LoadCandidate"]>[];
    const dock = candidates.find((c) => c.visitId === visit)!;
    expect(dock).toMatchObject({
      destination: "DEST-01",
      packages: 2,
      grossG: 13000,
      volumeMm3: 12000000,
    });
    const resource = async (kind: string, code: string) => {
      const list = (await (
        await api.get(fleet + query + "&kind=" + kind)
      ).json()) as Required<M["FleetResource"]>[];
      return list.find((r) => r.code === code)!;
    };
    const driver = await resource("DRIVER", "DRV-01"),
      van = await resource("VEHICLE", "VEH-01");
    const at = (min: number) =>
      new Date(Date.parse(dock.startsAt) + min * 60000).toISOString();
    const shiftId = await api.create(fleet + "/" + driver.id + "/calendar", {
      siteId,
      version: driver.version,
      kind: "SHIFT",
      startsAt: at(-30),
      endsAt: at(300),
      breakStart: at(-10),
      breakEnd: at(5),
      reason,
    });
    const pair = {
      vehicleId: van.id,
      vehicleVersion: van.version,
      driverId: driver.id,
      driverVersion: driver.version + 1,
      shiftId,
      returnToDepot: true,
    };
    const delivery = {
      visitId: visit,
      version: dock.version,
      deliveryDay: dock.startsAt.slice(0, 10),
      loadingS: 120,
      unloadingS: 300,
    };
    const command = {
      siteId,
      pairs: [pair],
      deliveries: [delivery],
      closed: [],
      timeLimitMs: 500,
      reason,
    };
    const otherPage = await browser.newPage();
    const other = client(request, await login(otherPage, "admin.lab"));
    expect((await other.post(route, command)).status()).toBe(404);
    expect(
      (await api.post(route, { ...command, pairs: [pair, pair] })).status(),
    ).toBe(422);
    expect(
      (
        await api.post(route, {
          ...command,
          pairs: [{ ...pair, driverVersion: 1 }],
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await api.post(route, {
          ...command,
          closed: [{ source: "FAB-01", target: "DEST-01" }],
        })
      ).status(),
    ).toBe(422);
    const solve = async (blocked: boolean) => {
      const key = crypto.randomUUID();
      const data = {
        ...command,
        closed: blocked ? [{ source: "J3", target: "DEST-01" }] : [],
      };
      const id = await api.create(route, data, key);
      expect(await api.create(route, data, key)).toBe(id);
      expect(
        (await api.post(route, { ...data, timeLimitMs: 600 }, key)).status(),
      ).toBe(409);
      const url = route + "/" + id + query;
      const read = async () => {
        const res = await api.get(url);
        expect(res.status(), await res.text()).toBe(200);
        return (await res.json()) as M["RouteDetail"];
      };
      await expect
        .poll(async () => (await read()).run?.state, { timeout: 18000 })
        .toBe(blocked ? "PARTIAL" : "SUCCEEDED");
      const detail = await read();
      expect((await other.get(url)).status()).toBe(404);
      expect(detail.result?.inputHash).toBe(detail.run?.inputHash);
      const result = detail.result!.solution!;
      const plan =
        result.selected === "OR_TOOLS" ? result.solver! : result.baseline!;
      if (blocked) {
        expect(plan.trips).toEqual([]);
        expect(plan.unassigned).toMatchObject([{ shipmentId: visit }]);
        expect(detail.result?.geometry).toEqual([]);
      } else {
        expect(plan.unassigned).toEqual([]);
        expect(plan.trips).toHaveLength(1);
        const t = plan.trips![0]!;
        expect(t).toMatchObject({
          driverId: driver.code,
          vehicleId: van.code,
          meters: 53200,
          emptyMeters: 26600,
          driveS: 5900,
          serviceS: 420,
          visits: [
            { site: "FAB-01", kind: "PICKUP", loadG: 13000 },
            { site: "DEST-01", kind: "DROPOFF", loadG: 0 },
          ],
        });
        expect(
          Date.parse(detail.run!.origin!) + t.departureS! * 1000,
        ).toBeGreaterThanOrEqual(Date.parse(at(5)));
        expect(t.costCents).toBe(
          8000 +
            Math.ceil((240 * 53200) / 1000) +
            Math.ceil((3500 * (t.endS! - t.departureS!)) / 3600),
        );
        expect(
          detail.result?.geometry?.find((p) => p.target === "DEST-01")
            ?.vertices,
        ).toEqual(["FAB-01", "J1", "J3", "DEST-01"]);
      }
      return { url, detail };
    };
    const clear = await solve(false),
      blocked = await solve(true);
    await otherPage.close();
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(siteId);
    await click("Rotas");
    await page.getByLabel("Planejar visita " + visit).check();
    await page.getByLabel("Veículo da rota").selectOption(van.id);
    await page.getByLabel("Motorista da rota").selectOption(driver.id);
    await page.getByLabel("Turno da rota").selectOption(shiftId);
    await click("Incluir dupla");
    await page.getByLabel("Data local de entrega").fill(delivery.deliveryDay);
    await page.getByLabel("Limite de busca (s)").fill("1");
    await page.getByLabel("Motivo da proposta").fill(reason);
    const pending = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/" + route),
    );
    await click("Calcular rotas");
    const response = await pending;
    expect(response.status(), await response.text()).toBe(200);
    const uiRun = (await response.json()).id as string;
    await expect(page.getByLabel("Execução de rota")).toHaveValue(uiRun);
    await expect(page.getByTestId("route-map").locator("canvas")).toBeVisible({
      timeout: 18000,
    });
    const fromForm = (await (
      await api.get(route + "/" + uiRun + query)
    ).json()) as M["RouteDetail"];
    expect(fromForm.result!.solution!.baseline!.trips).toEqual(
      clear.detail.result!.solution!.baseline!.trips!.map((t) =>
        expect.objectContaining({
          meters: t.meters,
          costCents: t.costCents,
          driverId: t.driverId,
        }),
      ),
    );
    console.log("TMS-03 KIT-A proposta enviada pelo formulário", uiRun);
    expect(
      await (await api.get("transport/loads/candidates" + query)).json(),
    ).toEqual(candidates);
    writeFileSync(saved, JSON.stringify({ clear, blocked }, null, 2));
    console.log(
      "TMS-03 KIT-A",
      clear.detail.run!.id,
      blocked.detail.run!.id,
      "53.200 m, pausa respeitada, entrega e retorno, via bloqueada, 404, 409, 422 e replay.",
    );
  });
  test("Rota KIT persistida | alternativas e trechos após recriação", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page));
    const data = JSON.parse(readFileSync(saved, "utf8")) as Record<
      string,
      { url: string; detail: M["RouteDetail"] }
    >;
    expect(Object.keys(data)).toHaveLength(2);
    for (const { url, detail } of Object.values(data))
      expect(await (await api.get(url)).json()).toEqual(detail);
    console.log("TMS-03 KIT-A alternativas e geometrias persistidas.");
  });
}
