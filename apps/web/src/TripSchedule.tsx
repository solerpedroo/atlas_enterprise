import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
type M = components["schemas"];
type Revision = Required<M["ScheduleRevision"]>;
type Approval = Required<M["RetimeCommand"]>;

export function TripSchedule({
  tenant,
  detail,
  zone,
  write,
}: {
  tenant: string;
  detail: Required<M["TripDetail"]>;
  zone: string;
  write: boolean;
}) {
  const { trip, stops } = detail;
  const next = stops.find((s) => s.state !== "DELIVERED");
  const [delay, change] = useState(""),
    [reason, explain] = useState("");
  const cache = useQueryClient();
  const retry = useRef({ key: "", payload: "" });
  const url = "transport/trips/" + trip.id + "/schedule";
  const history = useQuery({
    queryKey: ["trips", tenant, trip.siteId, trip.id, "schedule"],
    queryFn: () => api<Revision[]>(url + "?siteId=" + trip.siteId, tenant),
    refetchInterval: trip.state === "IN_TRANSIT" ? 10000 : false,
  });
  const approval = useMutation({
    mutationFn: (body: Approval) => {
      const payload = JSON.stringify(body);
      if (payload !== retry.current.payload)
        retry.current = { payload, key: crypto.randomUUID() };
      return api<{ id: string }>(url, tenant, body, retry.current.key);
    },
    onSuccess: () => {
      change("");
      explain("");
    },
    onSettled: () =>
      Promise.all(
        ["trips", "fleet", "routes", "performance"].map((name) =>
          cache.invalidateQueries({ queryKey: [name, tenant] }),
        ),
      ),
  });
  const waitS = Number(delay);
  const valid = Number.isInteger(waitS) && waitS > 0 && waitS <= 86400;
  const local = (instant: string, offset = 0) =>
    new Date(Date.parse(instant) + offset * 1000).toLocaleString("pt-BR", {
      timeZone: zone,
    });
  const latest = history.data?.[0];
  const ready =
    history.data &&
    !history.error &&
    (!latest || latest.endsAt === trip.endsAt);
  const available =
    write &&
    trip.state === "IN_TRANSIT" &&
    next?.kind === "DROPOFF" &&
    next.state === "PENDING" &&
    !detail.reports.some(
      (r) =>
        !r.resolved && (r.kind === "BREAKDOWN" || r.kind === "ROAD_CLOSED"),
    );
  if (history.error) return <p role="alert">{history.error.message}</p>;
  if (!available && !latest) return null;
  return (
    <div
      className="driver-notes"
      role="region"
      aria-label="Replanejamento da viagem"
    >
      <h3>Horários da viagem · revisão {latest?.revision ?? 0}</h3>
      {latest && (
        <details>
          <summary>Histórico de horários</summary>
          {history.data?.map((r) => (
            <article key={r.id}>
              <b>
                Revisão {r.revision} · parada {r.seq} · +{r.waitS} s
              </b>
              <p>{r.reason}</p>
              <small>
                Aprovada em {local(r.approvedAt)} · término previsto em{" "}
                {local(r.endsAt)}
              </small>
            </article>
          ))}
        </details>
      )}
      {available && (
        <form
          className="route-pairs"
          aria-label="Aprovar espera"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready || !valid || !reason.trim() || approval.isPending)
              return;
            approval.mutate({
              siteId: trip.siteId!,
              tripVersion: trip.version!,
              revision: latest?.revision ?? 0,
              seq: next.seq!,
              waitS,
              reason: reason.trim(),
            });
          }}
        >
          <div>
            <strong>
              Espera em {next.siteCode} · parada {next.seq}
            </strong>
            <small>
              As etapas anteriores ficam fixas. A espera adia o atendimento e as
              etapas seguintes.
            </small>
          </div>
          <label>
            Espera adicional (s)
            <input
              type="number"
              min={1}
              max={86400}
              required
              value={delay}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <label>
            Motivo do replanejamento
            <input
              required
              maxLength={200}
              value={reason}
              onChange={(e) => explain(e.target.value)}
            />
          </label>
          {valid && (
            <div aria-live="polite">
              <small>Serviço em {local(next.serviceAt!, waitS)}</small>
              <b>Novo término em {local(trip.endsAt!, waitS)}</b>
            </div>
          )}
          <button
            className="primary"
            disabled={
              !ready ||
              !valid ||
              !reason.trim() ||
              approval.isPending ||
              (latest?.revision ?? 0) >= 100
            }
          >
            Aprovar novo horário
          </button>
        </form>
      )}
      {approval.error && <p role="alert">{approval.error.message}</p>}
    </div>
  );
}
