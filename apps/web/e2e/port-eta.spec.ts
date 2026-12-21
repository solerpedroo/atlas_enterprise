import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type M = components["schemas"];
type Impact = Required<M["QuayImpact"]>;
const file = "../../.local/kit-eta.json";
const forecast = async (
  api: ReturnType<typeof client>,
  siteId: string,
  callId: string,
  seconds: number,
) => {
  const res = await api.get(
    "port/forecast?siteId=" +
      siteId +
      "&callId=" +
      callId +
      "&delayS=" +
      seconds,
  );
  expect(res.status(), await res.text()).toBe(200);
  return res.json() as Promise<Impact[]>;
};
if (
  process.env.ATLAS_EXPORT_GATE === "1" &&
  process.env.ATLAS_WAREHOUSE_GATE === "1" &&
  process.env.COMPOSE_PROJECT_NAME?.startsWith("atlas_test_factory_wh_")
) {
  test("ETA KIT calculada | reserva, cais e atraso sem alterar a agenda", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(70000);
    const admin = client(request, await login(page));
    const operator = await browser.newPage();
    const op = client(request, await login(operator, "porto.demo"));
    const { current } = JSON.parse(
      readFileSync("../../.local/export-kit.json", "utf8"),
    ) as { current: Required<M["ExportVisit"]> };
    const siteId = (await admin.sites()).find(
      (s) => s.code === current.terminal,
    )!.id;
    const query = "?siteId=" + siteId;
    const assets = (await (
      await op.get("port/assets" + query)
    ).json()) as Required<M["PortAsset"]>[];
    const vesselId = assets.find(
      (a) => a.kind === "VESSEL" && a.code === "ATLAS-01",
    )!.id;
    const start = Date.parse(current.endsAt) + 3600000;
    const time = (seconds: number) =>
      new Date(start + seconds * 1000).toISOString();
    const reason = "Ensaio da previsão de exportação de oito kits";
    const callId = await op.create("port/calls", {
      siteId,
      vesselId,
      code: "ESC-KIT-08",
      startsAt: time(0),
      endsAt: time(600),
      reason,
    });
    const runId = await op.create("port/quay", {
      siteId,
      services: [
        { callId, containerIds: [current.containerId], secondsPerLift: 60 },
      ],
      reason,
    });
    const read = async () =>
      (
        (await (await op.get("port/quay" + query)).json()) as Required<
          M["QuayRun"]
        >[]
      ).find((r) => r.id === runId);
    await expect
      .poll(async () => (await read())?.state, { timeout: 20000 })
      .toBe("SUCCEEDED");
    await admin.create("port/quay/approve", { siteId, runId, reason });
    const approved = await read();
    expect(approved?.approved).toBe(true);
    const result = await forecast(op, siteId, callId, 300);
    expect(result).toMatchObject([
      { callId, delayS: 300, outcome: "WITHIN_WINDOW" },
    ]);
    const [row] = result;
    expect(Date.parse(row!.plannedEta)).toBe(Date.parse(time(60 + 172800)));
    expect(Date.parse(row!.forecastEta)).toBe(Date.parse(time(360 + 172800)));
    const onTime = await forecast(op, siteId, callId, 540);
    expect(onTime[0]?.outcome).toBe("WITHIN_WINDOW");
    const late = await forecast(op, siteId, callId, 541);
    expect(late[0]?.outcome).toBe("MISSED_CALL");
    expect(late[0]?.forecastEta == null).toBe(true);
    expect(await read()).toEqual(approved);
    writeFileSync(file, JSON.stringify({ siteId, callId, result }));
    await operator.close();
    console.log(
      "PRT-06 KIT-A PORT-01 → PORT-02 em 172800 s. ETA +300 s, limite +540 s aceito, +541 s perdeu a escala sem reescrever a aprovação.",
    );
  });
  test("ETA KIT persistida | simulação reproduzível após reinício", async ({
    page,
    request,
  }) => {
    const { siteId, callId, result } = JSON.parse(
      readFileSync(file, "utf8"),
    ) as { siteId: string; callId: string; result: Impact[] };
    const api = client(request, await login(page, "porto.demo"));
    expect(await forecast(api, siteId, callId, 300)).toEqual(result);
  });
}
