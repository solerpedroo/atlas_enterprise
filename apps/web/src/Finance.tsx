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

export default function Finance({ member }: { member: Membership }) {
  const qc = useQueryClient();
  const canWrite = ["ADMIN", "PLANNER", "BUYER"].includes(member.role);
  const [category, setCategory] = useState("PURCHASE");
  const [nature, setNature] = useState("ACTUAL");
  const [refKind, setRefKind] = useState("ORDER");
  const [refId, setRefId] = useState("KIT-A-LOTE-01");
  const [quantity, setQuantity] = useState(20);
  const [unitCents, setUnitCents] = useState(2500);
  const [note, setNote] = useState("Custeio gerencial KIT-A");
  const [closeReason, setCloseReason] = useState(
    "Fechamento gerencial conciliado",
  );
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
          quantity,
          tariffVersion: 1,
          unitCents,
          internalTransfer: false,
          note,
        },
        crypto.randomUUID(),
      ),
    onSuccess: (e) => {
      setNotice(
        `Lançamento ${e.category} (${e.nature}) registrado: ${brl(e.amountCents)}.`,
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
        <p>{summary.data?.landedCostPolicy}</p>
      </header>
      <QueryState queries={[summary, entries, tariffs, closes]} />

      {notice && (
        <p role="status" className="badge">
          {notice}
        </p>
      )}

      {summary.data && (
        <div className="grid">
          <div className="card">
            <strong>Planejado</strong>
            <p>{brl(summary.data.totalPlannedCents)}</p>
          </div>
          <div className="card">
            <strong>Realizado (Lançamentos)</strong>
            <p>{brl(summary.data.totalActualCents)}</p>
          </div>
          <div className="card">
            <strong>Variação (Realizado − Planejado)</strong>
            <p>{brl(summary.data.varianceCents)}</p>
          </div>
          <div className="card">
            <strong>Encargos Portuários / Simulado</strong>
            <p>Porto: {brl(summary.data.portActualChargesCents)}</p>
            <small>
              Última simulação (não contabilizada):{" "}
              {brl(summary.data.simulatedLatestCostCents)}
            </small>
          </div>
        </div>
      )}

      {canWrite && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            recordEntry.mutate();
          }}
        >
          <h2>Registrar custo gerencial (BRL em centavos)</h2>
          <div className="grid">
            <label>
              Categoria
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="PURCHASE">PURCHASE</option>
                <option value="PRODUCTION">PRODUCTION</option>
                <option value="STORAGE">STORAGE</option>
                <option value="TRANSPORT">TRANSPORT</option>
                <option value="HANDLING">HANDLING</option>
                <option value="WAITING">WAITING</option>
                <option value="SCRAP">SCRAP</option>
                <option value="ADJUSTMENT">ADJUSTMENT</option>
              </select>
            </label>
            <label>
              Natureza
              <select
                value={nature}
                onChange={(e) => setNature(e.target.value)}
              >
                <option value="ACTUAL">ACTUAL (Realizado)</option>
                <option value="PLANNED">PLANNED (Planejado)</option>
              </select>
            </label>
            <label>
              Escopo
              <select
                value={refKind}
                onChange={(e) => setRefKind(e.target.value)}
              >
                <option value="ORDER">ORDER</option>
                <option value="TRIP">TRIP</option>
                <option value="PERIOD">PERIOD</option>
              </select>
            </label>
            <label>
              Referência
              <input
                type="text"
                required
                value={refId}
                onChange={(e) => setRefId(e.target.value)}
              />
            </label>
            <label>
              Quantidade
              <input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
              />
            </label>
            <label>
              Valor unitário (centavos)
              <input
                type="number"
                value={unitCents}
                onChange={(e) => setUnitCents(Number(e.target.value))}
              />
            </label>
            <label>
              Observação
              <input
                type="text"
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>
          <div className="flex gap-2 flex-wrap">
            <button
              className="primary"
              type="submit"
              disabled={recordEntry.isPending}
            >
              Lançar custo
            </button>
            <button
              type="button"
              disabled={closeScope.isPending}
              onClick={() => closeScope.mutate()}
            >
              Fechar escopo {refId}
            </button>
            <input
              type="text"
              aria-label="Motivo do fechamento"
              value={closeReason}
              onChange={(e) => setCloseReason(e.target.value)}
            />
          </div>
        </form>
      )}

      <div className="card">
        <h2>Fechamentos gerenciais (FIN-03)</h2>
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
                    {c.scopeKind} · {c.scopeRef}
                  </td>
                  <td>
                    <span className="badge">{c.state}</span>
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
                  <td>{e.category}</td>
                  <td>{e.nature}</td>
                  <td>
                    {e.refKind}:{e.refId}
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
        <h2>Tarifas gerenciais versionadas (FIN-01)</h2>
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
                  <td>{t.scopeKind}</td>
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
