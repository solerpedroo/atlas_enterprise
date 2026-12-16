import { writeFileSync, readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Model = components["schemas"];
type Task = Required<Model["PutawayTask"]>;
type Bin = Required<Model["BinOption"]>;
test("WMS-02 | quarentena, giro, recusa, divisão, reserva e confirmação idempotente", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(85000);
  const api = client(request, await login(page));
  const sku = "PUT-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const siteId = await api.create("sites", {
    code: sku,
    name: "Docas do armazém",
    kind: "DC",
    zone: "America/Sao_Paulo",
    latitude: -23,
    longitude: -47,
  });
  const locationId = (await api.sites()).find(
    (s) => s.id === siteId,
  )!.mainLocation;
  const productId = await api.create("products", {
    sku,
    name: "Caixa unitária",
    uom: "UN",
    massG: 1000,
    widthMm: 200,
    depthMm: 200,
    heightMm: 200,
    costCents: 1500,
    safety: 0,
    leadDays: 1,
    packaging: "Caixa",
    temperature: "AMBIENT",
    maxStackG: 3000,
    perishable: false,
  });
  const reason = "Inspeção de recebimento";
  await api.create("warehouse/floor", {
    siteId,
    revision: 0,
    widthMm: 10000,
    depthMm: 6000,
    heightMm: 4000,
    reason,
  });
  const place = {
    siteId,
    area: "A",
    kind: "BIN",
    maxMassG: 6000,
    temperature: "AMBIENT",
    widthMm: 1000,
    depthMm: 1000,
    heightMm: 1000,
    xMm: 0,
    yMm: 0,
    zMm: 0,
    tier: 1,
    reason,
  };
  const loc = "warehouse/places";
  const near = await api.create(loc, {
    ...place,
    code: "A-01",
    rack: "A",
    revision: 1,
  });
  const far = await api.create(loc, {
    ...place,
    code: "B-01",
    rack: "B",
    xMm: 3000,
    revision: 2,
  });
  await api.create(loc, {
    ...place,
    code: "C-01",
    rack: "C",
    xMm: 1500,
    temperature: "CHILLED",
    revision: 3,
  });
  const queue = "warehouse/putaway";
  const rows = async (): Promise<Task[]> => {
    const r = await api.get(queue + "?siteId=" + siteId);
    expect(r.status(), await r.text()).toBe(200);
    return r.json();
  };
  expect(await rows()).toEqual([]);
  const lot = "ENTRADA";
  const stockId = await api.create("inventory/receipts", {
    siteId,
    locationId,
    productId,
    lot,
    quantity: 24,
    quarantine: true,
    reason,
  });
  const [t] = await rows();
  expect(t).toMatchObject({ stockId, available: 0, physical: 24, blocked: 24 });
  const path = queue + "/" + t!.id;
  const read = async (): Promise<{
    task: Task;
    options: Bin[];
    rejected: number;
    outflow30d: number;
  }> => {
    const r = await api.get(path + "?siteId=" + siteId);
    expect(r.status(), await r.text()).toBe(200);
    return r.json();
  };
  expect((await read()).options).toEqual([]);
  await api.create("inventory/inspections", {
    siteId,
    stockId,
    version: t!.stockVersion,
    quantity: 24,
    block: false,
    reason,
  });
  await api.create("inventory/issues", {
    siteId,
    stockId,
    quantity: 12,
    kind: "CONSUME",
    version: (await read()).task.stockVersion,
    reason,
  });
  const reservation = await api.create("reservations", {
    siteId,
    productId,
    quantity: 2,
    minutes: 15,
  });
  const first = await read();
  expect(first.outflow30d).toBe(12);
  expect(first.task.available).toBe(10);
  expect(first.options.map((o) => o.destination)).toEqual([near, far]);
  const command = (task: Task, destination: string, quantity: number) => ({
    siteId,
    stockVersion: task.stockVersion,
    version: task.version,
    layoutRevision: task.layoutRevision,
    reason,
    action: "ACCEPT",
    destination,
    quantity,
  });
  const invalid = command(first.task, near, 7);
  expect((await api.post(path, invalid)).status()).toBe(409);
  const otherPage = await browser.newPage();
  const other = client(request, await login(otherPage, "admin.lab"));
  expect((await other.get(path + "?siteId=" + siteId)).status()).toBe(404);
  await otherPage.close();
  await page.getByRole("button", { name: "Estoque", exact: true }).click();
  await page.getByLabel("Unidade de estoque").selectOption(siteId);
  await page.getByRole("button", { name: "Planta do armazém" }).click();
  await page
    .getByText("Endereçar recebimentos · MAIN", { exact: true })
    .click();
  const why = page.getByLabel("Motivo da decisão");
  await why.fill("Acesso à posição em limpeza");
  await page.getByRole("button", { name: "Recusar posição" }).click();
  await expect(
    page.getByRole("button", { name: "Confirmar 6 em B-01" }),
  ).toBeVisible();
  expect((await read()).rejected).toBe(1);
  expect((await api.post(path, command(first.task, near, 6))).status()).toBe(
    409,
  );
  await why.fill("Reposição liberada na posição alternativa");
  await page.getByRole("button", { name: "Confirmar 6 em B-01" }).click();
  const info = page.getByTestId("warehouse-inspector");
  await expect(info).toContainText("B-01");
  await expect(info).toContainText(lot);
  await expect(
    page.getByRole("button", { name: "Confirmar 4 em A-01" }),
  ).toBeVisible();
  await page
    .locator(".warehouse")
    .screenshot({ path: "../../.local/putaway.png" });
  const second = await read();
  expect(second.options).toHaveLength(1);
  const key = crypto.randomUUID(),
    accept = command(second.task, near, 4);
  const pair = await Promise.all([
    api.create(path, accept, key),
    api.create(path, accept, key),
  ]);
  expect(pair).toEqual([t!.id, t!.id]);
  expect((await api.post(path, accept)).status()).toBe(409);
  expect((await read()).task).toMatchObject({
    physical: 2,
    reserved: 2,
    available: 0,
  });
  const balances = async (): Promise<Required<Model["Balance"]>[]> =>
    (await api.get("inventory/balances?siteId=" + siteId)).json();
  const all = await balances();
  expect(all).toHaveLength(3);
  expect(all.reduce((a, b) => a + b.physical, 0)).toBe(12);
  expect(all.every((b) => b.lot === lot)).toBeTruthy();
  await api.create("reservations/" + reservation + "/release", {
    siteId,
    reason,
  });
  const last = await read();
  expect(last.options[0]!.quantity).toBe(2);
  await api.create(path, { ...command(last.task, near, 2), action: "REJECT" });
  expect((await read()).options).toEqual([]);
  const rejected = (await read()).task;
  await api.create(path, {
    siteId,
    action: "RESET",
    quantity: 0,
    reason,
    version: rejected.version,
    layoutRevision: rejected.layoutRevision,
    stockVersion: rejected.stockVersion,
  });
  await api.create(path, command((await read()).task, near, 2));
  expect(await rows()).toEqual([]);
  expect(
    (await balances()).filter((b) => b.physical).map((b) => b.physical),
  ).toEqual([6, 6]);
  const paths = [
    "inventory/balances?siteId=" + siteId,
    queue + "?siteId=" + siteId,
    ...[near, far].map((id) => "warehouse/places/" + id + "?siteId=" + siteId),
  ];
  const state = await Promise.all(
    paths.map(async (path) => (await api.get(path)).json()),
  );
  const { cursor, floor, places } = await (
    await api.get("warehouse/layout?siteId=" + siteId)
  ).json();
  writeFileSync(
    "../../.local/putaway-state.json",
    JSON.stringify({ paths, state, siteId, cursor, floor, places }),
  );
  console.log(
    "WMS-02",
    siteId,
    t!.id,
    stockId,
    "24 bloqueados, inspeção, consumo 12, reserva 2, alocações 6+4+2. Destino refrigerado excluído, repetição 200/200, versão antiga 409 e saldo final 12.",
  );
});

test("restart | planta, fila e saldos dos lotes endereçados", async ({
  page,
  request,
}) => {
  const api = client(request, await login(page));
  const saved = JSON.parse(
    readFileSync("../../.local/putaway-state.json", "utf8"),
  ) as {
    paths: string[];
    state: unknown[];
    siteId: string;
    cursor: number;
    floor: unknown;
    places: unknown[];
  };
  for (const [i, path] of saved.paths.entries()) {
    const res = await api.get(path);
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(saved.state[i]);
  }
  const res = await api.get("warehouse/layout?siteId=" + saved.siteId);
  expect(await res.json()).toMatchObject({
    cursor: saved.cursor,
    floor: saved.floor,
    places: saved.places,
  });
  console.log(
    "Endereçamento restaurado",
    saved.siteId,
    "cursor",
    saved.cursor,
    "posições",
    saved.places.length,
  );
});
