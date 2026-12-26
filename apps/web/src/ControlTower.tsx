import { OperationalState, statusLabel } from "./OperationalState";
import {
  Clock3,
  PackageCheck,
  TriangleAlert,
  Wallet,
  RefreshCw,
} from "lucide-react";
import { QueryState } from "./QueryState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, download } from "./session";
import type { Membership } from "./Jobs";

type RepOrderRisk = {
  orderId: string;
  siteCode: string;
  stage: string;
  mode: string;
  promisedOn: string;
  priority: number;
  orderedQty: number;
  overdue: boolean;
};

type RepStockRisk = {
  siteCode: string;
  sku: string;
  available: number;
  safety: number;
};

type RepAlertView = {
  id: string;
  ruleCode: string;
  kind: string;
  severity: string;
  entityType: string;
  entityRef: string;
  message: string;
  state: string;
  hitCount: number;
  lastSeenAt: string;
  resolutionNote: string | null;
};

type RepControlTowerView = {
  generatedAt: string;
  windowDays: number;
  totalOrders: number;
  deliveredOrders: number;
  openOrders: number;
  ordersAtRiskCount: number;
  otifPct: number;
  avgLeadTimeHours: number;
  p95LeadTimeHours: number;
  censoredOpenCount: number;
  stockoutRiskCount: number;
  activeMachineStops: number;
  portContainersInYard: number;
  plannedCostCents: number;
  actualCostCents: number;
  simulatedCostCents: number;
  openAlertsCount: number;
  ordersAtRisk: RepOrderRisk[];
  stockRisks: RepStockRisk[];
  recentAlerts: RepAlertView[];
};

type RepExportSummary = {
  id: string;
  kind: string;
  format: string;
  rowCount: number;
  contentSha256: string;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
};

const brl = (cents: number) =>
  `R$ ${(cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function ControlTower({ member }: { member: Membership }) {
  const qc = useQueryClient();
  const canWrite = member.role !== "AUDITOR" && member.role !== "CUSTOMER";
  const [alertFilter, setAlertFilter] = useState("");
  const [days, setDays] = useState(30);
  const [exportKind, setExportKind] = useState("CONTROL_TOWER");
  const [exportFormat, setExportFormat] = useState("CSV");
  const [notice, setNotice] = useState("");

  const tower = useQuery({
    queryKey: ["control-tower", member.tenantId, days],
    queryFn: () =>
      api<RepControlTowerView>(
        `reporting/control-tower?days=${days}`,
        member.tenantId,
      ),
    refetchInterval: 5000,
  });

  const exportsList = useQuery({
    queryKey: ["report-exports", member.tenantId],
    queryFn: () =>
      api<RepExportSummary[]>("reporting/exports", member.tenantId),
  });

  const evaluate = useMutation({
    mutationFn: () =>
      api<RepAlertView[]>(
        "reporting/alerts/evaluate",
        member.tenantId,
        {},
        crypto.randomUUID(),
      ),
    onSuccess: (alerts) => {
      setNotice(
        `Regras avaliadas: ${alerts.length} alerta(s) registrado(s) com deduplicação.`,
      );
      void qc.invalidateQueries({
        queryKey: ["control-tower", member.tenantId],
      });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const alertAction = useMutation({
    mutationFn: ({ id, verb }: { id: string; verb: "ack" | "resolve" }) =>
      api<RepAlertView>(
        `reporting/alerts/${id}/${verb}`,
        member.tenantId,
        {
          note:
            verb === "ack"
              ? "Reconhecido na Torre de Controle"
              : "Resolvido operacionalmente",
        },
        crypto.randomUUID(),
      ),
    onSuccess: (a) => {
      setNotice(
        `Alerta ${a.ruleCode} atualizado para ${statusLabel(a.state)}.`,
      );
      void qc.invalidateQueries({
        queryKey: ["control-tower", member.tenantId],
      });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const generateExport = useMutation({
    mutationFn: () =>
      api<RepExportSummary>(
        "reporting/exports",
        member.tenantId,
        {
          kind: exportKind,
          format: exportFormat,
          ttlHours: 24,
          reason: `Exportação ${exportKind} (${exportFormat})`,
        },
        crypto.randomUUID(),
      ),
    onSuccess: (exp) => {
      setNotice(
        `Exportação ${exp.kind} (${exp.format}, ${exp.rowCount} linhas) pronta. SHA-256 ${exp.contentSha256.slice(0, 12)}.`,
      );
      void qc.invalidateQueries({
        queryKey: ["report-exports", member.tenantId],
      });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const ct = tower.data;
  const alerts =
    ct?.recentAlerts.filter((a) => !alertFilter || a.state === alertFilter) ??
    [];

  return (
    <section className="report">
      <header>
        <p className="eyebrow">Monitoramento</p>
        <h1>Torre de Controle Operacional</h1>
        <p>
          {ct && (
            <>
              Atualizado em{" "}
              {new Date(ct.generatedAt).toLocaleString("pt-BR", {
                timeZone: "UTC",
              })}{" "}
              UTC
            </>
          )}
        </p>
      </header>
      <QueryState queries={[tower, exportsList]} />

      {notice && (
        <p role="status" className="badge">
          {notice}
        </p>
      )}

      <div className="card flex gap-2 flex-wrap" style={{ alignItems: "end" }}>
        <label>
          Janela de análise (dias)
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={7}>7 dias</option>
            <option value={30}>30 dias</option>
            <option value={90}>90 dias</option>
          </select>
        </label>
        <button
          disabled={tower.isFetching}
          onClick={() => void tower.refetch()}
        >
          <RefreshCw />
          Atualizar agora
        </button>
        {canWrite && (
          <button
            className="primary"
            onClick={() => evaluate.mutate()}
            disabled={evaluate.isPending}
          >
            Avaliar regras de alerta
          </button>
        )}
      </div>

      {ct && (
        <>
          <div className="grid">
            <div className="card">
              <strong>
                <PackageCheck /> OTIF / Pedidos
              </strong>
              {ct.totalOrders ? (
                <>
                  <p>
                    {ct.otifPct.toLocaleString("pt-BR", {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}
                    %
                  </p>
                  <progress aria-label="OTIF" max="100" value={ct.otifPct} />
                </>
              ) : (
                <p>Sem pedidos no período</p>
              )}
              <small>
                Entregues {ct.deliveredOrders} de {ct.totalOrders} · Em aberto{" "}
                {ct.openOrders}
              </small>
            </div>
            <div className="card">
              <strong>
                <Clock3 /> Lead time · médio / P95
              </strong>
              <p>
                {ct.avgLeadTimeHours
                  ? [ct.avgLeadTimeHours, ct.p95LeadTimeHours]
                      .map((value) => value.toLocaleString("pt-BR") + " h")
                      .join(" / ")
                  : "Sem entregas no período"}
              </p>
              <small>Pedidos em aberto · {ct.censoredOpenCount}</small>
            </div>
            <div className="card">
              <strong>
                <TriangleAlert /> Riscos operacionais
              </strong>
              <p>
                {ct.ordersAtRiskCount}{" "}
                {ct.ordersAtRiskCount === 1 ? "pedido" : "pedidos"} ·{" "}
                {ct.stockoutRiskCount}{" "}
                {ct.stockoutRiskCount === 1 ? "risco" : "riscos"} de ruptura
              </p>
              <small>
                Máquinas paradas · {ct.activeMachineStops} · Contêineres no
                pátio: {ct.portContainersInYard}
              </small>
            </div>
            <div className="card">
              <strong>
                <Wallet /> Custo realizado
              </strong>
              <p>{brl(ct.actualCostCents)}</p>
              <small>
                Planejado: {brl(ct.plannedCostCents)} · Última simulação:{" "}
                {brl(ct.simulatedCostCents)}
              </small>
            </div>
          </div>

          <div className="card">
            <div className="report-tools">
              <h2>Alertas operacionais ({ct.openAlertsCount} em aberto)</h2>
              {ct.recentAlerts.length > 0 && (
                <label>
                  Estado
                  <select
                    value={alertFilter}
                    onChange={(e) => setAlertFilter(e.target.value)}
                  >
                    <option value="">Todos os recentes</option>
                    <option value="OPEN">Abertos</option>
                    <option value="ACKNOWLEDGED">Reconhecidos</option>
                    <option value="RESOLVED">Resolvidos</option>
                  </select>
                </label>
              )}
            </div>
            {!ct.recentAlerts.length ? (
              <p>
                Nenhum alerta registrado. Use &ldquo;Avaliar regras de
                alerta&rdquo; para varrer condições.
              </p>
            ) : !alerts.length ? (
              <p role="status">Nenhum alerta recente neste estado.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Regra</th>
                    <th>Severidade</th>
                    <th>Entidade</th>
                    <th>Mensagem</th>
                    <th>Ocorrências</th>
                    <th>Estado</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {alerts.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <code>{a.ruleCode}</code>
                      </td>
                      <td>
                        <OperationalState code={a.severity} />
                      </td>
                      <td>{a.entityRef}</td>
                      <td>{a.message}</td>
                      <td>{a.hitCount}x</td>
                      <td>
                        <OperationalState code={a.state} />
                      </td>
                      <td>
                        <div className="row-actions">
                          {(!canWrite || a.state === "RESOLVED") && (
                            <span aria-label="Sem ações disponíveis">—</span>
                          )}
                          {canWrite && a.state === "OPEN" && (
                            <button
                              disabled={alertAction.isPending}
                              onClick={() =>
                                alertAction.mutate({ id: a.id, verb: "ack" })
                              }
                            >
                              Reconhecer
                            </button>
                          )}
                          {canWrite && a.state !== "RESOLVED" && (
                            <button
                              disabled={alertAction.isPending}
                              onClick={() =>
                                alertAction.mutate({
                                  id: a.id,
                                  verb: "resolve",
                                })
                              }
                            >
                              Resolver
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <h2>Risco de ruptura ({ct.stockRisks.length})</h2>
            {ct.stockRisks.length === 25 && (
              <small>
                A consulta exibe até 25 combinações de unidade e SKU, começando
                pelas de menor disponibilidade.
              </small>
            )}
            {ct.stockRisks.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Unidade</th>
                    <th>SKU</th>
                    <th>Disponível</th>
                    <th>Estoque de segurança</th>
                    <th>Déficit</th>
                  </tr>
                </thead>
                <tbody>
                  {ct.stockRisks.map((r) => (
                    <tr key={r.siteCode + "/" + r.sku}>
                      <td>{r.siteCode}</td>
                      <td>{r.sku}</td>
                      <td>{r.available}</td>
                      <td>{r.safety}</td>
                      <td className="FAILED">
                        {Math.max(0, r.safety - r.available)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>Sem itens em risco no período.</p>
            )}
          </div>
          <div className="card">
            <h2>Pedidos em risco ({ct.ordersAtRisk.length})</h2>
            {!ct.ordersAtRisk.length ? (
              <p>Sem pedidos em risco no período.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Pedido</th>
                    <th>Site</th>
                    <th>Modalidade</th>
                    <th>Estágio</th>
                    <th>Promessa</th>
                    <th>Qtd</th>
                    <th>Atraso</th>
                  </tr>
                </thead>
                <tbody>
                  {ct.ordersAtRisk.map((o) => (
                    <tr key={o.orderId}>
                      <td>{o.orderId.slice(0, 8)}</td>
                      <td>{o.siteCode}</td>
                      <td>{o.mode}</td>
                      <td>{o.stage}</td>
                      <td>{o.promisedOn}</td>
                      <td>{o.orderedQty}</td>
                      <td>{o.overdue ? "ATRASADO" : "No prazo"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      <div className="card">
        <h2>Exportação autorizada CSV / JSON (REP-02)</h2>
        <div className="flex gap-2 flex-wrap" style={{ alignItems: "end" }}>
          <label>
            Conjunto de dados
            <select
              value={exportKind}
              onChange={(e) => setExportKind(e.target.value)}
            >
              <option value="CONTROL_TOWER">Torre de Controle</option>
              <option value="COSTS">Lançamentos de Custo</option>
              <option value="ALERTS">Alertas</option>
              <option value="PLANNING">Rodadas de Planejamento</option>
              <option value="SIMULATION">Simulações</option>
            </select>
          </label>
          <label>
            Formato
            <select
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value)}
            >
              <option value="CSV">CSV (sanitizado)</option>
              <option value="JSON">JSON</option>
            </select>
          </label>
          <button
            className="primary"
            onClick={() => generateExport.mutate()}
            disabled={generateExport.isPending}
          >
            Gerar exportação
          </button>
        </div>

        {exportsList.data && exportsList.data.length > 0 && (
          <table style={{ marginTop: "0.75rem" }}>
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Formato</th>
                <th>Linhas</th>
                <th>SHA-256</th>
                <th>Expira em (UTC)</th>
                <th>Download</th>
              </tr>
            </thead>
            <tbody>
              {exportsList.data.map((ex) => (
                <tr key={ex.id}>
                  <td>{ex.kind}</td>
                  <td>{ex.format}</td>
                  <td>{ex.rowCount}</td>
                  <td>
                    <code>{ex.contentSha256.slice(0, 12)}</code>
                  </td>
                  <td>{new Date(ex.expiresAt).toISOString()}</td>
                  <td>
                    <button
                      disabled={ex.expired}
                      onClick={() =>
                        void download(
                          `reporting/exports/${ex.id}/download`,
                          member.tenantId,
                          `atlas-${ex.kind.toLowerCase()}.${ex.format.toLowerCase()}`,
                        )
                      }
                    >
                      Baixar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
