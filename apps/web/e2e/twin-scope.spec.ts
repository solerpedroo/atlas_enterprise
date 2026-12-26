import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import { twinSnapshotV2Schema } from "../src/features/twin/engine/scene/contract";

const reason = "Verificação de projeções do laboratório";
test("G3D-01 | concessões da unidade também limitam cenas e layouts", async ({
  page,
  browser,
  request,
}) => {
  const admin = client(request, await login(page));
  const other = await browser.newPage();
  const operator = client(request, await login(other, "porto.demo"));
  const sites = (await (await operator.get("twin/sites")).json()) as {
    code: string;
    id: string;
  }[];
  expect(sites.map((s) => s.code)).toContain("PORT-01");
  expect
    .soft(sites.filter((s) => !["PORT-01", "PORT-02"].includes(s.code)).length)
    .toBe(0);
  const fab = (await admin.sites()).find((s) => s.code === "FAB-01")!;
  const created = await admin.post("twin/layouts", {
    siteId: fab.id,
    sceneType: "CUSTOM",
    name: "Controle de acesso",
    layoutVersion: "scope-" + crypto.randomUUID(),
    boundsM: { widthM: 10, depthM: 10, heightM: 5 },
    entities: [],
    zones: [],
    navGraph: { nodes: [], edges: [] },
    reason,
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await admin.get("twin/layouts/" + id)).status()).toBe(200);
  const list = await operator.get("twin/layouts");
  expect(list.status()).toBe(200);
  expect
    .soft(
      ((await list.json()) as { id: string }[]).some((row) => row.id === id),
    )
    .toBe(false);
  for (const path of [
    "twin/scenes/" + fab.id + "/snapshot",
    "twin/layouts/" + id,
    "twin/layouts/" + id + "/export",
  ])
    expect.soft((await operator.get(path)).status()).toBe(404);
  expect(
    (
      await operator.get(
        "twin/scenes/" +
          sites.find((s) => s.code === "PORT-01")!.id +
          "/snapshot",
      )
    ).status(),
  ).toBe(200);
  expect(
    (await operator.post("twin/layouts/" + id + "/validate", {})).status(),
  ).toBe(404);
  expect(
    (await operator.get("twin/scenes/" + fab.id + "/stream")).status(),
  ).toBe(404);
  const wh = await admin.get(
    "twin/scenes/" + fab.id + "/snapshot?sceneType=WAREHOUSE",
  );
  expect(wh.status()).toBe(200);
  const warehouse = twinSnapshotV2Schema.parse(await wh.json());
  expect(warehouse.sceneType).toBe("WAREHOUSE");
  expect(warehouse.entities.length).toBeGreaterThan(0);
  expect(
    (await operator.get("simulation/operational-fingerprint")).status(),
  ).toBe(403);
  await other.close();
});

test("G3D-01 | mudanças de setores distintos, lacuna e reconexão sem perder seleção", async ({
  page,
  request,
}) => {
  test.setTimeout(75000);
  const api = client(request, await login(page));
  const site = await api.create("sites", {
    code: "SYNC-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
    name: "Projeções do laboratório",
    kind: "FACTORY",
    latitude: -23,
    longitude: -47,
    zone: "America/Sao_Paulo",
  });
  const add = (code: string) =>
    api.create("manufacturing/factory/machines", {
      siteId: site,
      code,
      center: "PROCESSO",
      capacity: 200,
      reason,
      shifts: Array.from({ length: 7 }, (_, i) => ({
        weekday: i + 1,
        startMin: 0,
        endMin: 1440,
      })),
    });
  const snapshot = "twin/scenes/" + site + "/snapshot";
  const read = async () =>
    twinSnapshotV2Schema.parse(await (await api.get(snapshot)).json());
  await add("PRO-01");
  const selected = await add("PRO-02");
  const first = await read();
  await api.create("warehouse/floor", {
    siteId: site,
    revision: 0,
    widthMm: 16000,
    depthMm: 14000,
    heightMm: 5000,
    reason,
  });
  const next = await read();
  expect(next.sceneRevision).toBe(first.sceneRevision);
  expect(Number(next.cursor)).toBeGreaterThan(Number(first.cursor));
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByLabel("Unidade do gêmeo 3D").selectOption(site);
  const rows = page
    .getByRole("region", { name: "Tabela sincronizada da cena" })
    .locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await rows.filter({ hasText: "PRO-02" }).getByRole("button").click();
  const id = page.getByTestId("inspector-entity-id");
  await expect(id).toHaveText(selected);
  const freshness = page.getByTestId("twin-freshness");
  await expect(freshness).toHaveText("LIVE");
  // Only inject a transport failure. Every successful response comes from the Core.
  let fail = true;
  let failures = 0;
  let releaseSnapshot!: () => void;
  const paused = new Promise<void>((resolve) => {
    releaseSnapshot = resolve;
  });
  let waiting = false;
  await page.route("**/api/v1/" + snapshot, async (route) => {
    if (fail) {
      failures++;
      return route.abort("failed");
    }
    waiting = true;
    await paused;
    return route.continue();
  });
  await add("PRO-03");
  await expect.poll(() => failures).toBeGreaterThan(0);
  await expect(freshness).toHaveText(/STALE|RECONNECTING/);
  await expect(rows).toHaveCount(2);
  await add("PRO-04");
  await add("PRO-05");
  const head = await read();
  const resumed = page.waitForRequest(
    (r) =>
      r.url().endsWith("/twin/scenes/" + site + "/stream") &&
      r.headers()["last-event-id"] === next.cursor,
    { timeout: 15000 },
  );
  fail = false;
  try {
    await resumed;
    await expect.poll(() => waiting).toBe(true);
    await expect(freshness).toHaveText("STALE");
    await expect(rows).toHaveCount(2);
    await expect(id).toHaveText(selected);
  } finally {
    releaseSnapshot();
  }
  await expect(freshness).toHaveText("LIVE");
  await expect(rows).toHaveCount(5);
  await expect(id).toHaveText(selected);
  await expect(page.getByTestId("twin-revision")).toContainText(
    "Rev. " + head.sceneRevision + " ·",
  );
  await page.getByRole("button", { name: "Planta 2D" }).click();
  await expect(page.getByTestId("twin-fallback-2d")).toBeVisible();
  await expect(id).toHaveText(selected);
  await page
    .getByTestId("twin-workbench")
    .screenshot({ path: "../../.local/twin-resynced.png" });
  console.log(
    "Cursores",
    first.cursor,
    next.cursor,
    head.cursor,
    "entidades",
    head.entities.length,
    "falhas injetadas",
    failures,
  );
});
