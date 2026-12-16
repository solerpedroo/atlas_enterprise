import { expect, test } from "@playwright/test";
import { client } from "./client";
import { login } from "./login";
import { warehouseScene } from "../src/warehouseScene";

test("TWIN-03 | seleção espacial, evento de entrada, saldo, recarga e perda do WebGL", async ({
  page,
  request,
}) => {
  test.setTimeout(100000);
  const api = client(request, await login(page));
  const sku = "WH-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const siteId = await api.create("sites", {
    code: sku,
    name: "Inspeção do armazém",
    kind: "DC",
    zone: "America/Sao_Paulo",
    latitude: -23,
    longitude: -47,
  });
  const productId = await api.create("products", {
    sku,
    name: "Caixa de teste",
    uom: "UN",
    massG: 1000,
    widthMm: 200,
    depthMm: 200,
    heightMm: 200,
    costCents: 1300,
    safety: 0,
    leadDays: 2,
    packaging: "Caixa",
    temperature: "AMBIENT",
    maxStackG: 9000,
    perishable: true,
  });
  const reason = "Conferência física";
  await api.create("warehouse/floor", {
    siteId,
    revision: 0,
    widthMm: 16000,
    depthMm: 14000,
    heightMm: 5000,
    reason,
  });
  let revision = 1;
  const place = (data: object) =>
    api.create("warehouse/places", {
      area: "SUL",
      siteId,
      revision: revision++,
      yMm: 0,
      heightMm: 4500,
      reason,
      ...data,
    });
  const read = async () =>
    warehouseScene(
      await (await api.get("warehouse/layout?siteId=" + siteId)).json(),
      siteId,
    );
  const receive = (
    locationId: string,
    lot: string,
    quantity: number,
    expiresOn = "2099-01-01",
  ) =>
    api.create("inventory/receipts", {
      siteId,
      locationId,
      lot,
      quantity,
      productId,
      reason,
      quarantine: false,
      expiresOn,
    });
  let selected = "";
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 5; col++) {
      const rack = "R" + (row * 5 + col + 1);
      for (let tier = 1; tier <= 3; tier++) {
        const code = rack + "-N" + tier;
        const id = await place({
          kind: "BIN",
          code,
          rack,
          tier,
          xMm: 2500 + col * 2250,
          zMm: 2400 + row * 4000,
          yMm: (tier - 1) * 1300,
          widthMm: 2000,
          depthMm: 1200,
          heightMm: 1200,
          maxMassG: 10000,
          temperature: "AMBIENT",
        });
        if (code === "R2-N1") selected = id;
        else if ((row * 2 + col + tier) % 3 !== 0)
          await receive(
            id,
            code,
            col === 4 ? 10 : 5,
            col === 3 ? "2020-01-01" : "2099-01-01",
          );
      }
    }
  }
  await place({
    kind: "AISLE",
    code: "L",
    xMm: 0,
    zMm: 0,
    widthMm: 2000,
    depthMm: 10000,
  });
  for (let i = 0; i < 3; i++)
    await place({
      kind: "AISLE",
      code: "C" + i,
      xMm: 2000,
      zMm: i * 4000,
      widthMm: 14000,
      depthMm: 2000,
    });
  await place({
    kind: "STAGING",
    code: "S",
    xMm: 2000,
    zMm: 10000,
    widthMm: 6000,
    depthMm: 4000,
    maxMassG: 90000,
    temperature: "AMBIENT",
  });
  await place({
    kind: "DOCK",
    code: "D",
    xMm: 10000,
    zMm: 10000,
    widthMm: 4500,
    depthMm: 4000,
  });
  const before = await read();
  expect(before.entities.size).toBe(36);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const open = async () => {
    await click("Estoque");
    await page.getByLabel("Unidade de estoque").selectOption(siteId);
    await click("Planta do armazém");
    await click("3D");
  };
  await open();
  const region = page.getByTestId("warehouse-canvas"),
    canvas = region.locator("canvas"),
    info = page.getByTestId("warehouse-inspector");
  await expect(canvas).toBeVisible();
  await expect(region).toHaveAttribute("data-entities", "36");
  await click("Até o nível 1");
  await click("Vista superior");
  await expect(async () => {
    const rect = (await canvas.boundingBox())!,
      scale = 0.9 * Math.min(rect.width / 16, rect.height / 14);
    await canvas.click({
      position: {
        x: rect.width / 2 - 2.25 * scale,
        y: rect.height / 2 - 4 * scale,
      },
      timeout: 1500,
    });
    await expect(info).toContainText("R2-N1", { timeout: 500 });
  }).toPass({ timeout: 9500 });
  const stockId = await receive(selected, "AO-VIVO", 8);
  await expect(info).toContainText("AO-VIVO");
  await expect(info).toContainText("8 kg");
  const after = await read();
  expect(after.cursor).toBe(before.cursor + 1);
  await expect(region).toHaveAttribute("data-cursor", String(after.cursor));
  expect(after.entities.get(selected)?.state).toBe(0.8);
  await info.getByText("Rastreabilidade").click();
  await expect(info).toContainText(stockId);
  await click("Início");
  await click("Até o nível 1");
  await page.mouse.move(0, 0);
  await page.locator(".wh-split").screenshot({
    path: "../../.local/warehouse-3d.png",
    animations: "disabled",
  });
  await click("Validade");
  await expect(page.getByText(/Vermelho · vencido/)).toBeVisible();
  await page.reload();
  await open();
  await expect(canvas).toBeVisible();
  await expect(region).toHaveAttribute("data-cursor", String(after.cursor));
  await canvas.evaluate((el) =>
    (el as HTMLCanvasElement)
      .getContext("webgl2")
      ?.getExtension("WEBGL_lose_context")
      ?.loseContext(),
  );
  await expect(page.getByText(/WebGL indisponível/)).toBeVisible();
  await click("Tabela");
  await click("R2-N1");
  await expect(info).toContainText("AO-VIVO");
  await expect(info).toContainText("8 kg");
  await expect(
    page.getByRole("row").filter({ hasText: "R2-N1" }),
  ).toContainText("80%");
  console.log(
    "TWIN-03",
    siteId,
    selected,
    stockId,
    "36 elementos, cursor",
    before.cursor,
    "→",
    after.cursor,
    "8/10 kg e 80% após reload e perda do contexto",
  );
});
