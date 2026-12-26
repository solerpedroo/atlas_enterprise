import { useRef, useState, lazy, Suspense } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Trash2, ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "./session";
import { useLocations } from "./Network";
import type { components } from "./schema";
import type { Membership } from "./Jobs";
const Demand = lazy(() => import("./Demand"));
type Model = components["schemas"];
type Summary = Required<Model["Summary"]>;
type Detail = {
  order: Summary;
  lines: Required<Model["Line"]>[];
  timeline: Required<Model["Event"]>[];
};
type Product = Required<Model["Product"]>;
type Partner = Required<Model["Partner"]>;
type Command = { path: string; body: object };
const states: Record<string, string> = {
  DRAFT: "Rascunho",
  CONFIRMED: "Confirmado",
  PARTIALLY_ALLOCATED: "Reserva parcial",
  ALLOCATED: "Reservado",
  FULFILLING: "Em atendimento",
  PARTIALLY_DELIVERED: "Entrega parcial",
  DELIVERED: "Entregue",
  CANCELLED: "Cancelado",
};
const actions: Record<string, string> = {
  OrderCreated: "Rascunho criado",
  OrderConfirmed: "Pedido confirmado",
  OrderAllocationRequested: "Reserva atualizada",
  OrderCancelled: "Pedido cancelado",
  OrderDispatched: "Pedido despachado",
  OrderPartiallyDelivered: "Entrega parcial registrada",
  OrderDelivered: "Entrega concluída",
};
const shortDate = (s: string) => s.split("-").reverse().join("/");
async function all<T>(collection: string, tenant: string) {
  const records: T[] = [];
  for (let index = 0; ; index++) {
    const batch = await api<T[]>(collection + "?page=" + index, tenant);
    records.push(...batch);
    if (batch.length < 50) return records;
  }
}

function Composer({
  tenant,
  submit,
  busy,
}: {
  tenant: string;
  submit: (v: Command) => void;
  busy: boolean;
}) {
  const [lines, set] = useState([0]);
  const serial = useRef(0);
  const [error, show] = useState("");
  const sites = useLocations(tenant);
  const products = useQuery({
    queryKey: ["catalog", tenant, "all-active"],
    queryFn: async () =>
      (await all<Product>("products", tenant)).filter((p) => p.active),
  });
  const customers = useQuery({
    queryKey: ["catalog", tenant, "destinations"],
    queryFn: async () =>
      (await all<Partner>("customers", tenant)).filter((c) => c.active),
  });
  const failed = [sites, products, customers].find((q) => q.isError);
  if (failed)
    return (
      <p role="alert">
        {failed.error?.message}
        <button onClick={() => void failed.refetch()}>Tentar novamente</button>
      </p>
    );
  if (!sites.data || !customers.data || !products.data)
    return <p>Consultando rede e produtos…</p>;
  const origins = sites.data.filter(
    (s) => s.active && ["DC", "FACTORY"].includes(s.kind),
  );
  if (!origins.length || !customers.data.length || !products.data.length)
    return <p>Cadastre uma fábrica ou CD, um cliente e um produto ativos.</p>;
  const options = products.data;
  return (
    <form
      className="edit"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const items = lines.map((i) => ({
          productId: String(f.get("sku" + i)),
          quantity: Number(f.get("qty" + i)),
        }));
        if (new Set(items.map((i) => i.productId)).size !== items.length) {
          show("Consolide as quantidades do mesmo SKU em uma linha.");
          return;
        }
        show("");
        submit({
          path: "orders",
          body: {
            customerId: String(f.get("customer")),
            siteId: String(f.get("site")),
            promisedOn: String(f.get("promised")),
            priority: Number(f.get("priority")),
            mode: String(f.get("mode")),
            terms: String(f.get("terms")).trim(),
            partial: f.has("partial"),
            lines: items,
          } satisfies Model["Draft"],
        });
      }}
    >
      <label>
        Cliente e destino
        <select required name="customer" defaultValue="">
          <option value="">Escolha o cliente</option>
          {customers.data.map((c) => (
            <option value={c.id} key={c.id}>
              {c.code} · {c.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Unidade de atendimento
        <select required name="site" defaultValue="">
          <option value="">Escolha a origem</option>
          {origins.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} · {s.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Data prometida
        <input required type="date" name="promised" />
      </label>
      <label>
        Prioridade
        <select name="priority" defaultValue="3">
          {[
            "1 · Crítica",
            "2 · Alta",
            "3 · Normal",
            "4 · Baixa",
            "5 · Flexível",
          ].map((t, i) => (
            <option key={t} value={i + 1}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label>
        Modalidade
        <select name="mode">
          <option value="DOMESTIC">Doméstica</option>
          <option value="EXPORT">Exportação</option>
        </select>
      </label>
      <label>
        Condições
        <input required name="terms" pattern=".*\S.*" maxLength={400} />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="partial" />
        Permitir atendimento parcial
      </label>
      <fieldset className="col-span-full">
        <legend>Itens do pedido</legend>
        {lines.map((i, n) => (
          <div key={i} className="flex flex-wrap items-end gap-3 mb-3">
            <label className="min-w-0 flex-1">
              Produto {n + 1}
              <select name={"sku" + i} required defaultValue="">
                <option value="">Selecione o SKU</option>
                {options.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name} ({p.uom})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Quantidade {n + 1}
              <input
                name={"qty" + i}
                type="number"
                min={1}
                max={1000000000}
                required
              />
            </label>
            {lines.length > 1 && (
              <button
                type="button"
                aria-label={"Excluir item " + (n + 1)}
                onClick={() => set(lines.filter((k) => i !== k))}
              >
                <Trash2 />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          disabled={lines.length >= 100}
          onClick={() => set([...lines, ++serial.current])}
        >
          <Plus />
          Adicionar item
        </button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        Salvar rascunho
      </button>
    </form>
  );
}

function Inspector({
  data,
  admin,
  portal,
  busy,
  submit,
}: {
  data: Detail;
  admin: boolean;
  portal: boolean;
  busy: boolean;
  submit: (v: Command) => void;
}) {
  const o = data.order;
  const actionable = ["CONFIRMED", "PARTIALLY_ALLOCATED"].includes(o.status);
  return (
    <section className="my-5">
      <header>
        <h2>
          {o.customer} · {states[o.status]}
        </h2>
        <small>Versão {o.version}</small>
      </header>
      <div className="detail">
        <small>Pedido · {o.id}</small>
        <h2>
          {o.origin} → {o.destination} ·{" "}
          {o.mode === "EXPORT" ? "Exportação" : "Doméstica"}
        </h2>
        <p>
          Promessa em {shortDate(o.promisedOn)} · Prioridade {o.priority} ·{" "}
          {o.partial ? "Aceita parciais" : "Atendimento integral"}
        </p>
        <p className="break-words">{o.terms}</p>
      </div>
      <div
        className="overflow-x-auto"
        role="region"
        aria-label="Itens do pedido"
        tabIndex={0}
      >
        <table className="order-items" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">
                SKU
              </th>
              <th role="columnheader" scope="col">
                Pedido
              </th>
              <th role="columnheader" scope="col">
                Reservado
              </th>
              <th role="columnheader" scope="col">
                Entregue
              </th>
              <th role="columnheader" scope="col">
                Pendente de reserva
              </th>
              {!portal && (
                <th role="columnheader" scope="col">
                  Saldo livre até a promessa
                </th>
              )}
              {!portal && (
                <th role="columnheader" scope="col">
                  Compras previstas até a promessa
                </th>
              )}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {data.lines.map((l) => (
              <tr role="row" key={l.id}>
                <td role="cell">
                  <strong>{l.sku}</strong>
                </td>
                <td role="cell">
                  {l.quantity} {l.uom}
                </td>
                <td role="cell">{l.allocated}</td>
                <td role="cell">
                  {l.delivered} de {l.quantity}
                </td>
                <td
                  role="cell"
                  className={l.backorder ? "text-[var(--bad)]" : ""}
                >
                  {l.backorder}
                </td>
                {!portal && <td role="cell">{l.available}</td>}
                {!portal && (
                  <td role="cell">
                    {l.planned}
                    {l.supplyRisk && (
                      <small className="block text-[var(--bad)]">
                        Risco de atraso no fornecimento
                      </small>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!portal && (
        <p>
          O saldo livre considera apenas lotes válidos até a data prometida.
          Entradas futuras não compõem a reserva.
        </p>
      )}
      {admin &&
        ["DRAFT", "CONFIRMED", "PARTIALLY_ALLOCATED", "ALLOCATED"].includes(
          o.status,
        ) && (
          <form
            className="flex flex-wrap items-end"
            onSubmit={(e) => {
              e.preventDefault();
              const intent = (
                e.nativeEvent as SubmitEvent
              ).submitter?.getAttribute("value");
              if (!intent) return;
              const reason = String(
                new FormData(e.currentTarget).get("reason"),
              ).trim();
              if (
                intent === "cancel" &&
                !confirm(
                  "Cancelar o pedido e liberar todas as reservas vinculadas?",
                )
              )
                return;
              submit({
                path: "orders/" + o.id + "/" + intent,
                body: { version: o.version, reason },
              });
            }}
          >
            <label>
              Motivo da operação
              <input name="reason" required maxLength={200} pattern=".*\S.*" />
            </label>
            {o.status === "DRAFT" && (
              <button disabled={busy} className="primary" value="confirm">
                Confirmar pedido
              </button>
            )}
            {actionable && (
              <button disabled={busy} className="primary" value="allocate">
                Tentar nova reserva
              </button>
            )}
            <button disabled={busy} value="cancel">
              Cancelar pedido
            </button>
          </form>
        )}
      <div className="detail">
        <h2>Histórico do pedido</h2>
        <ol className="mt-3 flex flex-wrap gap-6">
          {data.timeline.map((e) => (
            <li key={e.version}>
              <b>{actions[e.action] ?? e.action}</b>
              <br />
              <small>
                {new Date(e.occurredAt).toLocaleString("pt-BR", {
                  timeZone: "America/Sao_Paulo",
                })}{" "}
                · Brasília
              </small>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export default function Orders({ member }: { member: Membership }) {
  const tenant = member.tenantId;
  const admin = member.role === "ADMIN";
  const [planning, showPlanning] = useState(false);
  const canPlan = ["ADMIN", "PLANNER", "AUDITOR"].includes(member.role);
  const portal = member.role === "CUSTOMER";
  const [page, go] = useState(0);
  const [search, filter] = useState("");
  const [adding, add] = useState(false);
  const [choice, select] = useState("");
  const query = useQueryClient();
  const prior = useRef({ signature: "", key: "" });
  const list = useQuery({
    queryKey: ["orders", tenant, "list", page, search],
    queryFn: () =>
      api<Summary[]>(
        "orders?page=" +
          page +
          (search ? "&id=" + encodeURIComponent(search) : ""),
        tenant,
      ),
    refetchInterval: 30000,
  });
  const current = list.data?.find((o) => o.id === choice) ?? list.data?.[0];
  const detail = useQuery({
    queryKey: ["orders", tenant, "detail", current?.id],
    enabled: !!current && !adding,
    queryFn: () => api<Detail>("orders/" + current?.id, tenant),
    refetchInterval: 15000,
  });
  const save = useMutation({
    mutationFn: ({ path, body }: Command) => {
      const signature = path + JSON.stringify(body);
      if (prior.current.signature !== signature)
        prior.current = { signature, key: crypto.randomUUID() };
      return api<{ id: string }>(path, tenant, body, prior.current.key);
    },
    onSuccess: ({ id }, cmd) => {
      prior.current.signature = "";
      add(false);
      if (cmd.path === "orders") {
        go(0);
        filter("");
      }
      select(id);
    },
    onSettled: async () => {
      await Promise.all(
        ["orders", "stock", "catalog"].map((prefix) =>
          query.invalidateQueries({ queryKey: [prefix, tenant] }),
        ),
      );
    },
  });
  const failure = list.error ?? detail.error;
  if (planning && canPlan)
    return (
      <Suspense fallback={<p>Carregando demanda…</p>}>
        <Demand member={member} back={() => showPlanning(false)} />
      </Suspense>
    );
  return (
    <>
      <div className="heading">
        <div>
          <p className="eyebrow">
            {portal ? "Portal do cliente" : "Comercial / Demanda"}
          </p>
          <h1>{portal ? "Meus pedidos" : "Pedidos"}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPlan && !adding && (
            <button onClick={() => showPlanning(true)}>
              Demanda e previsão
            </button>
          )}
          {admin && (
            <button
              className="primary"
              disabled={save.isPending}
              onClick={() => {
                add(!adding);
                save.reset();
              }}
            >
              {adding ? "Fechar rascunho" : "Novo pedido"}
            </button>
          )}
        </div>
      </div>
      {save.error && <p role="alert">{save.error.message}</p>}
      {adding ? (
        <Composer submit={save.mutate} busy={save.isPending} tenant={tenant} />
      ) : (
        <>
          <form
            className="flex flex-wrap items-end"
            key={search}
            onSubmit={(e) => {
              e.preventDefault();
              filter(String(new FormData(e.currentTarget).get("id")).trim());
              select("");
              go(0);
              save.reset();
            }}
          >
            <label>
              ID do pedido
              <input
                name="id"
                defaultValue={search}
                pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"
              />
            </label>
            <button>
              <Search />
              Pesquisar
            </button>
            <button
              type="reset"
              onClick={() => {
                filter("");
                go(0);
                select("");
              }}
            >
              Limpar
            </button>
          </form>
          {failure ? (
            <p role="alert">
              {failure.message}
              <button
                onClick={() =>
                  void query.invalidateQueries({ queryKey: ["orders", tenant] })
                }
              >
                Tentar novamente
              </button>
            </p>
          ) : list.isPending ? (
            <p>Carregando pedidos…</p>
          ) : (
            <>
              <section>
                {!list.data?.length ? (
                  <p>Nenhum pedido nesta página.</p>
                ) : (
                  <div
                    className="overflow-x-auto"
                    role="region"
                    aria-label="Lista de pedidos"
                    tabIndex={0}
                  >
                    <table className="order-list" role="table">
                      <thead role="rowgroup">
                        <tr role="row">
                          {[
                            "Pedido",
                            "Cliente",
                            "Origem",
                            "Destino",
                            "Promessa",
                            "Situação",
                          ].map((t) => (
                            <th key={t} role="columnheader" scope="col">
                              {t}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody role="rowgroup">
                        {list.data.map((o) => (
                          <tr
                            role="row"
                            className={o.id === current?.id ? "selected" : ""}
                            key={o.id}
                          >
                            <td role="cell">
                              <button
                                disabled={save.isPending}
                                className="link"
                                aria-pressed={o.id === current?.id}
                                onClick={() => {
                                  select(o.id);
                                  save.reset();
                                }}
                              >
                                {o.id.slice(0, 8)}
                              </button>
                            </td>
                            <td role="cell">{o.customer}</td>
                            <td role="cell">{o.origin}</td>
                            <td role="cell">{o.destination}</td>
                            <td role="cell">{shortDate(o.promisedOn)}</td>
                            <td role="cell">
                              <span className={"order-status " + o.status}>
                                {states[o.status]}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <footer>
                  <button
                    aria-label="Página anterior"
                    disabled={!page}
                    onClick={() => go(page - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  Página {page + 1}
                  <button
                    aria-label="Próxima página"
                    disabled={list.data?.length !== 50}
                    onClick={() => go(page + 1)}
                  >
                    <ChevronRight />
                  </button>
                </footer>
              </section>
              {current &&
                (detail.data ? (
                  <Inspector
                    key={current.id + "-" + detail.data.order.version}
                    data={detail.data}
                    admin={admin}
                    portal={portal}
                    busy={save.isPending}
                    submit={save.mutate}
                  />
                ) : (
                  <p>Carregando detalhes…</p>
                ))}
            </>
          )}
        </>
      )}
    </>
  );
}
