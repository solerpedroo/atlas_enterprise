import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";

type Model = components["schemas"];
type Task = Required<Model["PickStep"]>;
type Props = {
  tenant: string;
  site: string;
  job: string;
  hash: string;
  current: boolean;
  writable: boolean;
  role: string;
};
type Action = {
  url: string;
  data:
    Model["StartWave"] | Model["PickScan"] | { siteId: string; reason: string };
};
const states: Record<string, string> = {
  READY: "A coletar",
  SHORT: "Falta em análise",
  STAGED: "Na pré-expedição",
  SHIPPED: "Expedida",
  CANCELLED: "Cancelada",
};
function Reason({ label }: { label: string }) {
  return (
    <label>
      {label}
      <input required name="reason" maxLength={200} pattern=".*\S.*" />
    </label>
  );
}
function Scan({
  task,
  operator,
  send,
  pending,
}: {
  task: Task;
  operator: boolean;
  send: (data: FormData, quantity: number) => void;
  pending: boolean;
}) {
  const [amount, change] = useState("");
  const shortage = amount !== "" && Number(amount) < task.quantity;
  return (
    <form
      aria-label="Conferir coleta"
      onSubmit={(e) => {
        e.preventDefault();
        send(new FormData(e.currentTarget), Number(amount));
      }}
    >
      <label>
        SKU lido
        <input name="sku" required maxLength={40} autoComplete="off" />
      </label>
      <label>
        Lote lido
        <input name="lot" required maxLength={64} autoComplete="off" />
      </label>
      <label>
        Quantidade encontrada
        <input
          type="number"
          required
          min={operator ? 0 : task.quantity}
          max={task.quantity}
          value={amount}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {shortage && operator && (
        <>
          <label>
            Contagem física do lote no endereço
            <input name="counted" type="number" min={0} required />
          </label>
          <p>
            Inclua as unidades encontradas na contagem. O lote permanece na
            origem até a revisão da falta.
          </p>
        </>
      )}
      <Reason label="Motivo da conferência" />
      <button className="primary" disabled={pending}>
        {shortage && operator ? "Registrar falta" : "Confirmar coleta"}
      </button>
    </form>
  );
}

export function PickTasks({
  tenant,
  site,
  job,
  hash,
  current,
  writable,
  role,
}: Props) {
  const root = "warehouse/picking/" + job;
  const base = ["stock", tenant, site];
  const cache = useQueryClient();
  const tasks = useQuery({
    queryKey: [...base, "picking", "tasks", job],
    queryFn: () => api<Task[]>(root + "/tasks?siteId=" + site, tenant),
    refetchInterval: 5000,
  });
  const retry = useRef({ signature: "", key: "" });
  const action = useMutation({
    mutationFn: ({ url, data }: Action) => {
      const signature = url + JSON.stringify(data);
      if (retry.current.signature !== signature)
        retry.current = { signature, key: crypto.randomUUID() };
      return api(url, tenant, data, retry.current.key);
    },
    onSettled: () => cache.invalidateQueries({ queryKey: base }),
  });
  const submit =
    (url: string, extra: object = {}) =>
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      action.mutate({
        url,
        data: {
          siteId: site,
          reason: String(new FormData(e.currentTarget).get("reason")),
          ...extra,
        },
      });
    };
  if (tasks.isPending) return <p>Consultando tarefas…</p>;
  if (tasks.isError) return <p role="alert">{tasks.error.message}</p>;
  const steps = tasks.data;
  const active = new Set<number>();
  return (
    <div className="wh-execution">
      <h3>Execução da separação</h3>
      {action.error && <p role="alert">{action.error.message}</p>}
      {!steps.length ? (
        writable && current ? (
          <form onSubmit={submit(root + "/start", { inputHash: hash })}>
            <Reason label="Motivo do início" />
            <button className="primary" disabled={action.isPending}>
              Iniciar separação
            </button>
          </form>
        ) : (
          <p>Sem tarefas iniciadas.</p>
        )
      ) : (
        steps.map((t) => {
          const next = !active.has(t.tour);
          if (t.state === "READY" || t.state === "SHORT") active.add(t.tour);
          return (
            <article key={t.id}>
              <header>
                <strong>
                  Percurso {t.tour} · Etapa {t.position} · {t.location}
                </strong>
                <b>{states[t.state]}</b>
              </header>
              <p>
                {t.sku} · Lote {t.lot} · {t.quantity} un. · Reserva{" "}
                {t.reservationId.slice(0, 8)}
              </p>
              {t.state === "READY" && next && writable && current && (
                <>
                  {t.countState === "STALE" && (
                    <p role="alert">
                      O saldo mudou. Confira novamente o lote e a quantidade.
                    </p>
                  )}
                  <Scan
                    key={t.version + "-" + t.stockVersion}
                    task={t}
                    operator={role === "WAREHOUSE"}
                    pending={action.isPending}
                    send={(f, quantity) =>
                      action.mutate({
                        url: root + "/tasks/" + t.id,
                        data: {
                          siteId: site,
                          sku: String(f.get("sku")),
                          lot: String(f.get("lot")),
                          quantity,
                          version: t.version,
                          stockVersion: t.stockVersion,
                          reason: String(f.get("reason")),
                          ...(f.has("counted")
                            ? { counted: Number(f.get("counted")) }
                            : {}),
                        },
                      })
                    }
                  />
                </>
              )}
              {t.state === "SHORT" && (
                <>
                  <p>
                    Foram encontradas {t.found} de {t.quantity} un. para a
                    coleta. Físico no endereço de {t.expected} para {t.counted}{" "}
                    un. · Diferença {t.counted - t.expected} un.
                  </p>
                  <p>
                    A aprovação ajusta o saldo e libera a reserva inteira{" "}
                    {t.reservationId}, inclusive as parcelas já separadas.
                  </p>
                  {role === "ADMIN" && writable && (
                    <form
                      key={t.countId}
                      onSubmit={submit(
                        "inventory/counts/" + t.countId + "/reconcile",
                        { reservationId: t.reservationId },
                      )}
                    >
                      <Reason label="Justificativa do ajuste" />
                      <button disabled={action.isPending}>
                        Aprovar ajuste e liberar reserva
                      </button>
                    </form>
                  )}
                </>
              )}
              {t.countState === "RECONCILED" && (
                <p>
                  Falta reconciliada. Saldo ajustado para {t.counted} un. na
                  revisão.
                </p>
              )}
            </article>
          );
        })
      )}
    </div>
  );
}
