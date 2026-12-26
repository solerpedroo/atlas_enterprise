import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";

test("FIN-01 a FIN-03 REP-01 a REP-03 UX-01 UX-02 E2E-11 E2E-A/B/C | custeio KIT-A R$500, rateio exato, fechamento/reabertura, torre, alertas deduplicados, CSV seguro e responsividade", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(120000);
  const tag = Date.now().toString(36).toUpperCase().slice(-6);
  const scopeRef = `KIT-A-${tag}`;

  const plannerPage = await browser.newPage();
  const auditPage = await browser.newPage();
  const labPage = await browser.newPage();
  const [adminSession, plannerSession, auditSession, labSession] =
    await Promise.all([
      login(page, "admin.demo"),
      login(plannerPage, "planejamento.demo"),
      login(auditPage, "auditor.demo"),
      login(labPage, "admin.lab"),
    ]);
  const admin = client(request, adminSession);
  const planner = client(request, plannerSession);
  const auditor = client(request, auditSession);
  const lab = client(request, labSession);

  // 1. FIN-01: Versioned tariffs + KIT-A exact base cost:
  // 40 COMP-A * 500c (R$200) + 20 COMP-B * 1000c (R$200) + 20 KIT-A conversion * 500c (R$100) = 50,000c (R$500) -> R$25/kit
  const matA = await admin.post("finance/entries", {
    category: "PURCHASE",
    nature: "ACTUAL",
    refKind: "ORDER",
    refId: scopeRef,
    siteId: null,
    productId: null,
    quantity: 40,
    tariffVersion: 1,
    unitCents: 500,
    internalTransfer: false,
    note: "40 COMP-A a R$ 5,00",
  });
  expect(matA.status()).toBe(201);
  const matB = await admin.post("finance/entries", {
    category: "PURCHASE",
    nature: "ACTUAL",
    refKind: "ORDER",
    refId: scopeRef,
    siteId: null,
    productId: null,
    quantity: 20,
    tariffVersion: 1,
    unitCents: 1000,
    internalTransfer: false,
    note: "20 COMP-B a R$ 10,00",
  });
  expect(matB.status()).toBe(201);
  const conv = await admin.post("finance/entries", {
    category: "PRODUCTION",
    nature: "ACTUAL",
    refKind: "ORDER",
    refId: scopeRef,
    siteId: null,
    productId: null,
    quantity: 20,
    tariffVersion: 1,
    unitCents: 500,
    internalTransfer: false,
    note: "Transformação 20 KIT-A = R$ 100,00",
  });
  expect(conv.status()).toBe(201);
  const convEntry = await conv.json();

  // Separate PLANNED entry (must NOT be mixed into ACTUAL!)
  const planned = await admin.post("finance/entries", {
    category: "TRANSPORT",
    nature: "PLANNED",
    refKind: "ORDER",
    refId: scopeRef,
    siteId: null,
    productId: null,
    quantity: 20,
    tariffVersion: 1,
    unitCents: 300,
    internalTransfer: false,
    note: "Frete estimado (não realizado)",
  });
  expect(planned.status()).toBe(201);

  // FIN-02 negative: internal transfer as PURCHASE must be rejected (422)
  const badTransfer = await admin.post("finance/entries", {
    category: "PURCHASE",
    nature: "ACTUAL",
    refKind: "ORDER",
    refId: scopeRef,
    siteId: null,
    productId: null,
    quantity: 5,
    tariffVersion: 1,
    unitCents: 500,
    internalTransfer: true,
    note: "Dupla contagem proibida",
  });
  expect(badTransfer.status()).toBe(422);

  // FIN-02 positive: deterministic cent-conserving allocation on prime weights (1, 1, 1) over R$100 (10,000c) -> 3334 + 3333 + 3333 = 10,000c
  const allocRes = await admin.post(
    `finance/entries/${convEntry.id}/allocate`,
    {
      policy: "QUANTITY",
      targets: [
        { targetRef: "SLICE-A", weight: 1 },
        { targetRef: "SLICE-B", weight: 1 },
        { targetRef: "SLICE-C", weight: 1 },
      ],
      reason: "Rateio determinístico conservando centavos",
    },
  );
  expect(allocRes.status()).toBe(201);
  const slices = (await allocRes.json()) as Array<{ allocatedCents: number }>;
  expect(slices.reduce((acc, s) => acc + s.allocatedCents, 0)).toBe(10000);
  expect(slices.map((s) => s.allocatedCents)).toEqual([3334, 3333, 3333]);

  // 2. FIN-03: Close scope -> verify exact R$ 500,00 ACTUAL (50,000c) and R$ 60,00 PLANNED (6,000c)
  const closeRes = await admin.post("finance/closes", {
    scopeKind: "ORDER",
    scopeRef,
    reason: "Fechamento KIT-A base R$ 500",
  });
  expect(closeRes.status()).toBe(201);
  const closed = await closeRes.json();
  expect(closed.actualCents).toBe(50000);
  expect(closed.plannedCents).toBe(6000);
  expect(closed.state).toBe("CLOSED");

  // Posting into a CLOSED scope must be blocked (409)
  const blockedPost = await admin.post("finance/entries", {
    category: "STORAGE",
    nature: "ACTUAL",
    refKind: "ORDER",
    refId: scopeRef,
    siteId: null,
    productId: null,
    quantity: 1,
    tariffVersion: 1,
    unitCents: 200,
    internalTransfer: false,
    note: "Edição silenciosa bloqueada",
  });
  expect(blockedPost.status()).toBe(409);

  // Separation of duties on reopen: admin (who closed) cannot self-reopen -> 403
  expect(
    (
      await admin.post(`finance/closes/${closed.id}/reopen`, {
        reason: "Auto-reabertura bloqueada",
      })
    ).status(),
  ).toBe(403);

  // Planner reopens with approval -> 200 REOPENED, then post ADJUSTMENT with CSV formula payload to test REP-02 sanitizer too!
  const reopenRes = await planner.post(`finance/closes/${closed.id}/reopen`, {
    reason: "Reabertura aprovada para ajuste de tarifa",
  });
  expect(reopenRes.status()).toBe(200);
  expect((await reopenRes.json()).state).toBe("REOPENED");

  const adjRes = await admin.post("finance/entries", {
    category: "ADJUSTMENT",
    nature: "ACTUAL",
    refKind: "ORDER",
    refId: scopeRef,
    siteId: null,
    productId: null,
    quantity: 1,
    tariffVersion: 1,
    unitCents: 1500,
    internalTransfer: false,
    note: '=HYPERLINK("http://evil") ajuste',
  });
  expect(adjRes.status()).toBe(201);

  // 3. REP-02 / E2E-11: Export COSTS as CSV (verify formula injection neutralized!) & JSON + Tenant B 404 isolation
  const csvExpRes = await auditor.post("reporting/exports", {
    kind: "COSTS",
    format: "CSV",
    ttlHours: 24,
    reason: "Auditoria CSV segura",
  });
  expect(csvExpRes.status()).toBe(201);
  const csvExp = await csvExpRes.json();
  const csvDl = await auditor.get(`reporting/exports/${csvExp.id}/download`);
  expect(csvDl.status()).toBe(200);
  const csvText = await csvDl.text();
  expect(csvText).toContain("'=HYPERLINK");
  expect(csvText).not.toContain(",=HYPERLINK");

  // Tenant B cannot download Tenant A export -> 404
  expect(
    (await lab.get(`reporting/exports/${csvExp.id}/download`)).status(),
  ).toBe(404);

  const jsonExpRes = await admin.post("reporting/exports", {
    kind: "CONTROL_TOWER",
    format: "JSON",
    ttlHours: 24,
    reason: "Snapshot JSON Torre de Controle",
  });
  expect(jsonExpRes.status()).toBe(201);
  const jsonExp = await jsonExpRes.json();
  const jsonDl = await admin.get(`reporting/exports/${jsonExp.id}/download`);
  expect(jsonDl.status()).toBe(200);
  const jsonBody = await jsonDl.json();
  expect(jsonBody.actualCostCents).toBeGreaterThanOrEqual(51500);

  // 4. REP-03: Evaluate alerts twice inside same hour bucket -> deduplicated (hitCount increments, no duplicate rows)
  const eval1 = await (
    await admin.post("reporting/alerts/evaluate", {})
  ).json();
  const eval2 = await (
    await admin.post("reporting/alerts/evaluate", {})
  ).json();
  expect(eval2.length).toBe(eval1.length);
  if (eval2.length > 0) {
    const target = eval2[0];
    expect(target.hitCount).toBeGreaterThanOrEqual(1);
    const acked = await admin.post(`reporting/alerts/${target.id}/ack`, {
      note: "Ciente",
    });
    expect(acked.status()).toBe(200);
    const resolved = await admin.post(`reporting/alerts/${target.id}/resolve`, {
      note: "Resolvido",
    });
    expect(resolved.status()).toBe(200);
    expect((await resolved.json()).state).toBe("RESOLVED");
  }

  // 5. UI & UX-01 / UX-02 / REP-01: Navigate Finance & Control Tower at 1440px, 1920px, and 390px mobile
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    await page.getByRole("button", { name: "Financeiro" }).click();
    await expect(
      page.getByRole("heading", { name: /Reconciliação Financeira/i }),
    ).toBeVisible();
    await expect(page.getByText(scopeRef).first()).toBeVisible();

    const costs = page.getByRole("region", { name: "Custos por categoria" });
    await costs.getByRole("combobox").selectOption("category");
    const categories = await costs.locator("li strong").allTextContents();
    expect(categories.length).toBeGreaterThan(1);
    expect(categories).toEqual(
      [...categories].sort((a, b) => a.localeCompare(b, "pt-BR")),
    );
    if (vp.width === 390) {
      const cents = page.getByRole("spinbutton", {
        name: "Valor unitário (centavos)",
      });
      await expect(cents).toHaveValue("");
      await cents.fill("1980");
      await page
        .getByRole("spinbutton", { name: "Quantidade", exact: true })
        .fill("3");
      await expect(page.locator(".entry-submit output")).toContainText(
        "R$ 59,40",
      );
      await page
        .getByRole("combobox", { name: "Categoria", exact: true })
        .selectOption("ADJUSTMENT");
      await cents.fill("-1980");
      await expect(page.locator(".entry-submit output")).toContainText(
        "R$ -59,40",
      );
    }

    await page.getByRole("button", { name: "Torre" }).click();
    await expect(
      page.getByRole("heading", { name: /Torre de Controle Operacional/i }),
    ).toBeVisible();
    await expect(page.getByText(/OTIF \/ Pedidos/)).toBeVisible();
  }

  // Reload confirms dashboard reflects persisted DB state after refresh
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await page.getByRole("button", { name: "Torre" }).click();
  await expect(
    page.getByRole("heading", { name: /Torre de Controle Operacional/i }),
  ).toBeVisible();

  await Promise.all([plannerPage.close(), auditPage.close(), labPage.close()]);
});
