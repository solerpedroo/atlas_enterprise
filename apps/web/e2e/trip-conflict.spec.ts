import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
const reason = "Verificar exclusividade do motorista entre dois veículos";
if (
  process.env.ATLAS_TRIP_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Viagem KIT concorrente | dois veículos, um motorista, pedidos distintos", async ({
    page,
    request,
  }) => {
    test.setTimeout(100000);
    const api = client(request, await login(page));
    const { orders } = JSON.parse(
      readFileSync("../../.local/production-kit.json", "utf8"),
    ) as { orders: { id: string; quantity: number }[] };
    const orderId = orders.find((o) => o.quantity === 8)!.id;
    const {
      state: { siteId, visit },
      before: { queue },
    } = JSON.parse(readFileSync("../../.local/warehouse-kit.json", "utf8")) as {
      state: { siteId: string; visit: string };
      before: { queue: [{ endsAt: string }] };
    };
    const q = "?siteId=" + siteId;
    const read = async <T>(url: string) => {
      const response = await api.get(url + q);
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()) as T;
    };
    const layout = await read<Row<"WarehouseLayout">>("warehouse/layout");
    const place = (code: string) =>
      layout.places.find((p) => p.code === code)!.id!;
    const picking = "warehouse/picking",
      packs = "warehouse/packages",
      docks = "warehouse/docks";
    const sources = await read<Row<"PickSource">[]>(picking + "/sources");
    const source = sources.find((s) => s.orderId === orderId)!;
    expect(source.quantity).toBe(8);
    const plan = await api.post(picking, {
      siteId,
      layoutRevision: layout.floor!.revision,
      staging: place("ST-01"),
      movements: [source.movementId],
      maxMassG: 8000,
      maxVolumeMm3: 8000000,
      reason,
    });
    expect(plan.status(), await plan.text()).toBe(202);
    const { id, inputHash } = (await plan.json()) as Row<"PickJob">;
    const wave = picking + "/" + id;
    await expect
      .poll(async () => (await read<Row<"PickDetail">>(wave)).job.state, {
        timeout: 15000,
      })
      .toBe("SUCCEEDED");
    await api.create(wave + "/start", { siteId, inputHash, reason });
    const task = (await read<Row<"PickStep">[]>(wave + "/tasks"))[0]!;
    await api.create(wave + "/tasks/" + task.id, {
      siteId,
      sku: task.sku,
      lot: task.lot,
      quantity: 8,
      version: task.version,
      stockVersion: task.stockVersion,
      reason,
    });
    const labels: string[] = [];
    for (let i = 0; i < 2; i++) {
      const item = (await read<Row<"PackSource">[]>(packs + "/sources")).find(
        (s) => s.taskId === task.id,
      )!;
      const box = await api.create(packs, {
        siteId,
        kind: "BOX",
        widthMm: 300,
        depthMm: 200,
        heightMm: 100,
        tareG: 500,
        maxGrossG: 4500,
        maxStackG: 3000,
        orientation: "UPRIGHT",
        fragile: false,
        items: [{ taskId: task.id, version: item.version, quantity: 4 }],
        reason,
      });
      labels.push((await read<Row<"PackageDetail">>(packs + "/" + box)).code);
    }
    const order = (await read<Row<"DockOrder">[]>(docks + "/orders")).find(
      (o) => o.orderId === orderId,
    )!;
    const startsAt = queue[0].endsAt,
      endsAt = new Date(Date.parse(startsAt) + 3300000).toISOString();
    const slotId = await api.create(docks + "/slots", {
      siteId,
      dockId: place("D-01"),
      startsAt,
      endsAt,
      maxGrossG: 9000,
      maxVolumeMm3: 12000000,
      reason,
    });
    const second = await api.create(docks + "/visits", {
      siteId,
      slotId,
      slotVersion: 1,
      orderId,
      orderVersion: order.orderVersion,
      reason,
    });
    for (const [i, code] of labels.entries())
      await api.create(docks + "/visits/" + second + "/verify", {
        siteId,
        version: i + 1,
        code,
        reason,
      });
    const fleet = "transport/fleet",
      routes = "transport/routes",
      loads = "transport/loads",
      trips = "transport/trips";
    const resources = async (kind: string) =>
      (await (
        await api.get(fleet + q + "&kind=" + kind)
      ).json()) as Row<"FleetResource">[];
    const driver = (await resources("DRIVER")).find(
      (d) => d.code === "DRV-01",
    )!;
    const shift = (
      await read<Row<"CalendarEntry">[]>(fleet + "/" + driver.id + "/calendar")
    ).find(
      (s) =>
        s.kind === "SHIFT" &&
        !s.cancelled &&
        Date.parse(s.startsAt) < Date.parse(startsAt) &&
        Date.parse(s.endsAt) > Date.parse(endsAt),
    )!;
    const vans = await resources("VEHICLE");
    const candidates = await read<Row<"LoadCandidate">[]>(
      loads + "/candidates",
    );
    const ready = async (vehicle: string, visitId: string) => {
      const van = vans.find((v) => v.code === vehicle)!;
      const pair = {
        vehicleId: van.id,
        vehicleVersion: van.version,
        driverId: driver.id,
        driverVersion: driver.version,
        shiftId: shift.id,
        returnToDepot: true,
      };
      const version = candidates.find((c) => c.visitId === visitId)!.version;
      const runId = await api.create(routes, {
        siteId,
        pairs: [pair],
        deliveries: [
          {
            visitId,
            version,
            deliveryDay: startsAt.slice(0, 10),
            loadingS: 120,
            unloadingS: 300,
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
        vehicleId: van.id,
        vehicleVersion: van.version,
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
      return (await read<Row<"TripDetail">>(trips + "/" + id))
        .trip as Row<"TripSummary">;
    };
    const pair = await Promise.all([
      ready("VEH-01", visit),
      ready("VAN-KIT", second),
    ]);
    expect(pair[0].vehicleId).not.toBe(pair[1].vehicleId);
    expect(pair[0].driverId).toBe(pair[1].driverId);
    expect(Date.parse(pair[0].endsAt)).toBeGreaterThan(
      Date.parse(pair[1].startsAt),
    );
    expect(Date.parse(pair[1].endsAt)).toBeGreaterThan(
      Date.parse(pair[0].startsAt),
    );
    const decision = { siteId, version: 1, reason };
    const outcomes = await Promise.all(
      pair.map((t) => api.post(trips + "/" + t.id + "/approve", decision)),
    );
    expect(outcomes.map((r) => r.status()).sort()).toEqual([200, 409]);
    const actual = await Promise.all(
      pair.map((t) => read<Row<"TripDetail">>(trips + "/" + t.id)),
    );
    expect(actual.map((t) => t.trip.state).sort()).toEqual([
      "APPROVED",
      "PLANNED",
    ]);
    console.log(
      "TMS-05 KIT-A",
      pair[0].id,
      pair[1].id,
      "12 e 8 kits, veículos distintos e mesmo motorista, janelas sobrepostas, aprovações 200/409.",
    );
  });
}
