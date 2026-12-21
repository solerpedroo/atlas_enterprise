import QuayForecast from "./QuayForecast";
import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, RefreshCw } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";

type M = components["schemas"];
type Run = Required<M["QuayRun"]>;
type Service = Required<M["ServiceOrder"]>;
type Props = {
  tenant: string;
  site: string;
  zone: string;
  write: boolean;
  admin: boolean;
  calls: Required<M["PortCall"]>[];
  boxes: Required<M["PortContainer"]>[];
  names: Map<string, string>;
};
const root = "port/quay";
const states: Record<string, string> = {
  QUEUED: "Em cálculo",
  SUCCEEDED: "Proposta calculada",
  INFEASIBLE: "Inviável",
  TIMED_OUT: "Limite de tempo atingido",
};

export default function Quay({
  tenant,
  site,
  zone,
  write,
  admin,
  calls,
  boxes,
  names,
}: Props) {
  const [page, go] = useState(0);
  const [editing, edit] = useState(false);
  const [batch, setBatch] = useState<Service[]>([]);
  const [decision, decide] = useState("");
  const [message, tell] = useState("");
  const key = ["quay", tenant, site];
  const history = useQuery({
    queryKey: [...key, page],
    queryFn: () =>
      api<Run[]>(root + "?siteId=" + site + "&page=" + page, tenant),
    refetchInterval: (query) =>
      query.state.data?.some((r) => r.state === "QUEUED") ? 1200 : 15000,
  });
  const cache = useQueryClient();
  const last = useRef<{ payload: string; id: string } | null>(null);
  const save = useMutation({
    mutationFn: async ({
      reason,
      runId,
    }: {
      reason: string;
      runId?: string;
    }) => {
      const body = runId
        ? ({ siteId: site, runId, reason } satisfies M["QuayApproval"])
        : ({
            siteId: site,
            services: batch,
            reason,
          } satisfies M["QuayRequest"]);
      const payload = JSON.stringify(body);
      if (last.current?.payload !== payload)
        last.current = { payload, id: crypto.randomUUID() };
      await api(
        root + (runId ? "/approve" : ""),
        tenant,
        body,
        last.current.id,
      );
      return runId;
    },
    onSuccess: async (runId) => {
      if (!runId) {
        setBatch([]);
        edit(false);
        go(0);
      }
      decide("");
      tell(
        runId ? "Agenda aprovada. Recursos reservados." : "Cálculo solicitado.",
      );
      await cache.invalidateQueries({ queryKey: key });
    },
  });
  const date = new Intl.DateTimeFormat("pt-BR", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "medium",
  });
  const callNames = new Map(calls.map((c) => [c.id, c.code]));
  const containerNames = new Map(boxes.map((b) => [b.id, b.code]));
  const staged = new Set(batch.flatMap((b) => b.containerIds));
  return (
    <section className="quay">
      <header>
        <div>
          <h2>Agenda de cais</h2>
          <p>Berços e guindastes · Horários em {zone}</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => history.refetch()}
            disabled={history.isFetching}
          >
            <RefreshCw />
            Recarregar agenda
          </button>
          {write && !editing && (
            <button
              onClick={() => {
                edit(true);
                tell("");
                decide("");
                save.reset();
              }}
            >
              <CalendarDays />
              Planejar escalas
            </button>
          )}
        </div>
      </header>
      {editing && (
        <div className="detail">
          <p>
            Inclua uma ou mais escalas futuras. A ordem dos contêineres na lista
            define a sequência de içamento.
          </p>
          <form
            aria-label="Incluir escala"
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              const callId = String(fields.get("call"));
              const containerIds = fields.getAll("boxes").map(String);
              setBatch([
                ...batch,
                {
                  callId,
                  containerIds,
                  secondsPerLift: Number(fields.get("seconds")),
                },
              ]);
              e.currentTarget.reset();
            }}
          >
            <label>
              Escala solicitada
              <select name="call" required>
                <option value="">Selecione</option>
                {calls
                  .filter(
                    (c) =>
                      !batch.some((b) => b.callId === c.id) &&
                      Date.parse(c.startsAt) > Date.now(),
                  )
                  .map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.code} · {names.get(c.vesselId)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Contêineres na ordem da lista
              <select name="boxes" required multiple>
                {boxes
                  .filter((b) => !staged.has(b.id))
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.feet} pés
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Segundos por içamento
              <input
                name="seconds"
                type="number"
                min="1"
                max="86400"
                defaultValue={120}
                required
              />
            </label>
            <button disabled={save.isPending || batch.length >= 32}>
              Incluir na proposta
            </button>
          </form>
          {batch.map((b) => (
            <div key={b.callId} className="heading">
              <p>
                {callNames.get(b.callId)} ·{" "}
                {b.containerIds.map((id) => containerNames.get(id)).join(" → ")}{" "}
                · {b.secondsPerLift} s por unidade
              </p>
              <button
                disabled={save.isPending}
                onClick={() => setBatch(batch.filter((x) => x !== b))}
              >
                Remover escala
              </button>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({
                reason: String(new FormData(e.currentTarget).get("reason")),
              });
            }}
          >
            <label>
              Motivo do cálculo
              <input required name="reason" maxLength={200} />
            </label>
            <button
              disabled={save.isPending}
              type="button"
              onClick={() => {
                setBatch([]);
                edit(false);
                save.reset();
              }}
            >
              Cancelar
            </button>
            <button
              className="primary"
              disabled={!batch.length || save.isPending}
            >
              Calcular agenda
            </button>
          </form>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {save.error && <p role="alert">{save.error.message}</p>}
      {history.error ? (
        <p role="alert">{history.error.message}</p>
      ) : history.isPending ? (
        <p role="status">Lendo agenda…</p>
      ) : !history.data.length ? (
        <p>Sem cálculos nesta página.</p>
      ) : (
        history.data.map((run) => {
          const p = run.result;
          const instant = (seconds: number) =>
            date.format(Date.parse(run.originAt) + seconds * 1000);
          return (
            <details key={run.id}>
              <summary>
                {run.approved ? "Aprovada" : states[run.state]} ·{" "}
                {date.format(new Date(run.createdAt))} ·{" "}
                {run.services.map((s) => callNames.get(s.callId)).join(", ")}
              </summary>
              <div className="detail">
                {run.services.map((s) => (
                  <p key={s.callId}>
                    {callNames.get(s.callId)} ·{" "}
                    {s.containerIds
                      .map((id) => containerNames.get(id))
                      .join(" → ")}{" "}
                    · {s.secondsPerLift} s por unidade
                  </p>
                ))}
                {p && (
                  <>
                    <p>
                      {p.status === "OPTIMAL"
                        ? "Ótimo comprovado"
                        : p.status === "FEASIBLE"
                          ? "Viável"
                          : p.status === "INFEASIBLE"
                            ? "Sem agenda viável"
                            : "Sem solução conhecida"}{" "}
                      ·{" "}
                      {p.selected === "CP_SAT"
                        ? "CP-SAT"
                        : p.selected === "FIRST_AVAILABLE"
                          ? "Primeira janela disponível"
                          : "Nenhuma alternativa"}{" "}
                      · {p.durationMs} ms
                    </p>
                    <p>
                      Espera da referência{" "}
                      {p.baselineScore
                        ? p.baselineScore.waitingS + " s"
                        : "indisponível"}{" "}
                      · Espera selecionada{" "}
                      {p.score ? p.score.waitingS + " s" : "indisponível"} ·{" "}
                      {p.score?.movements ?? 0} movimentos planejados
                    </p>
                    {!!p.allocations?.length && (
                      <div className="port-scroll">
                        <table aria-label="Agenda calculada">
                          <thead>
                            <tr>
                              {[
                                "Escala",
                                "Berço",
                                "Guindaste",
                                "Início",
                                "Fim",
                              ].map((k) => (
                                <th key={k}>{k}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {p.allocations.map((s) => (
                              <tr key={s.call}>
                                <td>{callNames.get(s.call!)}</td>
                                <td>{names.get(s.berth!)}</td>
                                <td>{names.get(s.crane!)}</td>
                                <td>{instant(s.start!)}</td>
                                <td>{instant(s.end!)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
                <small>ALG-07 · {run.inputHash}</small>
                {run.approved && (
                  <QuayForecast
                    tenant={tenant}
                    site={site}
                    zone={zone}
                    calls={run.services.map((s) => ({
                      id: s.callId,
                      code: callNames.get(s.callId) ?? s.callId,
                    }))}
                  />
                )}
                {admin &&
                  write &&
                  !editing &&
                  !run.approved &&
                  !run.ownRequest &&
                  run.state === "SUCCEEDED" &&
                  (decision === run.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        save.mutate({
                          runId: run.id,
                          reason: String(
                            new FormData(e.currentTarget).get("reason"),
                          ),
                        });
                      }}
                    >
                      <label>
                        Motivo da aprovação
                        <input name="reason" maxLength={200} required />
                      </label>
                      <button
                        type="button"
                        disabled={save.isPending}
                        onClick={() => decide("")}
                      >
                        Cancelar
                      </button>
                      <button className="primary" disabled={save.isPending}>
                        Confirmar reserva
                      </button>
                    </form>
                  ) : (
                    <button
                      onClick={() => {
                        decide(run.id);
                        tell("");
                        save.reset();
                      }}
                    >
                      Aprovar agenda
                    </button>
                  ))}
              </div>
            </details>
          );
        })
      )}
      <footer>
        <button disabled={!page} onClick={() => go(page - 1)}>
          Anterior
        </button>
        Página {page + 1}
        <button
          disabled={history.data?.length !== 10}
          onClick={() => go(page + 1)}
        >
          Próxima
        </button>
      </footer>
    </section>
  );
}
