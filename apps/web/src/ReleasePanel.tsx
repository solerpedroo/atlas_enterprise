import { useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";

type Model = components["schemas"];
type Job = Required<Model["ScheduleJob"]>;

export default function ReleasePanel({
  tenant,
  job,
  canOperate,
  onRelease,
}: {
  tenant: string;
  job: Job;
  canOperate: boolean;
  onRelease: () => void;
}) {
  const path = "manufacturing/schedules/" + job.id;
  const status = useQuery({
    queryKey: ["release", tenant, job.siteId, job.id],
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.applied ? false : 10000),
    queryFn: () =>
      api<Required<Model["ReleaseState"]>>(
        path + "/release?siteId=" + job.siteId,
        tenant,
      ),
  });
  const retry = useRef({ body: "", key: "" });
  const send = useMutation({
    mutationFn: ({ apply, reason }: { apply: boolean; reason: string }) => {
      const data: Model["ReleaseCommand"] = {
        siteId: job.siteId,
        inputHash: job.inputHash,
        revision: job.revision,
        reason,
      };
      const body = JSON.stringify([apply, data]);
      if (body !== retry.current.body)
        retry.current = { body, key: crypto.randomUUID() };
      return api(
        path + (apply ? "/release" : "/approve"),
        tenant,
        data,
        retry.current.key,
      );
    },
    onSuccess: async (_, command) => {
      await status.refetch();
      if (command.apply) onRelease();
    },
  });
  if (status.isError)
    return (
      <p role="alert">
        Não foi possível consultar a aprovação.
        <button onClick={() => void status.refetch()}>Tentar novamente</button>
      </p>
    );
  if (!status.data) return <p>Consultando aprovação…</p>;
  const { applied, approved, author } = status.data;
  if (applied && job.repairId)
    return (
      <p role="status">
        Replanejamento aplicado. Reservas de materiais preservadas.
      </p>
    );
  if (applied)
    return (
      <p role="status">
        Ordens liberadas. A liberação foi registrada com as reservas de máquinas
        e de materiais.
      </p>
    );
  if (!canOperate || (!approved && author))
    return (
      <p>
        {approved
          ? "Cronograma aprovado. Aguardando liberação."
          : "Aguardando aprovação por outro administrador ou supervisor da fábrica."}
      </p>
    );
  return (
    <form
      key={String(approved)}
      className="mx-5"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate({
          apply: approved,
          reason: String(
            new FormData(event.currentTarget).get("reason"),
          ).trim(),
        });
      }}
    >
      <div>
        <h2>
          {approved ? "Cronograma aprovado" : "Revisar proposta"} · V
          {job.revision}
        </h2>
        <p>
          {job.repairId
            ? "A aplicação substitui as janelas das ordens liberadas e preserva as reservas de materiais."
            : approved
              ? "A liberação reserva máquinas e insumos para todas as ordens desta versão. O consumo ocorre na execução."
              : "A aprovação registra a decisão. Os recursos serão reservados na liberação."}
        </p>
      </div>
      <label>
        Motivo da decisão
        <input
          name="reason"
          required
          maxLength={200}
          pattern=".*\S.*"
          disabled={send.isPending}
        />
      </label>
      <button className="primary" disabled={send.isPending}>
        {approved
          ? job.repairId
            ? "Aplicar replanejamento"
            : "Liberar ordens"
          : "Aprovar cronograma"}
      </button>
      {send.error && (
        <p role="alert">
          {send.error.message} Confira saldos, horários e alterações no plano.
        </p>
      )}
    </form>
  );
}
