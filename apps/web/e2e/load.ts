import { expect, type Browser, type APIRequestContext } from "@playwright/test";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type M = components["schemas"];
const fleet = "transport/fleet",
  path = "transport/loads";
export async function exerciseLoad(
  browser: Browser,
  request: APIRequestContext,
  api: ReturnType<typeof client>,
  siteId: string,
  visit: string,
  unitId: string,
) {
  const query = "?siteId=" + siteId,
    reason = "Consolidar volumes da doca";
  const candidates = async () =>
    (await (
      await api.get(path + "/candidates" + query)
    ).json()) as M["LoadCandidate"][];
  expect(await candidates()).toMatchObject([
    { visitId: visit, grossG: 1260, volumeMm3: 12000000, packages: 1 },
  ]);
  const register = (code: string, extra: object) =>
    api.create(fleet, {
      siteId,
      kind: "VEHICLE",
      code: code + "-" + siteId.slice(0, 8).toUpperCase(),
      vehicleClass: "VAN",
      reason,
      vehicle: {
        ownership: "OWN",
        temperature: "AMBIENT",
        widthMm: 200,
        depthMm: 200,
        heightMm: 300,
        payloadG: 1260,
        fixedCents: 5000,
        kmCents: 200,
        hourCents: 1000,
        ...extra,
      },
    });
  const vehicleId = await register("VAN", {});
  const body = {
    siteId,
    vehicleId,
    vehicleVersion: 1,
    visitIds: [visit],
    reason,
  };
  const page = await browser.newPage();
  const other = client(request, await login(page, "admin.lab"));
  expect((await other.get(path + "/candidates" + query)).status()).toBe(404);
  expect((await other.post(path, body)).status()).toBe(404);
  await page.close();
  expect((await api.post(path, { ...body, vehicleVersion: 2 })).status()).toBe(
    409,
  );
  expect(
    (await api.post(path, { ...body, visitIds: [visit, visit] })).status(),
  ).toBe(422);
  const fail = async (data: typeof body, issues: string[]) => {
    const res = await api.post(path + "/check", data);
    expect(res.status(), await res.text()).toBe(200);
    const result = (await res.json()) as Required<M["LoadCheck"]>;
    expect(result.issues.map((i) => i.code).sort()).toEqual(issues);
    expect((await api.post(path, data)).status()).toBe(422);
  };
  await fail(
    {
      ...body,
      vehicleId: await register("FRIO", {
        payloadG: 1259,
        widthMm: 199,
        temperature: "FROZEN",
      }),
    },
    ["DIMENSIONS", "PAYLOAD", "TEMPERATURE", "VOLUME"],
  );
  const maintenance = await register("OFICINA", {});
  const stamp = (minutes: number) =>
    new Date(Date.now() + 60000 * minutes).toISOString();
  await api.create(fleet + "/" + maintenance + "/calendar", {
    kind: "MAINTENANCE",
    version: 1,
    siteId,
    startsAt: stamp(15),
    endsAt: stamp(20),
    reason,
  });
  await fail({ ...body, vehicleId: maintenance, vehicleVersion: 2 }, [
    "MAINTENANCE",
  ]);
  const preview = await api.post(path + "/check", body);
  expect(preview.status(), await preview.text()).toBe(200);
  expect(await preview.json()).toMatchObject({
    grossG: 1260,
    payloadG: 1260,
    capacityMm3: 12000000,
    volumeMm3: 12000000,
    issues: [],
    units: [{ unitId }],
  });
  const keys = [crypto.randomUUID(), crypto.randomUUID()];
  const race = await Promise.all(keys.map((k) => api.post(path, body, k)));
  expect(race.map((r) => r.status()).sort()).toEqual([200, 409]);
  const winner = race.findIndex((r) => r.ok());
  const first = (await race[winner]!.json()).id as string;
  expect(await api.create(path, body, keys[winner])).toBe(first);
  expect(await candidates()).toEqual([]);
  const read = async (id: string) =>
    (await (await api.get(path + "/" + id + query)).json()) as Required<
      M["LoadDetail"]
    >;
  const cancel = path + "/" + first + "/cancel";
  expect(
    (await api.post(cancel, { siteId, version: 2, reason })).status(),
  ).toBe(409);
  await api.create(cancel, { siteId, version: 1, reason });
  expect(await read(first)).toMatchObject({
    load: { state: "CANCELLED", version: 2 },
    units: [{ unitId }],
  });
  expect(await candidates()).toHaveLength(1);
  const ui = await browser.newPage();
  await login(ui);
  const click = (name: string) =>
    ui.getByRole("button", { name, exact: true }).click();
  await click("Transporte");
  await ui.getByLabel("Base da frota").selectOption(siteId);
  await click("Cargas");
  await ui.getByLabel("Incluir visita " + visit).check();
  await ui.getByLabel("Veículo da carga").selectOption(maintenance);
  await expect(ui.getByRole("alert")).toContainText("Manutenção no intervalo");
  await expect(
    ui.getByRole("button", { name: "Reservar volumes" }),
  ).toHaveCount(0);
  await ui.getByLabel("Veículo da carga").selectOption(vehicleId);
  await expect(ui.getByText("Pré-checagem aprovada")).toBeVisible();
  await ui.getByLabel("Motivo da reserva").fill(reason);
  await ui.locator(".fleet").screenshot({ path: "../../.local/loads30.png" });
  const created = ui.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/" + path),
  );
  await click("Reservar volumes");
  const result = await created;
  expect(result.status(), await result.text()).toBe(200);
  const draft = (await result.json()).id as string;
  const selected = ui.getByRole("region", { name: "Detalhe da carga" });
  await expect(selected).toContainText(draft);
  await expect(selected).toContainText(unitId);
  await expect(selected).toContainText("Reservada");
  expect(await read(draft)).toMatchObject({
    load: {
      state: "DRAFT",
      vehicleCode: "VAN-" + siteId.slice(0, 8).toUpperCase(),
    },
    units: [{ unitId, visitId: visit }],
  });
  return async () => {
    expect(await read(draft)).toMatchObject({
      load: { state: "INVALID", version: 2 },
      units: [{ unitId }],
    });
    expect(await candidates()).toEqual([]);
    await click("Atualizar cargas");
    await expect(selected).toContainText("Invalidada");
    await ui.close();
    console.log(
      "TMS-02",
      draft,
      "carga 1260 g, 12000000 mm³, concorrência 200/409, cancelamento e invalidação por reabertura.",
    );
  };
}
