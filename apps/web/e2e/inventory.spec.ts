import { expect, test, type Page } from "@playwright/test";
import type { components } from "../src/schema";
import { login } from "./login";
import { client } from "./client";
async function openComponent(page: Page) {
  await page.getByRole("button", { name: "Estoque", exact: true }).click();
  await page.getByLabel("Prefixo do SKU").fill("COMP-A");
  await page.getByLabel("Prefixo do lote").fill("ABERTURA");
  await page.getByRole("button", { name: "Filtrar", exact: true }).click();
  await page.getByRole("button", { name: "COMP-A", exact: true }).click();
}
test("G1 | 50 reservas, rollback, bloqueio, transferência parcial e isolamento", async ({
  page,
  request,
  browser,
}) => {
  const headers = await login(page);
  const { post, get, create } = client(request, headers);
  const code = "T" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const siteId = await create("sites", {
    code,
    name: "Unidade de teste",
    kind: "DC",
    zone: "America/Sao_Paulo",
    longitude: -47.1,
    latitude: -22.9,
  });
  const productId = await create("products", {
    sku: code,
    name: "Material de teste",
    uom: "UN",
    massG: 150,
    widthMm: 100,
    heightMm: 100,
    depthMm: 100,
    costCents: 120,
    safety: 0,
    leadDays: 2,
    packaging: "Caixa",
    temperature: "AMBIENT",
    maxStackG: 300,
    perishable: true,
  });
  const sites = await client(request, headers).sites();
  const { mainLocation: locationId } = sites.find(
    (s: { id: string }) => s.id === siteId,
  )!;
  const dest = sites.find((s) => s.code === "CD-01")!;
  const input = {
    siteId,
    locationId,
    productId,
    reason: "Recebimento de teste",
  };
  const balanceUrl =
    "inventory/balances?siteId=" + siteId + "&productId=" + productId;
  async function balances() {
    const res = await get(balanceUrl);
    expect(res.status()).toBe(200);
    return res.json();
  }
  const reserve = { siteId, productId, quantity: 1, minutes: 10 };
  const receipt = {
    ...input,
    quantity: 10,
    lot: "L1",
    expiresOn: "2099-12-31",
    quarantine: true,
  };
  const key = crypto.randomUUID();
  const stockId = await create("inventory/receipts", receipt, key);
  expect(await create("inventory/receipts", receipt, key)).toBe(stockId);
  expect((await post("reservations", reserve)).status()).toBe(409);
  await create("inventory/inspections", {
    stockId,
    siteId,
    version: 1,
    quantity: 10,
    block: false,
    reason: "Qualidade aprovada",
  });
  expect(
    (await post("reservations", { ...reserve, quantity: 11 })).status(),
  ).toBe(409);
  expect((await balances())[0]).toMatchObject({
    available: 10,
    physical: 10,
    reserved: 0,
    blocked: 0,
    version: 2,
  });
  const keys = Array.from({ length: 50 }, () => crypto.randomUUID());
  const responses = await Promise.all(
    keys.map((k) => post("reservations", reserve, k)),
  );
  const ok = responses.filter((r) => r.status() === 200);
  console.log(
    code,
    "accepted",
    ok.length,
    "conflicts",
    responses.filter((r) => r.status() === 409).length,
  );
  expect(ok).toHaveLength(10);
  expect(responses.filter((r) => r.status() === 409)).toHaveLength(40);
  const [full] = await balances();
  expect(full).toMatchObject({
    physical: 10,
    reserved: 10,
    available: 0,
    version: 12,
  });
  const ids = await Promise.all(ok.map(async (res) => (await res.json()).id));
  expect(new Set(ids).size).toBe(10);
  expect(
    await create("reservations", reserve, keys[responses.indexOf(ok[0]!)]),
  ).toBe(ids[0]);
  for (const id of ids)
    await create("reservations/" + id + "/release", {
      siteId,
      reason: "Fim do teste",
    });
  const [free] = await balances();
  expect(free).toMatchObject({ available: 10, version: 22 });
  const transfer = {
    siteId,
    stockId,
    destinationSiteId: dest.id,
    destinationId: dest.mainLocation,
    quantity: 6,
    version: free.version,
    reason: "Reposição",
  };
  const transferId = await create("inventory/transfers", transfer);
  expect(
    (await post("inventory/transfers", { ...transfer, quantity: 1 })).status(),
  ).toBe(409);
  const arrival = "inventory/transfers/" + transferId + "/arrive";
  const part = { siteId: dest.id, quantity: 2, reason: "Primeira descarga" };
  const deliveryKey = crypto.randomUUID();
  await create(arrival, part, deliveryKey);
  await create(arrival, part, deliveryKey);
  expect((await post(arrival, { ...part, quantity: 5 })).status()).toBe(409);
  const destination = async () =>
    (
      await (
        await get(
          "inventory/balances?siteId=" + dest.id + "&productId=" + productId,
        )
      ).json()
    )[0];
  expect((await destination()).physical).toBe(2);
  expect((await balances())[0].physical).toBe(4);
  await create(arrival, { ...part, quantity: 4 });
  expect((await destination()).physical).toBe(6);
  await create("inventory/receipts", {
    ...receipt,
    lot: "L2",
    expiresOn: "2098-01-01",
    quantity: 2,
    quarantine: false,
  });
  await create("inventory/receipts", {
    ...receipt,
    lot: "L0",
    expiresOn: "2000-01-01",
    quantity: 2,
    quarantine: false,
  });
  await create("reservations", { ...reserve, quantity: 3 });
  expect(
    (await balances()).map(
      (b: { lot: string; reserved: number; available: number }) => [
        b.lot,
        b.reserved,
        b.available,
      ],
    ),
  ).toEqual([
    ["L0", 0, 0],
    ["L2", 2, 0],
    ["L1", 1, 3],
  ]);
  const otherPage = await browser.newPage();
  const other = client(request, await login(otherPage, "admin.lab"));
  expect((await other.get(balanceUrl)).status()).toBe(404);
  expect((await other.post("reservations", reserve)).status()).toBe(404);
  await otherPage.close();
  const audit = await (await get("audit?action=StockReserved")).json();
  expect(
    audit.filter(
      (entry: { action: string }) => entry.action === "StockReserved",
    ).length,
  ).toBeGreaterThanOrEqual(11);
  console.log(
    "partial 4 + 2 + 4 in transit; final 4 + 6; expired excluded; FEFO 2 + 1; tenant B 404",
  );
});

test("G1 | estoque no navegador confere com saldo persistido e liberação", async ({
  page,
  request,
}) => {
  const { get } = client(request, await login(page));
  await openComponent(page);
  await expect(
    page.getByRole("button", { name: "COMP-A", exact: true }),
  ).toBeVisible();
  const site = await page.getByLabel("Unidade de estoque").inputValue();
  const current = async () =>
    (await (await get("inventory/balances?siteId=" + site)).json()).find(
      (b: { sku: string }) => b.sku === "COMP-A",
    );
  const before = await current();
  expect(before.available).toBeGreaterThan(0);
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/reservations") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Reservar COMP-A" }).click();
  const reservation = await (await response).json();
  await expect(page.getByText(/Reserva confirmada/)).toBeVisible();
  expect((await current()).available).toBe(before.available - 1);
  await page.reload();
  await openComponent(page);
  await expect(
    page.getByRole("heading", {
      name: before.available - 1 + " UN",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText("Reserva de material").first()).toBeVisible();
  await page.screenshot({ path: "../../.local/inventory.png", fullPage: true });
  await page.getByRole("button", { name: "Reservas da unidade" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("row")
    .filter({ hasText: reservation.id.slice(0, 8) })
    .getByRole("button", { name: "Liberar" })
    .click();
  await expect(page.getByText(/Reserva liberada/)).toBeVisible();
  expect((await current()).available).toBe(before.available);
});

test("INV-05 | contagem obsoleta não altera saldo, reconciliação exige outro papel", async ({
  page,
  browser,
  request,
}) => {
  const workerPage = await browser.newPage();
  const [adminAuth, workerAuth] = await Promise.all([
    login(page),
    login(workerPage, "estoque.demo"),
  ]);
  const admin = client(request, adminAuth);
  const worker = client(request, workerAuth);
  const sites = await (await worker.get("sites")).json();
  expect(sites).toHaveLength(1);
  const { id: siteId, mainLocation: locationId } = sites[0];
  const dc = (await admin.sites()).find((s) => s.code === "CD-01")!;
  expect(
    (await worker.get("inventory/balances?siteId=" + dc.id)).status(),
  ).toBe(404);
  const sku = "Z" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const productId = await admin.create("products", {
    sku,
    name: "Contagem de teste",
    uom: "UN",
    massG: 10,
    widthMm: 10,
    heightMm: 10,
    depthMm: 10,
    costCents: 100,
    packaging: "Caixa",
    temperature: "AMBIENT",
    perishable: false,
    safety: 0,
    maxStackG: 50,
    leadDays: 1,
  });
  const stockId = await worker.create("inventory/receipts", {
    productId,
    siteId,
    locationId,
    lot: "CONTAGEM",
    reason: "Abertura de teste",
    quantity: 5,
    quarantine: false,
  });
  const open = "inventory/counts";
  const first = await worker.create(open, { siteId, stockId });
  const path = open + "/" + first;
  await worker.create(path + "/observe", {
    siteId,
    counted: 4,
    reason: "Conferência",
  });
  const review = { siteId, reason: "Aprovação" };
  expect((await worker.post(path + "/reconcile", review)).status()).toBe(403);
  const reservation = await worker.create("reservations", {
    siteId,
    productId,
    quantity: 1,
    minutes: 2,
  });
  expect((await admin.post(path + "/reconcile", review)).status()).toBe(409);
  const balance = async () =>
    (
      await (
        await admin.get(
          "inventory/balances?siteId=" + siteId + "&productId=" + productId,
        )
      ).json()
    )[0];
  expect(await balance()).toMatchObject({ physical: 5, reserved: 1 });
  await worker.create("reservations/" + reservation + "/release", {
    siteId,
    reason: "Nova contagem",
  });
  for (const p of [workerPage, page]) {
    await p.getByRole("button", { name: "Estoque", exact: true }).click();
    await p.getByLabel("Prefixo do SKU").fill(sku);
    await p.getByRole("button", { name: "Filtrar", exact: true }).click();
    await p.getByRole("button", { name: sku, exact: true }).click();
    if (p === workerPage) {
      await p.getByRole("button", { name: "Iniciar contagem" }).click();
      await p.getByLabel("Quantidade contada").fill("4");
      await p
        .getByLabel("Motivo da contagem")
        .fill("Recontagem identificou avaria");
      await p.getByRole("button", { name: "Registrar contagem" }).click();
      await expect(p.getByText("Aguardando aprovação")).toBeVisible();
    } else {
      await p.getByLabel("Motivo da contagem").fill("Conferência aprovada");
      p.once("dialog", (d) => d.accept());
      await p.getByRole("button", { name: "Aprovar reconciliação" }).click();
      await expect(p.getByText("Reconciliada", { exact: true })).toBeVisible();
      await expect(p.getByText("Ajuste", { exact: true })).toBeVisible();
    }
  }
  expect(await balance()).toMatchObject({
    physical: 4,
    reserved: 0,
    version: 4,
  });
  await workerPage.close();
});

test("IAM-02 | SSE autenticado atualiza outra sessão e retoma pelo cursor", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const adminPage = await browser.newPage();
  const lab = await browser.newPage();
  const [reader, writer, outsider] = await Promise.all([
    login(page, "auditor.demo"),
    login(adminPage),
    login(lab, "admin.lab"),
  ]);
  const admin = client(request, writer);
  const sites = await admin.sites();
  const site = sites.find((s) => s.code === "FAB-01")!;
  const stock = await (
    await admin.get("inventory/balances?siteId=" + site.id)
  ).json();
  const sku = stock.find((s: { sku: string }) => s.sku === "COMP-A");
  const streamUrl = baseURL + "/api/v1/inventory/stream?siteId=" + site.id;
  expect((await request.get(streamUrl)).status()).toBe(401);
  expect((await request.get(streamUrl, { headers: outsider })).status()).toBe(
    404,
  );
  expect(
    (
      await request.get(streamUrl, {
        headers: { ...outsider, "X-Tenant-ID": reader["X-Tenant-ID"] },
      })
    ).status(),
  ).toBe(403);
  const connect = async (cursor?: string) => {
    const res = await fetch(streamUrl, {
      headers: { ...reader, ...(cursor ? { "Last-Event-ID": cursor } : {}) },
      signal: AbortSignal.timeout(8000),
    });
    expect(res.status).toBe(200);
    const events = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    try {
      while (!text.includes("\n\n")) {
        const { done, value } = await events.read();
        if (done) break;
        text += value.replaceAll("\r", "");
      }
    } finally {
      await events.cancel();
    }
    return {
      id: text.match(/^id:(\d+)/m)?.[1],
      event: text.match(/^event:(\w+)/m)?.[1],
      data: JSON.parse(text.match(/^data:(.*)$/m)?.[1] ?? "{}"),
    };
  };
  const start = await connect();
  expect(start.event).toBe("snapshot");
  expect(start.id).toBeDefined();
  await openComponent(page);
  await expect(page.getByText("Ao vivo")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: sku.available + " UN", exact: true }),
  ).toBeVisible();
  const reservation = await admin.create("reservations", {
    siteId: site.id,
    productId: sku.productId,
    quantity: 1,
    minutes: 1,
  });
  try {
    await expect(
      page.getByRole("heading", {
        name: sku.available - 1 + " UN",
        exact: true,
      }),
    ).toBeVisible();
    const event = await connect(start.id);
    expect(event.event).toBe("movement");
    expect(event.data).toMatchObject({
      aggregateId: sku.id,
      tenantId: reader["X-Tenant-ID"],
      causationId: reservation,
      type: "StockReserved",
      payload: { reservedDelta: 1 },
    });
    expect(Number(event.id)).toBe(Number(start.id) + 1);
  } finally {
    await admin.create("reservations/" + reservation + "/release", {
      siteId: site.id,
      reason: "Fim do teste SSE",
    });
  }
  await expect(
    page.getByRole("heading", { name: sku.available + " UN", exact: true }),
  ).toBeVisible();
  await adminPage.close();
  await lab.close();
});

test("INV-04 | expiração no relógio operacional libera a reserva uma vez", async ({
  page,
  request,
}) => {
  test.setTimeout(105000);
  const { get, create, sites } = client(
    request,
    await login(page, "estoque.demo"),
  );
  const site = (await sites()).find((s) => s.code === "FAB-01")!;
  expect(site).toBeDefined();
  async function balance(stockId?: string) {
    const response = await get(
      "inventory/balances?siteId=" + site.id + "&sku=COMP-B&lot=ABERTURA",
    );
    expect(response.status()).toBe(200);
    const rows = (await response.json()) as Required<
      components["schemas"]["Balance"]
    >[];
    const row = rows.find(
      (b) =>
        b.sku === "COMP-B" &&
        b.lot === "ABERTURA" &&
        (stockId ? b.id === stockId : b.available > 0),
    );
    expect(row, "Posição de abertura de COMP-B em FAB-01").toBeDefined();
    return row!;
  }
  const before = await balance();
  const start = Date.now();
  const id = await create("reservations", {
    siteId: site.id,
    productId: before.productId,
    quantity: 1,
    minutes: 1,
  });
  expect((await balance(before.id)).available).toBe(before.available - 1);
  await expect
    .poll(async () => (await balance(before.id)).available, {
      intervals: [5000],
      timeout: 85000,
    })
    .toBe(before.available);
  const elapsed = Date.now() - start;
  expect(elapsed).toBeGreaterThanOrEqual(59000);
  const history = await (
    await get("inventory/movements?siteId=" + site.id + "&stockId=" + before.id)
  ).json();
  expect(
    history
      .filter((m: { reference: string }) => m.reference === id)
      .map((m: { kind: string }) => m.kind),
  ).toEqual(["RELEASE", "RESERVE"]);
  console.log(
    "expiry ms",
    elapsed,
    "available",
    before.available - 1,
    "to",
    before.available,
  );
});

test("INV-03 | receber, inspecionar e transferir pelo navegador", async ({
  page,
  request,
}) => {
  const { sites, create } = client(request, await login(page));
  const sku = "U" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const productId = await create("products", {
    sku,
    name: "Material de conferência",
    uom: "UN",
    massG: 100,
    widthMm: 100,
    heightMm: 100,
    depthMm: 100,
    costCents: 100,
    safety: 4,
    leadDays: 1,
    packaging: "Caixa",
    temperature: "AMBIENT",
    perishable: false,
    maxStackG: 100,
  });
  const dest = (await sites()).find((s) => s.code === "CD-01")!;
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const confirmMove = async (quantity: string, dialog = false) => {
    await page.getByLabel("Quantidade do movimento").fill(quantity);
    await page.getByLabel("Motivo do movimento").fill("Fluxo de conferência");
    if (dialog) page.once("dialog", (d) => d.accept());
    await click("Confirmar movimento");
    await expect(page.getByText(/Movimento registrado/)).toBeVisible();
  };
  await click("Estoque");
  const filterSku = async () => {
    await page.getByLabel("Prefixo do SKU").fill(sku);
    await click("Filtrar");
  };
  await click("Receber lote");
  await page.getByLabel("Produto recebido").selectOption(productId);
  await page.getByLabel("Código do lote").fill(sku + "-L1");
  await confirmMove("8");
  await filterSku();
  await click(sku);
  await expect(page.getByRole("heading", { name: "0 UN" })).toBeVisible();
  await click("Quarentena");
  await page.getByLabel("Ação de qualidade").selectOption("unblock");
  await confirmMove("8", true);
  await expect(page.getByRole("heading", { name: "8 UN" })).toBeVisible();
  await click("Transferir");
  await page.getByLabel("Unidade de destino").selectOption(dest.id);
  await confirmMove("6", true);
  await expect(page.getByRole("heading", { name: "2 UN" })).toBeVisible();
  await click("Validade e segurança");
  const panel = page.locator("section").filter({
    has: page.getByRole("heading", { name: /Validade e segurança/ }),
  });
  const row = panel.getByRole("row").filter({ hasText: sku + " (UN)" });
  const next = panel.getByRole("button", { name: "Próxima" });
  for (let i = 0; i < 100; i++) {
    await expect(panel.locator("tbody tr").first()).toBeVisible();
    if ((await row.count()) || !(await next.isEnabled())) break;
    await next.click();
    await expect(panel.locator("footer")).toContainText("Página " + (i + 2));
  }
  await expect(row).toContainText("0 dias");
  await page.getByLabel("Unidade de estoque").selectOption(dest.id);
  await filterSku();
  for (const n of ["2", "4"]) {
    await click("Chegadas");
    const option = page
      .locator("option")
      .filter({ hasText: sku + " ·" })
      .first();
    await expect(option).toBeAttached();
    await page
      .getByLabel("Transferência pendente")
      .selectOption((await option.getAttribute("value"))!);
    await confirmMove(n);
    await click(sku);
    await expect(
      page.getByRole("heading", { name: n === "2" ? "2 UN" : "6 UN" }),
    ).toBeVisible();
  }
  await expect(
    page.getByText("Chegada de transferência", { exact: true }),
  ).toHaveCount(2);
});
