import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";

type Model = components["schemas"];
type Task = Required<Model["PutawayTask"]>;
type Option = Required<Model["BinOption"]>;
type Proposal = {
  task: Task;
  options: Option[];
  outflow30d: number;
  rejected: number;
};
type Props = {
  tenant: string;
  site: string;
  writable: boolean;
  inspect: (id: string) => void;
};
export function Putaway(props: Props) {
  const { site, tenant } = props;
  const [page, move] = useState(0);
  const [id, select] = useState("");
  const tasks = useQuery({
    queryKey: ["stock", tenant, site, "putaway", page],
    queryFn: () =>
      api<Task[]>("warehouse/putaway?siteId=" + site + "&page=" + page, tenant),
    refetchInterval: 15000,
  });
  const current = tasks.data?.find((t) => t.id === id) ?? tasks.data?.[0];
  return (
    <section className="wh-tasks">
      <details>
        <summary>Endereçar recebimentos · MAIN</summary>
        <div className="wh-info">
          {tasks.isPending ? (
            <p>Consultando recebimentos…</p>
          ) : tasks.isError ? (
            <p role="alert">{tasks.error.message}</p>
          ) : current ? (
            <>
              <label>
                Saldo na entrada
                <select
                  value={current.id}
                  onChange={(e) => select(e.target.value)}
                >
                  {tasks.data.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.sku} · {t.lot} · {t.available} livres de {t.physical}
                    </option>
                  ))}
                </select>
              </label>
              <Options {...props} key={current.id} id={current.id} />
            </>
          ) : (
            <p>Sem saldos de entrada nesta página.</p>
          )}
          {(page > 0 || tasks.data?.length === 50) && (
            <div className="flex gap-2">
              <button disabled={!page} onClick={() => move(page - 1)}>
                Página anterior
              </button>
              <button
                disabled={tasks.data?.length !== 50}
                onClick={() => move(page + 1)}
              >
                Próxima página
              </button>
            </div>
          )}
        </div>
      </details>
    </section>
  );
}

function Options({ id, ...props }: Props & { id: string }) {
  const { tenant, site } = props;
  const query = useQuery({
    queryKey: ["stock", tenant, site, "suggestions", id],
    queryFn: () =>
      api<Proposal>("warehouse/putaway/" + id + "?siteId=" + site, tenant),
    retry: false,
    refetchInterval: 15000,
  });
  if (query.isPending) return <p>Verificando posições compatíveis…</p>;
  if (query.isError)
    return <p role="alert">{query.error.message} Atualize a fila.</p>;
  const { task, options, rejected, outflow30d } = query.data;
  return (
    <>
      <p>
        {task.sku} · Lote {task.lot} · {task.available} livres · {task.blocked}{" "}
        bloqueados · {task.reserved} reservados
      </p>
      {!task.available ? (
        <p>
          Sem saldo livre elegível. Confira inspeção, validade, cadastro e
          reservas.
        </p>
      ) : (
        <>
          <p>
            Saídas em 30 dias · {outflow30d}. A proposta prioriza quantidade,
            proximidade da doca e níveis baixos para maior giro. Distância
            estimada em linha retangular, com origem no canto da planta se não
            houver doca.
          </p>
          {!options.length ? (
            <p>Sem espaço compatível entre as posições disponíveis.</p>
          ) : (
            <div className="wh-table">
              <table>
                <thead>
                  <tr>
                    <th>Posição</th>
                    <th>Nível</th>
                    <th>Distância</th>
                    <th>Quantidade</th>
                  </tr>
                </thead>
                <tbody>
                  {options.map((o) => (
                    <tr key={o.destination}>
                      <td>
                        <button
                          className="link"
                          onClick={() => props.inspect(o.destination)}
                        >
                          {o.code}
                        </button>
                      </td>
                      <td>{o.tier}</td>
                      <td>{(o.distanceMm / 1000).toLocaleString("pt-BR")} m</td>
                      <td>{o.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rejected > 0 && <p>Posições recusadas nesta revisão · {rejected}</p>}
          {props.writable && (options.length > 0 || rejected > 0) && (
            <Decision
              {...props}
              proposal={query.data}
              key={[
                task.id,
                task.version,
                task.stockVersion,
                task.layoutRevision,
                ...options.map((o) => o.destination + ":" + o.quantity),
              ].join("/")}
            />
          )}
        </>
      )}
    </>
  );
}
function Decision({
  tenant,
  site,
  inspect,
  proposal: { task, options, rejected },
}: Props & { proposal: Proposal }) {
  const [reason, explain] = useState("");
  const [destination, choose] = useState(options[0]?.destination ?? "");
  const [key] = useState(() => crypto.randomUUID());
  const selected = options.find((o) => o.destination === destination);
  const cache = useQueryClient();
  const refresh = () =>
    cache.invalidateQueries({ queryKey: ["stock", tenant, site] });
  const mutation = useMutation({
    mutationFn: (action: "ACCEPT" | "REJECT" | "RESET") => {
      const data: Model["PutawayCommand"] = {
        siteId: site,
        action,
        version: task.version,
        stockVersion: task.stockVersion,
        layoutRevision: task.layoutRevision,
        reason: reason.trim(),
        destination: action === "RESET" ? undefined : destination,
        quantity: action === "RESET" ? 0 : selected?.quantity,
      };
      return api("warehouse/putaway/" + task.id, tenant, data, key);
    },
    onSuccess: async (_, action) => {
      if (action === "ACCEPT") inspect(destination);
      await refresh();
    },
  });
  const disabled = !reason.trim() || mutation.isPending || mutation.isSuccess;
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      {selected && (
        <label>
          Posição proposta
          <select value={destination} onChange={(e) => choose(e.target.value)}>
            {options.map((o) => (
              <option value={o.destination} key={o.destination}>
                {o.code} · {o.quantity}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Motivo da decisão
        <input
          value={reason}
          onChange={(e) => explain(e.target.value)}
          maxLength={200}
          required
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {selected && (
          <>
            <button
              className="primary"
              disabled={disabled}
              onClick={() => mutation.mutate("ACCEPT")}
            >
              Confirmar {selected.quantity} em {selected.code}
            </button>
            <button
              disabled={disabled}
              onClick={() => mutation.mutate("REJECT")}
            >
              Recusar posição
            </button>
          </>
        )}
        {rejected > 0 && (
          <button disabled={disabled} onClick={() => mutation.mutate("RESET")}>
            Reconsiderar recusadas
          </button>
        )}
      </div>
      {mutation.isError && (
        <>
          <p role="alert">{mutation.error.message}</p>
          <button type="button" onClick={() => void refresh()}>
            Atualizar propostas
          </button>
        </>
      )}
    </form>
  );
}
