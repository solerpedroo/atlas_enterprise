import { lazy, Suspense, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import { routeScene, type Alternative } from "./routeScene";
import type { components } from "./schema";
const View = lazy(() => import("./RouteMap"));
type M = components["schemas"];
type Props = {
  tenant: string;
  trip: Required<M["TripSummary"]>;
  zone: string;
  write: boolean;
};

export default function TripTelemetry(props: Props) {
  const [expanded, show] = useState(false);
  return (
    <div className="trip-telemetry">
      <button aria-expanded={expanded} onClick={() => show(!expanded)}>
        {expanded ? "Ocultar" : "Ver"} telemetria simulada
      </button>
      {expanded && <TelemetryPanel {...props} key={props.trip.id} />}
    </div>
  );
}

function TelemetryPanel({ tenant, trip, zone, write }: Props) {
  const path = "transport/trips/" + trip.id + "/telemetry",
    q = "?siteId=" + trip.siteId;
  const [page, turn] = useState(0),
    [leg, select] = useState(0),
    [focus, pick] = useState("");
  const cache = useQueryClient();
  const prior = useRef({ body: "", key: "" });
  const plan = useQuery({
    queryKey: ["telemetry-plan", tenant, trip.siteId, trip.runId],
    queryFn: async () =>
      routeScene(
        await api<unknown>("transport/routes/" + trip.runId + q, tenant),
        trip.runId,
        trip.siteId,
      ),
    staleTime: Infinity,
  });
  const feed = useQuery({
    queryKey: [path, tenant, page],
    queryFn: () =>
      api<Required<M["TelemetryFeed"]>>(path + q + "&page=" + page, tenant),
    refetchInterval: trip.state === "IN_TRANSIT" ? 5000 : false,
  });
  const save = useMutation({
    mutationFn: (body: M["TelemetryCommand"]) => {
      const encoded = JSON.stringify(body);
      if (encoded !== prior.current.body)
        prior.current = { body: encoded, key: crypto.randomUUID() };
      return api<{ id: string }>(path, tenant, body, prior.current.key);
    },
    onSuccess: () => {
      turn(0);
      pick("");
      prior.current.body = "";
    },
    onSettled: () => cache.invalidateQueries({ queryKey: [path, tenant] }),
  });
  const error = plan.error ?? feed.error;
  if (error) return <p role="alert">{error.message}</p>;
  if (!feed.data || !plan.data) return <p role="status">Conferindo trajeto…</p>;
  const scene = plan.data;
  const route = scene.plans[trip.alternative as Alternative]?.trips.find(
    (t) => t.vehicleId === trip.vehicleCode && t.driverId === trip.driverCode,
  );
  if (!route) return <p role="alert">O plano não corresponde à viagem.</p>;
  const { legs, points } = feed.data;
  const active = legs.find((l) => l.leg === leg) ?? legs.at(-1);
  const point = points.find((p) => p.id === focus) ?? points[0];
  return (
    <section aria-label="Telemetria simulada">
      <header>
        <div>
          <p className="eyebrow">Simulação · {scene.graph.version}</p>
          <h3>Posição estimada na via</h3>
        </div>
      </header>
      <p>
        Amostras calculadas pelo tempo de percurso desde a saída registrada. Não
        representam GPS nem confirmam entrega.
      </p>
      {write && active && (
        <form
          key={active.leg}
          className="fleet-form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save.mutate({
              siteId: trip.siteId,
              leg: active.leg!,
              elapsedS: Number(f.get("elapsed")),
              reason: "Amostra de telemetria simulada no grafo da viagem",
            });
          }}
        >
          <label>
            Trecho iniciado
            <select
              value={active.leg}
              onChange={(e) => select(Number(e.target.value))}
            >
              {legs.map((l) => (
                <option value={l.leg} key={l.leg}>
                  {l.origin} → {l.destination} · {l.seconds} s
                </option>
              ))}
            </select>
          </label>
          <label>
            Segundos desde a saída (0 a {active.availableS})
            <input
              required
              type="number"
              min={0}
              max={active.availableS}
              step={1}
              name="elapsed"
              defaultValue={active.availableS}
            />
          </label>
          <button className="primary" disabled={save.isPending}>
            Gerar amostra
          </button>
        </form>
      )}
      {save.error && (
        <p role="alert">
          {save.error.message} Cada segundo do trecho admite uma única amostra.
        </p>
      )}
      {save.data && (
        <p role="status">Amostra registrada · {save.data.id.slice(0, 8)}</p>
      )}
      {point ? (
        <>
          <p>
            {point.id === points[0]?.id && page === 0
              ? "Última posição estimada"
              : "Posição histórica"}{" "}
            · sequência {point.sequenceNo} · {point.longitude!.toFixed(6)},{" "}
            {point.latitude!.toFixed(6)}
          </p>
          <Suspense fallback={<p>Abrindo mapa…</p>}>
            <View scene={scene} trip={route} sample={point} />
          </Suspense>
          <div className="fleet-scroll">
            <table aria-label="Amostras de telemetria">
              <thead>
                <tr>
                  <th>Sequência</th>
                  <th>Instante ({zone})</th>
                  <th>Trecho</th>
                  <th>Qualidade</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <button
                        aria-pressed={point.id === p.id}
                        onClick={() => pick(p.id!)}
                      >
                        {p.sequenceNo}
                      </button>
                    </td>
                    <td>
                      {new Date(p.sampledAt!).toLocaleString("pt-BR", {
                        timeZone: zone,
                      })}
                    </td>
                    <td>
                      {p.leg} · +{p.elapsedS} s
                    </td>
                    <td>
                      Estimada{p.delayed ? " · atrasada" : ""}
                      {p.outOfOrder ? " · fora de ordem" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p>Nenhuma amostra registrada nesta página.</p>
      )}
      {(page > 0 || points.length === 50) && (
        <footer>
          <button disabled={!page} onClick={() => turn(page - 1)}>
            Anterior
          </button>
          {page + 1}
          <button
            disabled={points.length < 50 || page === 1728}
            onClick={() => turn(page + 1)}
          >
            Próxima
          </button>
        </footer>
      )}
    </section>
  );
}
