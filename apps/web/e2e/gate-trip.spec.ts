import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Api = ReturnType<typeof client>;
const file = "../../.local/gate-trip.json";
const trips = "transport/trips";
const reason = "Levar oito kits até o terminal de embarque";
async function read(api: Api, siteId: string, id: string) {
  const response = await api.get(trips + "/" + id + "?siteId=" + siteId);
  expect(response.status(), await response.text()).toBe(200);
  return response.json() as Promise<Row<"TripDetail">>;
}

if (
  process.env.ATLAS_EXPORT_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Viagem KIT ao porto aprovada | vínculo, cancelamento e dupla decisão", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(90000);
    page.setDefaultTimeout(12000);
    const api = client(request, await login(page));
    const { siteId, id: runId } = JSON.parse(
      readFileSync("../../.local/gate-route.json", "utf8"),
    ) as { siteId: string; id: string };
    const { current, released } = JSON.parse(
      readFileSync("../../.local/export-kit.json", "utf8"),
    ) as { current: Row<"ExportVisit">; released: string };
    const body = {
      siteId,
      runId,
      loadId: current.loadId,
      cargoId: current.cargoId,
      alternative: "BASELINE",
      reason,
    };
    expect(
      (await api.post(trips, { ...body, loadId: released })).status(),
    ).toBe(404);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(siteId);
    await click("Rotas");
    await page.getByLabel("Execução de rota").selectOption(runId);
    const panel = page.getByRole("region", { name: "Propostas de rota" });
    await panel.getByRole("button", { name: /Referência/ }).click();
    await panel.getByLabel("Motivo da viagem ao portão").fill(reason);
    const command = async (name: string, url: string) => {
      const pending = page.waitForResponse(
        (r) => r.url().endsWith("/" + url) && r.request().method() === "POST",
      );
      await click(name);
      const response = await pending;
      expect(response.status(), await response.text()).toBe(200);
      const key = (await response.request().headerValue("Idempotency-Key"))!;
      const data = response.request().postDataJSON();
      const { id } = (await response.json()) as { id: string };
      expect(await api.create(url, data, key)).toBe(id);
      if (url === trips) expect(data).toEqual(body);
      return id;
    };
    const first = await command("Planejar viagem ao portão", trips);
    const board = page.getByRole("region", { name: "Viagens da base" });
    await expect(board).toContainText("Planejada · v1");
    await expect(board.getByRole("table")).toContainText("PORT-01");
    const planned = await read(api, siteId, first);
    const t = planned.trip;
    expect(t).toMatchObject({
      state: "PLANNED",
      appointmentId: current.id,
      loadId: current.loadId,
      cargoId: current.cargoId,
    });
    expect(planned.stops).toMatchObject([
      { kind: "PICKUP", siteCode: "FAB-01", state: "PENDING" },
      {
        kind: "DROPOFF",
        siteCode: "PORT-01",
        state: "PENDING",
        visitId: planned.stops[0]!.visitId,
      },
    ]);
    const availability = async (
      kind: "DRIVER" | "VEHICLE",
      startsAt: string,
      endsAt: string,
    ) => {
      const params = new URLSearchParams({ siteId, kind, startsAt, endsAt });
      const rows = (await (
        await api.get("transport/fleet?" + params)
      ).json()) as Row<"FleetResource">[];
      return rows.find(
        (r) => r.id === (kind === "DRIVER" ? t.driverId : t.vehicleId),
      )!.availability;
    };
    const check = async (assigned: boolean) => {
      const value = assigned ? "ASSIGNED" : "AVAILABLE";
      expect(await availability("DRIVER", t.startsAt!, t.endsAt!)).toBe(value);
      expect(await availability("VEHICLE", t.startsAt!, current.startsAt)).toBe(
        value,
      );
      expect(
        await availability("VEHICLE", current.startsAt, current.endsAt),
      ).toBe("ASSIGNED");
      expect(await availability("VEHICLE", t.endsAt!, current.endsAt)).toBe(
        "ASSIGNED",
      );
    };
    await check(false);
    const path = trips + "/" + first;
    await board.getByLabel("Motivo da decisão").fill(reason);
    await command("Aprovar viagem", path + "/approve");
    await expect(board).toContainText("Aprovada · v2");
    await expect(
      board.getByRole("button", { name: "Confirmar despacho" }),
    ).toBeDisabled();
    await check(true);
    const decision = { siteId, version: 2, reason };
    expect((await api.post(path + "/dispatch", decision)).status()).toBe(409);
    expect(
      (
        await api.post("transport/fleet/" + t.vehicleId + "/calendar", {
          ...decision,
          kind: "MAINTENANCE",
          startsAt: t.startsAt,
          endsAt: current.startsAt,
        })
      ).status(),
    ).toBe(409);
    await board.screenshot({ path: "../../.local/gate-trip.png" });
    await board.getByLabel("Motivo da decisão").fill(reason);
    await command("Cancelar viagem", path + "/cancel");
    await expect(board).toContainText("Cancelada · v3");
    await check(false);
    const id = await api.create(trips, { ...body, alternative: "OR_TOOLS" });
    const approve = () =>
      api.post(trips + "/" + id + "/approve", { ...decision, version: 1 });
    const responses = await Promise.all([approve(), approve()]);
    expect(responses.map((r) => r.status()).sort()).toEqual([200, 409]);
    const detail = await read(api, siteId, id);
    expect(detail.trip).toMatchObject({
      state: "APPROVED",
      version: 2,
      appointmentId: current.id,
    });
    await check(true);
    const other = await browser.newPage();
    const foreign = client(request, await login(other, "admin.lab"));
    expect(
      (await foreign.get(trips + "/" + id + "?siteId=" + siteId)).status(),
    ).toBe(404);
    expect(
      (await foreign.post(trips + "/" + id + "/cancel", decision)).status(),
    ).toBe(404);
    await other.close();
    writeFileSync(file, JSON.stringify({ siteId, id, detail }));
    console.log(
      "PRT-02 Viagem terrestre de exportação. Vínculo ao portão, cancelamento preserva a janela, aprovações 200/409, manutenção e despacho 409, isolamento 404.",
    );
  });
  test("Viagem KIT ao porto persistida | decisão e horários após reinício", async ({
    page,
    request,
  }) => {
    const { siteId, id, detail } = JSON.parse(readFileSync(file, "utf8")) as {
      siteId: string;
      id: string;
      detail: Row<"TripDetail">;
    };
    const api = client(request, await login(page));
    expect(await read(api, siteId, id)).toEqual(detail);
  });
}
