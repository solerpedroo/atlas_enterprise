import { test, expect } from "@playwright/test";
import { login } from "./login";

test("G3D-01 | uma atualização por chave mesmo após duas requisições simultâneas", async ({
  page,
  request,
}) => {
  const headers = await login(page);
  const common = {
    name: "Teste de repetição",
    boundsM: { widthM: 25, depthM: 25, heightM: 8 },
    entities: [],
    zones: [],
    navGraph: { nodes: [], edges: [] },
    reason: "Teste de concorrência de laboratório",
  };
  const draft = await request.post("/api/v1/twin/layouts", {
    headers,
    data: {
      ...common,
      sceneType: "CUSTOM",
      layoutVersion: crypto.randomUUID(),
    },
  });
  expect(draft.status()).toBe(201);
  const { id } = (await draft.json()) as { id: string };
  const path = "/api/v1/twin/layouts/" + id;
  const key = crypto.randomUUID();
  const put = (name: string, revision = 1, commandKey = key) =>
    request.put(path, {
      headers: { ...headers, "Idempotency-Key": commandKey },
      data: { ...common, name, expectedRevision: revision },
    });
  const results = await Promise.all([put("Novo"), put("Novo")]);
  expect(results.map((r) => r.status())).toEqual([200, 200]);
  for (const result of results)
    expect(await result.json()).toMatchObject({
      id,
      revision: 2,
      name: "Novo",
    });
  expect((await put("Outro", 2)).status()).toBe(409);
  expect((await put("Outra edição", 2, crypto.randomUUID())).status()).toBe(
    200,
  );
  expect((await put("Novo")).status()).toBe(409);
  const latest = await request.get(path, { headers });
  expect(await latest.json()).toMatchObject({
    revision: 3,
    name: "Outra edição",
  });
});

test("G3D-01 | resposta do Core perdida ao criar e atualizar um rascunho", async ({
  page,
  request,
}) => {
  const headers = await login(page);
  await page.getByRole("button", { name: "Gêmeo 3D", exact: true }).click();
  await page.getByRole("tab", { name: "Scene Studio" }).click();
  const save = page.getByRole("button", { name: "Salvar Rascunho" });
  const feedback = page.getByTestId("studio-feedback");
  let id = "";
  for (const method of ["POST", "PUT"]) {
    const path = "/api/v1/twin/layouts" + (id ? "/" + id : "");
    const keys: (string | null)[] = [];
    await page.route("**" + path, async (route) => {
      if (route.request().method() !== method) return route.continue();
      keys.push(await route.request().headerValue("Idempotency-Key"));
      if (keys.length === 1) {
        // The real server commits. Only the return trip fails.
        const committed = await route.fetch();
        expect(committed.status()).toBe(method === "POST" ? 201 : 200);
        const record = (await committed.json()) as { id: string };
        if (!id) id = record.id;
        expect(record.id).toBe(id);
        await committed.dispose();
        return route.abort("failed");
      }
      return route.continue();
    });
    await save.click();
    await expect(feedback).toContainText("Salvamento sem confirmação");
    await save.click();
    await expect(feedback).toContainText(
      method === "POST" ? "Rascunho salvo" : "Rascunho atualizado",
    );
    expect(keys[0]).toBeTruthy();
    expect(keys).toEqual([keys[0], keys[0]]);
    const detail = await request.get("/api/v1/twin/layouts/" + id, { headers });
    expect(await detail.json()).toMatchObject({
      id,
      revision: method === "POST" ? 1 : 2,
    });
  }
});
