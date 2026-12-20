import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import { normalize } from "../src/factoryScene";

test("TWIN-02 | parada temporizada, revisão imutável e isolamento da cena", async ({
  page,
  request,
  browser,
}) => {
  const api = client(request, await login(page));
  const siteId = await api.create("sites", {
    code: "CEN-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
    name: "Célula de precisão",
    kind: "FACTORY",
    latitude: -23,
    longitude: -47,
    zone: "America/Sao_Paulo",
  });
  const path = "manufacturing/scene?siteId=" + siteId;
  const read = async (revision?: number) => {
    const res = await api.get(path + (revision ? "&revision=" + revision : ""));
    expect(res.status()).toBe(200);
    return normalize(await res.json(), siteId);
  };
  expect((await read()).byId.size).toBe(0);
  const reason = "Verificação da parada planejada";
  const id = await api.create("manufacturing/factory/machines", {
    siteId,
    code: "PRE-01",
    center: "PROCESSO",
    capacity: 100,
    reason,
    shifts: Array.from({ length: 7 }, (_, i) => ({
      weekday: i + 1,
      startMin: 0,
      endMin: 1440,
    })),
  });
  const first = await read();
  expect(first.byId.get(id)?.state).toBe("idle");
  const start = Math.ceil(Date.now() / 1000) + 3;
  await api.create("manufacturing/factory/stops", {
    siteId,
    machine: "PRE-01",
    startsAt: new Date(start * 1000).toISOString(),
    endsAt: new Date((start + 4) * 1000).toISOString(),
    kind: "MAINTENANCE",
    reason,
  });
  const scheduled = await read();
  expect(scheduled.byId.get(id)?.state).toBe("idle");
  const state = async () => (await read()).byId.get(id)?.state;
  await expect.poll(state, { intervals: [250] }).toBe("maintenance");
  const on = await read();
  expect(Date.parse(on.time)).toBe(start * 1000);
  expect(on.byId.get(id)?.stopReason).toBe(reason);
  await expect.poll(state, { intervals: [250] }).toBe("idle");
  expect(await read(on.revision)).toEqual(on);
  expect(await read(first.revision)).toEqual(first);
  expect((await api.get(path + "&revision=0")).status()).toBe(400);
  expect((await api.get(path + "&revision=99999")).status()).toBe(404);
  const other = await browser.newPage();
  const limited = client(request, await login(other, "producao.demo"));
  expect((await limited.get(path)).status()).toBe(404);
  expect(
    (await limited.get(path.replace("scene?", "scene/stream?"))).status(),
  ).toBe(404);
  await other.close();
  console.log(
    "TWIN-02",
    siteId,
    "máquina",
    id,
    "revisões",
    first.revision,
    scheduled.revision,
    on.revision,
    (await read()).revision,
    "histórico imutável, fora do escopo 404",
  );
});

test("TWIN-02 | seleção no piso, falha por evento, histórico, recarga e perda do contexto", async ({
  page,
  request,
}) => {
  test.setTimeout(85000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.name));
  const api = client(request, await login(page));
  const site = await api.create("sites", {
    code: "PIS-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
    name: "Unidade de montagem",
    kind: "FACTORY",
    latitude: -23,
    longitude: -47,
    zone: "America/Sao_Paulo",
  });
  for (const center of ["PROCESSO", "MONTAGEM"]) {
    for (let i = 1; i <= 3; i++)
      await api.create("manufacturing/factory/machines", {
        siteId: site,
        code: center.slice(0, 3) + "-0" + i,
        center,
        capacity: 500,
        reason: "Instalação fabril",
        shifts: Array.from({ length: 7 }, (_, i) => ({
          weekday: i + 1,
          startMin: 0,
          endMin: 1440,
        })),
      });
  }
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const open = async () => {
    await click("Produção");
    await page
      .getByRole("combobox", { name: "Fábrica", exact: true })
      .selectOption(site);
    await click("Fábrica 3D");
    await expect(page.getByText("Ao vivo", { exact: true })).toBeVisible();
  };
  await open();
  const canvas = page.getByTestId("factory-canvas").locator("canvas");
  const detail = page.getByRole("complementary", {
    name: "Detalhe da máquina",
  });
  await expect(canvas).toBeVisible();
  await expect(detail).toContainText("PRO-01");
  await page.getByTitle("Vista superior").click();
  // The canvas can resize between mounting, camera setup and the first frame.
  const tooltip = page.getByTestId("factory-canvas").getByRole("tooltip");
  await expect(async () => {
    await canvas.scrollIntoViewIfNeeded({ timeout: 1500 });
    const bounds = (await canvas.boundingBox())!;
    const zoom = 0.91 * Math.min(bounds.width / 26, bounds.height / 18);
    const position = { x: bounds.width / 2 + 2 * zoom, y: bounds.height / 2 };
    await page.mouse.move(0, 0);
    await canvas.hover({ position, timeout: 1500 });
    await expect(tooltip).toContainText("MON-02", { timeout: 900 });
    await canvas.click({ position, timeout: 1500 });
    await expect(detail).toContainText("MON-02", { timeout: 1500 });
  }).toPass({ timeout: 12000 });
  await page.getByTitle("Vista isométrica inicial").click();
  await click("Registrar parada");
  const reason = "Vibração no eixo de montagem";
  await page.getByLabel("Motivo da parada").fill(reason);
  await click("Confirmar parada");
  await expect(detail).toContainText(reason);
  await expect(detail).toContainText("Falha");
  const head = await (
    await api.get("manufacturing/scene?siteId=" + site)
  ).json();
  expect(normalize(head, site).byId.size).toBe(6);
  expect(
    head.entities.find(
      (m: { metadataRef: string }) => m.metadataRef === "MON-02",
    ).state,
  ).toBe("fault");
  const number = page.getByTestId("frame-number");
  await expect(number).toHaveText("Revisão " + head.revision);
  await page.mouse.move(0, 0);
  await page
    .locator(".twin")
    .screenshot({ path: "../../.local/factory-scene.png" });
  await page.getByTitle("Revisão anterior").click();
  await expect(detail).toContainText("Livre");
  await expect(detail).not.toContainText(reason);
  await expect(
    detail.getByRole("button", { name: "Registrar parada" }),
  ).toHaveCount(0);
  await click("Agora");
  await expect(detail).toContainText(reason);
  await page.reload();
  await open();
  await click("MON-02");
  await expect(detail).toContainText(reason);
  await expect(number).toHaveText("Revisão " + head.revision);
  await expect(canvas).toBeVisible();
  await canvas.evaluate((el) =>
    (el as HTMLCanvasElement)
      .getContext("webgl2")
      ?.getExtension("WEBGL_lose_context")
      ?.loseContext(),
  );
  await expect(page.getByText(/WebGL indisponível/)).toBeVisible();
  await click("PRO-02");
  await expect(detail).toContainText("PRO-02");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await page
    .locator(".twin")
    .screenshot({ path: "../../.local/factory-fallback.png" });
  expect(errors).toEqual([]);
  console.log(
    "TWIN-02",
    site,
    "seis máquinas, seleção por raycast, falha MON-02, revisão",
    head.revision,
    "recarga e fallback a 390 px",
  );
});
