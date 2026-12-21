import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Run = Required<M["QuayRun"]>;
const path = "port/quay",
  state = "../../.local/quay.json";

test("PRT-04 ALG-07 | agendamento real, concorrência e bloqueio de navio", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(110000);
  page.setDefaultTimeout(12000);
  const adminPage = await browser.newPage();
  const op = client(request, await login(page, "porto.demo"));
  const admin = client(request, await login(adminPage));
  const siteId = (await admin.sites()).find(
    (s) => s.code === (process.env.ATLAS_QUAY_SITE ?? "PORT-01"),
  )!.id;
  const code = "CAIS-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
    reason = "Programação de teste no cais";
  const vesselId = await op.create("port/assets", {
    siteId,
    reason,
    kind: "VESSEL",
    code,
    lengthMm: 150000,
    teu: 20,
  });
  let anchor = Date.UTC(2034, 4, 15);
  for (let index = 0; index < 100; index++) {
    const response = await op.get(
      "port/calls?siteId=" + siteId + "&page=" + index,
    );
    expect(response.status()).toBe(200);
    const past: Required<M["PortCall"]>[] = await response.json();
    for (const call of past)
      if (call.code.startsWith("CAIS-"))
        anchor = Math.max(anchor, Date.parse(call.endsAt) + 3600000);
    if (past.length < 50) break;
  }
  const instant = (s: number) => new Date(anchor + s * 1000).toISOString();
  const setup = async (i: number, start: number, end: number) => {
    const callId = await op.create("port/calls", {
      siteId,
      reason,
      vesselId,
      code: code + "-" + i,
      startsAt: instant(start),
      endsAt: instant(end),
    });
    const box = await op.create("port/containers", {
      siteId,
      reason,
      code: "CX-" + code + "-" + i,
      feet: 20,
      heightMm: 2591,
      tareG: 2100000,
      grossG: 18000000,
    });
    return { callId, containerIds: [box], secondsPerLift: 60 };
  };
  const a = await setup(1, 0, 60),
    b = await setup(2, 0, 60),
    c = await setup(3, 3600, 3900),
    d = await setup(4, 3601, 3611);
  const history = async () => {
    const r = await op.get(path + "?siteId=" + siteId);
    expect(r.status()).toBe(200);
    return (await r.json()) as Run[];
  };
  const ready = async (id: string) => {
    await expect
      .poll(async () => (await history()).find((x) => x.id === id)?.state, {
        timeout: 20000,
      })
      .toMatch(/^(SUCCEEDED|INFEASIBLE)$/);
    return (await history()).find((x) => x.id === id)!;
  };
  const plan = (service: typeof a) => ({ siteId, services: [service], reason });
  const approve = (runId: string) => ({ siteId, runId, reason });
  expect(
    (await op.post(path, { siteId, services: [a, a], reason })).status(),
  ).toBe(422);
  const key = crypto.randomUUID();
  const first = await op.create(path, plan(a), key);
  expect(await op.create(path, plan(a), key)).toBe(first);
  expect((await op.post(path, plan(b), key)).status()).toBe(409);
  const actual = await ready(first);
  expect(actual.result).toMatchObject({
    algorithmId: "ALG-07-QUAY",
    status: "OPTIMAL",
    score: { waitingS: 0, movements: 1, makespanS: 60 },
  });
  expect((await op.post(path + "/approve", approve(first))).status()).toBe(403);
  const second = await op.create(path, plan(b));
  expect((await ready(second)).state).toBe("SUCCEEDED");
  const keys = [crypto.randomUUID(), crypto.randomUUID()];
  const ids = [first, second];
  const replies = await Promise.all(
    ids.map((id, i) => admin.post(path + "/approve", approve(id), keys[i])),
  );
  expect(replies.map((r) => r.status()).sort()).toEqual([200, 409]);
  const winner = replies.findIndex((r) => r.status() === 200);
  expect(
    await admin.create(path + "/approve", approve(ids[winner]!), keys[winner]),
  ).toBe(ids[winner]);
  const loser = winner === 0 ? b : a;
  const blocked = await ready(await op.create(path, plan(loser)));
  expect(blocked.result).toMatchObject({
    status: "INFEASIBLE",
    missing: [loser.callId],
    allocations: [],
  });
  expect(
    (await admin.post(path + "/approve", approve(blocked.id))).status(),
  ).toBe(409);
  const own = await admin.create(path, plan(c));
  await ready(own);
  expect((await admin.post(path + "/approve", approve(own))).status()).toBe(
    403,
  );
  await page.reload();
  await page
    .getByRole("combobox", { name: "Terminal", exact: true })
    .selectOption(siteId);
  await page.getByRole("button", { name: "Planejar escalas" }).click();
  for (const s of [c, d]) {
    await page
      .getByRole("combobox", { name: "Escala solicitada", exact: true })
      .selectOption(s.callId);
    await page.getByLabel("Contêineres na ordem").selectOption(s.containerIds);
    await page.getByLabel("Segundos por içamento").fill(s === c ? "60" : "10");
    await page.getByRole("button", { name: "Incluir na proposta" }).click();
  }
  await page.getByLabel("Motivo do cálculo").fill(reason);
  const pending = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/" + path),
  );
  await page.getByRole("button", { name: "Calcular agenda" }).click();
  const response = await pending;
  expect(response.status()).toBe(200);
  const id = (await response.json()).id as string;
  const final = await ready(id);
  expect(final.result).toMatchObject({
    status: "OPTIMAL",
    baseline: [],
    score: { waitingS: 11, movements: 2, makespanS: 71 },
  });
  await adminPage.getByRole("button", { name: "Porto", exact: true }).click();
  await adminPage
    .getByRole("combobox", { name: "Terminal", exact: true })
    .selectOption(siteId);
  const proposal = adminPage
    .locator("details")
    .filter({ hasText: code + "-4" });
  await proposal.locator("summary").click();
  await expect(proposal.getByRole("table")).toBeVisible();
  await proposal.getByRole("button", { name: "Aprovar agenda" }).click();
  await proposal.getByLabel("Motivo da aprovação").fill(reason);
  await proposal.getByRole("button", { name: "Confirmar reserva" }).click();
  await expect(proposal.locator("summary")).toContainText("Aprovada");
  await proposal.screenshot({ path: "../../.local/quay-approved.png" });
  const approved = (await history()).find((r) => r.id === id);
  const query = "port/forecast?siteId=" + siteId + "&callId=" + d.callId;
  for (const delay of [-1, 604801])
    expect((await op.get(query + "&delayS=" + delay)).status()).toBe(400);
  expect(
    (
      await op.get(
        "port/forecast?siteId=" +
          siteId +
          "&callId=" +
          loser.callId +
          "&delayS=1",
      )
    ).status(),
  ).toBe(404);
  const study = proposal.getByRole("region", {
    name: "Simulação de atraso de berço",
  });
  await study.getByLabel("Escala afetada").selectOption(d.callId);
  const simulate = async (seconds: number) => {
    await study.getByLabel("Atraso em segundos").fill(String(seconds));
    const pending = adminPage.waitForResponse((r) =>
      r.url().endsWith(query + "&delayS=" + seconds),
    );
    await study.getByRole("button", { name: "Simular atraso" }).click();
    const result = await pending;
    expect(result.status(), await result.text()).toBe(200);
    return (await result.json()) as Required<M["QuayImpact"]>[];
  };
  const before = await simulate(0);
  expect(before).toMatchObject([
    { callId: d.callId, delayS: 0, outcome: "NO_MANIFEST" },
  ]);
  const impact = await simulate(5);
  expect(impact).toMatchObject([
    { callId: d.callId, delayS: 5, outcome: "MISSED_CALL" },
    { callId: c.callId, delayS: 5, outcome: "NO_MANIFEST" },
  ]);
  for (const [i, row] of impact.entries()) {
    expect(Date.parse(row.endAt)).toBe(anchor + (i === 0 ? 3616 : 3676) * 1000);
    expect(Date.parse(row.plannedEnd)).toBe(Date.parse(row.endAt) - 5000);
    expect(row.forecastEta == null).toBe(true);
  }
  await expect(
    study.getByRole("cell", { name: "Escala perdida" }),
  ).toBeVisible();
  await study.screenshot({ path: "../../.local/quay-forecast.png" });
  expect(await simulate(0)).toEqual(before);
  expect((await history()).find((r) => r.id === id)).toEqual(approved);
  console.log(
    "PRT-06 Atraso de 5 s propagado à segunda escala, primeira janela perdida e agenda aprovada inalterada.",
  );
  expect((await admin.post(path + "/approve", approve(id))).status()).toBe(409);
  expect((await op.post(path, plan(c))).status()).toBe(409);
  writeFileSync(
    state,
    JSON.stringify({ id, siteId, code, inputHash: final.inputHash }),
  );
  await adminPage.close();
  console.log(
    "ALG-07",
    code,
    final.inputHash,
    "aprovação 200/409, navio ocupado inviável, autoaprovação 403, CP-SAT 2 movimentos, espera 11 s, fim 71 s.",
  );
});

test("restart | persistência da agenda de cais", async ({ page, request }) => {
  const op = client(request, await login(page, "porto.demo"));
  const { id, siteId, code, inputHash } = JSON.parse(
    readFileSync(state, "utf8"),
  );
  await page
    .getByRole("combobox", { name: "Terminal", exact: true })
    .selectOption(siteId);
  const reply = await op.get(path + "?siteId=" + siteId);
  expect(reply.status()).toBe(200);
  expect(await reply.json()).toContainEqual(
    expect.objectContaining({
      id,
      approved: true,
      inputHash,
      state: "SUCCEEDED",
    }),
  );
  await expect(
    page.locator("summary").filter({ hasText: code + "-4" }),
  ).toContainText("Aprovada");
  console.log("ALG-07", code, inputHash, "agenda aprovada preservada");
});
