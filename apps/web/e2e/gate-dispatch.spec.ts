import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type Row<K extends keyof components["schemas"]> = Required<
  components["schemas"][K]
>;
type Api = ReturnType<typeof client>;
const saved = "../../.local/inland-kit.json";
const trip = () =>
  JSON.parse(readFileSync("../../.local/gate-trip.json", "utf8")) as {
    siteId: string;
    id: string;
    detail: Row<"TripDetail">;
  };
async function read<T>(api: Api, path: string) {
  const res = await api.get(path);
  expect(res.status(), await res.text()).toBe(200);
  return res.json() as Promise<T>;
}
async function verify(api: Api, departed = false) {
  const { siteId, id } = trip();
  const balances = await read<Row<"Balance">[]>(
    api,
    "inventory/balances?siteId=" + siteId + "&lot=KIT-FINAL",
  );
  expect(balances.filter((b) => b.physical || b.reserved)).toMatchObject([
    { location: "ST-01", physical: 12, reserved: 12, available: 0, blocked: 0 },
  ]);
  const { orders } = JSON.parse(
    readFileSync("../../.local/production-kit.json", "utf8"),
  ) as { orders: { id: string; quantity: number }[] };
  expect(orders).toHaveLength(2);
  for (const order of orders) {
    expect(await read(api, "orders/" + order.id)).toMatchObject({
      order: {
        mode: order.quantity === 8 ? "EXPORT" : "DOMESTIC",
        status: order.quantity === 8 ? "FULFILLING" : "ALLOCATED",
      },
    });
  }
  const port = (await api.sites()).find((s) => s.code === "PORT-01")!;
  expect(await read(api, "port/gates?siteId=" + port.id)).toMatchObject([
    { container: "CX-KIT-08", position: "INLAND", status: "PLANNED" },
  ]);
  const detail = await read<Row<"TripDetail">>(
    api,
    "transport/trips/" + id + "?siteId=" + siteId,
  );
  expect(detail.trip).toMatchObject(
    departed
      ? { version: 4, state: "IN_TRANSIT" }
      : { version: 3, state: "DISPATCHED" },
  );
  expect(detail.reports).toMatchObject([{ kind: "CUSTODY" }]);
  if (departed)
    expect(detail.execution.history).toMatchObject([
      { action: "DEPART", version: 4 },
    ]);
  else expect(detail.execution.history).toEqual([]);
  expect(detail.execution.parcels).toHaveLength(2);
  expect(detail.execution.parcels?.every((unit) => unit.receipt == null)).toBe(
    true,
  );
  return detail;
}
if (
  process.env.ATLAS_EXPORT_DISPATCH_GATE === "1" &&
  process.env.ATLAS_EXPORT_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Saída KIT ao porto | baixa única, saldo doméstico e custódia", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(575000);
    const { siteId, id, detail } = trip();
    const start = Date.parse(detail.dispatchWindow.startsAt!),
      end = Date.parse(detail.dispatchWindow.endsAt!);
    expect(end - start).toBe(120000);
    await expect
      .poll(() => Date.now(), { timeout: 390000, intervals: [500, 1000] })
      .toBeGreaterThanOrEqual(start);
    expect(Date.now()).toBeLessThan(end);
    const api = client(request, await login(page));
    const reason = "Conferência física e saída dos oito kits para o porto";
    const command = { siteId, reason, version: 2 };
    const path = "transport/trips/" + id;
    const dispatch = path + "/dispatch";
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(siteId);
    await click("Rotas");
    const board = page.getByRole("region", { name: "Viagens da base" });
    await board.getByLabel("Viagem registrada").selectOption(id);
    await board.getByLabel("Motivo da decisão").fill(reason);
    await board.getByLabel("Confirmo a expedição física").check();
    const pending = page.waitForResponse(
      (r) =>
        r.url().endsWith("/" + dispatch) && r.request().method() === "POST",
    );
    await click("Confirmar despacho");
    const res = await pending;
    expect(res.status(), await res.text()).toBe(200);
    expect(res.request().postDataJSON()).toEqual(command);
    const key = (await res.request().headerValue("Idempotency-Key"))!;
    expect(await api.create(dispatch, command, key)).toBe(id);
    expect((await api.post(dispatch, command)).status()).toBe(409);
    expect(
      (await api.post(path + "/cancel", { ...command, version: 3 })).status(),
    ).toBe(409);
    await expect(board).toContainText("Entrada no terminal pendente");
    await board.screenshot({ path: "../../.local/inland-board.png" });
    const driver = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const owner = client(request, await login(driver, "motorista2.demo"));
    const address = "driver/trips/" + id;
    const assigned = await read<Row<"DriverDetail">>(owner, address);
    expect(assigned.trip).toMatchObject({
      container: "CX-KIT-08",
      grossG: 2209000,
      packages: 2,
      state: "DISPATCHED",
    });
    await driver.getByLabel("Viagem atribuída").selectOption(id);
    await expect(
      driver.getByRole("region", { name: "Roteiro atribuído" }),
    ).toContainText("Contêiner CX-KIT-08");
    await driver
      .getByLabel("Observação")
      .fill("Duas caixas e identificação do contêiner conferidas");
    await driver
      .getByRole("button", { name: "Confirmar recebimento da carga" })
      .click();
    await expect(
      driver.getByRole("heading", { name: "Carga recebida" }),
    ).toBeVisible();
    expect(
      (
        await owner.post(address + "/execution", {
          action: "DELIVER",
          seq: 2,
          version: 3,
          proof: "POD-TEST",
          units: assigned.execution.parcels!.map((u) => u.unitId),
          reason,
        })
      ).status(),
    ).toBe(409);

    const current = await verify(api);
    expect(Date.parse(current.trip.dispatchedAt!)).toBeGreaterThanOrEqual(
      start,
    );
    expect(Date.parse(current.trip.dispatchedAt!)).toBeLessThan(end);
    const execute = address + "/execution";
    const depart = { action: "DEPART", version: 3, units: [], reason };
    expect((await owner.post(execute, depart)).status()).toBe(409);
    await expect
      .poll(() => Date.now(), { timeout: 135000, intervals: [1000] })
      .toBeGreaterThanOrEqual(end);
    await driver.getByLabel("Nota da etapa").fill(reason);
    const leaving = driver.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/" + execute),
    );
    await driver.getByRole("button", { name: "Confirmar partida" }).click();
    const left = await leaving;
    expect(left.status(), await left.text()).toBe(200);
    await expect(
      driver.getByText(/Aguardando registro de entrada/),
    ).toBeVisible();
    await expect(
      driver.getByRole("button", { name: "Registrar chegada" }),
    ).toHaveCount(0);
    expect(
      (
        await owner.post(execute, {
          action: "ARRIVE",
          version: 4,
          seq: 2,
          units: [],
          reason,
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await owner.post(execute, {
          action: "DELIVER",
          version: 4,
          seq: 2,
          units: assigned.execution.parcels!.map((u) => u.unitId),
          proof: "POD-TEST",
          reason,
        })
      ).status(),
    ).toBe(409);
    await driver.close();
    writeFileSync(saved, JSON.stringify(await verify(api, true)));
    console.log(
      "PRT-02 KIT-A · saída de oito kits no intervalo da doca, repetição 200, segunda baixa e entrega prematura 409, dois volumes, motorista e contêiner de 2209 kg. Saldo doméstico 12/12.",
    );
  });
  test("Custódia terrestre KIT | despacho persistido sem chegada automática", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page));
    expect(await verify(api, true)).toEqual(
      JSON.parse(readFileSync(saved, "utf8")),
    );
  });
}
