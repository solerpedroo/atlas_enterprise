import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { client } from "./client";
import { login } from "./login";
import type { components } from "../src/schema";
type M = components["schemas"];
const withReturn = process.env.ATLAS_RETURN_GATE === "1";
const saved = () => {
  const {
    trip: {
      trip: { id, siteId },
    },
  } = JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
    trip: { trip: Required<M["TripSummary"]> };
  };
  return {
    siteId,
    id,
    q: "?siteId=" + siteId,
    path: "transport/trips/" + id + "/expenses",
    summary: "transport/performance?siteId=" + siteId,
  };
};
const recorded = {
  documents: 1,
  reportedJourneys: 1,
  reportedDeliveries: 1,
  amountCents: 2145,
};
async function inspect(api: ReturnType<typeof client>, path: string) {
  const r = await api.get(path);
  expect(r.status(), await r.text()).toBe(200);
  const data = (await r.json()) as M["TransportIndicators"];
  expect(data.journeys).toMatchObject({
    journeys: 1,
    deliveries: 1,
    late: 1,
    meters: withReturn ? 240 : 120,
    emptyMeters: withReturn ? 120 : 0,
    grossG: 13000,
    payloadG: 13000,
    volumeMm3: 12000000,
    capacityMm3: 12000000,
    missing: 0,
  });
  expect(data.service?.failures).toBe(1);
  expect(data.service!.available!).toBeLessThanOrEqual(data.service!.vehicles!);
  expect(data.period?.zone).toBe("America/Sao_Paulo");
  return data.journeys!;
}
if (
  process.env.ATLAS_DELIVERY_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Indicadores KIT integrados | execução, despesas e autorização", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(75000);
    const { id, siteId, path, q, summary } = saved();
    const api = client(request, await login(page, "transporte.demo"));
    const body: Required<M["ExpenseCommand"]> = {
      siteId,
      category: "TOLL",
      document: "EXP-KIT01",
      amountCents: 2145,
      reason: "Pedágio do trecho de entrega",
    };
    expect(await inspect(api, summary)).toMatchObject({
      documents: 0,
      reportedJourneys: 0,
      reportedDeliveries: 0,
      amountCents: 0,
    });
    for (const days of [0, 91])
      expect((await api.get(summary + "&days=" + days)).status()).toBe(400);
    expect((await api.get(path + q + "&page=-1")).status()).toBe(400);
    expect((await api.post(path, { ...body, amountCents: 0 })).status()).toBe(
      400,
    );
    expect(
      (await api.post(path, { ...body, document: "sem prefixo" })).status(),
    ).toBe(400);
    for (const [account, status, write] of [
      ["cliente.demo", 403, 403],
      ["motorista.demo", 403, 403],
      ["admin.lab", 404, 404],
      ["auditor.demo", 200, 403],
    ] as const) {
      const other = await browser.newPage();
      const user = client(request, await login(other, account));
      expect((await user.get(summary)).status(), account).toBe(status);
      expect((await user.get(path + q)).status(), account).toBe(status);
      expect((await user.post(path, body)).status(), account).toBe(write);
      await other.close();
    }
    await page.getByRole("button", { name: "Transporte", exact: true }).click();
    await page.getByLabel("Base da frota").selectOption(siteId);
    const button = page.getByRole("button", {
      name: "Indicadores",
      exact: true,
    });
    await button.click();
    const report = page.getByRole("region", {
      name: "Indicadores operacionais",
    });
    await expect(
      report
        .locator("dt")
        .filter({ hasText: "Custo por entrega" })
        .locator(".."),
    ).toContainText("N/A");
    await page.getByRole("button", { name: "Rotas", exact: true }).click();
    await page.getByLabel("Viagem registrada").selectOption(id);
    await page.getByText("Despesas da viagem", { exact: true }).click();
    const form = page.getByRole("form", { name: "Lançar despesa" });
    await form.getByLabel("Categoria da despesa").selectOption(body.category);
    await form.getByLabel("Documento interno").fill(body.document);
    await form.getByLabel("Valor em centavos").fill(String(body.amountCents));
    await form.getByLabel("Justificativa da despesa").fill(body.reason);
    const pending = page.waitForResponse(
      (r) => r.url().endsWith("/" + path) && r.request().method() === "POST",
      { timeout: 12000 },
    );
    await form.getByRole("button", { name: "Registrar despesa" }).click();
    const r = await pending;
    expect(r.status(), await r.text()).toBe(200);
    const key = (await r.request().headerValue("idempotency-key"))!;
    expect(await api.create(path, body, key)).toBe((await r.json()).id);
    expect((await api.post(path, body)).status()).toBe(409);
    expect(
      (await api.post(path, { ...body, amountCents: 123 }, key)).status(),
    ).toBe(409);
    await expect(
      page.getByRole("table", { name: "Despesas registradas" }),
    ).toContainText(body.document);
    expect(await inspect(api, summary)).toMatchObject(recorded);
    await button.click();
    await expect(report).toContainText("0,12 km");
    if (withReturn) {
      await expect(report).toContainText("0,24 km");
      await expect(report).toContainText("50% da distância");
    }
    await expect(report).toContainText("1 viagem · 1 entrega");
    await expect(report.getByText(/R\$\s21,45/)).toHaveCount(2);
    await report.getByLabel("Período dos indicadores").selectOption("30");
    await expect(report).toContainText("100%");
    await report.screenshot({ path: "../../.local/transport39.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    console.log(
      "TMS-08 KIT-A " +
        (withReturn ? "240 m, 120 m vazios" : "120 m, 0 m vazios") +
        ", ocupação 13 kg e 12 L, uma falha, uma entrega, N/A antes da despesa, R$ 21,45 depois, replay 200, duplicações 409 e escopos conferidos.",
    );
  });
  test("Indicadores KIT persistidos | despesa por entrega após reinício", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page, "auditor.demo"));
    const { path, q, summary } = saved();
    expect(await inspect(api, summary + "&days=90")).toMatchObject(recorded);
    const rows = await (await api.get(path + q)).json();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      document: "EXP-KIT01",
      category: "TOLL",
      currency: "BRL",
      amountCents: 2145,
    });
  });
  test("Indicadores KIT persistidos | simulações isoladas da despesa operacional", async ({
    page,
    request,
  }) => {
    const { clear, blocked } = JSON.parse(
      readFileSync("../../.local/kit-route.json", "utf8"),
    ) as {
      clear: { detail: M["RouteDetail"] };
      blocked: { detail: M["RouteDetail"] };
    };
    const { siteId, summary } = saved();
    const api = client(request, await login(page, "transporte.demo"));
    const before = await inspect(api, summary);
    expect(before).toMatchObject(recorded);
    await page.getByRole("button", { name: "Transporte", exact: true }).click();
    await page.getByLabel("Base da frota").selectOption(siteId);
    await page
      .getByRole("button", { name: "Indicadores", exact: true })
      .click();
    const actual = page.getByRole("region", {
      name: "Indicadores operacionais",
    });
    await actual.getByLabel("Período dos indicadores").selectOption("30");
    await expect(actual).toContainText(/R\$\s21,45/);
    const writes: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v1/transport/") && r.method() !== "GET")
        writes.push(r.method());
    });
    const operational = page.getByRole("tab", { name: "Operação" });
    await operational.press("ArrowRight");
    const panel = page.getByRole("region", { name: "Indicadores simulados" });
    await expect(actual).toHaveCount(0);
    const select = panel.getByLabel("Execução simulada");
    const row = (name: string) =>
      panel
        .getByRole("row")
        .filter({ has: page.getByRole("rowheader", { name, exact: true }) })
        .getByRole("cell");
    await select.selectOption(clear.detail.run!.id!);
    await expect(row("Distância total")).toHaveText(["53,2 km", "53,2 km"]);
    await expect(row("Percurso vazio")).toHaveText(["26,6 km", "26,6 km"]);
    const prices = [
      clear.detail.result!.solution!.baseline!,
      clear.detail.result!.solution!.solver!,
    ].map((p) =>
      (p.costCents! / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      }),
    );
    await expect(row("Custo por entrega")).toHaveText(prices);
    await expect(panel).not.toContainText(/R\$\s21,45/);
    await page.mouse.move(0, 0);
    await page
      .locator(".indicator-views")
      .screenshot({ path: "../../.local/simulated-metrics.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await select.selectOption(blocked.detail.run!.id!);
    await expect(row("Remessas sem rota").first()).toHaveText("1");
    await expect(row("Custo por entrega").first()).toHaveText("N/A");
    await expect(row("Ocupação em peso").first()).toHaveText("N/A");
    await operational.click();
    await expect(panel).toHaveCount(0);
    await expect(actual.getByLabel("Período dos indicadores")).toHaveValue(
      "30",
    );
    await expect(actual).toContainText(/R\$\s21,45/);
    expect(writes).toEqual([]);
    expect(await inspect(api, summary)).toEqual(before);
    console.log(
      "TMS-08 KIT-A 53.200 m e 26.600 m vazios nas duas alternativas, bloqueio com omissão, N/A sem entregas, teclado e 390 px. Nenhuma escrita de transporte, despesa operacional preservada.",
    );
  });
}
