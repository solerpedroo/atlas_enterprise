import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { components } from "./schema";
import { api } from "./session";
type M = components["schemas"];
type Mission = Required<M["RescueMission"]>;
type Command = Required<M["HandOver"]>;

export default function RescueHandover({
  tenant,
  mission: m,
}: {
  tenant: string;
  mission: Mission;
}) {
  const [text, scan] = useState("");
  const [reason, explain] = useState("");
  const [confirmed, confirm] = useState(false);
  const cache = useQueryClient();
  const last = useRef({ request: "", key: "" });
  const handover = useMutation({
    mutationFn: (command: Command) => {
      const request = JSON.stringify(command);
      if (last.current.request !== request)
        last.current = { request, key: crypto.randomUUID() };
      return api<{ id: string }>(
        "driver/rescues/" + m.reviewId + "/handover",
        tenant,
        command,
        last.current.key,
      );
    },
    onSettled: () =>
      Promise.all(
        [
          "driver/rescues",
          "driver/trips",
          "trips",
          "fleet",
          "rescue",
          "transport/incidents",
        ].map((root) => cache.invalidateQueries({ queryKey: [root, tenant] })),
      ),
  });
  const status = m.custody;
  if (!status || status.transferredAt) return null;
  const positions = status.positions ?? [];
  if (!positions.length || positions.length !== status.packages)
    return (
      <p role="alert">
        Arranjo incompatível com os volumes retidos. Mantenha a custódia e
        contate o transporte.
      </p>
    );
  if (Date.parse(m.endsAt) <= Date.now())
    return (
      <p role="alert">Reserva vencida. A transferência permanece bloqueada.</p>
    );
  if (!m.original && !status.offeredAt)
    return (
      <p className="driver-notes">
        Aguardando conferência do motorista original.
      </p>
    );
  if (m.original && status.offeredAt)
    return (
      <p className="driver-notes">
        Conferência registrada. Aguarde o aceite da equipe de socorro.
      </p>
    );
  const labels = text.split(/\s+/).filter(Boolean);
  const repeated = labels.length !== new Set(labels).size;
  const ready =
    !repeated &&
    labels.length === status.packages &&
    reason.trim() &&
    confirmed &&
    !handover.isPending;
  return (
    <form
      className="driver-form"
      aria-label="Conferência de custódia"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        handover.mutate({
          labels,
          action: m.original ? "OFFER" : "ACCEPT",
          reason: reason.trim(),
        });
      }}
    >
      <h3>
        {m.original
          ? "Conferir volumes retidos"
          : "Receber os volumes no socorro"}
      </h3>
      <p>
        Confira os lacres e as etiquetas no local. O aceite da segunda pessoa
        transfere a custódia dos {status.packages} volumes.
      </p>
      <details>
        <summary>Arranjo de carga · {m.vehicle}</summary>
        <p>
          Ordem de colocação. Coordenadas X, Y e Z em milímetros, a partir da
          porta.
        </p>
        {positions.map((p) => (
          <p key={p.positionNo}>
            {p.positionNo} · {p.grossG! / 1000} kg · {p.widthMm} × {p.heightMm}{" "}
            × {p.depthMm} mm · {p.rotation} · ({p.x}, {p.y}, {p.z})
          </p>
        ))}
      </details>
      <label>
        Etiquetas dos volumes
        <textarea
          rows={4}
          value={text}
          maxLength={20000}
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          placeholder="Um código por linha"
          onChange={(e) => {
            scan(e.target.value);
            confirm(false);
          }}
        />
      </label>
      <small aria-live="polite">
        {labels.length} de {status.packages} etiquetas
      </small>
      {repeated && <p role="alert">Etiqueta repetida.</p>}
      <label>
        Registro da conferência
        <textarea
          rows={2}
          value={reason}
          required
          maxLength={200}
          onChange={(e) => explain(e.target.value)}
        />
      </label>
      <label>
        <input
          type="checkbox"
          required
          checked={confirmed}
          onChange={(e) => confirm(e.target.checked)}
        />
        {m.original
          ? "Conferi os lacres e os volumes no ponto de encontro"
          : "Conferi os lacres e o posicionamento dos volumes no veículo de socorro"}
      </label>
      <button className="primary" disabled={!ready}>
        {m.original ? "Registrar conferência" : "Aceitar custódia"}
      </button>
      {handover.error && <p role="alert">{handover.error.message}</p>}
    </form>
  );
}
