import RecoveryExecution from "./RecoveryExecution";
import "./recovery.css";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { components } from "./schema";
import { api } from "./session";

type Schema = components["schemas"];
type Row<T extends keyof Schema> = Required<Schema[T]>;
type Plan = Row<"RecoveryPlan">;
type Command = Row<"RecoveryCommand">;
type Context = { tenant: string; reviewId: string; zone: string };
const time = (value: string, zone: string) =>
  new Date(value).toLocaleString("pt-BR", { timeZone: zone });
const decisions = {
  PROPOSE: "Plano proposto",
  APPROVE: "Plano aprovado",
  REJECT: "Plano recusado",
};

function Itinerary({ plan, zone }: { plan: Plan; zone: string }) {
  const clock = (value: string) =>
    new Date(value).toLocaleTimeString("pt-BR", { timeZone: zone });
  const interval = (a: string, b: string) =>
    new Date(a).toLocaleDateString("pt-BR", { timeZone: zone }) ===
    new Date(b).toLocaleDateString("pt-BR", { timeZone: zone })
      ? clock(b)
      : time(b, zone);
  const cost = (plan.costCents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  return (
    <div
      role="region"
      className="recovery-plan"
      aria-label="Plano das entregas restantes"
    >
      <header>
        <small>Partida prevista · {zone}</small>
        <strong>{time(plan.departure, zone)}</strong>
      </header>
      <ol>
        {plan.stops.map((stop) => (
          <li key={stop.seq}>
            <b>{stop.path!.vertices!.join(" → ")}</b>
            {stop.path!.meters!.toLocaleString("pt-BR")} m · {stop.packages}{" "}
            {stop.packages === 1 ? "volume" : "volumes"}
            <dl>
              <div>
                <dt>Chegada</dt>
                <dd>{interval(plan.departure, stop.arrivalAt!)}</dd>
              </div>
              <div>
                <dt>Atendimento</dt>
                <dd>
                  {interval(plan.departure, stop.serviceAt!)} –{" "}
                  {interval(plan.departure, stop.endsAt!)}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ol>
      {plan.back && (
        <div>
          Retorno · {plan.back.vertices!.join(" → ")} · {plan.back.meters} m
        </div>
      )}
      <dl>
        <div>
          <dt>Fim previsto</dt>
          <dd>{interval(plan.departure, plan.finish)}</dd>
        </div>
        <div>
          <dt>Percurso</dt>
          <dd>{plan.meters.toLocaleString("pt-BR")} m restantes</dd>
        </div>
        <div>
          <dt>Missão completa</dt>
          <dd>
            {plan.missionMeters.toLocaleString("pt-BR")} m ·{" "}
            {plan.missionSeconds} s
          </dd>
        </div>
        <div>
          <dt>Custo previsto</dt>
          <dd>{cost}</dd>
        </div>
      </dl>
      <small>
        Inclui o trajeto até o encontro. Rede sintética. A aprovação não
        registra saída nem entrega.
      </small>
    </div>
  );
}

export function DriverRecovery({
  tenant,
  reviewId,
  zone,
  endsAt,
}: Context & { endsAt: string }) {
  const result = useQuery({
    queryKey: ["driver/rescues", tenant, reviewId, "plan"],
    queryFn: () =>
      api<Schema["DriverRecovery"]>(
        "driver/rescues/" + reviewId + "/plan",
        tenant,
      ),
    refetchInterval: (q) => (q.state.data?.approved ? false : 10000),
  });
  if (result.error) return <p role="alert">{result.error.message}</p>;
  if (result.isPending) return <p role="status">Consultando plano…</p>;
  return result.data.approved ? (
    <div className="driver-notes">
      <h3>Plano aprovado</h3>
      <Itinerary plan={result.data.approved as Plan} zone={zone} />
      <RecoveryExecution
        tenant={tenant}
        reviewId={reviewId}
        zone={zone}
        endsAt={endsAt}
        back={!!result.data.approved.back}
      />
    </div>
  ) : (
    <p>Aguarde o novo plano.</p>
  );
}

export function RecoveryDesk({
  tenant,
  reviewId,
  zone,
  siteId,
  write,
}: Context & { siteId: string; write: boolean }) {
  const url = "transport/rescues/" + reviewId + "/plans";
  const cache = useQueryClient();
  const [page, turn] = useState(0);
  const key = useRef({ data: "", key: "" });
  const history = useQuery({
    queryKey: ["recovery", tenant, siteId, reviewId, page],
    queryFn: () =>
      api<Row<"RecoveryReview">[]>(
        url + "?siteId=" + siteId + "&page=" + page,
        tenant,
      ),
    refetchInterval: 15000,
  });
  const review = useMutation({
    mutationFn: (cmd: Command) => {
      const data = JSON.stringify(cmd);
      if (key.current.data !== data)
        key.current = { data, key: crypto.randomUUID() };
      return api<{ id: string }>(url, tenant, cmd, key.current.key);
    },
    onSettled: () =>
      cache.invalidateQueries({
        queryKey: ["recovery", tenant, siteId, reviewId],
      }),
  });
  if (history.error) return <p role="alert">{history.error.message}</p>;
  if (history.isPending) return <p role="status">Consultando planos…</p>;
  const latest = history.data[0];
  const pending = latest?.decision === "PROPOSE";
  const canReview =
    write &&
    page === 0 &&
    latest?.decision !== "APPROVE" &&
    !(pending && latest.ownReview);
  return (
    <section aria-label="Replanejar entregas">
      <h3>Entregas restantes</h3>
      {history.data.map((row, i) => (
        <details key={row.id} open={i === 0}>
          <summary>
            {decisions[row.decision as keyof typeof decisions]} · revisão{" "}
            {row.revision}
          </summary>
          <p>
            {row.reason} · {time(row.recordedAt, zone)}
          </p>
          <Itinerary plan={row.plan as Plan} zone={zone} />
          {row.decision === "APPROVE" && (
            <RecoveryExecution
              tenant={tenant}
              siteId={siteId}
              write={write}
              reviewId={reviewId}
              zone={zone}
              back={!!row.plan.back}
            />
          )}
        </details>
      ))}
      {page === 0 && pending && latest.ownReview && (
        <p>Aguardando revisão por outro operador.</p>
      )}
      {canReview && (
        <form
          className="fleet-form"
          aria-label="Decisão sobre entregas restantes"
          key={latest?.id ?? "new"}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const reason = String(data.get("reason")).trim();
            const decision = (
              e.nativeEvent as SubmitEvent
            ).submitter?.getAttribute("value") as Command["decision"] | null;
            if (!decision || !reason || review.isPending) return;
            const departure = pending
              ? latest.plan.departure!
              : new Date(String(data.get("departure"))).toISOString();
            review.mutate({
              siteId,
              revision: latest?.revision ?? 0,
              decision,
              reason,
              departure,
            });
          }}
        >
          {!pending && (
            <label>
              Partida do ponto de encontro ·{" "}
              {Intl.DateTimeFormat().resolvedOptions().timeZone}
              <input name="departure" type="datetime-local" required />
            </label>
          )}
          <label>
            Justificativa do plano
            <input name="reason" maxLength={200} required />
          </label>
          {pending ? (
            <>
              <button
                value="APPROVE"
                className="primary"
                disabled={review.isPending}
              >
                Aprovar plano
              </button>
              <button value="REJECT" disabled={review.isPending}>
                Recusar plano
              </button>
            </>
          ) : (
            <button
              className="primary"
              value="PROPOSE"
              disabled={review.isPending}
            >
              Propor plano de entrega
            </button>
          )}
          {review.error && (
            <p role="alert">
              {review.error.message} Confira a janela de atendimento, a reserva
              e o trajeto.
            </p>
          )}
        </form>
      )}
      {(page > 0 || history.data.length === 10) && (
        <footer>
          <button disabled={!page} onClick={() => turn(page - 1)}>
            Revisões recentes
          </button>
          <button
            disabled={page === 9 || history.data.length < 10}
            onClick={() => turn(page + 1)}
          >
            Revisões anteriores
          </button>
        </footer>
      )}
    </section>
  );
}
