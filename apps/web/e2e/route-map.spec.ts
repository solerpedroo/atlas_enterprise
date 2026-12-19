import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { login } from "./login";
import type { components } from "../src/schema";
type M = components["schemas"];
if (
  process.env.ATLAS_ROUTE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("Mapa KIT | vias persistidas, bloqueio, alternativas e seleção", async ({
    page,
  }) => {
    const { clear, blocked } = JSON.parse(
      readFileSync("../../.local/kit-route.json", "utf8"),
    ) as {
      clear: { detail: M["RouteDetail"] };
      blocked: { detail: M["RouteDetail"] };
    };
    const detail = clear.detail,
      site = detail.run!.siteId!;
    const external: string[] = [];
    await login(page);
    const origin = new URL(page.url()).origin;
    page.on("request", (r) => {
      if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin)
        external.push(new URL(r.url()).origin);
    });
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Transporte");
    await page.getByLabel("Base da frota").selectOption(site);
    await click("Rotas");
    const panel = page.getByRole("region", { name: "Propostas de rota" });
    const history = panel.getByLabel("Execução de rota");
    await history.selectOption(blocked.detail.run!.id!);
    await expect(panel).toContainText("Visitas não atribuídas");
    await expect(panel.getByTestId("route-map")).toHaveCount(0);
    await history.selectOption(detail.run!.id!);
    const nodes = new Map(
      detail.input!.graph!.nodes!.map((n) => [n.code, [n.lon, n.lat]]),
    );
    const expected = detail
      .result!.geometry!.filter((g) => g.vertices!.length > 1)
      .sort((a, b) =>
        a.source === "FAB-01" ? -1 : b.source === "FAB-01" ? 1 : 0,
      )
      .map((g) => g.vertices!.map((c) => nodes.get(c)));
    await expect(panel).toContainText(
      "ALG-04 v" + detail.result!.solution!.version + " · semente 42",
    );
    const price = panel.getByRole("group", {
      name: "Custo previsto do trajeto",
    });
    const map = panel.getByTestId("route-map");
    await expect(panel.getByRole("table")).toContainText(
      "FAB-01 → J1 → J3 → DEST-01",
    );
    for (const label of ["Referência", "OR-Tools"]) {
      await panel.getByRole("button", { name: new RegExp(label) }).click();
      await expect(map.locator("canvas")).toBeVisible();
      const chosen =
        label === "Referência"
          ? detail.result!.solution!.baseline!
          : detail.result!.solution!.solver!;
      await expect(price).toContainText(
        "Total do trajeto" +
          (chosen.trips![0]!.costCents! / 100).toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
          }),
      );
      await expect
        .poll(async () =>
          JSON.parse((await map.getAttribute("data-paths")) ?? "[]"),
        )
        .toEqual(expected);
    }
    await map.getByRole("button", { name: "DEST-01" }).click();
    await expect(panel).toContainText("-47.2, -22.8");
    const zoom = async () => Number(await map.getAttribute("data-zoom"));
    const initial = await zoom();
    await click("Aproximar");
    await expect.poll(zoom).toBeGreaterThan(initial);
    await click("Afastar");
    await expect.poll(zoom).toBeCloseTo(initial);
    await click("Inclinar");
    await expect(map).toHaveAttribute("data-pitch", /^50(\.0+)?$/);
    await click("Recentrar");
    await expect(map).toHaveAttribute("data-pitch", "0");
    await panel.screenshot({ path: "../../.local/map32.png" });
    expect(external).toEqual([]);
    console.log(
      "TMS-04 KIT-A",
      detail.run!.id,
      "fonte GeoJSON do MapLibre confere com ida e volta em ambas as alternativas, sem tráfego externo.",
    );
  });
}
