import { api } from "./session";

export async function pages<T>(url: string, tenant: string) {
  const items: T[] = [];
  for (let page = 0; page <= 10000; page++) {
    const batch = await api<T[]>(
      url + (url.includes("?") ? "&" : "?") + "page=" + page,
      tenant,
    );
    items.push(...batch);
    if (batch.length < 50) return items;
  }
  throw Error("Limite de paginação excedido.");
}
