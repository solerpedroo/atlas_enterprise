import { useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import { pages } from "./transportPages";
import type { components } from "./schema";

type M = components["schemas"];
type Resource = Required<M["FleetResource"]>;
type Shift = Required<M["CalendarEntry"]>;
const stamp = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "UTC",
    dateStyle: "short",
    timeStyle: "short",
  });
const root = "transport/routes";
const fleet = "transport/fleet";

export default function GateRouteForm({
  tenant,
  siteId,
  vehicleId,
  visit,
}: {
  tenant: string;
  siteId: string;
  vehicleId: string;
  visit: Required<M["ExportVisit"]>;
}) {
  const [id, choose] = useState("");
  const query = "?siteId=" + siteId;
  const cache = useQueryClient();
  const last = useRef<{ body: string; key: string } | null>(null);
  const scope = ["gate-route", tenant, siteId, visit.id];
  const drivers = useQuery({
    queryKey: [...scope, "drivers", vehicleId],
    queryFn: async () => {
      const [vehicles, drivers] = await Promise.all(
        ["VEHICLE", "DRIVER"].map((kind) =>
          pages<Resource>(fleet + query + "&kind=" + kind, tenant),
        ),
      );
      const truck = vehicles!.find((v) => v.id === vehicleId);
      return drivers!.filter(
        (d) => truck && d.vehicleClass === truck.vehicleClass,
      );
    },
  });
  const driver = drivers.data?.find((d) => d.id === id);
  const shifts = useQuery({
    queryKey: [...scope, "shifts", id],
    enabled: !!driver,
    queryFn: () => pages<Shift>(fleet + "/" + id + "/calendar" + query, tenant),
  });
  const plan = useMutation({
    mutationFn: async (form: FormData) => {
      if (!driver) throw Error("Selecione um condutor.");
      const data: M["GateRouteCommand"] = {
        siteId,
        appointmentId: visit.id,
        driverId: driver.id,
        driverVersion: driver.version,
        shiftId: String(form.get("shift")),
        loadingS: Number(form.get("loading")),
        gateS: Number(form.get("service")),
        returnToDepot: form.has("back"),
        reason: String(form.get("reason")),
      };
      const body = JSON.stringify(data);
      if (last.current?.body !== body)
        last.current = { body, key: crypto.randomUUID() };
      return api<{ id: string }>(
        root + "/gate",
        tenant,
        data,
        last.current.key,
      );
    },
    onSuccess: () =>
      cache.invalidateQueries({ queryKey: ["routes", tenant, siteId] }),
  });
  const result = useQuery({
    queryKey: [...scope, "result", plan.data?.id],
    enabled: !!plan.data,
    queryFn: () =>
      api<Required<M["RouteDetail"]>>(
        root + "/" + plan.data!.id + query,
        tenant,
      ),
    refetchInterval: (q) =>
      q.state.data?.run?.state === "QUEUED" ? 1200 : false,
  });
  const error = drivers.error ?? shifts.error ?? plan.error ?? result.error;
  const state = result.data?.run.state;
  return (
    <section className="gate-route" aria-label="Rota até o terminal">
      <header>
        <div>
          <p className="eyebrow">Transporte terrestre · {visit.container}</p>
          <h3>Rota até {visit.terminal}</h3>
        </div>
        <div>
          <small>Janela do portão · UTC</small>
          <p>
            {stamp(visit.startsAt)} – {stamp(visit.endsAt)}
          </p>
        </div>
      </header>
      <p>
        O cálculo usa a massa bruta do contêiner e a janela de entrada. O
        motorista ainda não fica reservado.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          plan.mutate(new FormData(e.currentTarget));
        }}
      >
        <fieldset
          disabled={plan.isPending || state === "QUEUED"}
          className="gate-fields"
        >
          <label>
            Condutor para o porto
            <select
              required
              value={id}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Selecione</option>
              {drivers.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code}
                </option>
              ))}
            </select>
          </label>
          <label className="gate-shift">
            Turno para o porto (UTC)
            <select
              key={id}
              name="shift"
              required
              disabled={!driver || shifts.isPending}
            >
              <option value="">Selecione</option>
              {shifts.data
                ?.filter(
                  (w) =>
                    w.kind === "SHIFT" &&
                    !w.cancelled &&
                    Date.parse(w.endsAt) > Date.parse(visit.startsAt) &&
                    Date.parse(w.startsAt) < Date.parse(visit.endsAt),
                )
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {stamp(w.startsAt)} – {stamp(w.endsAt)}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Coleta do contêiner (s)
            <input
              name="loading"
              type="number"
              required
              min={1}
              max={86400}
              defaultValue={120}
            />
          </label>
          <label>
            Atendimento no portão (s)
            <input
              name="service"
              type="number"
              required
              min={1}
              max={86400}
              defaultValue={300}
            />
          </label>
          <label className="gate-return">
            <input type="checkbox" name="back" defaultChecked />
            Retorno do caminhão à base
          </label>
          <label className="gate-reason">
            Motivo da rota ao porto
            <input name="reason" required maxLength={200} />
          </label>
          <button className="primary" disabled={!driver || !shifts.data}>
            Calcular rota ao porto
          </button>
        </fieldset>
      </form>
      {error && <p role="alert">{error.message}</p>}
      {plan.data && (
        <p role="status">
          {state === "SUCCEEDED"
            ? "Rota ao porto viável"
            : state === "PARTIAL"
              ? "Contêiner não atendido"
              : state === "TIMED_OUT"
                ? "Tempo de busca esgotado"
                : "Calculando rota"}{" "}
          · Consulte a proposta {plan.data.id.slice(0, 8)} em Rotas.
        </p>
      )}
    </section>
  );
}
