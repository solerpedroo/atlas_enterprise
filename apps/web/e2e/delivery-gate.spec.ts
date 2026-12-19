import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
const retime = process.env.ATLAS_RETIME_GATE === "1";
const saved = () =>
  JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
    trip: { trip: Row<"TripSummary">; stops: Row<"TripStop">[] };
    state: { orderId: string; siteId: string; units: string[]; staged: string };
    after: Row<"Balance">;
  };
if (
  process.env.ATLAS_DELIVERY_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Entrega KIT integrada | tentativa, dois comprovantes, saldo e replay", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(retime ? 205000 : 145000);
    const {
      trip: { trip, stops },
      state,
    } = saved();
    const url = "driver/trips/" + trip.id;
    const step = url + "/execution";
    const reason = "Conferência de volumes do laboratório";
    const depart: M["Command"] = {
      version: 3,
      action: "DEPART",
      reason,
      units: [],
    };
    const otherPage = await browser.newPage();
    const other = client(request, await login(otherPage, "motorista2.demo"));
    expect((await other.post(step, depart)).status()).toBe(404);
    await otherPage.close();
    const customerPage = await browser.newPage();
    const customer = client(request, await login(customerPage, "cliente.demo"));
    const order = async () => {
      const r = await customer.get("orders/" + state.orderId);
      expect(r.status()).toBe(200);
      return (await r.json()) as Row<"Detail">;
    };
    await page.setViewportSize({ width: 390, height: 844 });
    const driver = client(request, await login(page, "motorista.demo"));
    const read = async () =>
      (await (await driver.get(url)).json()) as Row<"DriverDetail">;
    await page.getByLabel("Viagem atribuída").selectOption(trip.id);
    expect((await driver.post(step, depart)).status()).toBe(409);
    await page.getByLabel("Observação").fill(reason);
    await page
      .getByRole("button", { name: "Confirmar recebimento da carga" })
      .click();
    const perform = async (name: string, note = reason) => {
      const button = page.getByRole("button", { name });
      await expect(button).toBeVisible();
      await page.getByLabel("Nota da etapa").fill(note);
      const posted = page.waitForResponse(
        (r) => r.url().endsWith("/" + step) && r.request().method() === "POST",
        { timeout: 15000 },
      );
      await button.click();
      const r = await posted;
      expect(r.status(), name + " " + (await r.text())).toBe(200);
      return r;
    };
    const waitUntil = async (at: number) =>
      expect
        .poll(() => Date.now(), { timeout: 38000, intervals: [250, 500, 1000] })
        .toBeGreaterThan(at);
    await waitUntil(Date.parse(stops[0]!.endsAt));
    await perform("Confirmar partida");
    const arrival: M["Command"] = {
      version: 4,
      action: "ARRIVE",
      seq: 2,
      units: [],
      reason,
    };
    expect((await driver.post(step, arrival)).status()).toBe(409);
    expect(
      (await driver.post(step, { ...arrival, action: "SERVICE" })).status(),
    ).toBe(409);
    const departed = await read();
    expect(departed.trip.state).toBe("IN_TRANSIT");
    expect(departed.stops[0]!.state).toBe("DELIVERED");
    expect(Date.parse(stops[1]!.arrivalAt) - Date.parse(stops[0]!.endsAt)).toBe(
      24000,
    );
    let serviceAfter = 0;
    if (retime) {
      const desk = await browser.newPage();
      const transport = client(request, await login(desk, "transporte.demo"));
      const schedule = "transport/trips/" + trip.id + "/schedule";
      const change = {
        siteId: state.siteId,
        tripVersion: 4,
        revision: 0,
        seq: 2,
        waitS: 120,
        reason: "Aguardar abertura do recebimento",
      };
      expect((await driver.post(schedule, change)).status()).toBe(403);
      expect(
        (await transport.post(schedule, { ...change, seq: 1 })).status(),
      ).toBe(409);
      expect(
        (await transport.post(schedule, { ...change, waitS: 0 })).status(),
      ).toBe(400);
      expect(
        (await transport.post(schedule, { ...change, waitS: 18000 })).status(),
      ).toBe(409);
      expect(
        (
          await transport.post(schedule, { ...change, tripVersion: 3 })
        ).status(),
      ).toBe(409);
      await desk
        .getByRole("button", { name: "Transporte", exact: true })
        .click();
      await desk.getByLabel("Base da frota").selectOption(state.siteId);
      await desk.getByRole("button", { name: "Rotas", exact: true }).click();
      await desk.getByLabel("Viagem registrada").selectOption(trip.id);
      const panel = desk.getByRole("region", {
        name: "Replanejamento da viagem",
      });
      const service = Date.parse(stops[1]!.serviceAt);
      change.waitS = Math.ceil((Date.now() + 38000 - service) / 1000);
      serviceAfter = service + change.waitS * 1000;
      await panel.getByLabel("Espera adicional (s)").fill(String(change.waitS));
      await panel.getByLabel("Motivo do replanejamento").fill(change.reason);
      const pending = desk.waitForResponse(
        (r) =>
          r.request().method() === "POST" && r.url().endsWith("/" + schedule),
      );
      await panel.getByRole("button", { name: "Aprovar novo horário" }).click();
      const response = await pending;
      expect(response.status(), await response.text()).toBe(200);
      const key = (await response.request().headerValue("idempotency-key"))!;
      expect(await transport.create(schedule, change, key)).toBe(
        (await response.json()).id,
      );
      expect((await transport.post(schedule, change)).status()).toBe(409);
      await panel.getByText("Histórico de horários").click();
      await expect(panel).toContainText(change.reason);
      await panel.screenshot({ path: "../../.local/schedule42.png" });
      const revised = await read();
      expect(revised.stops[0]).toEqual(departed.stops[0]);
      expect(Date.parse(revised.stops[1]!.serviceAt!)).toBe(serviceAfter);
      expect(Date.parse(revised.trip.endsAt!)).toBe(
        Date.parse(trip.endsAt) + change.waitS * 1000,
      );
      expect(revised.execution.history).toEqual(departed.execution.history);
      await desk.close();
      console.log(
        "TMS-04 revisão 1, coleta congelada, espera",
        change.waitS,
        "s, viagem e horários atualizados. Reenvio 200, versão antiga 409, parada executada 409, turno excedido 409, motorista 403.",
      );
    }
    await waitUntil(
      Date.parse(departed.execution.history![0]!.occurredAt!) + 24000,
    );
    await perform("Registrar chegada");
    await perform(
      "Registrar tentativa sem sucesso",
      "Destinatário ausente na portaria",
    );
    expect((await read()).stops[1]!.state).toBe("FAILED");
    expect(
      (
        await driver.post(step, { ...arrival, version: 6, action: "SERVICE" })
      ).status(),
    ).toBe(409);
    await perform(
      "Registrar chegada",
      "Destinatário retornou ao ponto de entrega",
    );
    if (retime) {
      expect(
        (
          await driver.post(step, { ...arrival, version: 7, action: "SERVICE" })
        ).status(),
      ).toBe(409);
      await waitUntil(serviceAfter);
    }
    await perform("Iniciar atendimento");
    const first = (await read()).execution;
    const units = first.parcels!.map((u) => u.unitId!);
    expect([...units].sort()).toEqual([...state.units].sort());
    const proof = "POD-KIT1";
    const body: M["Command"] = {
      version: 8,
      action: "DELIVER",
      seq: 2,
      proof,
      units: [units[0]!],
      reason,
    };
    expect((await driver.post(step, { ...body, units: [] })).status()).toBe(
      400,
    );
    expect((await driver.post(step, { ...body, proof: "INV" })).status()).toBe(
      400,
    );
    await waitUntil(Date.parse(first.history![0]!.occurredAt!) + 4000);
    expect(
      (
        await driver.post(step, { ...body, units: [crypto.randomUUID()] })
      ).status(),
    ).toBe(409);
    expect(
      (
        await driver.post(step, { ...depart, version: 8, action: "COMPLETE" })
      ).status(),
    ).toBe(409);
    const labels = page.getByRole("checkbox");
    await labels.first().check();
    await page.getByLabel("Comprovante fictício").fill(proof);
    const accepted = await perform("Confirmar entrega");
    const replay = (await accepted.request().headerValue("idempotency-key"))!;
    expect(await driver.create(step, body, replay)).toBe(
      (await accepted.json()).id,
    );
    expect(
      (
        await driver.post(step, { ...body, reason: "Outro motivo" }, replay)
      ).status(),
    ).toBe(409);
    expect(
      (
        await driver.post(step, { ...body, version: 9, proof: "POD-KIT2" })
      ).status(),
    ).toBe(409);
    expect(
      (
        await driver.post(step, { ...body, version: 9, units: [units[1]!] })
      ).status(),
    ).toBe(409);
    expect(await order()).toMatchObject({
      order: { status: "PARTIALLY_DELIVERED" },
      lines: [{ quantity: 12, delivered: 6, allocated: 0 }],
    });
    await expect(labels).toHaveCount(1);
    await expect(page.getByText(/1 vol. · POD-KIT1/)).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: "../../.local/partial36.png",
      fullPage: true,
    });
    await labels.first().check();
    await page.getByLabel("Comprovante fictício").fill("POD-KIT2");
    await perform("Confirmar entrega");
    if (process.env.ATLAS_RETURN_GATE === "1") {
      const drop = await read();
      expect(drop.trip).toMatchObject({ state: "IN_TRANSIT", version: 10 });
      expect(Date.parse(trip.endsAt) - Date.parse(stops[1]!.endsAt)).toBe(
        28000,
      );
      expect(
        (
          await driver.post(step, {
            ...depart,
            version: 10,
            action: "COMPLETE",
          })
        ).status(),
      ).toBe(409);
      await waitUntil(
        Date.parse(drop.execution.history![0]!.occurredAt!) + 28000,
      );
      console.log(
        "TMS-05 KIT-A retorno obrigatório, conclusão antecipada recusada com 409, 28 segundos de espera após a entrega.",
      );
    }
    await perform("Concluir viagem");
    await expect(
      page.getByRole("heading", { name: "Viagem concluída" }),
    ).toBeVisible();
    expect((await read()).trip).toMatchObject({
      state: "COMPLETED",
      version: 11,
    });
    expect((await driver.post(step, { ...depart, version: 11 })).status()).toBe(
      409,
    );
    expect((await order()).order.status).toBe("DELIVERED");
    await customerPage.close();
    console.log(
      "TMS-05 KIT-A",
      trip.id,
      "120 m, 24 s, chegada antecipada 409, falha e nova tentativa, 6 de 12, replay 200, duplicações 409, 12 de 12, v11.",
    );
  });
  test("Entrega KIT persistida | eventos, pedido e saldo após reinício", async ({
    page,
    request,
  }) => {
    const {
      trip: { trip },
      state,
      after,
    } = saved();
    const api = client(request, await login(page));
    const detail = (await (
      await api.get("transport/trips/" + trip.id + "?siteId=" + state.siteId)
    ).json()) as Row<"TripDetail">;
    expect(detail.trip.state).toBe("COMPLETED");
    if (retime) {
      const url = "transport/trips/" + trip.id + "/schedule";
      const history = (await (
        await api.get(url + "?siteId=" + state.siteId)
      ).json()) as Row<"ScheduleRevision">[];
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        revision: 1,
        tripVersion: 4,
        seq: 2,
        endsAt: detail.trip.endsAt,
      });
      expect(
        (
          await api.post(url, {
            siteId: state.siteId,
            tripVersion: 11,
            revision: 1,
            seq: 2,
            waitS: 90,
            reason: "Viagem já concluída",
          })
        ).status(),
      ).toBe(409);
      console.log(
        "TMS-04 horário mantido após reinício e alteração da viagem concluída recusada.",
      );
    }
    expect(detail.stops.map((s) => s.state)).toEqual([
      "DELIVERED",
      "DELIVERED",
    ]);
    expect(detail.execution.history!.map((m) => m.action)).toEqual([
      "COMPLETE",
      "DELIVER",
      "DELIVER",
      "SERVICE",
      "ARRIVE",
      "FAIL",
      "ARRIVE",
      "DEPART",
    ]);
    const order = (await (
      await api.get("orders/" + state.orderId)
    ).json()) as Row<"Detail">;
    expect(order).toMatchObject({
      order: { status: "DELIVERED" },
      lines: [{ delivered: 12, quantity: 12 }],
    });
    expect(
      order.timeline
        .map((e) => e.action)
        .filter((a) => a?.includes("Delivered"))
        .sort(),
    ).toEqual(["OrderDelivered", "OrderPartiallyDelivered"]);
    const stock = (await (
      await api.get(
        "inventory/balances?siteId=" + state.siteId + "&lot=KIT-FINAL",
      )
    ).json()) as Row<"Balance">[];
    expect(stock.find((b) => b.id === state.staged)).toEqual(after);
    await page.getByRole("button", { name: "Transporte", exact: true }).click();
    await page.getByLabel("Base da frota").selectOption(state.siteId);
    await page.getByRole("button", { name: "Rotas", exact: true }).click();
    await page.getByLabel("Viagem registrada").selectOption(trip.id);
    const board = page.getByRole("region", { name: "Viagens da base" });
    await expect(board).toContainText("Concluída · v11");
    await expect(board).toContainText("POD-KIT2");
    await expect(page.getByTestId("route-map")).toHaveAttribute(
      "data-paths",
      /47\.0796/,
    );
    await board.screenshot({ path: "../../.local/complete36.png" });
    console.log(
      "TMS-05 KIT-A após reinício, viagem concluída, dois comprovantes, oito etapas e estoque idêntico ao despacho.",
    );
  });
}
