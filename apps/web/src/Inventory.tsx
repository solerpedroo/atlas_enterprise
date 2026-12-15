import { StockActions } from "./StockActions";
import { useStockStream } from "./useStockStream";
import { Counts } from "./Counts";
import { useRef, useState } from "react";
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
type Model = components["schemas"];
type Balance = Required<Model["Balance"]>;
type Site = Required<Model["Site"]>;
type Movement = Required<Model["Movement"]>;
type Reservation = Required<Model["Allocation"]>;
const kinds: Record<string, string> = {
  RECEIVE: "Entrada",
  BLOCK: "Bloqueio",
  UNBLOCK: "Desbloqueio",
  TRANSFER_OUT: "Saída para transferência",
  TRANSFER_IN: "Chegada de transferência",
  RESERVE: "Reserva",
  RELEASE: "Liberação",
  ADJUST: "Ajuste",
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
  const [choice, choose] = useState("");
  const tenant = member.tenantId;
  const sites = useQuery({
    queryKey: ["sites", tenant],
    queryFn: async () => {
      const all: Site[] = [];
      for (let page = 0; ; page++) {
        const next = await api<Site[]>("sites?page=" + page, tenant);
        all.push(...next);
        if (next.length < 50) return all;
      }
    },
  });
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
          <h1>Posição de estoque</h1>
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
      <Positions key={site.id} member={member} site={site} sites={sites.data} />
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
  const [id, select] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [tab, setTab] = useState("moves");
  const [detailPage, detail] = useState(0);
  const client = useQueryClient();
  const prefix = ["stock", tenant, site.id];
  const streamStatus = useStockStream(tenant, site.id);
  const params = "?siteId=" + site.id;
  const balances = useQuery({
    queryKey: [...prefix, "balances", page],
    queryFn: () =>
      api<Balance[]>("inventory/balances" + params + "&page=" + page, tenant),
  });
  const selected =
    balances.data?.find((b) => b.id === id) ?? balances.data?.[0];
  const history = useQuery({
    queryKey: [...prefix, "history", selected?.id, detailPage],
    queryFn: () =>
      api<Movement[]>(
        "inventory/movements" +
          params +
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
      />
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
              <small>Horário de Brasília</small>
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
                          <td>{stamp(m.occurredAt)}</td>
                          <td>{kinds[m.kind] ?? m.kind}</td>
                          <td>{m.reason}</td>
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
                            {canWrite ? (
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
