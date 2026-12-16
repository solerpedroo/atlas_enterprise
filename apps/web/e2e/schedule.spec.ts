import { test, expect } from "@playwright/test";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type Model = components["schemas"];
const factory = "manufacturing/factory",
  schedules = "manufacturing/schedules";
test("MFG-02 | calendário, alternativas, conflito, versão e acesso por fábrica", async ({
  page,
  browser,
  request,
}) => {
  page.setDefaultTimeout(6000);
  const api = client(request, await login(page));
  const code = "SCH-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const siteId = await api.create("sites", {
    code,
    name: "Linha de montagem",
    kind: "FACTORY",
    latitude: -23,
    longitude: -47,
    zone: "America/Sao_Paulo",
  });
  const floor = async () =>
    await (await api.get(factory + "?siteId=" + siteId)).json();
  const items: Required<Model["Product"]>[] = [];
  for (let i = 0; i < 100; i++) {
    const rows = await (await api.get("products?page=" + i)).json();
    items.push(...rows);
    if (rows.length < 50) break;
  }
  const find = (sku: string) => items.find((p) => p.sku === sku)!.id;
  const productId = find("KIT-A");
  const bomPath = "manufacturing/boms";
  const { today } = await (
    await api.get(bomPath + "?siteId=" + siteId + "&productId=" + productId)
  ).json();
  const reason = "Programar montagem";
  const recipe = {
    siteId,
    productId,
    uom: "UN",
    effectiveFrom: today,
    version: 0,
    yieldBps: 10000,
    reason,
    lines: [
      { componentId: find("COMP-A"), uom: "UN", quantity: 2 },
      { componentId: find("COMP-B"), uom: "UN", quantity: 1 },
    ],
  };
  const bomId = await api.create(bomPath, recipe);
  const shifts = Array.from({ length: 7 }, (_, i) => ({
    weekday: i + 1,
    startMin: 360,
    endMin: 840,
  }));
  const machine = {
    siteId,
    code: "P-01",
    center: "PROCESSO",
    capacity: 20,
    shifts,
    reason,
  };
  const create = factory + "/machines";
  expect(
    (
      await api.post(create, { ...machine, shifts: [...shifts, shifts[0]] })
    ).status(),
  ).toBe(422);
  await api.create(create, machine);
  await api.create(create, { ...machine, code: "P-02" });
  await api.create(create, { ...machine, code: "M-01", center: "MONTAGEM" });
  const at = (s: number) =>
    new Date(
      Date.parse(today + "T09:00:00Z") + 86400000 + s * 1000,
    ).toISOString();
  const draft = {
    siteId,
    productId,
    bomId,
    code: "OP-01",
    family: "KIT",
    quantity: 20,
    releaseAt: at(0),
    dueAt: at(3540),
    hardDue: true,
    steps: [
      { center: "PROCESSO", setupS: 120, unitS: 30 },
      { center: "MONTAGEM", setupS: 60, unitS: 45 },
    ],
    reason,
  };
  const orderPath = factory + "/orders";
  expect(
    (
      await api.post(orderPath, {
        ...draft,
        steps: [draft.steps[0], { ...draft.steps[1], center: "OUTRA" }],
      })
    ).status(),
  ).toBe(409);
  expect((await floor()).orders).toEqual([]);
  const first = await api.create(orderPath, draft);
  const second = await api.create(orderPath, {
    ...draft,
    code: "OP-02",
    dueAt: at(3600),
    quantity: 10,
  });
  await api.create(bomPath, { ...recipe, version: 1, yieldBps: 9900 });
  expect(
    (await api.post(orderPath, { ...draft, code: "OP-03" })).status(),
  ).toBe(409);
  expect((await floor()).orders).toMatchObject([
    { bomId, bomVersion: 1, stage: "DRAFT" },
    { bomId, bomVersion: 1, stage: "DRAFT" },
  ]);
  const stop = {
    siteId,
    machine: "P-01",
    kind: "FAULT",
    startsAt: at(-60),
    endsAt: at(3600),
    reason: "Falha do sensor",
  };
  await api.create(factory + "/stops", stop);
  const command = {
    siteId,
    origin: at(0),
    horizon: 3600,
    orders: [first, second],
    reason,
  };
  const submit = async (key = crypto.randomUUID()) => {
    const r = await api.post(schedules, command, key);
    expect(r.status(), await r.text()).toBe(202);
    return r.json();
  };
  const read = async (id: string) => {
    const r = await api.get(schedules + "/" + id + "?siteId=" + siteId);
    expect(r.status(), await r.text()).toBe(200);
    return r.json();
  };
  const key = crypto.randomUUID(),
    job = await submit(key);
  expect((await submit(key)).id).toBe(job.id);
  expect(
    (await api.post(schedules, { ...command, orders: [first] }, key)).status(),
  ).toBe(409);
  expect(
    (await api.post(schedules, { ...command, horizon: 3599 })).status(),
  ).toBe(422);
  await expect
    .poll(async () => (await read(job.id)).job.state)
    .toBe("SUCCEEDED");
  const original = await read(job.id);
  expect(original.proposal).toMatchObject({
    inputHash: job.inputHash,
    algorithmId: "ALG-02",
    status: "OPTIMAL",
    score: { tardinessS: 0, makespanS: 1920 },
  });
  expect(original.proposal.slots).toHaveLength(4);
  expect(
    original.proposal.slots.map((s: Model["Slot"]) => s.machine).sort(),
  ).toEqual(["M-01", "M-01", "P-02", "P-02"]);
  await api.create(factory + "/stops", {
    ...stop,
    machine: "P-02",
    kind: "MAINTENANCE",
    reason: "Revisão preventiva",
  });
  const conflict = await submit();
  expect(conflict.revision).toBe(job.revision + 1);
  await expect
    .poll(async () => (await read(conflict.id)).job.state)
    .toBe("INFEASIBLE");
  expect((await read(conflict.id)).proposal).toMatchObject({
    missing: [first, second],
    slots: [],
  });
  expect(await read(job.id)).toEqual(original);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const open = async () => {
    await button("Produção");
    await page
      .getByRole("combobox", { name: "Fábrica", exact: true })
      .selectOption(siteId);
    await button("Programar fábrica");
    await expect(
      page.getByText("Nenhum cronograma viável", { exact: false }),
    ).toBeVisible();
  };
  await open();
  const version = page.getByLabel("Versão do plano");
  await version.selectOption(job.id);
  const chart = page.getByRole("group", { name: "Gantt por máquina" });
  await expect(chart.getByRole("button")).toHaveCount(4);
  await expect(page.getByText("1920 s", { exact: true })).toBeVisible();
  await chart.getByRole("button", { name: /OP-01 · 2 em M-01/ }).click();
  await expect(
    page.getByRole("heading", { name: "OP-01 · Operação 2" }),
  ).toBeVisible();
  await expect(page.locator(".operation")).toContainText(
    "20 × KIT-A · Lista V1",
  );
  await expect(page.locator(".operation")).toContainText("09:17:00");
  await expect(page.locator(".operation")).toContainText("09:32:00");
  await expect(
    chart.getByRole("button", { name: /OP-01 · 2 em M-01/ }),
  ).toHaveCSS("background-color", "rgb(89, 217, 196)");
  await page.screenshot({
    path: "../../.local/factory-gantt.png",
    fullPage: true,
  });
  await button("Comparar com EDD");
  await expect(page.getByText("2130 s", { exact: true })).toBeVisible();
  await button("Voltar à proposta");
  await page.getByText("Consultar tabela de operações").click();
  await expect(page.locator("details table tbody tr")).toHaveCount(4);
  await page.reload();
  await open();
  await version.selectOption(job.id);
  await expect(chart.getByRole("button")).toHaveCount(4);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: "../../.local/factory-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await button("Cadastrar máquina");
  const form = page.locator("form");
  await form.getByLabel("Máquina").fill("P-03");
  await form.getByLabel("Centro de trabalho").fill("PROCESSO");
  await form.getByLabel("Capacidade por lote").fill("50");
  await form.getByLabel("Sáb").check();
  await form.getByLabel("Dom").check();
  await form.getByLabel("Início 1").fill("06:00");
  await form.getByLabel("Fim 1").fill("14:00");
  await form.getByLabel("Motivo").fill("Equipamento disponível");
  await button("Confirmar");
  await expect(page.getByText("Máquina cadastrada.")).toBeVisible();
  await button("Criar ordem");
  await form.getByLabel("Código da ordem").fill("OP-03");
  await form.getByLabel("Família").fill("KIT");
  await form.getByLabel("Quantidade").fill("5");
  await form.getByLabel("Início UTC").fill(at(0).slice(0, 16));
  await form.getByLabel("Entrega UTC").fill(at(3600).slice(0, 16));
  await form.getByLabel("Centro da operação 1").selectOption("PROCESSO");
  await form.getByLabel("Segundos por unidade 1").fill("60");
  await form.getByLabel("Preparação em segundos 1").fill("60");
  await form.getByLabel("Motivo").fill(reason);
  await button("Confirmar");
  await expect(page.getByText("Ordem em rascunho selecionada.")).toBeVisible();
  await button("Calcular cronograma (1)");
  await form.getByLabel("Horizonte em horas").fill("1");
  await form.getByLabel("Motivo").fill(reason);
  await button("Confirmar");
  await expect(
    chart.getByRole("button", { name: /OP-03 · 1 em P-03/ }),
  ).toBeVisible();
  await expect(page.locator(".operation")).toContainText("Lista V2");
  await expect(page.getByText("360 s", { exact: true })).toBeVisible();
  await button("Registrar parada");
  await form.getByLabel("Máquina").selectOption("P-03");
  await form.getByLabel("Início UTC").fill(at(0).slice(0, 16));
  await form.getByLabel("Fim UTC").fill(at(3600).slice(0, 16));
  await form.getByLabel("Motivo").fill("Inspeção periódica");
  await button("Confirmar");
  await expect(
    page.getByText("Parada registrada.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText("Inspeção periódica")).toBeVisible();
  const other = await browser.newPage();
  const supervisor = client(request, await login(other, "producao.demo"));
  expect((await supervisor.get(factory + "?siteId=" + siteId)).status()).toBe(
    404,
  );
  expect(
    (
      await supervisor.get(schedules + "/" + job.id + "?siteId=" + siteId)
    ).status(),
  ).toBe(404);
  const assigned = (await supervisor.sites()).find((s) => s.code === "FAB-01")!;
  expect(
    (await supervisor.get(factory + "?siteId=" + assigned.id)).status(),
  ).toBe(200);
  await other.close();
  console.log(
    "ALG-02",
    job.id,
    code,
    "4 operações, 1920 s, duas paradas, versão anterior preservada, acesso externo 404",
  );
});
