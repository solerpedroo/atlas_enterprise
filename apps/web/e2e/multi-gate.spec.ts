import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Api = ReturnType<typeof client>;
const saved = "../../.local/dual-trip.json";
const exporting = process.env.ATLAS_EXPORT_GATE === "1";
const reason = exporting
  ? "Preparação de KIT-A para exportação"
  : "Conferência de duas entregas na mesma base";
const fleet = "transport/fleet",
  loads = "transport/loads",
  trips = "transport/trips",
  routes = "transport/routes";
const original = () =>
  JSON.parse(readFileSync("../../.local/warehouse-kit.json", "utf8")) as {
    state: { siteId: string; visit: string };
  };
function reader(api: Api, siteId: string) {
  return async <T>(url: string): Promise<T> => {
    const r = await api.get(url + "?siteId=" + siteId);
    expect(r.status(), await r.text()).toBe(200);
    return r.json();
  };
}
const warehouseLab =
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_");
const domesticPair =
  process.env.ATLAS_MULTI_GATE === "1" && warehouseLab && !exporting;
if ((exporting && warehouseLab) || domesticPair) {
  test("Dupla KIT preparada | vinte unidades, quatro volumes e duas docas", async ({
    page,
    request,
  }) => {
    test.setTimeout(80000);
    const api = client(request, await login(page));
    const {
      state: { siteId, visit },
    } = original();
    const read = reader(api, siteId);
    const { orders } = JSON.parse(
      readFileSync("../../.local/production-kit.json", "utf8"),
    ) as { orders: { id: string; quantity: number }[] };
    const orderId = orders.find((o) => o.quantity === 8)!.id;
    const layout = await read<Row<"WarehouseLayout">>("warehouse/layout");
    const staging = layout.places.find((p) => p.code === "ST-01")!.id;
    const path = "warehouse/picking";
    const source = (await read<Row<"PickSource">[]>(path + "/sources")).find(
      (s) => s.orderId === orderId,
    )!;
    expect(source).toMatchObject({
      sku: "KIT-A",
      quantity: 8,
      lot: "KIT-FINAL",
    });
    const result = await api.post(path, {
      siteId,
      layoutRevision: layout.floor.revision,
      staging,
      movements: [source.movementId],
      maxMassG: 8000,
      maxVolumeMm3: 8000000,
      reason,
    });
    expect(result.status(), await result.text()).toBe(202);
    const { id, inputHash } = (await result.json()) as Row<"PickJob">;
    const wave = path + "/" + id;
    await expect
      .poll(async () => (await read<Row<"PickDetail">>(wave)).job.state, {
        timeout: 20000,
      })
      .toBe("SUCCEEDED");
    await api.create(wave + "/start", { siteId, inputHash, reason });
    const task = (await read<Row<"PickStep">[]>(wave + "/tasks"))[0]!;
    expect(task.quantity).toBe(8);
    await api.create(wave + "/tasks/" + task.id, {
      siteId,
      sku: task.sku,
      lot: task.lot,
      quantity: 8,
      version: task.version,
      stockVersion: task.stockVersion,
      reason,
    });
    const packs = "warehouse/packages",
      docks = "warehouse/docks";
    const units: string[] = [];
    for (let i = 0; i < 2; i++) {
      const remaining = (
        await read<Row<"PackSource">[]>(packs + "/sources")
      ).find((r) => r.taskId === task.id)!;
      units.push(
        await api.create(packs, {
          siteId,
          kind: "BOX",
          widthMm: 200,
          depthMm: 200,
          heightMm: 100,
          tareG: 500,
          maxGrossG: 4500,
          maxStackG: 3000,
          orientation: "UPRIGHT",
          fragile: false,
          items: [{ taskId: task.id, version: remaining.version, quantity: 4 }],
          reason,
        }),
      );
    }
    const first = (
      await read<Row<"LoadCandidate">[]>(loads + "/candidates")
    ).find((r) => r.visitId === visit)!;
    expect(first).toMatchObject({
      grossG: 13000,
      priority: exporting ? 1 : 2,
      mode: "DOMESTIC",
    });
    const dockId = await api.create("warehouse/places", {
      siteId,
      code: "D-02",
      kind: "DOCK",
      area: "EXPEDICAO",
      xMm: 14000,
      zMm: 10000,
      yMm: 0,
      widthMm: 2000,
      heightMm: 5000,
      depthMm: 4000,
      revision: layout.floor.revision,
      reason,
    });
    const order = (await read<Row<"DockOrder">[]>(docks + "/orders")).find(
      (r) => r.orderId === orderId,
    )!;
    const slotId = await api.create(docks + "/slots", {
      siteId,
      dockId,
      startsAt: first.startsAt,
      endsAt: new Date(Date.parse(first.endsAt) - 60000).toISOString(),
      maxGrossG: 9000,
      maxVolumeMm3: 8000000,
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
    for (const [i, unit] of units.entries()) {
      const label = await read<Row<"PackageDetail">>(packs + "/" + unit);
      await api.create(docks + "/visits/" + second + "/verify", {
        siteId,
        version: i + 1,
        code: label.code,
        reason,
      });
    }
    expect(
      (await read<Row<"LoadCandidate">[]>(loads + "/candidates")).find(
        (r) => r.visitId === second,
      ),
    ).toMatchObject({
      mode: exporting ? "EXPORT" : "DOMESTIC",
      grossG: 9000,
      volumeMm3: 8000000,
      packages: 2,
      priority: 1,
    });
    console.log(
      exporting
        ? "PRT-02 KIT-A docas D-01 e D-02, doméstica de 13 kg e exportação de 9 kg prontas."
        : "TMS-02 KIT-A docas D-01 e D-02, remessas domésticas de 13 kg e 9 kg prontas.",
    );
  });
}
if (domesticPair) {
  test("Dupla KIT roteada | consolidação, dois veículos e dois motoristas", async ({
    page,
    request,
  }) => {
    test.setTimeout(100000);
    const api = client(request, await login(page));
    const {
      state: { siteId },
    } = original();
    const read = reader(api, siteId);
    const candidates = await read<Row<"LoadCandidate">[]>(
      loads + "/candidates",
    );
    expect(candidates).toHaveLength(2);
    const heavy = candidates.find((c) => c.grossG === 13000)!,
      light = candidates.find((c) => c.grossG === 9000)!;
    const stock = async () =>
      (
        await api.get("inventory/balances?siteId=" + siteId + "&lot=KIT-FINAL")
      ).json();
    const before = await stock();
    expect(before.length).toBeGreaterThan(0);
    const resources = async (kind: string) =>
      (
        await api.get(fleet + "?siteId=" + siteId + "&kind=" + kind)
      ).json() as Promise<Row<"FleetResource">[]>;
    const large = (await resources("VEHICLE")).find(
      (r) => r.code === "VEH-01",
    )!;
    const decision = { siteId, version: 1, reason };
    const draft = {
      siteId,
      vehicleId: large.id,
      vehicleVersion: large.version,
      visitIds: [heavy.visitId, light.visitId],
      reason,
    };
    const check = await api.post(loads + "/check", draft);
    expect(check.status(), await check.text()).toBe(200);
    expect(await check.json()).toMatchObject({
      issues: [],
      grossG: 22000,
      volumeMm3: 20000000,
    });
    const combined = await api.create(loads, draft);
    expect((await api.post(loads, draft)).status()).toBe(409);
    expect(
      (await read<Row<"LoadDetail">>(loads + "/" + combined)).units,
    ).toHaveLength(4);
    await api.create(loads + "/" + combined + "/cancel", decision);
    expect(await read<Row<"LoadCandidate">[]>(loads + "/candidates")).toEqual(
      candidates,
    );
    const drivers = await resources("DRIVER");
    const at = (minutes: number) =>
      new Date(Date.parse(heavy.startsAt) + minutes * 60000).toISOString();
    const pairs = [];
    const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
    for (const [i, c] of [heavy, light].entries()) {
      const driver = drivers.find(
        (r) => r.code === (i === 0 ? "DRV-04" : "DRV-07"),
      )!;
      const vehicleId = await api.create(fleet, {
        siteId,
        reason,
        kind: "VEHICLE",
        code: "MC-" + suffix + "-" + i,
        vehicleClass: "VAN",
        vehicle: {
          ownership: "OWN",
          temperature: "AMBIENT",
          widthMm: i === 0 ? 300 : 200,
          depthMm: 400,
          heightMm: 100,
          payloadG: c.grossG,
          fixedCents: 2000,
          kmCents: 180,
          hourCents: 500,
        },
      });
      const shiftId = await api.create(fleet + "/" + driver.id + "/calendar", {
        siteId,
        version: driver.version,
        kind: "SHIFT",
        startsAt: at(-20),
        endsAt: at(300),
        reason,
      });
      pairs.push({
        vehicleId,
        vehicleVersion: 1,
        driverId: driver.id,
        driverVersion: driver.version + 1,
        shiftId,
        returnToDepot: true,
      });
    }
    const overload = {
      ...draft,
      vehicleId: pairs[1]!.vehicleId,
      vehicleVersion: 1,
    };
    const issues = (
      (await (
        await api.post(loads + "/check", overload)
      ).json()) as Row<"LoadCheck">
    ).issues;
    expect(issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["PAYLOAD", "VOLUME"]),
    );
    expect((await api.post(loads, overload)).status()).toBe(422);
    const deliveries = [heavy, light].map((d) => ({
      visitId: d.visitId,
      version: d.version,
      deliveryDay: d.startsAt.slice(0, 10),
      loadingS: 120,
      unloadingS: 300,
    }));
    const command = {
      siteId,
      reason,
      pairs,
      deliveries,
      closed: [],
      timeLimitMs: 2000,
    };
    expect(
      (
        await api.post(routes, {
          ...command,
          pairs: [pairs[0], { ...pairs[0], vehicleId: pairs[1]!.vehicleId }],
        })
      ).status(),
    ).toBe(422);
    const runId = await api.create(routes, command);
    const route = () => read<Row<"RouteDetail">>(routes + "/" + runId);
    await expect
      .poll(async () => (await route()).run.state, { timeout: 25000 })
      .toBe("SUCCEEDED");
    const result = (await route()).result.solution!;
    expect(result.version).toBe(2);
    for (const plan of [result.baseline!, result.solver!]) {
      expect(plan.unassigned).toEqual([]);
      expect(plan.trips).toHaveLength(2);
      let total = 0;
      for (const [i, c] of [heavy, light].entries()) {
        const t = plan.trips!.find(
          (t) => t.vehicleId === "MC-" + suffix + "-" + i,
        )!;
        expect(t).toMatchObject({
          driverId: i === 0 ? "DRV-04" : "DRV-07",
          meters: 53200,
          emptyMeters: 26600,
          driveS: 5900,
          serviceS: 420,
          visits: [
            {
              site: "FAB-01",
              kind: "PICKUP",
              shipmentId: c.visitId,
              loadG: c.grossG,
            },
            {
              site: "DEST-01",
              kind: "DROPOFF",
              shipmentId: c.visitId,
              loadG: 0,
            },
          ],
        });
        const cost =
          2000 +
          Math.ceil((180 * 53200) / 1000) +
          Math.ceil((500 * (t.endS! - t.departureS!)) / 3600);
        expect(t.costCents).toBe(cost);
        total += cost;
      }
      expect(plan.costCents).toBe(total);
    }
    const details = [];
    for (const [i, c] of [heavy, light].entries()) {
      const loadId = await api.create(loads, {
        ...draft,
        vehicleId: pairs[i]!.vehicleId,
        vehicleVersion: 1,
        visitIds: [c.visitId],
      });
      const pack = loads + "/" + loadId + "/packing";
      const cargoId = await api.create(pack, {
        ...decision,
        destinations: ["DEST-01"],
      });
      await expect
        .poll(
          async () =>
            (await read<Row<"CargoDetail">>(pack + "/" + cargoId)).run.state,
          { timeout: 20000 },
        )
        .toBe("SUCCEEDED");
      const id = await api.create(trips, {
        siteId,
        runId,
        alternative: "OR_TOOLS",
        loadId,
        cargoId,
        reason,
      });
      await api.create(trips + "/" + id + "/approve", decision);
      const detail = await read<Row<"TripDetail">>(trips + "/" + id);
      expect(detail.trip).toMatchObject({
        id,
        state: "APPROVED",
        version: 2,
      });
      expect(Date.parse(detail.dispatchWindow.startsAt!)).toBe(
        Math.max(Date.parse(detail.trip.startsAt!), Date.parse(c.startsAt)),
      );
      expect(Date.parse(detail.dispatchWindow.endsAt!)).toBe(
        Math.min(Date.parse(detail.stops[0]!.endsAt!), Date.parse(c.endsAt)),
      );
      expect(
        (
          await api.post(trips + "/" + id + "/dispatch", {
            ...decision,
            version: 2,
          })
        ).status(),
      ).toBe(409);
      details.push(detail);
    }
    expect(await stock()).toEqual(before);
    writeFileSync(saved, JSON.stringify({ runId, details }));
    console.log(
      "TMS-02 TMS-03",
      runId,
      "22 kg em quatro volumes, cancelamento e duas viagens aprovadas. Baseline e OR-Tools",
      result.baseline!.costCents,
      result.solver!.costCents,
      "centavos. Despachos antecipados recusados.",
    );
  });
  test("Dupla KIT persistida | viagens, manifesto e janela após reinício", async ({
    page,
    request,
  }) => {
    const {
      state: { siteId },
    } = original();
    const read = reader(client(request, await login(page)), siteId);
    const { runId, details } = JSON.parse(readFileSync(saved, "utf8")) as {
      runId: string;
      details: Row<"TripDetail">[];
    };
    expect(details).toHaveLength(2);
    for (const detail of details) {
      expect(detail.trip.runId).toBe(runId);
      expect(
        await read<Row<"TripDetail">>(trips + "/" + detail.trip.id),
      ).toEqual(detail);
    }
    expect(await read<Row<"LoadCandidate">[]>(loads + "/candidates")).toEqual(
      [],
    );
  });
}
