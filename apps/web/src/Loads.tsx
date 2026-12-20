import { CargoStudio } from "./CargoStudio";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import type { components } from "./schema";
import { api } from "./session";

type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Props = { tenant: string; siteId: string; zone: string; write: boolean };
const root = "transport/loads";
const state: Record<string, string> = {
  DRAFT: "Reservada",
  SHIPPED: "Expedida",
  INVALID: "Invalidada",
  CANCELLED: "Cancelada",
};
const issue: Record<Row<"LoadIssue">["code"], string> = {
  TEMPERATURE: "Temperatura incompatível",
  DIMENSIONS: "Dimensões incompatíveis com a orientação",
  PAYLOAD: "Massa acima da carga útil",
  VOLUME: "Volume acima da capacidade",
  WINDOW: "Sem intervalo comum para despacho nas docas",
  MAINTENANCE: "Manutenção no intervalo de carregamento",
  SERVICE: "Serviços doméstico e de exportação distintos",
};
const fmt = (n: number) =>
  n.toLocaleString("pt-BR", { maximumFractionDigits: 6 });
function Page({
  n,
  size,
  move,
}: {
  n: number;
  size: number;
  move: (n: number) => void;
}) {
  if (n === 0 && size < 50) return null;
  return (
    <footer>
      <button disabled={n === 0} onClick={() => move(n - 1)}>
        Anterior
      </button>
      Página {n + 1}
      <button disabled={n >= 10000 || size < 50} onClick={() => move(n + 1)}>
        Próxima
      </button>
    </footer>
  );
}
function Units({ units }: { units: M["LoadUnit"][] }) {
  return (
    <div className="fleet-scroll">
      <table aria-label="Volumes da carga">
        <thead>
          <tr>
            <th>Volume</th>
            <th>Destino</th>
            <th>Dimensões externas</th>
            <th>Massa</th>
            <th>Restrições</th>
          </tr>
        </thead>
        <tbody>
          {units.map((u) => (
            <tr key={u.unitId}>
              <td>
                {u.unitId}
                <small>Pedido · {u.orderId}</small>
              </td>
              <td>{u.destination}</td>
              <td>
                {u.widthMm} × {u.depthMm} × {u.heightMm} mm
              </td>
              <td>{fmt(u.grossG!)} g</td>
              <td>
                {u.fragile ? "Frágil" : "Suporta " + fmt(u.maxStackG!) + " g"}
                <small>
                  {u.orientation === "FIXED"
                    ? "Fixa"
                    : u.orientation === "UPRIGHT"
                      ? "Vertical"
                      : "Livre"}{" "}
                  ·{" "}
                  {u.temperature === "AMBIENT"
                    ? "Ambiente"
                    : u.temperature === "FROZEN"
                      ? "Congelado"
                      : "Refrigerado"}
                </small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Loads({ tenant, siteId, zone, write }: Props) {
  const cache = useQueryClient();
  const scope = ["loads", tenant, siteId];
  const [page, move] = useState(0),
    [history, turn] = useState(0),
    [vehicle, select] = useState(""),
    [selected, pick] = useState<string[]>([]),
    [id, detail] = useState("");
  const query = "?siteId=" + siteId;
  const vehicles = useQuery({
    queryKey: [...scope, "equipment"],
    queryFn: async () => {
      const items: Row<"FleetResource">[] = [];
      for (let n = 0; n <= 10000; n++) {
        const batch = await api<Row<"FleetResource">[]>(
          "transport/fleet" + query + "&kind=VEHICLE&page=" + n,
          tenant,
        );
        items.push(...batch);
        if (batch.length < 50) break;
      }
      return items;
    },
    refetchInterval: 30000,
  });
  const candidates = useQuery({
    queryKey: [...scope, "candidates", page],
    queryFn: () =>
      api<Row<"LoadCandidate">[]>(
        root + "/candidates" + query + "&page=" + page,
        tenant,
      ),
    refetchInterval: 15000,
  });
  const loads = useQuery({
    queryKey: [...scope, "history", history],
    queryFn: () =>
      api<Row<"LoadSummary">[]>(root + query + "&page=" + history, tenant),
    refetchInterval: 15000,
  });
  const current = useQuery({
    queryKey: [...scope, "detail", id],
    queryFn: () =>
      api<{ load: Row<"LoadSummary">; units: Row<"LoadUnit">[] }>(
        root + "/" + id + query,
        tenant,
      ),
    enabled: !!id,
    refetchInterval: 15000,
  });
  const truck = vehicles.data?.find(
    (v) =>
      v.id === vehicle &&
      !["BREAKDOWN", "CUSTODY", "RECOVERY"].includes(v.availability),
  );
  const proposal = {
    siteId,
    vehicleId: vehicle,
    vehicleVersion: truck?.version,
    visitIds: selected,
  };
  const preview = useQuery({
    queryKey: [...scope, "preview", proposal],
    queryFn: () =>
      api<Row<"LoadCheck">>(root + "/check", tenant, {
        ...proposal,
        reason: "Consulta de capacidade",
      }),
    enabled: !!truck && selected.length > 0,
    retry: false,
    refetchInterval: 15000,
  });
  const retry = useRef({ payload: "", key: "" });
  const save = useMutation({
    mutationFn: ({ url, body }: { url: string; body: object }) => {
      const payload = JSON.stringify([url, body]);
      if (retry.current.payload !== payload)
        retry.current = { payload, key: crypto.randomUUID() };
      return api<{ id: string }>(url, tenant, body, retry.current.key);
    },
    onSuccess: (r) => {
      retry.current.payload = "";
      pick([]);
      turn(0);
      detail(r.id);
    },
    onSettled: () => cache.invalidateQueries({ queryKey: scope }),
  });
  const stamp = (v: string) =>
    new Date(v).toLocaleString("pt-BR", {
      timeZone: zone,
      dateStyle: "short",
      timeStyle: "short",
    });
  const check = preview.data;
  const chosen = current.data;
  const errors = [vehicles, candidates, loads, current, preview, save].find(
    (x) => x.isError,
  );
  return (
    <div className="loads">
      <section>
        <header>
          <div>
            <p className="eyebrow">Pré-expedição · {zone}</p>
            <h2>Pedidos conferidos na doca</h2>
          </div>
          <button
            aria-label="Atualizar cargas"
            onClick={() => {
              save.reset();
              cache.invalidateQueries({ queryKey: scope });
            }}
          >
            <RefreshCw />
            Atualizar
          </button>
        </header>
        {errors?.error && (
          <p role="alert">
            {errors.error.message} Atualize a lista e confira as visitas
            selecionadas.
          </p>
        )}
        <div className="load-tools">
          <label>
            Veículo da carga
            <select value={vehicle} onChange={(e) => select(e.target.value)}>
              <option value="">Selecione o veículo</option>
              {vehicles.data?.map((v) => (
                <option
                  key={v.id}
                  value={v.id}
                  disabled={["BREAKDOWN", "CUSTODY", "RECOVERY"].includes(
                    v.availability,
                  )}
                >
                  {v.code}
                  {v.availability === "RECOVERY"
                    ? " · Aguardando recuperação"
                    : v.availability === "CUSTODY"
                      ? " · Custódia pendente"
                      : v.availability === "BREAKDOWN"
                        ? " · Falha em aberto"
                        : ""}{" "}
                  · {fmt(v.payloadG / 1000)} kg · {fmt(v.volumeMm3 / 1e9)} m³
                </option>
              ))}
            </select>
          </label>
          <div>
            <small>Visitas selecionadas</small>
            <h2>{selected.length} / 32</h2>
          </div>
          <button disabled={!selected.length} onClick={() => pick([])}>
            Limpar seleção
          </button>
        </div>
        {candidates.isPending ? (
          <p>Consultando docas…</p>
        ) : !candidates.data?.length ? (
          <p>
            Nenhuma visita pronta nesta página. Confira os QR na planta do
            armazém.
          </p>
        ) : (
          <div className="fleet-scroll">
            <table aria-label="Visitas disponíveis">
              <thead>
                <tr>
                  <th>Incluir</th>
                  <th>Destino · pedido</th>
                  <th>Promessa · prioridade</th>
                  <th>Janela de doca</th>
                  <th>Volumes</th>
                  <th>Massa e volume</th>
                </tr>
              </thead>
              <tbody>
                {candidates.data.map((r) => (
                  <tr key={r.visitId}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={"Incluir visita " + r.visitId}
                        checked={selected.includes(r.visitId)}
                        disabled={
                          save.isPending ||
                          (selected.length >= 32 &&
                            !selected.includes(r.visitId))
                        }
                        onChange={(e) =>
                          pick(
                            e.target.checked
                              ? [...selected, r.visitId]
                              : selected.filter((x) => x !== r.visitId),
                          )
                        }
                      />
                    </td>
                    <td>
                      <strong>
                        {r.destination} ·{" "}
                        {r.mode === "DOMESTIC" ? "Doméstico" : "Exportação"}
                      </strong>
                      <small>{r.orderId}</small>
                    </td>
                    <td>
                      {r.promisedOn} · P{r.priority}
                    </td>
                    <td>
                      {r.dock}
                      <small>
                        {stamp(r.startsAt)} – {stamp(r.endsAt)}
                      </small>
                    </td>
                    <td>{r.packages}</td>
                    <td>
                      {fmt(r.grossG / 1000)} kg · {fmt(r.volumeMm3 / 1e6)} L
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Page n={page} size={candidates.data?.length ?? 0} move={move} />
      </section>
      {selected.length > 0 && truck && (
        <section aria-label="Conferência de capacidade">
          <header>
            <h2>Capacidade de {truck.code}</h2>
            <small>
              A reserva dos volumes mantém o estoque em pré-expedição.
            </small>
          </header>
          {preview.isPending ? (
            <p>Verificando restrições…</p>
          ) : (
            check &&
            !preview.isError && (
              <>
                <div className="load-tools">
                  <div>
                    <small>Massa bruta / carga útil</small>
                    <h2>
                      {fmt(check.grossG / 1000)} / {fmt(check.payloadG / 1000)}{" "}
                      kg
                    </h2>
                  </div>
                  <div>
                    <small>Volume externo / capacidade</small>
                    <h2>
                      {fmt(check.volumeMm3 / 1e6)} /{" "}
                      {fmt(check.capacityMm3 / 1e6)} L
                    </h2>
                  </div>
                  <strong
                    className={
                      check.issues.length ? "load-error" : "fleet-free"
                    }
                  >
                    {check.issues.length
                      ? "Reserva bloqueada"
                      : "Pré-checagem aprovada"}
                  </strong>
                </div>
                {check.issues.map((i) => (
                  <p role="alert" key={i.code + ":" + i.unitId}>
                    {issue[i.code!]} {i.unitId && "· " + i.unitId}
                  </p>
                ))}
                <Units units={check.units} />
                {write && !check.issues.length && (
                  <form
                    className="fleet-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      save.mutate({
                        url: root,
                        body: {
                          ...proposal,
                          reason: new FormData(e.currentTarget).get("reason"),
                        },
                      });
                    }}
                  >
                    <p>
                      Esta etapa reserva os volumes. O arranjo físico, a rota e
                      o despacho exigem validações posteriores.
                    </p>
                    <label>
                      Motivo da reserva
                      <input
                        name="reason"
                        required
                        pattern=".*\S.*"
                        maxLength={200}
                      />
                    </label>
                    <button
                      className="primary"
                      disabled={save.isPending || preview.isFetching}
                    >
                      Reservar volumes
                    </button>
                  </form>
                )}
              </>
            )
          )}
        </section>
      )}
      <section>
        <header>
          <h2>Histórico de cargas</h2>
        </header>
        {loads.isPending ? (
          <p>Carregando histórico…</p>
        ) : !loads.data?.length ? (
          <p>Sem cargas nesta página.</p>
        ) : (
          <div className="fleet-scroll">
            <table aria-label="Cargas">
              <thead>
                <tr>
                  <th>Veículo e carga</th>
                  <th>Criação</th>
                  <th>Volumes</th>
                  <th>Massa</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {loads.data.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <button className="link" onClick={() => detail(l.id)}>
                        {l.vehicleCode} · {l.id.slice(0, 8)}
                      </button>
                    </td>
                    <td>{stamp(l.createdAt)}</td>
                    <td>{l.packages}</td>
                    <td>{fmt(l.grossG / 1000)} kg</td>
                    <td>{state[l.state]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Page n={history} size={loads.data?.length ?? 0} move={turn} />
      </section>
      {chosen && (
        <section key={"detail-" + chosen.load.id} aria-label="Detalhe da carga">
          <header>
            <h2>
              {chosen.load.vehicleCode} · {state[chosen.load.state]}
            </h2>
            <small>{chosen.load.id}</small>
          </header>
          <Units units={chosen.units} />
          {write && chosen.load.state === "DRAFT" && (
            <form
              className="fleet-form"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate({
                  url: root + "/" + chosen.load.id + "/cancel",
                  body: {
                    siteId,
                    version: chosen.load.version,
                    reason: new FormData(e.currentTarget).get("reason"),
                  },
                });
              }}
            >
              <label>
                Motivo do cancelamento
                <input
                  name="reason"
                  required
                  pattern=".*\S.*"
                  maxLength={200}
                />
              </label>
              <button disabled={save.isPending}>
                Cancelar reserva de volumes
              </button>
            </form>
          )}
        </section>
      )}
      {chosen && (
        <CargoStudio
          key={"studio-" + chosen.load.id}
          tenant={tenant}
          siteId={siteId}
          write={write}
          zone={zone}
          load={chosen.load}
          units={chosen.units}
        />
      )}
    </div>
  );
}
