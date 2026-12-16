import { useState, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
type Model = components["schemas"];
type Resource = Required<Model["Resource"]>;
const state: Record<string, string> = {
  PENDING: "Calculando impacto",
  PROPOSED: "Proposta gerada",
  APPLIED: "Aplicada",
  REVIEW: "Revisão manual",
  LIMIT: "Fora do horizonte ou dos limites do cálculo",
  STALE: "Ordens alteradas",
};
const cause: Record<string, string> = {
  CAPACITY: "Capacidade",
  FAULT: "Falha",
  MAINTENANCE: "Manutenção",
};
export function Disruptions({
  siteId,
  tenant,
  open,
}: {
  siteId: string;
  tenant: string;
  open: (id: string) => void;
}) {
  const [page, turn] = useState(0);
  const data = useQuery({
    queryKey: ["disruptions", tenant, siteId, page],
    queryFn: () =>
      api<Required<Model["Disruption"]>[]>(
        "manufacturing/schedules/disruptions?siteId=" +
          siteId +
          "&page=" +
          page,
        tenant,
      ),
    refetchInterval: (q) =>
      q.state.data?.some((d) => d.status === "PENDING") ? 1800 : 12000,
    staleTime: 0,
  });
  if (data.isError)
    return (
      <p role="alert">
        Falha ao consultar o impacto das paradas.{" "}
        <button onClick={() => void data.refetch()}>Repetir</button>
      </p>
    );
  if (!page && !data.data?.length) return null;
  return (
    <section className="my-5">
      <header>
        <div>
          <h2>Replanejamento da fábrica</h2>
          <p>
            Somente ordens liberadas podem mudar de máquina. As iniciadas ficam
            para revisão operacional.
          </p>
        </div>
        <button onClick={() => void data.refetch()}>
          Atualizar ocorrências
        </button>
      </header>
      <div className="overflow-x-auto">
        <table aria-label="Impacto no cronograma">
          <thead>
            <tr>
              {[
                "Ocorrência",
                "Máquina",
                "Motivo",
                "Liberadas",
                "Em execução",
                "Situação",
                "Plano",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.data?.map((d) => (
              <tr key={d.id}>
                <td>
                  {cause[d.cause]}
                  <br />
                  <small>{new Date(d.createdAt).toLocaleString("pt-BR")}</small>
                </td>
                <td>{d.machine}</td>
                <td>{d.reason}</td>
                <td>{d.affected}</td>
                <td>{d.frozen}</td>
                <td>{state[d.status]}</td>
                <td>
                  {d.runId ? (
                    <button onClick={() => open(d.runId)}>
                      Abrir proposta
                    </button>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer>
        <button disabled={!page} onClick={() => turn(page - 1)}>
          Ocorrências recentes
        </button>
        <button
          disabled={data.data?.length !== 20}
          onClick={() => turn(page + 1)}
        >
          Ocorrências anteriores
        </button>
      </footer>
    </section>
  );
}
export function Capacity({
  tenant,
  siteId,
  machine,
  refresh,
}: {
  tenant: string;
  siteId: string;
  machine: Resource;
  refresh: () => void;
}) {
  const [open, edit] = useState(false);
  const last = useRef({ body: "", key: "" });
  const save = useMutation({
    mutationFn: (request: Model["CapacityChange"]) => {
      const body = JSON.stringify(request);
      if (body !== last.current.body)
        last.current = { body, key: crypto.randomUUID() };
      return api(
        "manufacturing/factory/capacity",
        tenant,
        request,
        last.current.key,
      );
    },
    onSuccess: () => {
      edit(false);
      refresh();
    },
  });
  if (!open)
    return (
      <button
        className="link"
        aria-label={"Alterar capacidade de " + machine.code}
        onClick={() => {
          save.reset();
          edit(true);
        }}
      >
        {machine.capacity}
      </button>
    );
  return (
    <form
      className="grid"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save.mutate({
          machine: machine.code,
          siteId,
          capacity: Number(f.get("amount")),
          version: machine.capacityVersion,
          reason: String(f.get("reason")).trim(),
        });
      }}
    >
      <label>
        Capacidade por lote
        <input
          name="amount"
          type="number"
          defaultValue={machine.capacity}
          min={1}
          max={1000000}
          required
        />
      </label>
      <label>
        Motivo da alteração
        <input name="reason" required maxLength={200} pattern=".*\S.*" />
      </label>
      <button className="primary" disabled={save.isPending}>
        Salvar capacidade
      </button>
      <button
        type="button"
        onClick={() => edit(false)}
        disabled={save.isPending}
      >
        Voltar
      </button>
      {save.isError && <p role="alert">{save.error.message}</p>}
    </form>
  );
}
