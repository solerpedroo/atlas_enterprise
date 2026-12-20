import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import type { components } from "./schema";
import { api } from "./session";

type Model = components["schemas"];
type Progress = Required<Model["RecoveryProgress"]>;
type Command = Required<Model["RecoveryAction"]>;
type Step = Command["action"];
type Props = {
  tenant: string;
  reviewId: string;
  zone: string;
  siteId?: string;
  write?: boolean;
  back: boolean;
  endsAt?: string;
};
const action: Record<Step, string> = {
  DEPART: "Partir do encontro",
  ARRIVE: "Confirmar chegada ao destino",
  SERVICE: "Iniciar atendimento",
  DELIVER: "Confirmar entrega dos volumes",
  COMPLETE: "Concluir rota de socorro",
};
const history: Record<Step, string> = {
  DEPART: "Partida do encontro",
  ARRIVE: "Chegada ao destino",
  SERVICE: "Atendimento iniciado",
  DELIVER: "Entrega confirmada",
  COMPLETE: "Rota concluída",
};
function Execute({
  data,
  tenant,
  url,
  zone,
  back,
  endsAt,
}: {
  data: Progress;
  tenant: string;
  url: string;
  zone: string;
  back: boolean;
  endsAt?: string;
}) {
  const [note, explain] = useState("");
  const [proof, record] = useState("");
  const [text, scan] = useState("");
  const [now, tick] = useState(Date.now);
  const [confirmed, confirm] = useState(false);
  const receipt = useRef({ key: "", request: "" });
  const cache = useQueryClient();
  const step = data.nextAction;
  const delivery = step === "DELIVER";
  const labels = text.split(/\s+/).filter(Boolean);
  const repeated = new Set(labels).size !== labels.length;
  const earliest = Date.parse(data.earliest);
  const until = endsAt ? Date.parse(endsAt) : Infinity;
  const waiting = now < earliest;
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const send = useMutation({
    mutationFn: (command: Model["RecoveryAction"]) => {
      const request = JSON.stringify(command);
      if (request !== receipt.current.request)
        receipt.current = { request, key: crypto.randomUUID() };
      return api<{ id: string }>(url, tenant, command, receipt.current.key);
    },
    onSettled: () =>
      Promise.all(
        [
          "driver/rescues",
          "recovery-execution",
          "driver/trips",
          "fleet",
          "orders",
          "trips",
          "performance",
        ].map((key) => cache.invalidateQueries({ queryKey: [key, tenant] })),
      ),
  });
  if (now >= until)
    return (
      <p role="alert">
        Janela de socorro vencida. Mantenha a ocorrência aberta e contate o
        transporte.
      </p>
    );
  const enabled =
    confirmed &&
    note.trim() &&
    !send.isPending &&
    !waiting &&
    (!delivery ||
      (labels.length === data.packages &&
        !repeated &&
        /^POD-[A-Z0-9-]{4,60}$/.test(proof) &&
        labels.every((l) =>
          /^ATLAS-HU-[0-9a-f-]{36}-V[1-9][0-9]{0,9}$/.test(l),
        )));
  return (
    <form
      className="driver-form"
      aria-label="Executar rota de socorro"
      onSubmit={(e) => {
        e.preventDefault();
        if (!enabled) return;
        send.mutate({
          planId: data.planId,
          version: data.version,
          action: step,
          ...(data.seq ? { seq: data.seq } : {}),
          reason: note.trim(),
          labels,
          ...(delivery ? { proof } : {}),
        });
      }}
    >
      <h3>
        {step === "COMPLETE" && back
          ? "Confirmar retorno à base"
          : action[step]}
      </h3>
      <p>
        {data.seq ? "Parada " + data.seq + " · " : ""}
        {data.outstanding} volume(s) sob sua custódia
      </p>
      {waiting && (
        <small>
          Horário mínimo ·{" "}
          {new Date(earliest).toLocaleString("pt-BR", { timeZone: zone })} ·
          aguarde {Math.ceil((earliest - now) / 1000)} s
        </small>
      )}
      {delivery && (
        <>
          <label>
            Etiquetas da entrega
            <textarea
              rows={3}
              maxLength={20000}
              value={text}
              onChange={(e) => {
                scan(e.target.value);
                confirm(false);
              }}
              required
              autoCorrect="off"
              autoCapitalize="none"
              placeholder="Um código por linha"
            />
          </label>
          <small>
            {labels.length} de {data.packages} etiquetas
          </small>
          {repeated && <p role="alert">Etiqueta repetida.</p>}
          <label>
            Comprovante sintético
            <input
              required
              pattern="POD-[A-Z0-9\-]{4,60}"
              placeholder="POD-EXEMPLO"
              value={proof}
              onChange={(e) => {
                record(e.target.value);
                confirm(false);
              }}
              maxLength={64}
            />
          </label>
        </>
      )}
      <label>
        Registro da etapa
        <textarea
          required
          value={note}
          onChange={(e) => explain(e.target.value)}
          maxLength={200}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => confirm(e.target.checked)}
        />
        {step === "COMPLETE" && back
          ? "Confirmo o retorno efetivo à base"
          : delivery
            ? "Conferi todos os volumes com o destinatário"
            : "Confirmo a execução desta etapa no local"}
      </label>
      <button className="primary" disabled={!enabled}>
        {action[step]}
      </button>
      {send.error && (
        <p role="alert">
          {send.error.message} Confira o horário e a etapa atual antes de
          reenviar.
        </p>
      )}
    </form>
  );
}
function Release({
  tenant,
  reviewId,
  siteId,
  completionId,
}: Pick<Props, "tenant" | "reviewId"> & {
  siteId: string;
  completionId: string;
}) {
  const [reason, explain] = useState("");
  const [checked, confirm] = useState(false);
  const cache = useQueryClient();
  const receipt = useRef({ key: "", request: "" });
  const send = useMutation({
    mutationFn: (command: Required<Model["ReleaseRescue"]>) => {
      const request = JSON.stringify(command);
      if (request !== receipt.current.request)
        receipt.current = { request, key: crypto.randomUUID() };
      return api<{ id: string }>(
        "transport/rescues/" + reviewId + "/release",
        tenant,
        command,
        receipt.current.key,
      );
    },
    onSettled: () =>
      Promise.all(
        [
          "recovery-execution",
          "rescue",
          "fleet",
          "routes",
          "performance",
          "transport/incidents",
        ].map((key) => cache.invalidateQueries({ queryKey: [key, tenant] })),
      ),
  });
  const enabled = !send.isPending && !!reason.trim() && checked;
  return (
    <form
      className="release-team"
      aria-label="Conferência de retorno"
      onSubmit={(e) => {
        e.preventDefault();
        if (enabled)
          send.mutate({ siteId, completionId, reason: reason.trim() });
      }}
    >
      <h4>Retorno da equipe de socorro</h4>
      <label>
        Registro da conferência
        <textarea
          required
          maxLength={200}
          value={reason}
          onChange={(e) => {
            explain(e.target.value);
            confirm(false);
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => confirm(e.target.checked)}
        />
        Conferi o retorno do motorista e do veículo vazio à base
      </label>
      <button type="submit" className="primary" disabled={!enabled}>
        Liberar equipe de socorro
      </button>
      {send.error && (
        <p role="alert">
          {send.error.message} Confira a conclusão e o retorno da equipe.
        </p>
      )}
    </form>
  );
}

export default function RecoveryExecution({
  tenant,
  reviewId,
  siteId,
  write,
  zone,
  back,
  endsAt,
}: Props) {
  const url =
    (siteId ? "transport" : "driver") + "/rescues/" + reviewId + "/execution";
  const result = useQuery({
    queryKey: ["recovery-execution", tenant, reviewId, siteId],
    queryFn: () =>
      api<Progress>(url + (siteId ? "?siteId=" + siteId : ""), tenant),
    refetchInterval: (q) =>
      q.state.data?.releasedAt ||
      (q.state.data && !q.state.data.nextAction && !back)
        ? false
        : 10000,
  });
  if (result.error) return <p role="alert">{result.error.message}</p>;
  if (result.isPending) return <p role="status">Consultando as etapas…</p>;
  const data = result.data;
  return (
    <div role="region" aria-label="Execução do socorro">
      {data.nextAction ? (
        !siteId ? (
          <Execute
            key={data.version}
            data={data}
            tenant={tenant}
            zone={zone}
            url={url}
            back={back}
            endsAt={endsAt}
          />
        ) : (
          <p>
            Próxima etapa · {action[data.nextAction]} · {data.outstanding}{" "}
            volume(s) pendentes
          </p>
        )
      ) : (
        <>
          <p role="status">
            Rota de socorro concluída.{" "}
            {data.releasedAt
              ? "Equipe de socorro liberada em " +
                new Date(data.releasedAt).toLocaleString("pt-BR", {
                  timeZone: zone,
                }) +
                "."
              : back
                ? "A liberação da equipe depende da conferência do transporte."
                : "Sem retorno previsto à base. A equipe permanece em recuperação."}
          </p>
          <p>A liberação do veículo original tem conferência própria.</p>
          {siteId &&
            write &&
            back &&
            !data.releasedAt &&
            data.history[0]?.action === "COMPLETE" &&
            data.history[0].id && (
              <Release
                tenant={tenant}
                siteId={siteId}
                reviewId={reviewId}
                completionId={data.history[0].id}
              />
            )}
        </>
      )}
      {data.history.map((h) => (
        <article key={h.id}>
          <b>
            {history[h.action!]}
            {h.seq ? " · parada " + h.seq : ""}
          </b>
          {h.proof && (
            <p>
              {h.proof} · {h.packages} volume(s)
            </p>
          )}
          <p>{h.reason}</p>
          <small>
            {new Date(h.occurredAt!).toLocaleString("pt-BR", {
              timeZone: zone,
            })}
          </small>
        </article>
      ))}
    </div>
  );
}
