import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";

type SimScenarioView = {
  id: string;
  scenarioCode: string;
  operationalFingerprint: string;
};
type SimRunSummary = {
  id: string;
  scenarioCode: string;
  state: string;
  normalizedEventHash: string | null;
  eventCount: number;
};
type SimRunDetail = {
  run: SimRunSummary;
  result: {
    status: string;
    normalizedEventHash: string;
    eventCount: number;
    kpis: {
      otifPct: number;
      fillRatePct: number;
      unmetUnits: number;
      totalCostCents: number;
      cascadingImpacts: string[];
    };
    replicaStats: {
      replicas: number;
      seeds: number[];
      uncertaintyNote: string;
    };
    reasonCodes: string[];
    proposal: { summary: string; requiresHumanApproval: boolean } | null;
  } | null;
  operationalStateUnchanged: boolean;
};

async function waitSim(
  api: ReturnType<typeof client>,
  id: string,
): Promise<SimRunDetail> {
  for (let i = 0; i < 60; i++) {
    const r = await api.get(`simulation/runs/${id}`);
    expect(r.status()).toBe(200);
    const d = (await r.json()) as SimRunDetail;
    if (d.run.state === "COMPLETED") return d;
    await new Promise((res) => setTimeout(res, 350));
  }
  throw new Error(`Timeout waiting for simulation ${id}`);
}

test("SIM-01 a SIM-06 ALG-08 TWIN-06 E2E-09 S00-S09 | simulação isolada, determinismo seed 42, seek por checkpoint, comparação, conversão e isolamento", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(120000);
  const labPage = await browser.newPage();
  const [plannerSession, labSession] = await Promise.all([
    login(page, "planejamento.demo"),
    login(labPage, "admin.lab"),
  ]);
  const planner = client(request, plannerSession);
  const lab = client(request, labSession);

  // Open TWIN-06 Simulation Theater in UI and verify permanent SIMULAÇÃO banner
  await page.getByRole("button", { name: "Simulação" }).click();
  await expect(
    page.getByRole("banner", { name: "Modo Simulação" }),
  ).toBeVisible();
  await expect(page.getByText(/MODO SIMULAÇÃO/i)).toBeVisible();

  // 1. Run S00 twice with seed=42 -> identical normalized event hash & KPIs + zero operational state mutation
  const sc0Res = await planner.post("simulation/scenarios", {
    name: "Base 7 dias S00",
    scenarioCode: "S00",
    horizonHours: 168,
    seed: 42,
    replicas: 3,
    ordersPerHour: 1,
    customIntervention: null,
    reason: "Cenário baseline G8",
  });
  expect(sc0Res.status()).toBe(201);
  const sc0 = (await sc0Res.json()) as SimScenarioView;

  const r0a = (await (
    await planner.post(`simulation/scenarios/${sc0.id}/runs`, {
      reason: "Execução 1 seed 42",
    })
  ).json()) as SimRunSummary;
  const r0b = (await (
    await planner.post(`simulation/scenarios/${sc0.id}/runs`, {
      reason: "Execução 2 seed 42",
    })
  ).json()) as SimRunSummary;

  const [d0a, d0b] = await Promise.all([
    waitSim(planner, r0a.id),
    waitSim(planner, r0b.id),
  ]);
  expect(d0a.operationalStateUnchanged).toBe(true);
  expect(d0b.operationalStateUnchanged).toBe(true);
  expect(d0a.result!.normalizedEventHash).toBe(d0b.result!.normalizedEventHash);
  expect(d0a.result!.kpis).toEqual(d0b.result!.kpis);

  // Tenant B isolation -> 404
  expect((await lab.get(`simulation/runs/${r0a.id}`)).status()).toBe(404);

  // 2. Run S02 (machine outage at hour 24) & verify causal event timing + checkpoint seek
  const sc2 = (await (
    await planner.post("simulation/scenarios", {
      name: "Falha máquina S02",
      scenarioCode: "S02",
      horizonHours: 168,
      seed: 42,
      replicas: 3,
      ordersPerHour: 1,
      customIntervention: null,
      reason: "Teste causalidade S02",
    })
  ).json()) as SimScenarioView;
  const r2 = (await (
    await planner.post(`simulation/scenarios/${sc2.id}/runs`, {
      reason: "Exec S02",
    })
  ).json()) as SimRunSummary;
  const d2 = await waitSim(planner, r2.id);
  expect(d2.operationalStateUnchanged).toBe(true);

  const seekBefore = await (
    await planner.get(`simulation/runs/${r2.id}/seek?atHour=12`)
  ).json();
  expect(seekBefore.reconstructedState.activeAlerts).not.toContain(
    "MACHINE_OUTAGE",
  );
  const seekDuring = await (
    await planner.get(`simulation/runs/${r2.id}/seek?atHour=28`)
  ).json();
  expect(seekDuring.checkpointHour).toBeLessThanOrEqual(28);
  expect(seekDuring.reconstructedState.simTimeHours).toBe(28);

  // 3. Run S08 (combined S01+S02+S03) & compare with S00 baseline
  const sc8 = (await (
    await planner.post("simulation/scenarios", {
      name: "Cascata combinada S08",
      scenarioCode: "S08",
      horizonHours: 168,
      seed: 42,
      replicas: 3,
      ordersPerHour: 1,
      customIntervention: null,
      reason: "Teste cascata S08",
    })
  ).json()) as SimScenarioView;
  const r8 = (await (
    await planner.post(`simulation/scenarios/${sc8.id}/runs`, {
      reason: "Exec S08",
    })
  ).json()) as SimRunSummary;
  const d8 = await waitSim(planner, r8.id);
  expect(d8.result!.kpis.cascadingImpacts.length).toBeGreaterThanOrEqual(3);

  const cmpRes = await planner.get(
    `simulation/compare?baselineRunId=${r0a.id}&candidateRunId=${r8.id}`,
  );
  expect(cmpRes.status()).toBe(200);
  const cmp = await cmpRes.json();
  expect(cmp.sameOperationalSnapshot).toBe(true);
  expect(cmp.sameSeed).toBe(true);

  // 4. SIM-06: Convert feasible S08 proposal to PlanningStudio run (QUEUED, not applied operationally!)
  const convRes = await planner.post(
    `simulation/runs/${r8.id}/convert-to-plan`,
    {
      reason: "Converter proposta de mitigação S08",
    },
  );
  expect(convRes.status()).toBe(202);
  const conv = await convRes.json();
  expect(conv.planningState).toBe("QUEUED");

  // Operational state STILL unchanged after convert-to-plan!
  const d8After = (await (
    await planner.get(`simulation/runs/${r8.id}`)
  ).json()) as SimRunDetail;
  expect(d8After.operationalStateUnchanged).toBe(true);

  // 5. S09 infeasible scenario -> INFEASIBLE, cannot convert to operational plan (409)
  const sc9 = (await (
    await planner.post("simulation/scenarios", {
      name: "Caso inviável S09",
      scenarioCode: "S09",
      horizonHours: 72,
      seed: 42,
      replicas: 1,
      ordersPerHour: 1,
      customIntervention: null,
      reason: "Teste inviável S09",
    })
  ).json()) as SimScenarioView;
  const r9 = (await (
    await planner.post(`simulation/scenarios/${sc9.id}/runs`, {
      reason: "Exec S09",
    })
  ).json()) as SimRunSummary;
  const d9 = await waitSim(planner, r9.id);
  expect(d9.result!.status).toBe("INFEASIBLE");
  expect(d9.result!.reasonCodes.length).toBeGreaterThan(0);
  expect(d9.result!.proposal).toBeNull();
  const convInf = await planner.post(
    `simulation/runs/${r9.id}/convert-to-plan`,
    {
      reason: "Tentativa indevida em S09",
    },
  );
  expect(convInf.status()).toBe(409);

  // Verify playback controls & theater visible in UI
  await expect(page.getByRole("button", { name: /Reproduzir/i })).toBeVisible({
    timeout: 10000,
  });
  await page.getByRole("button", { name: "Step +4h" }).click();
  await expect(page.getByText(/Relógio lógico: Dia 1 · 04:00/)).toBeVisible();

  // Open the completed run explicitly. The last run can be infeasible.
  const outage = page.getByRole("row").filter({ hasText: r2.id.slice(0, 8) });
  await outage.getByRole("button", { name: "Abrir teatro" }).click();
  await expect(
    outage.getByRole("button", { name: "Abrir teatro" }),
  ).toHaveAttribute("aria-pressed", "true");
  const plot = page.locator(".history-plot");
  await plot.getByRole("combobox").selectOption("cumulativeCostCents");
  const history = plot.getByRole("slider", {
    name: "Navegar no histórico da simulação",
  });
  await history.press("Home");
  const sought = page.waitForResponse(
    (r) => r.url().endsWith("/" + r2.id + "/seek?atHour=4") && r.ok(),
  );
  for (let hour = 0; hour < 4; hour++) await history.press("ArrowRight");
  expect((await (await sought).json()).requestedHour).toBe(4);
  await expect(history).toHaveValue("4");
  await expect(page.getByText(/Relógio lógico: Dia 1 · 04:00/)).toBeVisible();
  await plot.locator("summary").click();
  await plot.getByRole("button", { name: "Ir para 24 h", exact: true }).click();
  await expect(history).toHaveValue("24");
  await expect(page.getByText(/Relógio lógico: Dia 2 · 00:00/)).toBeVisible();

  await labPage.close();
});

test("SIM-03 cancel | cancelamento real de simulação em fila enquanto engine está parado", async ({
  page,
  request,
}) => {
  const planner = client(request, await login(page, "planejamento.demo"));
  const sc = (await (
    await planner.post("simulation/scenarios", {
      name: "Cancel S04",
      scenarioCode: "S04",
      horizonHours: 72,
      seed: 42,
      replicas: 1,
      ordersPerHour: 1,
      customIntervention: null,
      reason: "Cancelamento real SIM-03",
    })
  ).json()) as SimScenarioView;
  const run = (await (
    await planner.post(`simulation/scenarios/${sc.id}/runs`, {
      reason: "Fila cancel",
    })
  ).json()) as SimRunSummary;
  expect(run.state).toBe("QUEUED");
  const cancelRes = await planner.post(`simulation/runs/${run.id}/cancel`, {
    reason: "Cancelado antes de processar",
  });
  expect(cancelRes.status()).toBe(200);
  expect(((await cancelRes.json()) as SimRunSummary).state).toBe("CANCELLED");
});
