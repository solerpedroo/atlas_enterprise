import ExportWindow from "./ExportWindow";
import { lazy, Suspense, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Box, ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "./session";
import { cargoScene, type CargoScene } from "./cargoScene";
import type { components } from "./schema";
import "./cargo.css";

const Twin = lazy(() => import("./CargoTwin"));
type M = components["schemas"];
type Props = {
  tenant: string;
  siteId: string;
  zone: string;
  write: boolean;
  load: Required<M["LoadSummary"]>;
  units: Required<M["LoadUnit"]>[];
};
const status: Record<string, string> = {
  QUEUED: "Calculando…",
  SUCCEEDED: "Encaixe completo",
  PARTIAL: "Carga parcial",
  TIMED_OUT: "Tempo esgotado",
};
const reason: Record<string, string> = {
  DOOR: "Não passa pela porta",
  ZONE_LIMIT: "Limite da faixa",
  DIMENSIONS: "Dimensões incompatíveis",
  MASS_LIMIT: "Massa excedente",
  NO_POSITION: "Sem posição válida na busca",
  TIME_LIMIT: "Limite de tempo",
  ORIENTATION: "Rotação impedida",
  TEMPERATURE: "Temperatura incompatível",
};
const method = {
  FIRST_FIT: "Primeiro encaixe",
  EXTREME_MASS: "Pontos extremos por massa",
  EXTREME_VOLUME: "Pontos extremos por volume",
};
const fmt = (n: number) =>
  n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export function CargoStudio({
  tenant,
  siteId,
  load,
  units,
  zone,
  write,
}: Props) {
  const [order, setOrder] = useState(() =>
    Array.from(new Set(units.map((u) => u.destination))).sort(),
  );
  const [selected, select] = useState(""),
    [page, turn] = useState(0),
    [reference, compare] = useState(false);
  const path = "transport/loads/" + load.id + "/packing",
    query = "?siteId=" + siteId;
  const scope = ["loads", tenant, siteId, "packing", load.id];
  const cache = useQueryClient();
  const jobs = useQuery({
    queryKey: [...scope, "list", page],
    queryFn: () =>
      api<Required<M["CargoRun"]>[]>(path + query + "&page=" + page, tenant),
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.state === "QUEUED") ? 1000 : 15000,
  });
  const chosen = jobs.data?.find((r) => r.id === selected) ?? jobs.data?.[0];
  const id = chosen?.id ?? "";
  const result = useQuery({
    queryKey: [
      ...scope,
      "scene",
      id,
      chosen?.state,
      chosen?.current,
      reference,
    ],
    enabled:
      !!id && chosen?.state !== "QUEUED" && chosen?.state !== "TIMED_OUT",
    retry: false,
    queryFn: async () =>
      cargoScene(
        await api<unknown>(path + "/" + id + query, tenant),
        siteId,
        id,
        load.vehicleId,
        reference,
      ),
  });
  const retry = useRef({ key: "", body: "" });
  const submit = useMutation({
    mutationFn: (command: M["CargoCommand"]) => {
      const body = JSON.stringify(command);
      if (retry.current.body !== body)
        retry.current = { key: crypto.randomUUID(), body };
      return api<{ id: string }>(path, tenant, command, retry.current.key);
    },
    onSuccess: (r) => {
      retry.current.body = "";
      select(r.id);
      compare(false);
      turn(0);
    },
    onSettled: () => cache.invalidateQueries({ queryKey: scope }),
  });
  const error = jobs.error ?? submit.error ?? result.error;
  return (
    <section aria-label="Estúdio de carga" className="cargo">
      <header>
        <div>
          <p className="eyebrow">Arranjo físico · {load.vehicleCode}</p>
          <h2>Estúdio de carga</h2>
        </div>
        <small>Proposta para conferência · Sem autorização de despacho</small>
      </header>
      {write && load.state === "DRAFT" && (
        <>
          <div className="cargo-stops">
            <strong>Ordem de entrega</strong>
            {order.map((dest, i) => (
              <div key={dest}>
                <span>
                  {i + 1} · {dest}
                </span>
                {i > 0 && (
                  <button
                    aria-label={"Antecipar " + dest}
                    onClick={() => {
                      const next = [...order];
                      next.splice(i, 1);
                      next.splice(i - 1, 0, dest);
                      setOrder(next);
                    }}
                  >
                    <ArrowUp />
                  </button>
                )}
              </div>
            ))}
          </div>
          <form
            className="fleet-form"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const limit = (key: string) =>
                data.get(key) ? Number(data.get(key)) : undefined;
              submit.mutate({
                siteId,
                version: load.version,
                destinations: order,
                doorWidthMm: limit("width"),
                doorHeightMm: limit("height"),
                zoneLimitG: limit("zone"),
                reason: String(data.get("reason")),
              });
            }}
          >
            <label>
              Largura da porta (mm)
              <input
                name="width"
                type="number"
                min="1"
                max="5000"
                placeholder="Largura interna"
              />
            </label>
            <label>
              Altura da porta (mm)
              <input
                name="height"
                type="number"
                min="1"
                max="5000"
                placeholder="Altura interna"
              />
            </label>
            <label>
              Limite por faixa (g)
              <input
                name="zone"
                type="number"
                min="1"
                max="100000000"
                placeholder="Carga útil"
              />
            </label>
            <label>
              Motivo do cálculo
              <input
                name="reason"
                required
                maxLength={200}
                pattern=".*\S.*"
                placeholder="Conferir disposição"
              />
            </label>
            <button
              className="primary"
              disabled={
                submit.isPending ||
                jobs.isPending ||
                jobs.data?.some((j) => j.state === "QUEUED")
              }
            >
              <Box />
              Calcular arranjo
            </button>
          </form>
        </>
      )}
      {error && <p role="alert">{error.message}</p>}
      {jobs.isPending ? (
        <p>Consultando cálculos…</p>
      ) : !chosen ? (
        <p>Nenhum cálculo nesta página.</p>
      ) : (
        <>
          <div className="cargo-history">
            <label>
              Execução
              <select
                value={id}
                onChange={(e) => {
                  select(e.target.value);
                  compare(false);
                }}
              >
                {jobs.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {new Date(r.createdAt).toLocaleString("pt-BR", {
                      timeZone: zone,
                    })}{" "}
                    · {r.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <span
              role="status"
              className={
                chosen.state === "SUCCEEDED" ? "fleet-free" : "fleet-busy"
              }
            >
              {status[chosen.state]}
            </span>
            {(!chosen.current ||
              load.state !== "DRAFT" ||
              result.data?.run.current === false) && (
              <strong>Histórico · Carga sem vigência</strong>
            )}
            {result.data && (
              <label>
                Alternativa
                <select
                  value={reference ? "baseline" : "proposal"}
                  onChange={(e) => compare(e.target.value === "baseline")}
                >
                  <option value="proposal">
                    Proposta · {method[result.data.result.selected]}
                  </option>
                  <option value="baseline">
                    Referência · Primeiro encaixe
                  </option>
                </select>
              </label>
            )}
          </div>
          {chosen.current &&
            chosen.state === "SUCCEEDED" &&
            !reference &&
            load.state === "DRAFT" && (
              <ExportWindow
                key={chosen.id}
                tenant={tenant}
                siteId={siteId}
                load={load}
                cargoId={chosen.id}
                write={write}
              />
            )}
          {result.isFetching && !result.data && <p>Conferindo geometria…</p>}
          {result.data && (
            <Inspection key={id + String(reference)} scene={result.data} />
          )}
        </>
      )}
      {(page > 0 || jobs.data?.length === 50) && (
        <footer>
          <button disabled={!page} onClick={() => turn(page - 1)}>
            Anteriores
          </button>
          {page + 1}
          <button
            disabled={page >= 10000 || jobs.data?.length !== 50}
            onClick={() => turn(page + 1)}
          >
            Próximos
          </button>
        </footer>
      )}
    </section>
  );
}

function Inspection({ scene: s }: { scene: CargoScene }) {
  const {
    plan: p,
    input: { vehicle: v, door, zones },
    entities,
  } = s;
  const [active, choose] = useState(""),
    [unload, direction] = useState(false),
    [step, seek] = useState(entities.length),
    [depth, cut] = useState(v.depthMm);
  const visible = entities
    .slice(0, unload ? entities.length - step : step)
    .filter((b) => b.data.z < depth);
  const selected = entities.find((e) => e.entityId === active);
  const count = entities.length;
  const mass = fmt(p.massFillPpm / 10000),
    volume = fmt(p.volumeFillPpm / 10000);
  return (
    <div data-testid="cargo-inspection">
      <div className="cargo-stats">
        <div>
          <small>Volumes posicionados</small>
          <strong>
            {count} de {s.items.size}
          </strong>
          <small>
            Referência · {s.result.baseline.placements.length}{" "}
            {s.result.baseline.placements.length === 1 ? "volume" : "volumes"}
          </small>
        </div>
        <div>
          <small>Massa · {mass}%</small>
          <strong>
            {fmt(p.massG / 1000)} / {fmt(v.payloadG / 1000)} kg
          </strong>
          <progress
            value={p.massFillPpm}
            max={1000000}
            aria-label="Ocupação de massa"
          />
        </div>
        <div>
          <small>Volume · {volume}%</small>
          <strong>
            {fmt(p.volumeMm3 / 1e6)} / {fmt(p.usableVolumeMm3 / 1e6)} L
          </strong>
          <progress
            value={p.volumeFillPpm}
            max={1000000}
            aria-label="Ocupação de volume"
          />
        </div>
        <div>
          <small>Dimensões internas · X × Y × Z</small>
          <strong>
            {v.widthMm} × {v.heightMm} × {v.depthMm} mm
          </strong>
          <small>
            Porta central · {door.widthMm} × {door.heightMm} mm
          </small>
        </div>
      </div>
      {s.result.termination === "TIME_LIMIT" && (
        <p>Busca interrompida pelo limite de tempo.</p>
      )}
      {!!p.omitted.length && (
        <div className="cargo-missing" role="alert">
          <strong>Fora da carga · {p.omitted.length}</strong>
          {p.omitted.map((o) => (
            <p key={o.id}>
              {o.id} · {reason[o.reason] ?? o.reason}
            </p>
          ))}
        </div>
      )}
      <div className="cargo-body">
        <Suspense fallback={<p>Carregando compartimento…</p>}>
          <Twin scene={s} boxes={visible} active={active} choose={choose} />
        </Suspense>
        <aside>
          <h2>Distribuição longitudinal</h2>
          {zones.map((zone, i) => (
            <div key={zone.endMm}>
              <small>
                {zones[i - 1]?.endMm ?? 0} a {zone.endMm} mm
              </small>
              <strong>
                {fmt(p.zoneMassG[i]!)} / {fmt(zone.maxMassG)} g
              </strong>
              <progress
                max={zone.maxMassG}
                value={p.zoneMassG[i]}
                aria-label={"Massa da faixa " + (i + 1)}
              />
            </div>
          ))}
          <small>
            A massa integral conta em cada faixa tocada. Modelo de laboratório
            sem validação de eixos.
          </small>
          {p.centerMm && (
            <p>
              Centro de massa (mm) · {fmt(p.centerMm.x)} / {fmt(p.centerMm.y)} /{" "}
              {fmt(p.centerMm.z)}
            </p>
          )}
          <h2>Inspeção do volume</h2>
          {selected ? (
            <div>
              <strong>
                {selected.destination} · {fmt(selected.item.grossG)} g
              </strong>
              <p>
                {selected.data.rotation} ·{" "}
                {selected.item.orientation === "UPRIGHT"
                  ? "Vertical"
                  : selected.item.orientation === "FIXED"
                    ? "Fixa"
                    : "Livre"}
                {selected.item.fragile ? " · Frágil" : ""}
              </p>
              <p>
                Apoio de {fmt(selected.data.supportAreaMm2)} mm² ·{" "}
                {selected.data.supportIds.length
                  ? selected.data.supportIds
                      .map((i) => i.slice(0, 8))
                      .join(", ")
                  : "Piso"}
              </p>
              <p>
                Carga acima · {fmt(selected.data.topLoadG)} /{" "}
                {fmt(selected.item.maxStackG)} g
              </p>
              {!visible.includes(selected) && (
                <small>Oculto nesta etapa ou corte</small>
              )}
            </div>
          ) : (
            <p>Selecione uma caixa na cena ou na tabela.</p>
          )}
        </aside>
      </div>
      <div className="cargo-steps">
        <select
          aria-label="Sequência de movimentação"
          value={unload ? "unload" : "load"}
          onChange={(e) => {
            direction(e.target.value === "unload");
            seek(0);
          }}
        >
          <option value="load">Carregamento</option>
          <option value="unload">Descarga</option>
        </select>
        <button
          aria-label="Etapa anterior"
          disabled={!step}
          onClick={() => seek(step - 1)}
        >
          <ChevronLeft />
        </button>
        <span>
          Etapa {step} de {count}
        </span>
        <button
          aria-label="Próxima etapa"
          disabled={step === count}
          onClick={() => seek(step + 1)}
        >
          <ChevronRight />
        </button>
        <label>
          Corte por início do volume · Z &lt; {depth} mm
          <input
            type="range"
            min={0}
            max={v.depthMm}
            value={depth}
            onChange={(e) => cut(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="fleet-scroll">
        <table aria-label="Posições calculadas">
          <thead>
            <tr>
              <th>Volume</th>
              <th>Parada</th>
              <th>Carga / Descarga</th>
              <th>X, Y, Z (mm)</th>
              <th>Dimensões (mm)</th>
              <th>Rotação</th>
              <th>Massa</th>
            </tr>
          </thead>
          <tbody>
            {entities.map(({ data: b, item, destination }, i) => (
              <tr key={b.id}>
                <td>
                  <button
                    aria-pressed={active === b.id}
                    title={b.id}
                    onClick={() => choose(b.id)}
                  >
                    {b.id.slice(0, 8)}
                  </button>
                </td>
                <td>
                  {item.stop} · {destination}
                </td>
                <td>
                  {i + 1} / {count - i}
                </td>
                <td>
                  {b.x}, {b.y}, {b.z}
                </td>
                <td>
                  {b.widthMm} × {b.heightMm} × {b.depthMm}
                </td>
                <td>{b.rotation}</td>
                <td>{fmt(item.grossG)} g</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer>
        ALG-05 · Revisão {s.revision} · SHA-256 {s.run.inputHash}
      </footer>
    </div>
  );
}
