import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
    mutationFn: (body: Required<M["FailTrip"]>) => {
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
  const failed =
    stops.some((s) => s.state === "FAILED") ||
    reports.some((r) => r.kind === "BREAKDOWN" && !r.resolved);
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
          if (!confirm || !reason.trim() || approval.isPending) return;
          approval.mutate({
            siteId: trip.siteId!,
            version: trip.version!,
            reason: reason.trim(),
            retained: held.map((p) => p.unitId!),
            skipped: pending.map((s) => s.seq!),
          });
        }}
      >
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
        <button disabled={!confirm || !reason.trim() || approval.isPending}>
          Encerrar viagem por falha
        </button>
      </form>
      {approval.error && <p role="alert">{approval.error.message}</p>}
    </div>
  );
}
