import { OperationalState } from "./OperationalState";
import { QueryState } from "./QueryState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { Membership } from "./Jobs";

type PlanScore = {
  unmetPriorityUnits: number;
  unmetUnits: number;
  lateDaysTotal: number;
  purchaseCostCents: number;
  productionCostCents: number;
  transportCostCents: number;
  latenessPenaltyCents: number;
  unmetPenaltyCents: number;
  totalOperationalCostCents: number;
  planChanges: number;
  fillRatePct: number;
};

type PlanAlternative = {
  name: string;
  status: string;
  passesExecuted: number;
  purchases: Array<{
    supplier: string;
    site: string;
    sku: string;
    quantity: number;
    orderDay: number;
    arrivalDay: number;
    costCents: number;
  }>;
  productions: Array<{
    site: string;
    sku: string;
    day: number;
    quantity: number;
    minutesUsed: number;
    costCents: number;
  }>;
  transfers: Array<{
    laneId: string;
    source: string;
    destination: string;
    sku: string;
    day: number;
    arrivalDay: number;
    quantity: number;
    costCents: number;
  }>;
  allocations: Array<{
    orderId: string;
    site: string;
    sku: string;
    allocated: number;
    unmet: number;
    deliveryDay: number | null;
    lateDays: number;
    frozenPreserved: boolean;
  }>;
  unmet: Array<{
    orderId: string;
    sku: string;
    shortage: number;
    reasonCode: string;
    explanation: string;
  }>;
  score: PlanScore;
  explanations: string[];
};

type PlanResult = {
  algorithmId: string;
  version: number;
  inputHash: string;
  seed: number;
  durationMs: number;
  timeLimitMs: number;
  status: string;
  selected: string | null;
  reason: string | null;
  decompositionNotice: string;
  proposal: PlanAlternative;
  baseline: PlanAlternative;
  violations: string[];
};

type PlanRunSummary = {
  id: string;
  parentRunId: string | null;
  actor: string;
  state: string;
  horizonDays: number;
  freezeDays: number;
  maxPasses: number;
  seed: number;
  timeLimitMs: number;
  inputHash: string;
  stateFingerprint: string;
  reason: string;
  createdAt: string;
  finishedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  appliedBy: string | null;
  appliedAt: string | null;
};

type PlanRunDetail = {
  run: PlanRunSummary;
  result: PlanResult | null;
  decisions: Array<{
    id: string;
    action: string;
    actor: string;
    reason: string;
    stateFingerprint: string;
    occurredAt: string;
  }>;
  appliedActions: Array<{
    id: string;
    seq: number;
    kind: string;
    refCode: string;
    siteCode: string;
    sku: string;
    quantity: number;
    costCents: number;
    appliedAt: string;
  }>;
  stateStale: boolean;
  currentStateFingerprint: string;
};

const brl = (cents: number) =>
  `R$ ${(cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function PlanningStudio({ member }: { member: Membership }) {
  const qc = useQueryClient();
  const canWrite = ["ADMIN", "PLANNER"].includes(member.role);
  const [selectedId, setSelectedId] = useState<string>("");
  const [horizonDays, setHorizonDays] = useState(14);
  const [freezeDays, setFreezeDays] = useState(0);
  const [maxPasses, setMaxPasses] = useState(3);
  const [seed, setSeed] = useState(42);
  const [timeLimitMs, setTimeLimitMs] = useState(5000);
  const [blockedLanes, setBlockedLanes] = useState("");
  const [reason, setReason] = useState("Planejamento integrado semanal");
  const [decisionReason, setDecisionReason] = useState(
    "Revisão operacional aprovada",
  );
  const [notice, setNotice] = useState<string>("");

  const runs = useQuery({
    queryKey: ["planning-runs", member.tenantId],
    queryFn: () => api<PlanRunSummary[]>("planning/runs", member.tenantId),
    refetchInterval: 3000,
  });

  const activeId = selectedId || runs.data?.[0]?.id || "";
  const detail = useQuery({
    queryKey: ["planning-run", member.tenantId, activeId],
    enabled: !!activeId,
    queryFn: () =>
      api<PlanRunDetail>(`planning/runs/${activeId}`, member.tenantId),
    refetchInterval: (q) =>
      q.state.data && ["QUEUED", "COMPUTING"].includes(q.state.data.run.state)
        ? 1500
        : 5000,
  });

  const submit = useMutation({
    mutationFn: (parentRunId: string | null) =>
      api<PlanRunSummary>(
        "planning/runs",
        member.tenantId,
        {
          horizonDays,
          freezeDays,
          maxPasses,
          seed,
          timeLimitMs,
          parentRunId,
          blockedLaneIds: blockedLanes
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          frozenOrderIds: [],
          extraDemands: [],
          excludeExistingSupply: false,
          reason,
        },
        crypto.randomUUID(),
      ),
    onSuccess: (created) => {
      setSelectedId(created.id);
      setNotice(
        `Execução ${created.id.slice(0, 8)} enfileirada (${created.state}).`,
      );
      void qc.invalidateQueries({
        queryKey: ["planning-runs", member.tenantId],
      });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const action = useMutation({
    mutationFn: ({
      runId,
      verb,
    }: {
      runId: string;
      verb: "cancel" | "approve" | "reject" | "apply";
    }) =>
      api<PlanRunDetail>(
        `planning/runs/${runId}/${verb}`,
        member.tenantId,
        { reason: decisionReason },
        crypto.randomUUID(),
      ),
    onSuccess: (d, vars) => {
      setNotice(
        `Ação ${vars.verb.toUpperCase()} concluída: estado ${d.run.state}.`,
      );
      void qc.invalidateQueries({
        queryKey: ["planning-runs", member.tenantId],
      });
      void qc.invalidateQueries({
        queryKey: ["planning-run", member.tenantId, vars.runId],
      });
    },
    onError: (e: Error) => {
      setNotice(e.message);
      void qc.invalidateQueries({
        queryKey: ["planning-runs", member.tenantId],
      });
      if (activeId)
        void qc.invalidateQueries({
          queryKey: ["planning-run", member.tenantId, activeId],
        });
    },
  });

  const d = detail.data;
  const res = d?.result;

  return (
    <section className="report">
      <header>
        <p className="eyebrow">Planejamento</p>
        <h1>Estúdio de Planejamento Integrado</h1>
        <p>
          Otimização coordenada por horizonte com comparação contra baseline,
          aprovação com separação de funções e validação de estado antes da
          aplicação.
        </p>
      </header>
      <QueryState queries={[runs, detail]} />

      {notice && (
        <p role="status" className="badge">
          {notice}
        </p>
      )}

      {canWrite && (
        <form
          className="card planning-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit.mutate(null);
          }}
        >
          <h2>Nova rodada de planejamento</h2>
          <div className="grid">
            <label>
              Horizonte (dias)
              <input
                type="number"
                min={1}
                max={90}
                value={horizonDays}
                onChange={(e) => setHorizonDays(Number(e.target.value))}
              />
            </label>
            <label>
              Congelamento (dias)
              <input
                type="number"
                min={0}
                max={30}
                value={freezeDays}
                onChange={(e) => setFreezeDays(Number(e.target.value))}
              />
            </label>
            <label>
              Passes máximos
              <input
                type="number"
                min={1}
                max={5}
                value={maxPasses}
                onChange={(e) => setMaxPasses(Number(e.target.value))}
              />
            </label>
            <label>
              Seed
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value))}
              />
            </label>
            <label>
              Limite (ms)
              <input
                type="number"
                min={100}
                max={30000}
                value={timeLimitMs}
                onChange={(e) => setTimeLimitMs(Number(e.target.value))}
              />
            </label>
            <label>
              Rotas bloqueadas (separe por vírgula)
              <input
                type="text"
                value={blockedLanes}
                onChange={(e) => setBlockedLanes(e.target.value)}
                placeholder="Ex. FAB-01-PORT-01-ROAD"
              />
            </label>
            <label>
              Motivo
              <input
                type="text"
                required
                maxLength={200}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          </div>
          <div className="flex gap-2 flex-wrap">
            <button
              className="primary"
              type="submit"
              disabled={submit.isPending}
            >
              Gerar proposta
            </button>
            {d && (
              <button
                type="button"
                disabled={submit.isPending}
                onClick={() => submit.mutate(d.run.id)}
              >
                Replanejar a partir desta rodada
              </button>
            )}
          </div>
        </form>
      )}

      <div className="card">
        <h2>Rodadas recentes</h2>
        {runs.isPending ? (
          <p>Carregando rodadas…</p>
        ) : !runs.data?.length ? (
          <p>Nenhuma rodada de planejamento registrada.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Estado</th>
                <th>Horizonte</th>
                <th>Congelamento</th>
                <th>Seed</th>
                <th>Motivo</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {runs.data.map((r) => (
                <tr
                  key={r.id}
                  className={r.id === activeId ? "selected" : undefined}
                >
                  <td>{r.id.slice(0, 8)}</td>
                  <td>
                    <OperationalState code={r.state} />
                  </td>
                  <td>{r.horizonDays}d</td>
                  <td>{r.freezeDays}d</td>
                  <td>{r.seed}</td>
                  <td>{r.reason}</td>
                  <td>
                    <button
                      aria-pressed={activeId === r.id}
                      onClick={() => {
                        setSelectedId(r.id);
                        document.getElementById("plan-result")?.focus();
                      }}
                    >
                      Detalhar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {d && (
        <div className="card" tabIndex={-1} id="plan-result">
          <header>
            <h2>
              Rodada {d.run.id.slice(0, 8)} —{" "}
              <OperationalState code={d.run.state} />
            </h2>
            {d.stateStale && (
              <p role="alert">
                Atenção: o estado operacional mudou desde o snapshot
                (fingerprint divergente). Aprovação ou aplicação resultará em
                409 STALE.
              </p>
            )}
          </header>

          {canWrite && (
            <div className="flex gap-2 flex-wrap">
              <label>
                Justificativa da decisão
                <input
                  type="text"
                  value={decisionReason}
                  onChange={(e) => setDecisionReason(e.target.value)}
                />
              </label>
              {["QUEUED", "COMPUTING"].includes(d.run.state) && (
                <button
                  onClick={() =>
                    action.mutate({ runId: d.run.id, verb: "cancel" })
                  }
                  disabled={action.isPending}
                >
                  Cancelar execução
                </button>
              )}
              {d.run.state === "READY" && res?.status === "FEASIBLE" && (
                <button
                  className="primary"
                  onClick={() =>
                    action.mutate({ runId: d.run.id, verb: "approve" })
                  }
                  disabled={action.isPending}
                >
                  Aprovar plano
                </button>
              )}
              {["READY", "APPROVED", "STALE"].includes(d.run.state) && (
                <button
                  onClick={() =>
                    action.mutate({ runId: d.run.id, verb: "reject" })
                  }
                  disabled={action.isPending}
                >
                  Rejeitar
                </button>
              )}
              {d.run.state === "APPROVED" && (
                <button
                  className="primary"
                  onClick={() =>
                    action.mutate({ runId: d.run.id, verb: "apply" })
                  }
                  disabled={action.isPending}
                >
                  Aplicar plano aprovado
                </button>
              )}
            </div>
          )}

          {res && (
            <>
              <p>
                <strong>Status:</strong> {res.status} ·{" "}
                <strong>Selecionado:</strong> {res.selected ?? "Nenhum"} ·{" "}
                <strong>Tempo:</strong> {res.durationMs} ms
              </p>
              <p>
                <em>{res.decompositionNotice}</em>
              </p>

              <h3>Comparação: Baseline vs Proposta Otimizada</h3>
              <table>
                <thead>
                  <tr>
                    <th>Métrica</th>
                    <th>Baseline ({res.baseline.name})</th>
                    <th>Proposta ({res.proposal.name})</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Status / Passes</td>
                    <td>
                      {res.baseline.status} ({res.baseline.passesExecuted})
                    </td>
                    <td>
                      {res.proposal.status} ({res.proposal.passesExecuted})
                    </td>
                  </tr>
                  <tr>
                    <td>Fill Rate</td>
                    <td>{res.baseline.score.fillRatePct.toFixed(1)}%</td>
                    <td>{res.proposal.score.fillRatePct.toFixed(1)}%</td>
                  </tr>
                  <tr>
                    <td>Unidades não atendidas (ponderado)</td>
                    <td>
                      {res.baseline.score.unmetUnits} (
                      {res.baseline.score.unmetPriorityUnits})
                    </td>
                    <td>
                      {res.proposal.score.unmetUnits} (
                      {res.proposal.score.unmetPriorityUnits})
                    </td>
                  </tr>
                  <tr>
                    <td>Atraso total (dias)</td>
                    <td>{res.baseline.score.lateDaysTotal}</td>
                    <td>{res.proposal.score.lateDaysTotal}</td>
                  </tr>
                  <tr>
                    <td>Custo de compras</td>
                    <td>{brl(res.baseline.score.purchaseCostCents)}</td>
                    <td>{brl(res.proposal.score.purchaseCostCents)}</td>
                  </tr>
                  <tr>
                    <td>Custo de produção</td>
                    <td>{brl(res.baseline.score.productionCostCents)}</td>
                    <td>{brl(res.proposal.score.productionCostCents)}</td>
                  </tr>
                  <tr>
                    <td>Custo de transporte</td>
                    <td>{brl(res.baseline.score.transportCostCents)}</td>
                    <td>{brl(res.proposal.score.transportCostCents)}</td>
                  </tr>
                  <tr>
                    <td>Custo operacional total</td>
                    <td>{brl(res.baseline.score.totalOperationalCostCents)}</td>
                    <td>{brl(res.proposal.score.totalOperationalCostCents)}</td>
                  </tr>
                  <tr>
                    <td>Mudanças vs plano anterior</td>
                    <td>{res.baseline.score.planChanges}</td>
                    <td>{res.proposal.score.planChanges}</td>
                  </tr>
                </tbody>
              </table>

              <h3>Explicabilidade baseada em regras</h3>
              <ul>
                {res.proposal.explanations.map((ex, i) => (
                  <li key={i}>{ex}</li>
                ))}
              </ul>

              {res.proposal.unmet.length > 0 && (
                <>
                  <h3>Diagnóstico de gargalos / não atendimento</h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Pedido</th>
                        <th>SKU</th>
                        <th>Falta</th>
                        <th>Motivo</th>
                        <th>Explicação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {res.proposal.unmet.map((u) => (
                        <tr key={u.orderId}>
                          <td>{u.orderId}</td>
                          <td>{u.sku}</td>
                          <td>{u.shortage}</td>
                          <td>{u.reasonCode}</td>
                          <td>{u.explanation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </>
          )}

          {d.appliedActions.length > 0 && (
            <>
              <h3>Ações aplicadas ({d.appliedActions.length})</h3>
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Tipo</th>
                    <th>Referência</th>
                    <th>Site</th>
                    <th>SKU</th>
                    <th>Qtd</th>
                    <th>Custo</th>
                  </tr>
                </thead>
                <tbody>
                  {d.appliedActions.map((a) => (
                    <tr key={a.id}>
                      <td>{a.seq}</td>
                      <td>{a.kind}</td>
                      <td>{a.refCode}</td>
                      <td>{a.siteCode}</td>
                      <td>{a.sku}</td>
                      <td>{a.quantity}</td>
                      <td>{brl(a.costCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </section>
  );
}
