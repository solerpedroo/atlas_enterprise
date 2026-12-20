import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type Model = components["schemas"];
type Row<T extends keyof Model> = Required<Model[T]>;
type Api = ReturnType<typeof client>;
const saved = () =>
  JSON.parse(readFileSync("../../.local/kit-dispatch.json", "utf8")) as {
    state: { orderId: string; siteId: string; staged: string };
    trip: { trip: Row<"TripSummary"> };
    after: Row<"Balance">;
  };
const retry = process.env.ATLAS_RETRY_GATE === "1";
const proof = "POD-KIT-RESCUE";
const read = async <T>(api: Api, url: string) => {
  const response = await api.get(url);
  expect(response.status(), url).toBe(200);
  return (await response.json()) as T;
};
async function execution(api: Api) {
  const missions = await read<Row<"RescueMission">[]>(api, "driver/rescues");
  expect(missions).toHaveLength(1);
  const mission = missions[0]!;
  const path = "driver/rescues/" + mission.reviewId + "/execution";
  const progress = () => read<Row<"RecoveryProgress">>(api, path);
  return { mission, path, progress };
}
async function authorize(
  page: Page,
  admin: Api,
  driver: Api,
  kind: "EXTEND" | "RETRY",
) {
  const {
    state,
    trip: { trip },
  } = saved();
  const { mission, progress } = await execution(driver);
  const current = await progress();
  const url = "transport/rescues/" + mission.reviewId + "/permits";
  const reason =
    kind === "EXTEND"
      ? "Turno contínuo e janela conferidos"
      : "Destinatário retornou ao local";
  const body: Row<"RecoveryPermit"> = {
    siteId: state.siteId,
    version: current.version,
    planId: current.planId,
    revision: current.permits.length,
    kind,
    reason,
    endsAt:
      kind === "EXTEND"
        ? new Date(Date.parse(current.deadline) + 1800000).toISOString()
        : current.deadline,
  };
  expect((await driver.post(url, body)).status()).toBe(403);
  expect(
    (await admin.post(url, { ...body, revision: body.revision + 1 })).status(),
  ).toBe(409);
  expect(
    (await admin.post(url, { ...body, version: body.version + 1 })).status(),
  ).toBe(409);
  expect(
    (
      await admin.post(url, {
        ...body,
        endsAt: new Date(Date.parse(current.deadline) + 7200000).toISOString(),
      })
    ).status(),
  ).toBe(409);
  expect(
    (
      await admin.post(url, {
        ...body,
        kind: "EXTEND",
        endsAt: current.deadline,
      })
    ).status(),
  ).toBe(409);
  expect(await progress()).toEqual(current);
  const nav = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await nav("Transporte");
  await page.getByLabel("Base da frota").selectOption(state.siteId);
  await nav("Ocorrências");
  const item = page.getByRole("article", {
    name: "Ocorrência de " + trip.vehicleCode,
  });
  await item.getByText("Equipe de socorro", { exact: true }).click();
  const form = item.getByRole("form", { name: "Autorização de socorro" });
  await expect(form).toBeVisible();
  if (kind === "EXTEND") await form.getByLabel("Minutos adicionais").fill("30");
  await form.getByLabel("Justificativa da autorização").fill(reason);
  const button = form.getByRole("button", {
    name: kind === "EXTEND" ? "Prorrogar reserva" : "Autorizar nova tentativa",
  });
  await expect(button).toBeDisabled();
  await form.getByRole("checkbox").check();
  const wait = page.waitForResponse(
    (r) => r.url().endsWith("/" + url) && r.request().method() === "POST",
  );
  await button.click();
  const res = await wait;
  expect(res.status(), await res.text()).toBe(200);
  const key = (await res.request().headerValue("idempotency-key"))!;
  expect(await admin.create(url, res.request().postDataJSON(), key)).toBe(
    (await res.json()).id,
  );
  expect((await admin.post(url, body)).status()).toBe(409);
  const after = await progress();
  expect(Date.parse(after.deadline)).toBe(Date.parse(body.endsAt));
  expect(after.permits[0]).toMatchObject({
    kind,
    reason,
    executionVersion: body.version,
  });
  expect(after).toMatchObject({
    version: current.version,
    outstanding: 2,
    retryRequired: false,
  });
  await expect(item).toContainText(reason);
}
async function verify(admin: Api, driver: Api) {
  const {
    state,
    trip: { trip },
    after,
  } = saved();
  const { progress, path } = await execution(driver);
  const current = await progress();
  expect(current.version).toBe(retry ? 7 : 5);
  expect(current.permits.map((p) => p.kind)).toEqual(
    retry ? ["RETRY", "EXTEND"] : [],
  );
  expect(current.outstanding).toBe(0);
  expect(current.nextAction).toBeFalsy();
  expect(current.history.map((h) => h.action)).toEqual([
    "COMPLETE",
    "DELIVER",
    "SERVICE",
    ...(retry ? ["REFUSED", "SERVICE"] : []),
    "ARRIVE",
    "DEPART",
  ]);
  const phases = current.history.map((h) => Date.parse(h.occurredAt!));
  expect(phases[0]! - phases[1]!).toBeGreaterThanOrEqual(28000);
  expect(phases[1]! - phases[2]!).toBeGreaterThanOrEqual(4000);
  if (retry) expect(phases[3]! - phases[4]!).toBeGreaterThanOrEqual(4000);
  expect(phases.at(-2)! - phases.at(-1)!).toBeGreaterThanOrEqual(
    process.env.ATLAS_DISRUPTION === "ROAD_CLOSED" ? 28000 : 15000,
  );
  expect(current.history[1]).toMatchObject({ proof, packages: 2 });
  const q = "?siteId=" + state.siteId;
  expect(await read(admin, path.replace("driver/", "transport/") + q)).toEqual(
    current,
  );
  const original = await read<Row<"TripDetail">>(
    admin,
    "transport/trips/" + trip.id + q,
  );
  expect(original.trip).toMatchObject({
    state: "FAILED",
    version: 5,
    vehicleId: trip.vehicleId,
    driverId: trip.driverId,
  });
  expect(original.execution.failure).toMatchObject({
    retained: 2,
    outstanding: 0,
  });
  expect(original.execution.parcels?.map((p) => p.receipt)).toEqual([
    current.history[1]!.id,
    current.history[1]!.id,
  ]);
  const order = await read<Row<"Detail">>(admin, "orders/" + state.orderId);
  expect(order).toMatchObject({
    order: { status: "DELIVERED" },
    lines: [{ quantity: 12, delivered: 12 }],
  });
  expect(
    order.timeline.filter((e) => e.action === "OrderDelivered"),
  ).toHaveLength(1);
  const stock = await read<Row<"Balance">[]>(
    admin,
    "inventory/balances" + q + "&lot=KIT-FINAL",
  );
  expect(stock.find((b) => b.id === state.staged)).toEqual(after);
  for (const [kind, code] of [
    ["VEHICLE", "VEH-02"],
    ["DRIVER", "DRV-02"],
  ]) {
    const all = await read<Row<"FleetResource">[]>(
      admin,
      "transport/fleet" + q + "&kind=" + kind,
    );
    expect(all.find((r) => r.code === code)?.availability).toBe("RECOVERY");
  }
}
if (
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  if (process.env.ATLAS_EXPIRED_RECOVERY_GATE === "1") {
    test("Socorro vencido | partida tardia não movimenta carga", async ({
      page,
      browser,
      request,
    }) => {
      const api = client(request, await login(page, "motorista2.demo"));
      const { mission, path, progress } = await execution(api);
      const before = await progress();
      expect(Date.parse(mission.endsAt)).toBeLessThan(Date.now());
      expect(before).toMatchObject({
        version: 0,
        outstanding: 2,
        nextAction: "DEPART",
      });
      await expect(page.getByText(/Janela de socorro vencida/)).toBeVisible();
      const res = await api.post(path, {
        action: "DEPART",
        reason: "Missão vencida",
        planId: before.planId,
        version: 0,
        labels: [],
      });
      expect(res.status(), await res.text()).toBe(409);
      expect(await progress()).toEqual(before);
      if (retry) {
        const office = await browser.newPage();
        const admin = client(request, await login(office));
        await authorize(office, admin, api, "EXTEND");
        await office.close();
        console.log(
          "TMS-07 KIT-A prorrogação em 30 min, fora do turno 409, motorista 403, versão e revisão 409, replay 200.",
        );
      }
      console.log(
        "TMS-07 KIT-A janela vencida, partida 409, versão zero e duas unidades ainda sob custódia.",
      );
    });
  }
  if (process.env.ATLAS_RECOVERY_EXECUTION_GATE === "1") {
    test("Execução de socorro integrada | retorno vazio e comprovante único", async ({
      page,
      browser,
      request,
    }) => {
      test.setTimeout(255000);
      await page.setViewportSize({ width: 390, height: 844 });
      const driver = client(request, await login(page, "motorista2.demo"));
      const { path, progress } = await execution(driver);
      const desk = await browser.newPage();
      const admin = client(request, await login(desk));
      const cab = await browser.newPage();
      const owner = client(request, await login(cab, "motorista.demo"));
      const labels = JSON.parse(
        readFileSync("../../.local/kit-labels.json", "utf8"),
      ) as string[];
      expect(labels).toHaveLength(2);
      const first = await progress();
      const start = {
        planId: first.planId,
        action: "DEPART",
        reason: "Saída do encontro",
        version: 0,
        labels: [],
      };
      expect((await owner.get(path)).status()).toBe(404);
      expect((await owner.post(path, start)).status()).toBe(404);
      expect((await admin.post(path, start)).status()).toBe(403);
      expect((await driver.post(path, { ...start, version: 1 })).status()).toBe(
        409,
      );
      expect(
        (await driver.post(path, { ...start, action: "COMPLETE" })).status(),
      ).toBe(409);
      const form = page.getByRole("form", { name: "Executar rota de socorro" });
      const act = async (name: string, action: string, version: number) => {
        const current = await progress();
        expect(current).toMatchObject({ version, nextAction: action });
        if (action === "DELIVER") {
          await form
            .getByLabel("Etiquetas da entrega")
            .fill([...labels].reverse().join("\n"));
          await form.getByLabel("Comprovante sintético").fill(proof);
        }
        await form.getByLabel("Registro da etapa").fill(name);
        await form.getByRole("checkbox").check();
        const posted = page.waitForResponse(
          (r) =>
            r.url().endsWith("/" + path) && r.request().method() === "POST",
          { timeout: 135000 },
        );
        await form.getByRole("button", { name }).click({ timeout: 130000 });
        const response = await posted;
        expect(response.status(), await response.text()).toBe(200);
        const body = response.request().postDataJSON();
        const key = (await response.request().headerValue("idempotency-key"))!;
        expect(await driver.create(path, body, key)).toBe(
          (await response.json()).id,
        );
        expect((await driver.post(path, body)).status()).toBe(409);
        expect(
          (
            await driver.post(
              path,
              { ...body, reason: "Reenvio divergente" },
              key,
            )
          ).status(),
        ).toBe(409);
        await expect(
          page.getByRole("region", { name: "Execução do socorro" }),
        ).toContainText(name);
      };
      await act("Partir do encontro", "DEPART", 0);
      expect(
        (
          await driver.post(path, {
            ...start,
            version: 1,
            action: "ARRIVE",
            seq: 2,
          })
        ).status(),
      ).toBe(409);
      await act("Confirmar chegada ao destino", "ARRIVE", 1);
      await act("Iniciar atendimento", "SERVICE", 2);
      const deliver = {
        ...start,
        action: "DELIVER",
        seq: 2,
        version: 3,
        labels,
        proof,
      };
      expect((await driver.post(path, deliver)).status()).toBe(409);
      expect(
        (
          await driver.post(path, {
            ...deliver,
            labels: [labels[0], labels[0]],
          })
        ).status(),
      ).toBe(400);
      const at = Date.parse((await progress()).earliest!);
      await expect
        .poll(() => Date.now(), { timeout: 9000 })
        .toBeGreaterThanOrEqual(at);
      expect(
        (
          await driver.post(path, { ...deliver, labels: labels.slice(0, 1) })
        ).status(),
      ).toBe(409);
      expect((await progress()).outstanding).toBe(2);
      if (retry) {
        const refused = {
          ...start,
          action: "REFUSED",
          seq: 2,
          version: 3,
          reason: "Portaria sem recebedor",
        };
        expect((await driver.post(path, { ...refused, proof })).status()).toBe(
          400,
        );
        await form
          .getByRole("button", { name: "Não consegui entregar" })
          .click();
        await form.getByLabel("Registro da etapa").fill(refused.reason);
        await form.getByRole("checkbox").check();
        const post = page.waitForResponse(
          (r) =>
            r.url().endsWith("/" + path) && r.request().method() === "POST",
        );
        await form
          .getByRole("button", { name: "Registrar entrega frustrada" })
          .click();
        const res = await post;
        expect(res.status(), await res.text()).toBe(200);
        expect(
          await driver.create(
            path,
            res.request().postDataJSON(),
            (await res.request().headerValue("idempotency-key"))!,
          ),
        ).toBe((await res.json()).id);
        await expect(page.getByText(/Nova tentativa pendente/)).toBeVisible();
        expect(await progress()).toMatchObject({
          version: 4,
          outstanding: 2,
          retryRequired: true,
          nextAction: "SERVICE",
        });
        expect((await driver.post(path, deliver)).status()).toBe(409);
        expect(
          (
            await driver.post(path, {
              ...refused,
              version: 4,
              action: "SERVICE",
            })
          ).status(),
        ).toBe(409);
        const order = await read<Row<"Detail">>(
          admin,
          "orders/" + saved().state.orderId,
        );
        expect(order.lines[0]?.delivered).toBe(0);
        await authorize(desk, admin, driver, "RETRY");
        await expect(form).toBeVisible({ timeout: 20000 });
        await act("Iniciar atendimento", "SERVICE", 4);
        expect(
          (await driver.post(path, { ...deliver, version: 5 })).status(),
        ).toBe(409);
        console.log(
          "TMS-07 KIT-A tentativa frustrada v4, comprovante 400, retomada sem autorização 409, custódia de dois volumes, atendimento repetido v5.",
        );
      }
      const version = retry ? 5 : 3;
      await act("Confirmar entrega dos volumes", "DELIVER", version);
      expect(
        (
          await driver.post(path, {
            ...start,
            action: "COMPLETE",
            version: version + 1,
          })
        ).status(),
      ).toBe(409);
      await act("Concluir rota de socorro", "COMPLETE", version + 1);
      await expect(form).toHaveCount(0);
      await verify(admin, driver);
      await Promise.all([desk.close(), cab.close()]);
      console.log(
        "TMS-07 KIT-A partida, " +
          (process.env.ATLAS_DISRUPTION === "ROAD_CLOSED" ? 28 : 15) +
          " s de viagem, 4 s de serviço, 12 kits entregues, 28 s de retorno. Papéis 403/404, antecipação 409, etiqueta duplicada 400, lista parcial 409, reenvios 200.",
      );
    });
    test("Execução de socorro persistida | recibo, saldo e histórico", async ({
      page,
      browser,
      request,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const driver = client(request, await login(page, "motorista2.demo"));
      const desk = await browser.newPage();
      const admin = client(request, await login(desk));
      await verify(admin, driver);
      const history = page.getByRole("region", { name: "Execução do socorro" });
      await expect(history).toContainText(proof);
      await expect(history).toContainText("Rota de socorro concluída");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390);
      await history.screenshot({ path: "../../.local/recovery48.png" });
      await desk.close();
      console.log(
        "TMS-07 KIT-A após reinício, pedido entregue, comprovante único para dois volumes, viagem original FAILED v5, saldo preservado e frota em recuperação.",
      );
    });
  }
}
