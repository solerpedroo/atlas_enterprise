import { expect, test, type Page } from "@playwright/test";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type Model = components["schemas"];
type Task = Required<Model["PickStep"]>;
type Source = Required<Model["PickSource"]>;

test("WMS-03 WMS-06 | confirmação concorrente, falta, revisão e cancelamento", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(90000);
  const operator = await browser.newPage();
  const api = client(request, await login(page)),
    worker = client(request, await login(operator, "estoque.demo"));
  const siteId = (await api.sites()).find((s) => s.code === "FAB-01")!.id;
  const query = "?siteId=" + siteId,
    path = "warehouse/picking",
    reason = "Conferência de separação",
    code = "PK-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const layout: Model["WarehouseLayout"] = await (
    await api.get("warehouse/layout" + query)
  ).json();
  const place = (name: string) =>
    layout.places!.find((p) => p.code === name)!.id!;
  const metrics = "warehouse/report" + query;
  const report = async () => {
    const r = await api.get(metrics);
    expect(r.status(), await r.text()).toBe(200);
    return (await r.json()) as {
      totals: Required<Model["FlowTotals"]>;
      differences: Required<Model["Variance"]>[];
    };
  };
  for (const bad of [
    "hours=0",
    "hours=745",
    "differencesPage=-1",
    "overduePage=10001",
  ])
    expect((await api.get(metrics + "&" + bad)).status()).toBe(400);
  const initial = (await report()).totals;
  const pending = new Set<string>();
  const release = (id: string) =>
    api.create("reservations/" + id + "/release", { siteId, reason });
  try {
    for (const n of [1, 2]) {
      const sku = code + "-" + n;
      const productId = await api.create("products", {
        sku,
        name: "Material de separação",
        uom: "UN",
        massG: 20,
        widthMm: 50,
        heightMm: 50,
        depthMm: 50,
        costCents: 200,
        safety: 0,
        leadDays: 1,
        packaging: "Caixa",
        temperature: "AMBIENT",
        maxStackG: 400,
        perishable: false,
      });
      await api.create("inventory/receipts", {
        siteId,
        locationId: place("R" + n + "-N1"),
        productId,
        lot: sku,
        quantity: 4,
        reason,
        quarantine: false,
      });
      pending.add(
        await api.create("reservations", {
          siteId,
          productId,
          quantity: 3,
          minutes: 30,
        }),
      );
    }
    async function sources() {
      const list: Source[] = [];
      for (let p = 0; p < 100; p++) {
        const res = await api.get(path + "/sources" + query + "&page=" + p);
        expect(res.status()).toBe(200);
        const rows: Source[] = await res.json();
        list.push(...rows.filter((r) => pending.has(r.reservationId)));
        if (rows.length < 50 || list.length === pending.size) break;
      }
      return list;
    }
    const items = await sources();
    expect(items).toHaveLength(2);
    const job = await api.post(path, {
      siteId,
      layoutRevision: layout.floor!.revision,
      staging: place("ST-01"),
      movements: items.map((x) => x.movementId),
      maxMassG: 500,
      maxVolumeMm3: 2000000,
      reason,
    });
    expect(job.status(), await job.text()).toBe(202);
    const { id, inputHash } = (await job.json()) as Required<Model["PickJob"]>;
    const root = path + "/" + id;
    await expect
      .poll(
        async () => (await (await api.get(root + query)).json()).job.state,
        { timeout: 20000 },
      )
      .toBe("SUCCEEDED");
    const tasks = async (): Promise<Task[]> => {
      const r = await api.get(root + "/tasks" + query);
      expect(r.status(), await r.text()).toBe(200);
      return r.json();
    };
    const start = { siteId, inputHash, reason };
    expect(
      (
        await api.post(root + "/start", { ...start, inputHash: "0".repeat(64) })
      ).status(),
    ).toBe(409);
    expect(await tasks()).toHaveLength(0);
    async function open(view: Page) {
      await view.getByRole("button", { name: "Estoque", exact: true }).click();
      await view.getByLabel("Unidade de estoque").selectOption(siteId);
      await view.getByRole("button", { name: "Planta do armazém" }).click();
      await view
        .getByText("Planejar separação por reserva", { exact: true })
        .click();
      await view.getByLabel("Histórico de separação").selectOption(id);
    }
    await open(page);
    await page.getByLabel("Motivo do início").fill(reason);
    const result = page.waitForResponse((r) =>
      r.url().endsWith(root + "/start"),
    );
    await page.getByRole("button", { name: "Iniciar separação" }).click();
    const started = await result;
    expect(started.status(), await started.text()).toBe(200);
    expect((await api.post(root + "/start", start)).status()).toBe(409);
    expect(await sources()).toHaveLength(0);
    const steps = await tasks();
    expect(steps.map((t) => [t.tour, t.position, t.state])).toEqual([
      [1, 1, "READY"],
      [1, 2, "READY"],
    ]);
    const first = steps[0]!,
      last = steps[1]!;
    const url = (t: Task) => root + "/tasks/" + t.id;
    const scan = ({
      sku,
      lot,
      version,
      stockVersion,
      quantity,
    }: Task): Model["PickScan"] => ({
      siteId,
      sku,
      lot,
      version,
      stockVersion,
      quantity,
      reason,
    });
    expect((await worker.post(url(last), scan(last))).status()).toBe(409);
    for (const err of [
      { sku: "ERR" },
      { lot: "ERR" },
      { quantity: 4 },
      { quantity: 2, counted: 4 },
      { quantity: 2 },
    ]) {
      expect(
        (await worker.post(url(first), { ...scan(first), ...err })).status(),
      ).toBe(422);
    }
    expect(
      (
        await worker.post(url(first), {
          ...scan(first),
          stockVersion: first.stockVersion + 1,
        })
      ).status(),
    ).toBe(409);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Ver trajeto 1");
    await click("Inspecionar " + first.location);
    await click("3D");
    const scene = page.getByTestId("warehouse-canvas"),
      inspector = page.getByTestId("warehouse-inspector");
    await expect(scene).toHaveAttribute("data-route", id);
    const before = Number(await scene.getAttribute("data-cursor"));
    const detail = (sku: string) =>
      inspector.locator("article").filter({ hasText: sku });
    await expect(detail(first.sku)).toContainText("4 físicos · 3 reservados");
    const key = crypto.randomUUID();
    const submit = () => worker.create(url(first), scan(first), key);
    expect(await Promise.all([submit(), submit()])).toEqual([
      first.id,
      first.id,
    ]);
    expect((await worker.post(url(first), scan(first))).status()).toBe(409);
    const balances = async (t: Task) => {
      const list: Required<Model["Balance"]>[] = await (
        await api.get("inventory/balances" + query + "&lot=" + t.lot)
      ).json();
      return list.map((b) => [b.location, b.physical, b.reserved]).sort();
    };
    expect(await balances(first)).toEqual([
      [first.location, 1, 0],
      ["ST-01", 3, 3],
    ]);
    const current = (await (
      await api.get("warehouse/layout" + query)
    ).json()) as Required<Model["WarehouseLayout"]>;
    expect(current.cursor).toBe(before + 4);
    await expect(scene).toHaveAttribute("data-cursor", String(current.cursor));
    await expect(detail(first.sku)).toContainText("1 físicos · 0 reservados");
    await detail(first.sku).getByText("Rastreabilidade").click();
    await expect(detail(first.sku)).toContainText(first.stockId);
    await click("Tabela");
    await expect(detail(first.sku)).toContainText("1 físicos · 0 reservados");
    await click("ST-01");
    await expect(detail(first.sku)).toContainText("3 físicos · 3 reservados");
    await detail(first.sku).getByText("Rastreabilidade").click();
    const moved = (await tasks())[0]!;
    await expect(detail(first.sku)).toContainText(moved.stagedStock);
    await click("3D");
    await expect(scene).toHaveAttribute("data-cursor", String(current.cursor));
    await expect(detail(first.sku)).toContainText(moved.stagedStock);
    console.log(
      "TWIN-03 picking",
      id,
      before,
      current.cursor,
      first.stockId,
      moved.stagedStock,
    );
    const short = { ...scan(last), quantity: 2, counted: 3 };
    expect((await api.post(url(last), short)).status()).toBe(403);
    await worker.create(url(last), short);
    const old = (await tasks())[1]!;
    const oldApproval = "inventory/counts/" + old.countId + "/reconcile";
    const [source] = (await (
      await api.get("inventory/balances" + query + "&lot=" + last.lot)
    ).json()) as Required<Model["Balance"]>[];
    const extra = await api.create("reservations", {
      siteId,
      productId: source!.productId,
      quantity: 1,
      minutes: 10,
    });
    pending.add(extra);
    await release(extra);
    pending.delete(extra);
    expect(
      (
        await api.post(oldApproval, {
          siteId,
          reason,
          reservationId: last.reservationId,
        })
      ).status(),
    ).toBe(409);
    expect((await tasks())[1]).toMatchObject({
      state: "READY",
      countState: "STALE",
    });
    expect(await balances(last)).toEqual([[last.location, 4, 3]]);
    await open(operator);
    const form = operator.getByRole("form", { name: "Conferir coleta" });
    await form.getByLabel("SKU lido").fill(last.sku);
    await form.getByLabel("Lote lido").fill(last.lot);
    await form.getByLabel("Quantidade encontrada").fill("2");
    await form.getByLabel("Contagem física").fill("3");
    await form.getByLabel("Motivo da conferência").fill(reason);
    await operator
      .locator(".wh-execution")
      .screenshot({ path: "../../.local/pick-execution.png" });
    await form.getByRole("button", { name: "Registrar falta" }).click();
    await expect(
      operator.getByText("Falta em análise", { exact: true }),
    ).toBeVisible();
    const reported = (await tasks())[1]!;
    expect(reported).toMatchObject({
      state: "SHORT",
      counted: 3,
      found: 2,
      expected: 4,
      countState: "COUNTED",
    });
    expect(await balances(last)).toEqual([[last.location, 4, 3]]);
    expect((await report()).totals.pending).toEqual(initial.pending + 1);
    const approve = "inventory/counts/" + reported.countId + "/reconcile";
    expect((await worker.post(approve, { siteId, reason })).status()).toBe(403);
    expect((await api.post(approve, { siteId, reason })).status()).toBe(409);
    expect(
      (
        await api.post(approve, {
          siteId,
          reason,
          reservationId: first.reservationId,
        })
      ).status(),
    ).toBe(409);
    await expect(page.getByText(/Diferença -1 un/)).toBeVisible();
    await page
      .getByLabel("Justificativa do ajuste")
      .fill(reason, { timeout: 12000 });
    await page
      .locator(".wh-execution")
      .screenshot({ path: "../../.local/short-pick.png" });
    await page
      .getByRole("button", { name: "Aprovar ajuste e liberar reserva" })
      .click();
    await expect(page.getByText(/Falta reconciliada/)).toBeVisible();
    pending.delete(last.reservationId);
    expect((await api.post(approve, { siteId, reason })).status()).toBe(409);
    expect(await balances(last)).toEqual([[last.location, 3, 0]]);
    const after = await report();
    expect(after.totals).toMatchObject({
      staged: initial.staged + 1,
      approvedShort: initial.approvedShort + 1,
      pending: initial.pending,
      stale: initial.stale + 1,
    });
    expect(after.differences.filter((v) => v.taskId === last.id)).toMatchObject(
      [
        {
          sku: last.sku,
          expected: 4,
          counted: 3,
          found: 2,
          requested: 3,
          state: "RECONCILED",
        },
        { state: "STALE" },
      ],
    );
    await page.getByText("Indicadores do armazém", { exact: true }).click();
    const panel = page.locator(".wh-report");
    await expect(
      panel.getByRole("table", { name: "Ocupação por zona" }),
    ).toBeVisible();
    await expect(
      panel.getByRole("table", { name: "Divergências de separação" }),
    ).toContainText(last.sku);
    const accuracy =
      after.totals.staged / (after.totals.staged + after.totals.approvedShort);
    await expect(panel.locator("dl")).toContainText(
      accuracy.toLocaleString("pt-BR", {
        style: "percent",
        maximumFractionDigits: 2,
      }),
    );
    await panel.screenshot({ path: "../../.local/metrics28.png" });
    console.log(
      "WMS-06",
      after.totals.staged,
      "coletas,",
      after.totals.approvedShort,
      "faltas aprovadas,",
      after.totals.stale,
      "invalidadas, acurácia",
      accuracy,
    );
    await release(first.reservationId);
    pending.delete(first.reservationId);
    expect(await balances(first)).toEqual([
      [first.location, 1, 0],
      ["ST-01", 3, 0],
    ]);
    expect((await tasks()).map((t) => t.state)).toEqual([
      "CANCELLED",
      "CANCELLED",
    ]);
    console.log(
      "WMS-03",
      id,
      code,
      "2 confirmações concorrentes, 1 transferência de 3, falta de 1, saldo da origem 4/3 → 3/0 e staging 3/3 → 3/0.",
    );
  } finally {
    for (const id of pending)
      await api.post("reservations/" + id + "/release", { siteId, reason });
    await operator.close();
  }
});
