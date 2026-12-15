import { expect, type APIRequestContext } from "@playwright/test";
const endpoint = "/api/v1/";
export function client(
  request: APIRequestContext,
  headers: Record<string, string>,
) {
  const post = (
    path: string,
    data: object,
    key: string = crypto.randomUUID(),
  ) =>
    request.post(endpoint + path, {
      headers: { ...headers, "Idempotency-Key": key },
      data,
    });
  const get = (path: string) => request.get(endpoint + path, { headers });
  async function create(path: string, data: object, key?: string) {
    const result = await post(path, data, key);
    expect(result.status(), path + " " + (await result.text())).toBe(200);
    return (await result.json()).id as string;
  }
  return { get, post, create };
}
