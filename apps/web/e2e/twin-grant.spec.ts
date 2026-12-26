import { test, expect } from "@playwright/test";
import { login } from "./login";
import { client } from "./client";
import type { components } from "../src/schema";

type Account = Required<components["schemas"]["Account"]>;

test("G3D-01 | revogar a unidade encerra o SSE aberto e limpa a projeção", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(60000);
  const admin = client(request, await login(page));
  const operator = await browser.newPage();
  const account = async () => {
    const res = await admin.get("permissions");
    expect(res.status()).toBe(200);
    return ((await res.json()) as Account[]).find(
      (row) => row.displayName === "multi.demo",
    )!;
  };
  const before = await account();
  const target = (await admin.sites()).find((s) => s.code === "FAB-01")!;
  const endpoint = "permissions/" + before.subject;
  const setSites = (sites: string[], version: number) =>
    admin.create(endpoint, {
      role: before.role,
      enabled: before.enabled,
      version,
      sites,
      reason: "Teste de escopo do gêmeo em laboratório",
    });
  expect(before.role).toBe("AUDITOR");
  expect(before.enabled).toBe(true);
  expect(before.sites).toEqual([]);
  let revision = before.version;
  const stop = new AbortController();
  try {
    await setSites([target.id], revision);
    revision++;
    const headers = await login(operator, "multi.demo");
    const api = client(request, headers);
    const path = "twin/scenes/" + target.id;
    await operator
      .getByRole("button", { name: "Gêmeo 3D", exact: true })
      .click();
    const inspector = operator.getByTestId("inspector-entity-id");
    await expect(inspector).toBeVisible();
    await expect(operator.getByTestId("twin-freshness")).toHaveText("LIVE");
    const id = (await inspector.innerText()).trim();
    expect(id.length).toBeGreaterThan(8);
    const url = new URL("/api/v1/" + path + "/stream", operator.url());
    expect(url.hostname).toBe("localhost");
    const stream = await fetch(url, {
      headers: { ...headers, Accept: "text/event-stream" },
      redirect: "error",
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(15000)]),
    });
    expect(stream.status).toBe(200);
    const reader = stream
      .body!.pipeThrough(new TextDecoderStream())
      .getReader();
    let body = "";
    while (!body.includes("event:snapshot")) {
      const chunk = await reader.read();
      expect(chunk.done).toBe(false);
      body += chunk.value;
    }
    await setSites([], revision);
    revision++;
    const revoked = [];
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      revoked.push(chunk.value);
    }
    expect(revoked.join("")).toContain("event:revoked");
    await expect(inspector).toHaveCount(0);
    await expect(operator.getByText(id, { exact: true })).toHaveCount(0);
    expect((await api.get(path + "/snapshot")).status()).toBe(404);
    expect((await api.get(path + "/stream")).status()).toBe(404);
    expect(await (await api.get("twin/sites")).json()).toEqual([]);
    const picker = operator.getByLabel("Unidade do gêmeo 3D");
    await expect(picker.locator("option")).toHaveCount(0, { timeout: 3500 });
    await expect(
      operator.getByText(/Nenhuma unidade disponível/),
    ).toBeVisible();
    const memberships = (await (
      await api.get("memberships")
    ).json()) as Required<components["schemas"]["Membership"]>[];
    const lab = memberships.find((m) => m.name === "Atlas Isolation Lab")!;
    const other = client(request, { ...headers, "X-Tenant-ID": lab.tenantId });
    const [siteB] = (await (await other.get("twin/sites")).json()) as {
      id: string;
    }[];
    expect(siteB!.id).not.toBe(target.id);
    expect((await other.get(path + "/snapshot")).status()).toBe(404);
    await operator
      .getByRole("button", { name: "Atlas Demo Industries" })
      .click();
    await operator.getByLabel("Empresa ativa").selectOption(lab.tenantId);
    await operator
      .getByRole("button", { name: "Gêmeo 3D", exact: true })
      .click();
    await expect(picker).toHaveValue(siteB!.id);
    await expect(operator.getByTestId("twin-freshness")).toHaveText("LIVE");
    await expect(operator.getByText(id, { exact: true })).toHaveCount(0);
    await operator.getByRole("button", { name: lab.name }).click();
    await operator
      .getByLabel("Empresa ativa")
      .selectOption(headers["X-Tenant-ID"]);
    await operator
      .getByRole("button", { name: "Gêmeo 3D", exact: true })
      .click();
    await expect(picker.locator("option")).toHaveCount(0);
    await expect(inspector).toHaveCount(0);
  } finally {
    stop.abort();
    await operator.close();
    const current = await account();
    if (current.sites.length && current.version === revision)
      await setSites(before.sites, current.version);
    expect((await account()).sites).toEqual(before.sites);
  }
});
