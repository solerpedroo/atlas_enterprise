import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "./schema";
import { api } from "./session";

type M = components["schemas"];
export default function TripFailure({
  detail,
  tenant,
}: {
  detail: Required<M["TripDetail"]>;
  tenant: string;
}) {
  const { trip, execution, stops, reports } = detail;
  const [reason, type] = useState("");
  const [confirm, authorize] = useState(false);
  const cache = useQueryClient();
  const last = useRef({ payload: "", key: "" });
  const approval = useMutation({
    mutationFn: (body: M["FailTrip"]) => {
      const payload = JSON.stringify(body);
      if (payload !== last.current.payload)
        last.current = { payload, key: crypto.randomUUID() };
      return api<{ id: string }>(
        "transport/trips/" + trip.id + "/failure",
        tenant,
        body,
        last.current.key,
      );
    },
    onSettled: () =>
      Promise.all(
        [
          "trips",
          "fleet",
          "routes",
          "performance",
          "loads",
          "transport/incidents",
        ].map((root) => cache.invalidateQueries({ queryKey: [root, tenant] })),
      ),
  });
  const pending = stops.filter(
    (s) => s.state === "PENDING" && s.kind === "DROPOFF",
  );
  const held = execution.parcels!.filter((p) => !p.receipt);
  const causes = reports.filter((r) => !r.resolved && r.kind !== "CUSTODY");
  const [selected, pick] = useState("");
  const cause =
    causes.find((r) => r.id === selected) ??
    causes.find((r) => r.kind === "BREAKDOWN") ??
    causes.find((r) => r.kind === "ROAD_CLOSED") ??
    causes.at(-1);
  const road = cause?.kind === "ROAD_CLOSED";
  const edges = useQuery({
    queryKey: [
      "trips",
      tenant,
      trip.siteId,
      trip.id,
      "interdição",
      trip.version,
    ],
    enabled: road,
    queryFn: () =>
      api<Required<M["ActiveRoad"]>[]>(
        "transport/trips/" + trip.id + "/failure/roads?siteId=" + trip.siteId,
        tenant,
      ),
  });
  const [edge, choose] = useState("");
  const arc = edges.data?.find((e) => JSON.stringify(e) === edge);
  const ready =
    !!reason.trim() &&
    confirm &&
    !approval.isPending &&
    (!road || (!!arc && !edges.error));
  const failed = stops.some((s) => s.state === "FAILED") || !!cause;
  if (
    !failed ||
    !held.length ||
    stops.some((s) => ["ARRIVED", "SERVICING"].includes(s.state!))
  )
    return null;
  return (
    <div className="driver-notes">
      <h3>Decisão sobre a viagem</h3>
      <p>
        O encerramento é definitivo. Os volumes sem comprovante ficam sob
        custódia. O veículo e o motorista permanecem indisponíveis. A baixa de
        estoque e as entregas registradas são preservadas.
      </p>
      <details>
        <summary>Volumes sob custódia · {held.length}</summary>
        {held.map((p) => (
          <p key={p.unitId}>
            Parada {p.seq} · {p.unitId} · {p.grossG! / 1000} kg
          </p>
        ))}
      </details>
      <form
        className="route-pairs"
        aria-label="Encerramento por falha"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          approval.mutate({
            siteId: trip.siteId!,
            reportId: cause?.id,
            blockedFrom: road ? arc?.source : undefined,
            blockedTo: road ? arc?.target : undefined,
            version: trip.version!,
            reason: reason.trim(),
            retained: held.map((p) => p.unitId!),
            skipped: pending.map((s) => s.seq!),
          });
        }}
      >
        {cause && (
          <label>
            Ocorrência que motivou a troca
            <select
              value={cause.id}
              onChange={(e) => {
                pick(e.target.value);
                choose("");
                authorize(false);
              }}
            >
              {causes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.kind === "DELAY"
                    ? "Atraso"
                    : c.kind === "ROAD_CLOSED"
                      ? "Via bloqueada"
                      : "Falha do veículo"}{" "}
                  · {c.reason}
                </option>
              ))}
            </select>
          </label>
        )}
        {road && (
          <label>
            Trecho interditado
            <select
              required
              value={edge}
              onChange={(e) => {
                choose(e.target.value);
                authorize(false);
              }}
            >
              <option value="">Selecione o sentido bloqueado</option>
              {edges.data?.map((e) => (
                <option key={JSON.stringify(e)} value={JSON.stringify(e)}>
                  {e.source} → {e.target}
                </option>
              ))}
            </select>
            {edges.error ? (
              <span role="alert">{edges.error.message}</span>
            ) : (
              <small>
                A equipe de socorro não utilizará este sentido na aproximação,
                na entrega ou no retorno.
              </small>
            )}
          </label>
        )}
        <label>
          Motivo do encerramento
          <input
            type="text"
            maxLength={200}
            required
            value={reason}
            onChange={(e) => type(e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            required
            checked={confirm}
            onChange={(e) => authorize(e.target.checked)}
          />
          {pending.length
            ? "Autorizo pular as paradas " +
              pending.map((p) => p.seq + " · " + p.siteCode).join(", ") +
              " e manter a custódia"
            : "Confirmo o encerramento com custódia dos volumes restantes"}
        </label>
        <button disabled={!ready}>Encerrar viagem por falha</button>
      </form>
      {approval.error && <p role="alert">{approval.error.message}</p>}
    </div>
  );
}
