import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Cargo = { url: string; detail: M["CargoDetail"] };
type Saved = { url: string; detail: M["TripDetail"] };
const saved = "../../.local/kit-trip.json";
const reason = "Reservar dupla para entrega de doze kits";
const trips = "transport/trips",
  loads = "transport/loads",
  fleet = "transport/fleet";
if (
  process.env.ATLAS_TRIP_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Viagem KIT integrada | carga, aprovação manual, exclusividade e cancelamento", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(90000);
    const api = client(request, await login(page));
    const { clear, blocked } = JSON.parse(
      readFileSync("../../.local/kit-route.json", "utf8"),
    ) as Record<"clear" | "blocked", { detail: M["RouteDetail"] }>;
    const { full, partial } = JSON.parse(
      readFileSync("../../.local/kit-cargo.json", "utf8"),
    ) as Record<"full" | "partial", Cargo>;
    const {
      state: { siteId, visit },
    } = JSON.parse(readFileSync("../../.local/warehouse-kit.json", "utf8")) as {
      state: { siteId: string; visit: string };
    };
    const q = "?siteId=" + siteId;
    const stock = async () =>
      (await (
        await api.get("inventory/balances" + q + "&lot=KIT-FINAL")
      ).json()) as unknown;
    const before = await stock();
    const firstLoad = full.url.split("/")[2]!;
    const data = {
      siteId,
      runId: clear.detail.run!.id!,
      alternative: "BASELINE",
      loadId: firstLoad,
      cargoId: full.detail.run!.id!,
      reason,
    };
    expect(
      (
        await api.post(trips, { ...data, cargoId: partial.detail.run!.id })
      ).status(),
    ).toBe(409);
    expect((await api.post(trips, data)).status()).toBe(409);
    const key = (n: number) => "217d856e-888d-49b5-931c-8efac4b8060" + n;
    const decision = { siteId, version: 1, reason };
    await api.create(loads + "/" + firstLoad + "/cancel", decision, key(1));
    const vans = (await (
      await api.get(fleet + q + "&kind=VEHICLE")
    ).json()) as Row<"FleetResource">[];
    const van = vans.find((v) => v.code === "VEH-01")!;
    const loadId = await api.create(
      loads,
      {
        siteId,
        vehicleId: van.id,
        vehicleVersion: van.version,
        visitIds: [visit],
        reason,
      },
      key(2),
    );
    const pack = loads + "/" + loadId + "/packing";
    const cargoId = await api.create(
      pack,
      { ...decision, destinations: ["DEST-01"] },
      key(3),
    );
    await expect
      .poll(
        async () =>
          (
            (await (
              await api.get(pack + "/" + cargoId + q)
            ).json()) as M["CargoDetail"]
          ).run!.state,
        { timeout: 20000 },
      )
      .toBe("SUCCEEDED");
    const body = { ...data, loadId, cargoId };
    expect(
      (
        await api.post(trips, { ...body, runId: blocked.detail.run!.id })
      ).status(),
    ).toBe(409);
    const otherPage = await browser.newPage();
    const other = client(request, await login(otherPage, "admin.lab"));
    expect((await other.post(trips, body)).status()).toBe(404);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(siteId);
    await click("Rotas");
    await page.getByLabel("Execução de rota").selectOption(body.runId);
    await page.getByRole("button", { name: /Referência/ }).click();
    await page.getByLabel("Carga da viagem").selectOption(loadId);
    await page.getByLabel("Arranjo completo").selectOption(cargoId);
    await page.getByLabel("Motivo do vínculo").fill(reason);
    async function command(label: string, path: string) {
      const pending = page.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().endsWith("/" + path),
      );
      await click(label);
      const result = await pending;
      expect(result.status(), await result.text()).toBe(200);
      return (await result.json()).id as string;
    }
    const id = await command("Planejar viagem", trips);
    const path = trips + "/" + id;
    expect((await api.post(trips, body)).status()).toBe(409);
    expect((await other.get(path + q)).status()).toBe(404);
    await otherPage.close();
    const board = page.getByRole("region", { name: "Viagens da base" });
    await expect(board).toContainText("Planejada · v1");
    await expect(board.getByRole("table")).toContainText("DEST-01");
    await board.getByLabel("Motivo da decisão").fill(reason);
    expect(await command("Aprovar viagem", path + "/approve")).toBe(id);
    await expect(board).toContainText("Aprovada · v2");
    await board.screenshot({ path: "../../.local/trip33.png" });
    const read = async (url: string) =>
      (await (await api.get(url + q)).json()) as M["TripDetail"];
    const first = await read(path);
    expect(first.stops).toMatchObject([
      { seq: 1, kind: "PICKUP", visitId: visit, state: "PENDING" },
      { seq: 2, kind: "DROPOFF", siteCode: "DEST-01", state: "PENDING" },
    ]);
    const t = first.trip!;
    const window = new URLSearchParams({
      startsAt: t.startsAt!,
      endsAt: t.endsAt!,
    });
    async function state(kind: string, resource: string) {
      const list = (await (
        await api.get(fleet + q + "&kind=" + kind + "&" + window)
      ).json()) as Row<"FleetResource">[];
      return list.find((v) => v.id === resource)!.availability;
    }
    expect(await state("DRIVER", t.driverId!)).toBe("ASSIGNED");
    expect(await state("VEHICLE", van.id)).toBe("ASSIGNED");
    expect(
      (
        await api.post(fleet + "/" + van.id + "/calendar", {
          ...decision,
          version: van.version,
          kind: "MAINTENANCE",
          startsAt: t.startsAt,
          endsAt: t.endsAt,
        })
      ).status(),
    ).toBe(409);
    expect((await api.post(path + "/cancel", decision)).status()).toBe(409);
    await board.getByLabel("Motivo da decisão").fill(reason);
    await command("Cancelar viagem", path + "/cancel");
    await expect(board).toContainText("Cancelada · v3");
    expect(await state("DRIVER", t.driverId!)).toBe("AVAILABLE");
    expect(await state("VEHICLE", van.id)).toBe("AVAILABLE");
    const second = await api.create(
      trips,
      { ...body, alternative: "OR_TOOLS" },
      key(4),
    );
    expect(
      await api.create(trips, { ...body, alternative: "OR_TOOLS" }, key(4)),
    ).toBe(second);
    const next = trips + "/" + second;
    const results = await Promise.all(
      [4, 5].map((n) => api.post(next + "/approve", decision, key(n))),
    );
    expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
    expect(
      await api.create(
        next + "/approve",
        decision,
        key(results[0]!.status() === 200 ? 4 : 5),
      ),
    ).toBe(second);
    const approved = await read(next);
    expect(approved.trip).toMatchObject({
      state: "APPROVED",
      version: 2,
      alternative: "OR_TOOLS",
      loadId,
      cargoId,
    });
    expect(await stock()).toEqual(before);
    writeFileSync(
      saved,
      JSON.stringify(
        [
          { url: path + q, detail: await read(path) },
          { url: next + q, detail: approved },
        ],
        null,
        2,
      ),
    );
    console.log(
      "TMS-05 KIT-A",
      id,
      second,
      "carga e turno verificados, reserva dupla, manutenção 409, cancelamento, aprovação concorrente 200/409 e estoque preservado.",
    );
  });
  test("Viagem KIT persistida | decisões, paradas e liberação da carga", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page));
    const rows = JSON.parse(readFileSync(saved, "utf8")) as Saved[];
    expect(rows).toHaveLength(2);
    for (const row of rows)
      expect(await (await api.get(row.url)).json()).toEqual(row.detail);
    const current = rows[1]!,
      trip = current.detail.trip!;
    await api.create(loads + "/" + trip.loadId + "/cancel", {
      siteId: trip.siteId,
      version: 1,
      reason,
    });
    const result = (await (
      await api.get(current.url)
    ).json()) as M["TripDetail"];
    expect(result.trip).toMatchObject({ state: "CANCELLED", version: 3 });
    expect(result.stops).toEqual(current.detail.stops);
    console.log(
      "TMS-05 KIT-A histórico preservado e viagem cancelada por liberação da carga.",
    );
  });
}
