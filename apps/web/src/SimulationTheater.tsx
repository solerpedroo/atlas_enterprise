import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { Membership } from "./Jobs";

type SimScenarioView = {
  id: string;
  name: string;
  scenarioCode: string;
  horizonHours: number;
  seed: number;
  replicas: number;
  operationalFingerprint: string;
  reason: string;
  createdAt: string;
};

type SimRunSummary = {
  id: string;
  scenarioId: string;
  scenarioName: string;
  scenarioCode: string;
  state: string;
  inputHash: string;
  operationalFingerprint: string;
  normalizedEventHash: string | null;
  eventCount: number;
  durationMs: number;
  createdAt: string;
  finishedAt: string | null;
};

type SimCheckpoint = {
  simTimeHours: number;
  lastSeq: number;
  stateHash: string;
  inventoryUnits: number;
  ordersCreated: number;
  ordersDelivered: number;
  ordersUnmet: number;
  factoryQueue: number;
  cdQueue: number;
  portQueue: number;
  vehiclesBusy: number;
  cumulativeCostCents: number;
  activeAlerts: string[];
};

type SimKpiSummary = {
  otifPct: number;
  fillRatePct: number;
  avgLeadTimeHours: number;
  p95LeadTimeHours: number;
  throughputUnits: number;
  factoryUtilPct: number;
  cdQueueMax: number;
  portDwellAvgHours: number;
  finalStockUnits: number;
  unmetUnits: number;
  totalCostCents: number;
  cascadingImpacts: string[];
};

type SimReplicaStats = {
  replicas: number;
  seeds: number[];
  otifMean: number;
  otifP10: number;
  otifP50: number;
  otifP90: number;
  costMeanCents: number;
  costP10Cents: number;
  costP50Cents: number;
  costP90Cents: number;
  unmetMean: number;
  uncertaintyNote: string;
};

type SimEvent = {
  seq: number;
  simTimeHours: number;
  entity: string;
  source: string;
  kind: string;
  site: string;
  payload: Record<string, unknown>;
};

type SimRunDetail = {
  run: SimRunSummary;
  snapshot: {
    scenarioCode: string;
    horizonHours: number;
    seed: number;
    replicas: number;
  };
  result: {
    status: string;
    normalizedEventHash: string;
    eventCount: number;
    eventsTruncated: boolean;
    checkpoints: SimCheckpoint[];
    kpis: SimKpiSummary;
    replicaStats: SimReplicaStats;
    reasonCodes: string[];
    proposal: {
      summary: string;
      suggestedReplenishmentUnits: number;
      requiresHumanApproval: boolean;
    } | null;
    assumptions: string[];
  } | null;
  operationalStateUnchanged: boolean;
};

type SimSeekState = {
  runId: string;
  requestedHour: number;
  checkpointHour: number;
  eventsReplayed: number;
  reconstructedState: SimCheckpoint;
  deltaEvents: SimEvent[];
};

type SimComparisonView = {
  baselineCode: string;
  candidateCode: string;
  sameOperationalSnapshot: boolean;
  sameSeed: boolean;
  baselineKpis: SimKpiSummary;
  candidateKpis: SimKpiSummary;
  baselineReplicas: SimReplicaStats;
  candidateReplicas: SimReplicaStats;
  deltaOtifPct: number;
  deltaFillRatePct: number;
  deltaCostCents: number;
  deltaUnmetUnits: number;
};

const SCENARIO_LABELS: Record<string, string> = {
  S00: "S00 · Operação base (7 dias)",
  S01: "S01 · Fornecedor atrasa 48h",
  S02: "S02 · Máquina indisponível 8h no dia 2",
  S03: "S03 · Veículo indisponível antes do despacho",
  S04: "S04 · Aumento de 40% na demanda",
  S05: "S05 · CD perde 30% do staging",
  S06: "S06 · Atraso de berço portuário 12h",
  S07: "S07 · Lane rodoviária bloqueada",
  S08: "S08 · Falha combinada S01+S02+S03",
  S09: "S09 · Caso deliberadamente inviável",
};

const brl = (cents: number) =>
  `R$ ${(cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatSimClock = (hours: number) => {
  const day = Math.floor(hours / 24) + 1;
  const h = Math.floor(hours % 24);
  const m = Math.floor((hours - Math.floor(hours)) * 60);
  return `Dia ${day} · ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

export default function SimulationTheater({ member }: { member: Membership }) {
  const qc = useQueryClient();
  const canWrite = ["ADMIN", "PLANNER"].includes(member.role);
  const [scenarioCode, setScenarioCode] = useState("S00");
  const [name, setName] = useState("Cenário Base S00");
  const [horizonHours, setHorizonHours] = useState(168);
  const [seed, setSeed] = useState(42);
  const [replicas, setReplicas] = useState(3);
  const [reason, setReason] = useState(
    "Experimento controlado em snapshot congelado",
  );
  const [selectedRunId, setSelectedRunId] = useState("");
  const [compareBaselineId, setCompareBaselineId] = useState("");
  const [compareCandidateId, setCompareCandidateId] = useState("");
  const [simHour, setSimHour] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [notice, setNotice] = useState("");

  const runs = useQuery({
    queryKey: ["sim-runs", member.tenantId],
    queryFn: () => api<SimRunSummary[]>("simulation/runs", member.tenantId),
    refetchInterval: 3000,
  });

  const activeRunId = selectedRunId || runs.data?.[0]?.id || "";
  const detail = useQuery({
    queryKey: ["sim-run", member.tenantId, activeRunId],
    enabled: !!activeRunId,
    queryFn: () =>
      api<SimRunDetail>(`simulation/runs/${activeRunId}`, member.tenantId),
    refetchInterval: (q) =>
      q.state.data && ["QUEUED", "COMPUTING"].includes(q.state.data.run.state)
        ? 1500
        : 6000,
  });

  const seek = useQuery({
    queryKey: ["sim-seek", member.tenantId, activeRunId, simHour],
    enabled: !!activeRunId && detail.data?.run.state === "COMPLETED",
    queryFn: () =>
      api<SimSeekState>(
        `simulation/runs/${activeRunId}/seek?atHour=${simHour}`,
        member.tenantId,
      ),
  });

  const comparison = useQuery({
    queryKey: [
      "sim-compare",
      member.tenantId,
      compareBaselineId,
      compareCandidateId,
    ],
    enabled: !!compareBaselineId && !!compareCandidateId,
    queryFn: () =>
      api<SimComparisonView>(
        `simulation/compare?baselineRunId=${compareBaselineId}&candidateRunId=${compareCandidateId}`,
        member.tenantId,
      ),
  });

  const maxHour = detail.data?.snapshot.horizonHours ?? 168;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setSimHour((h) => {
        const next = Math.min(maxHour, +(h + speed * 2).toFixed(1));
        if (next >= maxHour) setPlaying(false);
        return next;
      });
    }, 400);
    return () => clearInterval(timer);
  }, [playing, speed, maxHour]);

  const createAndRun = useMutation({
    mutationFn: async () => {
      const sc = await api<SimScenarioView>(
        "simulation/scenarios",
        member.tenantId,
        {
          name,
          scenarioCode,
          horizonHours,
          seed,
          replicas,
          ordersPerHour: 1,
          customIntervention: null,
          reason,
        },
        crypto.randomUUID(),
      );
      return api<SimRunSummary>(
        `simulation/scenarios/${sc.id}/runs`,
        member.tenantId,
        { reason },
        crypto.randomUUID(),
      );
    },
    onSuccess: (created) => {
      setSelectedRunId(created.id);
      setSimHour(0);
      setPlaying(false);
      setNotice(
        `Simulação ${created.scenarioCode} (${created.id.slice(0, 8)}) enfileirada.`,
      );
      void qc.invalidateQueries({ queryKey: ["sim-runs", member.tenantId] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const cancelRun = useMutation({
    mutationFn: (runId: string) =>
      api<SimRunSummary>(
        `simulation/runs/${runId}/cancel`,
        member.tenantId,
        { reason: "Cancelamento solicitado no laboratório" },
        crypto.randomUUID(),
      ),
    onSuccess: (r) => {
      setNotice(`Simulação ${r.id.slice(0, 8)} cancelada (${r.state}).`);
      void qc.invalidateQueries({ queryKey: ["sim-runs", member.tenantId] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const convertToPlan = useMutation({
    mutationFn: (runId: string) =>
      api<{ planningRunId: string; planningState: string }>(
        `simulation/runs/${runId}/convert-to-plan`,
        member.tenantId,
        { reason: "Conversão explícita de proposta simulada para aprovação" },
        crypto.randomUUID(),
      ),
    onSuccess: (res) =>
      setNotice(
        `Proposta enviada para Planejamento (${res.planningRunId.slice(0, 8)}, estado ${res.planningState}). Aprovação humana obrigatória antes de aplicar.`,
      ),
    onError: (e: Error) => setNotice(e.message),
  });

  const d = detail.data;
  const st = seek.data?.reconstructedState;

  return (
    <section>
      <header>
        <div
          role="banner"
          aria-label="Modo Simulação"
          style={{
            background: "#7c2d12",
            color: "#ffedd5",
            padding: "0.6rem 1rem",
            borderRadius: "8px",
            marginBottom: "1rem",
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
            fontWeight: 700,
          }}
        >
          <span>
            MODO SIMULAÇÃO · AMBIENTE ISOLADO (ZERO ESCRITA OPERACIONAL)
          </span>
          <span>
            Relógio lógico: {formatSimClock(simHour)} · Seed:{" "}
            {d?.snapshot.seed ?? seed} · Cenário:{" "}
            {d?.run.scenarioCode ?? scenarioCode}
          </span>
        </div>
        <h1>
          Laboratório de Simulação &amp; Gêmeo Digital Integrado (TWIN-06 /
          ALG-08)
        </h1>
      </header>

      {notice && (
        <p role="status" className="badge">
          {notice}
        </p>
      )}

      {canWrite && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            createAndRun.mutate();
          }}
        >
          <h2>Criar e executar cenário (S00–S09)</h2>
          <div className="grid">
            <label>
              Catálogo de cenário
              <select
                value={scenarioCode}
                onChange={(e) => {
                  const v = e.target.value;
                  setScenarioCode(v);
                  setName(SCENARIO_LABELS[v] ?? v);
                }}
              >
                {Object.entries(SCENARIO_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nome
              <input
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Horizonte (horas)
              <input
                type="number"
                min={4}
                max={720}
                value={horizonHours}
                onChange={(e) => setHorizonHours(Number(e.target.value))}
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
              Réplicas pareadas
              <input
                type="number"
                min={1}
                max={30}
                value={replicas}
                onChange={(e) => setReplicas(Number(e.target.value))}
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
          <button
            className="primary"
            type="submit"
            disabled={createAndRun.isPending}
          >
            Executar simulação isolada
          </button>
        </form>
      )}

      <div className="card">
        <h2>Execuções simuladas</h2>
        {!runs.data?.length ? (
          <p>Nenhuma simulação executada ainda.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Cenário</th>
                <th>Estado</th>
                <th>Eventos</th>
                <th>Hash normalizado</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {runs.data.map((r) => (
                <tr key={r.id}>
                  <td>{r.id.slice(0, 8)}</td>
                  <td>
                    {r.scenarioCode} · {r.scenarioName}
                  </td>
                  <td>
                    <span className="badge">{r.state}</span>
                  </td>
                  <td>{r.eventCount}</td>
                  <td>{r.normalizedEventHash?.slice(0, 12) ?? "—"}</td>
                  <td className="flex gap-2">
                    <button
                      onClick={() => {
                        setSelectedRunId(r.id);
                        setSimHour(0);
                        setPlaying(false);
                      }}
                    >
                      Abrir teatro
                    </button>
                    <button onClick={() => setCompareBaselineId(r.id)}>
                      Baseline
                    </button>
                    <button onClick={() => setCompareCandidateId(r.id)}>
                      Alternativa
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {d && (
        <div className="card">
          <header>
            <h2>
              Teatro Integrado · {d.run.scenarioCode} ({d.run.state})
            </h2>
            <p>
              Estado operacional inalterado:{" "}
              <strong>
                {d.operationalStateUnchanged
                  ? "SIM (hash idêntico)"
                  : "DIVERGENTE"}
              </strong>{" "}
              · Hash normalizado:{" "}
              <code>{d.run.normalizedEventHash?.slice(0, 16) ?? "—"}</code>
            </p>
          </header>

          {canWrite && ["QUEUED", "COMPUTING"].includes(d.run.state) && (
            <button onClick={() => cancelRun.mutate(d.run.id)}>
              Cancelar cálculo em fila
            </button>
          )}

          {d.result && (
            <>
              <h3>Controles de reprodução (TWIN-06)</h3>
              <div
                className="flex gap-2 flex-wrap"
                style={{ alignItems: "center" }}
              >
                <button
                  className="primary"
                  onClick={() => setPlaying((p) => !p)}
                >
                  {playing ? "Pausar reprodução" : "Reproduzir"}
                </button>
                <button
                  onClick={() => {
                    setPlaying(false);
                    setSimHour((h) => Math.max(0, h - 4));
                  }}
                >
                  Step -4h
                </button>
                <button
                  onClick={() => {
                    setPlaying(false);
                    setSimHour((h) => Math.min(maxHour, h + 4));
                  }}
                >
                  Step +4h
                </button>
                <label>
                  Velocidade
                  <select
                    value={speed}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                  >
                    <option value={0.5}>0.5x</option>
                    <option value={1}>1x</option>
                    <option value={5}>5x</option>
                    <option value={20}>20x</option>
                  </select>
                </label>
                <label style={{ flex: 1, minWidth: 220 }}>
                  Seek ({formatSimClock(simHour)} / {maxHour}h)
                  <input
                    type="range"
                    min={0}
                    max={maxHour}
                    step={1}
                    value={simHour}
                    onChange={(e) => {
                      setPlaying(false);
                      setSimHour(Number(e.target.value));
                    }}
                  />
                </label>
              </div>

              {st && (
                <div className="grid" style={{ marginTop: "1rem" }}>
                  <div className="card">
                    <strong>FORN → FAB-01</strong>
                    <p>Estoque: {st.inventoryUnits} un.</p>
                    <p>Fila fabril: {st.factoryQueue}</p>
                  </div>
                  <div className="card">
                    <strong>CD-SP · Armazém</strong>
                    <p>Fila staging: {st.cdQueue}</p>
                    <p>Pedidos criados: {st.ordersCreated}</p>
                  </div>
                  <div className="card">
                    <strong>Frota · Rodoviário</strong>
                    <p>Veículos ocupados: {st.vehiclesBusy}</p>
                    <p>Entregues: {st.ordersDelivered}</p>
                  </div>
                  <div className="card">
                    <strong>PORT-01 → PORT-02</strong>
                    <p>Fila de berço: {st.portQueue}</p>
                    <p>Não atendidos: {st.ordersUnmet}</p>
                  </div>
                  <div className="card">
                    <strong>Checkpoint + Delta</strong>
                    <p>
                      Base: {seek.data?.checkpointHour}h (+
                      {seek.data?.eventsReplayed} eventos)
                    </p>
                    <p>
                      Alertas ativos: {st.activeAlerts.join(", ") || "Nenhum"}
                    </p>
                  </div>
                </div>
              )}

              <h3>
                KPIs e Réplicas Pareadas ({d.result.replicaStats.replicas}{" "}
                réplicas)
              </h3>
              <p>
                <em>{d.result.replicaStats.uncertaintyNote}</em>
              </p>
              <table>
                <thead>
                  <tr>
                    <th>OTIF</th>
                    <th>Fill Rate</th>
                    <th>Lead Time (médio / P95)</th>
                    <th>Throughput</th>
                    <th>Utilização Fábrica</th>
                    <th>Dwell Porto</th>
                    <th>Não atendidos</th>
                    <th>Custo Total</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      {d.result.kpis.otifPct.toFixed(1)}% (P10{" "}
                      {d.result.replicaStats.otifP10}% / P50{" "}
                      {d.result.replicaStats.otifP50}% / P90{" "}
                      {d.result.replicaStats.otifP90}%)
                    </td>
                    <td>{d.result.kpis.fillRatePct.toFixed(1)}%</td>
                    <td>
                      {d.result.kpis.avgLeadTimeHours}h /{" "}
                      {d.result.kpis.p95LeadTimeHours}h
                    </td>
                    <td>{d.result.kpis.throughputUnits} un.</td>
                    <td>{d.result.kpis.factoryUtilPct.toFixed(1)}%</td>
                    <td>{d.result.kpis.portDwellAvgHours}h</td>
                    <td>{d.result.kpis.unmetUnits} un.</td>
                    <td>{brl(d.result.kpis.totalCostCents)}</td>
                  </tr>
                </tbody>
              </table>

              {d.result.kpis.cascadingImpacts.length > 0 && (
                <>
                  <h3>Impactos em cascata</h3>
                  <ul>
                    {d.result.kpis.cascadingImpacts.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </>
              )}

              {d.result.reasonCodes.length > 0 && (
                <p role="alert">
                  Inviabilidade: {d.result.reasonCodes.join(", ")}
                </p>
              )}

              {canWrite && d.result.proposal && (
                <div style={{ marginTop: "0.75rem" }}>
                  <p>{d.result.proposal.summary}</p>
                  <button
                    className="primary"
                    onClick={() => convertToPlan.mutate(d.run.id)}
                    disabled={convertToPlan.isPending}
                  >
                    Converter proposta em rodada de planejamento (requer
                    aprovação)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {comparison.data && (
        <div className="card">
          <h2>
            Comparação de Cenários: {comparison.data.baselineCode} vs{" "}
            {comparison.data.candidateCode}
          </h2>
          <p>
            Mesmo snapshot operacional:{" "}
            <strong>
              {comparison.data.sameOperationalSnapshot ? "Sim" : "Não"}
            </strong>{" "}
            · Mesma seed pareada:{" "}
            <strong>{comparison.data.sameSeed ? "Sim" : "Não"}</strong>
          </p>
          <table>
            <thead>
              <tr>
                <th>KPI</th>
                <th>Baseline ({comparison.data.baselineCode})</th>
                <th>Alternativa ({comparison.data.candidateCode})</th>
                <th>Delta</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>OTIF</td>
                <td>{comparison.data.baselineKpis.otifPct.toFixed(1)}%</td>
                <td>{comparison.data.candidateKpis.otifPct.toFixed(1)}%</td>
                <td>
                  {comparison.data.deltaOtifPct >= 0 ? "+" : ""}
                  {comparison.data.deltaOtifPct}%
                </td>
              </tr>
              <tr>
                <td>Fill Rate</td>
                <td>{comparison.data.baselineKpis.fillRatePct.toFixed(1)}%</td>
                <td>{comparison.data.candidateKpis.fillRatePct.toFixed(1)}%</td>
                <td>
                  {comparison.data.deltaFillRatePct >= 0 ? "+" : ""}
                  {comparison.data.deltaFillRatePct}%
                </td>
              </tr>
              <tr>
                <td>Unidades não atendidas</td>
                <td>{comparison.data.baselineKpis.unmetUnits}</td>
                <td>{comparison.data.candidateKpis.unmetUnits}</td>
                <td>
                  {comparison.data.deltaUnmetUnits >= 0 ? "+" : ""}
                  {comparison.data.deltaUnmetUnits}
                </td>
              </tr>
              <tr>
                <td>Custo total</td>
                <td>{brl(comparison.data.baselineKpis.totalCostCents)}</td>
                <td>{brl(comparison.data.candidateKpis.totalCostCents)}</td>
                <td>{brl(comparison.data.deltaCostCents)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
