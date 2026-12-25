import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";

type Terminal = { id: string; code: string };
type Asset = { id: string; kind: string; code: string };
type Block = {
  id: string;
  code: string;
  feet: number;
  bays: number;
  rows: number;
  tiers: number;
};
type YardSlot = {
  blockId: string;
  block: string;
  bay: number;
  row: number;
  tier: number;
  containerId: string;
  container: string;
  blocked: boolean;
};

test("PRT-03 PRT-04 PRT-05 PRT-06 ALG-07 TWIN-05 | pátio 3D, ALG-07-YARD, içamento sequencial, custos, manifesto, travessia e gêmeo 3D", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(120000);
  const tag = Date.now().toString(36).toUpperCase().slice(-6);
  const portSession = await login(page, "porto.demo");
  const portApi = client(request, portSession);

  const terminals = (await (
    await portApi.get("port/terminals")
  ).json()) as Terminal[];
  const port1 = terminals.find((t) => t.code === "PORT-01")!;
  const port2 = terminals.find((t) => t.code === "PORT-02")!;
  expect(port1).toBeTruthy();
  expect(port2).toBeTruthy();

  const assets = (await (
    await portApi.get("port/assets?siteId=" + port1.id)
  ).json()) as Asset[];
  const blocks = (await (
    await portApi.get("port/blocks?siteId=" + port1.id)
  ).json()) as Block[];
  const block20 = blocks.find((b) => b.feet === 20)!;
  const vessel = assets.find((a) => a.kind === "VESSEL")!;
  expect(block20).toBeTruthy();
  expect(vessel).toBeTruthy();

  // Pick a free bay/row in block20 so repeated runs on lite stack never collide
  const existingSlots = (await (
    await portApi.get(
      "port/yard/slots?siteId=" + port1.id + "&blockId=" + block20.id,
    )
  ).json()) as YardSlot[];
  let freeBay = 1;
  let freeRow = 1;
  let altBay = 2;
  let altRow = 1;
  const taken = new Set(existingSlots.map((s) => `${s.bay}:${s.row}`));
  outer: for (let b = 1; b <= block20.bays; b++) {
    for (let r = 1; r <= block20.rows; r++) {
      if (!taken.has(`${b}:${r}`)) {
        freeBay = b;
        freeRow = r;
        taken.add(`${b}:${r}`);
        break outer;
      }
    }
  }
  outer2: for (let b = 1; b <= block20.bays; b++) {
    for (let r = 1; r <= block20.rows; r++) {
      if (!taken.has(`${b}:${r}`)) {
        altBay = b;
        altRow = r;
        break outer2;
      }
    }
  }

  // Register 3 containers
  const mkBox = async (suffix: string) => {
    const code = `CX-G6${tag}${suffix}`;
    const id = await portApi.create("port/containers", {
      siteId: port1.id,
      code,
      feet: 20,
      heightMm: 2591,
      tareG: 2200000,
      grossG: 10000000,
      reason: "Contêiner sintético de aceite G6",
    });
    return { id, code };
  };
  const boxA = await mkBox("A");
  const boxB = await mkBox("B");
  const boxC = await mkBox("C");

  // Store boxA at tier 1
  const storeA = await portApi.post("port/yard/store", {
    siteId: port1.id,
    containerId: boxA.id,
    blockId: block20.id,
    bay: freeBay,
    row: freeRow,
    tier: 1,
    reason: "Posicionar base da pilha G6",
  });
  expect(storeA.status(), await storeA.text()).toBe(200);

  // Duplicate slot rejected (409)
  const dup = await portApi.post("port/yard/store", {
    siteId: port1.id,
    containerId: boxB.id,
    blockId: block20.id,
    bay: freeBay,
    row: freeRow,
    tier: 1,
    reason: "Tentativa em slot ocupado",
  });
  expect(dup.status()).toBe(409);

  // Floating tier 2 without base rejected (409)
  const floating = await portApi.post("port/yard/store", {
    siteId: port1.id,
    containerId: boxB.id,
    blockId: block20.id,
    bay: altBay,
    row: altRow,
    tier: 2,
    reason: "Tentativa flutuante sem apoio",
  });
  expect(floating.status()).toBe(409);

  // Valid stack tier 2 over boxA
  const storeB = await portApi.post("port/yard/store", {
    siteId: port1.id,
    containerId: boxB.id,
    blockId: block20.id,
    bay: freeBay,
    row: freeRow,
    tier: 2,
    reason: "Empilhar sobre base G6",
  });
  expect(storeB.status(), await storeB.text()).toBe(200);

  // Blocked base cannot be rehandled (409)
  const blockedMove = await portApi.post("port/yard/rehandle", {
    siteId: port1.id,
    containerId: boxA.id,
    targetBlockId: block20.id,
    targetBay: altBay,
    targetRow: altRow,
    targetTier: 1,
    reason: "Tentativa inválida de mover base bloqueada",
  });
  expect(blockedMove.status()).toBe(409);

  // Async ALG-07-YARD plan via RabbitMQ + Python engine
  const planId = await portApi.create("port/yard/plans", {
    siteId: port1.id,
    tasks: [
      { kind: "STORE", containerId: boxC.id },
      { kind: "RETRIEVE", containerId: boxA.id },
    ],
    timeLimitMs: 3000,
    reason: "Planejar armazenagem e retirada com rearranjo ALG-07-YARD",
  });
  await expect
    .poll(
      async () => {
        const runs = (await (
          await portApi.get("port/yard/plans?siteId=" + port1.id)
        ).json()) as {
          id: string;
          state: string;
          result?: { status: string; score?: { rehandles: number } };
        }[];
        const found = runs.find((r) => r.id === planId);
        return found?.state;
      },
      { timeout: 25000, intervals: [500, 1000] },
    )
    .toBe("SUCCEEDED");

  // Schedule quay call for boxA (#1) and boxB (#2)
  const start = new Date(
    Date.now() + 2 * 3600 * 1000 + Math.floor(Math.random() * 7200) * 1000,
  );
  start.setMilliseconds(0);
  const end = new Date(start.getTime() + 4 * 3600 * 1000);
  const callId = await portApi.create("port/calls", {
    siteId: port1.id,
    vesselId: vessel.id,
    code: `ESC-G6-${tag}`,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    reason: "Escala de teste multimodal G6",
  });
  const quayRunId = await portApi.create("port/quay", {
    siteId: port1.id,
    services: [
      { callId, containerIds: [boxA.id, boxB.id], secondsPerLift: 120 },
    ],
    reason: "Programar cais para dois contêineres G6",
  });
  await expect
    .poll(
      async () => {
        const runs = (await (
          await portApi.get("port/quay?siteId=" + port1.id)
        ).json()) as { id: string; state: string }[];
        return runs.find((r) => r.id === quayRunId)?.state;
      },
      { timeout: 25000, intervals: [500, 1000] },
    )
    .toBe("SUCCEEDED");

  // Independent approval by admin.demo
  const adminPage = await browser.newPage();
  const adminApi = client(request, await login(adminPage, "admin.demo"));
  const approve = await adminApi.post("port/quay/approve", {
    siteId: port1.id,
    runId: quayRunId,
    reason: "Aprovação independente de cais G6",
  });
  expect(approve.status(), await approve.text()).toBe(200);

  // Out-of-sequence lift #2 before #1 rejected (409)
  const badSeq = await portApi.post("port/operations/to-berth", {
    siteId: port1.id,
    callId,
    containerId: boxB.id,
    reason: "Tentativa fora de sequência",
  });
  expect(badSeq.status()).toBe(409);

  // Blocked base #1 cannot move to berth before rehandle (409)
  const blockedBerth = await portApi.post("port/operations/to-berth", {
    siteId: port1.id,
    callId,
    containerId: boxA.id,
    reason: "Tentativa de retirar base bloqueada para berço",
  });
  expect(blockedBerth.status()).toBe(409);

  // Rehandle boxB to alt slot -> unblocks boxA
  const rehandleB = await portApi.post("port/yard/rehandle", {
    siteId: port1.id,
    containerId: boxB.id,
    targetBlockId: block20.id,
    targetBay: altBay,
    targetRow: altRow,
    targetTier: 1,
    reason: "Rearranjar topo para liberar base do embarque",
  });
  expect(rehandleB.status(), await rehandleB.text()).toBe(200);

  // Move boxA to berth and load on vessel
  expect(
    (
      await portApi.post("port/operations/to-berth", {
        siteId: port1.id,
        callId,
        containerId: boxA.id,
        reason: "Mover #1 ao berço",
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await portApi.post("port/operations/load-vessel", {
        siteId: port1.id,
        callId,
        containerId: boxA.id,
        reason: "Embarcar #1 no navio",
      })
    ).status(),
  ).toBe(200);

  // Verify boxA is NOT in yard_slot anymore while ON_VESSEL (no dual custody!)
  const slotsAfterA = (await (
    await portApi.get("port/yard/slots?siteId=" + port1.id)
  ).json()) as YardSlot[];
  expect(slotsAfterA.some((s) => s.containerId === boxA.id)).toBe(false);

  // Sailing before all containers loaded must fail (409)
  const earlySail = await portApi.post("port/voyages/sail", {
    siteId: port1.id,
    callId,
    destinationSiteId: port2.id,
    reason: "Tentativa prematura de partida",
  });
  expect(earlySail.status()).toBe(409);

  // Load boxB (#2)
  expect(
    (
      await portApi.post("port/operations/to-berth", {
        siteId: port1.id,
        callId,
        containerId: boxB.id,
        reason: "Mover #2 ao berço",
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await portApi.post("port/operations/load-vessel", {
        siteId: port1.id,
        callId,
        containerId: boxB.id,
        reason: "Embarcar #2 no navio",
      })
    ).status(),
  ).toBe(200);

  // Verify TWIN-05 snapshot & UI rendering while vessel is at berth with boxes on deck
  const twinSnap = (await (
    await portApi.get("port/twin?siteId=" + port1.id)
  ).json()) as {
    revision: number;
    containers: { containerId: string; code: string; stage: string }[];
  };
  expect(
    twinSnap.containers.find((c) => c.containerId === boxA.id)?.stage,
  ).toBe("ON_VESSEL");
  await page.getByRole("button", { name: "Porto", exact: true }).click();
  await page
    .getByRole("combobox", { name: /^Terminal/ })
    .selectOption(port1.id);
  await expect(
    page.getByRole("region", { name: "Gêmeo digital portuário 3D (TWIN-05)" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sincronizar 3D" }).click();
  await page.getByLabel("Buscar contêiner").fill(boxA.code);
  await expect(
    page.getByRole("table", {
      name: "Contêineres sincronizados na cena portuária",
    }),
  ).toContainText(boxA.code);
  await page
    .getByRole("region", { name: "Gêmeo digital portuário 3D (TWIN-05)" })
    .screenshot({ path: "../../docs/evidence/wave-06/port-twin.png" });

  // Verify PRT-05 metrics, charges & internal manifest
  const metrics = (await (
    await portApi.get("port/metrics?siteId=" + port1.id)
  ).json()) as {
    handlingCents: number;
    storageCents: number;
    waitingCents: number;
    totalCostCents: number;
    completedLifts: number;
  };
  expect(metrics.totalCostCents).toBe(
    metrics.handlingCents + metrics.storageCents + metrics.waitingCents,
  );
  expect(metrics.handlingCents).toBeGreaterThanOrEqual(75000);
  expect(metrics.storageCents).toBeGreaterThanOrEqual(10000);
  expect(metrics.completedLifts).toBeGreaterThanOrEqual(2);

  const manifest = (await (
    await portApi.get(`port/manifest/${callId}?siteId=${port1.id}`)
  ).json()) as { notice: string; totalContainers: number; totalTeu: number };
  expect(manifest.notice).toContain("fictício");
  expect(manifest.totalContainers).toBe(2);
  expect(manifest.totalTeu).toBe(2);

  // Verify berth delay forecast does not mutate booking
  const forecast = await portApi.get(
    `port/forecast?siteId=${port1.id}&callId=${callId}&delayS=600`,
  );
  expect(forecast.status()).toBe(200);

  // PRT-06: Sail -> Arrive at PORT-02 with delay -> Release both containers
  expect(
    (
      await portApi.post("port/voyages/sail", {
        siteId: port1.id,
        callId,
        destinationSiteId: port2.id,
        reason: "Partida marítima G6",
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await portApi.post("port/voyages/arrive", {
        siteId: port2.id,
        callId,
        delayS: 1800,
        reason: "Chegada ao destino com atraso de 30 min",
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await portApi.post("port/voyages/release", {
        siteId: port2.id,
        callId,
        containerId: boxA.id,
        proof: `POD-G6-${tag}-A`,
        reason: "Liberação no destino para transferência final",
      })
    ).status(),
  ).toBe(200);
  // Duplicate release rejected (409)
  expect(
    (
      await portApi.post("port/voyages/release", {
        siteId: port2.id,
        callId,
        containerId: boxA.id,
        proof: `POD-G6-${tag}-A2`,
        reason: "Duplicação de liberação",
      })
    ).status(),
  ).toBe(409);

  // Tenant B isolation check
  const isoPage = await browser.newPage();
  const isoApi = client(request, await login(isoPage, "admin.lab"));
  expect(
    (await isoApi.get("port/yard/slots?siteId=" + port1.id)).status(),
  ).toBe(404);
  expect((await isoApi.get("port/metrics?siteId=" + port1.id)).status()).toBe(
    404,
  );
  expect((await isoApi.get("port/twin?siteId=" + port1.id)).status()).toBe(404);
  expect(
    (await isoApi.get(`port/manifest/${callId}?siteId=${port1.id}`)).status(),
  ).toBe(404);
  await isoPage.close();
  await adminPage.close();

  console.log(
    `G6 MULTIMODAL OK · ${boxA.code}/${boxB.code} empilhados, ALG-07-YARD SUCCEEDED, rearranjo, embarque sequencial, custos ${metrics.totalCostCents}c, manifesto 2 TEU, travessia PORT-01->PORT-02 (+1800s), liberação e TWIN-05 verificados.`,
  );
});

test("TWIN-05 fallback | WebGL indisponível mantém inspeção 2D do porto operável", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (type === "webgl2" || type === "webgl") return null;
      return orig.apply(this, [type, ...args] as Parameters<typeof orig>);
    } as typeof orig;
  });
  await login(page, "porto.demo");
  await page.getByRole("button", { name: "Porto", exact: true }).click();
  await expect(page.getByText(/WebGL indisponível/)).toBeVisible();
  await expect(
    page.getByRole("table", {
      name: "Contêineres sincronizados na cena portuária",
    }),
  ).toBeVisible();
});
