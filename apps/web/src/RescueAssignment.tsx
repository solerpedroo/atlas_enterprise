import FieldReturn from "./FieldReturn";
import { RecoveryDesk } from "./RecoveryPlan";
import { RescueProgress } from "./DriverRescue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { components } from "./schema";
import { api } from "./session";
import { pages } from "./transportPages";

type M = components["schemas"];
type Review = Required<M["RescueReview"]>;
type Command = Required<M["RescueCommand"]>;
type Resource = Required<M["FleetResource"]>;
type Props = {
  tenant: string;
  siteId: string;
  reportId: string;
  zone: string;
  write: boolean;
};
const actions = {
  PROPOSE: "Proposta",
  REJECT: "Recusa",
  APPROVE: "Reserva aprovada",
};
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export default function RescueAssignment({
  tenant,
  siteId,
  reportId,
  zone,
  write,
}: Props) {
  const [open, toggle] = useState(false);
  const [vehicle, select] = useState("");
  const [from, start] = useState("");
  const [until, end] = useState("");
  const url = "transport/incidents/" + reportId + "/rescue";
  const cache = useQueryClient();
  const receipt = useRef({ data: "", key: "" });
  const history = useQuery({
    queryKey: ["rescue", tenant, siteId, reportId],
    queryFn: () => api<Review[]>(url + "?siteId=" + siteId, tenant),
    enabled: open,
    refetchInterval: 15000,
  });
  const latest = history.data?.[0];
  const pending = latest?.decision === "PROPOSE";
  const mission = useQuery({
    queryKey: ["rescue", tenant, siteId, reportId, latest?.id],
    queryFn: () =>
      api<Required<M["RescueMission"]>>(
        "transport/incidents/" + reportId + "/mission?siteId=" + siteId,
        tenant,
      ),
    enabled: open && latest?.decision === "APPROVE",
    refetchInterval: 10000,
  });
  const reserved =
    latest?.decision === "APPROVE" &&
    (mission.isPending ||
      !!mission.error ||
      !!mission.data?.departedAt ||
      Date.parse(latest.endsAt) > Date.now());
  const propose = !pending && !reserved;
  const valid = Date.parse(from) < Date.parse(until);
  const resources = useQuery({
    queryKey: ["fleet", tenant, siteId, "rescue", from, until],
    queryFn: () =>
      Promise.all(
        ["VEHICLE", "DRIVER"].map((kind) =>
          pages<Resource>(
            "transport/fleet?" +
              new URLSearchParams({
                siteId,
                kind,
                startsAt: new Date(from).toISOString(),
                endsAt: new Date(until).toISOString(),
              }),
            tenant,
          ),
        ),
      ),
    enabled: open && write && valid && propose,
    refetchInterval: 30000,
  });
  const trucks =
    resources.data?.[0]?.filter((r) => r.availability === "AVAILABLE") ?? [];
  const truck = trucks.find((r) => r.id === vehicle);
  const drivers =
    resources.data?.[1]?.filter(
      (r) =>
        r.availability === "AVAILABLE" &&
        r.vehicleClass === truck?.vehicleClass,
    ) ?? [];
  const review = useMutation({
    mutationFn: (body: Command) => {
      const data = JSON.stringify(body);
      if (data !== receipt.current.data)
        receipt.current = { data, key: crypto.randomUUID() };
      return api<{ id: string }>(url, tenant, body, receipt.current.key);
    },
    onSettled: () =>
      Promise.all(
        ["rescue", "fleet", "routes", "performance"].map((key) =>
          cache.invalidateQueries({ queryKey: [key, tenant, siteId] }),
        ),
      ),
  });
  const time = (date: string) =>
    new Date(date).toLocaleString("pt-BR", { timeZone: zone });
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Equipe de socorro</summary>
      <p>
        A reserva ocupa a agenda da equipe até a liberação ou o fim do
        intervalo. Após a partida, a equipe continua bloqueada até a conferência
        do retorno.
      </p>
      {history.error ? (
        <p role="alert">{history.error.message}</p>
      ) : history.isPending ? (
        <p role="status">Consultando reservas…</p>
      ) : (
        <>
          {latest && (
            <div className="incident-decision">
              <strong>
                {actions[latest.decision as keyof typeof actions]} ·{" "}
                {latest.vehicle} · {latest.driver}
              </strong>
              <small>
                {time(latest.startsAt)} a {time(latest.endsAt)} · {zone}
              </small>
              <p>{latest.reason}</p>
              {pending && latest.ownReview && (
                <p>Aguardando revisão de outro operador.</p>
              )}
              {mission.error && <p role="alert">{mission.error.message}</p>}
              {mission.data && <RescueProgress mission={mission.data} />}
              {mission.data?.fieldReturn && (
                <FieldReturn
                  tenant={tenant}
                  reviewId={latest.id}
                  zone={zone}
                  status={mission.data.fieldReturn}
                  siteId={siteId}
                  write={write}
                />
              )}
              {mission.data?.custody?.transferredAt && (
                <RecoveryDesk
                  key={latest.id}
                  tenant={tenant}
                  siteId={siteId}
                  write={write}
                  reviewId={latest.id}
                  zone={zone}
                />
              )}
              {latest.decision === "APPROVE" && !reserved && (
                <p>Reserva encerrada.</p>
              )}
            </div>
          )}
          {write && !reserved && !(pending && latest.ownReview) && (
            <form
              className="fleet-form"
              aria-label="Reserva de socorro"
              key={latest?.id ?? "initial"}
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const reason = String(form.get("reason")).trim();
                const decision = (
                  e.nativeEvent as SubmitEvent
                ).submitter?.getAttribute("value") as
                  Command["decision"] | null;
                if (
                  !decision ||
                  !reason ||
                  review.isPending ||
                  (!pending && (!truck || !valid))
                )
                  return;
                review.mutate({
                  siteId,
                  revision: latest?.revision ?? 0,
                  decision,
                  reason,
                  vehicleId: pending ? latest.vehicleId : vehicle,
                  driverId: pending
                    ? latest.driverId
                    : String(form.get("driver")),
                  startsAt: pending
                    ? latest.startsAt
                    : new Date(from).toISOString(),
                  endsAt: pending
                    ? latest.endsAt
                    : new Date(until).toISOString(),
                });
              }}
            >
              {propose && (
                <>
                  <label>
                    Início do socorro ({localZone})
                    <input
                      type="datetime-local"
                      required
                      value={from}
                      onChange={(e) => start(e.target.value)}
                    />
                  </label>
                  <label>
                    Fim do socorro ({localZone})
                    <input
                      type="datetime-local"
                      required
                      value={until}
                      onChange={(e) => end(e.target.value)}
                    />
                  </label>
                  {resources.error && (
                    <p role="alert">{resources.error.message}</p>
                  )}
                  {valid && resources.isFetching && (
                    <p role="status">Conferindo a agenda…</p>
                  )}
                  <label>
                    Veículo de socorro
                    <select
                      required
                      value={truck?.id ?? ""}
                      onChange={(e) => select(e.target.value)}
                    >
                      <option value="">Selecione o veículo</option>
                      {trucks.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.code} · {v.vehicleClass} · {v.payloadG / 1000} kg
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Motorista de socorro
                    <select
                      name="driver"
                      key={vehicle}
                      required
                      defaultValue=""
                    >
                      <option value="">Selecione o motorista</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code}
                        </option>
                      ))}
                    </select>
                  </label>
                  {truck && !drivers.length && (
                    <p>Sem motorista disponível para esta classe e janela.</p>
                  )}
                </>
              )}
              <label>
                Justificativa do socorro
                <input name="reason" required maxLength={200} />
              </label>
              {pending ? (
                <>
                  <button value="REJECT" disabled={review.isPending}>
                    Recusar reserva
                  </button>
                  <button
                    className="primary"
                    value="APPROVE"
                    disabled={review.isPending}
                  >
                    Aprovar reserva
                  </button>
                </>
              ) : (
                <button
                  className="primary"
                  value="PROPOSE"
                  disabled={!truck || !drivers.length || review.isPending}
                >
                  Propor equipe
                </button>
              )}
              {review.error && <p role="alert">{review.error.message}</p>}
            </form>
          )}
          {history.data.length > 1 && (
            <details>
              <summary>Revisões anteriores</summary>
              {history.data.slice(1).map((h) => (
                <p key={h.id}>
                  {h.revision} · {actions[h.decision as keyof typeof actions]} ·{" "}
                  {h.vehicle} · {h.driver} · {time(h.recordedAt)} · {h.reason}
                </p>
              ))}
            </details>
          )}
        </>
      )}
    </details>
  );
}
