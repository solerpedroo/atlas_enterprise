import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Api = ReturnType<typeof client>;
type RecordIds = {
  siteId: string;
  released: string;
  current: Row<"ExportVisit">;
};
const saved = "../../.local/export-kit.json";
const loads = "transport/loads";
const path = "transport/exports";
const reason = "Reserva de embarque de oito kits";
async function read<T>(api: Api, url: string): Promise<T> {
  const r = await api.get(url);
  expect(r.status(), await r.text()).toBe(200);
  return r.json();
}
function history(api: Api, siteId: string, loadId: string) {
  return read<Row<"ExportVisit">[]>(
    api,
    path + "?siteId=" + siteId + "&loadId=" + loadId,
  );
}
async function verify(api: Api, { siteId, released, current }: RecordIds) {
  expect(await history(api, siteId, released)).toMatchObject([
    { state: "RELEASED", current: false, containerId: current.containerId },
  ]);
  expect(await history(api, siteId, current.loadId)).toEqual([current]);
  const bookings = await read<Row<"Entry">[]>(
    api,
    "audit?action=ExportAppointmentBooked",
  );
  expect(bookings).toHaveLength(2);
  const {
    result: { approach },
  } = JSON.parse(
    bookings.find((b) => b.resource === current.id)!.afterData,
  ) as {
    result: {
      approach: {
        earliestDeparture: string;
        earliestArrival: string;
        legs: {
          source: string;
          destination: string;
          seconds: number;
          capacityKg: number;
        }[];
      };
    };
  };
  const sites = await api.sites();
  const hub = sites.find((s) => s.code === "CD-01")!.id;
  expect(approach.legs).toMatchObject([
    { source: siteId, destination: hub, seconds: 2400 },
    {
      source: hub,
      destination: sites.find((s) => s.code === "PORT-01")!.id,
      seconds: 12600,
    },
  ]);
  expect(approach.legs.every((leg) => leg.capacityKg >= 2209)).toBe(true);
  expect(
    Date.parse(approach.earliestArrival) -
      Date.parse(approach.earliestDeparture),
  ).toBe(15000000);
  expect(Date.parse(approach.earliestArrival)).toBeLessThan(
    Date.parse(current.endsAt),
  );
  const balances = await read<Row<"Balance">[]>(
    api,
    "inventory/balances?siteId=" + siteId + "&lot=KIT-FINAL",
  );
  expect(balances.filter((b) => b.physical || b.reserved)).toMatchObject([
    { location: "ST-01", physical: 20, reserved: 20, available: 0, blocked: 0 },
  ]);
  const { orders } = JSON.parse(
    readFileSync("../../.local/production-kit.json", "utf8"),
  ) as { orders: { id: string; quantity: number }[] };
  expect(orders).toHaveLength(2);
  for (const { id, quantity } of orders) {
    expect(await read(api, "orders/" + id)).toMatchObject({
      order: {
        mode: quantity === 8 ? "EXPORT" : "DOMESTIC",
        status: "ALLOCATED",
      },
      lines: [{ allocated: quantity, backorder: 0 }],
    });
  }
}
if (
  process.env.ATLAS_EXPORT_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Exportação KIT preparada | agendamento, encaixe e concorrência", async ({
    page,
    request,
  }) => {
    test.setTimeout(100000);
    const api = client(request, await login(page));
    const sites = await api.sites();
    const byCode = (code: string) => sites.find((s) => s.code === code)!.id;
    const siteId = byCode("FAB-01"),
      terminalId = byCode("PORT-01"),
      destination = byCode("PORT-02");
    const candidates = await read<Row<"LoadCandidate">[]>(
      api,
      loads + "/candidates?siteId=" + siteId,
    );
    expect(candidates).toHaveLength(2);
    const visit = candidates.find((c) => c.mode === "EXPORT")!;
    expect(visit.grossG).toBe(9000);
    const vehicleId = await api.create("transport/fleet", {
      siteId,
      kind: "VEHICLE",
      code: "TRUCK-KIT",
      vehicleClass: "TRUCK",
      reason,
      vehicle: {
        ownership: "OWN",
        temperature: "AMBIENT",
        widthMm: 2500,
        heightMm: 3000,
        depthMm: 6500,
        payloadG: 18000000,
        fixedCents: 20000,
        kmCents: 180,
        hourCents: 500,
      },
    });
    // Keep a real pickup window in the isolated dispatch run. Minute precision matches the form.
    const approachStart =
      Math.ceil(
        Math.max(Date.parse(visit.startsAt), Date.now() + 180000) / 60000,
      ) * 60000;
    const gateStart =
      process.env.ATLAS_EXPORT_DISPATCH_GATE === "1"
        ? approachStart + (15000 + 120) * 1000
        : Math.floor(Date.parse(visit.endsAt) / 60000) * 60000 + 4 * 3600000;
    const when = (hours: number) =>
      new Date(gateStart + (hours - 4) * 3600000).toISOString();
    const calendar = "transport/fleet/" + vehicleId + "/calendar";
    const service = {
      siteId,
      version: 1,
      kind: "MAINTENANCE",
      startsAt: when(5),
      endsAt: when(6),
      reason,
    };
    await api.create(calendar, service);
    const draft = {
      siteId,
      vehicleId,
      vehicleVersion: 2,
      visitIds: [visit.visitId],
      reason,
    };
    const mixed = { ...draft, visitIds: candidates.map((c) => c.visitId) };
    expect((await readCheck()).issues).toEqual([
      { code: "SERVICE", unitId: null },
    ]);
    async function readCheck(): Promise<M["LoadCheck"]> {
      const check = await api.post(loads + "/check", mixed);
      expect(check.status(), await check.text()).toBe(200);
      return check.json();
    }
    expect((await api.post(loads, mixed)).status()).toBe(422);
    const box = (code: string, feet = 20, grossG = 2209000) =>
      api.create("port/containers", {
        siteId: terminalId,
        code,
        feet,
        tareG: 2200000,
        grossG,
        heightMm: 2591,
        reason,
      });
    const containerId = await box("CX-KIT-08");
    const prepare = async () => {
      const loadId = await api.create(loads, draft);
      const pack = loads + "/" + loadId + "/packing";
      const cargoId = await api.create(pack, {
        siteId,
        version: 1,
        destinations: [visit.destination],
        reason,
      });
      const detail = () =>
        read<Row<"CargoDetail">>(
          api,
          pack + "/" + cargoId + "?siteId=" + siteId,
        );
      await expect
        .poll(async () => (await detail()).run.state, { timeout: 20000 })
        .toBe("SUCCEEDED");
      const proposal = (await detail()).result.proposal!;
      expect(proposal).toMatchObject({ massG: 9000, omitted: [] });
      expect(proposal.placements).toHaveLength(2);
      const gates = await read<Row<"ExportGate">[]>(
        api,
        path + "/gates?siteId=" + siteId + "&loadId=" + loadId,
      );
      const gate = gates.find(
        (g) => g.terminalId === terminalId && g.destination === destination,
      )!;
      expect(gate).toBeDefined();
      return {
        siteId,
        loadId,
        loadVersion: 1,
        cargoId,
        terminalId,
        destination,
        laneId: gate.laneId,
        laneVersion: gate.laneVersion,
        gateId: gate.gateId,
        channel: 1,
        containerId,
        startsAt: when(4),
        endsAt: when(5),
        reason,
      };
    };
    const first = await prepare();
    const reject = async (changes: Partial<typeof first>, code: number) => {
      const r = await api.post(path, { ...first, ...changes });
      expect(r.status(), await r.text()).toBe(code);
    };
    await reject({ laneVersion: first.laneVersion + 1 }, 409);
    await reject({ endsAt: first.startsAt }, 422);
    await reject({ startsAt: when(1), endsAt: when(2) }, 422);
    await reject({ containerId: await box("CX-KIT-MASS", 20, 2209001) }, 422);
    await reject({ containerId: await box("CX-KIT-LONG", 40) }, 422);
    await reject({ channel: 64 }, 409);
    await reject({ endsAt: when(6) }, 409);
    const pair = await Promise.all([
      api.post(path, first),
      api.post(path, first),
    ]);
    expect(pair.map((r) => r.status()).sort()).toEqual([200, 409]);
    await api.create(loads + "/" + first.loadId + "/cancel", {
      siteId,
      version: 1,
      reason,
    });
    expect(await history(api, siteId, first.loadId)).toMatchObject([
      { state: "RELEASED", current: false },
    ]);
    const next = await prepare();
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(siteId);
    await click("Cargas");
    await click("TRUCK-KIT · " + next.loadId.slice(0, 8));
    const form = page.getByRole("region", {
      name: "Agendamento de exportação",
    });
    await form
      .getByLabel("Rota marítima e portão")
      .selectOption(next.gateId + next.laneId);
    await form.getByLabel("Contêiner de exportação").selectOption(containerId);
    await form
      .getByLabel("Entrada prevista (UTC)")
      .fill(next.startsAt.slice(0, 16));
    await form.getByLabel("Fim da janela (UTC)").fill(next.endsAt.slice(0, 16));
    await form.getByLabel("Motivo da reserva").fill(reason);
    const pending = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/" + path),
    );
    await click("Reservar janela no portão");
    const response = await pending;
    expect(response.status(), await response.text()).toBe(200);
    const { id } = await response.json();
    await expect(form).toContainText("Janela reservada");
    await expect(form).toContainText("CX-KIT-08");
    await form.screenshot({ path: "../../.local/export-appointment.png" });
    expect(response.request().postDataJSON()).toEqual(next);
    const key = (await response.request().headerValue("Idempotency-Key"))!;
    expect(await api.create(path, next, key)).toBe(id);
    expect(
      (
        await api.post(path, { ...next, reason: "Alterar motivo" }, key)
      ).status(),
    ).toBe(409);
    expect((await api.post(path, next)).status()).toBe(409);
    const conflict = await api.post(calendar, {
      ...service,
      version: 2,
      startsAt: next.startsAt,
      endsAt: next.endsAt,
    });
    expect(conflict.status(), await conflict.text()).toBe(409);
    const [current] = await history(api, siteId, next.loadId);
    expect(current).toMatchObject({
      id,
      containerId,
      cargoId: next.cargoId,
      state: "SCHEDULED",
      current: true,
      channel: 1,
    });
    const state = { siteId, released: first.loadId, current: current! };
    await verify(api, state);
    writeFileSync(saved, JSON.stringify(state));
    console.log(
      "PRT-02 Manutenção adjacente aceita, conflitos 409 nos dois sentidos. Acesso via CD-01 em 15000 s. Janela curta recusada. KIT-A 9 kg em dois volumes, contêiner 2209 kg. Massa +1 g e 40 pés recusados. Mesma carga 200/409, cancelamento, nova reserva pela tela, repetição 200 e conflito 409.",
    );
  });
  test("Exportação KIT persistida | janela e saldos após reinício", async ({
    page,
    request,
  }) => {
    await verify(
      client(request, await login(page)),
      JSON.parse(readFileSync(saved, "utf8")),
    );
    console.log(
      "PRT-02 Reinício preservou a reserva, liberação anterior e vinte kits em staging.",
    );
  });
}
