import { useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, RefreshCw } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";

type Model = components["schemas"];
type Job = Required<Model["MaterialJob"]>;
type Period = Required<Model["MaterialPeriod"]>;
type Result = {
  job: Job;
  calculation?: Omit<Required<Model["Calculation"]>, "periods"> & {
    periods: Period[];
  };
};
const path = "manufacturing/runs";
const labels: Record<string, string> = {
  SUCCEEDED: "Calculado",
  QUEUED: "Na fila",
  TIMED_OUT: "Tempo esgotado",
  FAILED: "Falha",
};
function day(start: string, offset: number) {
  return new Date(Date.parse(start) + offset * 86400000).toLocaleDateString(
    "pt-BR",
    { timeZone: "UTC" },
  );
}
function Results({ result, tenant }: { result: Result; tenant: string }) {
  const { job, calculation } = result;
  const [page, turn] = useState(0);
  const [selection, choose] = useState<Period>();
  const request = useRef({ signature: "", key: "" });
  const canRelease =
    job.state === "SUCCEEDED" && calculation?.status === "CALCULATED";
  const sent = useQuery({
    queryKey: ["material-needs", tenant, job.id],
    enabled: canRelease,
    staleTime: 0,
    queryFn: () =>
      api<Required<Model["PublishedNeed"]>[]>(
        path + "/" + job.id + "/needs",
        tenant,
      ),
  });
  const send = useMutation({
    mutationFn: (body: Model["ReleaseNeed"]) => {
      const signature = JSON.stringify(body);
      if (signature !== request.current.signature)
        request.current = { signature, key: crypto.randomUUID() };
      return api(
        path + "/" + job.id + "/needs",
        tenant,
        body,
        request.current.key,
      );
    },
    onSuccess: async () => {
      choose(undefined);
      await sent.refetch();
    },
  });
  const released = (r: Period) =>
    sent.data?.some(
      (n) => n.sku === r.sku && day(job.startDay, r.day) === day(n.dueOn, 0),
    );
  if (job.state === "QUEUED")
    return <p role="status">Aguardando cálculo do motor…</p>;
  if (job.state !== "SUCCEEDED" || !calculation)
    return (
      <p role="alert">
        {labels[job.state]} · {job.failure}. Confira os dados, a vigência e o
        horizonte antes de tentar novamente.
      </p>
    );
  const rows = calculation.periods;
  return (
    <>
      <header>
        <div>
          <h2>Necessidades por dia</h2>
          <p>
            {day(job.startDay, 0)} a {day(job.startDay, job.horizon - 1)} ·{" "}
            {job.horizon} dias
          </p>
        </div>
        <span className="badge">
          {calculation.algorithmId} · v{calculation.version} ·{" "}
          {calculation.durationMs} ms
        </span>
      </header>
      {calculation.status === "REVIEW" && (
        <p role="alert">
          Há necessidades sem composição vigente ou com prazo insuficiente.
          Revise os períodos destacados.
        </p>
      )}
      {rows.length === 0 ? (
        <p>Nenhuma necessidade, entrada ou perda por validade no período.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="demand-table">
              <thead>
                <tr>
                  {[
                    "Produto",
                    "Data",
                    "Saldo inicial",
                    "Vencido",
                    "Previsto",
                    "Demanda",
                    "Falta líquida",
                    "Proposta",
                    "Liberar em",
                    "Saldo final",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * 20, page * 20 + 20).map((r) => (
                  <tr key={r.sku + "-" + r.day}>
                    <td className="font-mono">{r.sku}</td>
                    <td>{day(job.startDay, r.day)}</td>
                    <td>{r.opening}</td>
                    <td>{r.expired}</td>
                    <td>{r.scheduled}</td>
                    <td>{r.gross}</td>
                    <td>{r.net}</td>
                    <td>
                      <span
                        className={
                          r.warning
                            ? "text-[var(--bad)]"
                            : "text-[var(--accent)]"
                        }
                      >
                        {r.planned
                          ? (r.kind === "MAKE" ? "Produzir " : "Comprar ") +
                            r.planned
                          : "—"}
                      </span>
                      {canRelease &&
                        r.kind === "BUY" &&
                        sent.data &&
                        (released(r) ? (
                          <small className="block">Enviado a Compras</small>
                        ) : (
                          <button
                            className="link"
                            aria-label={"Encaminhar " + r.sku + " a Compras"}
                            disabled={send.isPending || r.planned > 1000000}
                            onClick={() => {
                              send.reset();
                              choose(r);
                            }}
                          >
                            Encaminhar
                          </button>
                        ))}
                      {r.bomId && (
                        <details>
                          <summary>Composição</summary>
                          <p className="max-w-44 whitespace-normal break-all">
                            {r.bomId}
                          </p>
                          <p>Iniciar {r.starts}</p>
                        </details>
                      )}
                      {r.warning && (
                        <p className="text-[var(--bad)]">
                          {r.warning === "LEAD_TIME"
                            ? "Prazo insuficiente"
                            : "Sem versão vigente"}
                          {r.unmet > 0 && " · faltam " + r.unmet}
                        </p>
                      )}
                    </td>
                    <td>
                      {r.releaseDay == null || !r.planned
                        ? "—"
                        : day(job.startDay, r.releaseDay)}
                    </td>
                    <td>{r.closing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 20 && (
            <footer>
              <button disabled={!page} onClick={() => turn(page - 1)}>
                Anterior
              </button>
              {page + 1} / {Math.ceil(rows.length / 20)}
              <button
                disabled={(page + 1) * 20 >= rows.length}
                onClick={() => turn(page + 1)}
              >
                Próxima
              </button>
            </footer>
          )}
        </>
      )}
      {sent.isError && (
        <p role="alert">
          {sent.error.message}
          <button onClick={() => void sent.refetch()}>Tentar novamente</button>
        </p>
      )}
      {selection && (
        <form
          className="edit"
          key={selection.sku + selection.day}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            send.mutate({
              sku: selection.sku,
              day: selection.day,
              reason: String(data.get("reason")).trim(),
            });
          }}
        >
          <div>
            <h2>
              {selection.sku} · {selection.planned}
            </h2>
            <p>Necessário até {day(job.startDay, selection.day)}</p>
          </div>
          <label>
            Motivo do envio
            <input name="reason" required maxLength={200} pattern=".*\S.*" />
          </label>
          <button className="primary" disabled={send.isPending}>
            Enviar a Compras
          </button>
          <button
            type="button"
            disabled={send.isPending}
            onClick={() => {
              choose(undefined);
              send.reset();
            }}
          >
            Cancelar
          </button>
        </form>
      )}
      {send.isError && (
        <p role="alert">
          {send.error.message} Recalcule se a demanda, os saldos ou os prazos
          mudaram.
        </p>
      )}
      {send.isSuccess && (
        <p role="status">
          Necessidade enviada. O comprador pode escolher uma oferta.
        </p>
      )}
      <div className="detail text-sm">
        <p>
          Projeção para este produto e seus componentes. Considera pedidos
          confirmados, planos informados e entradas previstas após inspeção. O
          cálculo não reserva recursos nem confirma capacidade ou prazos.
        </p>
        <details className="mt-3">
          <summary>Identificação do cálculo</summary>
          <p className="break-all">Execução · {job.id}</p>
          <p className="break-all">SHA-256 · {job.inputHash}</p>
        </details>
      </div>
    </>
  );
}

export default function MaterialPlan({
  tenant,
  siteId,
  productId,
}: {
  tenant: string;
  siteId: string;
  productId: string;
}) {
  const cache = useQueryClient();
  const key = ["material-runs", tenant, siteId, productId];
  const [selected, select] = useState("");
  const [page, turn] = useState(0);
  const retry = useRef({ key: "", body: "" });
  const history = useQuery({
    queryKey: [...key, page],
    queryFn: () =>
      api<Job[]>(
        path +
          "?" +
          new URLSearchParams({ siteId, productId, page: String(page) }),
        tenant,
      ),
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.state === "QUEUED") ? 1500 : false,
  });
  const id = selected || history.data?.[0]?.id;
  const detail = useQuery({
    queryKey: ["material-run", tenant, id],
    enabled: !!id,
    queryFn: () => api<Result>(path + "/" + id, tenant),
    refetchInterval: (q) =>
      q.state.data?.job.state === "QUEUED" ? 1000 : false,
  });
  const launch = useMutation({
    mutationFn: (r: Model["MaterialCommand"]) => {
      const body = JSON.stringify(r);
      if (body !== retry.current.body)
        retry.current = { body, key: crypto.randomUUID() };
      return api<Job>(path, tenant, r, retry.current.key);
    },
    onSuccess: async (job) => {
      retry.current.body = "";
      turn(0);
      select(job.id);
      await cache.invalidateQueries({ queryKey: key });
    },
  });
  const error = history.error ?? detail.error;
  function move(p: number) {
    turn(p);
    select("");
  }
  return (
    <>
      <form
        className="edit mb-5"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          launch.mutate({
            siteId,
            productId,
            horizon: Number(data.get("horizon")),
            reason: String(data.get("reason")).trim(),
          });
        }}
      >
        <label>
          Horizonte em dias
          <input
            type="number"
            name="horizon"
            min="1"
            max="366"
            defaultValue="14"
            required
          />
        </label>
        <label>
          Motivo do cálculo
          <input name="reason" maxLength={200} required pattern=".*\S.*" />
        </label>
        <button
          className="primary"
          disabled={launch.isPending || detail.data?.job.state === "QUEUED"}
        >
          <Calculator />
          Calcular necessidades
        </button>
      </form>
      {launch.error && <p role="alert">{launch.error.message}</p>}
      {error && (
        <p role="alert">
          {error.message}
          <button
            onClick={() => {
              void history.refetch();
              if (id) void detail.refetch();
            }}
          >
            Tentar novamente
          </button>
        </p>
      )}
      <div className="bom-layout">
        <section>
          <header>
            <h2>Meus cálculos</h2>
            <button
              aria-label="Atualizar cálculos"
              onClick={() => void history.refetch()}
            >
              <RefreshCw />
            </button>
          </header>
          {history.isPending && <p>Consultando histórico…</p>}
          {history.data?.length === 0 && <p>Nenhuma execução nesta página.</p>}
          {history.data?.map((j) => (
            <button
              key={j.id}
              className="bom-version"
              aria-pressed={j.id === id}
              onClick={() => select(j.id)}
            >
              <span>
                {j.id.slice(0, 8)} · {j.horizon} dias
              </span>
              <small>{labels[j.state]}</small>
            </button>
          ))}
          {(page > 0 || history.data?.length === 20) && (
            <footer>
              <button disabled={!page} onClick={() => move(page - 1)}>
                Anterior
              </button>
              <button
                disabled={history.data?.length !== 20}
                onClick={() => move(page + 1)}
              >
                Próxima
              </button>
            </footer>
          )}
        </section>
        <section>
          {detail.data ? (
            <Results tenant={tenant} result={detail.data} key={id} />
          ) : id ? (
            <p>Consultando resultado…</p>
          ) : (
            <p>
              Informe o horizonte e o motivo para calcular as necessidades de
              materiais da fábrica.
            </p>
          )}
        </section>
      </div>
    </>
  );
}
