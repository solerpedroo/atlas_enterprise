import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Api = ReturnType<typeof client>;
const reason = "Conferência regional de duas origens";
const routes = "transport/routes",
  loads = "transport/loads",
  trips = "transport/trips";
const save = "../../.local/depot-input.json",
  savedTrips = "../../.local/depot-trips.json";
async function read<T>(api: Api, path: string, siteId: string): Promise<T> {
  const result = await api.get(path + "?siteId=" + siteId);
  expect(result.status(), await result.text()).toBe(200);
  return result.json();
}

async function prepare(
  api: Api,
  siteId: string,
  customerId: string,
  day: string,
  suffix: string,
) {
  const layout = await read<Row<"WarehouseLayout">>(
    api,
    "warehouse/layout",
    siteId,
  );
  const place = (code: string) =>
    layout.places.find((p) => p.code === code)!.id!;
  const sku = "REG-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const productId = await api.create("products", {
    sku,
    name: "Peça regional " + suffix,
    uom: "UN",
    massG: 1000,
    widthMm: 100,
    heightMm: 100,
    depthMm: 100,
    costCents: 200,
    safety: 0,
    leadDays: 1,
    packaging: "Caixa",
    temperature: "AMBIENT",
    maxStackG: 2000,
    perishable: false,
  });
  await api.create("inventory/receipts", {
    siteId,
    locationId: place("R1-N1"),
    productId,
    lot: sku,
    quantity: 2,
    reason,
    quarantine: false,
  });
  const orderId = await api.create("orders", {
    customerId,
    siteId,
    mode: "DOMESTIC",
    promisedOn: day,
    priority: 2,
    terms: reason,
    partial: false,
    lines: [{ productId, quantity: 2 }],
  });
  await api.create("orders/" + orderId + "/confirm", { version: 1, reason });
  const picking = "warehouse/picking",
    packages = "warehouse/packages",
    docks = "warehouse/docks";
  const source = (
    await read<Row<"PickSource">[]>(api, picking + "/sources", siteId)
  ).find((s) => s.orderId === orderId)!;
  const job = await api.post(picking, {
    siteId,
    layoutRevision: layout.floor.revision,
    staging: place("ST-01"),
    movements: [source.movementId],
    maxMassG: 8000,
    maxVolumeMm3: 8000000,
    reason,
  });
  expect(job.status(), await job.text()).toBe(202);
  const { id, inputHash } = (await job.json()) as Row<"PickJob">;
  const wave = picking + "/" + id;
  await expect
    .poll(
      async () => (await read<Row<"PickDetail">>(api, wave, siteId)).job.state,
      { timeout: 23000 },
    )
    .toBe("SUCCEEDED");
  await api.create(wave + "/start", { siteId, inputHash, reason });
  const task = (
    await read<Row<"PickStep">[]>(api, wave + "/tasks", siteId)
  )[0]!;
  await api.create(wave + "/tasks/" + task.id, {
    siteId,
    sku,
    lot: task.lot,
    quantity: 2,
    version: task.version,
    stockVersion: task.stockVersion,
    reason,
  });
  const remaining = (
    await read<Row<"PackSource">[]>(api, packages + "/sources", siteId)
  ).find((s) => s.taskId === task.id)!;
  const unit = await api.create(packages, {
    siteId,
    kind: "BOX",
    widthMm: 200,
    depthMm: 200,
    heightMm: 100,
    tareG: 500,
    maxGrossG: 3000,
    maxStackG: 3000,
    orientation: "UPRIGHT",
    fragile: false,
    items: [{ taskId: task.id, version: remaining.version, quantity: 2 }],
    reason,
  });
  const label = await read<Row<"PackageDetail">>(
    api,
    packages + "/" + unit,
    siteId,
  );
  const order = (
    await read<Row<"DockOrder">[]>(api, docks + "/orders", siteId)
  ).find((r) => r.orderId === orderId)!;
  const slotId = await api.create(docks + "/slots", {
    siteId,
    dockId: place("D-01"),
    startsAt: day + "T13:00:00Z",
    endsAt: day + "T14:00:00Z",
    maxGrossG: 9000,
    maxVolumeMm3: 8000000,
    reason,
  });
  const visitId = await api.create(docks + "/visits", {
    siteId,
    slotId,
    slotVersion: 1,
    orderId,
    orderVersion: order.orderVersion,
    reason,
  });
  await api.create(docks + "/visits/" + visitId + "/verify", {
    siteId,
    version: 1,
    code: label.code,
    reason,
  });
  const visit = (
    await read<Row<"LoadCandidate">[]>(api, loads + "/candidates", siteId)
  ).find((v) => v.visitId === visitId)!;
  expect(visit.grossG).toBe(2500);
  const resource = async (kind: string, code: string) => {
    const r = await api.get(
      "transport/fleet?siteId=" + siteId + "&kind=" + kind,
    );
    expect(r.status()).toBe(200);
    return ((await r.json()) as Row<"FleetResource">[]).find(
      (f) => f.code === code + "-" + suffix,
    )!;
  };
  const van = await resource("VEHICLE", "VEH"),
    driver = await resource("DRIVER", "DRV");
  const shiftId = await api.create(
    "transport/fleet/" + driver.id + "/calendar",
    {
      siteId,
      version: driver.version,
      kind: "SHIFT",
      startsAt: day + "T12:30:00Z",
      endsAt: day + "T19:00:00Z",
      reason,
    },
  );
  return {
    siteId,
    day,
    sku,
    code: van.code,
    driver: driver.code,
    pair: {
      depotId: siteId,
      vehicleId: van.id,
      vehicleVersion: van.version,
      driverId: driver.id,
      driverVersion: driver.version + 1,
      shiftId,
      returnToDepot: true,
    },
    delivery: {
      depotId: siteId,
      visitId,
      version: visit.version,
      deliveryDay: day,
      loadingS: 120,
      unloadingS: 300,
    },
  };
}
type Origin = Awaited<ReturnType<typeof prepare>>;
const input = () => JSON.parse(readFileSync(save, "utf8")) as [Origin, Origin];
if (
  process.env.ATLAS_DEPOT_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_depots_")
) {
  test("TMS-03 regional | preparar pedidos e docas em duas bases", async ({
    page,
    request,
  }) => {
    test.setTimeout(100000);
    const api = client(request, await login(page));
    const sites = await api.sites();
    const customers = (await (
      await api.get("customers")
    ).json()) as Row<"Partner">[];
    const customer = customers.find((c) => c.code === "DEST-01")!.id;
    const next = new Date();
    next.setUTCHours(13, 0, 0, 0);
    do {
      next.setUTCDate(next.getUTCDate() + 1);
    } while ([0, 6].includes(next.getUTCDay()));
    const day = next.toISOString().slice(0, 10);
    const data = [];
    for (const [name, suffix] of [
      ["FAB-01", "01"],
      ["CD-01", "13"],
    ] as const)
      data.push(
        await prepare(
          api,
          sites.find((s) => s.code === name)!.id,
          customer,
          day,
          suffix,
        ),
      );
    writeFileSync(save, JSON.stringify(data));
    console.log(
      "TMS-03 FAB-01 e CD-01 com pedidos, reservas, coletas, lacres, docas e turnos independentes.",
    );
  });

  test("TMS-03 regional | autorização, alternativas e aprovação por origem", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(110000);
    const api = client(request, await login(page));
    const [a, b] = input();
    const command = {
      siteId: a.siteId,
      pairs: [a.pair, b.pair],
      deliveries: [a.delivery, b.delivery],
      closed: [],
      timeLimitMs: 1000,
      reason,
    };
    const submit = async (change: object) =>
      (await api.post(routes, { ...command, ...change })).status();
    expect(await submit({ deliveries: [a.delivery] })).toBe(422);
    expect(
      await submit({
        pairs: [
          { ...a.pair, driverId: b.pair.driverId },
          { ...b.pair, driverId: a.pair.driverId },
        ],
      }),
    ).toBe(409);
    expect(
      await submit({
        deliveries: [
          { ...a.delivery, depotId: b.siteId },
          { ...b.delivery, depotId: a.siteId },
        ],
      }),
    ).toBe(409);
    expect(await submit({ network: "CAMPUS" })).toBe(422);
    const unavailable = crypto.randomUUID();
    expect(
      await submit({
        pairs: [a.pair, { ...b.pair, depotId: unavailable }],
        deliveries: [a.delivery, { ...b.delivery, depotId: unavailable }],
      }),
    ).toBe(404);
    const pair = { ...a.pair, depotId: undefined };
    const delivery = { ...a.delivery, depotId: undefined };
    const old = { ...command, pairs: [pair], deliveries: [delivery] };
    const key = crypto.randomUUID();
    const single = await api.create(routes, old, key);
    expect(await api.create(routes, old, key)).toBe(single);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(a.siteId);
    await click("Rotas");
    await page.getByLabel("Incluir CD-01").check();
    for (const origin of [a, b]) {
      await page
        .getByLabel("Planejar visita " + origin.delivery.visitId)
        .check();
      await page
        .getByLabel("Veículo da rota")
        .selectOption(origin.pair.vehicleId);
      const driver = page.getByLabel("Motorista da rota");
      await expect(
        driver.locator(
          'option[value="' + (origin === a ? b : a).pair.driverId + '"]',
        ),
      ).toHaveCount(0);
      await driver.selectOption(origin.pair.driverId);
      await page.getByLabel("Turno da rota").selectOption(origin.pair.shiftId);
      await click("Incluir dupla");
      if (origin === a)
        await expect(
          page.getByRole("button", { name: "Calcular rotas" }),
        ).toBeDisabled();
    }
    await page.getByLabel("Data local de entrega").fill(a.day);
    await page.getByLabel("Limite de busca (s)").fill("1");
    await page.getByLabel("Motivo da proposta").fill(reason);
    const response = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/" + routes),
    );
    await click("Calcular rotas");
    const posted = await response;
    expect(posted.status(), await posted.text()).toBe(200);
    const runId = (await posted.json()).id as string;
    const path = routes + "/" + runId;
    const detail = (site: string) => read<Row<"RouteDetail">>(api, path, site);
    await expect
      .poll(async () => (await detail(a.siteId)).run.state, { timeout: 25000 })
      .toBe("SUCCEEDED");
    const data = await detail(a.siteId);
    expect((await detail(b.siteId)).result).toEqual(data.result);
    const table = page.getByRole("region", { name: "Propostas de rota" });
    await expect(table.getByLabel("Execução de rota")).toHaveValue(runId);
    const selector = table.getByRole("combobox", {
      name: "Trajeto",
      exact: true,
    });
    await expect(selector.locator("option")).toHaveCount(2);
    await selector.selectOption({ label: "VEH-01 · DRV-01 · FAB-01" });
    await expect(table).toContainText("53,2 km");
    await selector.selectOption({ label: "VEH-13 · DRV-13 · CD-01" });
    await expect(table).toContainText("Selecione CD-01");
    await expect(table).toContainText("60,8 km");
    await expect(table.getByTestId("route-map").locator("canvas")).toBeVisible({
      timeout: 18000,
    });
    await table.screenshot({ path: "../../.local/depots.png" });
    const regional = await browser.newPage();
    const auditor = client(request, await login(regional, "multi.demo"));
    const accounts = (await (
      await api.get("permissions")
    ).json()) as Row<"Account">[];
    const user = accounts.find((u) => u.displayName === "multi.demo")!;
    await api.create("permissions/" + user.subject, {
      version: user.version,
      role: "AUDITOR",
      enabled: true,
      sites: [a.siteId],
      reason,
    });
    const history = await read<Row<"RouteRun">[]>(auditor, routes, a.siteId);
    expect(history.some((r) => r.id === single)).toBe(true);
    expect(history.some((r) => r.id === runId)).toBe(false);
    expect((await auditor.get(path + "?siteId=" + a.siteId)).status()).toBe(
      404,
    );
    expect((await auditor.get(path + "?siteId=" + b.siteId)).status()).toBe(
      404,
    );
    expect((await auditor.post(routes, command)).status()).toBe(403);
    await regional.close();
    const plan = data.result.solution!;
    const approvals = [];
    for (const origin of [a, b]) {
      const { siteId, pair, delivery } = origin;
      const code = origin === a ? "FAB-01" : "CD-01";
      const shipment = data.input.problem!.shipments!.find(
        (s) => s.id === delivery.visitId,
      )!;
      expect(shipment.eligibleVehicles).toEqual([origin.code]);
      for (const option of [plan.baseline!, plan.solver!]) {
        expect(option.unassigned).toEqual([]);
        expect(option.trips).toHaveLength(2);
        const t = option.trips!.find((t) => t.vehicleId === origin.code)!;
        expect(t.driverId).toBe(origin.driver);
        expect(t.visits).toMatchObject([
          {
            site: code,
            kind: "PICKUP",
            shipmentId: delivery.visitId,
            loadG: 2500,
          },
          {
            site: "DEST-01",
            kind: "DROPOFF",
            shipmentId: delivery.visitId,
            loadG: 0,
          },
        ]);
        expect(t.meters).toBe(origin === a ? 53200 : 60800);
      }
      const loadId = await api.create(loads, {
        siteId,
        vehicleId: pair.vehicleId,
        vehicleVersion: pair.vehicleVersion,
        visitIds: [delivery.visitId],
        reason,
      });
      const action = { siteId, version: 1, reason };
      const pack = loads + "/" + loadId + "/packing";
      const cargoId = await api.create(pack, {
        ...action,
        destinations: ["DEST-01"],
      });
      await expect
        .poll(
          async () =>
            (await read<Row<"CargoDetail">>(api, pack + "/" + cargoId, siteId))
              .run.state,
          { timeout: 23000 },
        )
        .toBe("SUCCEEDED");
      const trip = await api.create(trips, {
        siteId,
        loadId,
        cargoId,
        runId,
        alternative: "OR_TOOLS",
        reason,
      });
      await api.create(trips + "/" + trip + "/approve", action);
      approvals.push({ siteId, trip });
    }
    writeFileSync(savedTrips, JSON.stringify({ runId, approvals }));
    console.log(
      "TMS-03",
      runId,
      "duas origens, duas alternativas sem omissões, viagens aprovadas. Consulta parcial 404 e histórico filtrado.",
    );
  });
  test("TMS-03 reinício regional | propostas e aprovações preservadas", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page, "transporte.demo"));
    const { runId, approvals } = JSON.parse(
      readFileSync(savedTrips, "utf8"),
    ) as { runId: string; approvals: { siteId: string; trip: string }[] };
    expect(approvals).toHaveLength(2);
    for (const { siteId, trip } of approvals) {
      const history = await read<Row<"RouteRun">[]>(api, routes, siteId);
      expect(history.find((r) => r.id === runId)).toMatchObject({
        siteId,
        state: "SUCCEEDED",
      });
      const data = await read<Row<"TripDetail">>(
        api,
        trips + "/" + trip,
        siteId,
      );
      expect(data.trip).toMatchObject({ siteId, runId, state: "APPROVED" });
    }
  });
}
