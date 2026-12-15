import { expect, test } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";
type Entry = Required<components["schemas"]["Entry"]>;
test("IAM-04 | recusa sem corpo e cadeia de auditoria do job", async ({
  page,
  request,
  browser,
}) => {
  const auditPage = await browser.newPage();
  const admin = client(request, await login(page));
  const auditor = client(request, await login(auditPage, "auditor.demo"));
  const rejected = await auditor.post("jobs/smoke", { massesG: [873987423] });
  expect(rejected.status()).toBe(403);
  const trace = rejected.headers()["x-correlation-id"]!;
  expect(trace).toBeTruthy();
  const find = async (id: string) =>
    (await (await admin.get("audit?correlationId=" + id)).json()) as Entry[];
  const denied = await find(trace);
  expect(denied).toHaveLength(1);
  expect(denied[0]).toMatchObject({
    action: "RequestRejected",
    reason: "HTTP 403",
  });
  expect(JSON.parse(denied[0]!.afterData)).toEqual({
    method: "POST",
    route: "/api/v1/jobs/smoke",
    status: 403,
  });
  expect(JSON.stringify(denied)).not.toContain("873987423");
  const submitted = await admin.post("jobs/smoke", { massesG: [701, 1100] });
  expect(submitted.status()).toBe(202);
  const id = submitted.headers()["x-correlation-id"]!;
  await expect
    .poll(async () => (await find(id)).map((e) => e.action))
    .toEqual(["JobSucceeded", "JobQueued"]);
  const records = await find(id);
  expect(records[0]!.resource).toBe((await submitted.json()).id);
  expect(records[1]!.resource).toBe(records[0]!.resource);
  expect(records[0]!.actor).not.toBe(records[1]!.actor);
  const other = await browser.newPage();
  const lab = client(request, await login(other, "admin.lab"));
  expect(await (await lab.get("audit?correlationId=" + id)).json()).toEqual([]);
  await other.close();
  await auditPage.getByRole("button", { name: "Cadastros" }).click();
  await auditPage.getByRole("button", { name: "Auditoria" }).click();
  await auditPage.getByLabel("ID de correlação").fill(id);
  await auditPage.getByRole("button", { name: "Pesquisar trilha" }).click();
  await expect(auditPage.locator("tbody tr")).toHaveCount(2);
  await auditPage.getByText("JobSucceeded", { exact: true }).click();
  await expect(
    auditPage
      .locator("details[open]")
      .getByText("Correlação · " + id, { exact: true }),
  ).toBeVisible();
  await auditPage.screenshot({
    path: "../../.local/audit.png",
    fullPage: true,
  });
  await auditPage.close();
});
