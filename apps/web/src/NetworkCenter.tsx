import { warehouseMap } from "./warehouseMap";
import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
import type { Membership } from "./Jobs";
import {
  networkScene,
  warehouseShape,
  types,
  modes,
  type Lane,
  type Site,
} from "./networkScene";
import { routeScene, type Alternative } from "./routeScene";
import NetworkMap, { type JourneyLayer } from "./NetworkMap";
import { DriverNotes } from "./DriverPortal";
import { warehouseScene, type WarehouseScene } from "./warehouseScene";
import { orderPaths } from "./orderPaths";
import { kilometers } from "./transportMetrics";
import "./networkCenter.css";

const Warehouse = lazy(() => import("./Warehouse"));
const Factory = lazy(() => import("./FactoryTwin"));
type M = components["schemas"];
type Journey = Required<M["TripSummary"]>;
const states: Record<string, string> = {
  DISPATCHED: "Despachada",
  IN_TRANSIT: "Em trânsito",
  PLANNED: "Planejada",
  APPROVED: "Aprovada",
  FAILED: "Encerrada por falha",
  COMPLETED: "Concluída",
  CANCELLED: "Cancelada",
};
async function links(tenant: string) {
  const rows: Lane[] = [];
  for (let page = 0; page <= 10000; page++) {
    const batch = await api<Lane[]>("lanes?page=" + page, tenant);
    rows.push(...batch);
    if (batch.length < 50) return rows;
  }
  throw Error("Limite de páginas de ligações atingido.");
}
async function route(tenant: string, siteId: string, id: string) {
  const q = "?siteId=" + siteId;
  const path = "transport/trips/" + id;
  const detail = await api<Required<M["TripDetail"]>>(path + q, tenant);
  const t = detail.trip;
  if (!t.loadId || !t.runId || t.siteId !== siteId || t.id !== id)
    throw Error("Viagem divergente da base.");
  const [raw, feed, manifest] = await Promise.all([
    api<unknown>("transport/routes/" + t.runId + q, tenant),
    api<Required<M["TelemetryFeed"]>>(path + "/telemetry" + q, tenant),
    api<Required<M["LoadDetail"]>>("transport/loads/" + t.loadId + q, tenant),
  ]);
  const plan = routeScene(raw, t.runId, siteId);
  const line = plan.plans[t.alternative as Alternative]?.trips.find(
    (r) => r.vehicleId === t.vehicleCode && r.driverId === t.driverCode,
  );
  if (!line)
    throw Error("O veículo e o motorista não conferem com a proposta.");
  if (manifest.load.id !== t.loadId) throw Error("Carga divergente da viagem.");
  const orders = orderPaths(
    manifest.units,
    detail.stops,
    line.visits,
    line.segments,
  );
  const sample = feed.points[0];
  const layer: JourneyLayer = {
    paths: line.segments.map((s) => s.coordinates),
  };
  if (sample) {
    if (
      sample.source !== "SIMULATED_GRAPH" ||
      sample.quality !== "ESTIMATED" ||
      sample.latitude == null ||
      sample.longitude == null ||
      !sample.sampledAt ||
      !feed.legs.some((l) => l.leg === sample.leg)
    )
      throw Error("Posição sem referência no percurso.");
    layer.truck = {
      code: line.vehicleId,
      coordinate: [sample.longitude, sample.latitude],
    };
  }
  return { detail, layer, sample, orders, meters: line.meters };
}
type Props = { member: Membership; sites: Site[]; base: Site };
export default function NetworkCenter({ member, sites, base }: Props) {
  const tenant = member.tenantId;
  const cache = useQueryClient();
  const [modelSite, model] = useState("");
  const [mode, filter] = useState("ALL"),
    [status, limit] = useState("ALL"),
    [focus, setFocus] = useState(base.id),
    [visitId, chooseVisit] = useState(""),
    [tripId, chooseTrip] = useState(""),
    [page, turn] = useState(0);
  const [panel, open] = useState<"SITE" | "TRIP" | "FACTORY" | "WAREHOUSE">(
    "SITE",
  );
  const choose = useCallback((id: string) => {
    model("");
    setFocus(id);
    open("SITE");
  }, []);
  const inspect = useCallback(() => open("TRIP"), []);
  const lanes = useQuery({
    queryKey: ["network-links", tenant],
    queryFn: () => links(tenant),
  });
  const trips = useQuery({
    queryKey: ["trips", tenant, base.id, "network", page],
    queryFn: () =>
      api<Journey[]>(
        "transport/trips?siteId=" + base.id + "&page=" + page,
        tenant,
      ),
  });
  const track = useQuery({
    queryKey: ["trips", tenant, base.id, "track", tripId],
    enabled: !!tripId,
    queryFn: () => route(tenant, base.id, tripId),
    refetchInterval: (q) =>
      q.state.data?.detail.trip.state === "IN_TRANSIT" ? 15000 : false,
  });
  const layout = useMemo(() => {
    if (!lanes.data) return;
    try {
      return { scene: networkScene(sites, lanes.data, mode, status) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Rede inconsistente." };
    }
  }, [sites, lanes.data, mode, status]);
  const scene = layout?.scene;
  const selected = scene?.nodes.find((n) => n.id === focus) ?? scene?.nodes[0];
  const showModel = !!selected && modelSite === selected.id && panel === "SITE";
  const structure = useQuery({
    queryKey: ["stock", tenant, modelSite, "warehouse", ""],
    enabled: showModel,
    queryFn: () =>
      api<unknown>(
        "warehouse/layout?siteId=" + modelSite + "&sku=",
        tenant,
      ).then((raw) => warehouseScene(raw, modelSite)),
    refetchInterval: showModel ? 15000 : false,
    select: useCallback(
      (layout: WarehouseScene) => {
        if (!showModel || !selected) return null;
        const shape = warehouseShape(selected, {
          siteId: layout.siteId,
          floor: layout.floor,
        });
        return shape ? { shape, interior: warehouseMap(shape, layout) } : null;
      },
      [selected, showModel],
    ),
  });
  const building =
    showModel && !structure.error ? structure.data?.shape : undefined;
  const interior = building ? structure.data?.interior : undefined;
  const journey = track.error ? undefined : track.data;
  const order = journey?.orders.find((o) => o.visitId === visitId);
  const layer = useMemo(
    () =>
      order && journey
        ? { ...journey.layer, paths: order.paths }
        : journey?.layer,
    [order, journey],
  );
  const next = journey?.detail.stops.find(
    (s) => s.kind === "DROPOFF" && s.state !== "DELIVERED",
  );
  const when = (date: string) =>
    new Date(date).toLocaleString("pt-BR", { timeZone: base.zone });
  const refresh = () => {
    void Promise.all(
      ["sites", "network-links", "trips", "stock"].map((key) =>
        cache.invalidateQueries({ queryKey: [key, tenant] }),
      ),
    );
  };
  const reset = (page: number) => {
    turn(page);
    chooseTrip("");
    chooseVisit("");
    open("SITE");
  };
  const error = lanes.error?.message ?? layout?.error;
  return (
    <>
      <section className="network-center" aria-label="Central da rede">
        <header>
          <div>
            <p className="eyebrow">Laboratório · Rede georreferenciada</p>
            <h2>
              {scene
                ? scene.nodes.length +
                  " unidades · " +
                  scene.links.length +
                  " ligações"
                : "Cadastro de rede"}
            </h2>
          </div>
          <button
            onClick={refresh}
            disabled={lanes.isFetching || trips.isFetching || track.isFetching}
          >
            <RefreshCw />
            Atualizar rede
          </button>
        </header>
        <div className="network-filters">
          <label>
            Operação
            <select
              value={mode}
              onChange={(e) => {
                model("");
                filter(e.target.value);
                open("SITE");
              }}
            >
              <option value="ALL">Toda a rede</option>
              {Object.entries(modes).map(([key, value]) => (
                <option key={key} value={key}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label>
            Disponibilidade
            <select
              value={status}
              onChange={(e) => {
                model("");
                limit(e.target.value);
                open("SITE");
              }}
            >
              <option value="ALL">Todas</option>
              <option value="ACTIVE">Disponíveis</option>
              <option value="INACTIVE">Indisponíveis</option>
            </select>
          </label>
          <label>
            Viagem de {base.code}
            <select
              disabled={!trips.data}
              value={tripId}
              onChange={(e) => {
                model("");
                chooseTrip(e.target.value);
                chooseVisit("");
                open(e.target.value ? "TRIP" : "SITE");
              }}
            >
              <option value="">Sem sobreposição</option>
              {trips.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.vehicleCode} · {states[t.state]} · {t.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          {(page > 0 || trips.data?.length === 50) && (
            <div className="flex gap-2">
              <button disabled={!page} onClick={() => reset(page - 1)}>
                Anteriores
              </button>
              <button
                disabled={page === 10000 || trips.data?.length !== 50}
                onClick={() => reset(page + 1)}
              >
                Próximas
              </button>
            </div>
          )}
        </div>
        {trips.error && <p role="alert">{trips.error.message}</p>}
        {error ? (
          <p role="alert">{error}</p>
        ) : !scene ? (
          <p role="status">Carregando a rede…</p>
        ) : (
          <>
            <div className="network-layout">
              <div>
                {scene.nodes.length ||
                layer?.paths.some((p) => p.length > 1) ? (
                  <NetworkMap
                    building={building}
                    interior={interior}
                    scene={scene}
                    selected={selected}
                    select={choose}
                    journey={layer}
                    inspect={inspect}
                  />
                ) : (
                  <p className="network-offline">
                    Nenhuma ligação para os filtros atuais.
                  </p>
                )}
                <div className="network-key">
                  <span>Rodoviária</span>
                  <span>Marítima</span>
                  <span>Indisponível</span>
                  <span>Agrupamento</span>
                  {journey && <span>{order ? "Pedido · plano" : "Plano"}</span>}
                </div>
              </div>
              <aside aria-label="Detalhe da rede">
                <label>
                  Unidade da rede
                  <select
                    value={selected?.id ?? ""}
                    disabled={!selected}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {scene.nodes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {tripId && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => open("SITE")}
                      aria-pressed={panel !== "TRIP"}
                    >
                      Unidade
                    </button>
                    <button onClick={inspect} aria-pressed={panel === "TRIP"}>
                      Viagem
                    </button>
                  </div>
                )}
                {panel === "TRIP" ? (
                  track.error ? (
                    <p role="alert">{track.error.message}</p>
                  ) : !journey ? (
                    <p role="status">Conferindo a viagem…</p>
                  ) : (
                    <>
                      <p className="eyebrow">
                        {states[journey.detail.trip.state!]} ·{" "}
                        {journey.detail.trip.vehicleCode}
                      </p>
                      <h3>Viagem {tripId.slice(0, 8)}</h3>
                      <p>
                        Carga {journey.detail.trip.loadId?.slice(0, 8)} ·{" "}
                        {kilometers(journey.meters)} no plano
                      </p>
                      <label>
                        Caminho do pedido
                        <select
                          value={order?.visitId ?? ""}
                          onChange={(e) => chooseVisit(e.target.value)}
                        >
                          <option value="">Viagem completa</option>
                          {journey.orders.map((o) => (
                            <option key={o.visitId} value={o.visitId}>
                              {o.order.slice(0, 8)} · {o.destination} ·{" "}
                              {o.visitId.slice(0, 8)}
                            </option>
                          ))}
                        </select>
                      </label>
                      {order && (
                        <div
                          aria-label="Trajeto planejado do pedido"
                          role="group"
                        >
                          <p className="break-all">Pedido {order.order}</p>
                          <p>
                            {order.count}{" "}
                            {order.count === 1 ? "volume" : "volumes"} ·{" "}
                            {kilometers(order.meters)} a bordo no plano
                          </p>
                          <p>
                            {order.sites
                              .filter((site, i) => site !== order.sites[i - 1])
                              .join(" → ")}
                          </p>
                        </div>
                      )}
                      {next?.arrivalAt ? (
                        <p>
                          Chegada prevista em {next.siteCode} ·{" "}
                          {when(next.arrivalAt)} · {base.zone}
                        </p>
                      ) : (
                        <p>Sem entrega pendente.</p>
                      )}
                      {journey.sample?.sampledAt ? (
                        <p>
                          Última estimativa simulada ·{" "}
                          {when(journey.sample.sampledAt)} · {base.zone}
                          {journey.sample.delayed ? " · Atrasada" : ""}
                          {journey.sample.outOfOrder ? " · Fora de ordem" : ""}
                        </p>
                      ) : (
                        <p>Sem posição simulada.</p>
                      )}
                      <DriverNotes
                        notes={journey.detail.reports}
                        zone={base.zone}
                      />
                    </>
                  )
                ) : (
                  selected && (
                    <>
                      <p className="eyebrow">
                        {types[selected.kind]} ·{" "}
                        {selected.active ? "Ativa" : "Inativa"}
                      </p>
                      <h3>{selected.name}</h3>
                      <p>
                        {selected.code} · {selected.zone}
                      </p>
                      <small>
                        {selected.longitude}, {selected.latitude} (lon, lat)
                      </small>
                      {selected.kind === "FACTORY" &&
                        ["ADMIN", "PLANNER", "AUDITOR"].includes(
                          member.role,
                        ) && (
                          <button
                            aria-pressed={panel === "FACTORY"}
                            onClick={() =>
                              open(panel === "FACTORY" ? "SITE" : "FACTORY")
                            }
                          >
                            Gêmeo da fábrica
                          </button>
                        )}
                      {["DC", "FACTORY"].includes(selected.kind) && (
                        <button
                          aria-pressed={panel === "WAREHOUSE"}
                          onClick={() =>
                            open(panel === "WAREHOUSE" ? "SITE" : "WAREHOUSE")
                          }
                        >
                          Planta do armazém
                        </button>
                      )}
                      {["DC", "FACTORY"].includes(selected.kind) && (
                        <>
                          <button
                            aria-pressed={showModel}
                            onClick={() => {
                              model(showModel ? "" : selected.id);
                              open("SITE");
                            }}
                          >
                            {showModel ? "Voltar à rede" : "Ver armazém em 3D"}
                          </button>
                          {showModel &&
                            (structure.error ? (
                              <p role="alert">{structure.error.message}</p>
                            ) : structure.isPending ? (
                              <p role="status">Conferindo a planta…</p>
                            ) : building ? (
                              <div className="network-dimensions">
                                <strong>
                                  Armazém · revisão{" "}
                                  {building.properties.revision}
                                </strong>
                                <p>
                                  {[
                                    building.properties.width,
                                    building.properties.depth,
                                    building.properties.height,
                                  ]
                                    .map((n) => n.toLocaleString("pt-BR"))
                                    .join(" × ")}{" "}
                                  m
                                </p>
                                <small>
                                  Largura, profundidade e altura da planta.
                                  Símbolo orientado ao norte e centrado na
                                  unidade. Posição esquemática.
                                </small>
                                {interior && (
                                  <div className="network-storage">
                                    <p>
                                      {interior.occupied} de {interior.bins}{" "}
                                      posições com lotes
                                    </p>
                                    <small>
                                      Verde indica ocupação. As colunas nos
                                      cantos marcam o pé-direito. Selecione uma
                                      posição no mapa para consultar o código.
                                    </small>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p role="status">
                                Unidade sem planta cadastrada.
                              </p>
                            ))}
                        </>
                      )}
                      <h4>Ligações da unidade</h4>
                      {scene.links
                        .filter(({ lane }) =>
                          [lane.source, lane.destination].includes(selected.id),
                        )
                        .map(({ lane, source, destination }) => (
                          <button
                            className="network-link"
                            key={lane.id}
                            onClick={() =>
                              choose(
                                selected.id === lane.source
                                  ? lane.destination
                                  : lane.source,
                              )
                            }
                          >
                            {source.code} → {destination.code}
                            <small>
                              {modes[lane.mode]} ·{" "}
                              {lane.eligible ? "Disponível" : "Indisponível"} ·{" "}
                              {lane.durationS} s
                            </small>
                          </button>
                        ))}
                      {!scene.links.some(({ lane }) =>
                        [lane.source, lane.destination].includes(selected.id),
                      ) && <p>Sem ligações neste filtro.</p>}
                    </>
                  )
                )}
              </aside>
            </div>
            <p>
              Mapa esquemático offline. Ligações cadastrais abstratas e vias
              sintéticas. Os filtros mantêm as extremidades das ligações e a
              viagem selecionada. A posição simulada não representa GPS.
            </p>
          </>
        )}
      </section>
      {selected && !error && (
        <Suspense fallback={<p>Carregando unidade…</p>}>
          {panel === "FACTORY" && selected.kind === "FACTORY" && (
            <Factory
              key={tenant + selected.id}
              member={member}
              site={selected.id}
            />
          )}
          {panel === "WAREHOUSE" &&
            ["FACTORY", "DC"].includes(selected.kind) && (
              <Warehouse key={selected.id} member={member} site={selected} />
            )}
        </Suspense>
      )}
    </>
  );
}
