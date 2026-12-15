import { expect, test, type APIRequestContext } from "@playwright/test";
import { login } from "./login";
const endpoint = "/api/v1/";
function client(request: APIRequestContext, headers: Record<string, string>) {
  const post = (
    path: string,
    data: object,
    key: string = crypto.randomUUID(),
  ) =>
    request.post(endpoint + path, {
      headers: { ...headers, "Idempotency-Key": key },
      data,
    });
  const get = (path: string) => request.get(endpoint + path, { headers });
  async function create(path: string, data: object, key?: string) {
    const result = await post(path, data, key);
    expect(result.status(), path + " " + (await result.text())).toBe(200);
    return (await result.json()).id as string;
  }
  return { get, post, create };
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
  const sites = await (await get("sites")).json();
  const { mainLocation: locationId } = sites.find(
    (s: { id: string }) => s.id === siteId,
  );
  const dest = sites.find((s: { code: string }) => s.code === "CD-01");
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
  const audit = await (await get("audit")).json();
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
  await page.getByRole("button", { name: "Estoque", exact: true }).click();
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
  await page.getByRole("button", { name: "Estoque", exact: true }).click();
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
