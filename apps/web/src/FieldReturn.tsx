import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { components } from "./schema";
import { api } from "./session";

type M = components["schemas"];
type Props = {
  tenant: string;
  reviewId: string;
  zone: string;
  status: M["FieldReturnStatus"];
  siteId?: string;
  write?: boolean;
};

function RecordReturn({
  tenant,
  reviewId,
  siteId,
  step,
  repairId,
  earliest,
}: Pick<Props, "tenant" | "reviewId" | "siteId"> & {
  step: "DEPART" | "ARRIVE" | "RECEIVE";
  repairId: string;
  earliest: number;
}) {
  const [note, edit] = useState("");
  const [confirmed, confirm] = useState(false);
  const [now, tick] = useState(Date.now);
  const retry = useRef({ key: "", body: "" });
  const cache = useQueryClient();
  const seconds = Math.ceil((earliest - now) / 1000);
  const waiting = seconds > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(timer);
  }, [waiting]);
  const send = useMutation({
    mutationFn: (body: M["DriverReturn"] | M["ReceiveReturn"]) => {
      const data = JSON.stringify(body);
      if (retry.current.body !== data)
        retry.current = { key: crypto.randomUUID(), body: data };
      return api<{ id: string }>(
        (siteId ? "transport" : "driver") +
          "/rescues/" +
          reviewId +
          "/field-return",
        tenant,
        body,
        retry.current.key,
      );
    },
    onSettled: () =>
      Promise.all(
        [
          "driver/rescues",
          "transport/incidents",
          "rescue",
          "fleet",
          "routes",
          "performance",
        ].map((key) => cache.invalidateQueries({ queryKey: [key, tenant] })),
      ),
  });
  const enabled = confirmed && !!note.trim() && !send.isPending && !waiting;
  return (
    <form
      aria-label="Retorno do veículo original"
      className={siteId ? "release-team" : "driver-form"}
      onSubmit={(e) => {
        e.preventDefault();
        if (!enabled) return;
        const reason = note.trim();
        if (step !== "RECEIVE") send.mutate({ action: step, repairId, reason });
        else if (siteId) send.mutate({ siteId, repairId, reason });
      }}
    >
      <label>
        Registro do retorno
        <textarea
          maxLength={200}
          required
          value={note}
          onChange={(e) => {
            edit(e.target.value);
            confirm(false);
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => confirm(e.target.checked)}
        />
        {step === "DEPART"
          ? "Conferi a liberação e a saída sem carga"
          : step === "ARRIVE"
            ? "Estou na base com o veículo reparado"
            : "Conferi o veículo original e o motorista na base"}
      </label>
      {waiting && (
        <small>
          Aguarde pelo menos {seconds} s antes de confirmar a chegada.
        </small>
      )}
      <button className="primary" disabled={!enabled}>
        {step === "DEPART"
          ? "Iniciar retorno vazio"
          : step === "ARRIVE"
            ? "Confirmar chegada à base"
            : "Receber equipe original"}
      </button>
      {send.error && (
        <p role="alert">
          {send.error.message} Verifique o turno, o caminho e a última etapa
          antes de reenviar.
        </p>
      )}
    </form>
  );
}

export default function FieldReturn({
  tenant,
  reviewId,
  zone,
  status: s,
  siteId,
  write,
}: Props) {
  const time = (value: string) =>
    new Date(value).toLocaleString("pt-BR", { timeZone: zone });
  const stage = s.arrivedAt ? "RECEIVE" : s.departedAt ? "ARRIVE" : "DEPART";
  const canAct =
    !s.receivedAt &&
    (siteId ? write && stage === "RECEIVE" : stage !== "RECEIVE");
  return (
    <div
      className="recovery-plan"
      role="region"
      aria-label="Recuperação do veículo original"
    >
      <h3>Volta à base · {s.vehicle}</h3>
      {s.repairedAt ? (
        <p>Retorno autorizado em {time(s.repairedAt)}</p>
      ) : (
        <p>Aguardando a autorização de retorno no ponto de encontro.</p>
      )}
      {s.route ? (
        <p>
          <b>{s.route.vertices?.join(" → ")}</b>
          <br />
          {s.route.meters} m · mínimo de {s.route.seconds} s
        </p>
      ) : (
        s.repairedAt && (
          <p role="alert">Caminho indisponível. Contate o transporte.</p>
        )
      )}
      {s.departedAt && <p>Saída sem carga · {time(s.departedAt)}</p>}
      {s.arrivedAt && <p>Chegada à base · {time(s.arrivedAt)}</p>}
      {s.receivedAt ? (
        <p role="status">
          Equipe original recebida em {time(s.receivedAt)}. Ocorrência
          encerrada.
        </p>
      ) : (
        <p>A dupla permanece bloqueada até a conferência na base.</p>
      )}
      {canAct && s.route && s.repairId && (
        <RecordReturn
          key={stage}
          tenant={tenant}
          reviewId={reviewId}
          siteId={siteId}
          step={stage}
          repairId={s.repairId}
          earliest={
            s.departedAt
              ? Date.parse(s.departedAt) + (s.route.seconds ?? 0) * 1000
              : 0
          }
        />
      )}
    </div>
  );
}
