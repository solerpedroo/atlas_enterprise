import type { components } from "../src/schema";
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
  async function sites() {
    const list: Required<components["schemas"]["Site"]>[] = [];
    for (let page = 0; ; page++) {
      const result = await get("sites?page=" + page);
      expect(result.status()).toBe(200);
      const rows = await result.json();
      list.push(...rows);
      if (rows.length < 50) return list;
    }
  }
  return { get, post, create, sites };
}
