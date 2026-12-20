import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type State = {
  siteId: string;
  orderId: string;
  units: string[];
  staged: string;
  wave: string;
};
type Proof = {
  state: State;
  trip: M["TripDetail"];
  after: Row<"Balance">;
  visitId: string;
};
const file = "../../.local/kit-dispatch.json";
const reason = "Expedir doze kits domésticos na janela confirmada";
const fleet = "transport/fleet",
  loads = "transport/loads",
  routes = "transport/routes",
  trips = "transport/trips";
const docks = "warehouse/docks",
  visits = docks + "/visits",
  packs = "warehouse/packages";
function reader(api: ReturnType<typeof client>, siteId: string) {
  return async <T>(path: string) => {
    const response = await api.get(path + "?siteId=" + siteId);
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()) as T;
  };
}
async function balance(api: ReturnType<typeof client>, state: State) {
  const response = await api.get(
    "inventory/balances?siteId=" + state.siteId + "&lot=KIT-FINAL",
  );
  expect(response.status()).toBe(200);
  return ((await response.json()) as Row<"Balance">[]).find(
    (b) => b.id === state.staged,
  )!;
}
async function verify(api: ReturnType<typeof client>, proof: Proof) {
  const { siteId, orderId, units, wave } = proof.state;
  const read = reader(api, siteId),
    trip = proof.trip.trip!;
  expect(await balance(api, proof.state)).toEqual(proof.after);
  expect(await read(trips + "/" + trip.id)).toEqual(proof.trip);
  expect(await read(loads + "/" + trip.loadId)).toMatchObject({
    load: { state: "SHIPPED" },
  });
  expect(
    (await read<Row<"DockVisit">[]>(visits)).find((v) => v.id === proof.visitId)
      ?.state,
  ).toBe("SHIPPED");
  for (const id of units)
    expect(await read(packs + "/" + id)).toMatchObject({
      unit: { state: "SHIPPED", eligible: false },
    });
  expect(await read(wave + "/tasks")).toMatchObject([
    { quantity: 12, state: "SHIPPED" },
  ]);
  const order = (await (
    await api.get("orders/" + orderId)
  ).json()) as M["Detail"];
  expect(order).toMatchObject({
    order: { status: "FULFILLING" },
    lines: [{ allocated: 0, backorder: 0 }],
  });
  expect(
    order.timeline!.filter((e) => e.action === "OrderDispatched"),
  ).toHaveLength(1);
  expect(
    (
      await api.post("orders/" + orderId + "/cancel", {
        version: order.order!.version,
        reason,
      })
    ).status(),
  ).toBe(409);
  expect(
    (
      await api.post(trips + "/" + trip.id + "/cancel", {
        siteId,
        version: trip.version,
        reason,
      })
    ).status(),
  ).toBe(409);
}
if (
  process.env.ATLAS_DISPATCH_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Despacho KIT integrado | janela real, revalidação e baixa única", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(105000);
    const api = client(request, await login(page));
    const { state } = JSON.parse(
      readFileSync("../../.local/warehouse-kit.json", "utf8"),
    ) as { state: State };
    const { siteId, orderId, units } = state;
    const read = reader(api, siteId);
    const before = await balance(api, state);
    expect(before.physical).toBeGreaterThanOrEqual(12);
    expect(before.reserved).toBeGreaterThanOrEqual(12);
    const previous = (await read<Row<"DockVisit">[]>(visits)).find(
      (v) => v.orderId === orderId && v.state === "READY",
    );
    if (previous)
      await api.create(visits + "/" + previous.id + "/cancel", {
        siteId,
        version: previous.version,
        reason,
      });
    const customer = async () =>
      (await api.sites()).find((s) => s.code === "DEST-01")!;
    const campus = process.env.ATLAS_DELIVERY_GATE === "1";
    const destination = campus ? { longitude: -47.079 } : await customer();
    const utcHour = new Date().getUTCHours();
    const shift = utcHour >= 20 || utcHour === 0 ? -3 : 0;
    const configure = async (longitude: number) => {
      const s = await customer();
      await api.create("sites/" + s.id + "/configure", {
        name: s.name,
        longitude,
        latitude: campus ? -22.91 : s.latitude,
        zone: shift ? "America/Sao_Paulo" : "UTC",
        version: s.version,
        capacityKg: s.capacityKg,
        weekdays: "1234567",
        opens: "00:00",
        closes: "23:59",
        active: true,
        reason,
      });
    };
    await configure(destination.longitude);
    const layout = await read<Row<"WarehouseLayout">>("warehouse/layout");
    const dockId = layout.places.find((p) => p.code === "D-01")!.id!;
    const candidate = (await read<Row<"DockOrder">[]>(docks + "/orders")).find(
      (v) => v.orderId === orderId,
    )!;
    const baseTime = Date.now(),
      stamp = (s: number) => new Date(baseTime + 1000 * s).toISOString();
    const existing = (await read<Row<"DockSlot">[]>(docks + "/slots")).find(
      (s) =>
        s.dockId === dockId &&
        !s.cancelled &&
        !s.visitId &&
        Date.parse(s.startsAt) <= baseTime + 20000 &&
        Date.parse(s.endsAt) > baseTime + 300000,
    );
    const slotId =
      existing?.id ??
      (await api.create(docks + "/slots", {
        siteId,
        dockId,
        startsAt: stamp(-20),
        endsAt: stamp(1800),
        maxGrossG: 13000,
        maxVolumeMm3: 12000000,
        reason,
      }));
    const visitId = await api.create(visits, {
      siteId,
      orderId,
      orderVersion: candidate.orderVersion,
      slotId,
      slotVersion: existing?.version ?? 1,
      reason,
    });
    const labels: string[] = [];
    for (const [i, id] of units.entries()) {
      const label = (await read<Row<"PackageDetail">>(packs + "/" + id)).code;
      labels.push(label);
      await api.create(visits + "/" + visitId + "/verify", {
        siteId,
        version: i + 1,
        code: label,
        reason,
      });
    }
    if (process.env.ATLAS_HANDOVER_GATE === "1")
      writeFileSync("../../.local/kit-labels.json", JSON.stringify(labels), {
        mode: 0o600,
      });
    const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
    const driver = (
      (await (
        await api.get(fleet + "?siteId=" + siteId + "&kind=DRIVER")
      ).json()) as Row<"FleetResource">[]
    ).find((d) => d.code === "DRV-01")!;
    const driverId = driver.id;
    const vehicleId = await api.create(fleet, {
      siteId,
      kind: "VEHICLE",
      code: "VAN-" + suffix,
      vehicleClass: "VAN",
      vehicle: {
        ownership: "OWN",
        temperature: "AMBIENT",
        widthMm: 300,
        depthMm: 400,
        heightMm: 100,
        payloadG: 13000,
        fixedCents: 2000,
        kmCents: 180,
        hourCents: 500,
      },
      reason,
    });
    const shiftId = await api.create(fleet + "/" + driverId + "/calendar", {
      siteId,
      version: driver.version,
      kind: "SHIFT",
      startsAt: stamp(22),
      endsAt: stamp(15000),
      reason,
    });
    const runId = await api.create(routes, {
      network: campus ? "CAMPUS" : "MICRO",
      siteId,
      pairs: [
        {
          driverId,
          driverVersion: driver.version + 1,
          vehicleId,
          vehicleVersion: 1,
          shiftId,
          returnToDepot:
            !campus ||
            process.env.ATLAS_RETURN_GATE === "1" ||
            (process.env.ATLAS_RECOVERY_EXECUTION_GATE === "1" &&
              !process.env.ATLAS_DISRUPTION),
        },
      ],
      deliveries: [
        {
          visitId,
          version: 3,
          deliveryDay: stamp(shift * 3600 + (campus ? 80 : 3300)).slice(0, 10),
          loadingS: campus ? 25 : 240,
          unloadingS: campus ? 4 : 300,
        },
      ],
      closed: [],
      timeLimitMs: 500,
      reason,
    });
    await expect
      .poll(
        async () =>
          (await read<Row<"RouteDetail">>(routes + "/" + runId)).run.state,
        { timeout: 16000 },
      )
      .toBe("SUCCEEDED");
    const loadId = await api.create(loads, {
      siteId,
      vehicleId,
      vehicleVersion: 1,
      visitIds: [visitId],
      reason,
    });
    const pack = loads + "/" + loadId + "/packing";
    const cargoId = await api.create(pack, {
      siteId,
      version: 1,
      destinations: ["DEST-01"],
      reason,
    });
    await expect
      .poll(
        async () =>
          (await read<Row<"CargoDetail">>(pack + "/" + cargoId)).run.state,
        { timeout: 16000 },
      )
      .toBe("SUCCEEDED");
    const id = await api.create(trips, {
      siteId,
      runId,
      loadId,
      cargoId,
      alternative: "BASELINE",
      reason,
    });
    const path = trips + "/" + id,
      decision = { siteId, version: 1, reason };
    expect((await api.post(path + "/dispatch", decision)).status()).toBe(409);
    await configure(destination.longitude + 0.01);
    expect((await api.post(path + "/approve", decision)).status()).toBe(409);
    await configure(destination.longitude);
    await api.create(path + "/approve", decision);
    const dispatch = path + "/dispatch",
      command = { ...decision, version: 2 };
    expect((await api.post(dispatch, command)).status()).toBe(409);
    const lab = await browser.newPage();
    expect(
      (
        await client(request, await login(lab, "admin.lab")).post(
          dispatch,
          command,
        )
      ).status(),
    ).toBe(404);
    await lab.close();
    const planned = await read<Row<"TripDetail">>(path);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(siteId);
    await click("Rotas");
    const board = page.getByRole("region", { name: "Viagens da base" });
    await board.getByLabel("Viagem registrada").selectOption(id);
    await board.getByLabel("Motivo da decisão").fill(reason);
    const button = board.getByRole("button", { name: "Confirmar despacho" });
    await expect(button).toBeDisabled();
    await board.getByLabel(/Confirmo a expedição/).check();
    await expect(button).toBeEnabled();
    await expect
      .poll(() => Date.now(), { timeout: 35000 })
      .toBeGreaterThan(Date.parse(planned.trip.startsAt!));
    await configure(destination.longitude + 0.01);
    expect((await api.post(dispatch, command)).status()).toBe(409);
    expect(await balance(api, state)).toEqual(before);
    await configure(destination.longitude);
    const pending = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.url().endsWith("/" + dispatch),
    );
    await button.click();
    const result = await pending;
    expect(result.status(), await result.text()).toBe(200);
    const key = await result.request().headerValue("idempotency-key");
    expect(key).toBeTruthy();
    expect(await api.create(dispatch, command, key!)).toBe(id);
    expect((await api.post(dispatch, command)).status()).toBe(409);
    expect(
      (
        await api.post(dispatch, { ...command, reason: "Outro despacho" }, key!)
      ).status(),
    ).toBe(409);
    await expect(board).toContainText("Despachada · v3");
    await expect(board).toContainText("Entrega pendente");
    await board.screenshot({ path: "../../.local/dispatch34.png" });
    const trip = await read<Row<"TripDetail">>(path);
    expect(trip.trip.dispatchedAt).toBeTruthy();
    const after = await balance(api, state);
    expect(after).toMatchObject({
      physical: before.physical - 12,
      reserved: before.reserved - 12,
      available: before.available,
      version: before.version + 2,
    });
    const proof = { state, trip, after, visitId };
    await verify(api, proof);
    writeFileSync(file, JSON.stringify(proof, null, 2));
    console.log(
      "TMS-05 KIT-A",
      id,
      "um despacho, 12 kits, estoque e reserva",
      before.physical,
      before.reserved,
      "→",
      after.physical,
      after.reserved,
      "versão",
      before.version,
      "→",
      after.version,
      "replay 200, outra chave 409, janela e destino revalidados.",
    );
  });
  test("Despacho KIT persistido | estoques, pedido em atendimento e caixas", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page));
    const proof = JSON.parse(readFileSync(file, "utf8")) as Proof;
    await verify(api, proof);
    const { siteId } = proof.state;
    const layout = await reader(
      api,
      siteId,
    )<Row<"WarehouseLayout">>("warehouse/layout");
    const staging = layout.places.find((p) => p.code === proof.after.location)!;
    const lots = await reader(
      api,
      siteId,
    )<Row<"StoredLot">[]>("warehouse/places/" + staging.id);
    expect(lots.length).toBe(staging.lots);
    const kit = lots.find((l) => l.stockId === proof.after.id);
    expect(kit?.physical ?? 0).toBe(proof.after.physical);
    expect(kit?.reserved ?? 0).toBe(proof.after.reserved);
    const mass = lots.reduce((sum, l) => sum + l.massG, 0);
    expect(staging.usedMassG).toBe(mass);
    expect(staging.usedVolumeMm3).toBe(
      lots.reduce((sum, l) => sum + l.volumeMm3, 0),
    );
    const kg =
      (mass / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 4 }) +
      " kg";
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Estoque");
    await page.getByLabel("Unidade de estoque").selectOption(siteId);
    await click("Planta do armazém");
    await click("Tabela");
    await click(proof.after.location);
    const row = page.getByRole("row").filter({
      has: page.getByRole("button", {
        name: proof.after.location,
        exact: true,
      }),
    });
    await expect(row.getByRole("cell").nth(3)).toHaveText(kg);
    await click("3D");
    const canvas = page.getByTestId("warehouse-canvas"),
      inspector = page.getByTestId("warehouse-inspector");
    await expect(canvas.locator("canvas")).toBeVisible();
    await expect(canvas).toHaveAttribute("data-cursor", String(layout.cursor));
    await expect(
      inspector.getByRole("heading", {
        name: proof.after.location,
        exact: true,
      }),
    ).toBeVisible();
    await expect(inspector).toContainText(kg + " /");
    await expect(inspector).toContainText("Lotes armazenados · " + lots.length);
    if (proof.after.physical === 0)
      await expect(inspector).not.toContainText("KIT-A · KIT-FINAL");
    else
      await expect(inspector).toContainText(
        proof.after.physical +
          " físicos · " +
          proof.after.reserved +
          " reservados",
      );
    await page
      .locator(".wh-split")
      .screenshot({ path: "../../.local/dispatch-warehouse34.png" });
    console.log(
      "TWIN-03 KIT-A expedição",
      proof.after.location,
      layout.cursor,
      staging.usedMassG,
      "g na tabela e no inspetor da cena.",
    );
    console.log(
      "WMS-05 KIT-A saída e genealogia persistidas, cancelamento bloqueado.",
    );
  });
}
