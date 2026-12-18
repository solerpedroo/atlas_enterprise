import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type Model = components["schemas"];
type Row<K extends keyof Model> = Required<Model[K]>;
type State = {
  siteId: string;
  orderId: string;
  wave: string;
  visit: string;
  units: string[];
  source: string;
  stock: string;
  staged: string;
};
const saved = "../../.local/warehouse-kit.json";
const reason = "Preparação doméstica de KIT-A";
const packs = "warehouse/packages",
  docks = "warehouse/docks",
  visits = docks + "/visits";
function reader(api: ReturnType<typeof client>, site: string) {
  return async <T>(path: string): Promise<T> => {
    const r = await api.get(path + "?siteId=" + site);
    expect(r.status(), await r.text()).toBe(200);
    return r.json();
  };
}
async function snapshot(api: ReturnType<typeof client>, state: State) {
  const { siteId, orderId, wave, units, visit, source, stock, staged } = state;
  const read = reader(api, siteId);
  const response = await api.get(
    "inventory/balances?siteId=" + siteId + "&lot=KIT-FINAL",
  );
  expect(response.status()).toBe(200);
  const rows: Row<"Balance">[] = await response.json();
  expect(rows).toHaveLength(3);
  for (const [name, count, id] of [
    [source, 8, stock],
    ["ST-01", 12, staged],
    ["MAIN", 0, undefined],
  ] as const) {
    const row = rows.find((r) => r.location === name);
    expect(row).toMatchObject({
      sku: "KIT-A",
      physical: count,
      reserved: count,
      available: 0,
      blocked: 0,
    });
    if (id) expect(row!.id).toBe(id);
  }
  const tasks = await read<Row<"PickStep">[]>(wave + "/tasks");
  expect(tasks).toMatchObject([
    { quantity: 12, stockId: stock, stagedStock: staged, state: "STAGED" },
  ]);
  const order = await (await api.get("orders/" + orderId)).json();
  expect(order).toMatchObject({
    order: { mode: "DOMESTIC", status: "ALLOCATED" },
    lines: [{ allocated: 12, backorder: 0 }],
  });
  const queue = await read<Row<"DockVisit">[]>(visits);
  expect(queue).toMatchObject([
    {
      id: visit,
      orderId,
      packages: 2,
      verified: 2,
      grossG: 13000,
      volumeMm3: 12000000,
      state: "READY",
      version: 3,
    },
  ]);
  const labels = await Promise.all(
    units.map((u) => read<Row<"PackageDetail">>(packs + "/" + u)),
  );
  for (const label of labels) {
    expect(label.unit).toMatchObject({
      state: "SEALED",
      orderId,
      grossG: 6500,
    });
    expect(label.items).toMatchObject([
      { stagedStock: staged, quantity: 6, lot: "KIT-FINAL", sku: "KIT-A" },
    ]);
  }
  const checks = await read<{ unitId: string; verifiedAt: string }[]>(
    visits + "/" + visit,
  );
  expect(
    checks
      .filter((c) => c.verifiedAt)
      .map((c) => c.unitId)
      .sort(),
  ).toEqual([...units].sort());
  const layout = await read<Row<"WarehouseLayout">>("warehouse/layout");
  for (const [code, qty] of [
    [source, 8],
    ["ST-01", 12],
  ] as const)
    expect(layout.places.find((b) => b.code === code)).toMatchObject({
      usedMassG: qty * 1000,
      usedVolumeMm3: qty * 1000000,
      lots: 1,
    });
  return {
    rows,
    tasks,
    queue,
    labels,
    checks,
    order,
    cursor: layout.cursor,
    plan: await read<Row<"PickDetail">>(wave),
  };
}
if (
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.ATLAS_PRODUCTION_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("G4 integrado | separação de 12 KIT-A, duas caixas e doca", async ({
    page,
    request,
  }) => {
    test.setTimeout(80000);
    const api = client(request, await login(page));
    const siteId = (await api.sites()).find((s) => s.code === "FAB-01")!.id;
    const read = reader(api, siteId);
    const { orders } = JSON.parse(
      readFileSync("../../.local/production-kit.json", "utf8"),
    ) as { orders: { id: string; quantity: number }[] };
    const orderId = orders.find((o) => o.quantity === 12)!.id;
    const layout = await read<Row<"WarehouseLayout">>("warehouse/layout");
    const place = (name: string) =>
      layout.places.find((p) => p.code === name)!.id!;
    const path = "warehouse/picking";
    const sources = await read<Row<"PickSource">[]>(path + "/sources");
    const s = sources.find((x) => x.orderId === orderId)!;
    expect(s).toMatchObject({ sku: "KIT-A", quantity: 12, lot: "KIT-FINAL" });
    const requestPlan = await api.post(path, {
      siteId,
      layoutRevision: layout.floor!.revision,
      staging: place("ST-01"),
      movements: [s.movementId],
      maxMassG: 12000,
      maxVolumeMm3: 12000000,
      reason,
    });
    expect(requestPlan.status(), await requestPlan.text()).toBe(202);
    const { id, inputHash } = (await requestPlan.json()) as Row<"PickJob">;
    const wave = path + "/" + id;
    await expect
      .poll(async () => (await read<Row<"PickDetail">>(wave)).job.state, {
        timeout: 20000,
      })
      .toBe("SUCCEEDED");
    const plan = (await read<Row<"PickDetail">>(wave)).result.proposal!;
    expect(plan.omitted).toEqual([]);
    expect(plan.tours).toHaveLength(1);
    expect(plan.distanceMm).toBeGreaterThan(0);
    await api.create(wave + "/start", { siteId, inputHash, reason });
    const tasks = () => read<Row<"PickStep">[]>(wave + "/tasks");
    const t = (await tasks())[0]!;
    expect(t).toMatchObject({
      state: "READY",
      quantity: 12,
      stockId: s.stockId,
    });
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Estoque");
    await page.getByLabel("Unidade de estoque").selectOption(siteId);
    await click("Planta do armazém");
    await page
      .getByText("Planejar separação por reserva", { exact: true })
      .click();
    await page.getByLabel("Histórico de separação").selectOption(id);
    await click("Ver trajeto 1");
    await click("Inspecionar " + s.location);
    await click("3D");
    const scene = page.getByTestId("warehouse-canvas"),
      inspector = page.getByTestId("warehouse-inspector");
    await expect(scene).toHaveAttribute("data-route", id);
    await expect(inspector).toContainText("20 físicos · 20 reservados");
    const scan = {
      siteId,
      sku: t.sku,
      lot: t.lot,
      quantity: 12,
      version: t.version,
      stockVersion: t.stockVersion,
      reason,
    };
    const confirm = wave + "/tasks/" + t.id,
      key = crypto.randomUUID();
    for (let i = 0; i < 2; i++)
      expect(await api.create(confirm, scan, key)).toBe(t.id);
    expect((await api.post(confirm, scan)).status()).toBe(409);
    const staged = (await tasks())[0]!.stagedStock;
    await expect(scene).toHaveAttribute(
      "data-cursor",
      String(layout.cursor + 4),
    );
    await expect(inspector).toContainText("8 físicos · 8 reservados");
    await inspector.getByText("Rastreabilidade").click();
    await expect(inspector).toContainText(s.stockId);
    await click("Tabela");
    await expect(inspector).toContainText("8 físicos · 8 reservados");
    await click("ST-01");
    await expect(inspector).toContainText("12 físicos · 12 reservados");
    await inspector.getByText("Rastreabilidade").click();
    await expect(inspector).toContainText(staged);
    await click("3D");
    await expect(scene).toHaveAttribute("data-route", id);
    await expect(inspector).toContainText("12 físicos · 12 reservados");
    await expect(inspector).toContainText(staged);
    await page
      .locator(".wh-split")
      .screenshot({ path: "../../.local/g4-kit.png" });
    const units: string[] = [];
    for (let n = 0; n < 2; n++) {
      const source = (await read<Row<"PackSource">[]>(packs + "/sources")).find(
        (x) => x.taskId === t.id,
      )!;
      expect(source).toMatchObject({
        quantity: 12,
        packed: n * 6,
        stagedStock: staged,
      });
      units.push(
        await api.create(packs, {
          siteId,
          kind: "BOX",
          widthMm: 300,
          depthMm: 200,
          heightMm: 100,
          tareG: 500,
          maxGrossG: 6500,
          maxStackG: 3000,
          orientation: "UPRIGHT",
          fragile: false,
          items: [{ taskId: t.id, version: source.version, quantity: 6 }],
          reason,
        }),
      );
    }
    expect(await read(packs + "/sources")).toEqual([]);
    const [candidate] = await read<Row<"DockOrder">[]>(docks + "/orders");
    expect(candidate).toMatchObject({
      orderId,
      packages: 2,
      grossG: 13000,
      volumeMm3: 12000000,
    });
    // Use the next weekday at 10:00 in the demo destination for the routing gate.
    let arrival = Date.now();
    if (process.env.ATLAS_ROUTE_GATE === "1") {
      const date = new Date();
      date.setUTCHours(13, 0, 0, 0);
      do {
        date.setUTCDate(date.getUTCDate() + 1);
      } while ([0, 6].includes(date.getUTCDay()));
      arrival = date.getTime();
    }
    const stamp = (min: number) =>
      new Date(arrival + min * 60000).toISOString();
    const window = {
      siteId,
      dockId: place("D-01"),
      startsAt: stamp(5),
      endsAt: stamp(60),
      maxGrossG: 13000,
      maxVolumeMm3: 12000000,
      reason,
    };
    const slotId = await api.create(docks + "/slots", window);
    expect((await api.post(docks + "/slots", window)).status()).toBe(409);
    const visit = await api.create(visits, {
      siteId,
      slotId,
      slotVersion: 1,
      orderId,
      orderVersion: candidate!.orderVersion,
      reason,
    });
    for (const [i, u] of units.entries()) {
      const label = await read<Row<"PackageDetail">>(packs + "/" + u);
      const verify = visits + "/" + visit + "/verify",
        scanKey = crypto.randomUUID(),
        body = { siteId, version: i + 1, code: label.code, reason };
      for (let j = 0; j < 2; j++)
        expect(await api.create(verify, body, scanKey)).toBe(visit);
      expect(await read(visits)).toMatchObject([
        { id: visit, state: i ? "READY" : "QUEUED", verified: i + 1 },
      ]);
    }
    const state = {
      siteId,
      orderId,
      wave,
      visit,
      units,
      source: s.location,
      stock: s.stockId,
      staged,
    };
    const before = await snapshot(api, state);
    writeFileSync(saved, JSON.stringify({ state, before }));
    console.log(
      "G4",
      id,
      plan.distanceMm,
      "mm, cursor",
      before.cursor,
      "origem 8/8, staging 12/12, duas caixas de 6500 g, QR repetidos, sobreposição 409, READY, pedido ALLOCATED.",
    );
  });
  test("G4 persistido | estoque, pedido, reservas, coleta, etiquetas e doca", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page));
    const { state, before } = JSON.parse(readFileSync(saved, "utf8")) as {
      state: State;
      before: Awaited<ReturnType<typeof snapshot>>;
    };
    expect(await snapshot(api, state)).toEqual(before);
    console.log(
      "G4 persistido",
      state.visit,
      "cursor",
      before.cursor,
      "e genealogia preservados após recriação.",
    );
  });
}
