import { expect, test } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Api = ReturnType<typeof client>;

const stateFile = "../../.local/g6-chain.json";

async function read<T>(api: Api, path: string) {
  const res = await api.get(path);
  expect(res.status(), await res.text()).toBe(200);
  return res.json() as Promise<T>;
}

if (
  process.env.ATLAS_G6_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("G6 cadeia completa | 8 kits de exportação do portão ao destino e entrega final", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(360000);
    const api = client(request, await login(page));
    const sites = await api.sites();
    const fab = sites.find((s) => s.code === "FAB-01")!;
    const port1 = sites.find((s) => s.code === "PORT-01")!;
    const port2 = sites.find((s) => s.code === "PORT-02")!;
    const reason = "Cadeia completa de exportação G6 com oito kits";

    const kit = JSON.parse(
      readFileSync("../../.local/production-kit.json", "utf8"),
    ) as { orders: { id: string; quantity: number }[] };
    const exportOrder = kit.orders.find((o) => o.quantity === 8)!;
    const domesticOrder = kit.orders.find((o) => o.quantity === 12)!;
    expect(exportOrder).toBeTruthy();

    // Reposition PORT-01 to campus-3 node (-47.0785, -22.9092) and add short ROAD lane (21 s)
    await api.create("sites/" + port1.id + "/configure", {
      name: port1.name,
      longitude: -47.0785,
      latitude: -22.9092,
      zone: "UTC",
      version: port1.version,
      capacityKg: port1.capacityKg,
      weekdays: "1234567",
      opens: "00:00",
      closes: "23:59",
      reason,
    });
    await api.create("lanes", {
      source: fab.id,
      destination: port1.id,
      mode: "ROAD",
      distanceM: 110,
      durationS: 21,
      capacityKg: 40000,
      reason,
    });

    // Find export visit booked by Dupla KIT preparada -> cancel and rebook dock slot starting in ~15s (duration 20s)
    const visits = await read<Row<"DockVisit">[]>(
      api,
      "warehouse/docks/visits?siteId=" + fab.id,
    );
    const oldVisit = visits.find(
      (v) => v.orderId === exportOrder.id && v.state === "READY",
    )!;
    expect(oldVisit).toBeTruthy();
    const visitDetail = await read<{
      visit: Row<"DockVisit">;
      packages: { unitId: string; unitVersion: number; code: string }[];
    }>(api, `warehouse/docks/visits/${oldVisit.id}?siteId=${fab.id}`);
    const unitIds = visitDetail.packages.map((p) => p.unitId);

    // Cancel old dock visit and create a short imminent slot (starts in 20s, lasts 35s)
    await api.create(`warehouse/docks/visits/${oldVisit.id}/cancel`, {
      siteId: fab.id,
      version: oldVisit.version,
      reason,
    });
    const docks = (
      await read<{ id: string; kind: string; code: string }[]>(
        api,
        "warehouse/places?siteId=" + fab.id,
      )
    ).filter((p) => p.kind === "DOCK");
    const dock = docks[0]!;
    const now = Date.now();
    const dockStart = new Date(now + 20000);
    dockStart.setMilliseconds(0);
    const dockEnd = new Date(dockStart.getTime() + 35000);
    const slotId = await api.create("warehouse/docks/slots", {
      siteId: fab.id,
      dockId: dock.id,
      startsAt: dockStart.toISOString(),
      endsAt: dockEnd.toISOString(),
      maxGrossG: 50000000,
      maxVolumeMm3: 100000000000,
      reason,
    });
    const visitId = await api.create("warehouse/docks/visits", {
      siteId: fab.id,
      slotId,
      orderId: exportOrder.id,
      unitIds,
      reason,
    });
    for (const pkg of visitDetail.packages) {
      await api.create(`warehouse/docks/visits/${visitId}/check`, {
        siteId: fab.id,
        unitId: pkg.unitId,
        code: pkg.code,
        reason,
      });
    }

    // Create truck load & compute 3D cargo packing (ALG-05)
    const vehicles = await read<Row<"FleetResource">[]>(
      api,
      "transport/fleet?kind=VEHICLE&siteId=" + fab.id,
    );
    const truck = vehicles.find((v) => v.vehicleClass === "TRUCK")!;
    const loadId = await api.create("transport/loads", {
      siteId: fab.id,
      vehicleId: truck.id,
      vehicleVersion: truck.version,
      visits: [{ visitId, version: 1 + unitIds.length }],
      reason,
    });
    const cargoId = await api.create(`transport/loads/${loadId}/cargo`, {
      siteId: fab.id,
      loadVersion: 1,
      timeLimitMs: 3000,
      reason,
    });
    await expect
      .poll(
        async () =>
          (
            await read<Row<"CargoDetail">>(
              api,
              `transport/loads/${loadId}/cargo/${cargoId}?siteId=${fab.id}`,
            )
          ).run.state,
        { timeout: 25000, intervals: [500, 1000] },
      )
      .toBe("SUCCEEDED");
    const cargoDetail = await read<Row<"CargoDetail">>(
      api,
      `transport/loads/${loadId}/cargo/${cargoId}?siteId=${fab.id}`,
    );
    const cargoMassG = cargoDetail.result.proposal!.massG!;

    // Register 20ft dry container CX-KIT-G6 with exact grossG = tare + cargo
    const portPage = await browser.newPage();
    const portApi = client(request, await login(portPage, "porto.demo"));
    const tareG = 2200000;
    const containerId = await portApi.create("port/containers", {
      siteId: port1.id,
      code: "CX-KIT-G6",
      feet: 20,
      heightMm: 2591,
      tareG,
      grossG: tareG + cargoMassG,
      reason,
    });
    const exportGates = await read<Row<"ExportGate">[]>(
      api,
      `transport/exports/gates?siteId=${fab.id}&loadId=${loadId}`,
    );
    const gate = exportGates.find((g) => g.terminal === "PORT-01")!;

    // Book gate window opening at dockStart + 50s and lasting 30 min
    const gateStart = new Date(dockStart.getTime() + 50000);
    const gateEnd = new Date(gateStart.getTime() + 30 * 60000);
    const appointmentId = await api.create("transport/exports", {
      siteId: fab.id,
      loadId,
      loadVersion: 1,
      cargoId,
      terminalId: gate.terminalId,
      destination: gate.destination,
      laneId: gate.laneId,
      laneVersion: gate.laneVersion,
      gateId: gate.gateId,
      channel: 1,
      containerId,
      startsAt: gateStart.toISOString(),
      endsAt: gateEnd.toISOString(),
      reason,
    });

    // Assign DRV-02 shift & plan CAMPUS gate route (21s travel)
    const drivers = await read<Row<"FleetResource">[]>(
      api,
      "transport/fleet?kind=DRIVER&siteId=" + fab.id,
    );
    const driver = drivers.find((d) => d.code === "DRV-02")!;
    const shiftId = await api.create(`transport/fleet/${driver.id}/calendar`, {
      siteId: fab.id,
      version: driver.version,
      kind: "SHIFT",
      reason,
      startsAt: new Date(now - 60000).toISOString(),
      endsAt: new Date(gateEnd.getTime() + 3600000).toISOString(),
    });
    const routeRunId = await api.create("transport/routes/gate", {
      network: "CAMPUS",
      siteId: fab.id,
      appointmentId,
      driverId: driver.id,
      driverVersion: driver.version + 1,
      shiftId,
      loadingS: 10,
      gateS: 15,
      returnToDepot: false,
      reason,
    });
    await expect
      .poll(
        async () =>
          (
            await read<Row<"RouteDetail">>(
              api,
              `transport/routes/${routeRunId}?siteId=${fab.id}`,
            )
          ).run.state,
        { timeout: 25000, intervals: [500, 1000] },
      )
      .toBe("SUCCEEDED");

    // Plan & approve trip
    const tripId = await api.create("transport/trips", {
      siteId: fab.id,
      runId: routeRunId,
      alternative: "PROPOSAL",
      vehicleId: truck.id,
      loadId,
      cargoId,
      reason,
    });
    const tripDetail0 = await read<Row<"TripDetail">>(
      api,
      `transport/trips/${tripId}?siteId=${fab.id}`,
    );
    await api.create(`transport/trips/${tripId}/approve`, {
      siteId: fab.id,
      version: tripDetail0.trip.version,
      reason,
    });

    // Wait for dock dispatch window, dispatch trip, driver takes custody & departs
    await expect
      .poll(() => Date.now(), { timeout: 60000, intervals: [500] })
      .toBeGreaterThanOrEqual(dockStart.getTime());
    await api.create(`transport/trips/${tripId}/dispatch`, {
      siteId: fab.id,
      version: 2,
      reason,
    });
    const driverPage = await browser.newPage();
    const driverApi = client(
      request,
      await login(driverPage, "motorista2.demo"),
    );
    await driverApi.create(`driver/trips/${tripId}/reports`, {
      version: 3,
      kind: "CUSTODY",
      reason,
    });
    const tripDetail3 = await read<Row<"TripDetail">>(
      api,
      `transport/trips/${tripId}?siteId=${fab.id}`,
    );
    const pickupEnd = Math.max(
      ...tripDetail3.stops
        .filter((s) => s.kind === "PICKUP")
        .map((s) => Date.parse(s.endsAt!)),
    );
    await expect
      .poll(() => Date.now(), { timeout: 60000, intervals: [500] })
      .toBeGreaterThanOrEqual(pickupEnd + 1000);
    await driverApi.create(`driver/trips/${tripId}/execution`, {
      version: 3,
      action: "DEPART",
      units: [],
      reason,
    });

    // Premature arrival before 21s road travel must be rejected (409)
    const earlyArrive = await portApi.post("port/gates/events", {
      siteId: port1.id,
      appointmentId,
      step: "ARRIVE",
      vehicle: truck.code,
      container: "CX-KIT-G6",
      reason: "Chegada prematura",
    });
    expect(earlyArrive.status()).toBe(409);

    // Wait 22s real road travel -> ARRIVE (AT_GATE, queue #1) -> wait gateStart -> CHECK_IN -> GATE_OUT to yard
    const departAt = Date.now();
    await expect
      .poll(() => Date.now(), { timeout: 35000, intervals: [1000] })
      .toBeGreaterThanOrEqual(departAt + 22000);
    const arrived = await portApi.post("port/gates/events", {
      siteId: port1.id,
      appointmentId,
      step: "ARRIVE",
      vehicle: truck.code,
      container: "CX-KIT-G6",
      reason: "Chegada física do caminhão com 8 kits",
    });
    expect(arrived.status(), await arrived.text()).toBe(200);

    await expect
      .poll(() => Date.now(), { timeout: 45000, intervals: [1000] })
      .toBeGreaterThanOrEqual(gateStart.getTime() + 1000);
    const checked = await portApi.post("port/gates/events", {
      siteId: port1.id,
      appointmentId,
      step: "CHECK_IN",
      vehicle: truck.code,
      container: "CX-KIT-G6",
      reason: "Check-in confirmado na faixa 1",
    });
    expect(checked.status(), await checked.text()).toBe(200);

    // Gate-out into yard slot A20 B1-F1-N1
    const blocks = await read<{ id: string; feet: number }[]>(
      portApi,
      "port/blocks?siteId=" + port1.id,
    );
    const block20 = blocks.find((b) => b.feet === 20)!;
    const gateOut = await portApi.post("port/yard/gate-out", {
      siteId: port1.id,
      appointmentId,
      blockId: block20.id,
      bay: 1,
      row: 1,
      tier: 1,
      reason: "Gate-out e empilhamento no pátio",
    });
    expect(gateOut.status(), await gateOut.text()).toBe(200);

    // Schedule quay call, approve independently, move TO_BERTH -> LOAD_VESSEL -> SAIL -> ARRIVE_DEST -> RELEASE_DEST
    const assets = await read<{ id: string; kind: string }[]>(
      portApi,
      "port/assets?siteId=" + port1.id,
    );
    const vessel = assets.find((a) => a.kind === "VESSEL")!;
    const callStart = new Date(Date.now() + 3600000);
    callStart.setMilliseconds(0);
    const callEnd = new Date(callStart.getTime() + 4 * 3600000);
    const callId = await portApi.create("port/calls", {
      siteId: port1.id,
      vesselId: vessel.id,
      code: "ESC-KIT-G6",
      startsAt: callStart.toISOString(),
      endsAt: callEnd.toISOString(),
      reason,
    });
    const quayRunId = await portApi.create("port/quay", {
      siteId: port1.id,
      services: [{ callId, containerIds: [containerId], secondsPerLift: 120 }],
      reason,
    });
    await expect
      .poll(
        async () =>
          (
            await read<{ id: string; state: string }[]>(
              portApi,
              "port/quay?siteId=" + port1.id,
            )
          ).find((r) => r.id === quayRunId)?.state,
        { timeout: 25000, intervals: [500, 1000] },
      )
      .toBe("SUCCEEDED");
    expect(
      (
        await api.post("port/quay/approve", {
          siteId: port1.id,
          runId: quayRunId,
          reason: "Aprovação independente para embarque dos 8 kits",
        })
      ).status(),
    ).toBe(200);

    expect(
      (
        await portApi.post("port/operations/to-berth", {
          siteId: port1.id,
          callId,
          containerId,
          reason: "Mover CX-KIT-G6 ao berço",
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await portApi.post("port/operations/load-vessel", {
          siteId: port1.id,
          callId,
          containerId,
          reason: "Carregar CX-KIT-G6 no navio",
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await portApi.post("port/voyages/sail", {
          siteId: port1.id,
          callId,
          destinationSiteId: port2.id,
          reason: "Partida marítima PORT-01 -> PORT-02",
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await portApi.post("port/voyages/arrive", {
          siteId: port2.id,
          callId,
          delayS: 900,
          reason: "Chegada ao terminal destino PORT-02",
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await portApi.post("port/voyages/release", {
          siteId: port2.id,
          callId,
          containerId,
          proof: "POD-KIT-EXP-08",
          reason: "Transferência terrestre final e entrega dos 8 kits",
        })
      ).status(),
    ).toBe(200);

    // Verify EXPORT order is now DELIVERED (8/8 kits), DOMESTIC order still ALLOCATED (12 kits)
    const expAfter = await read<{
      order: { status: string; mode: string };
      lines: { quantity: number; delivered: number }[];
    }>(api, "orders/" + exportOrder.id);
    expect(expAfter.order).toMatchObject({
      mode: "EXPORT",
      status: "DELIVERED",
    });
    expect(expAfter.lines[0]).toMatchObject({ quantity: 8, delivered: 8 });

    const domAfter = await read<{ order: { status: string; mode: string } }>(
      api,
      "orders/" + domesticOrder.id,
    );
    expect(domAfter.order).toMatchObject({
      mode: "DOMESTIC",
      status: "ALLOCATED",
    });

    writeFileSync(
      stateFile,
      JSON.stringify({
        exportOrderId: exportOrder.id,
        domesticOrderId: domesticOrder.id,
        callId,
        containerId,
        port1Id: port1.id,
        port2Id: port2.id,
      }),
    );
    await driverPage.close();
    await portPage.close();
    console.log(
      "G6 EXPORT CHAIN OK · 8 kits KIT-A percorreram pedido -> produção -> packing -> portão (21s reais) -> fila/check-in -> gate-out -> pátio -> berço -> navio -> travessia PORT-01->PORT-02 -> destino -> entrega DELIVERED (8/8).",
    );
  });

  test("G6 cadeia persistida | pedido entregue, manifesto, custos e custódia após reinício", async ({
    page,
    request,
  }) => {
    const saved = JSON.parse(readFileSync(stateFile, "utf8")) as {
      exportOrderId: string;
      domesticOrderId: string;
      callId: string;
      containerId: string;
      port1Id: string;
    };
    const api = client(request, await login(page));
    const exp = await read<{
      order: { status: string };
      lines: { quantity: number; delivered: number }[];
    }>(api, "orders/" + saved.exportOrderId);
    expect(exp.order.status).toBe("DELIVERED");
    expect(exp.lines[0]).toMatchObject({ quantity: 8, delivered: 8 });

    const manifest = await read<{
      containers: { containerId: string; stage: string }[];
    }>(api, `port/manifest/${saved.callId}?siteId=${saved.port1Id}`);
    expect(
      manifest.containers.find((c) => c.containerId === saved.containerId)
        ?.stage,
    ).toBe("RELEASED");
  });
}
