import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { components } from "../src/schema";
import { client } from "./client";
import { login } from "./login";
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Api = ReturnType<typeof client>;
const proof = () =>
  JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
    trip: { trip: Row<"TripSummary"> };
    after: Row<"Balance">;
  };
const root = "driver/rescues";
const reason = "Conferência de lacres e etiquetas na portaria";
const form = (p: Page) =>
  p.getByRole("form", { name: "Conferência de custódia" });
async function read<T>(api: Api, url: string) {
  const response = await api.get(url);
  expect(response.status(), url).toBe(200);
  return (await response.json()) as T;
}
async function mission(api: Api) {
  const list = await read<Row<"RescueMission">[]>(api, root);
  expect(list).toHaveLength(1);
  return list[0]!;
}
async function verify(admin: Api) {
  const {
    trip: { trip },
    after,
  } = proof();
  const q = "?siteId=" + trip.siteId;
  const detail = await read<Row<"TripDetail">>(
    admin,
    "transport/trips/" + trip.id + q,
  );
  expect(detail.trip).toMatchObject({ state: "FAILED", version: 5 });
  expect(detail.execution.failure).toMatchObject({
    retained: 2,
    reliefVehicle: "VEH-02",
  });
  expect(detail.execution.failure?.transferredAt).toBeTruthy();
  expect(detail.execution.parcels?.filter((p) => !p.receipt)).toHaveLength(2);
  const stock = await read<Row<"Balance">[]>(
    admin,
    "inventory/balances" + q + "&lot=KIT-FINAL",
  );
  expect(stock.find((s) => s.id === after.id)).toEqual(after);
  for (const [kind, original, substitute] of [
    ["DRIVER", trip.driverCode, "DRV-02"],
    ["VEHICLE", trip.vehicleCode, "VEH-02"],
  ]) {
    const rows = await read<Row<"FleetResource">[]>(
      admin,
      "transport/fleet" + q + "&kind=" + kind,
    );
    expect(rows.find((v) => v.code === original)?.availability).toBe(
      "RECOVERY",
    );
    expect(rows.find((v) => v.code === substitute)?.availability).toBe(
      "CUSTODY",
    );
  }
}
if (
  process.env.ATLAS_HANDOVER_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Transbordo KIT integrado | dupla leitura, titularidade e estoque", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(85000);
    const labels = JSON.parse(
      readFileSync("../../.local/kit-labels.json", "utf8"),
    ) as string[];
    expect(labels).toHaveLength(2);
    await page.setViewportSize({ width: 390, height: 844 });
    const owner = client(request, await login(page, "motorista.demo"));
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const relief = client(request, await login(mobile, "motorista2.demo"));
    const desk = await browser.newPage();
    const admin = client(request, await login(desk));
    const m = await mission(owner);
    expect(m.arrivedAt).toBeTruthy();
    expect(m.custody?.packages).toBe(2);
    expect(m.custody?.positions).toHaveLength(2);
    const url = root + "/" + m.reviewId + "/handover";
    const offer = { action: "OFFER", reason, labels };
    const accept = { ...offer, action: "ACCEPT" };
    expect((await owner.post(url, accept)).status()).toBe(403);
    expect((await relief.post(url, offer)).status()).toBe(403);
    expect((await admin.post(url, offer)).status()).toBe(403);
    expect((await relief.post(url, accept)).status()).toBe(409);
    expect(
      (
        await owner.post(url, { ...offer, labels: [labels[0], labels[0]] })
      ).status(),
    ).toBe(400);
    expect(
      (
        await owner.post(url, { ...offer, labels: labels.slice(0, 1) })
      ).status(),
    ).toBe(409);
    const submit = async (
      p: Page,
      api: Api,
      button: string,
      codes: string[],
    ) => {
      const f = form(p);
      await f.getByLabel("Etiquetas dos volumes").fill(codes.join("\n"));
      await f.getByLabel("Registro da conferência").fill(reason);
      await expect(f.getByRole("button", { name: button })).toBeDisabled();
      await f.getByRole("checkbox").check();
      const response = p.waitForResponse(
        (r) => r.url().endsWith("/" + url) && r.request().method() === "POST",
      );
      await f.getByRole("button", { name: button }).click();
      const posted = await response;
      expect(posted.status(), await posted.text()).toBe(200);
      const key = (await posted.request().headerValue("idempotency-key"))!;
      const body = posted.request().postDataJSON();
      expect(await api.create(url, body, key)).toBe((await posted.json()).id);
      expect((await api.post(url, body)).status()).toBe(409);
    };
    await submit(page, owner, "Registrar conferência", labels);
    const pending = await mission(relief);
    expect(pending.custody?.offeredAt).toBeTruthy();
    expect(pending.custody?.transferredAt).toBeFalsy();
    expect(
      (
        await relief.post(url, {
          ...accept,
          labels: [labels[0], labels[1]!.replace(/-V\d+$/, "-V999")],
        })
      ).status(),
    ).toBe(409);
    await mobile.getByRole("button", { name: "Atualizar viagens" }).click();
    await submit(mobile, relief, "Aceitar custódia", [...labels].reverse());
    await expect(
      mobile.getByText(/Custódia transferida para VEH-02/),
    ).toBeVisible();
    await expect(form(mobile)).toHaveCount(0);
    await mobile
      .getByRole("region", { name: "Socorro com VEH-02" })
      .screenshot({ path: "../../.local/transfer46.png" });
    await verify(admin);
    await mobile.close();
    await desk.close();
    console.log(
      "TMS-07 KIT-A lacres em duas etapas. Permissão 403, duplicação 400, lista parcial e versão errada 409, reenvios 200. Dois volumes transferidos sem nova baixa.",
    );
  });
  test("Transbordo KIT persistido | custódia e comprovantes após reinício", async ({
    page,
    request,
    browser,
  }) => {
    await verify(client(request, await login(page)));
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const owner = client(request, await login(mobile, "motorista.demo"));
    const m = await mission(owner);
    expect(m.custody?.transferredAt).toBeTruthy();
    await mobile
      .getByLabel("Viagem atribuída")
      .selectOption(proof().trip.trip.id);
    await expect(
      mobile.getByRole("heading", {
        name: "Custódia transferida",
        exact: true,
      }),
    ).toBeVisible();
    await expect(form(mobile)).toHaveCount(0);
    await mobile.close();
    console.log(
      "TMS-07 KIT-A após reinício, DRV-02 e VEH-02 com custódia, equipe original em recuperação, sem entrega ou mudança de saldo.",
    );
  });
}
