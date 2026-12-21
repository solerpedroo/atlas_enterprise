import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Detail = Required<M["RouteDetail"]>;
type Api = ReturnType<typeof client>;
const file = "../../.local/gate-route.json";
const path = "transport/routes";
const plan = path + "/gate";
async function read(api: Api, siteId: string, id: string) {
  const res = await api.get(path + "/" + id + "?siteId=" + siteId);
  expect(res.status(), await res.text()).toBe(200);
  return res.json() as Promise<Detail>;
}

if (
  process.env.ATLAS_EXPORT_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Trajeto KIT ao porto calculado | unidade fechada, frota e janela", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(95000);
    page.setDefaultTimeout(12000);
    const api = client(request, await login(page));
    const { siteId, released, current } = JSON.parse(
      readFileSync("../../.local/export-kit.json", "utf8"),
    ) as {
      siteId: string;
      released: string;
      current: Required<M["ExportVisit"]>;
    };
    const reason = "Transporte ao terminal de origem";
    const people = await api.get(
      "transport/fleet?kind=DRIVER&siteId=" + siteId,
    );
    expect(people.status()).toBe(200);
    const driver = (
      (await people.json()) as Required<M["FleetResource"]>[]
    ).find((d) => d.code === "DRV-02")!;
    expect(driver).toMatchObject({ version: 1, vehicleClass: "TRUCK" });
    const driverId = driver.id;
    const shiftId = await api.create(
      "transport/fleet/" + driverId + "/calendar",
      {
        siteId,
        version: 1,
        kind: "SHIFT",
        reason,
        startsAt: new Date(Date.now() - 60000).toISOString(),
        endsAt: new Date(
          Date.parse(current.endsAt) + 5 * 3600000,
        ).toISOString(),
      },
    );
    const data: M["GateRouteCommand"] = {
      siteId,
      appointmentId: current.id,
      driverId,
      driverVersion: 2,
      shiftId,
      loadingS: 120,
      gateS: 300,
      returnToDepot: false,
      reason,
    };
    const previous = await api.get(
      "transport/exports?siteId=" + siteId + "&loadId=" + released,
    );
    expect(previous.status()).toBe(200);
    const [old] = (await previous.json()) as Required<M["ExportVisit"]>[];
    expect(old?.state).toBe("RELEASED");
    for (const [change, status] of [
      [{ appointmentId: crypto.randomUUID() }, 404],
      [{ appointmentId: old!.id }, 409],
      [{ driverVersion: 1 }, 409],
      [{ gateS: 3601 }, 422],
    ] as const) {
      const res = await api.post(plan, { ...data, ...change });
      expect(res.status(), await res.text()).toBe(status);
    }
    const back = await api.create(plan, { ...data, returnToDepot: true });
    await expect
      .poll(async () => (await read(api, siteId, back)).run.state, {
        timeout: 20000,
      })
      .toBe("PARTIAL");
    const partial = await read(api, siteId, back);
    expect(partial.result.solution?.baseline).toMatchObject({
      trips: [],
      unassigned: [{ shipmentId: current.id }],
    });
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(siteId);
    await click("Cargas");
    await click("TRUCK-KIT · " + current.loadId.slice(0, 8));
    const form = page.getByRole("region", { name: "Rota até o terminal" });
    await form.getByLabel("Condutor para o porto").selectOption(driverId);
    await form.getByLabel("Turno para o porto").selectOption(shiftId);
    await form.getByLabel("Retorno do caminhão").uncheck();
    await form.getByLabel("Motivo da rota ao porto").fill(reason);
    const pending = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/" + plan),
    );
    await click("Calcular rota ao porto");
    const response = await pending;
    expect(response.status(), await response.text()).toBe(200);
    expect(response.request().postDataJSON()).toEqual(data);
    const { id } = (await response.json()) as { id: string };
    const key = (await response.request().headerValue("Idempotency-Key"))!;
    expect(await api.create(plan, data, key)).toBe(id);
    expect(
      (await api.post(plan, { ...data, reason: "Outro plano" }, key)).status(),
    ).toBe(409);
    await expect(form).toContainText("Rota ao porto viável", {
      timeout: 20000,
    });
    await form.screenshot({ path: "../../.local/gate-route.png" });
    const detail = await read(api, siteId, id);
    expect(detail.run).toMatchObject({
      state: "SUCCEEDED",
      appointmentId: current.id,
    });
    expect(detail.input.problem?.shipments).toMatchObject([
      {
        id: current.id,
        massG: 2209000,
        volumeMm3: 6058 * 2438 * 2591,
        pickup: { site: "FAB-01" },
        dropoff: { site: "PORT-01" },
        eligibleVehicles: ["TRUCK-KIT"],
      },
    ]);
    const solution = detail.result.solution!;
    expect(solution.algorithmId).toBe("ALG-04");
    for (const alt of [solution.baseline, solution.solver]) {
      expect(alt).toMatchObject({
        unassigned: [],
        trips: [
          {
            vehicleId: "TRUCK-KIT",
            driverId: driver.code,
            meters: 160800,
            driveS: 15000,
            serviceS: 420,
            visits: [
              {
                shipmentId: current.id,
                kind: "PICKUP",
                site: "FAB-01",
                loadG: 2209000,
              },
              {
                shipmentId: current.id,
                kind: "DROPOFF",
                site: "PORT-01",
                loadG: 0,
              },
            ],
          },
        ],
      });
      const gate = alt!.trips![0]!.visits![1]!;
      const origin = Date.parse(detail.run.origin!);
      expect(origin + gate.startS! * 1000).toBeGreaterThanOrEqual(
        Date.parse(current.startsAt),
      );
      expect(origin + gate.endS! * 1000).toBeLessThanOrEqual(
        Date.parse(current.endsAt),
      );
    }
    await click("Rotas");
    await page.getByLabel("Execução de rota").selectOption(id);
    const routes = page.getByRole("region", { name: "Propostas de rota" });
    await expect(routes).toContainText(
      "Trajeto ao terminal da reserva " + current.id.slice(0, 8),
    );
    await routes.screenshot({ path: "../../.local/gate-map.png" });
    const other = await browser.newPage();
    const foreign = client(request, await login(other, "admin.lab"));
    expect((await foreign.post(plan, data, key)).status()).toBe(404);
    expect(
      (await foreign.get(path + "/" + id + "?siteId=" + siteId)).status(),
    ).toBe(404);
    await other.close();
    writeFileSync(file, JSON.stringify({ siteId, id, detail }));
    console.log(
      "PRT-02 KIT-A · ALG-04 FAB-01 → PORT-01, 2209000 g, 160800 m, 15000 s. Ida atende a janela nas duas alternativas. Manutenção impede a volta. Outro tenant 404.",
    );
  });
  test("Trajeto KIT ao porto persistido | reprodução integral após reinício", async ({
    page,
    request,
  }) => {
    const { siteId, id, detail } = JSON.parse(readFileSync(file, "utf8")) as {
      siteId: string;
      id: string;
      detail: Detail;
    };
    const api = client(request, await login(page));
    expect(await read(api, siteId, id)).toEqual(detail);
  });
}
