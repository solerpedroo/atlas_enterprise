import { readFileSync, writeFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
const state = "../../.local/terminal.json";
async function list<T>(api: ReturnType<typeof client>, path: string) {
  const all: T[] = [];
  for (let page = 0; page < 100; page++) {
    const reply = await api.get(
      "port/" + path + (path.includes("?") ? "&" : "?") + "page=" + page,
    );
    expect(reply.status(), await reply.text()).toBe(200);
    const rows: T[] = await reply.json();
    all.push(...rows);
    if (rows.length < 50) return all;
  }
  throw Error("Paginação de teste excedida");
}

test("PRT-01 | terminal, compatibilidade e isolamento do operador", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(90000);
  const headers = await login(page, "porto.demo");
  const api = client(request, headers);
  const terminals = await list<Required<M["TerminalSite"]>>(api, "terminals");
  const siteId = terminals.find((s) => s.code === "PORT-01")!.id;
  expect(
    terminals.every((t) => ["PORT-01", "PORT-02"].includes(t.code)),
  ).toBeTruthy();
  const query = "?siteId=" + siteId;
  await expect(page.getByRole("button", { name: "Pedidos" })).toHaveCount(0);
  for (const path of [
    "orders",
    "sites",
    "jobs",
    "audit",
    "transport/fleet" + query + "&kind=DRIVER",
  ])
    expect((await api.get(path)).status(), path).toBe(403);
  expect((await api.get("port/assets" + query + "&page=-1")).status()).toBe(
    400,
  );
  expect(
    (await api.get("port/assets?siteId=" + crypto.randomUUID())).status(),
  ).toBe(404);
  const reason = "Validação sintética do porto",
    code = "LAB-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const asset = { reason, siteId, code, kind: "YARD" };
  expect((await api.post("port/assets", { ...asset, lanes: 1 })).status()).toBe(
    422,
  );
  expect(
    (
      await api.post("port/assets", { ...asset, kind: "GATE", lanes: 0 })
    ).status(),
  ).toBe(400);
  const key = crypto.randomUUID();
  const yardId = await api.create("port/assets", asset, key);
  expect(await api.create("port/assets", asset, key)).toBe(yardId);
  expect(
    (
      await api.post("port/assets", { ...asset, code: code + "B" }, key)
    ).status(),
  ).toBe(409);
  const gate = await api.create("port/assets", {
    ...asset,
    kind: "GATE",
    lanes: 2,
  });
  await api.create("port/assets", { ...asset, kind: "CRANE", liftG: 32000000 });
  await api.create("port/assets", {
    ...asset,
    kind: "BERTH",
    lengthMm: 220000,
  });
  const vesselId = await api.create("port/assets", {
    ...asset,
    kind: "VESSEL",
    lengthMm: 180000,
    teu: 700,
  });
  const block = {
    siteId,
    code,
    yardId,
    bays: 3,
    rows: 2,
    tiers: 4,
    feet: 20,
    maxHeightMm: 2591,
    maxGrossG: 30000000,
    reason,
  };
  expect(
    (await api.post("port/blocks", { ...block, yardId: gate })).status(),
  ).toBe(409);
  expect((await api.post("port/blocks", { ...block, tiers: 0 })).status()).toBe(
    400,
  );
  const second = terminals.find((s) => s.code === "PORT-02");
  if (second)
    expect(
      (await api.post("port/blocks", { ...block, siteId: second.id })).status(),
    ).toBe(409);
  const blockId = await api.create("port/blocks", block);
  const call = {
    siteId,
    code,
    vesselId,
    startsAt: "2031-01-01T00:00:00Z",
    endsAt: "2031-01-01T12:00:00Z",
    reason,
  };
  expect(
    (await api.post("port/calls", { ...call, vesselId: yardId })).status(),
  ).toBe(409);
  expect(
    (await api.post("port/calls", { ...call, endsAt: call.startsAt })).status(),
  ).toBe(422);
  const callId = await api.create("port/calls", call);
  const box = {
    siteId,
    code: "CX-" + code,
    feet: 20,
    heightMm: 2591,
    tareG: 2150000,
    grossG: 30000000,
    reason,
  };
  expect(
    (
      await api.post("port/containers", { ...box, code: "CERTIFICADO" })
    ).status(),
  ).toBe(400);
  for (const patch of [{ feet: 30 }, { heightMm: 1 }, { grossG: 2149999 }])
    expect(
      (await api.post("port/containers", { ...box, ...patch })).status(),
    ).toBe(422);
  const matches = async (id: string) =>
    (
      await list<Required<M["PortBlock"]>>(
        api,
        "blocks" + query + "&containerId=" + id,
      )
    ).find((b) => b.id === blockId);
  for (const patch of [
    { heightMm: 2896 },
    { grossG: 30000001 },
    { feet: 40 },
  ]) {
    const other = {
      ...box,
      ...patch,
      code: box.code + "-" + Object.keys(patch)[0]!.toUpperCase(),
    };
    expect(
      await matches(await api.create("port/containers", other)),
    ).toBeUndefined();
  }
  const competing = { ...box, code: box.code + "-RACE" };
  const replies = await Promise.all([
    api.post("port/containers", competing),
    api.post("port/containers", competing),
  ]);
  expect(replies.map((r) => r.status()).sort()).toEqual([200, 409]);
  if (second)
    expect(
      (
        await api.post("port/containers", { ...competing, siteId: second.id })
      ).status(),
    ).toBe(409);
  await page.getByRole("button", { name: "Novo cadastro" }).click();
  await page.getByLabel("Código interno após").fill(code);
  await page.getByLabel("Massa bruta (kg)").fill("30000");
  await page.getByLabel("Tara (kg)").fill("2150");
  await page.getByLabel("Motivo").fill(reason);
  const response = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && r.url().endsWith("/port/containers"),
  );
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  const saved = await response;
  expect(saved.status()).toBe(200);
  const { id } = await saved.json();
  await expect(page.getByRole("status")).toHaveText(
    "Cadastro confirmado · " + box.code,
  );
  expect(await matches(id)).toMatchObject({ slots: 24, code });
  const selector = page.getByLabel("Compatibilidade por contêiner");
  await selector.selectOption(id);
  const card = page
    .getByRole("article")
    .filter({ hasText: code + " / " + code });
  await expect(card).toContainText("24 posições");
  await expect(
    page.getByRole("article").filter({ hasText: "B40" }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("cell", { name: box.code, exact: true }),
  ).toBeVisible();
  await selector.selectOption(id);
  await expect(card).toBeVisible();
  await page.screenshot({
    path: "../../.local/port-registry.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  const audit = await browser.newPage(),
    driver = await browser.newPage(),
    other = await browser.newPage();
  const [ha, hd, hb] = await Promise.all([
    login(audit, "auditor.demo"),
    login(driver, "motorista.demo"),
    login(other, "admin.lab"),
  ]);
  expect((await client(request, ha).get("port/assets" + query)).status()).toBe(
    200,
  );
  expect((await client(request, ha).post("port/assets", asset)).status()).toBe(
    403,
  );
  expect((await client(request, hd).get("port/terminals")).status()).toBe(403);
  expect((await client(request, hb).get("port/blocks" + query)).status()).toBe(
    404,
  );
  expect(
    (
      await client(request, {
        ...hb,
        "X-Tenant-ID": headers["X-Tenant-ID"],
      }).get("port/blocks" + query)
    ).status(),
  ).toBe(403);
  await audit.getByRole("button", { name: "Porto", exact: true }).click();
  await expect(
    audit.getByRole("cell", { name: box.code, exact: true }),
  ).toBeVisible();
  await expect(
    audit.getByRole("button", { name: "Novo cadastro" }),
  ).toHaveCount(0);
  await Promise.all([audit.close(), driver.close(), other.close()]);
  writeFileSync(
    state,
    JSON.stringify({ siteId, id, code, blockId, callId, vesselId }),
  );
  console.log(
    "PRT-01",
    code,
    "24 posições, 20 pés no limite, 40 pés, +1 g e altura rejeitados, disputa 200/409, papéis 403 e isolamento 404.",
  );
});

test("restart | terminal, escala e compatibilidade física", async ({
  page,
  request,
}) => {
  const api = client(request, await login(page, "porto.demo"));
  const { siteId, id, code, blockId, callId, vesselId } = JSON.parse(
    readFileSync(state, "utf8"),
  );
  const query = "?siteId=" + siteId;
  expect(
    await list<M["PortContainer"]>(api, "containers" + query),
  ).toContainEqual(
    expect.objectContaining({
      id,
      code: "CX-" + code,
      lengthMm: 6058,
      widthMm: 2438,
      heightMm: 2591,
      tareG: 2150000,
      grossG: 30000000,
    }),
  );
  expect(await list<M["PortCall"]>(api, "calls" + query)).toContainEqual(
    expect.objectContaining({ id: callId, vesselId, code }),
  );
  expect(
    await list<M["PortBlock"]>(api, "blocks" + query + "&containerId=" + id),
  ).toContainEqual(expect.objectContaining({ id: blockId, slots: 24 }));
  await expect(
    page.getByRole("cell", { name: "CX-" + code, exact: true }),
  ).toBeVisible();
  console.log("PRT-01", code, "contêiner, escala e 24 posições preservados");
});
