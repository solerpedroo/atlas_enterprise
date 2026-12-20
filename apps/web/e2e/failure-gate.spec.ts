const incidentKind = process.env.ATLAS_DISRUPTION ?? "BREAKDOWN";
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
const saved = () =>
  JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
    trip: { trip: Row<"TripSummary">; stops: Row<"TripStop">[] };
    state: { orderId: string; siteId: string; units: string[]; staged: string };
    after: Row<"Balance">;
  };

const reason = "Viagem interrompida. Aguardar recuperação dos volumes.";
async function verify(api: ReturnType<typeof client>) {
  const {
    trip: { trip },
    state,
    after,
  } = saved();
  const detail = (await (
    await api.get("transport/trips/" + trip.id + "?siteId=" + state.siteId)
  ).json()) as Row<"TripDetail">;
  expect(detail.trip).toMatchObject({ state: "FAILED", version: 5 });
  expect(detail.stops.map((s) => s.state)).toEqual(["DELIVERED", "SKIPPED"]);
  expect(detail.execution.failure).toMatchObject({
    retained: 2,
    skipped: 1,
    reason,
  });
  expect(detail.execution.history?.map((m) => m.action)).toEqual(["DEPART"]);
  expect(
    detail.execution.parcels
      ?.filter((p) => !p.receipt)
      .map((p) => p.unitId)
      .sort(),
  ).toEqual([...state.units].sort());
  expect(detail.reports).toContainEqual(
    expect.objectContaining({ kind: incidentKind, resolved: false }),
  );
  const balances = (await (
    await api.get(
      "inventory/balances?siteId=" + state.siteId + "&lot=KIT-FINAL",
    )
  ).json()) as Row<"Balance">[];
  expect(balances.find((b) => b.id === state.staged)).toEqual(after);
  for (const [kind, id] of [
    ["VEHICLE", trip.vehicleId],
    ["DRIVER", trip.driverId],
  ] as const) {
    const fleet = (await (
      await api.get("transport/fleet?siteId=" + state.siteId + "&kind=" + kind)
    ).json()) as Row<"FleetResource">[];
    expect(fleet.find((r) => r.id === id)?.availability).toBe("CUSTODY");
  }
}
if (
  process.env.ATLAS_FAILURE_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Falha KIT integrada | custódia, autorização exata e encerramento", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(100000);
    const {
      trip: { trip, stops },
      state,
    } = saved();
    const admin = client(request, await login(page));
    const other = await browser.newPage();
    const driver = client(request, await login(other, "motorista.demo"));
    const url = "driver/trips/" + trip.id;
    const end = "transport/trips/" + trip.id + "/failure";
    await driver.create(url + "/reports", {
      kind: "CUSTODY",
      version: 3,
      reason: "Recebimento de dois volumes",
    });
    await expect
      .poll(() => Date.now(), { timeout: 38000, intervals: [250, 500, 1000] })
      .toBeGreaterThan(Date.parse(stops[0]!.endsAt));
    await driver.create(url + "/execution", {
      action: "DEPART",
      version: 3,
      units: [],
      reason: "Partida com carga lacrada",
    });
    const cmd: M["FailTrip"] = {
      siteId: state.siteId,
      version: 4,
      retained: state.units,
      skipped: [2],
      reason,
    };
    expect((await admin.post(end, cmd)).status()).toBe(409);
    if (process.env.ATLAS_TRAVEL_GATE === "1") {
      // The intermediate checkpoint is nine seconds from the base on the campus graph.
      const reached = Date.now() + 10000;
      await expect
        .poll(() => Date.now(), { timeout: 15000, intervals: [500] })
        .toBeGreaterThanOrEqual(reached);
    }
    const reportId = await driver.create(url + "/reports", {
      kind: incidentKind,
      version: 4,
      reason:
        incidentKind === "DELAY"
          ? "Atraso que exige troca de equipe"
          : incidentKind === "ROAD_CLOSED"
            ? "Interdição após a portaria"
            : "Pane mecânica em trânsito",
    });
    const fault = {
      ...cmd,
      reportId,
      ...(incidentKind === "ROAD_CLOSED"
        ? { blockedFrom: "PORTARIA", blockedTo: "DEST-01" }
        : {}),
    };
    expect((await driver.post(end, fault)).status()).toBe(403);
    expect(
      (
        await admin.post(end, { ...fault, reportId: crypto.randomUUID() })
      ).status(),
    ).toBe(409);
    expect(
      (
        await admin.post(end, {
          ...fault,
          blockedFrom: "DEST-01",
          blockedTo: "PORTARIA",
        })
      ).status(),
    ).toBe(409);
    if (incidentKind === "ROAD_CLOSED")
      expect((await admin.post(end, { ...cmd, reportId })).status()).toBe(409);

    for (const change of [
      { version: 3 },
      { skipped: [] },
      { retained: state.units.slice(1) },
      { skipped: [2, 2] },
    ]) {
      expect((await admin.post(end, { ...fault, ...change })).status()).toBe(
        409,
      );
    }
    expect((await admin.post(end, { ...cmd, retained: [] })).status()).toBe(
      400,
    );
    await page.getByRole("button", { name: "Transporte", exact: true }).click();
    await page.getByLabel("Base da frota").selectOption(state.siteId);
    await page.getByRole("button", { name: "Rotas", exact: true }).click();
    await page.getByLabel("Viagem registrada").selectOption(trip.id);
    const form = page.getByRole("form", { name: "Encerramento por falha" });
    await expect(form.getByLabel("Ocorrência que motivou a troca")).toHaveValue(
      reportId,
    );
    if (incidentKind === "ROAD_CLOSED")
      await form
        .getByLabel("Trecho interditado")
        .selectOption({ label: "PORTARIA → DEST-01" });
    await form.getByLabel("Motivo do encerramento").fill(reason);
    await expect(
      page.getByRole("button", { name: "Aprovar novo horário" }),
    ).toHaveCount(incidentKind === "DELAY" ? 1 : 0);
    const button = form.getByRole("button", {
      name: "Encerrar viagem por falha",
    });
    await expect(button).toBeDisabled();
    await form.getByLabel(/Autorizo pular as paradas 2/).check();
    const posted = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/" + end),
    );
    await button.click();
    const response = await posted;
    expect(response.status(), await response.text()).toBe(200);
    const key = (await response.request().headerValue("idempotency-key"))!;
    expect(
      await admin.create(end, response.request().postDataJSON(), key),
    ).toBe(trip.id);
    expect((await admin.post(end, cmd)).status()).toBe(409);
    const notice = page.getByRole("status").filter({ hasText: reason });
    await expect(notice).toContainText("2 vol. sob custódia");
    await notice.screenshot({ path: "../../.local/failure43.png" });
    await verify(admin);
    console.log("TMS-07 KIT-A causa validada", incidentKind);
    expect(
      (
        await driver.post(url + "/execution", {
          action: "COMPLETE",
          version: 5,
          units: [],
          reason,
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await driver.post(url + "/reports", {
          kind: "DELAY",
          version: 5,
          reason,
        })
      ).status(),
    ).toBe(409);
    await other.close();
    console.log(
      "TMS-05 KIT-A",
      trip.id,
      "sem ocorrência 409, motorista 403, autorização divergente 409, replay 200, nova chave 409, FAILED v5, SKIPPED 2, dois volumes retidos.",
    );
  });
  test("Falha KIT persistida | saldo, pane, recursos e portal após reinício", async ({
    page,
    browser,
    request,
  }) => {
    const {
      trip: { trip },
    } = saved();
    await verify(client(request, await login(page)));
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const driver = client(request, await login(mobile, "motorista.demo"));
    const read = (await (
      await driver.get("driver/trips/" + trip.id)
    ).json()) as Row<"DriverDetail">;
    expect(read.trip.state).toBe("FAILED");
    await mobile.getByLabel("Viagem atribuída").selectOption(trip.id);
    await expect(
      mobile.getByText("Custódia mantida", { exact: true }),
    ).toBeVisible();
    await expect(mobile.getByText(reason, { exact: true })).toBeVisible();
    await mobile.close();
    console.log(
      "TMS-05 KIT-A",
      trip.id,
      "após reinício, saldo inalterado, ocorrência aberta, CUSTODY para motorista e veículo, sem comprovante.",
    );
  });
}
