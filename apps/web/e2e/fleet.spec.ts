import { readFileSync, writeFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";

type M = components["schemas"];
const path = "transport/fleet";
test("TMS-01 | frota, turnos, ausência, pausa e manutenção concorrente", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(70000);
  page.setDefaultTimeout(9500);
  const api = client(request, await login(page, "transporte.demo"));
  const sites = await api.sites();
  const siteId = sites.find((s) => s.code === "FAB-01")!.id;
  const second = sites.find((s) => s.code === "CD-01")!.id;
  const reason = "Agenda logística de laboratório";
  const prefix = "A-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const query = "?siteId=" + siteId;
  const list = async (kind: string, code: string, period = "") => {
    for (let p = 0; p < 100; p++) {
      const r = await api.get(
        path + query + "&kind=" + kind + "&page=" + p + period,
      );
      expect(r.status(), await r.text()).toBe(200);
      const rows: Required<M["FleetResource"]>[] = await r.json();
      const found = rows.find((b) => b.code === code);
      if (found) return found;
      if (rows.length < 50) break;
    }
    throw new Error("Cadastro não encontrado " + code);
  };
  const driver = {
    siteId,
    code: prefix + "-D",
    kind: "DRIVER",
    vehicleClass: "VAN",
    reason,
  };
  const spec = {
    ownership: "CONTRACTED",
    temperature: "CHILLED",
    widthMm: 1500,
    heightMm: 1800,
    depthMm: 3000,
    payloadG: 1200000,
    fixedCents: 3000,
    kmCents: 175,
    hourCents: 2500,
  };
  const vehicle = {
    ...driver,
    kind: "VEHICLE",
    code: prefix + "-V",
    vehicle: spec,
  };
  expect((await api.post(path, { ...driver, vehicle: spec })).status()).toBe(
    422,
  );
  expect(
    (
      await api.post(path, { ...vehicle, vehicle: { ...spec, kmCents: -1 } })
    ).status(),
  ).toBe(400);
  expect(
    (
      await api.post(path, { ...vehicle, vehicle: { ...spec, widthMm: 5001 } })
    ).status(),
  ).toBe(400);
  const key = crypto.randomUUID();
  const id = await api.create(path, driver, key);
  expect(await api.create(path, driver, key)).toBe(id);
  expect((await api.post(path, vehicle, key)).status()).toBe(409);
  expect((await api.post(path, driver)).status()).toBe(409);
  const getDriver = () => list("DRIVER", driver.code);
  expect(await getDriver()).toMatchObject({
    id,
    version: 1,
    availability: "OFF_SHIFT",
  });
  const calendar = path + "/" + id + "/calendar";
  const now = Date.now(),
    at = (n: number) => new Date(now + n * 60000).toISOString();
  const shift = {
    siteId,
    version: 1,
    kind: "SHIFT",
    startsAt: at(-120),
    endsAt: at(280),
    breakStart: at(-10),
    breakEnd: at(20),
    reason,
  };
  const during = (from: number, to: number) =>
    "&" + new URLSearchParams({ startsAt: at(from), endsAt: at(to) });
  const driverStatus = async (from: number, to: number) =>
    (await list("DRIVER", driver.code, during(from, to))).availability;
  for (const invalid of [
    "&startsAt=" + at(1),
    "&endsAt=" + at(1),
    during(1, 1),
    during(5, 4),
    during(0, 1441),
  ]) {
    expect(
      (await api.get(path + query + "&kind=DRIVER" + invalid)).status(),
    ).toBe(400);
  }
  for (const invalid of [
    { kind: "MAINTENANCE" },
    { breakEnd: null },
    { breakStart: at(-150) },
    { breakEnd: at(20).replace("Z", "000001Z") },
    { endsAt: at(1441) },
  ]) {
    const r = await api.post(calendar, { ...shift, ...invalid });
    expect(r.status(), await r.text()).toBe(422);
  }
  const race = await Promise.all([
    api.post(calendar, shift),
    api.post(calendar, shift),
  ]);
  expect(race.map((r) => r.status()).sort()).toEqual([200, 409]);
  expect(await getDriver()).toMatchObject({
    availability: "BREAK",
    version: 2,
  });
  expect(await driverStatus(-120, -10)).toBe("AVAILABLE");
  expect(await driverStatus(-11, 21)).toBe("BREAK");
  expect(await driverStatus(20, 280)).toBe("AVAILABLE");
  expect(await driverStatus(279, 281)).toBe("OFF_SHIFT");
  expect((await api.post(calendar, { ...shift, version: 2 })).status()).toBe(
    409,
  );
  expect((await api.get(calendar + "?siteId=" + second)).status()).toBe(404);
  const future = {
    siteId,
    kind: "SHIFT",
    version: 2,
    startsAt: shift.endsAt,
    endsAt: at(400),
    reason,
  };
  const next = await api.create(calendar, future);
  expect(await driverStatus(280, 400)).toBe("AVAILABLE");
  expect(await driverStatus(279, 281)).toBe("OFF_SHIFT");
  const cancel = calendar + "/" + next + "/cancel";
  const revoke = { siteId, version: 3, reason };
  await api.create(cancel, revoke);
  expect(await driverStatus(280, 400)).toBe("OFF_SHIFT");
  expect((await api.post(cancel, { ...revoke, version: 4 })).status()).toBe(
    409,
  );
  await api.create(calendar, {
    siteId,
    kind: "ABSENCE",
    version: 4,
    startsAt: at(-1),
    endsAt: at(60),
    reason,
  });
  expect(await getDriver()).toMatchObject({
    availability: "ABSENCE",
    version: 5,
  });
  expect(await driverStatus(-5, 65)).toBe("ABSENCE");
  expect(await driverStatus(60, 280)).toBe("AVAILABLE");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Transporte");
  await page.getByLabel("Base da frota").selectOption(siteId);
  await click("Novo veículo");
  const form = page.getByRole("form", { name: "Cadastro da frota" });
  await form.getByLabel("Código interno").fill(vehicle.code);
  await form.getByLabel("Vínculo").selectOption("CONTRACTED");
  await form.getByLabel("Regime térmico").selectOption("CHILLED");
  for (const [label, n] of [
    ["Largura", 1500],
    ["Altura", 1800],
    ["Comprimento", 3000],
    ["Carga máxima", 1200000],
    ["Fixo", 3000],
    ["Por km", 175],
    ["Por hora", 2500],
  ] as const)
    await form.getByLabel(label).fill(String(n));
  await form.getByLabel("Justificativa").fill(reason);
  const created = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/" + path),
  );
  await click("Salvar cadastro");
  const result = await created;
  expect(result.status(), await result.text()).toBe(200);
  const vehicleId = (await result.json()).id as string;
  const getVehicle = () => list("VEHICLE", vehicle.code);
  expect(await getVehicle()).toMatchObject({
    ...spec,
    id: vehicleId,
    volumeMm3: 8100000000,
    version: 1,
    availability: "AVAILABLE",
  });
  await click("Agenda de " + vehicle.code);
  const agenda = page.getByRole("form", { name: "Programar intervalo" });
  const local = async (n: number) =>
    page.evaluate((s) => {
      const d = new Date(s);
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
    }, at(n));
  await agenda.getByLabel("Início").fill(await local(-5));
  await agenda.getByLabel("Término").fill(await local(120));
  await agenda.getByLabel("Justificativa").fill(reason);
  await click("Programar");
  const row = page.getByRole("row").filter({ hasText: vehicle.code });
  await expect(row).toContainText("Manutenção");
  await expect(row).toContainText("8,1 m³");
  await expect(row).toContainText("1,75/km");
  expect(await getVehicle()).toMatchObject({
    availability: "MAINTENANCE",
    version: 2,
  });
  await page.locator(".fleet").screenshot({ path: "../../.local/fleet29.png" });
  const period = page.getByRole("region", { name: "Disponibilidade da frota" });
  await period.getByLabel("De (").fill(await local(125));
  await period.getByLabel("Até (").fill(await local(120));
  await click("Consultar intervalo");
  await expect(period.getByRole("alert")).toBeVisible();
  await period.getByLabel("Até (").fill(await local(150));
  await click("Consultar intervalo");
  await expect(row).toContainText("Disponível");
  expect(
    (await list("VEHICLE", vehicle.code, during(-10, 130))).availability,
  ).toBe("MAINTENANCE");
  await click("Motoristas");
  const driverRow = page.getByRole("row").filter({ hasText: driver.code });
  await expect(driverRow).toContainText("Disponível");
  await expect(
    page.getByRole("columnheader", { name: "No intervalo" }),
  ).toBeVisible();
  await click("Ver agora");
  await click("Agenda de " + driver.code);
  await expect(
    page.getByRole("row").filter({ hasText: driver.code }),
  ).toContainText("Ausência");
  const history = page.getByRole("region", { name: "Agenda da frota" });
  await expect(history).toContainText("Turno · Cancelado");
  await expect(history).toContainText("Pausa ·");
  await history.screenshot({ path: "../../.local/driver29.png" });
  const outsider = await browser.newPage();
  const other = client(request, await login(outsider, "admin.lab"));
  expect((await other.get(path + query + "&kind=DRIVER")).status()).toBe(404);
  expect((await other.post(calendar, shift)).status()).toBe(404);
  await outsider.close();
  const reader = await browser.newPage();
  const auditor = client(request, await login(reader, "auditor.demo"));
  expect((await auditor.get(calendar + query)).status()).toBe(200);
  expect((await auditor.post(path, vehicle)).status()).toBe(403);
  await reader.close();
  const entries = async (resourceId: string) => {
    const r = await api.get(path + "/" + resourceId + "/calendar" + query);
    expect(r.status()).toBe(200);
    return r.json() as Promise<M["CalendarEntry"][]>;
  };
  const resources = await Promise.all([getDriver(), getVehicle()]);
  const calendars = await Promise.all(resources.map((r) => entries(r.id)));
  expect(calendars.map((c) => c.length)).toEqual([3, 1]);
  writeFileSync(
    "../../.local/fleet-state.json",
    JSON.stringify({ siteId, resources, calendars }),
  );
  console.log(
    "TMS-01",
    id,
    vehicleId,
    "turno 200/409, pausa, ausência, cancelamento, manutenção, intervalo contínuo e limites, 8,1 m³, permissão 403, isolamento 404.",
  );
});

test("restart | persistência de frota, turnos e manutenção", async ({
  page,
  request,
}) => {
  const api = client(request, await login(page, "transporte.demo"));
  const saved = JSON.parse(
    readFileSync("../../.local/fleet-state.json", "utf8"),
  ) as {
    siteId: string;
    resources: Required<M["FleetResource"]>[];
    calendars: M["CalendarEntry"][][];
  };
  const query = "?siteId=" + saved.siteId;
  expect(saved.resources).toHaveLength(2);
  for (const [i, item] of saved.resources.entries()) {
    const response = await api.get(path + "/" + item.id + "/calendar" + query);
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual(saved.calendars[i]);
    const current = await api.get(path + query + "&kind=" + item.kind);
    expect(current.status()).toBe(200);
    const rows = (await current.json()) as Required<M["FleetResource"]>[];
    const found = rows.find((r) => r.id === item.id);
    expect(found).toBeDefined();
    // O estado atual é recalculado pelo relógio do banco.
    expect({ ...found, availability: item.availability }).toEqual(item);
  }
  console.log(
    "TMS-01 reinício preservou cadastros, versões e quatro intervalos.",
  );
});
