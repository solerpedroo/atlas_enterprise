import { Loading } from "./QueryState";
import { useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock3,
  CircleAlert,
  History,
  RefreshCw,
  Play,
  ChevronRight,
  ChevronLeft,
  Activity,
} from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
type Job = Required<components["schemas"]["Job"]>;
export type Membership = Required<components["schemas"]["Membership"]>;
const states: Record<string, string> = {
  QUEUED: "Na fila",
  SUCCEEDED: "Concluído",
  FAILED: "Falhou",
};
const date = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "medium",
});
export function parseMasses(value: string) {
  const parts = value.split(",").map((item) => item.trim());
  if (
    parts.length > 100 ||
    parts.some(
      (item) => !/^\d+$/.test(item) || Number(item) < 1 || Number(item) > 1e9,
    )
  )
    throw new Error(
      "Informe até 100 massas inteiras entre 1 e 1.000.000.000 g, separadas por vírgula.",
    );
  return parts.map(Number);
}
export function Jobs({ member }: { member: Membership }) {
  const [page, setPage] = useState(0);
  const [value, setValue] = useState("1250, 750, 500");
  const [id, select] = useState("");
  const retry = useRef({ value: "", key: "" });
  const client = useQueryClient();
  const tenant = member.tenantId;
  const jobs = useQuery({
    queryKey: ["jobs", tenant, page],
    queryFn: () => api<Job[]>("jobs?page=" + page, tenant),
    refetchInterval: (q) =>
      q.state.data?.some((j) => j.state === "QUEUED") ? 1000 : false,
  });
  const submit = useMutation({
    mutationFn: () => {
      const body: components["schemas"]["Smoke"] = {
        massesG: parseMasses(value),
      };
      if (retry.current.value !== value)
        retry.current = { value, key: crypto.randomUUID() };
      return api<Job>("jobs/smoke", tenant, body, retry.current.key);
    },
    onSuccess: (j) => {
      retry.current.value = "";
      select(j.id);
      setPage(0);
      void client.invalidateQueries({ queryKey: ["jobs", tenant] });
    },
  });
  const selected =
    jobs.data?.find((j) => j.id === id) ??
    (id && submit.data?.id === id && page === 0 && jobs.isFetching
      ? submit.data
      : jobs.data?.[0]);
  return (
    <>
      <div className="heading">
        <div>
          <p className="eyebrow">Administração / Integrações</p>
          <h1>Execuções do motor</h1>
        </div>
        <button onClick={() => void jobs.refetch()} disabled={jobs.isFetching}>
          <RefreshCw />
          Atualizar
        </button>
      </div>
      {jobs.data && (
        <div
          className="job-summary"
          role="group"
          aria-label="Resumo da página atual"
        >
          {(
            [
              ["", "Nesta página", History],
              ["SUCCEEDED", "Concluídas", CheckCircle2],
              ["QUEUED", "Na fila", Clock3],
              ["FAILED", "Com falha", CircleAlert],
            ] as const
          ).map(([code, title, Icon]) => (
            <div key={title}>
              <Icon className={code} />
              <div>
                <span>{title}</span>
                <b>
                  {
                    jobs.data.filter((job) => !code || code === job.state)
                      .length
                  }
                </b>
              </div>
            </div>
          ))}
        </div>
      )}
      {member.role === "ADMIN" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit.mutate();
          }}
        >
          <div>
            <h2>Verificar integração</h2>
            <p>
              Separe as massas por vírgula. O motor calcula o peso total em
              gramas.
            </p>
          </div>
          <div className="flex items-end flex-wrap gap-3">
            <label>
              Massas em gramas
              <input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
                disabled={submit.isPending}
              />
            </label>
            <button className="primary" disabled={submit.isPending}>
              <Play />
              Executar
            </button>
          </div>
          {submit.error && <p role="alert">{submit.error.message}</p>}
        </form>
      )}
      <div className="split job-history">
        <section>
          <header>
            <h2>Histórico</h2>
            <small>Horário de Brasília</small>
          </header>
          {jobs.isPending ? (
            <Loading>Consultando execuções…</Loading>
          ) : jobs.isError ? (
            <p role="alert">{jobs.error.message}</p>
          ) : !jobs.data.length ? (
            <div className="empty">
              <History />
              <p>Nenhuma execução nesta página.</p>
              {page === 0 && member.role === "ADMIN" && (
                <small>Use Executar para verificar a integração.</small>
              )}
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Execução</th>
                  <th>Solicitação</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {jobs.data.map((job) => (
                  <tr
                    key={job.id}
                    className={job.id === selected?.id ? "selected" : ""}
                  >
                    <td>
                      <button
                        className="link"
                        aria-pressed={selected?.id === job.id}
                        onClick={() => select(job.id)}
                      >
                        {job.id.slice(0, 8)}
                      </button>
                    </td>
                    <td>{date.format(new Date(job.createdAt))}</td>
                    <td>
                      <span className={"badge " + job.state}>
                        {states[job.state] ?? job.state}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <footer>
            <button
              aria-label="Página anterior"
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
            </button>
            Página {page + 1}
            <button
              aria-label="Próxima página"
              disabled={jobs.data?.length !== 20}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </button>
          </footer>
        </section>
        <section aria-live="polite">
          <header>
            <h2>Resultado</h2>
            <Activity />
          </header>
          {selected ? (
            <div className="detail">
              <strong>
                {selected.totalG == null
                  ? "—"
                  : selected.totalG.toLocaleString("pt-BR") + " g"}
              </strong>
              <p>{selected.failure ?? states[selected.state]}</p>
              <dl>
                {Object.entries({
                  "ID da execução": selected.id,
                  Algoritmo: selected.algorithm,
                  "Tempo de cálculo":
                    selected.durationMs == null
                      ? "—"
                      : selected.durationMs + " ms",
                  "SHA-256 da entrada": selected.inputHash,
                }).map(([name, data]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{data}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <div className="empty">
              <Activity />
              <p>Selecione uma execução para conferir os dados.</p>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
