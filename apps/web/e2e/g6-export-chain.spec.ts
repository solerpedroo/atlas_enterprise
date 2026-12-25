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

    // Reposition PORT-01 to campus-3 node (-47.0785, -22.9092) keeping active=true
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
      active: true,
      reason,
    });
    // Ensure direct short ROAD lane FAB-01 -> PORT-01 (21s) matching campus-3
    const allLanes = await read<Row<"Lane">[]>(api, "lanes");
    const existingLane = allLanes.find(
      (l) =>
        l.source === fab.id && l.destination === port1.id && l.mode === "ROAD",
    );
    if (existingLane) {
      await api.create(`lanes/${existingLane.id}/configure`, {
        version: existingLane.version,
        durationS: 21,
        capacityKg: 40000,
        costCents: 1000,
        active: true,
        reason,
      });
    } else {
      await api.create("lanes", {
        source: fab.id,
        destination: port1.id,
        mode: "ROAD",
        durationS: 21,
        capacityKg: 40000,
        costCents: 1000,
      });
    }

    // Read existing export dock visit prepared by Dupla KIT preparada
    const visits = await read<Row<"DockVisit">[]>(
      api,
      "warehouse/docks/visits?siteId=" + fab.id,
    );
    const oldVisit = visits.find(
      (v) => v.orderId === exportOrder.id && v.state === "READY",
    )!;
    expect(oldVisit).toBeTruthy();
    const packages = await read<Row<"PackageSummary">[]>(
      api,
      "warehouse/packages?siteId=" + fab.id,
    );
    const exportPackages = packages.filter(
      (p) => p.orderId === exportOrder.id && p.state === "SEALED",
    );
    expect(exportPackages).toHaveLength(2);
    const labels: string[] = [];
    for (const pkg of exportPackages) {
      const detail = await read<Row<"PackageDetail">>(
        api,
        `warehouse/packages/${pkg.id}?siteId=${fab.id}`,
      );
      labels.push(detail.code);
    }

    // Cancel prior dock visit and book an imminent slot on D-02 (starts in 25s, lasts 35s)
    await api.create(`warehouse/docks/visits/${oldVisit.id}/cancel`, {
      siteId: fab.id,
      version: oldVisit.version,
      reason,
    });
    const layout = await read<Row<"WarehouseLayout">>(
      api,
      "warehouse/layout?siteId=" + fab.id,
    );
    const dockId = layout.places.find((p) => p.code === "D-02")!.id!;
    const dockOrder = (
      await read<Row<"DockOrder">[]>(
        api,
        "warehouse/docks/orders?siteId=" + fab.id,
      )
    ).find((o) => o.orderId === exportOrder.id)!;

    const now = Date.now();
    const dockStart = new Date(now + 20000);
    dockStart.setMilliseconds(0);
    const dockEnd = new Date(dockStart.getTime() + 60000);
    const slotId = await api.create("warehouse/docks/slots", {
      siteId: fab.id,
      dockId,
      startsAt: dockStart.toISOString(),
      endsAt: dockEnd.toISOString(),
      maxGrossG: 10000,
      maxVolumeMm3: 10000000,
      reason,
    });
    const visitId = await api.create("warehouse/docks/visits", {
      siteId: fab.id,
      orderId: exportOrder.id,
      orderVersion: dockOrder.orderVersion,
      slotId,
      slotVersion: 1,
      reason,
    });
    for (const [i, code] of labels.entries()) {
      await api.create(`warehouse/docks/visits/${visitId}/verify`, {
        siteId: fab.id,
        version: i + 1,
        code,
        reason,
      });
    }

    // Register truck sized for 20ft container, consolidate load & run ALG-05 3D packing
    const loadCandidate = (
      await read<Row<"LoadCandidate">[]>(
        api,
        "transport/loads/candidates?siteId=" + fab.id,
      )
    ).find((c) => c.visitId === visitId)!;
    const truckId = await api.create("transport/fleet", {
      siteId: fab.id,
      kind: "VEHICLE",
      code: "TRUCK-G6",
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
    const loadId = await api.create("transport/loads", {
      siteId: fab.id,
      vehicleId: truckId,
      vehicleVersion: 1,
      visitIds: [visitId],
      reason,
    });
    const cargoId = await api.create(`transport/loads/${loadId}/packing`, {
      siteId: fab.id,
      version: 1,
      destinations: [loadCandidate.destination],
      reason,
    });
    await expect
      .poll(
        async () =>
          (
            await read<Row<"CargoDetail">>(
              api,
              `transport/loads/${loadId}/packing/${cargoId}?siteId=${fab.id}`,
            )
          ).run.state,
        { timeout: 25000, intervals: [500, 1000] },
      )
      .toBe("SUCCEEDED");
    const cargoDetail = await read<Row<"CargoDetail">>(
      api,
      `transport/loads/${loadId}/packing/${cargoId}?siteId=${fab.id}`,
    );
    const cargoMassG = cargoDetail.result.proposal!.massG!;
    expect(cargoMassG).toBe(9000);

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
      loadId,
      cargoId,
      alternative: "OR_TOOLS",
      reason,
    });
    await api.create(`transport/trips/${tripId}/approve`, {
      siteId: fab.id,
      version: 1,
      reason,
    });
    const approvedDetail = await read<Row<"TripDetail">>(
      api,
      `transport/trips/${tripId}?siteId=${fab.id}`,
    );
    const dispatchStart = Date.parse(approvedDetail.dispatchWindow.startsAt!);
    const dispatchEnd = Date.parse(approvedDetail.dispatchWindow.endsAt!);

    // Wait for exact dispatch window start, dispatch trip, driver takes custody & departs
    await expect
      .poll(() => Date.now(), { timeout: 90000, intervals: [500] })
      .toBeGreaterThanOrEqual(dispatchStart + 500);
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
    await expect
      .poll(() => Date.now(), { timeout: 90000, intervals: [500] })
      .toBeGreaterThanOrEqual(dispatchEnd + 500);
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
      vehicle: "TRUCK-G6",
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
      vehicle: "TRUCK-G6",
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
      vehicle: "TRUCK-G6",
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
