import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";

type PlanRunSummary = {
  id: string;
  parentRunId: string | null;
  actor: string;
  state: string;
  horizonDays: number;
  freezeDays: number;
  maxPasses: number;
  seed: number;
  inputHash: string;
  stateFingerprint: string;
};

type PlanRunDetail = {
  run: PlanRunSummary;
  snapshot: {
    lanes: Array<{ id: string }>;
    demands: Array<{ orderId: string }>;
  };
  result: {
    algorithmId: string;
    status: string;
    selected: string | null;
    decompositionNotice: string;
    violations: string[];
    baseline: {
      status: string;
      score: {
        unmetPriorityUnits: number;
        latenessPenaltyCents: number;
        totalOperationalCostCents: number;
        planChanges: number;
        fillRatePct: number;
      };
    };
    proposal: {
      status: string;
      score: {
        unmetPriorityUnits: number;
        latenessPenaltyCents: number;
        totalOperationalCostCents: number;
        planChanges: number;
        fillRatePct: number;
      };
      unmet: Array<{ orderId: string; reasonCode: string }>;
      explanations: string[];
    };
  } | null;
  decisions: Array<{ action: string; reason: string }>;
  appliedActions: Array<{
    id: string;
    kind: string;
    sku: string;
    quantity: number;
  }>;
  stateStale: boolean;
};

async function waitRunState(
  api: ReturnType<typeof client>,
  id: string,
  expected: string[],
): Promise<PlanRunDetail> {
  let last: PlanRunDetail | null = null;
  for (let i = 0; i < 60; i++) {
    const res = await api.get(`planning/runs/${id}`);
    expect(res.status()).toBe(200);
    last = (await res.json()) as PlanRunDetail;
    if (expected.includes(last.run.state)) return last;
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(
    `Timeout waiting for run ${id} in ${expected.join(",")}; last=${last?.run.state}`,
  );
}

test("PLN-01 a PLN-05 ALG-03 ALG-09 E2E-07 E2E-10 E2E-16 | estúdio integrado, separação de funções, inviável, stale 409, replanejamento e isolamento", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(120000);
  const tag = Date.now().toString(36).toUpperCase().slice(-6);

  const adminPage = await browser.newPage();
  const auditPage = await browser.newPage();
  const labPage = await browser.newPage();
  const [plannerSession, adminSession, auditSession, labSession] =
    await Promise.all([
      login(page, "planejamento.demo"),
      login(adminPage, "admin.demo"),
      login(auditPage, "auditor.demo"),
      login(labPage, "admin.lab"),
    ]);
  const planner = client(request, plannerSession);
  const admin = client(request, adminSession);
  const auditor = client(request, auditSession);
  const lab = client(request, labSession);

  // Ensure a fresh site, SKU, and inventory receipt exist so planning has guaranteed live supply
  const sites = await admin.sites();
  const dc = sites.find((s) => s.kind === "DC" && s.active) ?? sites[0]!;
  const sku = "PLNSKU" + tag;
  const productId = await admin.create("products", {
    sku,
    name: "Kit Planejamento " + tag,
    uom: "UN",
    massG: 500,
    widthMm: 100,
    heightMm: 100,
    depthMm: 100,
    packaging: "Caixa",
    temperature: "AMBIENT",
    maxStackG: 2000,
    costCents: 2500,
    safety: 0,
    leadDays: 1,
    perishable: false,
  });
  await admin.create("inventory/receipts", {
    productId,
    siteId: dc.id,
    locationId: dc.mainLocation,
    reason: "Estoque inicial G7 " + tag,
    quantity: 20,
    quarantine: false,
    expiresOn: "2099-01-01",
    lot: "LOT" + tag,
  });

  // Open PlanningStudio UI as planner
  await page.getByRole("button", { name: "Planejamento" }).click();
  await expect(
    page.getByRole("heading", { name: /Estúdio de Planejamento Integrado/i }),
  ).toBeVisible();

  // 1. Submit feasible integrated planning run as PLANNER
  const run1Res = await planner.post("planning/runs", {
    horizonDays: 10,
    freezeDays: 0,
    maxPasses: 3,
    seed: 42,
    timeLimitMs: 5000,
    parentRunId: null,
    blockedLaneIds: [],
    frozenOrderIds: [],
    extraDemands: [
      {
        orderId: `ORD-G7-${tag}`,
        site: dc.code,
        sku,
        quantity: 8,
        dueDay: 4,
        priority: 5,
        mode: "DOMESTIC",
        frozen: false,
        allowLate: true,
      },
    ],
    excludeExistingSupply: false,
    reason: "Rodada integrada G7 " + tag,
  });
  expect(run1Res.status()).toBe(202);
  const run1 = (await run1Res.json()) as PlanRunSummary;
  const ready1 = await waitRunState(planner, run1.id, ["READY"]);
  expect(ready1.result).toBeTruthy();
  expect(ready1.result!.algorithmId).toBe("ALG-09");
  expect(ready1.result!.status).toBe("FEASIBLE");
  expect(ready1.result!.violations).toEqual([]);
  expect(ready1.result!.proposal.score.fillRatePct).toBeGreaterThan(0);
  // Proposal must never worsen lexicographic score vs feasible baseline
  const pLex = ready1.result!.proposal.score;
  const bLex = ready1.result!.baseline.score;
  expect(pLex.unmetPriorityUnits).toBeLessThanOrEqual(bLex.unmetPriorityUnits);

  // Verify UI renders comparison & decomposition notice
  await expect(
    page.getByText(/Decomposição coordenada por horizonte/i),
  ).toBeVisible({
    timeout: 10000,
  });

  // 2. Separation of duties: planner (requester) cannot approve own plan -> 403
  const selfApprove = await planner.post(`planning/runs/${run1.id}/approve`, {
    reason: "Autoaprovação proibida",
  });
  expect(selfApprove.status()).toBe(403);

  // Auditor can read (200) but cannot submit (403)
  expect((await auditor.get(`planning/runs/${run1.id}`)).status()).toBe(200);
  expect(
    (
      await auditor.post("planning/runs", {
        horizonDays: 5,
        freezeDays: 0,
        maxPasses: 2,
        seed: 42,
        timeLimitMs: 2000,
        parentRunId: null,
        blockedLaneIds: [],
        frozenOrderIds: [],
        extraDemands: [],
        excludeExistingSupply: false,
        reason: "Auditor bloqueado",
      })
    ).status(),
  ).toBe(403);

  // Multi-tenant isolation: Tenant B (admin.lab) gets 404
  expect((await lab.get(`planning/runs/${run1.id}`)).status()).toBe(404);

  // 3. Admin approves and applies run1 idempotently
  const approved1 = await admin.post(`planning/runs/${run1.id}/approve`, {
    reason: "Aprovado com separação de funções",
  });
  expect(approved1.status()).toBe(200);
  expect(((await approved1.json()) as PlanRunDetail).run.state).toBe(
    "APPROVED",
  );

  const applyKey = crypto.randomUUID();
  const apply1 = await admin.post(
    `planning/runs/${run1.id}/apply`,
    { reason: "Aplicação atômica G7" },
    applyKey,
  );
  expect(apply1.status()).toBe(200);
  const applied1 = (await apply1.json()) as PlanRunDetail;
  expect(applied1.run.state).toBe("APPLIED");
  expect(applied1.appliedActions.length).toBeGreaterThan(0);

  // Idempotent retry with same Idempotency-Key -> same applied actions, zero duplicates
  const applyRetry = await admin.post(
    `planning/runs/${run1.id}/apply`,
    { reason: "Aplicação atômica G7" },
    applyKey,
  );
  expect(applyRetry.status()).toBe(200);
  const appliedRetry = (await applyRetry.json()) as PlanRunDetail;
  expect(appliedRetry.appliedActions.length).toBe(
    applied1.appliedActions.length,
  );

  // 4. E2E-16: Infeasible plan (no supply/offers) -> READY with INFEASIBLE, approve blocked with 409
  const infRes = await planner.post("planning/runs", {
    horizonDays: 5,
    freezeDays: 0,
    maxPasses: 2,
    seed: 42,
    timeLimitMs: 3000,
    parentRunId: null,
    blockedLaneIds: [],
    frozenOrderIds: [],
    extraDemands: [
      {
        orderId: `ORD-INF-${tag}`,
        site: dc.code,
        sku,
        quantity: 50,
        dueDay: 1,
        priority: 5,
        mode: "DOMESTIC",
        frozen: true,
        allowLate: false,
      },
    ],
    excludeExistingSupply: true,
    reason: "Cenário inviável sem oferta " + tag,
  });
  expect(infRes.status()).toBe(202);
  const infRun = (await infRes.json()) as PlanRunSummary;
  const infReady = await waitRunState(planner, infRun.id, ["READY"]);
  expect(infReady.result!.status).toBe("INFEASIBLE");
  expect(infReady.result!.selected).toBeNull();
  expect(infReady.result!.proposal.unmet.length).toBeGreaterThan(0);

  const infApprove = await admin.post(`planning/runs/${infRun.id}/approve`, {
    reason: "Tentativa indevida em plano inviável",
  });
  expect(infApprove.status()).toBe(409);

  const infReject = await admin.post(`planning/runs/${infRun.id}/reject`, {
    reason: "Rejeitado por inviabilidade documentada",
  });
  expect(infReject.status()).toBe(200);
  expect(((await infReject.json()) as PlanRunDetail).run.state).toBe(
    "REJECTED",
  );

  // 5. PLN-04 / E2E-10: Concurrent operational state mutation -> 409 STALE on apply
  const run2Res = await planner.post("planning/runs", {
    horizonDays: 10,
    freezeDays: 0,
    maxPasses: 2,
    seed: 42,
    timeLimitMs: 4000,
    parentRunId: null,
    blockedLaneIds: [],
    frozenOrderIds: [],
    extraDemands: [
      {
        orderId: `ORD-STALE-${tag}`,
        site: dc.code,
        sku,
        quantity: 5,
        dueDay: 4,
        priority: 4,
        mode: "DOMESTIC",
        frozen: false,
        allowLate: true,
      },
    ],
    excludeExistingSupply: false,
    reason: "Teste stale 409 " + tag,
  });
  expect(run2Res.status()).toBe(202);
  const run2 = (await run2Res.json()) as PlanRunSummary;
  await waitRunState(planner, run2.id, ["READY"]);
  expect(
    (
      await admin.post(`planning/runs/${run2.id}/approve`, {
        reason: "Aprovado antes de mutação concorrente",
      })
    ).status(),
  ).toBe(200);

  // Mutate live stock concurrently
  await admin.create("inventory/receipts", {
    productId,
    siteId: dc.id,
    locationId: dc.mainLocation,
    reason: "Mutação concorrente para stale " + tag,
    quantity: 3,
    quarantine: false,
    expiresOn: "2099-01-01",
    lot: "LOT2" + tag,
  });

  const staleApply = await admin.post(`planning/runs/${run2.id}/apply`, {
    reason: "Tentativa sobre snapshot obsoleto",
  });
  expect(staleApply.status()).toBe(409);
  const staleDetail = (await staleApply.json()) as PlanRunDetail;
  expect(staleDetail.run.state).toBe("STALE");
  expect(staleDetail.decisions.some((d) => d.action === "STALE_CONFLICT")).toBe(
    true,
  );

  // 6. PLN-05: Incident replanning with freezeDays and parentRunId
  const blockedIds = ready1.snapshot.lanes.length
    ? [ready1.snapshot.lanes[0]!.id]
    : [];
  const replanRes = await planner.post("planning/runs", {
    horizonDays: 10,
    freezeDays: 2,
    maxPasses: 3,
    seed: 42,
    timeLimitMs: 4000,
    parentRunId: run1.id,
    blockedLaneIds: blockedIds,
    frozenOrderIds: [`ORD-G7-${tag}`],
    extraDemands: [
      {
        orderId: `ORD-G7-${tag}`,
        site: dc.code,
        sku,
        quantity: 8,
        dueDay: 4,
        priority: 5,
        mode: "DOMESTIC",
        frozen: true,
        allowLate: true,
      },
    ],
    excludeExistingSupply: false,
    reason: "Replanejamento de incidente com horizonte congelado " + tag,
  });
  expect(replanRes.status()).toBe(202);
  const replan = (await replanRes.json()) as PlanRunSummary;
  const replanReady = await waitRunState(planner, replan.id, ["READY"]);
  expect(replanReady.run.parentRunId).toBe(run1.id);
  expect(replanReady.run.freezeDays).toBe(2);
  expect(
    replanReady.result!.proposal.explanations.some((e) =>
      e.toLowerCase().includes("congelado"),
    ),
  ).toBe(true);

  await Promise.all([adminPage.close(), auditPage.close(), labPage.close()]);
});

test("PLN-06 cancel | cancelamento real de job em fila enquanto engine está parado", async ({
  page,
  request,
}) => {
  const planner = client(request, await login(page, "planejamento.demo"));
  const sites = await planner.sites();
  const dc = sites.find((s) => s.kind === "DC" && s.active) ?? sites[0]!;
  const res = await planner.post("planning/runs", {
    horizonDays: 7,
    freezeDays: 0,
    maxPasses: 2,
    seed: 42,
    timeLimitMs: 3000,
    parentRunId: null,
    blockedLaneIds: [],
    frozenOrderIds: [],
    extraDemands: [
      {
        orderId: "ORD-CANCEL-G7",
        site: dc.code,
        sku: "KIT-A",
        quantity: 4,
        dueDay: 3,
        priority: 4,
        mode: "DOMESTIC",
        frozen: false,
        allowLate: true,
      },
    ],
    excludeExistingSupply: false,
    reason: "Teste de cancelamento real PLN-06",
  });
  expect(res.status()).toBe(202);
  const run = (await res.json()) as PlanRunSummary;
  expect(run.state).toBe("QUEUED");

  const cancelRes = await planner.post(`planning/runs/${run.id}/cancel`, {
    reason: "Cancelado antes da conclusão do worker",
  });
  expect(cancelRes.status()).toBe(200);
  const cancelled = (await cancelRes.json()) as PlanRunDetail;
  expect(cancelled.run.state).toBe("CANCELLED");
});

test("PLN-06 pos-restart | job cancelado permanece CANCELLED após engine voltar e novo job conclui", async ({
  page,
  request,
}) => {
  const planner = client(request, await login(page, "planejamento.demo"));
  const list = (await (
    await planner.get("planning/runs")
  ).json()) as PlanRunSummary[];
  const cancelled = list.find((r) => r.state === "CANCELLED");
  expect(cancelled).toBeTruthy();

  // Wait briefly to ensure any late message processed by restarted engine was fenced & discarded
  await new Promise((r) => setTimeout(r, 2000));
  const after = (await (
    await planner.get(`planning/runs/${cancelled!.id}`)
  ).json()) as PlanRunDetail;
  expect(after.run.state).toBe("CANCELLED");
  expect(after.result).toBeNull();

  // Submit a fresh run after restart and confirm engine processes it cleanly
  const sites = await planner.sites();
  const dc = sites.find((s) => s.kind === "DC" && s.active) ?? sites[0]!;
  const fresh = await planner.post("planning/runs", {
    horizonDays: 7,
    freezeDays: 0,
    maxPasses: 2,
    seed: 42,
    timeLimitMs: 3000,
    parentRunId: null,
    blockedLaneIds: [],
    frozenOrderIds: [],
    extraDemands: [
      {
        orderId: "ORD-POST-RESTART",
        site: dc.code,
        sku: "KIT-A",
        quantity: 2,
        dueDay: 3,
        priority: 3,
        mode: "DOMESTIC",
        frozen: false,
        allowLate: true,
      },
    ],
    excludeExistingSupply: false,
    reason: "Verificação pós-restart do worker",
  });
  expect(fresh.status()).toBe(202);
  const freshRun = (await fresh.json()) as PlanRunSummary;
  const done = await waitRunState(planner, freshRun.id, ["READY"]);
  expect(done.result).toBeTruthy();
});
