import GateRouteForm from "./GateRouteForm";
import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import { pages } from "./transportPages";
import type { components } from "./schema";

type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
const path = "transport/exports";

export default function ExportWindow({
  tenant,
  siteId,
  load,
  cargoId,
  write,
}: {
  tenant: string;
  siteId: string;
  load: Row<"LoadSummary">;
  cargoId: string;
  write: boolean;
}) {
  const [choice, setChoice] = useState("");
  const key = ["export", tenant, siteId, load.id];
  const query = "?siteId=" + siteId + "&loadId=" + load.id;
  const cache = useQueryClient();
  const last = useRef<{ payload: string; id: string } | null>(null);
  const gates = useQuery({
    queryKey: [...key, "gates"],
    queryFn: () => pages<Row<"ExportGate">>(path + "/gates" + query, tenant),
  });
  const gate =
    gates.data?.find((g) => g.gateId + g.laneId === choice) ?? gates.data?.[0];
  const history = useQuery({
    queryKey: [...key, "history"],
    queryFn: () => pages<Row<"ExportVisit">>(path + query, tenant),
    refetchInterval: 15000,
  });
  const current = history.data?.find((v) => v.state === "SCHEDULED");
  const boxes = useQuery({
    queryKey: [...key, "boxes", gate?.terminalId],
    enabled: !!gate && write && !current,
    queryFn: () =>
      pages<Row<"ExportBox">>(
        path + "/boxes?terminalId=" + gate!.terminalId,
        tenant,
      ),
  });
  const save = useMutation({
    mutationFn: async (data: FormData) => {
      if (!gate) throw Error("Escolha um portão.");
      const when = (k: string) =>
        new Date(String(data.get(k)) + "Z").toISOString();
      const body: M["ExportWindow"] = {
        siteId,
        loadId: load.id,
        loadVersion: load.version,
        cargoId,
        terminalId: gate.terminalId,
        destination: gate.destination,
        laneId: gate.laneId,
        laneVersion: gate.laneVersion,
        gateId: gate.gateId,
        channel: Number(data.get("channel")),
        containerId: String(data.get("container")),
        startsAt: when("start"),
        endsAt: when("end"),
        reason: String(data.get("reason")),
      };
      const payload = JSON.stringify(body);
      if (last.current?.payload !== payload)
        last.current = { payload, id: crypto.randomUUID() };
      await api(path, tenant, body, last.current.id);
    },
    onSuccess: () => cache.invalidateQueries({ queryKey: key }),
  });
  const error = gates.error ?? history.error ?? boxes.error;
  if (error) return <p role="alert">{error.message}</p>;
  if (history.isPending || gates.isPending)
    return <p role="status">Consultando janelas de exportação…</p>;
  if (!gate && !current) return null;
  return (
    <section aria-label="Agendamento de exportação" className="detail">
      <h2>Agendamento de exportação</h2>
      {current ? (
        <>
          <p role="status">
            {current.current ? "Janela reservada" : "Revisão necessária"} ·{" "}
            {current.container} · {current.terminal} → {current.target}
          </p>
          <p>
            Portão {current.gate} · Faixa {current.channel} ·{" "}
            {new Date(current.startsAt).toLocaleString("pt-BR", {
              timeZone: "UTC",
            })}{" "}
            –{" "}
            {new Date(current.endsAt).toLocaleString("pt-BR", {
              timeZone: "UTC",
            })}{" "}
            UTC
          </p>
          <p>
            Arranjo vinculado {current.cargoId.slice(0, 8)} · Deslocamento
            interno X {current.shiftX} mm e Z {current.shiftZ} mm
          </p>
          {write && current.current && current.cargoId === cargoId && (
            <GateRouteForm
              key={current.id}
              tenant={tenant}
              siteId={siteId}
              vehicleId={load.vehicleId}
              visit={current}
            />
          )}
        </>
      ) : write && gate ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(new FormData(e.currentTarget));
          }}
        >
          <label>
            Rota marítima e portão
            <select
              value={gate.gateId + gate.laneId}
              onChange={(e) => setChoice(e.target.value)}
            >
              {gates.data?.map((g) => (
                <option key={g.gateId + g.laneId} value={g.gateId + g.laneId}>
                  {g.terminal} → {g.target} · {g.code}
                </option>
              ))}
            </select>
          </label>
          <label>
            Faixa de entrada
            <input
              type="number"
              name="channel"
              required
              min={1}
              max={gate.lanes}
              defaultValue={1}
            />
          </label>
          <label>
            Contêiner de exportação
            <select key={gate.terminalId} name="container" required>
              <option value="">Selecione</option>
              {boxes.data
                ?.filter((b) => b.grossG - b.tareG === load.grossG)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.feet} pés · {b.grossG / 1000} kg
                  </option>
                ))}
            </select>
          </label>
          <label>
            Entrada prevista (UTC)
            <input type="datetime-local" required name="start" />
          </label>
          <label>
            Fim da janela (UTC)
            <input type="datetime-local" required name="end" />
          </label>
          <label>
            Motivo da reserva
            <input required maxLength={200} name="reason" />
          </label>
          <p>
            Somente contêineres livres cuja massa líquida corresponde aos
            volumes. O Core verifica dimensões, veículo e disponibilidade antes
            da reserva.
          </p>
          {save.error && <p role="alert">{save.error.message}</p>}
          <button
            className="primary"
            disabled={save.isPending || boxes.isPending}
          >
            Reservar janela no portão
          </button>
        </form>
      ) : (
        <p>Sem agendamento ativo.</p>
      )}
    </section>
  );
}
