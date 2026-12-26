import { OperationalState } from "./OperationalState";
import { QueryState } from "./QueryState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { Membership } from "./Jobs";

type FinTariffView = {
  id: string;
  scopeKind: string;
  code: string;
  version: number;
  unitCents: number;
  currency: string;
  effectiveAt: string;
  reason: string;
};

type FinEntryView = {
  id: string;
  category: string;
  nature: string;
  refKind: string;
  refId: string;
  quantity: number;
  tariffVersion: number;
  unitCents: number;
  amountCents: number;
  internalTransfer: boolean;
  note: string;
  occurredAt: string;
};

type FinCloseView = {
  id: string;
  scopeKind: string;
  scopeRef: string;
  state: string;
  plannedCents: number;
  actualCents: number;
  varianceCents: number;
  entryCount: number;
  closedAt: string;
  reopenReason: string | null;
  reason: string;
};

type FinSummaryView = {
  totalPlannedCents: number;
  totalActualCents: number;
  varianceCents: number;
  portActualChargesCents: number;
  simulatedLatestCostCents: number;
  byCategory: Array<{
    category: string;
    plannedCents: number;
    actualCents: number;
  }>;
  landedCostPolicy: string;
};

const brl = (cents: number) =>
  `R$ ${(cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const terms: Record<string, string> = {
  PURCHASE: "Compra",
  PRODUCTION: "Produção",
  STORAGE: "Armazenagem",
  TRANSPORT: "Transporte",
  HANDLING: "Movimentação",
  WAITING: "Espera",
  SCRAP: "Refugo",
  ADJUSTMENT: "Ajuste",
  ACTUAL: "Realizado",
  PLANNED: "Planejado",
  ORDER: "Pedido",
  TRIP: "Viagem",
  PERIOD: "Período",
};
function term(code: string) {
  return Object.hasOwn(terms, code) ? (terms[code] ?? code) : code;
}

function CategoryChart({ rows }: { rows: FinSummaryView["byCategory"] }) {
  const [sort, setSort] = useState("actual");
  if (!rows.length) return null;
  const amounts = rows.flatMap((r) => [r.plannedCents, r.actualCents]);
  const low = Math.min(0, ...amounts),
    high = Math.max(0, ...amounts);
  const pct = (n: number) => (100 * n) / (high - low || 1) + "%";
  const ordered = [...rows].sort((a, b) =>
    sort === "category"
      ? term(a.category).localeCompare(term(b.category), "pt-BR")
      : sort === "variance"
        ? Math.abs(b.actualCents - b.plannedCents) -
          Math.abs(a.actualCents - a.plannedCents)
        : b.actualCents - a.actualCents,
  );
  return (
    <section className="card cost-summary" aria-label="Custos por categoria">
      <div className="report-tools">
        <h2>Custos por categoria</h2>
        <label>
          Ordenar por
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="actual">Maior realizado</option>
            <option value="variance">Maior desvio absoluto</option>
            <option value="category">Categoria</option>
          </select>
        </label>
      </div>
      <div className="cost-key">
        <span>Planejado</span>
        <span>Realizado</span>
      </div>
      <ul>
        {ordered.map((r) => (
          <li key={r.category}>
            <strong>{term(r.category)}</strong>
            <div className="cost-bars" aria-hidden="true">
              <i style={{ left: pct(-low) }} />
              {[r.plannedCents, r.actualCents].map((amount, index) => (
                <div
                  key={index}
                  style={{
                    marginLeft: pct(Math.min(0, amount) - low),
                    width: pct(Math.abs(amount)),
                  }}
                />
              ))}
            </div>
            <span className="cost-pair">
              <span>
                <span className="sr-only">Planejado </span>
                {brl(r.plannedCents)}
              </span>
              <span>
                <span className="sr-only">Realizado </span>
                {brl(r.actualCents)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Finance({ member }: { member: Membership }) {
  const qc = useQueryClient();
  const canWrite = ["ADMIN", "PLANNER", "BUYER"].includes(member.role);
  const [category, setCategory] = useState("PURCHASE");
  const [nature, setNature] = useState("ACTUAL");
  const [refKind, setRefKind] = useState("ORDER");
  const [refId, setRefId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitCents, setUnitCents] = useState("");
  const [note, setNote] = useState("");
  const [closeReason, setCloseReason] = useState("");
  const [notice, setNotice] = useState("");

  const summary = useQuery({
    queryKey: ["fin-summary", member.tenantId],
    queryFn: () => api<FinSummaryView>("finance/summary", member.tenantId),
  });
  const tariffs = useQuery({
    queryKey: ["fin-tariffs", member.tenantId],
    queryFn: () => api<FinTariffView[]>("finance/tariffs", member.tenantId),
  });
  const entries = useQuery({
    queryKey: ["fin-entries", member.tenantId],
    queryFn: () => api<FinEntryView[]>("finance/entries", member.tenantId),
  });
  const closes = useQuery({
    queryKey: ["fin-closes", member.tenantId],
    queryFn: () => api<FinCloseView[]>("finance/closes", member.tenantId),
  });

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ["fin-summary", member.tenantId] });
    void qc.invalidateQueries({ queryKey: ["fin-entries", member.tenantId] });
    void qc.invalidateQueries({ queryKey: ["fin-closes", member.tenantId] });
  };

  const recordEntry = useMutation({
    mutationFn: () =>
      api<FinEntryView>(
        "finance/entries",
        member.tenantId,
        {
          category,
          nature,
          refKind,
          refId,
          siteId: null,
          productId: null,
          quantity: Number(quantity),
          tariffVersion: 1,
          unitCents: Number(unitCents),
          internalTransfer: false,
          note,
        },
        crypto.randomUUID(),
      ),
    onSuccess: (e) => {
      setNotice(
        `Lançamento ${term(e.category)} (${term(e.nature)}) registrado: ${brl(e.amountCents)}.`,
      );
      refreshAll();
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const closeScope = useMutation({
    mutationFn: () =>
      api<FinCloseView>(
        "finance/closes",
        member.tenantId,
        {
          scopeKind:
            refKind === "TRIP"
              ? "TRIP"
              : refKind === "PERIOD"
                ? "PERIOD"
                : "ORDER",
          scopeRef: refId,
          reason: closeReason,
        },
        crypto.randomUUID(),
      ),
    onSuccess: (c) => {
      setNotice(
        `Escopo ${c.scopeRef} fechado: Realizado ${brl(c.actualCents)} (${c.entryCount} lançamentos).`,
      );
      refreshAll();
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const reopenClose = useMutation({
    mutationFn: (id: string) =>
      api<FinCloseView>(
        `finance/closes/${id}/reopen`,
        member.tenantId,
        { reason: "Reabertura aprovada para ajuste gerencial" },
        crypto.randomUUID(),
      ),
    onSuccess: (c) => {
      setNotice(`Fechamento ${c.scopeRef} reaberto com aprovação.`);
      refreshAll();
    },
    onError: (e: Error) => setNotice(e.message),
  });

  return (
    <section className="report">
      <header>
        <p className="eyebrow">Gestão financeira</p>
        <h1>Reconciliação Financeira &amp; Custeio Gerencial</h1>
        {summary.data && (
          <details className="cost-policy">
            <summary>Como os custos são calculados</summary>
            <p>{summary.data.landedCostPolicy}</p>
          </details>
        )}
      </header>
      <QueryState queries={[summary, entries, tariffs, closes]} />

      {notice && (
        <p role="status" className="badge">
          {notice}
        </p>
      )}

      {summary.data && (
        <>
          <div className="grid">
            <div className="card">
              <strong>Planejado</strong>
              <p>{brl(summary.data.totalPlannedCents)}</p>
            </div>
            <div className="card">
              <strong>Realizado</strong>
              <p>{brl(summary.data.totalActualCents)}</p>
            </div>
            <div className="card">
              <strong>Realizado − planejado</strong>
              <p
                className={
                  summary.data.varianceCents > 0 ? "over-budget" : undefined
                }
              >
                {summary.data.varianceCents > 0 ? "+" : ""}
                {brl(summary.data.varianceCents)}
              </p>
              <small>
                {!summary.data.varianceCents
                  ? "Sem diferença"
                  : summary.data.varianceCents > 0
                    ? "Acima do planejado"
                    : "Abaixo do planejado"}
              </small>
            </div>
            <div className="card">
              <strong>Encargos portuários</strong>
              <p>{brl(summary.data.portActualChargesCents)}</p>
              <small>
                Simulação fora do total ·{" "}
                {brl(summary.data.simulatedLatestCostCents)}
              </small>
            </div>
          </div>
          <CategoryChart rows={summary.data.byCategory} />
        </>
      )}

      {canWrite && (
        <form
          className="card finance-form"
          onSubmit={(e) => {
            e.preventDefault();
            recordEntry.mutate();
          }}
        >
          <h2>Registrar custo gerencial</h2>
          <div className="grid">
            <label>
              Categoria
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="PURCHASE">{term("PURCHASE")}</option>
                <option value="PRODUCTION">{term("PRODUCTION")}</option>
                <option value="STORAGE">{term("STORAGE")}</option>
                <option value="TRANSPORT">{term("TRANSPORT")}</option>
                <option value="HANDLING">{term("HANDLING")}</option>
                <option value="WAITING">{term("WAITING")}</option>
                <option value="SCRAP">{term("SCRAP")}</option>
                <option value="ADJUSTMENT">{term("ADJUSTMENT")}</option>
              </select>
            </label>
            <label>
              Natureza
              <select
                value={nature}
                onChange={(e) => setNature(e.target.value)}
              >
                <option value="ACTUAL">{term("ACTUAL")}</option>
                <option value="PLANNED">{term("PLANNED")}</option>
              </select>
            </label>
            <label>
              Escopo
              <select
                value={refKind}
                onChange={(e) => setRefKind(e.target.value)}
              >
                <option value="ORDER">{term("ORDER")}</option>
                <option value="TRIP">{term("TRIP")}</option>
                <option value="PERIOD">{term("PERIOD")}</option>
              </select>
            </label>
            <label>
              Referência
              <input
                type="text"
                required
                maxLength={80}
                placeholder="Identificador do escopo"
                value={refId}
                onChange={(e) => setRefId(e.target.value)}
              />
            </label>
            <label>
              Quantidade
              <input
                type="number"
                min={1}
                required
                max={1000000}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </label>
            <label>
              Valor unitário (centavos)
              <input
                type="number"
                required
                placeholder="Em centavos"
                min={category === "ADJUSTMENT" ? -1000000000 : 0}
                max={1000000000}
                value={unitCents}
                onChange={(e) => setUnitCents(e.target.value)}
              />
            </label>
            <label>
              Observação
              <input
                type="text"
                required
                maxLength={200}
                placeholder="Descreva o lançamento"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>
          <div className="entry-submit">
            <output>
              Valor do lançamento{" "}
              <strong>
                {quantity && unitCents
                  ? brl(Number(quantity) * Number(unitCents))
                  : "—"}
              </strong>
            </output>
            <button
              className="primary"
              type="submit"
              disabled={recordEntry.isPending}
            >
              Lançar custo
            </button>
          </div>
          <div className="scope-close">
            <label>
              Motivo do fechamento
              <input
                type="text"
                placeholder="Justifique o fechamento do escopo"
                value={closeReason}
                onChange={(e) => setCloseReason(e.target.value)}
              />
            </label>
            <button
              type="button"
              disabled={
                closeScope.isPending || !refId.trim() || !closeReason.trim()
              }
              onClick={() => closeScope.mutate()}
            >
              Fechar escopo {refId}
            </button>
          </div>
        </form>
      )}

      <div className="card">
        <h2>Fechamentos gerenciais</h2>
        {!closes.data?.length ? (
          <p>Nenhum fechamento registrado.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Escopo</th>
                <th>Estado</th>
                <th>Planejado</th>
                <th>Realizado</th>
                <th>Variação</th>
                <th>Lançamentos</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {closes.data.map((c) => (
                <tr key={c.id}>
                  <td>
                    {term(c.scopeKind)} · {c.scopeRef}
                  </td>
                  <td>
                    <OperationalState code={c.state} />
                  </td>
                  <td>{brl(c.plannedCents)}</td>
                  <td>{brl(c.actualCents)}</td>
                  <td>{brl(c.varianceCents)}</td>
                  <td>{c.entryCount}</td>
                  <td>
                    {canWrite && c.state === "CLOSED" && (
                      <button onClick={() => reopenClose.mutate(c.id)}>
                        Reabrir (requer outro aprovador)
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Lançamentos recentes ({entries.data?.length ?? 0})</h2>
        {entries.data && entries.data.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Categoria</th>
                <th>Natureza</th>
                <th>Escopo</th>
                <th>Qtd</th>
                <th>Unitário</th>
                <th>Total</th>
                <th>Observação</th>
              </tr>
            </thead>
            <tbody>
              {entries.data.slice(0, 30).map((e) => (
                <tr key={e.id}>
                  <td>{term(e.category)}</td>
                  <td>{term(e.nature)}</td>
                  <td>
                    {term(e.refKind)}:{e.refId}
                  </td>
                  <td>{e.quantity}</td>
                  <td>{brl(e.unitCents)}</td>
                  <td>{brl(e.amountCents)}</td>
                  <td>{e.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Tarifas gerenciais versionadas</h2>
        {tariffs.data && tariffs.data.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Escopo</th>
                <th>Código</th>
                <th>Versão</th>
                <th>Unitário</th>
                <th>Motivo</th>
              </tr>
            </thead>
            <tbody>
              {tariffs.data.map((t) => (
                <tr key={t.id}>
                  <td>{term(t.scopeKind)}</td>
                  <td>{t.code}</td>
                  <td>v{t.version}</td>
                  <td>{brl(t.unitCents)}</td>
                  <td>{t.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
