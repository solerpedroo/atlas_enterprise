import { useLocations } from "./Network";
import { StockActions } from "./StockActions";
import { useStockStream } from "./useStockStream";
import { Counts } from "./Counts";
import { lazy, Suspense, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Boxes,
  ChevronRight,
  ChevronLeft,
  RefreshCw,
  History,
} from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
import type { Membership } from "./Jobs";
const Warehouse = lazy(() => import("./Warehouse"));
type Model = components["schemas"];
type Balance = Required<Model["Balance"]>;
type Site = Required<Model["Site"]>;
type Movement = Required<Model["Movement"]>;
type Reservation = Required<Model["Allocation"]>;
const kinds: Record<string, string> = {
  RECEIVE: "Entrada",
  SUPPLIER_RETURN: "Devolução ao fornecedor",
  BLOCK: "Bloqueio",
  UNBLOCK: "Desbloqueio",
  TRANSFER_OUT: "Saída para transferência",
  TRANSFER_IN: "Chegada de transferência",
  RESERVE: "Reserva",
  RELEASE: "Liberação",
  ADJUST: "Ajuste",
  CONSUME: "Consumo",
  SCRAP: "Descarte",
  RETURN: "Devolução",
  SHIP: "Expedição",
  PRODUCE: "Produção",
};
const stamp = (s: string) =>
  new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
function Pager({
  page,
  setPage,
  count,
}: {
  page: number;
  setPage: (page: number) => void;
  count: number;
}) {
  return (
    <footer>
      <button
        aria-label="Página anterior"
        disabled={page === 0}
        onClick={() => setPage(page - 1)}
      >
        <ChevronLeft />
      </button>
      Página {page + 1}
      <button
        aria-label="Próxima página"
        disabled={count < 50}
        onClick={() => setPage(page + 1)}
      >
        <ChevronRight />
      </button>
    </footer>
  );
}
export function Inventory({ member }: { member: Membership }) {
  const [warehouse, showWarehouse] = useState(false);
  const [choice, choose] = useState("");
  const tenant = member.tenantId;
  const sites = useLocations(tenant);
  const site =
    sites.data?.find((s) => s.id === choice) ??
    sites.data?.find((s) => s.code === "FAB-01") ??
    sites.data?.[0];
  if (sites.isPending) return <p role="status">Consultando unidades…</p>;
  if (sites.isError)
    return (
      <>
        <p role="alert">{sites.error.message}</p>
        <button onClick={() => void sites.refetch()}>Tentar novamente</button>
      </>
    );
  if (!site) return <p>Nenhuma unidade autorizada.</p>;
  return (
    <>
      <div className="heading">
        <div>
          <p className="eyebrow">Armazém / Inventário</p>
          <h1>
            {warehouse && ["FACTORY", "DC"].includes(site.kind)
              ? "Endereçamento"
              : "Posição de estoque"}
          </h1>
        </div>
        <label>
          Unidade de estoque
          <select value={site.id} onChange={(e) => choose(e.target.value)}>
            {sites.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {["FACTORY", "DC"].includes(site.kind) && (
        <div className="flex gap-2 flex-wrap my-5">
          <button
            aria-pressed={!warehouse}
            onClick={() => showWarehouse(false)}
          >
            Saldos e movimentos
          </button>
          <button aria-pressed={warehouse} onClick={() => showWarehouse(true)}>
            Planta do armazém
          </button>
        </div>
      )}
      {warehouse && ["FACTORY", "DC"].includes(site.kind) ? (
        <Suspense fallback={<p>Carregando planta…</p>}>
          <Warehouse key={site.id} site={site} member={member} />
        </Suspense>
      ) : (
        <Positions
          key={site.id}
          member={member}
          site={site}
          sites={sites.data}
        />
      )}
    </>
  );
}
function Positions({
  member,
  site,
  sites,
}: {
  member: Membership;
  site: Site;
  sites: Site[];
}) {
  const tenant = member.tenantId;
  const [page, setPage] = useState(0);
  const [filters, filter] = useState({
    sku: "",
    lot: "",
    fromDate: "",
    toDate: "",
  });
  const [id, select] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [tab, setTab] = useState("moves");
  const [detailPage, detail] = useState(0);
  const client = useQueryClient();
  const prefix = ["stock", tenant, site.id];
  const streamStatus = useStockStream(tenant, site.id);
  const params = "?siteId=" + site.id;
  const stockSearch = new URLSearchParams({
    sku: filters.sku,
    lot: filters.lot,
  }).toString();
  const dates = new URLSearchParams();
  if (filters.fromDate) dates.set("fromDate", filters.fromDate);
  if (filters.toDate) dates.set("toDate", filters.toDate);
  const balances = useQuery({
    queryKey: [...prefix, "balances", page, stockSearch],
    queryFn: () =>
      api<Balance[]>(
        "inventory/balances" + params + "&" + stockSearch + "&page=" + page,
        tenant,
      ),
  });
  const selected =
    balances.data?.find((b) => b.id === id) ?? balances.data?.[0];
  const history = useQuery({
    queryKey: [
      ...prefix,
      "history",
      selected?.id,
      detailPage,
      dates.toString(),
    ],
    queryFn: () =>
      api<Movement[]>(
        "inventory/movements" +
          params +
          "&" +
          dates.toString() +
          "&stockId=" +
          selected?.id +
          "&page=" +
          detailPage,
        tenant,
      ),
    enabled: !!selected && tab === "moves",
  });
  const active = useQuery({
    queryKey: [...prefix, "active", detailPage],
    queryFn: () =>
      api<Reservation[]>(
        "reservations" + params + "&page=" + detailPage,
        tenant,
      ),
    enabled: tab === "active",
  });
  const pending = useRef({ signature: "", key: "" });
  function refresh() {
    return client.invalidateQueries({ queryKey: prefix });
  }
  const command = useMutation({
    mutationFn: async (reservation?: string) => {
      const path = reservation
        ? "reservations/" + reservation + "/release"
        : "reservations";
      const body = reservation
        ? { siteId: site.id, reason: "Liberação manual confirmada" }
        : {
            siteId: site.id,
            productId: selected?.productId,
            quantity: Number(quantity),
            minutes: 60,
          };
      const signature = path + JSON.stringify(body);
      if (pending.current.signature !== signature)
        pending.current = { signature, key: crypto.randomUUID() };
      const result = await api<{ id: string }>(
        path,
        tenant,
        body,
        pending.current.key,
      );
      pending.current.signature = "";
      return { id: result.id, released: !!reservation };
    },
    onSuccess: async () => {
      detail(0);
      await refresh();
    },
    onError: () => refresh(),
  });
  const canWrite = ["ADMIN", "WAREHOUSE"].includes(member.role) && site.active;
  const records = tab === "moves" ? history : active;
  function pick(stockId: string) {
    select(stockId);
    setTab("moves");
    detail(0);
    command.reset();
  }
  return (
    <>
      <StockActions
        tenant={tenant}
        site={site}
        sites={sites}
        stock={selected}
        canWrite={canWrite}
        inspectSku={(sku) => {
          filter({ sku, lot: "", fromDate: "", toDate: "" });
          setPage(0);
          pick("");
        }}
      />
      <form
        key={JSON.stringify(filters)}
        className="stock-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const f = new FormData(event.currentTarget);
          const fromDate = String(f.get("fromDate")),
            toDate = String(f.get("toDate"));
          const end = event.currentTarget.elements.namedItem(
            "toDate",
          ) as HTMLInputElement;
          end.setCustomValidity(
            fromDate && toDate && fromDate > toDate
              ? "Escolha uma data posterior ou igual ao início."
              : "",
          );
          if (!event.currentTarget.reportValidity()) return;
          filter({
            sku: String(f.get("sku")).trim(),
            lot: String(f.get("lot")).trim(),
            fromDate,
            toDate,
          });
          setPage(0);
          pick("");
        }}
      >
        <label>
          Prefixo do SKU
          <input name="sku" maxLength={40} defaultValue={filters.sku} />
        </label>
        <label>
          Prefixo do lote
          <input name="lot" maxLength={64} defaultValue={filters.lot} />
        </label>
        <label>
          Movimentos desde
          <input
            type="date"
            name="fromDate"
            defaultValue={filters.fromDate}
            onChange={(e) => {
              const end = e.currentTarget.form?.elements.namedItem(
                "toDate",
              ) as HTMLInputElement;
              end.setCustomValidity("");
            }}
          />
        </label>
        <label>
          Até a data
          <input
            type="date"
            name="toDate"
            defaultValue={filters.toDate}
            onChange={(e) => e.currentTarget.setCustomValidity("")}
          />
        </label>
        <button type="submit">Filtrar</button>
        <button
          type="reset"
          onClick={() => {
            filter({ sku: "", lot: "", fromDate: "", toDate: "" });
            setPage(0);
            pick("");
          }}
        >
          Limpar filtros
        </button>
      </form>
      <div className="stock">
        <section>
          <header>
            <h2>Saldos por lote</h2>
            <small>{streamStatus}</small>
            <button onClick={() => void refresh()}>
              <RefreshCw />
              Atualizar
            </button>
          </header>
          {balances.isPending ? (
            <p>Consultando saldos…</p>
          ) : balances.isError ? (
            <p role="alert">{balances.error.message}</p>
          ) : !balances.data.length ? (
            <p className="empty">Nenhum saldo nesta página.</p>
          ) : (
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    {[
                      "Produto",
                      "Lote",
                      "Físico",
                      "Reservado",
                      "Bloqueado",
                      "Disponível",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {balances.data.map((b) => (
                    <tr
                      key={b.id}
                      className={b.id === selected?.id ? "selected" : ""}
                    >
                      <td>
                        <button className="link" onClick={() => pick(b.id)}>
                          {b.sku}
                        </button>
                        <small>{b.name}</small>
                      </td>
                      <td>
                        {b.lot}
                        <small>{b.location}</small>
                      </td>
                      <td>
                        {b.physical} {b.uom}
                      </td>
                      <td>{b.reserved}</td>
                      <td>{b.blocked}</td>
                      <td>
                        <b>{b.available}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager
            page={page}
            setPage={(p) => {
              setPage(p);
              pick("");
            }}
            count={balances.data?.length ?? 0}
          />
        </section>
        {selected && (
          <section>
            <header>
              <h2>
                {selected.sku} · {selected.lot}
              </h2>
              <Boxes />
            </header>
            <div className="detail">
              <small>Disponível no lote</small>
              <h1>
                {selected.available} {selected.uom}
              </h1>
              <p>
                Validade{" "}
                {selected.expiresOn
                  ? selected.expiresOn.split("-").reverse().join("/")
                  : "não informada"}
              </p>
              {canWrite && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    command.mutate(undefined);
                  }}
                >
                  <label>
                    Quantidade a reservar
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      required
                    />
                  </label>
                  <p>
                    A reserva vale por 60 minutos. O sistema usa primeiro os
                    lotes deste SKU com validade mais próxima na unidade.
                  </p>
                  <button className="primary" disabled={command.isPending}>
                    Reservar {selected.sku}
                  </button>
                </form>
              )}
              {command.error && <p role="alert">{command.error.message}</p>}
              {command.data && (
                <p role="status">
                  Reserva {command.data.released ? "liberada" : "confirmada"} ·{" "}
                  {command.data.id.slice(0, 8)}
                </p>
              )}
            </div>
          </section>
        )}
      </div>
      {selected && (
        <>
          <Counts
            key={selected.id}
            member={member}
            siteId={site.id}
            balance={selected}
          />
          <section className="recent">
            <header>
              <div className="flex gap-2 flex-wrap">
                <button
                  aria-pressed={tab === "moves"}
                  onClick={() => {
                    setTab("moves");
                    detail(0);
                  }}
                >
                  <History />
                  Movimentos do lote
                </button>
                <button
                  aria-pressed={tab === "active"}
                  onClick={() => {
                    setTab("active");
                    detail(0);
                  }}
                >
                  Reservas da unidade
                </button>
              </div>
              <small>
                {tab === "moves" ? site.zone : "Horário de Brasília"}
              </small>
            </header>
            {records.isPending ? (
              <p>Consultando registros…</p>
            ) : records.isError ? (
              <p role="alert">{records.error.message}</p>
            ) : !records.data.length ? (
              <p className="empty">Nenhum registro nesta página.</p>
            ) : (
              <div className="overflow-x-auto">
                {tab === "moves" ? (
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Data",
                          "Movimento",
                          "Motivo",
                          "Δ físico",
                          "Δ reservado",
                          "Δ bloqueado",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {history.data?.map((m) => (
                        <tr key={m.id}>
                          <td>
                            {new Date(m.occurredAt).toLocaleString("pt-BR", {
                              timeZone: site.zone,
                            })}
                          </td>
                          <td>{kinds[m.kind] ?? m.kind}</td>
                          <td>
                            <details>
                              <summary className="cursor-pointer">
                                {m.reason}
                              </summary>
                              <small>
                                Movimento · {m.id}
                                <br />
                                Referência · {m.reference}
                              </small>
                              {canWrite && m.kind === "CONSUME" && (
                                <ReturnForm
                                  key={m.id}
                                  movement={m}
                                  stock={selected}
                                  tenant={tenant}
                                  siteId={site.id}
                                />
                              )}
                            </details>
                          </td>
                          <td>{m.physicalDelta}</td>
                          <td>{m.reservedDelta}</td>
                          <td>{m.blockedDelta}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Reserva</th>
                        <th>Produto</th>
                        <th>Quantidade</th>
                        <th>Expira em</th>
                        <th>Ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {active.data?.map((r) => (
                        <tr key={r.id}>
                          <td>{r.id.slice(0, 8)}</td>
                          <td>
                            {balances.data?.find(
                              (b) => b.productId === r.productId,
                            )?.sku ?? r.productId}
                          </td>
                          <td>{r.quantity}</td>
                          <td>{stamp(r.expiresAt)}</td>
                          <td>
                            {r.orderLineId ? (
                              "Vinculada a pedido"
                            ) : canWrite ? (
                              <button
                                disabled={command.isPending}
                                onClick={() => {
                                  if (
                                    confirm(
                                      "Liberar a reserva e devolver a quantidade ao saldo disponível?",
                                    )
                                  )
                                    command.mutate(r.id);
                                }}
                              >
                                Liberar
                              </button>
                            ) : (
                              "Somente leitura"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
            <Pager
              page={detailPage}
              setPage={detail}
              count={records.data?.length ?? 0}
            />
          </section>
        </>
      )}
    </>
  );
}

function ReturnForm({
  movement,
  stock,
  tenant,
  siteId,
}: {
  movement: Movement;
  stock: Balance;
  tenant: string;
  siteId: string;
}) {
  const client = useQueryClient();
  const key = useRef({ signature: "", id: "" });
  const mutation = useMutation({
    mutationFn: async (data: object) => {
      const signature = JSON.stringify(data);
      if (key.current.signature !== signature)
        key.current = { signature, id: crypto.randomUUID() };
      return api<{ id: string }>(
        "inventory/issues/" + movement.id + "/returns",
        tenant,
        data,
        key.current.id,
      );
    },
    onSuccess: () => {
      key.current.signature = "";
    },
    onSettled: () =>
      client.invalidateQueries({ queryKey: ["stock", tenant, siteId] }),
  });
  return (
    <>
      <form
        className="flex flex-wrap items-end"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          if (confirm("Devolver o material consumido para quarentena?"))
            mutation.mutate({
              stockId: stock.id,
              version: stock.version,
              siteId,
              quantity: Number(f.get("quantity")),
              reason: String(f.get("reason")).trim(),
            });
        }}
      >
        <label>
          Quantidade devolvida
          <input
            required
            type="number"
            name="quantity"
            min={1}
            max={-movement.physicalDelta}
          />
        </label>
        <label>
          Motivo da devolução
          <input name="reason" maxLength={200} required pattern=".*\S.*" />
        </label>
        <button disabled={mutation.isPending}>Devolver à quarentena</button>
      </form>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      {mutation.data && (
        <p role="status">
          Devolução registrada · {mutation.data.id.slice(0, 8)}
        </p>
      )}
    </>
  );
}
