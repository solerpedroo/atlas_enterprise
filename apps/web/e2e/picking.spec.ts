import { expect, test } from "@playwright/test";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type Model = components["schemas"];
type Source = Required<Model["PickSource"]>;
test("ALG-06 | grafo físico e propostas calculadas a partir de reservas", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(85000);
  const api = client(request, await login(page)),
    code = "SEP-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
    reason = "Onda de separação";
  const siteId = await api.create("sites", {
    code,
    name: "Centro de separação",
    kind: "DC",
    zone: "America/Sao_Paulo",
    latitude: -23,
    longitude: -47,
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
      zMm: 0,
      yMm: 0,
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
  const reservations: string[] = [];
  const products: string[] = [];
  for (const i of [4, 1, 3, 2]) {
    const locationId = await place({
      kind: "BIN",
      code: "A-" + i,
      rack: "R" + i,
      tier: 1,
      xMm: i * 1000,
      temperature: "AMBIENT",
      maxMassG: 10000,
    });
    const productId = await api.create("products", {
      sku: code + "-" + i,
      name: "Componente " + i,
      uom: "UN",
      massG: 500,
      widthMm: 100,
      depthMm: 100,
      heightMm: 100,
      costCents: 250,
      safety: 0,
      leadDays: 2,
      packaging: "Caixa",
      temperature: "AMBIENT",
      maxStackG: 3000,
      perishable: false,
    });
    products.push(productId);
    await api.create("inventory/receipts", {
      siteId,
      locationId,
      lot: "P-" + i,
      quantity: 4,
      productId,
      reason,
      quarantine: false,
    });
    reservations.push(
      await api.create("reservations", {
        siteId,
        productId,
        quantity: 3,
        minutes: 60,
      }),
    );
  }
  const path = "warehouse/picking",
    query = "?siteId=" + siteId;
  const sources = async (): Promise<Source[]> => {
    const res = await api.get(path + "/sources" + query);
    expect(res.status(), await res.text()).toBe(200);
    return res.json();
  };
  const initial = await sources();
  expect(initial.map((s) => s.reservationId)).toEqual(reservations);
  const body = {
    siteId,
    layoutRevision: revision,
    staging,
    movements: initial.map((s) => s.movementId),
    maxMassG: 6000,
    maxVolumeMm3: 12000000,
    reason,
  };
  expect((await api.post(path, { ...body, layoutRevision: 1 })).status()).toBe(
    409,
  );
  expect(
    (
      await api.post(path, {
        ...body,
        movements: [...body.movements, body.movements[0]],
      })
    ).status(),
  ).toBe(400);
  const key = crypto.randomUUID();
  const submit = async (data: object, id?: string) => {
    const r = await api.post(path, data, id);
    expect(r.status(), await r.text()).toBe(202);
    return (await r.json()).id as string;
  };
  const job = await submit(body, key);
  expect(await submit(body, key)).toBe(job);
  const detail = async (id: string) => {
    const r = await api.get(path + "/" + id + query);
    expect(r.status(), await r.text()).toBe(200);
    return r.json();
  };
  const wait = async (id: string, state: string) => {
    await expect
      .poll(async () => (await detail(id)).job.state, { timeout: 24000 })
      .toBe(state);
    return detail(id);
  };
  const best = await wait(job, "SUCCEEDED");
  expect(best.result.inputHash).toBe(best.job.inputHash);
  expect(best.result.algorithmId).toBe("ALG-06");
  expect(best.result.baseline.distanceMm).toBe(12000);
  expect(best.result.proposal.distanceMm).toBe(8000);
  expect(best.result.proposal.tours[0]).toMatchObject({
    massG: 6000,
    volumeMm3: 12000000,
  });
  const partial = await wait(
    await submit({ ...body, maxMassG: 1400 }),
    "PARTIAL",
  );
  expect(partial.result.proposal.omitted).toHaveLength(4);
  const pair = await wait(
    await submit({ ...body, maxMassG: 3000 }),
    "SUCCEEDED",
  );
  expect(pair.result.proposal.tours).toHaveLength(2);
  expect(await sources()).toEqual(initial);
  const external = await browser.newPage();
  const outsider = client(request, await login(external, "admin.lab"));
  expect((await outsider.get(path + "/" + job + query)).status()).toBe(404);
  await external.close();
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Estoque");
  await page.getByLabel("Unidade de estoque").selectOption(siteId);
  await click("Planta do armazém");
  await page
    .getByText("Planejar separação por reserva", { exact: true })
    .click();
  await click("Selecionar página");
  await page.getByLabel("Capacidade por percurso (g)").fill("6000");
  await page.getByLabel("Volume por percurso (L)").fill("12");
  await page.getByLabel("Motivo do cálculo").fill(reason);
  const queued = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/" + path),
  );
  await click("Calcular percursos (4/128)");
  const newJob = (await (await queued).json()).id;
  await expect(
    page.getByText("Ordem de cadastro · 12 m", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Proposta · 8 m", { exact: true })).toBeVisible();
  await click("Ver trajeto 1");
  await expect(page.getByTestId("pick-path")).toHaveAttribute(
    "points",
    "500,2000 1500,2000 2500,2000 3500,2000 4500,2000 3500,2000 2500,2000 1500,2000 500,2000",
  );
  await click("3D");
  await expect(page.getByTestId("warehouse-canvas")).toHaveAttribute(
    "data-route",
    newJob,
  );
  await expect(
    page.getByTestId("warehouse-canvas").locator("canvas"),
  ).toBeVisible();
  const progress = page.getByRole("slider", { name: "Posição no percurso" });
  await expect(progress).toHaveValue("0");
  await click("Reproduzir prévia");
  await expect
    .poll(async () => Number(await progress.inputValue()))
    .toBeGreaterThan(80);
  await click("Pausar prévia");
  await click("Voltar à origem");
  await click("Próxima parada");
  await expect(progress).toHaveValue("1000");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(
    page.getByRole("button", { name: "Reproduzir prévia" }),
  ).toHaveCount(0);
  await click("Próxima parada");
  await expect(progress).toHaveValue("2000");
  await click("Vista superior");
  await expect(async () => {
    const canvas = page.getByTestId("warehouse-canvas").locator("canvas");
    await canvas.hover({ timeout: 1500 });
    await expect(page.getByRole("tooltip")).toContainText("C ·", {
      timeout: 600,
    });
  }).toPass({ timeout: 8500 });
  await page.mouse.move(0, 0);
  await page
    .locator(".wh-split")
    .screenshot({ path: "../../.local/pick-route.png" });
  await click("Próxima parada");
  await click("Próxima parada");
  await expect(progress).toHaveValue("4000");
  await click("Retornar à origem");
  await expect(progress).toHaveValue("8000");
  await page.getByLabel("Histórico de separação").selectOption(partial.job.id);
  await expect(progress).toHaveCount(0);
  await expect(page.getByText(/Excede a capacidade/)).toHaveCount(4);
  await api.create("reservations/" + reservations[0] + "/release", {
    siteId,
    reason,
  });
  expect((await api.post(path, body)).status()).toBe(409);
  for (const stale of [best, partial]) {
    const attempt = await api.post(path + "/" + stale.job.id + "/start", {
      siteId,
      reason,
      inputHash: stale.job.inputHash,
    });
    expect(attempt.status()).toBe(409);
  }
  expect((await detail(job)).result).toEqual(best.result);
  const customers: Required<Model["Partner"]>[] = await (
    await api.get("customers")
  ).json();
  const customerId = customers.find((c) => c.code === "DEST-01")!.id;
  const orders: string[] = [];
  for (const productId of products.slice(0, 2)) {
    const order = await api.create("orders", {
      customerId,
      siteId,
      mode: "DOMESTIC",
      priority: 1,
      promisedOn: "2098-06-01",
      terms: reason,
      partial: false,
      lines: [{ productId, quantity: 1 }],
    });
    await api.create("orders/" + order + "/confirm", { version: 1, reason });
    orders.push(order);
  }
  const parts = (await sources()).filter((s) => orders.includes(s.orderId));
  expect(parts).toHaveLength(2);
  const combined = await wait(
    await submit({ ...body, movements: parts.map((s) => s.movementId) }),
    "SUCCEEDED",
  );
  const wave = path + "/" + combined.job.id;
  const start = { siteId, inputHash: combined.job.inputHash, reason };
  const keyStart = crypto.randomUUID();
  expect(await api.create(wave + "/start", start, keyStart)).toBe(
    combined.job.id,
  );
  expect(await api.create(wave + "/start", start, keyStart)).toBe(
    combined.job.id,
  );
  const list = async (): Promise<Required<Model["PickStep"]>[]> =>
    (await api.get(wave + "/tasks" + query)).json();
  const tasks = await list();
  expect(tasks.map((t) => t.state)).toEqual(["READY", "READY"]);
  const orderOf = (index: number) =>
    parts.find((s) => s.movementId === tasks[index]!.movementId)!.orderId;
  expect(orderOf(0)).not.toEqual(orderOf(1));
  const cancel = async (index: number) =>
    api.create("orders/" + orderOf(index) + "/cancel", { version: 2, reason });
  const occupied = await api.post("warehouse/floor", {
    siteId,
    revision,
    widthMm: 8000,
    depthMm: 5100,
    heightMm: 4000,
    reason,
  });
  expect(occupied.status()).toBe(409);
  await cancel(1);
  expect((await list()).map((t) => t.state)).toEqual(["READY", "CANCELLED"]);
  await page
    .getByLabel("Histórico de separação")
    .selectOption(combined.job.id, { timeout: 22000 });
  const scan = page.getByRole("form", { name: "Conferir coleta" });
  await scan.getByLabel("SKU lido").fill(tasks[0]!.sku);
  await scan.getByLabel("Lote lido").fill(tasks[0]!.lot);
  await scan.getByLabel("Quantidade encontrada").fill("1");
  await scan.getByLabel("Motivo da conferência").fill(reason);
  await scan.getByRole("button", { name: "Confirmar coleta" }).click();
  await expect(
    page.getByText("Na pré-expedição", { exact: true }),
  ).toBeVisible();
  const state = async () => (await api.get("orders/" + orderOf(0))).json();
  expect((await state()).lines[0]).toMatchObject({
    quantity: 1,
    allocated: 1,
    backorder: 0,
  });
  await cancel(0);
  expect((await state()).lines[0].allocated).toBe(0);
  expect((await list()).map((t) => t.state)).toEqual([
    "CANCELLED",
    "CANCELLED",
  ]);
  console.log(
    "WMS-03 pedidos",
    combined.job.id,
    "2 pedidos, início idempotente, edição bloqueada e cancelamentos antes e depois da coleta.",
  );
  console.log(
    "ALG-06",
    siteId,
    job,
    best.job.inputHash,
    "4 reservas, 12000 → 8000 mm, duas viagens com limite de 3000 g, quatro omissões a 1400 g. Revisão antiga e reserva liberada 409.",
  );
});
