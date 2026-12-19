import { LinkCargo, TripBoard } from "./TripBoard";
import { lazy, Suspense, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
import { routeScene, type Alternative, type RouteScene } from "./routeScene";
import "./routes.css";
const MapView = lazy(() => import("./RouteMap"));
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Props = { siteId: string; tenant: string; zone: string; write: boolean };
type Resource = Row<"FleetResource">;
const root = "transport/routes";
const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const km = (meters: number) =>
  (meters / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 }) + " km";
const local = (time: string | number, zone: string) =>
  new Date(time).toLocaleString("pt-BR", { timeZone: zone });
const status: Record<string, string> = {
  SUCCEEDED: "Viável",
  PARTIAL: "Parcial",
  QUEUED: "Calculando…",
  TIMED_OUT: "Tempo esgotado",
};
const decisions: Record<string, string> = {
  NO_GAIN: "As duas alternativas têm o mesmo valor no critério de escolha.",
  TIME_LIMIT: "O limite de tempo da busca foi atingido.",
  BASELINE_BETTER: "A referência teve melhor resultado.",
  NO_SOLUTION: "O solver não apresentou uma solução.",
};
const reasons: Record<string, string> = {
  NO_ELIGIBLE_VEHICLE: "Sem veículo compatível",
  CAPACITY: "Capacidade excedida",
  NO_PATH: "Sem caminho",
  TIME_WINDOW: "Janela incompatível",
  SHIFT_OR_TRIP_LIMIT: "Limite de turno ou viagem",
  NOT_SELECTED: "Fora da alternativa",
};
async function pages<T>(url: string, tenant: string) {
  const items: T[] = [];
  for (let page = 0; page <= 10000; page++) {
    const batch = await api<T[]>(url + "&page=" + page, tenant);
    items.push(...batch);
    if (batch.length < 50) return items;
  }
  throw Error("Limite de paginação excedido.");
}
function Create({
  siteId,
  tenant,
  zone,
  show,
}: { show: (id: string) => void } & Props) {
  const q = "?siteId=" + siteId;
  const scope = ["routes", tenant, siteId];
  const [pairs, setPairs] = useState<M["RoutePair"][]>([]),
    [truck, vehicle] = useState(""),
    [driver, pick] = useState(""),
    [shift, choose] = useState("");
  const [selected, setSelected] = useState<Row<"LoadCandidate">[]>([]);
  const visits = useQuery({
    queryKey: [...scope, "visits"],
    queryFn: () =>
      pages<Row<"LoadCandidate">>("transport/loads/candidates" + q, tenant),
    refetchInterval: 30000,
  });
  const fleet = useQuery({
    queryKey: [...scope, "fleet"],
    queryFn: () =>
      Promise.all(
        ["VEHICLE", "DRIVER"].map((kind) =>
          pages<Resource>("transport/fleet" + q + "&kind=" + kind, tenant),
        ),
      ),
  });
  const trucks = fleet.data?.[0] ?? [],
    drivers = fleet.data?.[1] ?? [];
  const van = trucks.find(
      (r) => r.id === truck && r.availability !== "BREAKDOWN",
    ),
    person = drivers.find((r) => r.id === driver);
  const shifts = useQuery({
    queryKey: [...scope, "shifts", driver],
    queryFn: () =>
      pages<Row<"CalendarEntry">>(
        "transport/fleet/" + driver + "/calendar" + q,
        tenant,
      ),
    enabled: !!person,
  });
  const options =
    shifts.data?.filter(
      (e) =>
        !e.cancelled && e.kind === "SHIFT" && Date.parse(e.endsAt) > Date.now(),
    ) ?? [];
  const retry = useRef({ body: "", key: "" });
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: (body: M["RouteCommand"]) => {
      if (retry.current.body !== JSON.stringify(body))
        retry.current = {
          body: JSON.stringify(body),
          key: crypto.randomUUID(),
        };
      return api<{ id: string }>(root, tenant, body, retry.current.key);
    },
    onSuccess: (r) => {
      retry.current.body = "";
      show(r.id);
    },
    onSettled: () => cache.invalidateQueries({ queryKey: scope }),
  });
  const error = visits.error ?? fleet.error ?? shifts.error ?? save.error;
  return (
    <section>
      <header>
        <div>
          <p className="eyebrow">Antes da consolidação · {zone}</p>
          <h2>Planejar visitas conferidas</h2>
        </div>
        <button
          onClick={() => {
            cache.invalidateQueries({ queryKey: scope });
            setPairs([]);
            setSelected([]);
            vehicle("");
            pick("");
            choose("");
            save.reset();
          }}
        >
          Atualizar recursos
        </button>
      </header>
      <p>
        Rede rodoviária sintética. Selecione visitas sem carga reservada, de um
        único serviço. O cálculo não bloqueia a frota.
      </p>
      {error && <p role="alert">{error.message}</p>}
      {visits.isPending ? (
        <p>Carregando visitas…</p>
      ) : !visits.data?.length ? (
        <p>Sem visitas disponíveis nesta base.</p>
      ) : (
        <>
          <div className="fleet-scroll">
            <table aria-label="Visitas para roteamento">
              <thead>
                <tr>
                  <th>Incluir</th>
                  <th>Destino e doca</th>
                  <th>Janela de coleta</th>
                  <th>Promessa</th>
                  <th>Massa</th>
                </tr>
              </thead>
              <tbody>
                {visits.data.map((v) => {
                  const yes = selected.some((x) => x.visitId === v.visitId);
                  return (
                    <tr key={v.visitId}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={"Planejar visita " + v.visitId}
                          checked={yes}
                          disabled={!yes && selected.length >= 64}
                          onChange={() =>
                            setSelected(
                              yes
                                ? selected.filter(
                                    (x) => x.visitId !== v.visitId,
                                  )
                                : [...selected, v],
                            )
                          }
                        />
                      </td>
                      <td>
                        {v.destination} · {v.dock}
                        <small>{v.visitId}</small>
                      </td>
                      <td>
                        {local(v.startsAt, zone)}
                        <small>até {local(v.endsAt, zone)}</small>
                      </td>
                      <td>{v.promisedOn}</td>
                      <td>{v.grossG / 1000} kg</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="route-pairs">
            <label>
              Veículo da rota
              <select
                value={truck}
                onChange={(e) => {
                  vehicle(e.target.value);
                  pick("");
                  choose("");
                }}
              >
                <option value="">Selecionar…</option>
                {trucks
                  .filter((v) => !pairs.some((p) => p.vehicleId === v.id))
                  .map((v) => (
                    <option
                      key={v.id}
                      value={v.id}
                      disabled={v.availability === "BREAKDOWN"}
                    >
                      {v.code}
                      {v.availability === "BREAKDOWN"
                        ? " · Falha em aberto"
                        : ""}{" "}
                      · {v.payloadG / 1000} kg
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Motorista da rota
              <select
                disabled={!van}
                value={driver}
                onChange={(e) => {
                  pick(e.target.value);
                  choose("");
                }}
              >
                <option value="">Selecionar…</option>
                {drivers
                  .filter(
                    (d) =>
                      d.vehicleClass === van?.vehicleClass &&
                      !pairs.some((p) => p.driverId === d.id),
                  )
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Turno da rota
              <select
                disabled={!person}
                value={shift}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">
                  {person && !shifts.isPending && !options.length
                    ? "Sem turno disponível"
                    : "Selecionar…"}
                </option>
                {options.map((s) => (
                  <option key={s.id} value={s.id}>
                    {local(s.startsAt, zone)} a {local(s.endsAt, zone)}
                  </option>
                ))}
              </select>
            </label>
            <button
              disabled={
                !person ||
                !van ||
                !options.some((s) => s.id === shift) ||
                pairs.length >= 32
              }
              onClick={() => {
                if (!van || !person) return;
                setPairs([
                  ...pairs,
                  {
                    vehicleId: truck,
                    vehicleVersion: van.version,
                    driverId: driver,
                    driverVersion: person.version,
                    shiftId: shift,
                    returnToDepot: true,
                  },
                ]);
                vehicle("");
                pick("");
                choose("");
              }}
            >
              Incluir dupla
            </button>
          </div>
          {pairs.map((p) => (
            <div className="route-pairs" key={p.vehicleId}>
              <strong>
                {trucks.find((t) => t.id === p.vehicleId)?.code} ·{" "}
                {drivers.find((d) => d.id === p.driverId)?.code}
              </strong>
              <label>
                <input
                  type="checkbox"
                  checked={p.returnToDepot}
                  onChange={() =>
                    setPairs(
                      pairs.map((item) =>
                        item === p
                          ? { ...p, returnToDepot: !p.returnToDepot }
                          : item,
                      ),
                    )
                  }
                />{" "}
                Retornar à base
              </label>
              <button onClick={() => setPairs(pairs.filter((x) => x !== p))}>
                Remover dupla
              </button>
            </div>
          ))}
          <form
            className="fleet-form"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save.mutate({
                network: f.get("network") === "CAMPUS" ? "CAMPUS" : "MICRO",
                siteId,
                pairs,
                deliveries: selected.map((v) => ({
                  visitId: v.visitId,
                  version: v.version,
                  deliveryDay: String(f.get("day")),
                  loadingS: Number(f.get("load")),
                  unloadingS: Number(f.get("unload")),
                })),
                timeLimitMs: Number(f.get("limit")) * 1000,
                reason: String(f.get("reason")),
                closed: [],
              });
            }}
          >
            <label>
              Rede do laboratório
              <select name="network">
                <option value="MICRO">Micro · regional</option>
                <option value="CAMPUS">Campus · via interna</option>
              </select>
            </label>
            <label>
              Data local de entrega
              <input type="date" required name="day" />
            </label>
            <label>
              Coleta por visita (s)
              <input
                required
                type="number"
                min={1}
                max={86400}
                defaultValue={120}
                name="load"
              />
            </label>
            <label>
              Entrega por visita (s)
              <input
                required
                type="number"
                min={1}
                max={86400}
                defaultValue={300}
                name="unload"
              />
            </label>
            <label>
              Limite de busca (s)
              <input
                type="number"
                name="limit"
                required
                min={1}
                max={30}
                defaultValue={5}
              />
            </label>
            <label>
              Motivo da proposta
              <input name="reason" required pattern=".*\S.*" maxLength={200} />
            </label>
            <button
              className="primary"
              disabled={save.isPending || !pairs.length || !selected.length}
            >
              Calcular rotas
            </button>
          </form>
        </>
      )}
    </section>
  );
}

function Proposal({ scene, ...props }: Props & { scene: RouteScene }) {
  const { zone } = props;
  const [choice, select] = useState<Alternative>(scene.solution.selected),
    [index, move] = useState(0);
  const plan = scene.plans[choice]!,
    trip = plan.trips[index];
  const instant = (n: number) =>
    local(Date.parse(scene.run.origin) + n * 1000, zone);
  return (
    <div className="proposal">
      <div className="route-pairs">
        {(["BASELINE", "OR_TOOLS"] as const).map((key) => {
          const option = scene.plans[key];
          return (
            <button
              key={key}
              disabled={!option}
              aria-pressed={choice === key}
              onClick={() => {
                select(key);
                move(0);
              }}
            >
              {key === "BASELINE" ? "Referência" : "OR-Tools"}
              {key === scene.solution.selected ? " · Escolhida" : ""}
              <strong>{option ? brl(option.costCents) : "Sem solução"}</strong>
              {option && (
                <small>
                  {km(option.trips.reduce((sum, t) => sum + t.meters, 0))} ·{" "}
                  {option.unassigned.length} sem veículo
                </small>
              )}
            </button>
          );
        })}
        <div>
          <strong>
            ALG-04 v{scene.solution.version} · semente {scene.solution.seed}
          </strong>
          <small>
            {scene.solution.durationMs} ms de {scene.solution.timeLimitMs} ms ·{" "}
            {scene.solution.solverStatus}
          </small>
          <small>
            {scene.solution.reason
              ? (decisions[scene.solution.reason] ?? scene.solution.reason)
              : "Resultado do solver selecionado."}
          </small>
        </div>
      </div>
      <div
        className="route-pairs"
        role="group"
        aria-label="Critérios de escolha da rota"
      >
        <div>
          <small>Penalidade por omissão</small>
          <strong>{brl(plan.omissionCents)}</strong>
        </div>
        <div>
          <small>Penalidade por atraso</small>
          <strong>{brl(plan.lateCents)}</strong>
        </div>
        <div>
          <small>Custo operacional</small>
          <strong>{brl(plan.costCents)}</strong>
        </div>
        <small>Comparação nessa ordem · gap de otimalidade N/A</small>
      </div>
      {plan.unassigned.length > 0 && (
        <div className="route-misses" role="alert">
          <strong>Visitas não atribuídas</strong>
          {plan.unassigned.map((m) => (
            <p key={m.shipmentId}>
              {m.shipmentId} · {reasons[m.reason] ?? m.reason}
            </p>
          ))}
        </div>
      )}
      {trip && (
        <>
          <div className="route-pairs">
            <label>
              Trajeto
              <select
                value={index}
                onChange={(e) => move(Number(e.target.value))}
              >
                {plan.trips.map((t, i) => (
                  <option key={t.vehicleId} value={i}>
                    {t.vehicleId} · {t.driverId}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <small>Percurso · Vazio</small>
              <strong>
                {km(trip.meters)} · {km(trip.emptyMeters)}
              </strong>
            </div>
            <div>
              <small>Direção · Espera · Serviço</small>
              <strong>
                {trip.driveS} s · {trip.waitS} s · {trip.serviceS} s
              </strong>
            </div>
            <div>
              <small>Saída · Fim</small>
              <strong>
                {instant(trip.departureS)} · {instant(trip.endS)}
              </strong>
            </div>
          </div>
          <div
            className="route-pairs"
            role="group"
            aria-label="Custo previsto do trajeto"
          >
            <div>
              <small>Fixo</small>
              <strong>{brl(trip.fixedCents)}</strong>
            </div>
            <div>
              <small>Distância</small>
              <strong>{brl(trip.distanceCents)}</strong>
            </div>
            <div>
              <small>Duração</small>
              <strong>{brl(trip.timeCents)}</strong>
            </div>
            <div>
              <small>Total do trajeto</small>
              <strong>{brl(trip.costCents)}</strong>
            </div>
          </div>
          <Suspense fallback={<p>Preparando vias…</p>}>
            <MapView key={choice + trip.vehicleId} scene={scene} trip={trip} />
          </Suspense>
          <div className="fleet-scroll">
            <table aria-label="Trechos da rota">
              <thead>
                <tr>
                  <th>Parada</th>
                  <th>Traçado</th>
                  <th>Distância · Tempo</th>
                  <th>Chegada estimada · Fim</th>
                  <th>Carga após parada</th>
                </tr>
              </thead>
              <tbody>
                {trip.segments.map((s, i) => (
                  <tr key={i}>
                    <td>
                      {i + 1} ·{" "}
                      {s.visit
                        ? s.visit.kind === "PICKUP"
                          ? "Coleta"
                          : "Entrega"
                        : "Retorno"}
                      <small>{s.visit?.shipmentId}</small>
                    </td>
                    <td>{s.vertices.join(" → ")}</td>
                    <td>
                      {km(s.meters)} · {s.seconds} s
                    </td>
                    <td>
                      {instant(s.visit?.arrivalS ?? trip.endS)}
                      <small>{instant(s.visit?.endS ?? trip.endS)}</small>
                    </td>
                    <td>
                      {(s.visit?.loadG ?? 0) / 1000} kg ·{" "}
                      {(s.visit?.loadMm3 ?? 0) / 1000000} L
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {props.write && (
            <LinkCargo
              key={choice + trip.vehicleId}
              {...props}
              vehicleCode={trip.vehicleId}
              alternative={choice}
              runId={scene.run.id}
            />
          )}
        </>
      )}
      <footer>
        {scene.graph.notice} · {scene.graph.version} · {zone}
      </footer>
    </div>
  );
}
export function RoutePlanner(props: Props) {
  const { siteId, tenant, zone } = props;
  const [page, turn] = useState(0),
    [selected, show] = useState("");
  const scope = ["routes", tenant, siteId];
  const q = "?siteId=" + siteId;
  const history = useQuery({
    queryKey: [...scope, "history", page],
    queryFn: () => api<Row<"RouteRun">[]>(root + q + "&page=" + page, tenant),
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.state === "QUEUED") ? 1000 : 20000,
  });
  const active =
    history.data?.find((r) => r.id === selected) ?? history.data?.[0];
  const detail = useQuery({
    queryKey: [...scope, "detail", active?.id, active?.state],
    enabled: !!active && ["SUCCEEDED", "PARTIAL"].includes(active.state),
    queryFn: async () =>
      routeScene(
        await api<unknown>(root + "/" + active!.id + q, tenant),
        active!.id,
        siteId,
      ),
    retry: false,
  });
  const error = history.error ?? detail.error;
  return (
    <div className="loads">
      {props.write && (
        <Create
          {...props}
          show={(id) => {
            turn(0);
            show(id);
          }}
        />
      )}
      <section aria-label="Propostas de rota">
        <header>
          <div>
            <p className="eyebrow">Histórico · Sem autorização de despacho</p>
            <h2>Rotas planejadas</h2>
          </div>
          {active && (
            <label>
              Execução de rota
              <select value={active.id} onChange={(e) => show(e.target.value)}>
                {history.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {local(r.createdAt, zone)} · {r.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </header>
        {error && <p role="alert">{error.message}</p>}
        <p role="status">
          {active
            ? status[active.state]
            : history.isPending
              ? "Consultando propostas…"
              : "Sem propostas nesta página."}
        </p>
        {detail.data && (
          <Proposal key={active!.id} scene={detail.data} {...props} />
        )}
        {(page > 0 || history.data?.length === 50) && (
          <footer>
            <button onClick={() => turn(page - 1)} disabled={!page}>
              Anterior
            </button>
            {page + 1}
            <button
              onClick={() => turn(page + 1)}
              disabled={page >= 10000 || history.data?.length !== 50}
            >
              Próxima
            </button>
          </footer>
        )}
      </section>
      <TripBoard {...props} />
    </div>
  );
}
