import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type Model = components["schemas"];
const base = "manufacturing/",
  path = base + "schedules";
test("MFG-03 | duas alçadas, calendário obsoleto e reserva FEFO atômica", async ({
  browser,
  request,
  page,
}) => {
  const admin = client(request, await login(page));
  const supervisorPage = await browser.newPage();
  const supervisor = client(
    request,
    await login(supervisorPage, "producao.demo"),
  );
  const { id: siteId, mainLocation: locationId } = (await admin.sites()).find(
    (s) => s.code === "FAB-01",
  )!;
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
  const reason = "Montagem controlada " + suffix;
  const product = async (prefix: string, costCents: number) =>
    admin.create("products", {
      sku: prefix + suffix,
      name: "Peça de montagem",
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
  const productId = await product("ZK", 2500),
    a = await product("ZA", 500),
    b = await product("ZB", 1000);
  const { today } = await (
    await admin.get(base + "boms?siteId=" + siteId + "&productId=" + productId)
  ).json();
  const at = (seconds: number) =>
    new Date(
      Date.parse(today + "T12:00:00Z") + 86400000 + seconds * 1000,
    ).toISOString();
  const bomId = await admin.create(base + "boms", {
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
  const machine = "M-" + suffix;
  await supervisor.create(base + "factory/machines", {
    siteId,
    code: machine,
    center: machine,
    capacity: 25,
    shifts: Array.from({ length: 7 }, (_, i) => ({
      weekday: i + 1,
      startMin: 360,
      endMin: 900,
    })),
    reason,
  });
  const draft = {
    siteId,
    productId,
    bomId,
    family: "TEST",
    code: "WO-" + suffix,
    quantity: 20,
    releaseAt: at(0),
    dueAt: at(3600),
    hardDue: true,
    steps: [{ center: machine, unitS: 10, setupS: 60 }],
    reason,
  };
  const id = await admin.create(base + "factory/orders", draft);
  const balance = async (p: string): Promise<Required<Model["Balance"]>[]> =>
    await (
      await admin.get("inventory/balances?siteId=" + siteId + "&productId=" + p)
    ).json();
  const receive = (
    productId: string,
    lot: string,
    quantity: number,
    quarantine = false,
    expiresOn?: string,
  ) =>
    admin.create("inventory/receipts", {
      siteId,
      locationId,
      productId,
      quantity,
      quarantine,
      lot: lot + suffix,
      expiresOn,
      reason,
    });
  await receive(a, "LAST", 35);
  await receive(a, "FIRST", 10, false, at(86400).slice(0, 10));
  await receive(a, "EXPIRED", 100, false, today);
  await receive(b, "BLOCKED", 20, true);
  await receive(b, "OPEN", 5);
  async function submit(order: string) {
    const r = await admin.post(path, {
      siteId,
      origin: at(0),
      horizon: 3600,
      orders: [order],
      reason,
    });
    expect(r.status(), await r.text()).toBe(202);
    const job: Required<Model["ScheduleJob"]> = await r.json();
    const uri = path + "/" + job.id;
    const read = async () =>
      await (await admin.get(uri + "?siteId=" + siteId)).json();
    await expect.poll(async () => (await read()).job.state).toBe("SUCCEEDED");
    const body = {
      siteId,
      revision: job.revision,
      inputHash: job.inputHash,
      reason,
    };
    return { job, uri, body, read };
  }
  const early = await submit(id);
  expect((await admin.post(early.uri + "/approve", early.body)).status()).toBe(
    403,
  );
  expect(
    (await supervisor.post(early.uri + "/release", early.body)).status(),
  ).toBe(409);
  await supervisor.create(early.uri + "/approve", early.body);
  await supervisor.create(base + "factory/stops", {
    siteId,
    machine,
    kind: "FAULT",
    startsAt: at(0),
    endsAt: at(70),
    reason,
  });
  expect(
    (await supervisor.post(early.uri + "/release", early.body)).status(),
  ).toBe(409);
  const { job, uri, body, read } = await submit(id);
  expect((await read()).proposal.slots[0]).toMatchObject({
    start: 70,
    end: 330,
    machine,
  });
  expect(
    (
      await supervisor.post(uri + "/approve", {
        ...body,
        inputHash: "0".repeat(64),
      })
    ).status(),
  ).toBe(409);
  const button = (name: string) =>
    supervisorPage.getByRole("button", { name, exact: true }).click();
  await button("Produção");
  await supervisorPage
    .getByRole("combobox", { name: "Fábrica", exact: true })
    .selectOption(siteId);
  await button("Programar fábrica");
  await supervisorPage.getByLabel("Versão do plano").selectOption(job.id);
  await supervisorPage.getByLabel("Motivo da decisão").fill(reason);
  await button("Aprovar cronograma");
  await expect(
    supervisorPage.getByRole("button", { name: "Liberar ordens" }),
  ).toBeVisible();
  const release = uri + "/release";
  expect((await supervisor.post(release, body)).status()).toBe(409);
  expect((await balance(a)).every((p) => p.reserved === 0)).toBeTruthy();
  expect((await balance(b)).every((p) => p.reserved === 0)).toBeTruthy();
  await receive(b, "REST", 15);
  const keys = [crypto.randomUUID(), crypto.randomUUID()];
  const race = await Promise.all(
    keys.map((k) => supervisor.post(release, body, k)),
  );
  expect(race.map((r) => r.status()).sort()).toEqual([200, 409]);
  const key = keys[race.findIndex((r) => r.status() === 200)]!;
  expect(await supervisor.create(release, body, key)).toBe(job.id);
  expect(
    (
      await supervisor.post(
        release,
        { ...body, reason: "Repetição alterada" },
        key,
      )
    ).status(),
  ).toBe(409);
  const raw = await balance(a);
  expect(raw.find((p) => p.lot === "FIRST" + suffix)).toMatchObject({
    physical: 10,
    reserved: 10,
  });
  expect(raw.find((p) => p.lot === "LAST" + suffix)).toMatchObject({
    physical: 35,
    reserved: 30,
  });
  expect(raw.find((p) => p.lot === "EXPIRED" + suffix)).toMatchObject({
    physical: 100,
    reserved: 0,
  });
  expect((await balance(b)).reduce((n, p) => n + p.reserved, 0)).toBe(20);
  expect(await balance(productId)).toEqual([]);
  expect(
    await (await supervisor.get(release + "?siteId=" + siteId)).json(),
  ).toMatchObject({ applied: true, approved: true, author: false });
  const next = await admin.create(base + "factory/orders", {
    ...draft,
    code: "NEXT-" + suffix,
  });
  const later = await submit(next);
  expect((await later.read()).proposal.slots[0].start).toBe(330);
  await supervisorPage.close();
  console.log(
    "MFG-03",
    job.id,
    "aprovação independente, calendário 409, saldo 409, corrida 200/409, 40 A + 20 B reservados, nenhum acabado, próxima operação em 330 s",
  );
});
