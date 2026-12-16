import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, RefreshCw } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
import "./gantt.css";
import ReleasePanel from "./ReleasePanel";

type Model = components["schemas"];
type Full<T> = T extends (infer U)[]
  ? Full<U>[]
  : T extends object
    ? { [P in keyof T]-?: Full<T[P]> }
    : T;
type Detail = Full<Model["ScheduleDetail"]>;
type Job = Required<Model["ScheduleJob"]>;
const path = "manufacturing/schedules";
const state: Record<string, string> = {
  SUCCEEDED: "Calculada",
  INFEASIBLE: "Inviável",
  QUEUED: "Na fila",
  TIMED_OUT: "Tempo esgotado",
};
const clock = (time: number) => new Date(time).toISOString().slice(11, 19);
function Chart({ data }: { data: Detail }) {
  const { job, input, proposal, orders } = data;
  const [compare, toggle] = useState(false);
  const [expanded, expand] = useState(false);
  const [active, focus] = useState("");
  const origin = Date.parse(job.origin);
  const at = (s: number) => origin + s * 1000;
  const timestamp = (s: number) =>
    new Date(at(s)).toLocaleString("pt-BR", {
      timeZone: "UTC",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  if (job.state === "QUEUED")
    return <p role="status">Aguardando a programação das máquinas…</p>;
  if (!proposal || job.state === "TIMED_OUT")
    return (
      <p role="alert">
        O tempo da execução se esgotou. Tente novamente com menos operações.
      </p>
    );
  const slots = (compare ? proposal.baselineSlots : proposal.slots)
    .slice()
    .sort((a, b) => a.start - b.start || a.machine.localeCompare(b.machine));
  const labels = new Map(
    orders.flatMap((order, index) =>
      order.steps.map((step) => [step.id, { order, step, index }] as const),
    ),
  );
  const selected = slots.find((s) => s.operation === active) ?? slots[0];
  const score = compare ? proposal.baseline : proposal.score;
  const finish = score?.makespanS ?? input.horizon;
  const start = expanded ? 0 : (slots[0]?.start ?? 0);
  const end = expanded ? input.horizon : finish;
  const duration = end - start;
  const position = (a: number, b: number) => ({
    left: ((Math.max(start, a) - start) * 100) / duration + "%",
    width: ((Math.min(end, b) - Math.max(start, a)) * 100) / duration + "%",
  });
  const status =
    proposal.status === "OPTIMAL"
      ? "Ótimo comprovado"
      : proposal.status === "FEASIBLE"
        ? "Viável"
        : "Inviável";
  const info = selected && labels.get(selected.operation);
  return (
    <>
      <header>
        <div>
          <p className="eyebrow">
            {job.repairId ? "Replanejamento" : "Proposta"} V{job.revision} ·{" "}
            {status}
          </p>
          <h2>Ocupação das máquinas</h2>
          <p>
            {timestamp(start)} – {timestamp(end)} UTC · {orders.length}{" "}
            {orders.length === 1 ? "ordem" : "ordens"} · {slots.length}{" "}
            {slots.length === 1 ? "operação" : "operações"}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {score && (
            <button aria-pressed={expanded} onClick={() => expand(!expanded)}>
              {expanded ? "Ajustar às operações" : "Horizonte completo"}
            </button>
          )}
          {proposal.baseline && (
            <button aria-pressed={compare} onClick={() => toggle(!compare)}>
              {compare ? "Voltar à proposta" : "Comparar com EDD"}
            </button>
          )}
        </div>
      </header>
      {score ? (
        <div className="gantt-metrics">
          <span>
            {compare
              ? "Referência EDD"
              : proposal.selected === "CP_SAT"
                ? "CP-SAT"
                : "EDD selecionado"}{" "}
            · {proposal.durationMs} ms
          </span>
          <span>
            Duração <b>{score.makespanS} s</b>
          </span>
          <span>
            Atraso total <b>{score.tardinessS} s</b>
          </span>
          <span>
            Preparação <b>{slots.reduce((sum, s) => sum + s.setupS, 0)} s</b>
          </span>
          {proposal.reason === "TIME_LIMIT" && (
            <span>Limite de tempo atingido</span>
          )}
        </div>
      ) : (
        <p role="alert">
          Nenhum cronograma viável para {orders.map((o) => o.code).join(", ")}.
          Revise os turnos, as paradas, as capacidades e os prazos obrigatórios.
        </p>
      )}
      <div className="overflow-x-auto">
        <div className="gantt" role="group" aria-label="Gantt por máquina">
          <div className="gantt-row">
            <span>Máquina</span>
            <div className="flex justify-between">
              {[0, 1, 2, 3, 4].map((i) => {
                const t = start + Math.floor((duration * i) / 4);
                return (
                  <span key={i}>
                    {duration >= 86400
                      ? timestamp(t).slice(0, 12)
                      : clock(at(t))}
                  </span>
                );
              })}
            </div>
          </div>
          {input.machines.map((m) => (
            <div key={m.id} className="gantt-row">
              <span title={"Capacidade de " + m.capacity}>{m.id}</span>
              <div className="track">
                {m.shifts
                  .filter((w) => w.start < end && w.end > start)
                  .map((w) => (
                    <i
                      key={w.start}
                      className="shift"
                      style={position(w.start, w.end)}
                    />
                  ))}
                {m.unavailable
                  .filter((w) => w.start < end && w.end > start)
                  .map((w, i) => (
                    <i
                      key={i}
                      className="downtime"
                      title={
                        "Parada de " +
                        timestamp(w.start) +
                        " até " +
                        timestamp(w.end)
                      }
                      style={position(w.start, w.end)}
                    />
                  ))}
                {slots
                  .filter((s) => s.machine === m.id)
                  .map((s) => {
                    const { order, step, index } = labels.get(s.operation)!;
                    const caption = order.code + " · " + step.position;
                    const title =
                      caption +
                      " em " +
                      s.machine +
                      " de " +
                      timestamp(s.start) +
                      " até " +
                      timestamp(s.end);
                    return (
                      <button
                        key={s.operation}
                        title={title}
                        aria-label={title}
                        aria-pressed={s.operation === selected?.operation}
                        onClick={() => focus(s.operation)}
                        className={"slot shade-" + (index % 4)}
                        style={position(s.start, s.end)}
                      >
                        {s.setupS > 0 && (
                          <i
                            className="prep"
                            style={{
                              width: (s.setupS * 100) / (s.end - s.start) + "%",
                            }}
                          />
                        )}
                        <span>{caption}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="gantt-key">
        <span>Turno</span>
        <span>Preparação</span>
        <span>Parada</span>
        <span>Fora do turno</span>
      </div>
      {info && selected && (
        <div aria-live="polite" className="operation">
          <div>
            <h2>
              {info.order.code} · Operação {info.step.position}
            </h2>
            <p>
              {info.order.quantity} × {info.order.sku} · Lista V
              {info.order.bomVersion} · {info.step.center} / {selected.machine}
            </p>
          </div>
          <div>
            <b>
              {timestamp(selected.start)} – {timestamp(selected.end)} UTC
            </b>
            <p>
              {selected.setupS} s de preparação + {info.step.unitS} s por
              unidade
            </p>
          </div>
        </div>
      )}
      {slots.length > 0 && (
        <details className="detail">
          <summary>Consultar tabela de operações</summary>
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  {[
                    "Ordem",
                    "Etapa",
                    "Máquina",
                    "Início UTC",
                    "Fim UTC",
                    "Preparação",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {slots.map((s) => (
                  <tr key={s.operation}>
                    <td>
                      <button
                        className="link"
                        onClick={() => focus(s.operation)}
                      >
                        {labels.get(s.operation)?.order.code}
                      </button>
                    </td>
                    <td>{labels.get(s.operation)?.step.position}</td>
                    <td>{s.machine}</td>
                    <td>{timestamp(s.start)}</td>
                    <td>{timestamp(s.end)}</td>
                    <td>{s.setupS} s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <details className="detail">
        <summary>Parâmetros e integridade</summary>
        <p>
          {proposal.algorithmId} v{proposal.version} · Semente {input.seed} ·
          Limite {input.timeLimitMs} ms · Horizonte {input.horizon} s
        </p>
        <p className="break-all font-mono text-sm">SHA-256 {job.inputHash}</p>
      </details>
    </>
  );
}
export default function Gantt({
  tenant,
  siteId,
  requested,
  canOperate,
  onRelease,
}: {
  canOperate: boolean;
  onRelease: () => void;
  tenant: string;
  siteId: string;
  requested: string;
}) {
  const [page, turn] = useState(0);
  const [chosen, choose] = useState(requested);
  const list = useQuery({
    queryKey: ["schedules", tenant, siteId, page],
    queryFn: () =>
      api<Job[]>(path + "?siteId=" + siteId + "&page=" + page, tenant),
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.data?.some((j) => j.state === "QUEUED") ? 1500 : false,
  });
  const id = chosen || list.data?.[0]?.id;
  const detail = useQuery({
    queryKey: ["schedule", tenant, siteId, id],
    enabled: !!id,
    queryFn: () => api<Detail>(path + "/" + id + "?siteId=" + siteId, tenant),
    refetchInterval: (q) =>
      q.state.data?.job.state === "QUEUED" ? 1000 : false,
  });
  function change(n: number) {
    turn(n);
    choose("");
  }
  return (
    <section className="my-5">
      <header>
        <div>
          <h2>Histórico de programação</h2>
          <p>
            As propostas preservam o calendário do cálculo. A produção exige
            liberação.
          </p>
        </div>
        <div className="plan-picker flex gap-2 items-end flex-wrap">
          <button
            aria-label="Versões mais recentes"
            disabled={!page}
            onClick={() => change(page - 1)}
          >
            <ArrowLeft />
          </button>
          <label>
            Versão do plano
            <select value={id ?? ""} onChange={(e) => choose(e.target.value)}>
              {id && detail.data && !list.data?.some((j) => j.id === id) && (
                <option value={id}>
                  V{detail.data.job.revision} · {state[detail.data.job.state]}
                </option>
              )}
              {list.data?.map((j) => (
                <option key={j.id} value={j.id}>
                  V{j.revision} · {state[j.state]}
                  {j.repairId ? " · Revisão" : ""}
                </option>
              ))}
            </select>
          </label>
          <button
            aria-label="Versões anteriores"
            disabled={list.data?.length !== 20}
            onClick={() => change(page + 1)}
          >
            <ArrowRight />
          </button>
          <button
            aria-label="Atualizar planos"
            onClick={() => {
              void list.refetch();
              if (id) void detail.refetch();
            }}
          >
            <RefreshCw />
          </button>
        </div>
      </header>
      {list.isError || detail.isError ? (
        <p role="alert">
          Falha ao consultar a programação. Atualize os planos.
        </p>
      ) : list.isPending ? (
        <p>Consultando versões…</p>
      ) : !id ? (
        <p>Nenhuma proposta nesta página.</p>
      ) : detail.data ? (
        <>
          <Chart key={id} data={detail.data} />
          {detail.data.job.state === "SUCCEEDED" && (
            <ReleasePanel
              key={id}
              tenant={tenant}
              job={detail.data.job}
              canOperate={canOperate}
              onRelease={onRelease}
            />
          )}
        </>
      ) : (
        <p>Carregando cronograma…</p>
      )}
    </section>
  );
}
