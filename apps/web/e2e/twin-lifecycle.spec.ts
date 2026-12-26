import { test, expect } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { login } from "./login";
import { client } from "./client";
import { createTemplateDoc } from "../src/features/twin/editor/editorModel";

const reason = "Laboratório de transições do Scene Studio";

test("G3D-01 | revisão, segregação e entrega única até o resultado SimPy", async ({
  page, browser, request,
}) => {
  test.setTimeout(90000);
  const author = await login(page);
  const admin = client(request, author);
  const p = await browser.newPage();
  const supervisor = await login(p, "planejamento.demo");
  const planner = client(request, supervisor);
  const fab = (await admin.sites()).find((s) => s.code === "FAB-01")!;
  const created = await admin.post("twin/layouts", {
    ...createTemplateDoc("industrial-lab", "Laboratório de entrega única", crypto.randomUUID()),
    siteId: fab.id,
    reason,
  });
  expect(created.status()).toBe(201);
  const draft = (await created.json()) as {id:string;checksum:string};
  const path = "twin/layouts/" + draft.id;
  writeFileSync("../../.local/lifecycle-layout", draft.id);
  const command = {expectedRevision:1,reason};
  const once = async (step:string, actor: ReturnType<typeof client>, expected: number) => {
    const key = crypto.randomUUID();
    const url = path+"/"+step;
    const [a,b] = await Promise.all([actor.post(url,command,key),actor.post(url,command,key)]);
    expect.soft([a.status(),b.status()],step).toEqual([expected,expected]);
    const result = (await a.json()) as {scenarioId?:string};
    expect.soft(await b.json(),step+" replay").toEqual(result);
    const incompatible = await actor.post(url,{...command,reason:"Repetição com outro motivo"},key);
    expect.soft(incompatible.status(),step+" divergent").toBe(409);
    return result;
  };
  await once("validate",admin,200);
  await once("submit",admin,200);
  expect((await admin.post(path+"/approve",command)).status()).toBe(403);
  await once("approve",planner,200);
  expect((await planner.post(path+"/approve",command)).status()).toBe(409);
  expect((await planner.post(path+"/publish",{...command,expectedRevision:2})).status()).toBe(409);
  await once("publish",planner,200);
  const {scenarioId} = await once("to-scenario",planner,201);
  expect(scenarioId).toBeTruthy();
  const source = await planner.get(path+"/scenarios/"+scenarioId);
  expect(source.status()).toBe(200);
  expect(await source.json()).toMatchObject({
    scenarioId, layoutId:draft.id, revision:1,
    layout:{checksum:draft.checksum,assetManifestVersion:"atlas-3d-v2"},
  });
  const run = await planner.post("simulation/scenarios/"+scenarioId+"/runs",{reason});
  expect(run.status()).toBe(202);
  const {id} = (await run.json()) as {id:string};
  const url = "simulation/runs/"+id;
  await expect.poll(async()=>{
    const response=await planner.get(url);
    expect(response.status()).toBe(200);
    const data=(await response.json()) as {run:{state:string}};
    return data.run.state;
  }, {timeout:30000}).toBe("COMPLETED");
  const detail = (await (await planner.get(url)).json()) as {
    run:{eventCount:number};result:{events:unknown[]};snapshot:{scenarioCode:string};
  };
  expect(detail.snapshot.scenarioCode).toBe("CUSTOM");
  expect(detail.run.eventCount).toBeGreaterThan(0);
  expect(detail.result.events.length).toBeGreaterThan(0);
  expect((await planner.get(url+"/seek?atHour=12")).status()).toBe(200);
  await once("archive",planner,200);
  expect((await planner.get(path+"/scenarios/"+scenarioId)).status()).toBe(200);
  expect((await planner.post(path+"/validate", command)).status()).toBe(409);
  expect((await planner.post(path+"/publish", command)).status()).toBe(409);
  const other = await browser.newPage();
  const tenantB = client(request,await login(other,"admin.lab"));
  expect((await tenantB.get(url)).status()).toBe(404);
  expect((await tenantB.get(path+"/scenarios/"+scenarioId)).status()).toBe(404);
  console.log("Eventos no cenário de laboratório",detail.run.eventCount);
  await other.close();
  await p.close();
});
