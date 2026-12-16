import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import type { components } from "./schema";
import type { Place } from "./warehouseScene";
import { api } from "./session";
import { PickTasks } from "./PickTasks";

type Model = components["schemas"];
type Source = Required<Model["PickSource"]>;
type Job = Required<Model["PickJob"]>;
const point = z.object({ x: z.int().nonnegative(), z: z.int().nonnegative() });
const tour = z.object({
  tasks: z.array(z.guid()),
  distanceMm: z.int().nonnegative(),
  massG: z.int().positive(),
  volumeMm3: z.int().positive(),
  path: z.array(z.int().nonnegative()).min(1).max(30000),
});
const plan = z.object({
  distanceMm: z.int().nonnegative(),
  tours: z.array(tour),
  omitted: z.array(
    z.object({ task: z.guid(), reason: z.enum(["CAPACITY", "UNREACHABLE"]) }),
  ),
});
const detail = z.object({
  job: z.object({
    id: z.guid(),
    siteId: z.guid(),
    layoutRevision: z.int(),
    state: z.string(),
    inputHash: z.string(),
  }),
  graph: z.object({
    nodes: z.array(point).max(2048),
    maxMassG: z.int(),
    maxVolumeMm3: z.int(),
  }),
  sources: z.array(
    z.object({
      movementId: z.guid(),
      location: z.string(),
      lot: z.string(),
      sku: z.string(),
      quantity: z.int(),
    }),
  ),
  result: z
    .object({
      baseline: plan.nullish(),
      proposal: plan.nullish(),
      termination: z.string(),
      selected: z.string(),
      inputHash: z.string(),
    })
    .nullish(),
});
export type PickRoute = {
  job: string;
  revision: number;
  points: z.infer<typeof point>[];
  number: number;
  distanceMm: number;
};
type Props = {
  tenant: string;
  site: string;
  revision: number;
  writable: boolean;
  role: string;
  stages: Place[];
  display: (route?: PickRoute) => void;
};
const states: Record<string, string> = {
  QUEUED: "Calculando",
  SUCCEEDED: "Viável",
  PARTIAL: "Parcial",
  TIMED_OUT: "Sem solução no limite",
};
const path = "warehouse/picking";
const meters = (mm: number) => (mm / 1000).toLocaleString("pt-BR") + " m";

export function Picking(props: Props) {
  const [open, show] = useState(false);
  return (
    <section className="wh-tasks">
      <details onToggle={(e) => show(e.currentTarget.open)}>
        <summary>Planejar separação por reserva</summary>
        {open && <Planner {...props} />}
      </details>
    </section>
  );
}

function Planner({
  tenant,
  site,
  revision,
  writable,
  role,
  stages,
  display,
}: Props) {
  const [page, move] = useState(0),
    [history, browse] = useState(0);
  const [selected, choose] = useState<string[]>([]);
  const [wanted, select] = useState("");
  const base = ["stock", tenant, site, "picking"];
  const cache = useQueryClient();
  const args = "?siteId=" + site;
  const rows = useQuery({
    queryKey: [...base, "sources", page],
    queryFn: () =>
      api<Source[]>(path + "/sources" + args + "&page=" + page, tenant),
    refetchInterval: 15000,
  });
  const jobs = useQuery({
    queryKey: [...base, "runs", history],
    queryFn: () => api<Job[]>(path + args + "&page=" + history, tenant),
    refetchInterval: (query) =>
      query.state.data?.some((j) => j.state === "QUEUED") ? 1300 : 15000,
  });
  const id = wanted || jobs.data?.[0]?.id;
  const run = useQuery({
    queryKey: [...base, "detail", id],
    enabled: !!id,
    queryFn: async () => {
      const value = detail.parse(
        await api<unknown>(path + "/" + id + args, tenant),
      );
      if (
        value.job.id !== id ||
        value.job.siteId !== site ||
        (value.result && value.result.inputHash !== value.job.inputHash)
      )
        throw new Error("A proposta não corresponde ao cálculo.");
      return value;
    },
    refetchInterval: (q) =>
      q.state.data?.job.state === "QUEUED" ? 1100 : false,
  });
  const send = useMutation({
    mutationFn: (body: Model["PickCommand"]) =>
      api<Job>(path, tenant, body, crypto.randomUUID()),
    onSuccess: async (data) => {
      browse(0);
      select(data.id);
      display();
      choose([]);
      await cache.invalidateQueries({ queryKey: base });
    },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    send.mutate({
      siteId: site,
      layoutRevision: revision,
      movements: selected,
      staging: String(f.get("stage")),
      maxMassG: Number(f.get("mass")),
      maxVolumeMm3: Number(f.get("volume")) * 1000000,
      reason: String(f.get("reason")),
    });
  }
  const data = run.data,
    result = data?.result;
  const label = (key: string) => {
    const s = data?.sources.find((r) => r.movementId === key);
    return s
      ? s.location + " · " + s.sku + " · " + s.lot + " × " + s.quantity
      : key;
  };
  const reason = rows.error ?? jobs.error ?? run.error ?? send.error;
  return (
    <div className="wh-info">
      <p>
        Selecione as parcelas reservadas em racks. Cada percurso começa e
        termina no acesso à área de pré-expedição. O cálculo preserva os saldos.
      </p>
      {reason && <p role="alert">{reason.message}</p>}
      {rows.isPending ? (
        <p>Consultando reservas…</p>
      ) : !rows.data?.length ? (
        <p>Nenhuma reserva elegível nesta página.</p>
      ) : (
        <div className="wh-table">
          <table>
            <thead>
              <tr>
                <th>Parcela</th>
                <th>SKU · Lote</th>
                <th>Quantidade</th>
                <th>Massa (g)</th>
                <th>Volume (mm³)</th>
                <th>Reserva</th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((r) => (
                <tr key={r.movementId}>
                  <td>
                    <label className="wh-check">
                      {writable && (
                        <input
                          type="checkbox"
                          checked={selected.includes(r.movementId)}
                          onChange={(e) =>
                            choose(
                              e.target.checked
                                ? [...selected, r.movementId]
                                : selected.filter((x) => x !== r.movementId),
                            )
                          }
                        />
                      )}
                      {r.location}
                    </label>
                  </td>
                  <td>
                    {r.sku} · {r.lot}
                  </td>
                  <td>{r.quantity}</td>
                  <td>{r.massG}</td>
                  <td>{r.volumeMm3}</td>
                  <td>
                    <details>
                      <summary>{r.reservationId.slice(0, 8)}</summary>
                      {r.reservationId}
                      {r.orderId && <p>Pedido {r.orderId}</p>}
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {writable && !!rows.data?.length && (
          <>
            <button
              onClick={() =>
                choose([
                  ...new Set([
                    ...selected,
                    ...(rows.data ?? []).map((r) => r.movementId),
                  ]),
                ])
              }
            >
              Selecionar página
            </button>
            <button onClick={() => choose([])}>Limpar seleção</button>
          </>
        )}
        {(page > 0 || rows.data?.length === 50) && (
          <>
            <button disabled={!page} onClick={() => move(page - 1)}>
              Anteriores
            </button>
            <button
              disabled={rows.data?.length !== 50}
              onClick={() => move(page + 1)}
            >
              Próximas
            </button>
          </>
        )}
      </div>
      {writable &&
        !!selected.length &&
        (stages.length ? (
          <form onSubmit={submit}>
            <label>
              Pré-expedição
              <select name="stage">
                {stages.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Capacidade por percurso (g)
              <input
                name="mass"
                type="number"
                required
                min={1}
                max={1e12}
                defaultValue={30000}
              />
            </label>
            <label>
              Volume por percurso (L)
              <input
                name="volume"
                type="number"
                required
                min={1}
                max={1e9}
                defaultValue={120}
              />
            </label>
            <label>
              Motivo do cálculo
              <input name="reason" required maxLength={200} />
            </label>
            <button
              disabled={send.isPending || selected.length > 128}
              className="primary"
            >
              Calcular percursos ({selected.length}/128)
            </button>
          </form>
        ) : (
          <p>Cadastre uma área de pré-expedição na planta.</p>
        ))}
      {!!jobs.data?.length && (
        <label>
          Histórico de separação
          <select
            value={id ?? ""}
            onChange={(e) => {
              select(e.target.value);
              display();
            }}
          >
            {jobs.data.map((j) => (
              <option key={j.id} value={j.id}>
                {j.id.slice(0, 8)} · {states[j.state]} ·{" "}
                {new Date(j.createdAt).toLocaleString("pt-BR")}
              </option>
            ))}
          </select>
        </label>
      )}
      {(history > 0 || jobs.data?.length === 20) && (
        <div className="flex gap-2">
          {[-1, 1].map((d) => (
            <button
              key={d}
              disabled={d < 0 ? !history : jobs.data?.length !== 20}
              onClick={() => {
                select("");
                browse(history + d);
                display();
              }}
            >
              {d < 0 ? "Mais recentes" : "Mais antigos"}
            </button>
          ))}
        </div>
      )}
      {data && (
        <>
          <h2>
            ALG-06 · {states[data.job.state]} · Planta {data.job.layoutRevision}
          </h2>
          {data.job.layoutRevision !== revision && (
            <p role="alert">
              A planta mudou. Recalcule para visualizar os percursos.
            </p>
          )}
          {result?.proposal && result.baseline && (
            <>
              <div className="wh-strip">
                <span>
                  Ordem de cadastro · {meters(result.baseline.distanceMm)}
                </span>
                <span>Proposta · {meters(result.proposal.distanceMm)}</span>
                <span>{result.proposal.tours.length} percursos</span>
              </div>
              {result.proposal.omitted.map((o) => (
                <p key={o.task} role="alert">
                  {label(o.task)} ·{" "}
                  {o.reason === "CAPACITY"
                    ? "Excede a capacidade"
                    : "Sem caminho pelos corredores"}
                </p>
              ))}
              {result.proposal.tours.map((t, i) => (
                <article key={i}>
                  <strong>
                    Percurso {i + 1} · {meters(t.distanceMm)} · {t.massG} g ·{" "}
                    {t.volumeMm3 / 1e6} L
                  </strong>
                  <ol>
                    {t.tasks.map((s, j) => (
                      <li key={s}>
                        {j + 1}. {label(s)}
                      </li>
                    ))}
                  </ol>
                  <button
                    disabled={
                      data.job.layoutRevision !== revision ||
                      t.path.some((n) => !data.graph.nodes[n])
                    }
                    onClick={() =>
                      display({
                        job: data.job.id,
                        revision,
                        number: i + 1,
                        distanceMm: t.distanceMm,
                        points: t.path.map((n) => data.graph.nodes[n]!),
                      })
                    }
                  >
                    Ver trajeto {i + 1}
                  </button>
                </article>
              ))}
            </>
          )}
          {data.job.state === "SUCCEEDED" && (
            <PickTasks
              key={data.job.id}
              tenant={tenant}
              site={site}
              job={data.job.id}
              hash={data.job.inputHash}
              current={data.job.layoutRevision === revision}
              writable={writable}
              role={role}
            />
          )}
          {result && (
            <details>
              <summary>Parâmetros e integridade</summary>
              <p>
                Limites de {data.graph.maxMassG} g e{" "}
                {data.graph.maxVolumeMm3 / 1e6} L. Estratégia {result.selected}.
                Término {result.termination}. SHA-256 {result.inputHash}
              </p>
            </details>
          )}
        </>
      )}
    </div>
  );
}
