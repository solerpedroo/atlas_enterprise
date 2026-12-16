import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { RefreshCw, X } from "lucide-react";
import { ProductionMetrics } from "./ProductionMetrics";
import { api } from "./session";
import type { components } from "./schema";

type Model = components["schemas"];
type Step = Required<Model["Task"]>;
type Detail = {
  order: Required<Model["WorkState"]>;
  tasks: Step[];
  inputs: Required<Model["SourceLot"]>[];
  qualityHistory: Required<Model["QualityStep"]>[];
  indicators: Model["Indicators"] | null;
  output: Required<Model["ProductionBatch"]> | null;
};
type Report = Model["ReportStep"];
type Quality = NonNullable<Model["DecideQuality"]["action"]>;
type Action = Quality | Report["action"] | "CLOSE" | "APPROVE" | "REJECT";
type Command =
  Model["DecideQuality"] | Report | Model["CloseOrder"] | Model["InspectOrder"];
const labels: Record<Action, string> = {
  REWORK: "Iniciar retrabalho",
  FINISH_REWORK: "Finalizar retrabalho",
  ACCEPT: "Aprovar reinspeção",
  REJECT_AGAIN: "Reprovar reinspeção",
  SCRAP: "Descartar lote",
  START: "Iniciar operação",
  PAUSE: "Pausar",
  RESUME: "Retomar",
  FINISH: "Finalizar operação",
  CANCEL: "Cancelar ordem",
  CLOSE: "Encerrar ordem",
  APPROVE: "Aprovar lote",
  REJECT: "Reprovar lote",
};
const stages: Record<string, string> = {
  DRAFT: "Rascunho",
  RELEASED: "Liberada",
  IN_PROGRESS: "Em produção",
  PAUSED: "Pausada",
  COMPLETED: "Concluída",
  CANCELLED: "Cancelada",
};
const verdicts: Record<string, string> = {
  PENDING: "Aguardando inspeção",
  FAILED: "Reprovado",
  PASSED: "Aprovado",
  SCRAPPED: "Refugo integral",
};
const currency = (n: number) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const instant = (s: string) =>
  s ? new Date(s).toLocaleString("pt-BR", { timeZone: "UTC" }) : "—";
function options(data: Detail, task?: Step): Action[] {
  const stage = data.order.stage;
  if (stage === "DRAFT") return ["CANCEL"];
  if (stage === "RELEASED") return ["START", "CANCEL"];
  if (stage === "PAUSED") return ["RESUME"];
  if (stage === "IN_PROGRESS")
    return !task ? ["CLOSE"] : task.startedAt ? ["PAUSE", "FINISH"] : ["START"];
  if (data.output?.verdict === "FAILED") {
    switch (data.qualityHistory.at(-1)?.action) {
      case "ACCEPT":
      case "SCRAP":
        return [];
      case "FINISH_REWORK":
        return ["ACCEPT", "REJECT_AGAIN"];
      case "REWORK":
        return ["FINISH_REWORK"];
      default:
        return ["REWORK", "SCRAP"];
    }
  }
  return data.output?.verdict === "PENDING" ? ["APPROVE", "REJECT"] : [];
}
type Props = {
  tenant: string;
  siteId: string;
  locationId: string;
  id: string;
  canOperate: boolean;
  close: () => void;
  refresh: () => void;
};
export default function WorkDetail({
  tenant,
  siteId,
  locationId,
  id,
  canOperate,
  close,
  refresh,
}: Props) {
  const path = "manufacturing/orders/" + id;
  const [choice, choose] = useState<{ action: Action; version: number }>();
  const retry = useRef({ body: "", key: "" });
  const query = useQuery({
    queryKey: ["execution", tenant, siteId, id],
    staleTime: 0,
    queryFn: () => api<Detail>(path + "?siteId=" + siteId, tenant),
  });
  const send = useMutation({
    mutationFn: ({ route, command }: { route: string; command: Command }) => {
      const body = JSON.stringify([route, command]);
      if (body !== retry.current.body)
        retry.current = { body, key: crypto.randomUUID() };
      return api(path + "/" + route, tenant, command, retry.current.key);
    },
    onSuccess: async () => {
      choose(undefined);
      refresh();
      await query.refetch();
    },
  });
  if (query.isError)
    return (
      <p role="alert">
        Falha ao carregar a ordem.
        <button onClick={() => void query.refetch()}>Tentar novamente</button>
      </p>
    );
  if (!query.data) return <p>Carregando ordem…</p>;
  const { order, tasks, inputs, output, qualityHistory } = query.data;
  const extraCost = qualityHistory.reduce((sum, q) => sum + q.costCents, 0);
  const currentQuality = qualityHistory.at(-1)?.action;
  const resolution = {
    REWORK: "Em retrabalho",
    FINISH_REWORK: "Aguardando reinspeção",
    ACCEPT: "Liberado após retrabalho",
    REJECT_AGAIN: "Reprovado na reinspeção",
    SCRAP: "Descartado por qualidade",
  };
  const task = tasks.find((t) => !t.finishedAt);
  const action = choice?.version === order.version ? choice.action : undefined;
  return (
    <section className="my-5" aria-label="Execução da ordem">
      <header>
        <div>
          <p className="eyebrow">
            {stages[order.stage]} · Revisão {order.version}
          </p>
          <h2>
            {order.code} · {order.quantity} × {order.sku}
          </h2>
          <p>Lista V{order.bomVersion} · Horários em UTC</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            aria-label="Atualizar ordem"
            onClick={() => void query.refetch()}
          >
            <RefreshCw />
          </button>
          <button aria-label="Fechar detalhes" onClick={close}>
            <X />
          </button>
        </div>
      </header>
      <div className="overflow-x-auto">
        <table>
          <thead>
            <tr>
              {[
                "Operação",
                "Máquina",
                "Início previsto",
                "Início real",
                "Fim real",
                "Pausas encerradas",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id} className={t.id === task?.id ? "selected" : ""}>
                <td>
                  {t.position} · {t.center}
                </td>
                <td>{t.machine ?? "—"}</td>
                <td>{instant(t.startsAt)}</td>
                <td>{instant(t.startedAt)}</td>
                <td>{instant(t.finishedAt)}</td>
                <td>{(t.pausedMs / 1000).toLocaleString("pt-BR")} s</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canOperate && options(query.data, task).length > 0 && (
        <div className="detail flex flex-wrap gap-3">
          {options(query.data, task).map((a) => (
            <button
              key={a}
              aria-pressed={a === action}
              disabled={send.isPending}
              onClick={() => {
                send.reset();
                choose({ action: a, version: order.version });
              }}
            >
              {labels[a]}
            </button>
          ))}
        </div>
      )}
      {action && (
        <form
          key={action}
          className="edit mx-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const common = {
              siteId,
              version: order.version,
              reason: String(f.get("reason")).trim(),
            };
            if (
              action === "REWORK" ||
              action === "FINISH_REWORK" ||
              action === "ACCEPT" ||
              action === "REJECT_AGAIN" ||
              action === "SCRAP"
            ) {
              send.mutate({
                route: "quality",
                command: {
                  ...common,
                  action,
                  costCents: Number(f.get("extra") ?? 0),
                },
              });
            } else if (action === "CLOSE") {
              const good = Number(f.get("good"));
              send.mutate({
                route: "close",
                command: {
                  ...common,
                  good,
                  scrap: Number(f.get("scrap")),
                  conversionCents: Number(f.get("cost")),
                  ...(good
                    ? {
                        lot: String(f.get("lot")).trim(),
                        locationId,
                        expiresOn: String(f.get("expiry")) || undefined,
                      }
                    : {}),
                },
              });
            } else if (action === "APPROVE" || action === "REJECT")
              send.mutate({
                route: "inspect",
                command: { ...common, passed: action === "APPROVE" },
              });
            else
              send.mutate({
                route: "report",
                command: {
                  ...common,
                  stepId: action === "CANCEL" ? undefined : task?.id,
                  action,
                },
              });
          }}
        >
          {action === "START" && task?.position === 1 && (
            <p>O início baixa todos os lotes reservados para esta ordem.</p>
          )}
          {action === "CANCEL" && (
            <p>O cancelamento libera os recursos e as reservas desta ordem.</p>
          )}
          {action === "REJECT" && (
            <p>A reprovação abre uma ocorrência e mantém o lote bloqueado.</p>
          )}
          {action === "REWORK" && (
            <p>O retrabalho manual mantém o lote bloqueado até a reinspeção.</p>
          )}
          {action === "FINISH_REWORK" && (
            <label>
              Custo do retrabalho (centavos)
              <input type="number" name="extra" required min={0} max={1e12} />
            </label>
          )}
          {action === "SCRAP" && (
            <p role="alert">
              Confirme a baixa definitiva de {output?.good} unidades do lote{" "}
              {output?.lot}. O saldo bloqueado será descartado.
            </p>
          )}
          {action === "ACCEPT" && (
            <p>
              A reinspeção libera as {output?.good} unidades do lote{" "}
              {output?.lot}.
            </p>
          )}
          {action === "CLOSE" && (
            <>
              <p className="col-span-full">
                A soma de unidades boas e refugo deve ser {order.quantity}. O
                lote entra bloqueado no endereço principal da fábrica. Preencha
                o lote quando houver unidades boas.
              </p>
              <label>
                Unidades boas
                <input
                  name="good"
                  type="number"
                  required
                  min={0}
                  max={order.quantity}
                  defaultValue={order.quantity}
                />
              </label>
              <label>
                Refugo
                <input
                  name="scrap"
                  type="number"
                  required
                  min={0}
                  max={order.quantity}
                  defaultValue={0}
                />
              </label>
              <label>
                Transformação (centavos)
                <input name="cost" type="number" required min={0} max={1e12} />
              </label>
              <label>
                Lote acabado
                <input name="lot" maxLength={64} pattern="[A-Z0-9_\-]{1,64}" />
              </label>
              <label>
                Validade do lote
                <input type="date" name="expiry" />
              </label>
            </>
          )}
          <label>
            Justificativa da operação
            <input name="reason" maxLength={200} required pattern=".*\S.*" />
          </label>
          <button className="primary" disabled={send.isPending}>
            Confirmar ação
          </button>
          <button
            type="button"
            disabled={send.isPending}
            onClick={() => choose(undefined)}
          >
            Voltar
          </button>
          {send.error && (
            <p role="alert" className="col-span-full">
              {send.error.message} Atualize a ordem e confira o calendário.
            </p>
          )}
        </form>
      )}
      {output && (
        <div className="operation">
          <div>
            <h2>
              {output.lot ?? "Sem lote"} ·{" "}
              {currentQuality
                ? resolution[currentQuality]
                : verdicts[output.verdict]}
            </h2>
            <p>
              {output.good} boas · {output.scrap} de refugo
            </p>
            {output.incidentId && (
              <p role="alert">
                Ocorrência {output.incidentId} · {output.reason}
              </p>
            )}
          </div>
          <div>
            <b>
              Total gerencial{" "}
              {currency(
                output.materialCents + output.conversionCents + extraCost,
              )}
            </b>
            <p>
              Materiais a custo padrão {currency(output.materialCents)} ·
              Transformação {currency(output.conversionCents)}
              {extraCost > 0 && <> · Retrabalho {currency(extraCost)}</>}
            </p>
          </div>
        </div>
      )}
      {qualityHistory.length > 0 && (
        <div className="overflow-x-auto">
          <table aria-label="Histórico da ocorrência">
            <thead>
              <tr>
                <th>Revisão</th>
                <th>Resultado</th>
                <th>Hora UTC</th>
                <th>Motivo</th>
                <th>Custo</th>
              </tr>
            </thead>
            <tbody>
              {qualityHistory.map((q) => (
                <tr key={q.version}>
                  <td>{q.version}</td>
                  <td>{resolution[q.action]}</td>
                  <td>{instant(q.occurredAt)}</td>
                  <td>{q.reason}</td>
                  <td>{currency(q.costCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-6 py-3 text-sm">
            Os indicadores preservam o resultado da primeira inspeção.
          </p>
        </div>
      )}
      {query.data.indicators && (
        <ProductionMetrics data={query.data.indicators} />
      )}
      {inputs.length > 0 && (
        <>
          <header>
            <h2>Genealogia dos insumos</h2>
          </header>
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Lote</th>
                  <th>Quantidade</th>
                  <th>Movimento de consumo</th>
                </tr>
              </thead>
              <tbody>
                {inputs.map((i) => (
                  <tr key={i.stockId}>
                    <td>{i.sku}</td>
                    <td>{i.lot}</td>
                    <td>{i.quantity}</td>
                    <td className="font-mono">
                      {i.consumeId ??
                        (order.stage === "CANCELLED"
                          ? "Reserva liberada"
                          : "Reservado")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
