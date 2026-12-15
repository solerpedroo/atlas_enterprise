import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
type Models = components["schemas"];
type Site = Required<Models["Site"]>;
type Stock = Required<Models["Balance"]>;
type Product = Required<Models["Product"]>;
type Incoming = Required<Models["Incoming"]>;
type Risk = Required<Models["Risk"]>;
const titles = {
  receive: "Receber lote",
  inspect: "Quarentena",
  issue: "Consumo e descarte",
  transfer: "Transferir",
  arrive: "Chegadas",
  risk: "Validade e segurança",
};
type Mode = keyof typeof titles;

export function StockActions({
  tenant,
  site,
  stock,
  sites,
  canWrite,
  inspectSku,
}: {
  tenant: string;
  site: Site;
  stock?: Stock;
  sites: Site[];
  canWrite: boolean;
  inspectSku: (sku: string) => void;
}) {
  const [mode, set] = useState<Mode>();
  const [message, show] = useState("");
  const [fixed, freeze] = useState<Stock>();
  const [page, go] = useState(0);
  const [selection, select] = useState("");
  const client = useQueryClient();
  const pending = useRef({ body: "", key: "" });
  const prefix = ["stock", tenant, site.id];
  const products = useQuery({
    queryKey: ["catalog", tenant, "all"],
    enabled: mode === "receive",
    queryFn: async () => {
      const list: Product[] = [];
      for (let i = 0; ; i++) {
        const items = await api<Product[]>("products?page=" + i, tenant);
        list.push(...items.filter((item) => item.active));
        if (items.length < 50) return list;
      }
    },
  });
  const inbound = useQuery({
    queryKey: [...prefix, "incoming", page],
    enabled: mode === "arrive",
    queryFn: () =>
      api<Incoming[]>(
        "inventory/incoming?siteId=" + site.id + "&page=" + page,
        tenant,
      ),
  });
  const risks = useQuery({
    queryKey: [...prefix, "risks", page],
    enabled: mode === "risk",
    queryFn: () =>
      api<Risk[]>(
        "inventory/risks?siteId=" + site.id + "&page=" + page,
        tenant,
      ),
  });
  const product = products.data?.find((p) => p.id === selection);
  const arriving = inbound.data?.find((r) => r.id === selection);
  const targets = sites.filter((s) => s.active && s.id !== site.id);
  function change(next?: Mode) {
    set(next);
    go(0);
    select("");
    freeze(stock);
    show("");
    save.reset();
  }
  const save = useMutation({
    mutationFn: async ({ url, data }: { url: string; data: object }) => {
      const signature = url + JSON.stringify(data);
      if (pending.current.body !== signature)
        pending.current = { body: signature, key: crypto.randomUUID() };
      const result = await api<{ id: string }>(
        "inventory/" + url,
        tenant,
        data,
        pending.current.key,
      );
      pending.current.body = "";
      return result.id;
    },
    onSuccess: async (id) => {
      show("Movimento registrado · " + id.slice(0, 8));
      set(undefined);
      await client.invalidateQueries({ queryKey: ["stock", tenant] });
    },
    onError: () => client.invalidateQueries({ queryKey: prefix }),
  });
  const info =
    mode === "receive"
      ? products
      : mode === "arrive"
        ? inbound
        : mode === "risk"
          ? risks
          : null;
  const requiresStock =
    mode === "inspect" || mode === "transfer" || mode === "issue";
  const stale =
    requiresStock &&
    (stock?.id !== fixed?.id || stock?.version !== fixed?.version);
  return (
    <>
      <div className="flex gap-2 my-5 flex-wrap">
        {(Object.keys(titles) as Mode[])
          .filter((m) => m === "risk" || canWrite)
          .map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              disabled={
                save.isPending ||
                ((m === "inspect" || m === "issue") && !stock) ||
                (m === "transfer" &&
                  (!targets.length || !stock || stock.available < 1))
              }
              onClick={() => change(mode === m ? undefined : m)}
            >
              {titles[m]}
            </button>
          ))}
      </div>
      {message && <p role="status">{message}</p>}
      {mode && (
        <section className="mb-5">
          <header>
            <h2>
              {titles[mode]} ·{" "}
              {requiresStock ? fixed?.sku + " / " + fixed?.lot : site.name}
            </h2>
            <button disabled={save.isPending} onClick={() => change()}>
              Fechar
            </button>
          </header>
          {info?.isPending ? (
            <p>Consultando dados…</p>
          ) : info?.isError ? (
            <p role="alert">
              {info.error.message}
              <button onClick={() => void info.refetch()}>
                Tentar novamente
              </button>
            </p>
          ) : info?.data?.length === 0 ? (
            <p>Nenhum registro nesta página.</p>
          ) : mode === "risk" ? (
            <div className="overflow-x-auto">
              <p className="px-5 py-3 text-sm">
                Consumo e expedição dos últimos 30 dias, incluindo hoje. A
                cobertura usa a média diária. Excesso acima da segurança e do
                consumo durante o prazo de reposição. Sem saídas, ambos ficam
                N/D. Selecione o SKU para consultar os lotes.
              </p>
              <table>
                <thead>
                  <tr>
                    {[
                      "Produto",
                      "Disponível",
                      "Segurança",
                      "Falta até a meta",
                      "Saídas em 30 dias",
                      "Cobertura",
                      "Excesso",
                      "Vencido",
                      "Vence em até 30 dias",
                      "Lote mais antigo",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {risks.data?.map((r) => (
                    <tr key={r.productId}>
                      <td>
                        <button
                          className="link"
                          onClick={() => {
                            inspectSku(r.sku);
                            change();
                          }}
                        >
                          {r.sku} ({r.uom})
                        </button>
                      </td>
                      <td>{r.available}</td>
                      <td>{r.safety}</td>
                      <td>{Math.max(0, r.safety - r.available)}</td>
                      <td>{r.usage30}</td>
                      <td>
                        {r.coverageDays == null
                          ? "N/D"
                          : r.coverageDays.toLocaleString("pt-BR") + " dias"}
                      </td>
                      <td>{r.excess ?? "N/D"}</td>
                      <td>{r.expired}</td>
                      <td>{r.expiring}</td>
                      <td>
                        {r.oldestDays == null ? "—" : r.oldestDays + " dias"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : stale ? (
            <p role="alert">
              A posição mudou. Reabra a operação para conferir o saldo
              atualizado.
            </p>
          ) : (
            <form
              key={mode}
              className="edit"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const common = {
                  siteId: site.id,
                  quantity: Number(form.get("quantity")),
                  reason: String(form.get("reason")).trim(),
                };
                if (!common.reason) return;
                if (mode === "receive" && product)
                  save.mutate({
                    url: "receipts",
                    data: {
                      ...common,
                      locationId: site.mainLocation,
                      productId: product.id,
                      lot: form.get("lot"),
                      expiresOn: form.get("expiresOn") || null,
                      quarantine: form.has("quarantine"),
                    },
                  });
                if (mode === "arrive" && arriving)
                  save.mutate({
                    url: "transfers/" + arriving.id + "/arrive",
                    data: common,
                  });
                if (
                  mode === "inspect" &&
                  fixed &&
                  confirm(
                    "Confirmar a alteração da quarentena do lote " +
                      fixed.lot +
                      "?",
                  )
                )
                  save.mutate({
                    url: "inspections",
                    data: {
                      ...common,
                      stockId: fixed.id,
                      version: fixed.version,
                      block: form.get("type") === "block",
                    },
                  });
                if (
                  mode === "issue" &&
                  fixed &&
                  confirm(
                    "Confirmar " +
                      (form.get("kind") === "SCRAP" ? "descarte" : "consumo") +
                      " de " +
                      common.quantity +
                      " " +
                      fixed.uom +
                      " do lote " +
                      fixed.lot +
                      "?",
                  )
                )
                  save.mutate({
                    url: "issues",
                    data: {
                      ...common,
                      stockId: fixed.id,
                      version: fixed.version,
                      kind: form.get("kind"),
                    },
                  });
                if (mode === "transfer" && fixed) {
                  const target = targets.find(
                    (t) => t.id === form.get("destination"),
                  );
                  if (
                    target &&
                    confirm(
                      "Retirar " +
                        common.quantity +
                        " " +
                        fixed.uom +
                        " do disponível e enviar para " +
                        target.name +
                        "?",
                    )
                  )
                    save.mutate({
                      url: "transfers",
                      data: {
                        ...common,
                        stockId: fixed.id,
                        version: fixed.version,
                        destinationSiteId: target.id,
                        destinationId: target.mainLocation,
                      },
                    });
                }
              }}
            >
              {mode === "receive" && (
                <>
                  <label>
                    Produto recebido
                    <select
                      value={selection}
                      required
                      onChange={(e) => select(e.target.value)}
                    >
                      <option value="">Selecione o SKU</option>
                      {products.data?.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} · {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Código do lote
                    <input
                      required
                      name="lot"
                      maxLength={64}
                      pattern="[A-Z0-9_\-]+"
                    />
                  </label>
                  <label>
                    Data de validade
                    <input
                      name="expiresOn"
                      type="date"
                      required={product?.perishable}
                    />
                  </label>
                  <label className="flex gap-2 items-center">
                    <input type="checkbox" name="quarantine" defaultChecked />
                    Em quarentena
                  </label>
                </>
              )}
              {mode === "arrive" && (
                <label>
                  Transferência pendente
                  <select
                    value={selection}
                    required
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="">Selecione a remessa</option>
                    {inbound.data?.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.sku} · {r.lot} · {r.remaining} {r.uom} pendentes
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {mode === "issue" && (
                <label>
                  Tipo de saída
                  <select required name="kind">
                    <option value="CONSUME">Consumo interno</option>
                    <option value="SCRAP">Descarte</option>
                  </select>
                </label>
              )}
              {mode === "inspect" && (
                <label>
                  Ação de qualidade
                  <select required name="type">
                    <option value="block">Bloquear</option>
                    <option value="unblock">Liberar da quarentena</option>
                  </select>
                </label>
              )}
              {mode === "transfer" && (
                <label>
                  Unidade de destino
                  <select name="destination" required>
                    <option value="">Selecione o destino</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code} · {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Quantidade do movimento
                <input
                  type="number"
                  name="quantity"
                  required
                  min={1}
                  step={1}
                  max={
                    mode === "transfer"
                      ? fixed?.available
                      : mode === "arrive"
                        ? arriving?.remaining
                        : undefined
                  }
                />
              </label>
              <label>
                Motivo do movimento
                <input
                  name="reason"
                  required
                  pattern=".*\S.*"
                  maxLength={200}
                />
              </label>
              <button className="primary" disabled={save.isPending}>
                Confirmar movimento
              </button>
            </form>
          )}
          {save.error && <p role="alert">{save.error.message}</p>}
          {(mode === "arrive" || mode === "risk") && (
            <footer>
              <button
                disabled={!page}
                onClick={() => {
                  go(page - 1);
                  select("");
                }}
              >
                Anterior
              </button>
              Página {page + 1}
              <button
                disabled={info?.data?.length !== 50}
                onClick={() => {
                  go(page + 1);
                  select("");
                }}
              >
                Próxima
              </button>
            </footer>
          )}
        </section>
      )}
    </>
  );
}
