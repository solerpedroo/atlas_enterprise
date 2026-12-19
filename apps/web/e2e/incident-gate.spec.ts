import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type M = components["schemas"];
type Incident = Required<M["TransportIncident"]>;
type Api = ReturnType<typeof client>;
const path = "transport/incidents";
const state = () => {
  const {
    trip: { trip },
  } = JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
    trip: { trip: Required<M["TripSummary"]> };
  };
  return trip;
};
async function list(api: Api, done = false) {
  const r = await api.get(
    path + "?siteId=" + state().siteId + "&resolved=" + done,
  );
  expect(r.status(), await r.text()).toBe(200);
  return (await r.json()) as Incident[];
}
async function vehicle(api: Api) {
  const { siteId, vehicleId } = state();
  const data = (await (
    await api.get("transport/fleet?kind=VEHICLE&siteId=" + siteId)
  ).json()) as M["FleetResource"][];
  return data.find((v) => v.id === vehicleId)?.availability;
}
async function open(page: Page) {
  await page.getByRole("button", { name: "Transporte", exact: true }).click();
  await page.getByLabel("Base da frota").selectOption(state().siteId);
  await page.getByRole("button", { name: "Ocorrências", exact: true }).click();
  return page.getByRole("region", { name: "Ocorrências da base" });
}
if (
  process.env.ATLAS_DRIVER_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Reparo KIT integrado | revisão independente sem movimentação", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(80000);
    const trip = state(),
      siteId = trip.siteId;
    const ops = client(request, await login(page, "transporte.demo"));
    const reviewer = await browser.newPage();
    const admin = client(request, await login(reviewer));
    const read = async () =>
      (await (
        await admin.get("transport/trips/" + trip.id + "?siteId=" + siteId)
      ).json()) as Required<M["TripDetail"]>;
    const before = await read();
    expect(before.trip.state).toBe("DISPATCHED");
    expect(await vehicle(ops)).toBe("BREAKDOWN");
    const incident = (await list(ops)).find(
      (r) => r.tripId === trip.id && r.kind === "BREAKDOWN",
    )!;
    expect(incident).toMatchObject({
      decision: "OPEN",
      revision: 0,
      reason: "Falha de partida na doca",
    });
    const url = path + "/" + incident.id + "/reviews";
    const body: M["RepairReview"] = {
      siteId,
      decision: "PROPOSE",
      revision: 0,
      evidence: "OS-0123",
      reason: "Inspeção do motor na doca",
    };
    for (const [account, status, write] of [
      ["motorista.demo", 403, 403],
      ["admin.lab", 404, 404],
      ["auditor.demo", 200, 403],
    ] as const) {
      const other = await browser.newPage();
      const user = client(request, await login(other, account));
      expect((await user.get(path + "?siteId=" + siteId)).status()).toBe(
        status,
      );
      expect((await user.post(url, body)).status()).toBe(write);
      await other.close();
    }
    expect(
      (await ops.post(url, { ...body, evidence: "inválido" })).status(),
    ).toBe(400);
    expect(
      (await ops.post(url, { ...body, decision: "APPROVE" })).status(),
    ).toBe(409);
    const attempts = await Promise.all([
      ops.post(url, body),
      ops.post(url, body),
    ]);
    expect(attempts.map((r) => r.status()).sort()).toEqual([200, 409]);
    expect(
      (
        await ops.post(url, { ...body, revision: 1, decision: "APPROVE" })
      ).status(),
    ).toBe(409);
    expect(
      (
        await admin.post(url, {
          ...body,
          revision: 1,
          decision: "APPROVE",
          evidence: "OS-9999",
        })
      ).status(),
    ).toBe(409);
    await admin.create(url, {
      ...body,
      revision: 1,
      decision: "REJECT",
      reason: "Falta confirmar o teste de partida",
    });
    expect(await vehicle(ops)).toBe("BREAKDOWN");
    const panel = await open(page);
    await expect(panel).toContainText("Reparo recusado");
    const form = panel.getByRole("form", { name: "Reparo na base" });
    await form.getByLabel("Ordem de serviço").fill("OS-0456");
    await form
      .getByLabel("Justificativa")
      .fill("Motor reparado e partida testada na doca");
    await form.getByRole("button", { name: "Propor liberação" }).click();
    await expect(panel).toContainText("Outro operador precisa revisar");
    expect(await vehicle(ops)).toBe("BREAKDOWN");
    const review = await open(reviewer);
    await expect(review).toContainText("OS-0456");
    await expect(review).toContainText("Revisão 3");
    await review
      .getByLabel("Justificativa")
      .fill("Ordem e teste de partida verificados");
    await review.getByLabel("Justificativa").blur();
    await review.screenshot({ path: "../../.local/incident40.png" });
    const pending = reviewer.waitForResponse(
      (r) => r.url().endsWith("/" + url) && r.request().method() === "POST",
    );
    await review.getByRole("button", { name: "Aprovar reparo" }).click();
    const r = await pending;
    expect(r.status(), await r.text()).toBe(200);
    const key = (await r.request().headerValue("idempotency-key"))!;
    expect(await admin.create(url, r.request().postDataJSON(), key)).toBe(
      (await r.json()).id,
    );
    expect((await admin.post(url, r.request().postDataJSON())).status()).toBe(
      409,
    );
    await expect(review).toContainText("Nenhuma ocorrência em aberto");
    await review.getByRole("button", { name: "Resolvidas" }).click();
    await expect(review).toContainText("Reparo aprovado");
    expect(await vehicle(ops)).toBe("ASSIGNED");
    const after = await read();
    expect(after.trip).toEqual(before.trip);
    expect(after.stops).toEqual(before.stops);
    expect(after.execution).toEqual(before.execution);
    expect(after.reports.find((r) => r.id === incident.id)?.resolved).toBe(
      true,
    );
    await reviewer.close();
    console.log(
      "TMS-07 KIT-A propostas concorrentes 200/409, autoaprovação e ordem divergente 409, recusa, nova proposta, aprovação independente e replay 200. Veículo retido na viagem, paradas e execução inalteradas.",
    );
  });
  test("Reparo KIT persistido | histórico, custódia e nova pane", async ({
    page,
    request,
    browser,
  }) => {
    const trip = state();
    const audit = client(request, await login(page, "auditor.demo"));
    expect(
      (await list(audit, true)).find((r) => r.tripId === trip.id),
    ).toMatchObject({ decision: "APPROVE", revision: 4, evidence: "OS-0456" });
    expect(await vehicle(audit)).toBe("ASSIGNED");
    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const driver = client(request, await login(phone, "motorista.demo"));
    await phone.getByLabel("Viagem atribuída").selectOption(trip.id);
    await expect(phone.getByText("Reparo aprovado")).toBeVisible();
    await expect(
      phone.getByRole("button", { name: "Confirmar partida" }),
    ).toBeVisible();
    const url = "driver/trips/" + trip.id + "/reports";
    const note = {
      kind: "BREAKDOWN",
      version: trip.version,
      reason: "Nova falha detectada durante a conferência",
    };
    await driver.create(url, note);
    expect((await driver.post(url, note)).status()).toBe(409);
    expect(await vehicle(audit)).toBe("BREAKDOWN");
    expect((await list(audit)).find((r) => r.tripId === trip.id)).toMatchObject(
      { reason: note.reason, decision: "OPEN" },
    );
    await phone.reload();
    await expect(phone.getByText("Reparo aprovado")).toBeVisible();
    await expect(phone.getByText(/Veículo bloqueado por falha/)).toBeVisible();
    await expect(
      phone.getByRole("button", { name: "Confirmar partida" }),
    ).toHaveCount(0);
    await phone.close();
    console.log(
      "TMS-07 KIT-A histórico e custódia após reinício, nova pane bloqueia o mesmo veículo, duplicação 409.",
    );
  });
}
