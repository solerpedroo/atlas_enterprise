import { test, expect, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Api = ReturnType<typeof client>;
type Proof = {
  siteId: string;
  original: string;
  replacement: string;
  faultId: string;
  units: string[];
  stock: unknown;
};
const saved = "../../.local/kit-fault.json";
const reason = "Pane no veículo durante a inspeção de saída";
const trips = "transport/trips",
  loads = "transport/loads",
  routes = "transport/routes",
  fleet = "transport/fleet",
  faults = "transport/depot-faults";
const read = async <T>(api: Api, path: string) => {
  const res = await api.get(path);
  expect(res.status(), path + " " + (await res.text())).toBe(200);
  return (await res.json()) as T;
};
const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
async function open(page: Page, site: string, tab: string) {
  await click(page, "Transporte");
  await page.getByLabel("Base da frota").selectOption(site);
  await click(page, tab);
}
async function selectTrip(page: Page, site: string, id: string) {
  await open(page, site, "Rotas");
  const board = page.getByRole("region", { name: "Viagens da base" });
  await board.getByLabel("Viagem registrada").selectOption(id);
  return board;
}
function submit(page: Page, path: string) {
  return page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/" + path),
  );
}
async function verify(api: Api, proof: Proof) {
  const { siteId, original, replacement, faultId, units, stock } = proof;
  const q = "?siteId=" + siteId;
  const old = await read<Row<"TripDetail">>(api, trips + "/" + original + q);
  const next = await read<Row<"TripDetail">>(
    api,
    trips + "/" + replacement + q,
  );
  expect(old.trip).toMatchObject({
    state: "CANCELLED",
    version: 3,
    vehicleCode: "VEH-01",
  });
  expect(next.trip).toMatchObject({
    state: "APPROVED",
    version: 2,
    vehicleCode: "VAN-KIT",
  });
  expect(next.reassignment).toMatchObject({
    originalId: original,
    faultId,
    ownProposal: false,
  });
  expect(next.trip.loadId).not.toBe(old.trip.loadId);
  for (const trip of [old.trip, next.trip]) {
    const detail = await read<Row<"LoadDetail">>(
      api,
      loads + "/" + trip.loadId + q,
    );
    expect(detail.load.state).toBe(trip === old.trip ? "CANCELLED" : "DRAFT");
    expect(detail.units.map((v) => v.unitId).sort()).toEqual(units);
  }
  expect(await read(api, faults + q)).toEqual([]);
  expect(await read(api, faults + q + "&resolved=true")).toMatchObject([
    {
      tripId: original,
      faultId,
      decision: "APPROVE",
      revision: 2,
      packages: 2,
      replacementId: replacement,
      replacementState: "APPROVED",
      substitute: "VAN-KIT",
    },
  ]);
  const vans = await read<Row<"FleetResource">[]>(
    api,
    fleet + q + "&kind=VEHICLE",
  );
  expect(vans.find((v) => v.code === "VEH-01")?.availability).toBe("AVAILABLE");
  expect(await read(api, "inventory/balances" + q + "&lot=KIT-FINAL")).toEqual(
    stock,
  );
}
if (
  process.env.ATLAS_DEPOT_FAULT_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Pane na base integrada | manifesto integral e duas revisões independentes", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(110000);
    const {
      state: { siteId, visit, units },
    } = JSON.parse(readFileSync("../../.local/warehouse-kit.json", "utf8")) as {
      state: { siteId: string; visit: string; units: string[] };
    };
    const original = (
      JSON.parse(readFileSync("../../.local/kit-trip.json", "utf8")) as {
        detail: Row<"TripDetail">;
      }[]
    )[1]!.detail.trip.id!;
    const q = "?siteId=" + siteId;
    const api = client(request, await login(page, "transporte.demo"));
    const office = await browser.newPage();
    const admin = client(request, await login(office));
    const stock = await read<unknown[]>(
      admin,
      "inventory/balances" + q + "&lot=KIT-FINAL",
    );
    expect(stock.length).toBeGreaterThan(0);
    expect(units).toHaveLength(2);
    const body = { siteId, tripId: original, version: 2, atBase: true, reason };
    for (const [user, status] of [
      ["motorista.demo", 403],
      ["admin.lab", 404],
    ] as const) {
      const view = await browser.newPage();
      const forbidden = client(request, await login(view, user));
      expect((await forbidden.post(faults, body)).status()).toBe(status);
      expect((await forbidden.get(faults + q)).status()).toBe(status);
      await view.close();
    }
    expect((await api.post(faults, { ...body, atBase: false })).status()).toBe(
      400,
    );
    expect((await api.post(faults, { ...body, version: 1 })).status()).toBe(
      409,
    );
    expect(await read(api, faults + q)).toEqual([]);
    const board = await selectTrip(page, siteId, original);
    await expect(board).toContainText("Aprovada · v2");
    await board
      .getByText("Registrar pane antes do despacho", { exact: true })
      .click();
    const form = board.getByRole("form", { name: "Pane antes do despacho" });
    await form.getByLabel("Motivo da indisponibilidade").fill(reason);
    await expect(form.getByRole("button")).toBeDisabled();
    await form.getByRole("checkbox").check();
    const report = submit(page, faults);
    await form.getByRole("button").click();
    const response = await report;
    expect(response.status(), await response.text()).toBe(200);
    const { id: faultId } = (await response.json()) as Row<"Receipt">;
    const key = (await response.request().headerValue("idempotency-key"))!;
    expect(await api.create(faults, body, key)).toBe(faultId);
    expect(
      (
        await api.post(faults, { ...body, reason: "Outro motivo" }, key)
      ).status(),
    ).toBe(409);
    expect((await api.post(faults, body)).status()).toBe(409);
    expect(
      (
        await api.post(trips + "/" + original + "/dispatch", {
          siteId,
          version: 2,
          reason,
        })
      ).status(),
    ).toBe(409);
    await expect(board).toContainText("Cancelada · v3");
    await click(page, "Ocorrências");
    const card = page.getByRole("article", { name: "Pane na base de VEH-01" });
    await expect(card).toContainText("Aguardando proposta");
    expect(await read(api, faults + q)).toMatchObject([
      {
        faultId,
        tripId: original,
        priorState: "APPROVED",
        packages: 2,
        decision: "OPEN",
      },
    ]);
    const resources = (kind: string) =>
      read<Row<"FleetResource">[]>(api, fleet + q + "&kind=" + kind);
    const vans = await resources("VEHICLE");
    const broken = vans.find((v) => v.code === "VEH-01")!;
    expect(broken.availability).toBe("BREAKDOWN");
    const draft = (v: Row<"FleetResource">) => ({
      siteId,
      vehicleId: v.id,
      vehicleVersion: v.version,
      visitIds: [visit],
      reason,
    });
    expect((await api.post(loads, draft(broken))).status()).toBe(409);
    const van = vans.find((v) => v.code === "VAN-KIT")!;
    const driver = (await resources("DRIVER")).find(
      (d) => d.code === "DRV-01",
    )!;
    const dock = (
      await read<Row<"LoadCandidate">[]>(api, loads + "/candidates" + q)
    ).find((c) => c.visitId === visit)!;
    const shift = (
      await read<Row<"CalendarEntry">[]>(
        api,
        fleet + "/" + driver.id + "/calendar" + q,
      )
    ).find(
      (s) =>
        s.kind === "SHIFT" &&
        !s.cancelled &&
        Date.parse(s.startsAt) <= Date.parse(dock.startsAt) &&
        Date.parse(s.endsAt) >= Date.parse(dock.endsAt),
    )!;
    const runId = await api.create(routes, {
      siteId,
      pairs: [
        {
          vehicleId: van.id,
          vehicleVersion: van.version,
          driverId: driver.id,
          driverVersion: driver.version,
          shiftId: shift.id,
          returnToDepot: true,
        },
      ],
      deliveries: [
        {
          visitId: visit,
          version: dock.version,
          deliveryDay: dock.startsAt.slice(0, 10),
          loadingS: 120,
          unloadingS: 300,
        },
      ],
      closed: [],
      timeLimitMs: 500,
      reason,
    });
    await expect
      .poll(
        async () =>
          (await read<Row<"RouteDetail">>(api, routes + "/" + runId + q)).run
            .state,
        { timeout: 16000 },
      )
      .toBe("SUCCEEDED");
    const loadId = await api.create(loads, draft(van));
    expect((await api.post(loads, draft(van))).status()).toBe(409);
    const pack = loads + "/" + loadId + "/packing";
    const cargoId = await api.create(pack, {
      siteId,
      version: 1,
      destinations: ["DEST-01"],
      reason,
    });
    await expect
      .poll(
        async () =>
          (await read<Row<"CargoDetail">>(api, pack + "/" + cargoId + q)).run
            .state,
        { timeout: 16000 },
      )
      .toBe("SUCCEEDED");
    const replacement = await api.create(trips, {
      siteId,
      runId,
      loadId,
      cargoId,
      alternative: "BASELINE",
      reason,
    });
    const path = trips + "/" + replacement;
    expect(
      (await read<Row<"TripDetail">>(api, path + q)).reassignment,
    ).toMatchObject({ originalId: original, faultId, ownProposal: true });
    expect(
      (
        await api.post(path + "/approve", { siteId, version: 1, reason })
      ).status(),
    ).toBe(409);
    const review = await selectTrip(office, siteId, replacement);
    await expect(review).toContainText(
      "Reatribuição da viagem " + original.slice(0, 8),
    );
    await review
      .getByLabel("Motivo da decisão")
      .fill("Manifesto e turno conferidos");
    await click(office, "Aprovar viagem");
    await expect(review).toContainText("Aprovada · v2");
    expect(await read(api, faults + q)).toMatchObject([
      {
        replacementId: replacement,
        replacementState: "APPROVED",
        decision: "OPEN",
      },
    ]);
    expect(
      (await resources("VEHICLE")).find((v) => v.id === broken.id)
        ?.availability,
    ).toBe("BREAKDOWN");
    const repairs = faults + "/" + faultId + "/reviews";
    await card.getByText("Registrar reparo do veículo").click();
    await card.getByLabel("Ordem de serviço").fill("OS-BASE-01");
    await card
      .getByLabel("Justificativa da revisão")
      .fill("Reparo realizado na base");
    await click(page, "Propor liberação");
    await expect(card).toContainText("Outra pessoa deve conferir");
    const approve = {
      siteId,
      decision: "APPROVE",
      revision: 1,
      evidence: "OS-BASE-01",
      reason,
    };
    expect((await api.post(repairs, approve)).status()).toBe(409);
    expect(
      (
        await admin.post(repairs, { ...approve, evidence: "OS-OUTRA" })
      ).status(),
    ).toBe(409);
    await click(office, "Ocorrências");
    const repair = office.getByRole("article", {
      name: "Pane na base de VEH-01",
    });
    await repair.getByText("Conferir ordem de serviço").click();
    await repair
      .getByLabel("Justificativa da revisão")
      .fill("Conferência técnica concluída");
    const decision = submit(office, repairs);
    await click(office, "Aprovar reparo");
    expect((await decision).status()).toBe(200);
    const proof = {
      siteId,
      original,
      replacement,
      faultId,
      units: units.sort(),
      stock,
    };
    await verify(admin, proof);
    writeFileSync(saved, JSON.stringify(proof));
    await office.close();
    console.log(
      "TMS-07 KIT-A pane na base | VEH-01 cancelada v3, VAN-KIT aprovada v2, 2 volumes iguais, saldo preservado, reparo v2",
    );
  });
  test("Pane na base persistida | substituição e reparo após reinício", async ({
    page,
    request,
  }) => {
    const proof = JSON.parse(readFileSync(saved, "utf8")) as Proof;
    await verify(client(request, await login(page)), proof);
    await open(page, proof.siteId, "Ocorrências");
    await click(page, "Resolvidas");
    const card = page.getByRole("article", { name: "Pane na base de VEH-01" });
    await expect(card).toContainText("Viagem aprovada");
    await expect(card).toContainText("Reparo aprovado");
    await expect(card).toContainText("OS-BASE-01");
    await card.screenshot({ path: "../../.local/depot51.png" });
    console.log(
      "TMS-07 KIT-A pane persistida | viagens, reparo, manifesto e saldo conferidos",
    );
  });
  test("Pane na base limites | paginação e próxima revisão sem estouro", async ({
    page,
    request,
  }) => {
    const { siteId, faultId } = JSON.parse(
      readFileSync(saved, "utf8"),
    ) as Proof;
    const api = client(request, await login(page, "transporte.demo"));
    const history = faults + "?siteId=" + siteId + "&resolved=true";
    const before = await read<Row<"AffectedTrip">[]>(api, history);
    expect(before).toMatchObject([
      { faultId, decision: "APPROVE", revision: 2 },
    ]);
    for (const index of [-1, 10001])
      expect((await api.get(history + "&page=" + index)).status()).toBe(400);
    expect(await read(api, history + "&page=10000")).toEqual([]);
    const url = faults + "/" + faultId + "/reviews";
    for (const revision of [-1, 2147483647]) {
      const response = await api.post(url, {
        siteId,
        revision,
        decision: "PROPOSE",
        evidence: "OS-BASE-02",
        reason: "Conferir os limites da revisão",
      });
      expect(response.status(), await response.text()).toBe(400);
    }
    expect(await read(api, history)).toEqual(before);
    console.log(
      "TMS-07 KIT-A limites | páginas -1 e 10001 recusadas, 10000 vazia, revisões -1 e máxima recusadas, histórico igual",
    );
  });
  test("Pane na base sucessiva | novo bloqueio preserva a ordem aprovada", async ({
    page,
    request,
  }) => {
    const proof = JSON.parse(readFileSync(saved, "utf8")) as Proof;
    const api = client(request, await login(page));
    await verify(api, proof);
    const next = await api.create(faults, {
      siteId: proof.siteId,
      tripId: proof.replacement,
      version: 2,
      atBase: true,
      reason: "Pane na van substituta durante a inspeção de saída",
    });
    expect(next).not.toBe(proof.faultId);
    writeFileSync("../../.local/kit-next-fault.json", JSON.stringify({ next }));
  });
  test("Pane sucessiva persistida | uma pendência de reatribuição por manifesto", async ({
    page,
    request,
  }) => {
    const { siteId, stock, replacement, faultId, original } = JSON.parse(
      readFileSync(saved, "utf8"),
    ) as Proof;
    const { next } = JSON.parse(
      readFileSync("../../.local/kit-next-fault.json", "utf8"),
    ) as { next: string };
    const api = client(request, await login(page));
    const q = "?siteId=" + siteId;
    expect(await read(api, faults + q)).toMatchObject([
      {
        faultId: next,
        tripId: replacement,
        decision: "OPEN",
        vehicle: "VAN-KIT",
        packages: 2,
        priorState: "APPROVED",
      },
    ]);
    expect(await read(api, faults + q + "&resolved=true")).toMatchObject([
      {
        faultId,
        tripId: original,
        decision: "APPROVE",
        evidence: "OS-BASE-01",
        replacementId: replacement,
        replacementState: "CANCELLED",
        successorFaultId: next,
      },
    ]);
    const vehicles = await read<Row<"FleetResource">[]>(
      api,
      fleet + q + "&kind=VEHICLE",
    );
    expect(vehicles.find((v) => v.code === "VAN-KIT")?.availability).toBe(
      "BREAKDOWN",
    );
    expect(vehicles.find((v) => v.code === "VEH-01")?.availability).toBe(
      "AVAILABLE",
    );
    expect(
      await read(api, "inventory/balances" + q + "&lot=KIT-FINAL"),
    ).toEqual(stock);
    await open(page, siteId, "Ocorrências");
    const queue = page.getByRole("region", { name: "Panes antes do despacho" });
    await expect(queue.getByRole("article")).toHaveCount(1);
    await expect(queue).toContainText("Aguardando proposta");
    await expect(queue).toContainText(next.slice(0, 8));
    await click(page, "Resolvidas");
    await expect(queue).toContainText("Nova pane em VAN-KIT");
    await expect(queue).toContainText(next.slice(0, 8));
    await expect(queue).not.toContainText("recalcule o trajeto");
    await queue.screenshot({ path: "../../.local/successor51.png" });
    console.log(
      "TMS-07 KIT-A segunda pane | 1 pendência, 1 reparo anterior, sem perda do vínculo após reinício",
    );
  });
}
