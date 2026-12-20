import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";

type M = components["schemas"];
type Step = NonNullable<M["Command"]["action"]>;
const names: Record<Step, string> = {
  DEPART: "Partida",
  ARRIVE: "Chegada",
  SERVICE: "Início do serviço",
  FAIL: "Tentativa sem sucesso",
  DELIVER: "Entrega",
  COMPLETE: "Viagem concluída",
};
const states: Record<string, string> = {
  PENDING: "Pendente",
  ARRIVED: "No destino",
  SERVICING: "Em atendimento",
  DELIVERED: "Entregue",
  FAILED: "Tentativa sem sucesso",
  SKIPPED: "Não atendida por autorização",
};
export function stopStatus(s: { kind?: string; state?: string }) {
  if (s.kind === "PICKUP" && s.state === "DELIVERED") return "Coletada";
  return states[s.state ?? ""] ?? s.state;
}
export function TripProgress({
  execution,
  zone,
}: {
  execution: M["Execution"];
  zone: string;
}) {
  if (!execution.history?.length) return null;
  return (
    <div className="driver-notes">
      <h3>Execução da viagem</h3>
      {execution.failure && (
        <article role="status">
          <b>
            Encerrada por falha · {execution.failure.outstanding} vol. sob
            custódia
            {execution.failure.transferredAt &&
              " da equipe de socorro · " + execution.failure.reliefVehicle}
          </b>
          {execution.failure.retained !== execution.failure.outstanding && (
            <p>
              Volumes entregues pelo socorro ·{" "}
              {execution.failure.retained! - execution.failure.outstanding!}
            </p>
          )}
          <p>{execution.failure.reason}</p>
          <small>
            {execution.failure.skipped} parada(s) sem atendimento por
            autorização ·{" "}
            {new Date(execution.failure.recordedAt!).toLocaleString("pt-BR", {
              timeZone: zone,
            })}
          </small>
        </article>
      )}
      {execution.history.map((m) => (
        <article key={m.id}>
          <div>
            <b>
              {names[m.action as Step]}
              {m.seq ? " · parada " + m.seq : ""}
            </b>
          </div>
          {m.proof && (
            <div>
              {m.packages} vol. · {m.proof}
            </div>
          )}
          <p>{m.reason}</p>
          <small>
            {new Date(m.occurredAt!).toLocaleString("pt-BR", {
              timeZone: zone,
            })}{" "}
            · v{m.version}
          </small>
        </article>
      ))}
    </div>
  );
}
export function DriverStep({
  tenant,
  detail,
}: {
  tenant: string;
  detail: Required<M["DriverDetail"]>;
}) {
  const { trip, stops, execution } = detail;
  const next = stops.find(
    (s) => s.kind === "DROPOFF" && s.state !== "DELIVERED",
  );
  const parcels = execution.parcels!.filter(
    (p) => p.seq === next?.seq && !p.receipt,
  );
  const partial = parcels[0]?.partial;
  const [selected, select] = useState<string[]>([]);
  const units = partial ? selected : parcels.map((p) => p.unitId!);
  const [reason, type] = useState(""),
    [proof, setProof] = useState("");
  const cache = useQueryClient();
  const prior = useRef({ body: "", key: "" });
  const send = useMutation({
    mutationFn: (action: Step) => {
      const delivery = action === "DELIVER";
      const body: M["Command"] = {
        action,
        version: trip.version,
        reason: reason.trim(),
        units: delivery ? units : [],
        ...(action === "DEPART" || action === "COMPLETE"
          ? {}
          : { seq: next?.seq }),
        ...(delivery ? { proof } : {}),
      };
      const data = JSON.stringify(body);
      if (prior.current.body !== data)
        prior.current = { body: data, key: crypto.randomUUID() };
      return api<{ id: string }>(
        "driver/trips/" + trip.id + "/execution",
        tenant,
        body,
        prior.current.key,
      );
    },
    onSettled: () =>
      cache.invalidateQueries({ queryKey: ["driver/trips", tenant] }),
  });
  const depart = trip.state === "DISPATCHED";
  const service = !depart && next?.state === "SERVICING";
  const step: Step = depart
    ? "DEPART"
    : !next
      ? "COMPLETE"
      : service
        ? "DELIVER"
        : next.state === "ARRIVED"
          ? "SERVICE"
          : "ARRIVE";
  const buttons: Record<Step, string> = {
    DEPART: "Confirmar partida",
    ARRIVE: "Registrar chegada",
    SERVICE: "Iniciar atendimento",
    DELIVER: "Confirmar entrega",
    COMPLETE: "Concluir viagem",
    FAIL: "Registrar tentativa sem sucesso",
  };
  const disabled = send.isPending || send.isSuccess || !reason.trim();
  return (
    <form
      className="driver-form driver-step"
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled) send.mutate(step);
      }}
    >
      <h3>
        {depart
          ? "Saída da base"
          : next
            ? "Parada " + next.seq + " · " + next.siteCode
            : "Fim do trajeto"}
      </h3>
      <small>
        {depart
          ? "Confirme ao sair, após o fim das coletas."
          : !next
            ? "Confirme o fim do trajeto, incluindo o retorno se previsto."
            : stopStatus(next) +
              " · " +
              (parcels.length === 1
                ? "1 volume pendente"
                : parcels.length + " volumes pendentes")}
      </small>
      {service && (
        <>
          <fieldset>
            <legend>
              {partial
                ? "Volumes recebidos pelo cliente"
                : "Entrega integral obrigatória"}
            </legend>
            {parcels.map((p) => (
              <label className="parcel-choice" key={p.unitId}>
                <input
                  type="checkbox"
                  checked={units.includes(p.unitId!)}
                  disabled={!partial || send.isPending}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...selected, p.unitId!]
                        : selected.filter((id) => id !== p.unitId),
                    )
                  }
                />
                <span>
                  {(p.grossG! / 1000).toLocaleString("pt-BR")} kg · {p.unitId}
                </span>
              </label>
            ))}
          </fieldset>
          <label>
            Comprovante fictício
            <input
              required
              maxLength={64}
              value={proof}
              pattern="POD-[A-Z0-9\-]{4,60}"
              placeholder="POD-0001"
              onChange={(e) => setProof(e.target.value.toUpperCase())}
            />
          </label>
          <small>
            Use POD- e de 4 a 60 letras, números ou hífens. Sem dados pessoais.
          </small>
        </>
      )}
      <label>
        Nota da etapa
        <input
          required
          maxLength={200}
          value={reason}
          disabled={send.isPending}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <button
        className="primary"
        disabled={
          disabled ||
          (service && (!units.length || !/^POD-[A-Z0-9-]{4,60}$/.test(proof)))
        }
      >
        {buttons[step]}
        {service ? " · " + units.length + " vol." : ""}
      </button>
      {(service || step === "SERVICE") && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => send.mutate("FAIL")}
        >
          {buttons.FAIL}
        </button>
      )}
      {send.error && (
        <p role="alert">
          {send.error.message} Confira os horários, o percurso, os volumes e o
          comprovante.
        </p>
      )}
    </form>
  );
}
