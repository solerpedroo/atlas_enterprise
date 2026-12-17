import { exerciseLoad } from "./load";
import { test, expect } from "@playwright/test";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type M = components["schemas"];
type Pick = Required<M["PickStep"]>;
type Source = Required<M["PackSource"]>;
test("WMS-04 WMS-05 WMS-06 TMS-02 | coleta comercial, lacre, etiqueta, reabertura e invalidação", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(96000);
  page.setDefaultTimeout(8500);
  const api = client(request, await login(page));
  const reason = "Conferência do volume",
    prefix = "CX-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const siteId = await api.create("sites", {
    code: prefix,
    kind: "DC",
    name: "Centro de embalagem",
    longitude: -47,
    latitude: -23,
    zone: "America/Sao_Paulo",
  });
  await api.create("warehouse/floor", {
    siteId,
    revision: 0,
    widthMm: 8000,
    depthMm: 5000,
    heightMm: 4000,
    reason,
  });
  let revision = 1;
  const place = (data: object) =>
    api.create("warehouse/places", {
      siteId,
      revision: revision++,
      area: "A",
      xMm: 0,
      yMm: 0,
      zMm: 0,
      widthMm: 1000,
      depthMm: 1000,
      heightMm: 1000,
      reason,
      ...data,
    });
  await place({
    kind: "AISLE",
    code: "C",
    zMm: 1000,
    widthMm: 8000,
    depthMm: 2000,
  });
  const staging = await place({
    kind: "STAGING",
    code: "ST",
    zMm: 3000,
    temperature: "AMBIENT",
    maxMassG: 200000,
  });
  const dockId = await place({
    kind: "DOCK",
    code: "D-01",
    xMm: 2000,
    zMm: 3000,
  });
  const customers: Required<M["Partner"]>[] = await (
    await api.get("customers")
  ).json();
  const customerId = customers.find((c) => c.code === "DEST-01")!.id;
  const lines = [];
  for (const n of [1, 2]) {
    const locationId = await place({
      kind: "BIN",
      code: "B-" + n,
      rack: "R" + n,
      tier: 1,
      xMm: n * 1000,
      temperature: "AMBIENT",
      maxMassG: 50000,
    });
    const productId = await api.create("products", {
      sku: prefix + "-" + n,
      name: "Material de embalagem " + n,
      uom: "UN",
      massG: 100,
      widthMm: 100,
      heightMm: 100,
      depthMm: 100,
      costCents: 200,
      safety: 0,
      leadDays: 1,
      packaging: "Caixa",
      temperature: "AMBIENT",
      maxStackG: 200,
      perishable: false,
    });
    await api.create("inventory/receipts", {
      siteId,
      locationId,
      productId,
      lot: "L-" + n,
      quantity: 8,
      reason,
      quarantine: false,
    });
    lines.push({ productId, quantity: n === 1 ? 8 : 4 });
  }
  const order = await api.create("orders", {
    customerId,
    siteId,
    mode: "DOMESTIC",
    promisedOn: "2097-01-02",
    priority: 2,
    terms: reason,
    partial: false,
    lines,
  });
  await api.create("orders/" + order + "/confirm", { version: 1, reason });
  const query = "?siteId=" + siteId,
    path = "warehouse/picking",
    packages = "warehouse/packages";
  const ready = async (): Promise<Source[]> => {
    const res = await api.get(packages + "/sources" + query);
    expect(res.status(), await res.text()).toBe(200);
    return res.json();
  };
  const sourced: Required<M["PickSource"]>[] = await (
    await api.get(path + "/sources" + query)
  ).json();
  expect(sourced).toHaveLength(2);
  const plan = await api.post(path, {
    siteId,
    layoutRevision: revision,
    staging,
    movements: sourced.map((s) => s.movementId),
    maxMassG: 5000,
    maxVolumeMm3: 16000000,
    reason,
  });
  expect(plan.status(), await plan.text()).toBe(202);
  const { id, inputHash } = (await plan.json()) as Required<M["PickJob"]>;
  const wave = path + "/" + id;
  await expect
    .poll(async () => (await (await api.get(wave + query)).json()).job.state, {
      timeout: 25000,
    })
    .toBe("SUCCEEDED");
  await api.create(wave + "/start", { siteId, inputHash, reason });
  const steps: Pick[] = await (await api.get(wave + "/tasks" + query)).json();
  expect(await ready()).toEqual([]);
  for (const t of steps)
    await api.create(wave + "/tasks/" + t.id, {
      siteId,
      sku: t.sku,
      lot: t.lot,
      quantity: t.quantity,
      version: t.version,
      stockVersion: t.stockVersion,
      reason,
    });
  const tasks = await ready();
  expect(tasks.map((s) => s.quantity).sort()).toEqual([4, 8]);
  const source = tasks.find((s) => s.quantity === 8)!;
  const item = (s: Source, quantity: number) => ({
    taskId: s.taskId,
    version: s.version,
    quantity,
  });
  const input = {
    siteId,
    kind: "BOX",
    widthMm: 200,
    depthMm: 200,
    heightMm: 300,
    tareG: 60,
    maxGrossG: 1260,
    maxStackG: 1000,
    fragile: false,
    orientation: "UPRIGHT",
    items: [item(source, 6)],
    reason,
  };
  for (const [change, status] of [
    [{ items: [] }, 400],
    [{ items: [item(source, 1), item(source, 1)] }, 400],
    [{ items: [item(source, 9)] }, 409],
    [{ widthMm: 99 }, 422],
    [{ maxGrossG: 659 }, 422],
    [{ fragile: true, maxStackG: 0 }, 422],
    [{ fragile: true }, 422],
    [{ orientation: "INVALID" }, 400],
  ] as const)
    expect((await api.post(packages, { ...input, ...change })).status()).toBe(
      status,
    );
  const key = crypto.randomUUID();
  const create = () => api.create(packages, input, key);
  const [first, replay] = await Promise.all([create(), create()]);
  expect(replay).toBe(first);
  expect((await api.post(packages, input)).status()).toBe(409);
  expect(
    (await api.post(packages, { ...input, kind: "PALLET" }, key)).status(),
  ).toBe(409);
  const detail = async (unit: string) => {
    const result = await api.get(packages + "/" + unit + query);
    expect(result.status(), await result.text()).toBe(200);
    return result.json() as Promise<Required<M["PackageDetail"]>>;
  };
  const sealed = await detail(first);
  expect(sealed.unit).toMatchObject({
    grossG: 660,
    orderId: order,
    eligible: true,
    state: "SEALED",
    version: 1,
  });
  expect(sealed.items).toMatchObject([
    {
      sku: source.sku,
      lot: source.lot,
      quantity: 6,
      stagedStock: source.stagedStock,
    },
  ]);
  expect(sealed.code).toBe("ATLAS-HU-" + first + "-V1");
  expect(sealed.qr.length).toBeGreaterThan(20);
  expect((await ready()).find((s) => s.taskId === source.taskId)).toMatchObject(
    { packed: 6, quantity: 8 },
  );
  const other = await browser.newPage();
  const outsider = client(request, await login(other, "admin.lab"));
  expect((await outsider.get(packages + "/" + first + query)).status()).toBe(
    404,
  );
  expect((await outsider.get("warehouse/report" + query)).status()).toBe(404);
  await other.close();
  const docks = "warehouse/docks",
    slots = docks + "/slots",
    visits = docks + "/visits";
  async function read<T>(url: string): Promise<T[]> {
    const response = await api.get(url + query);
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  }
  const candidates = () => read<Required<M["DockOrder"]>>(docks + "/orders");
  const queue = () => read<Required<M["DockVisit"]>>(visits);
  const calendar = () => read<Required<M["DockSlot"]>>(slots);
  const now = Date.now();
  const stamp = (minutes: number) =>
    new Date(now + minutes * 60000).toISOString();
  const window = {
    siteId,
    dockId,
    startsAt: stamp(5),
    endsAt: stamp(35),
    maxGrossG: 1260,
    maxVolumeMm3: 12000000,
    reason,
  };
  expect(await candidates()).toEqual([]);
  expect((await api.post(slots, { ...window, dockId: staging })).status()).toBe(
    409,
  );
  expect(
    (await api.post(slots, { ...window, endsAt: stamp(4) })).status(),
  ).toBe(422);
  const concurrent = await Promise.all([
    api.post(slots, window),
    api.post(slots, window),
  ]);
  expect(concurrent.map((r) => r.status()).sort()).toEqual([200, 409]);
  const slotId = (await concurrent.find((r) => r.ok())!.json()).id as string;
  const small = await api.create(slots, {
    ...window,
    startsAt: stamp(35),
    endsAt: stamp(60),
    maxGrossG: 1259,
  });
  const narrow = await api.create(slots, {
    ...window,
    startsAt: stamp(60),
    endsAt: stamp(80),
    maxVolumeMm3: 11999999,
  });
  expect(await calendar()).toHaveLength(3);
  const booking = {
    siteId,
    slotId,
    slotVersion: 1,
    orderId: order,
    orderVersion: 2,
    reason,
  };
  expect((await api.post(visits, booking)).status()).toBe(409);
  const reopen = packages + "/" + first + "/reopen";
  expect(
    (await api.post(reopen, { siteId, version: 2, reason })).status(),
  ).toBe(409);
  await api.create(reopen, { siteId, version: 1, reason });
  expect((await detail(first)).qr).toEqual([]);
  expect((await detail(first)).unit.state).toBe("REOPENED");
  expect(
    (await api.post(reopen, { siteId, version: 1, reason })).status(),
  ).toBe(409);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Estoque");
  await page.getByLabel("Unidade de estoque").selectOption(siteId);
  await click("Planta do armazém");
  const metrics = page.getByText("Indicadores do armazém", { exact: true });
  await metrics.click();
  const panel = page.locator(".wh-report");
  await expect(panel.locator("dl")).toContainText("100%");
  for (const [label, ratio] of [
    ["Massa em A", 1600 / 300000],
    ["Volume em A", 16000000 / 3000000000],
  ] as const) {
    const value = await panel
      .getByLabel(label, { exact: true })
      .getAttribute("value");
    expect(Number(value)).toBeCloseTo(ratio, 10);
  }
  await panel.getByLabel("Período").selectOption("1");
  await expect(
    panel
      .locator("dl div")
      .filter({ hasText: "Coletas por hora" })
      .locator("dd"),
  ).toHaveText("2");
  await metrics.click();
  await page.getByText("Embalagem e etiquetas", { exact: true }).click();
  for (const s of tasks)
    await page
      .getByLabel("Embalar " + s.sku + " lote " + s.lot)
      .fill(String(s.quantity));
  const form = page.getByRole("form", { name: "Novo volume" });
  await form
    .getByRole("combobox", { name: "Embalagem", exact: true })
    .selectOption("PALLET");
  await form.getByLabel("Largura externa").fill("200");
  await form.getByLabel("Profundidade externa").fill("200");
  await form.getByLabel("Altura externa").fill("300");
  await form.getByLabel("Tara (g)").fill("60");
  await form.getByLabel("Limite bruto").fill("1260");
  await form.getByLabel("Orientação no transporte").selectOption("UPRIGHT");
  await form.getByLabel("Carga suportada").fill("1000");
  await form.getByLabel("Motivo da embalagem").fill(reason);
  const closing = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/" + packages),
  );
  await click("Lacrar volume");
  const closed = await closing;
  expect(closed.status(), await closed.text()).toBe(200);
  const fromUi = (await closed.json()).id as string;
  const sticker = page.getByTestId("package-label");
  await expect(sticker).toContainText("ATLAS-HU-" + fromUi + "-V1");
  await expect(sticker).toContainText("Palete · Lacrado · 1.260 g");
  for (const s of tasks)
    await expect(sticker).toContainText(
      s.sku + " · Lote " + s.lot + " · " + s.quantity + " UN",
    );
  await expect(
    sticker.getByRole("img", { name: "QR do volume" }),
  ).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(sticker).toBeVisible();
  await expect(
    page.getByText("Histórico de volumes", { exact: true }),
  ).toBeHidden();
  await sticker.screenshot({ path: "../../.local/label27.png" });
  await page.emulateMedia({ media: "screen" });
  await page.getByText("Rastreabilidade do volume", { exact: true }).click();
  await expect(page.locator(".wh-unit")).toContainText(source.stagedStock);
  expect(await candidates()).toMatchObject([
    { orderId: order, grossG: 1260, packages: 1, volumeMm3: 12000000 },
  ]);
  for (const tooSmall of [small, narrow])
    expect(
      (await api.post(visits, { ...booking, slotId: tooSmall })).status(),
    ).toBe(422);
  await page.getByText("Docas e fila de carregamento", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "Janela disponível" })
    .selectOption(slotId);
  await page.getByLabel("Motivo · Agendar pedido").fill(reason);
  const enqueue = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/" + visits),
  );
  await click("Agendar pedido");
  const booked = await enqueue;
  expect(booked.status(), await booked.text()).toBe(200);
  const initialVisit = (await booked.json()).id as string;
  const load = page.getByTestId("dock-load");
  await expect(load).toContainText("0 de 1 conferidos");
  await load
    .getByLabel("Código da etiqueta")
    .fill("ATLAS-HU-" + fromUi + "-V1");
  await load.getByLabel("Motivo · Conferir volume").fill(reason);
  await click("Conferir volume");
  await expect(load).toContainText("Pronto para expedição");
  await expect(load).toContainText("1 de 1 conferidos");
  await expect(load).toContainText("Conferido em");
  await page
    .locator(".wh-docks")
    .screenshot({ path: "../../.local/dock28.png" });
  expect(
    (
      await api.post(slots + "/" + slotId + "/cancel", {
        siteId,
        version: 1,
        reason,
      })
    ).status(),
  ).toBe(409);
  expect((await api.post(visits, booking)).status()).toBe(409);
  const invalidated = await exerciseLoad(
    browser,
    request,
    api,
    siteId,
    initialVisit,
    fromUi,
  );
  await page.getByLabel("Motivo da reabertura").fill(reason);
  await click("Reabrir volume");
  await expect(sticker).toContainText("Reaberto");
  await expect(sticker.getByRole("img")).toHaveCount(0);
  expect((await detail(fromUi)).unit.state).toBe("REOPENED");
  expect(await queue()).toMatchObject([
    { id: initialVisit, state: "INVALID", version: 3 },
  ]);
  await invalidated();
  const fresh = await ready();
  expect(fresh.every((s) => s.packed === 0)).toBe(true);
  const all = {
    ...input,
    kind: "PALLET",
    items: fresh.map((s) => item(s, s.quantity)),
  };
  const race = await Promise.all([
    api.post(packages, all),
    api.post(packages, all),
  ]);
  expect(race.map((r) => r.status()).sort()).toEqual([200, 409]);
  const unit = (await race.find((r) => r.ok())!.json()).id as string;
  const final = await detail(unit);
  expect(final.unit).toMatchObject({
    grossG: 1260,
    tareG: 60,
    kind: "PALLET",
    eligible: true,
  });
  expect(final.items).toHaveLength(2);
  expect(await ready()).toEqual([]);
  const soon = Date.now() + 6000;
  booking.slotId = await api.create(slots, {
    ...window,
    startsAt: stamp(-1),
    endsAt: new Date(soon).toISOString(),
  });
  const enqueueKey = crypto.randomUUID();
  const visit = await api.create(visits, booking, enqueueKey);
  expect(await api.create(visits, booking, enqueueKey)).toBe(visit);
  expect(await read(visits + "/" + visit)).toMatchObject([
    { unitId: unit, location: "ST", grossG: 1260 },
  ]);
  const check = visits + "/" + visit + "/verify";
  const body = { siteId, version: 1, reason, code: final.code };
  expect(
    (
      await api.post(check, { ...body, code: "ATLAS-HU-" + fromUi + "-V1" })
    ).status(),
  ).toBe(422);
  const keyScan = crypto.randomUUID();
  expect(
    await Promise.all([
      api.create(check, body, keyScan),
      api.create(check, body, keyScan),
    ]),
  ).toEqual([visit, visit]);
  expect((await api.post(check, body)).status()).toBe(409);
  expect((await queue()).find((x) => x.id === visit)).toMatchObject({
    verified: 1,
    state: "READY",
    version: 2,
  });
  expect(
    (await (await api.get("orders/" + order)).json()).lines
      .map((x: { allocated: number }) => x.allocated)
      .sort(),
  ).toEqual([4, 8]);
  const report = async () =>
    (await (await api.get("warehouse/report" + query)).json()) as Required<
      M["WarehouseMetrics"]
    >;
  expect((await report()).totals).toMatchObject({
    staged: 2,
    approvedShort: 0,
    packages: 3,
    checks: 2,
  });
  await expect
    .poll(async () => (await report()).overdue, { timeout: 12000 })
    .toMatchObject([{ kind: "DOCK", id: visit, location: "D-01" }]);
  console.log("WMS-06 duas coletas, três lacres, dois QR e uma doca vencida.");
  await api.create("orders/" + order + "/cancel", { version: 2, reason });
  expect((await queue()).find((x) => x.id === visit)).toMatchObject({
    state: "INVALID",
    version: 3,
  });
  expect((await report()).overdue).toEqual([]);
  await api.create(slots + "/" + slotId + "/cancel", {
    siteId,
    version: 1,
    reason,
  });
  expect(await calendar()).toHaveLength(2);
  console.log(
    "WMS-05",
    visit,
    "janelas concorrentes 200/409, intervalos contíguos, massa e volume 422, QR inválido 422, preparação única e invalidação.",
  );
  expect((await detail(unit)).unit).toMatchObject({
    state: "VOID",
    eligible: false,
    version: 2,
  });
  expect((await detail(unit)).qr).toEqual([]);
  expect(
    (
      await api.post(packages + "/" + unit + "/reopen", {
        siteId,
        version: 2,
        reason,
      })
    ).status(),
  ).toBe(409);
  expect(await ready()).toEqual([]);
  console.log(
    "WMS-04",
    siteId,
    unit,
    "12 un., 2 lotes, 1260 g, corrida 200/409, cancelamento invalidou QR e liberou reservas.",
  );
});
