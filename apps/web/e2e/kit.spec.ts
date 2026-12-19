import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { normalize } from "../src/factoryScene";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
const archive = "../../.local/production-kit.json";
const reason = "Aceite integrado de KIT-A";
if (
  process.env.ATLAS_PRODUCTION_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_")
) {
  test("KIT-A integrado | pedidos, MRP, compras, produção, inspeção e alocação", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(120000);
    const admin = client(request, await login(page));
    const purchasing = await browser.newPage(),
      floor = await browser.newPage();
    const buyer = client(request, await login(purchasing, "compras.demo"));
    const supervisor = client(request, await login(floor, "producao.demo"));
    const site = (await admin.sites()).find((x) => x.code === "FAB-01")!;
    const siteId = site.id,
      locationId = site.mainLocation;
    const products: Required<Model["Product"]>[] = [];
    for (let n = 0; n < 2; n++)
      products.push(...(await (await admin.get("products?page=" + n)).json()));
    const find = (sku: string) => products.find((p) => p.sku === sku)!.id;
    const productId = find("KIT-A");
    const customerId = (
      (await (await admin.get("customers")).json()) as Required<
        Model["Partner"]
      >[]
    ).find((c) => c.code === "DEST-01")!.id;
    const read = async (path: string) => {
      const r = await admin.get(path);
      expect(r.status(), await r.text()).toBe(200);
      return r.json();
    };
    const bom = await read(
      "manufacturing/boms?siteId=" + siteId + "&productId=" + productId,
    );
    const day = 8 + ((7 - new Date(bom.today).getUTCDay()) % 7);
    const date = (n: number) =>
      new Date(Date.parse(bom.today) + n * 86400000).toISOString().slice(0, 10);
    const promisedOn = date(day + 2),
      dueOn = date(day);
    const balances = async (
      sku: string,
    ): Promise<Required<Model["Balance"]>[]> =>
      read("inventory/balances?siteId=" + siteId + "&productId=" + find(sku));
    for (const [sku, quantity] of [
      ["COMP-A", 10],
      ["COMP-B", 5],
    ] as const)
      expect(await balances(sku)).toMatchObject([
        { available: quantity, physical: quantity, blocked: 0, reserved: 0 },
      ]);
    const orders = [];
    const domesticPair = process.env.ATLAS_MULTI_GATE === "1";
    for (const quantity of [12, 8]) {
      const id = await admin.create("orders", {
        siteId,
        customerId,
        promisedOn,
        priority: domesticPair && quantity === 12 ? 2 : 1,
        mode: domesticPair || quantity === 12 ? "DOMESTIC" : "EXPORT",
        terms: reason,
        partial: quantity === 12 && process.env.ATLAS_DELIVERY_GATE === "1",
        lines: [{ productId, quantity }],
      });
      await admin.create("orders/" + id + "/confirm", { version: 1, reason });
      expect((await read("orders/" + id)).lines[0]).toMatchObject({
        allocated: 0,
        backorder: quantity,
      });
      orders.push({ id, quantity });
    }
    const mrp = await admin.post("manufacturing/runs", {
      siteId,
      productId,
      horizon: 21,
      reason,
    });
    expect(mrp.status()).toBe(202);
    const plan = "manufacturing/runs/" + (await mrp.json()).id;
    await expect
      .poll(async () => (await read(plan)).job.state)
      .toBe("SUCCEEDED");
    const calculated = await read(plan);
    expect(calculated.calculation.status).toBe("CALCULATED");
    const offers = (await (
      await buyer.get("offers?price=100&lead=0&quality=0")
    ).json()) as Required<Model["Offer"]>[];
    const purchases = [];
    for (const [sku, quantity, cost] of [
      ["COMP-A", 30, 500],
      ["COMP-B", 15, 1000],
    ] as const) {
      const line = calculated.calculation.periods.find(
        (x: Model["MaterialPeriod"]) => x.sku === sku && x.kind === "BUY",
      );
      expect(line).toMatchObject({ planned: quantity, day });
      const needId = await admin.create(plan + "/needs", { sku, day, reason });
      const offer = offers.find(
        (o) => o.sku === sku && o.supplier === "FOR-01",
      )!;
      expect(offer.unitCents).toBe(cost);
      const purchase = await buyer.create("purchases/from-need", {
        needId,
        offerId: offer.id,
        dueOn,
        reason,
      });
      purchases.push({ purchase, sku, quantity, cost });
    }
    for (const { purchase, sku, quantity, cost } of purchases) {
      const path = "purchases/" + purchase,
        lot = "KIT-" + sku;
      await admin.create(path + "/approve", { version: 1, reason });
      await buyer.create(path + "/order", { version: 2, reason });
      await buyer.create(path + "/receipts", {
        version: 3,
        document: lot,
        locationId,
        lot,
        quantity,
        reason,
      });
      expect((await read(path)).purchase.totalCents).toBe(quantity * cost);
      const stock = (await balances(sku)).find((s) => s.lot === lot)!;
      expect(stock.blocked).toBe(quantity);
      await admin.create("inventory/inspections", {
        siteId,
        stockId: stock.id,
        version: stock.version,
        quantity,
        block: false,
        reason,
      });
    }
    console.log(
      "KIT-A compras 30 A a 500 e 15 B a 1000 centavos. Duas inspeções de recebimento.",
    );
    for (const code of ["CORTE", "MONTAGEM"])
      await supervisor.create("manufacturing/factory/machines", {
        siteId,
        code: "ACEITE-" + code,
        center: "ACEITE-" + code,
        capacity: 20,
        shifts: Array.from({ length: 7 }, (_, i) => ({
          weekday: i + 1,
          startMin: 0,
          endMin: 1440,
        })),
        reason,
      });
    const begin = Math.ceil(Date.now() / 1000) + 12;
    const at = (n: number) => new Date((begin + n) * 1000).toISOString();
    const id = await admin.create("manufacturing/factory/orders", {
      siteId,
      productId,
      bomId: bom.rows[0].id,
      code: "OP-KIT-A",
      family: "KIT",
      quantity: 20,
      releaseAt: at(0),
      dueAt: at(7200),
      hardDue: true,
      steps: ["ACEITE-CORTE", "ACEITE-MONTAGEM"].map((center) => ({
        center,
        unitS: 1,
        setupS: 2,
      })),
      reason,
    });
    const result = await admin.post("manufacturing/schedules", {
      siteId,
      origin: at(0),
      horizon: 7200,
      orders: [id],
      reason,
    });
    expect(result.status()).toBe(202);
    const job = await result.json(),
      uri = "manufacturing/schedules/" + job.id;
    await expect
      .poll(async () => (await read(uri + "?siteId=" + siteId)).job.state)
      .toBe("SUCCEEDED");
    const decision = {
      siteId,
      revision: job.revision,
      inputHash: job.inputHash,
      reason,
    };
    await supervisor.create(uri + "/approve", decision);
    await supervisor.create(uri + "/release", decision);
    const path = "manufacturing/orders/" + id;
    const status = () => read(path + "?siteId=" + siteId);
    expect(await balances("KIT-A")).toEqual([]);
    const tasks = (await status()).tasks as Required<Model["Task"]>[];
    expect(tasks).toHaveLength(2);
    expect(Date.parse(tasks[0]!.endsAt)).toBeLessThanOrEqual(
      Date.parse(tasks[1]!.startsAt),
    );
    const scenePath = "manufacturing/scene?siteId=" + siteId;
    const scene = async () => normalize(await read(scenePath), siteId);
    const booking = await scene();
    for (const t of tasks) {
      const m = [...booking.byId.values()].find(
        (m) => m.metadataRef === t.machine,
      );
      expect(m).toMatchObject({
        pending: 1,
        queuedUnits: 20,
        queue: [{ orderId: id, quantity: 20 }],
      });
    }
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await button("Produção");
    await page
      .getByRole("combobox", { name: "Fábrica", exact: true })
      .selectOption(siteId);
    await button("Fábrica 3D");
    await expect(page.getByText("Ao vivo", { exact: true })).toBeVisible();
    await expect(
      page.getByTestId("factory-canvas").locator("canvas"),
    ).toBeVisible();
    const detail = page.getByRole("complementary", {
      name: "Detalhe da máquina",
    });
    const checkRevision = async (rev: number) =>
      expect(page.getByTestId("frame-number")).toHaveText("Revisão " + rev);
    let version = 2;
    for (const task of tasks) {
      await expect
        .poll(() => Date.now(), { timeout: 35000, intervals: [250, 500] })
        .toBeGreaterThanOrEqual(Date.parse(task.startsAt));
      await supervisor.create(path + "/report", {
        action: "START",
        stepId: task.id,
        siteId,
        version: version++,
        reason,
      });
      const minimumCycleEnd = Date.now() + 20000;
      const inProgress = await scene();
      const machine = [...inProgress.byId.values()].find(
        (m) => m.metadataRef === task.machine,
      );
      expect(machine).toMatchObject({
        state: "running",
        pending: 0,
        queue: [{ orderId: id, quantity: 20 }],
      });
      await checkRevision(inProgress.revision);
      await button(task.machine);
      await expect(detail).toContainText("Em produção");
      await expect(detail).toContainText("OP-KIT-A");
      if (task.position === 1)
        await page
          .locator(".twin")
          .screenshot({ path: "../../.local/kit-progress.png" });
      await expect
        .poll(() => Date.now(), { timeout: 35000, intervals: [250, 500] })
        .toBeGreaterThanOrEqual(
          Math.max(minimumCycleEnd, Date.parse(task.endsAt)),
        );
      await supervisor.create(path + "/report", {
        action: "FINISH",
        stepId: task.id,
        siteId,
        version: version++,
        reason,
      });
    }
    const lot = "KIT-FINAL";
    await supervisor.create(path + "/close", {
      siteId,
      locationId,
      lot,
      version: version++,
      good: 20,
      scrap: 0,
      conversionCents: 10000,
      reason,
    });
    const pending = await scene();
    expect(pending.totals).toEqual({
      pending: 20,
      passed: 0,
      failed: 0,
      scrap: 0,
    });
    await checkRevision(pending.revision);
    await expect(detail).toContainText("Nenhuma operação alocada");
    const trace = await status();
    expect(trace.indicators).toMatchObject({
      oee: null,
      quality: null,
      issue: "PENDING_QUALITY",
      plannedUnits: 20,
      idealMs: 40000,
      pausedMs: 0,
    });
    expect(trace.output).toMatchObject({
      good: 20,
      verdict: "PENDING",
      materialCents: 40000,
      conversionCents: 10000,
    });
    for (const [sku, quantity] of [
      ["COMP-A", 40],
      ["COMP-B", 20],
    ] as const) {
      expect(
        (trace.inputs as Required<Model["SourceLot"]>[])
          .filter((r) => r.sku === sku && r.consumeId)
          .reduce((n, r) => n + r.quantity, 0),
      ).toBe(quantity);
      expect(
        (await balances(sku)).every(
          (s) => s.physical === 0 && s.reserved === 0,
        ),
      ).toBe(true);
    }
    expect(await balances("KIT-A")).toMatchObject([
      { lot, physical: 20, blocked: 20, available: 0 },
    ]);
    expect(
      (
        await admin.post("orders/" + orders[0]!.id + "/allocate", {
          version: 2,
          reason,
        })
      ).status(),
    ).toBe(409);
    await supervisor.create(path + "/inspect", {
      siteId,
      version,
      passed: true,
      reason,
    });
    expect(await balances("KIT-A")).toMatchObject([
      { lot, physical: 20, blocked: 0, available: 20 },
    ]);
    const indicators = (await status()).indicators;
    expect(indicators).toMatchObject({
      availability: 1,
      quality: 1,
      accepted: 20,
      scrap: 0,
      issue: null,
    });
    expect(indicators.oee).toBeGreaterThan(0);
    expect(indicators.oee).toBeCloseTo(40000 / indicators.runMs, 10);
    expect(indicators.machines).toHaveLength(2);
    const net = indicators.machines.reduce(
      (sum: number, m: Required<Model["MachineUse"]>) =>
        sum + m.calendarMs - m.downtimeMs,
      0,
    );
    expect(indicators.utilization).toBeCloseTo(indicators.runMs / net, 10);
    expect(indicators.leadMs).toBeGreaterThanOrEqual(indicators.elapsedMs);
    console.log(
      "MFG-06 KIT-A",
      indicators.runMs,
      "ms ativos",
      net,
      "ms líquidos, utilização",
      indicators.utilization,
      "OEE",
      indicators.oee,
    );
    await checkRevision((await scene()).revision);
    await button("Programar fábrica");
    await button("Consultar OP-KIT-A");
    const metrics = page.getByRole("region", { name: "Indicadores da ordem" });
    await expect(metrics).toContainText(
      indicators.oee.toLocaleString("pt-BR", {
        style: "percent",
        maximumFractionDigits: 2,
      }),
    );
    await metrics.getByText(/Origem, perdas/).click();
    await metrics.screenshot({ path: "../../.local/kit-metrics.png" });
    const inspected = await scene();
    expect(inspected.totals).toEqual({
      pending: 0,
      passed: 20,
      failed: 0,
      scrap: 0,
    });

    expect(
      normalize(
        await read(scenePath + "&revision=" + booking.revision),
        siteId,
      ),
    ).toEqual(booking);
    console.log(
      "TWIN-02 KIT-A",
      booking.revision,
      "fila de 20 por etapa,",
      pending.revision,
      "quarentena 20,",
      inspected.revision,
      "aprovadas 20. Cena e inspeção conferidas.",
    );
    const warehouse = process.env.ATLAS_WAREHOUSE_GATE === "1";
    if (warehouse) {
      const path = "warehouse/putaway",
        query = "?siteId=" + siteId;
      const tasks: Required<Model["PutawayTask"]>[] = await read(path + query);
      const t = tasks.find((x) => x.sku === "KIT-A" && x.lot === lot)!;
      expect(t).toMatchObject({ available: 20, blocked: 0, reserved: 0 });
      const proposal: Required<Model["PutawayProposal"]> = await read(
        path + "/" + t.id + query,
      );
      const bin = proposal.options.find(
        (b) => b.tier === 1 && b.quantity === 20,
      )!;
      expect(bin.destination).toBeTruthy();
      await admin.create(path + "/" + t.id, {
        siteId,
        stockVersion: t.stockVersion,
        version: t.version,
        layoutRevision: t.layoutRevision,
        reason,
        action: "ACCEPT",
        destination: bin.destination,
        quantity: 20,
      });
      console.log("G4 armazenagem de 20 KIT-A em", bin.code);
    }
    for (const order of orders) {
      await admin.create("orders/" + order.id + "/allocate", {
        version: 2,
        reason,
      });
      expect((await read("orders/" + order.id)).lines[0]).toMatchObject({
        allocated: order.quantity,
        backorder: 0,
      });
    }
    const allocated = await balances("KIT-A");
    if (warehouse)
      expect(allocated.find((b) => b.location === "MAIN")).toMatchObject({
        physical: 0,
        reserved: 0,
        blocked: 0,
      });
    expect(
      warehouse ? allocated.filter((b) => b.location !== "MAIN") : allocated,
    ).toMatchObject([{ physical: 20, reserved: 20, blocked: 0, available: 0 }]);
    writeFileSync(
      archive,
      JSON.stringify({
        path: path + "?siteId=" + siteId,
        detail: await status(),
        scenePath: scenePath + "&revision=" + inspected.revision,
        scene: await read(scenePath + "&revision=" + inspected.revision),
        orders,
      }),
    );
    console.log(
      "KIT-A",
      id,
      "consumo 40 A e 20 B, custo padrão 40000 + 10000 = 50000, 2500 por kit. Quarentena 20, alocação recusada, aprovação 20, reservas 12 e 8.",
    );
    await purchasing.close();
    await floor.close();
  });
  test("KIT-A persistido | genealogia, inspeção e duas alocações", async ({
    request,
    page,
  }) => {
    const api = client(request, await login(page));
    const saved = JSON.parse(readFileSync(archive, "utf8"));
    expect(await (await api.get(saved.path)).json()).toEqual(saved.detail);
    expect(saved.detail.output.verdict).toBe("PASSED");
    expect(await (await api.get(saved.scenePath)).json()).toEqual(saved.scene);
    for (const o of saved.orders)
      expect(
        (await (await api.get("orders/" + o.id)).json()).lines[0],
      ).toMatchObject({ allocated: o.quantity, backorder: 0 });
  });
}
