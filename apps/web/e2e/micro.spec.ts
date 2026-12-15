import { expect, test } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Order = Required<components["schemas"]["Summary"]>;
const archive = "../../.local/micro-orders.json";
if (process.env.ATLAS_MICRO_GATE === "1") {
  test("G2 micro | 12 domésticos, 8 exportados e cancelamento pré-despacho", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page));
    const orders = ((await (await api.get("orders")).json()) as Order[]).sort(
      (a, b) => a.priority - b.priority,
    );
    expect(orders).toHaveLength(3);
    expect(orders.map((o) => o.mode)).toEqual([
      "DOMESTIC",
      "EXPORT",
      "DOMESTIC",
    ]);
    expect(orders.every((o) => o.status === "DRAFT")).toBe(true);
    await page.getByRole("button", { name: "Pedidos", exact: true }).click();
    const saved = [];
    for (const [index, o] of orders.entries()) {
      const path = "orders/" + o.id;
      const snapshot = async () => await (await api.get(path)).json();
      const before = await snapshot();
      await page.getByLabel("ID do pedido").fill(o.id);
      await page
        .getByRole("button", { name: "Pesquisar", exact: true })
        .click();
      await expect(page.getByText("Pedido · " + o.id)).toBeVisible();
      await expect(page.getByText(o.terms)).toBeVisible();
      await page
        .getByLabel("Motivo da operação")
        .fill("Confirmar cenário micro");
      await page.getByRole("button", { name: "Confirmar pedido" }).click();
      await expect(
        page.getByRole("heading", {
          name: index === 2 ? /· Reservado/ : /· Confirmado/,
        }),
      ).toBeVisible();
      const confirmed = await snapshot();
      expect(confirmed.lines).toHaveLength(1);
      const qty = [12, 8, 3][index];
      if (index === 2) {
        expect(confirmed.lines[0]).toMatchObject({
          quantity: 3,
          allocated: 3,
          backorder: 0,
          available: 7,
        });
        await api.create(path + "/cancel", {
          version: 2,
          reason: "Cliente cancelou antes do despacho",
        });
        const after = await snapshot();
        expect(after.order.status).toBe("CANCELLED");
        expect(after.lines[0]).toMatchObject({
          allocated: 0,
          backorder: 0,
          available: before.lines[0].available,
        });
        expect(after.timeline.map((e: { action: string }) => e.action)).toEqual(
          ["OrderCreated", "OrderConfirmed", "OrderCancelled"],
        );
        saved.push(after);
      } else {
        expect(confirmed.lines[0]).toMatchObject({
          sku: "KIT-A",
          quantity: qty,
          allocated: 0,
          backorder: qty,
          available: 0,
        });
        saved.push(confirmed);
      }
      console.log(
        "micro",
        o.id,
        o.mode,
        confirmed.lines[0].sku,
        qty,
        saved.at(-1).order.status,
      );
    }
    writeFileSync(archive, JSON.stringify(saved));
  });
  test("restart | micro mantém eventos, quantidades e estado dos três pedidos", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page));
    const saved = JSON.parse(readFileSync(archive, "utf8"));
    expect(saved).toHaveLength(3);
    for (const rec of saved) {
      const restored = await (await api.get("orders/" + rec.order.id)).json();
      expect(restored.order).toEqual(rec.order);
      expect(restored.timeline).toEqual(rec.timeline);
      expect(restored.lines[0]).toMatchObject({
        quantity: rec.lines[0].quantity,
        allocated: rec.lines[0].allocated,
        backorder: rec.lines[0].backorder,
      });
    }
    console.log("Históricos preservados", saved.length);
  });
}
