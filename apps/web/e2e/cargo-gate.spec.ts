import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type M = components["schemas"];
type Box = Required<M["CargoPose"]>;
const saved = "../../.local/kit-cargo.json";
const loads = "transport/loads";
const reason = "Conferir acesso pela porta com doze kits";
if (
  process.env.ATLAS_CARGO_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Carga KIT integrada | duas caixas, corte, omissão e descarga", async ({
    page,
    request,
  }) => {
    test.setTimeout(90000);
    const api = client(request, await login(page));
    const {
      state: { siteId, visit, units },
    } = JSON.parse(readFileSync("../../.local/warehouse-kit.json", "utf8")) as {
      state: { siteId: string; visit: string; units: string[] };
    };
    const vehicleId = await api.create("transport/fleet", {
      siteId,
      reason,
      kind: "VEHICLE",
      code: "VAN-KIT",
      vehicleClass: "VAN",
      vehicle: {
        ownership: "OWN",
        temperature: "AMBIENT",
        widthMm: 300,
        depthMm: 400,
        heightMm: 100,
        payloadG: 13000,
        fixedCents: 2000,
        kmCents: 180,
        hourCents: 500,
      },
    });
    const load = await api.create(loads, {
      siteId,
      vehicleId,
      vehicleVersion: 1,
      visitIds: [visit],
      reason,
    });
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(siteId);
    await click("Cargas");
    await click("VAN-KIT · " + load.slice(0, 8));
    const studio = page.getByRole("region", { name: "Estúdio de carga" });
    const canvas = studio.locator("canvas");
    await studio.getByLabel("Motivo do cálculo").fill(reason);
    const calculate = async (partial: boolean) => {
      await studio
        .getByLabel("Largura da porta (mm)")
        .fill(partial ? "299" : "300");
      const path = loads + "/" + load + "/packing";
      const pending = page.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().endsWith("/" + path),
      );
      await click("Calcular arranjo");
      const event = await pending;
      expect(event.status(), await event.text()).toBe(200);
      const runId = (await event.json()).id as string;
      await expect(studio).toContainText(
        partial ? "Carga parcial" : "Encaixe completo",
      );
      const url = path + "/" + runId + "?siteId=" + siteId;
      const detail = (await (await api.get(url)).json()) as M["CargoDetail"];
      const plan = detail.result!.proposal!;
      const placements = plan.placements as Box[];
      expect(placements).toHaveLength(partial ? 1 : 2);
      expect(plan.omitted).toHaveLength(partial ? 1 : 0);
      expect(
        [
          ...placements.map((p) => p.id),
          ...plan.omitted!.map((o) => o.id),
        ].sort(),
      ).toEqual([...units].sort());
      await expect(studio).toContainText(detail.run!.inputHash!);
      await expect
        .poll(
          async () =>
            JSON.parse((await canvas.getAttribute("data-instances")) ?? "[]")
              .length,
        )
        .toBe(placements.length);
      const actual = JSON.parse(
        (await canvas.getAttribute("data-instances"))!,
      ) as [string, ...number[]][];
      for (const [i, b] of placements.entries()) {
        const [id, ...values] = actual[i]!;
        expect(id).toBe(b.id);
        const expected = [
          (b.x + b.widthMm / 2) / 1000,
          (b.y + b.heightMm / 2) / 1000,
          (b.z + b.depthMm / 2) / 1000,
          b.widthMm / 1000,
          b.heightMm / 1000,
          b.depthMm / 1000,
        ];
        expected.forEach((n, k) => expect(values[k]).toBeCloseTo(n, 6));
      }
      if (partial) {
        expect(placements[0]?.rotation).toBe("ZYX");
        await expect(studio).toContainText("Sem posição válida na busca");
      } else {
        expect(placements.map((b) => b.z)).toEqual([200, 0]);
        expect(plan.unloadOrder).toEqual(placements.map((b) => b.id).reverse());
        expect(plan.massG).toBe(13000);
        expect(plan.zoneMassG).toEqual([6500, 6500]);
        await studio
          .getByRole("button", { name: placements[0]!.id.slice(0, 8) })
          .click();
        await expect(studio).toContainText("Apoio de 60.000 mm²");
      }
      await studio.scrollIntoViewIfNeeded();
      await studio.screenshot({
        path: "../../.local/kit-" + (partial ? "partial" : "full") + ".png",
      });
      return { url, detail, actual };
    };
    const partial = await calculate(true),
      full = await calculate(false);
    await studio.getByLabel("Sequência de movimentação").selectOption("unload");
    await click("Próxima etapa");
    await expect
      .poll(async () =>
        JSON.parse((await canvas.getAttribute("data-instances")) ?? "[]"),
      )
      .toEqual(full.actual.slice(0, 1));
    await click("Etapa anterior");
    await studio.getByRole("slider").focus();
    await page.keyboard.press("Home");
    await expect
      .poll(async () => await canvas.getAttribute("data-instances"))
      .toBe("[]");
    await page.keyboard.press("End");
    await expect
      .poll(async () =>
        JSON.parse((await canvas.getAttribute("data-instances")) ?? "[]"),
      )
      .toEqual(full.actual);
    writeFileSync(saved, JSON.stringify({ partial, full }, null, 2));
    console.log(
      "TWIN-04 KIT-A",
      load,
      "duas matrizes em 3D, porta 299 mm com omissão, 300 mm com 13 kg, corte e descarga.",
    );
  });
  test("Carga KIT persistida | mesmas propostas após reinício", async ({
    page,
    request,
  }) => {
    const api = client(request, await login(page));
    const data = JSON.parse(readFileSync(saved, "utf8")) as Record<
      string,
      { url: string; detail: M["CargoDetail"] }
    >;
    expect(Object.keys(data)).toHaveLength(2);
    for (const { url, detail } of Object.values(data)) {
      expect(await (await api.get(url)).json()).toEqual(detail);
    }
    console.log("TWIN-04 KIT-A parcial e completo preservados.");
  });
}
