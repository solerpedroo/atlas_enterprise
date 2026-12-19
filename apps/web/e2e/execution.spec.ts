import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type Model = components["schemas"];
test("MFG-03 MFG-04 | apontamentos, baixa por lote, bloqueio e inspeção", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(120000);
  const api = client(request, await login(page));
  const other = await browser.newPage();
  const supervisor = client(request, await login(other, "producao.demo"));
  const { id: siteId, mainLocation: locationId } = (await api.sites()).find(
    (s) => s.code === "FAB-01",
  )!;
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
  const reason = "Produção " + suffix;
  const make = async (prefix: string, costCents: number) =>
    api.create("products", {
      sku: prefix + suffix,
      name: "Material de montagem",
      uom: "UN",
      massG: 100,
      widthMm: 100,
      heightMm: 100,
      depthMm: 100,
      packaging: "Caixa",
      temperature: "AMBIENT",
      maxStackG: 1000,
      costCents,
      safety: 0,
      leadDays: 2,
      perishable: false,
    });
  const productId = await make("FK", 2500),
    a = await make("FA", 500),
    b = await make("FB", 1000);
  const { today } = await (
    await api.get(
      "manufacturing/boms?siteId=" + siteId + "&productId=" + productId,
    )
  ).json();
  const bomId = await api.create("manufacturing/boms", {
    siteId,
    productId,
    uom: "UN",
    yieldBps: 10000,
    version: 0,
    effectiveFrom: today,
    reason,
    lines: [
      { componentId: a, uom: "UN", quantity: 2 },
      { componentId: b, uom: "UN", quantity: 1 },
    ],
  });
  const center = "EX-" + suffix;
  await supervisor.create("manufacturing/factory/machines", {
    siteId,
    code: center,
    center,
    capacity: 50,
    shifts: Array.from({ length: 7 }, (_, i) => ({
      weekday: i + 1,
      startMin: 0,
      endMin: 1440,
    })),
    reason,
  });
  const receive = (productId: string, quantity: number) =>
    api.create("inventory/receipts", {
      siteId,
      locationId,
      productId,
      lot: "MAT-" + suffix,
      quantity,
      quarantine: false,
      reason,
    });
  const balances = async (id: string): Promise<Required<Model["Balance"]>[]> =>
    await (
      await api.get("inventory/balances?siteId=" + siteId + "&productId=" + id)
    ).json();
  await receive(a, 52);
  await receive(b, 26);
  const start = Math.floor(Date.now() / 1000) * 1000 + 12000;
  const at = (s: number) => new Date(start + s * 1000).toISOString();
  const draft = {
    siteId,
    productId,
    bomId,
    family: "TEST",
    releaseAt: at(0),
    dueAt: at(1800),
    hardDue: true,
    reason,
  };
  const step = { center, unitS: 1, setupS: 0 };
  const order = (prefix: string, qty: number, multi = false) =>
    api.create("manufacturing/factory/orders", {
      ...draft,
      code: prefix + suffix,
      quantity: qty,
      steps: multi ? [step, step] : [step],
    });
  const failed = await order("QC-", 2, true),
    discarded = await order("SC-", 2),
    passed = await order("OK-", 20),
    cancel = await order("CN-", 2);
  const queue = await api.post("manufacturing/schedules", {
    siteId,
    origin: at(0),
    horizon: 1800,
    orders: [failed, discarded, passed, cancel],
    reason,
  });
  expect(queue.status()).toBe(202);
  const job = await queue.json(),
    uri = "manufacturing/schedules/" + job.id;
  await expect
    .poll(
      async () =>
        (await (await api.get(uri + "?siteId=" + siteId)).json()).job.state,
    )
    .toBe("SUCCEEDED");
  const decision = {
    siteId,
    revision: job.revision,
    inputHash: job.inputHash,
    reason,
  };
  await supervisor.create(uri + "/approve", decision);
  await supervisor.create(uri + "/release", decision);
  const path = (id: string) => "manufacturing/orders/" + id;
  const read = async (id: string) => {
    const r = await api.get(path(id) + "?siteId=" + siteId);
    expect(r.status(), await r.text()).toBe(200);
    return r.json();
  };
  const report = (
    id: string,
    version: number,
    action: string,
    stepId?: string,
    key?: string,
  ) =>
    supervisor.post(
      path(id) + "/report",
      { siteId, version, action, stepId, reason },
      key,
    );
  expect((await report(cancel, 2, "CANCEL")).status()).toBe(200);
  expect((await read(cancel)).order.stage).toBe("CANCELLED");
  expect((await balances(a))[0]).toMatchObject({
    physical: 52,
    reserved: 48,
    available: 4,
  });
  const bad = await read(failed),
    ok = await read(passed);
  expect((await report(failed, 2, "START", bad.tasks[1].id)).status()).toBe(
    409,
  );
  expect((await report(passed, 2, "START", ok.tasks[0].id)).status()).toBe(409);
  const close = async (
    id: string,
    version: number,
    good: number,
    scrap: number,
    lot: string,
  ) =>
    supervisor.post(path(id) + "/close", {
      siteId,
      version,
      good,
      scrap,
      lot,
      locationId,
      conversionCents: 10000,
      reason,
    });
  const click = (name: string) =>
    other.getByRole("button", { name, exact: true }).click();
  await click("Produção");
  await other
    .getByRole("combobox", { name: "Fábrica", exact: true })
    .selectOption(siteId);
  await click("Programar fábrica");
  const panel = other.getByRole("region", { name: "Execução da ordem" });
  const inspectOrder = async (code: string) => {
    const section = other.locator("section").filter({
      has: other.getByRole("heading", { name: "Ordens da fábrica" }),
    });
    const target = section.getByRole("button", {
      name: "Consultar " + code,
      exact: true,
    });
    const navigate = async (direction: "Próxima" | "Anterior") => {
      const control = section.getByRole("button", {
        name: direction,
        exact: true,
      });
      if (!(await control.isEnabled())) return false;
      const footer = section.locator("footer");
      const before = await footer.innerText();
      await control.click();
      await expect(footer).not.toHaveText(before);
      await expect(footer).toBeVisible();
      return true;
    };
    await expect(section).toBeVisible();
    if (!(await target.count())) {
      while (await navigate("Anterior")) {
        /* return to the first page */
      }
      while (!(await target.count()) && (await navigate("Próxima"))) {
        /* follow the factory order list */
      }
    }
    await expect(target).toBeVisible();
    await target.click();
  };
  const confirm = async () => {
    await panel.getByLabel("Justificativa da operação").fill(reason);
    await click("Confirmar ação");
    await expect(
      panel.getByRole("button", { name: "Confirmar ação" }),
    ).toHaveCount(0);
  };
  const runs = [
    { id: discarded, data: await read(discarded), qty: 2, pass: false },
    { id: failed, data: bad, qty: 2, pass: false },
    { id: passed, data: ok, qty: 20, pass: true },
  ].sort(
    (x, y) =>
      Date.parse(x.data.tasks[0].startsAt) -
      Date.parse(y.data.tasks[0].startsAt),
  );
  for (const run of runs) {
    const { id, data, qty, pass } = run;
    let version = 2;
    const lot = (pass ? "OK-" : id === failed ? "QC-" : "SC-") + suffix;
    for (const task of data.tasks) {
      const key = crypto.randomUUID();
      await expect
        .poll(
          async () =>
            (await report(id, version, "START", task.id, key)).status(),
          { timeout: 45000, intervals: [500, 1000] },
        )
        .toBe(200);
      expect((await report(id, version, "START", task.id, key)).status()).toBe(
        200,
      );
      version++;
      expect((await close(id, version, qty, 0, lot)).status()).toBe(409);
      if (pass) {
        const now = Math.floor(Date.now() / 1000);
        const active = await read(id);
        const fault = await supervisor.create("manufacturing/factory/stops", {
          siteId,
          machine: task.machine,
          kind: "FAULT",
          startsAt: new Date((now - 1) * 1000).toISOString(),
          endsAt: new Date((now + 5) * 1000).toISOString(),
          reason,
        });
        const impacts: Required<Model["Disruption"]>[] = await (
          await api.get("manufacturing/schedules/disruptions?siteId=" + siteId)
        ).json();
        expect(
          impacts.find((d) => d.id === fault)?.frozen,
        ).toBeGreaterThanOrEqual(1);
        expect((await report(id, version, "FINISH", task.id)).status()).toBe(
          409,
        );
        expect(await read(id)).toEqual(active);
        const shown = await (
          await api.get("manufacturing/scene?siteId=" + siteId)
        ).json();
        expect(
          shown.entities.find(
            (s: Model["Station"]) => s.metadataRef === task.machine,
          ),
        ).toMatchObject({ state: "fault", stopReason: reason });
      }
      expect((await report(id, version++, "PAUSE", task.id)).status()).toBe(
        200,
      );
      expect((await report(id, version, "FINISH", task.id)).status()).toBe(409);
      if (pass)
        expect((await report(id, version, "RESUME", task.id)).status()).toBe(
          409,
        );
      await expect
        .poll(
          async () => (await report(id, version, "RESUME", task.id)).status(),
          { timeout: 12000, intervals: [500] },
        )
        .toBe(200);
      version++;
      expect((await report(id, version++, "FINISH", task.id)).status()).toBe(
        200,
      );
    }
    expect((await close(id, version, qty, 1, lot)).status()).toBe(422);
    if (pass) {
      await inspectOrder(lot);
      await click("Encerrar ordem");
      await panel.getByLabel("Lote acabado").fill(lot);
      await panel.getByLabel("Transformação (centavos)").fill("10000");
      await confirm();
      version++;
      await expect(panel).toContainText("Aguardando inspeção");
      await expect(panel).toContainText("500,00");
      await panel.screenshot({ path: "../../.local/production-batch.png" });
    } else {
      const closed = await close(id, version++, 1, 1, lot);
      expect(closed.status(), await closed.text()).toBe(200);
    }
    const trace = await read(id);
    expect(trace.output).toMatchObject({
      lot,
      good: pass ? 20 : 1,
      scrap: pass ? 0 : 1,
      materialCents: qty * 2000,
      conversionCents: 10000,
      verdict: "PENDING",
    });
    expect(trace.indicators.oee).toBeNull();
    expect(trace.indicators.quality).toBeNull();
    expect(trace.indicators.pausedMs).toBeGreaterThan(0);
    expect(trace.indicators.runMs + trace.indicators.pausedMs).toBe(
      trace.indicators.elapsedMs,
    );
    expect(trace.indicators.plannedUnits).toBe(qty);
    expect(trace.inputs).toHaveLength(2);
    expect(
      trace.inputs.map((input: Model["SourceLot"]) => input.quantity),
    ).toEqual([qty * 2, qty]);
    const source = trace.inputs[0],
      raw = (await balances(a))[0]!;
    expect(
      (
        await api.post("inventory/issues/" + source.consumeId + "/returns", {
          siteId,
          stockId: source.stockId,
          quantity: 1,
          version: raw.version,
          reason,
        })
      ).status(),
    ).toBe(409);
    const output = (await balances(productId)).find((s) => s.lot === lot)!;
    expect(output).toMatchObject({
      available: 0,
      blocked: pass ? 20 : 1,
      physical: pass ? 20 : 1,
    });
    const bypass = {
      siteId,
      stockId: output.id,
      version: output.version,
      block: false,
      quantity: 1,
      reason,
    };
    expect((await api.post("inventory/inspections", bypass)).status()).toBe(
      409,
    );
    if (!pass) await inspectOrder(lot);
    await click(pass ? "Aprovar lote" : "Reprovar lote");
    await confirm();
    await expect(panel).toContainText(pass ? "Aprovado" : "Reprovado");
    if (!pass)
      await panel.screenshot({ path: "../../.local/production-failure.png" });
    const metrics = panel.getByRole("region", { name: "Indicadores da ordem" });
    await expect(metrics).toContainText("OEE");
    await expect(metrics).toContainText("N/A");
    await metrics.getByText(/Origem, perdas/).click();
    await expect(metrics.getByRole("table")).toContainText(
      data.tasks[0].machine,
    );
    await click("Fechar detalhes");
    const result = await read(id);
    expect(result.indicators).toMatchObject({
      quality: pass ? 1 : 0,
      accepted: pass ? qty : 0,
      scrap: pass ? 0 : 1,
      oee: null,
      issue: pass ? "CALENDAR_OR_TIME" : "INVALID_RATE",
    });
    expect(result.output.verdict).toBe(pass ? "PASSED" : "FAILED");
    if (!pass) {
      expect(result.output.incidentId).toBeTruthy();
      expect((await api.post("inventory/inspections", bypass)).status()).toBe(
        409,
      );
    }
    expect(
      (await balances(productId)).find((s) => s.lot === lot),
    ).toMatchObject({ available: pass ? 20 : 0, blocked: pass ? 0 : 1 });
  }
  const disposition = async (
    id: string,
    action: string,
    version: number,
    costCents = 0,
    key?: string,
  ) =>
    supervisor.post(
      path(id) + "/quality",
      { siteId, version, action, costCents, reason },
      key,
    );
  const totals = async () =>
    (await (await api.get("manufacturing/scene?siteId=" + siteId)).json())
      .totals;
  const before = await totals();
  const original = await read(failed);
  const version = original.order.version;
  expect((await disposition(failed, "ACCEPT", version)).status()).toBe(409);
  expect((await disposition(failed, "REWORK", version, 2)).status()).toBe(422);
  expect(
    (
      await disposition(passed, "SCRAP", (await read(passed)).order.version)
    ).status(),
  ).toBe(409);
  await inspectOrder("QC-" + suffix);
  await click("Iniciar retrabalho");
  await confirm();
  await expect(panel).toContainText("Em retrabalho");
  expect((await disposition(failed, "SCRAP", version + 1)).status()).toBe(409);
  await click("Finalizar retrabalho");
  await panel.getByLabel("Custo do retrabalho (centavos)").fill("345");
  await confirm();
  await expect(panel).toContainText("Aguardando reinspeção");
  expect(
    (await balances(productId)).find((s) => s.lot === "QC-" + suffix),
  ).toMatchObject({ available: 0, blocked: 1 });
  expect(await totals()).toEqual({
    ...before,
    pending: before.pending + 1,
    failed: before.failed - 1,
  });
  await click("Reprovar reinspeção");
  await confirm();
  await expect(panel).toContainText("Reprovado na reinspeção");
  expect(await totals()).toEqual(before);
  await click("Iniciar retrabalho");
  await confirm();
  await click("Finalizar retrabalho");
  await panel.getByLabel("Custo do retrabalho (centavos)").fill("155");
  await confirm();
  await click("Aprovar reinspeção");
  await confirm();
  await expect(panel).toContainText("Liberado após retrabalho");
  await expect(panel).toContainText("145,00");
  await panel.screenshot({ path: "../../.local/rework.png" });
  const recovered = await read(failed);
  expect(recovered.output).toEqual(original.output);
  expect(
    recovered.qualityHistory.map((e: Model["QualityStep"]) => e.action),
  ).toEqual([
    "REWORK",
    "FINISH_REWORK",
    "REJECT_AGAIN",
    "REWORK",
    "FINISH_REWORK",
    "ACCEPT",
  ]);
  expect(recovered.indicators.quality).toBe(0);
  expect(
    (await balances(productId)).find((s) => s.lot === "QC-" + suffix),
  ).toMatchObject({ available: 1, blocked: 0, physical: 1 });
  expect(
    (await disposition(failed, "SCRAP", recovered.order.version)).status(),
  ).toBe(409);
  const scrapVersion = (await read(discarded)).order.version;
  const key = crypto.randomUUID();
  const [one, two] = await Promise.all([
    disposition(discarded, "SCRAP", scrapVersion, 0, key),
    disposition(discarded, "SCRAP", scrapVersion, 0, key),
  ]);
  expect([one.status(), two.status()]).toEqual([200, 200]);
  expect((await read(discarded)).qualityHistory).toHaveLength(1);
  expect(await totals()).toEqual({
    ...before,
    failed: before.failed - 2,
    passed: before.passed + 1,
    scrap: before.scrap + 1,
  });
  expect(
    (await balances(productId)).find((s) => s.lot === "SC-" + suffix),
  ).toMatchObject({ physical: 0, blocked: 0, available: 0 });
  expect(
    (await disposition(discarded, "REWORK", scrapVersion + 1)).status(),
  ).toBe(409);
  console.log(
    "MFG-04 retrabalho",
    failed,
    "345 + 155 centavos, duas reinspeções e uma unidade recuperada. Descarte",
    discarded,
    "duas solicitações idempotentes, saldo zero.",
  );
  expect((await balances(a))[0]).toMatchObject({ physical: 4, reserved: 0 });
  expect((await balances(b))[0]).toMatchObject({ physical: 2, reserved: 0 });
  await other.close();
  console.log(
    "MFG-04",
    passed,
    failed,
    "40 A + 20 B, material padrão 40000 + transformação 10000 centavos, 20 aprovados. Segunda ordem com refugo e ocorrência. Cancelamento devolveu 4 A e 2 B.",
  );
});
