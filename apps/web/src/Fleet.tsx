import TransportIncidents from "./TransportIncidents";
import TransportIndicators from "./TransportIndicators";
import { RoutePlanner } from "./RoutePlanner";
import { Loads } from "./Loads";
import { lazy, Suspense, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MapPinned,
  ChartColumn,
  TriangleAlert,
  PackageCheck,
  Route,
  CalendarDays,
  Plus,
  Truck,
  Users,
  RefreshCw,
} from "lucide-react";
import { useLocations } from "./Network";
import { api } from "./session";
import type { Membership } from "./Jobs";
import type { components } from "./schema";
import "./fleet.css";

const NetworkCenter = lazy(() => import("./NetworkCenter"));
type M = components["schemas"];
type Resource = Required<M["FleetResource"]>;
type Kind = M["RegisterResource"]["kind"];
type Entry = Required<M["CalendarEntry"]>;
type Props = { tenant: string; siteId: string; zone: string; write: boolean };
const root = "transport/fleet";
const labels: Record<string, string> = {
  UTILITY: "Utilitário",
  VAN: "Van",
  TRUCK: "Caminhão",
  AVAILABLE: "Disponível",
  ASSIGNED: "Em viagem",
  CUSTODY: "Carga sob custódia",
  RECOVERY: "Aguardando recuperação",
  BREAKDOWN: "Falha em aberto",
  MAINTENANCE: "Manutenção",
  OFF_SHIFT: "Fora de turno",
  BREAK: "Pausa",
  ABSENCE: "Ausência",
  INACTIVE: "Unidade inativa",
  SHIFT: "Turno",
  AMBIENT: "Ambiente",
  FROZEN: "Congelado",
  CHILLED: "Refrigerado",
};
const money = (v: number) =>
  (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const value = (data: FormData, name: string) =>
  String(data.get(name) ?? "").trim();
function useCommand(tenant: string, complete: () => void) {
  const cache = useQueryClient();
  const retry = useRef({ request: "", key: "" });
  return useMutation({
    mutationFn: ({ url, data }: { url: string; data: object }) => {
      const request = JSON.stringify([url, data]);
      if (request !== retry.current.request)
        retry.current = { request, key: crypto.randomUUID() };
      return api<{ id: string }>(url, tenant, data, retry.current.key);
    },
    onSuccess: async () => {
      retry.current.request = "";
      await cache.invalidateQueries({ queryKey: ["fleet", tenant] });
      complete();
    },
    onError: () => cache.invalidateQueries({ queryKey: ["fleet", tenant] }),
  });
}
function Reason() {
  return (
    <label>
      Justificativa
      <input name="reason" required maxLength={200} pattern=".*\S.*" />
    </label>
  );
}
function Registration({
  tenant,
  siteId,
  kind,
  done,
}: {
  tenant: string;
  siteId: string;
  kind: Kind;
  done: () => void;
}) {
  const save = useCommand(tenant, done);
  const truck = kind === "VEHICLE";
  return (
    <form
      className="fleet-form"
      aria-label="Cadastro da frota"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const num = (key: string) => Number(value(f, key));
        const data: M["RegisterResource"] = {
          kind,
          siteId,
          code: value(f, "code"),
          reason: value(f, "reason"),
          vehicleClass: value(
            f,
            "class",
          ) as M["RegisterResource"]["vehicleClass"],
          vehicle: truck
            ? {
                ownership: value(f, "owner") as M["VehicleSpec"]["ownership"],
                temperature: value(
                  f,
                  "climate",
                ) as M["VehicleSpec"]["temperature"],
                widthMm: num("width"),
                heightMm: num("height"),
                depthMm: num("depth"),
                payloadG: num("payload"),
                fixedCents: num("fixed"),
                kmCents: num("km"),
                hourCents: num("hour"),
              }
            : undefined,
        };
        save.mutate({ url: root, data });
      }}
    >
      <label>
        Código interno
        <input
          required
          name="code"
          pattern="[A-Z0-9_\-]{1,32}"
          maxLength={32}
        />
      </label>
      <label>
        {truck ? "Classe" : "Classe habilitada"}
        <select name="class">
          {["VAN", "UTILITY", "TRUCK"].map((c) => (
            <option key={c} value={c}>
              {labels[c]}
            </option>
          ))}
        </select>
      </label>
      {truck && (
        <>
          <label>
            Vínculo
            <select name="owner">
              <option value="OWN">Próprio</option>
              <option value="CONTRACTED">Terceiro</option>
            </select>
          </label>
          <label>
            Regime térmico
            <select name="climate">
              {["AMBIENT", "CHILLED", "FROZEN"].map((c) => (
                <option key={c} value={c}>
                  {labels[c]}
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ["width", "Largura útil (mm)", 5000],
              ["height", "Altura útil (mm)", 5000],
              ["depth", "Comprimento útil (mm)", 30000],
              ["payload", "Carga máxima (g)", 100000000],
              ["fixed", "Fixo (centavos)", 100000000],
              ["km", "Por km (centavos)", 1000000],
              ["hour", "Por hora (centavos)", 1000000],
            ] as const
          ).map(([name, label, max], index) => (
            <label key={name}>
              {label}
              <input
                name={name}
                type="number"
                required
                min={index < 4 ? 1 : 0}
                max={max}
              />
            </label>
          ))}
        </>
      )}
      <Reason />
      <button className="primary" disabled={save.isPending}>
        Salvar cadastro
      </button>
      {save.error && <p role="alert">{save.error.message}</p>}
    </form>
  );
}
function Pager({
  page,
  size,
  move,
}: {
  page: number;
  size: number;
  move: (next: number) => void;
}) {
  if (!page && size < 50) return null;
  return (
    <footer>
      <button disabled={!page} onClick={() => move(page - 1)}>
        Anterior
      </button>
      Página {page + 1}
      <button
        disabled={size < 50 || page >= 10000}
        onClick={() => move(page + 1)}
      >
        Próxima
      </button>
    </footer>
  );
}
function Calendar({
  tenant,
  siteId,
  zone,
  write,
  item,
}: Props & { item: Resource }) {
  const [page, move] = useState(0);
  const driver = item.kind === "DRIVER";
  const [kind, select] = useState<M["BookInterval"]["kind"]>(
    driver ? "SHIFT" : "MAINTENANCE",
  );
  const path = root + "/" + item.id + "/calendar";
  const list = useQuery({
    queryKey: ["fleet", tenant, siteId, item.id, page],
    queryFn: () =>
      api<Entry[]>(path + "?siteId=" + siteId + "&page=" + page, tenant),
    refetchInterval: 15000,
  });
  const form = useRef<HTMLFormElement>(null);
  const save = useCommand(tenant, () => {
    form.current?.reset();
    move(0);
  });
  const local = (s: string) =>
    new Date(s).toLocaleString("pt-BR", {
      timeZone: zone,
      timeStyle: "short",
      dateStyle: "short",
    });
  return (
    <section aria-label="Agenda da frota">
      <header>
        <h2>Agenda · {item.code}</h2>
        <small>
          {zone} · Revisão {item.version}
        </small>
      </header>
      {write && (
        <form
          ref={form}
          key={kind}
          aria-label="Programar intervalo"
          className="fleet-form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const stamp = (name: string) =>
              value(f, name)
                ? new Date(value(f, name)).toISOString()
                : undefined;
            const data: M["BookInterval"] = {
              siteId,
              version: item.version,
              kind,
              startsAt: stamp("start")!,
              endsAt: stamp("end")!,
              breakStart: stamp("pause"),
              breakEnd: stamp("resume"),
              reason: value(f, "reason"),
            };
            save.mutate({ url: path, data });
          }}
        >
          <p>
            Informe datas no fuso do navegador (
            {Intl.DateTimeFormat().resolvedOptions().timeZone}). A agenda usa o
            fuso da unidade. Regras de simulação.
          </p>
          <label>
            Tipo de intervalo
            <select
              value={kind}
              onChange={(e) =>
                select(e.target.value as M["BookInterval"]["kind"])
              }
            >
              {(driver ? ["SHIFT", "ABSENCE"] : ["MAINTENANCE"]).map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Início
            <input type="datetime-local" name="start" required />
          </label>
          <label>
            Término
            <input type="datetime-local" name="end" required />
          </label>
          {kind === "SHIFT" && (
            <>
              <label>
                Pausa a partir de
                <input type="datetime-local" name="pause" />
              </label>
              <label>
                Retorno da pausa
                <input type="datetime-local" name="resume" />
              </label>
            </>
          )}
          <Reason />
          <button className="primary" disabled={save.isPending}>
            Programar
          </button>
        </form>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && <p role="status">Agenda atualizada.</p>}
      {list.isError ? (
        <p role="alert">{list.error.message}</p>
      ) : list.isPending ? (
        <p>Carregando agenda…</p>
      ) : !list.data.length ? (
        <p>Sem intervalos nesta página.</p>
      ) : (
        list.data.map((entry) => (
          <article key={entry.id}>
            <div>
              <strong>
                {labels[entry.kind]}
                {entry.cancelled && " · Cancelado"}
              </strong>
              <p>
                {local(entry.startsAt)} – {local(entry.endsAt)}
              </p>
              {entry.breakStart && (
                <small>
                  Pausa · {local(entry.breakStart)} – {local(entry.breakEnd)}
                </small>
              )}
            </div>
            {write &&
              !entry.cancelled &&
              Date.parse(entry.startsAt) > list.dataUpdatedAt && (
                <details>
                  <summary>Cancelar intervalo</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      save.mutate({
                        url: path + "/" + entry.id + "/cancel",
                        data: {
                          siteId,
                          version: item.version,
                          reason: value(
                            new FormData(e.currentTarget),
                            "reason",
                          ),
                        },
                      });
                    }}
                  >
                    <Reason />
                    <button disabled={save.isPending}>
                      Confirmar cancelamento
                    </button>
                  </form>
                </details>
              )}
          </article>
        ))
      )}
      <Pager page={page} size={list.data?.length ?? 0} move={move} />
    </section>
  );
}
type Period = { startsAt: string; endsAt: string };

function Availability({
  period,
  apply,
}: {
  period: Period | null;
  apply: (period: Period | null) => void;
}) {
  const [error, setError] = useState(false);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const local = (s: string) =>
    new Date(s).toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    });
  return (
    <section aria-label="Disponibilidade da frota">
      <form
        className="fleet-form"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const start = Date.parse(value(data, "from"));
          const end = Date.parse(value(data, "to"));
          const duration = end - start;
          if (!(duration > 0 && duration <= 86400000)) {
            setError(true);
            return;
          }
          setError(false);
          apply({
            startsAt: new Date(start).toISOString(),
            endsAt: new Date(end).toISOString(),
          });
        }}
        onReset={() => {
          setError(false);
          apply(null);
        }}
      >
        <label>
          De ({zone})<input type="datetime-local" name="from" required />
        </label>
        <label>
          Até ({zone})<input type="datetime-local" name="to" required />
        </label>
        <button className="primary">Consultar intervalo</button>
        <button type="reset">Ver agora</button>
        {error && (
          <p role="alert">
            O término deve ser posterior ao início, em até 24 horas.
          </p>
        )}
      </form>
      <p role="status">
        {period
          ? `Disponibilidade contínua de ${local(period.startsAt)} até ${local(period.endsAt)} (${zone}). A consulta não reserva recursos.`
          : "Disponibilidade atual · Atualização a cada 15 segundos."}
      </p>
    </section>
  );
}

function Directory(props: Props & { kind: Kind; period: Period | null }) {
  const { tenant, siteId, kind, write, period } = props;
  const [page, move] = useState(0),
    [editing, show] = useState(false),
    [selected, choose] = useState("");
  const list = useQuery({
    queryKey: ["fleet", tenant, siteId, kind, page, period],
    queryFn: () =>
      api<Resource[]>(
        root +
          "?" +
          new URLSearchParams({ siteId, kind, page: String(page), ...period }),
        tenant,
      ),
    refetchInterval: 15000,
  });
  const current = list.data?.find((r) => r.id === selected);
  const truck = kind === "VEHICLE";
  return (
    <>
      <section>
        <header>
          <h2>
            {truck ? "Veículos" : "Motoristas"} · {props.zone}
          </h2>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => list.refetch()} aria-label="Atualizar frota">
              <RefreshCw />
            </button>
            {write && (
              <button disabled={list.isFetching} onClick={() => show(!editing)}>
                <Plus />
                {editing
                  ? "Fechar cadastro"
                  : truck
                    ? "Novo veículo"
                    : "Novo motorista"}
              </button>
            )}
          </div>
        </header>
        {editing && write && (
          <Registration
            tenant={tenant}
            siteId={siteId}
            kind={kind}
            done={() => {
              show(false);
              move(0);
            }}
          />
        )}
        {list.isError ? (
          <p role="alert">{list.error.message}</p>
        ) : list.isPending ? (
          <p>Consultando recursos…</p>
        ) : !list.data.length ? (
          <p>Nenhum cadastro nesta página.</p>
        ) : (
          <div className="fleet-scroll">
            <table aria-label={truck ? "Veículos" : "Motoristas"}>
              <thead>
                <tr>
                  <th>Recurso</th>
                  <th>{truck ? "Classe e regime" : "Classe habilitada"}</th>
                  {truck && (
                    <>
                      <th>Dimensões e capacidade</th>
                      <th>Fixo · km · hora</th>
                    </>
                  )}
                  <th>{period ? "No intervalo" : "Disponibilidade"}</th>
                  <th>Agenda</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.code}</strong>
                      <small>
                        {r.location}
                        {truck &&
                          (r.ownership === "OWN"
                            ? " · Próprio"
                            : " · Terceiro")}
                      </small>
                    </td>
                    <td>
                      {labels[r.vehicleClass]}
                      {truck && <small>{labels[r.temperature]}</small>}
                    </td>
                    {truck && (
                      <>
                        <td>
                          {r.widthMm} × {r.depthMm} × {r.heightMm} mm
                          <small>
                            {(r.payloadG / 1000).toLocaleString("pt-BR")} kg ·{" "}
                            {(r.volumeMm3 / 1e9).toLocaleString("pt-BR", {
                              maximumFractionDigits: 9,
                            })}{" "}
                            m³
                          </small>
                        </td>
                        <td>
                          {money(r.fixedCents)}
                          <small>
                            {money(r.kmCents)}/km · {money(r.hourCents)}/h
                          </small>
                        </td>
                      </>
                    )}
                    <td>
                      <span
                        className={
                          r.availability === "AVAILABLE"
                            ? "fleet-free"
                            : "fleet-busy"
                        }
                      >
                        {labels[r.availability]}
                      </span>
                    </td>
                    <td>
                      <button
                        aria-pressed={r.id === selected}
                        aria-label={"Agenda de " + r.code}
                        onClick={() => choose(r.id === selected ? "" : r.id)}
                      >
                        <CalendarDays />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager
          page={page}
          move={(n) => {
            move(n);
            choose("");
          }}
          size={list.data?.length ?? 0}
        />
      </section>
      {current && <Calendar key={current.id} {...props} item={current} />}
    </>
  );
}
export default function Fleet({ member }: { member: Membership }) {
  const [site, select] = useState(""),
    [kind, change] = useState<
      Kind | "LOADS" | "ROUTES" | "REPORT" | "INCIDENTS" | "MAP"
    >("VEHICLE");
  const [period, setPeriod] = useState<Period | null>(null);
  const sites = useLocations(member.tenantId);
  const depots =
    sites.data?.filter((s) => s.kind === "FACTORY" || s.kind === "DC") ?? [];
  const active = depots.find((s) => s.id === site) ?? depots[0];
  return (
    <div className="fleet">
      <div className="heading">
        <div>
          <p className="eyebrow">Transporte · Recursos</p>
          <h1>
            {kind === "MAP"
              ? "Central da rede"
              : kind === "INCIDENTS"
                ? "Ocorrências da frota"
                : kind === "REPORT"
                  ? "Indicadores de transporte"
                  : kind === "LOADS"
                    ? "Consolidação de cargas"
                    : kind === "ROUTES"
                      ? "Planejamento de rotas"
                      : "Frota e disponibilidade"}
          </h1>
        </div>
        {active && (
          <label>
            Base da frota
            <select value={active.id} onChange={(e) => select(e.target.value)}>
              {depots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {active && (kind === "VEHICLE" || kind === "DRIVER") && (
        <Availability period={period} apply={setPeriod} />
      )}
      <div className="flex flex-wrap gap-2">
        <button
          aria-pressed={kind === "VEHICLE"}
          onClick={() => change("VEHICLE")}
        >
          <Truck />
          Veículos
        </button>
        <button
          aria-pressed={kind === "DRIVER"}
          onClick={() => change("DRIVER")}
        >
          <Users />
          Motoristas
        </button>
        <button
          aria-pressed={kind === "ROUTES"}
          onClick={() => change("ROUTES")}
        >
          <Route />
          Rotas
        </button>
        <button aria-pressed={kind === "LOADS"} onClick={() => change("LOADS")}>
          <PackageCheck />
          Cargas
        </button>
        <button
          aria-pressed={kind === "REPORT"}
          onClick={() => change("REPORT")}
        >
          <ChartColumn />
          Indicadores
        </button>
        <button
          aria-pressed={kind === "INCIDENTS"}
          onClick={() => change("INCIDENTS")}
        >
          <TriangleAlert />
          Ocorrências
        </button>
        <button aria-pressed={kind === "MAP"} onClick={() => change("MAP")}>
          <MapPinned />
          Mapa da rede
        </button>
      </div>
      {sites.isError ? (
        <p role="alert">{sites.error.message}</p>
      ) : sites.isPending ? (
        <p>Consultando unidades…</p>
      ) : !active ? (
        <p>Sem fábrica ou centro de distribuição no escopo.</p>
      ) : kind === "MAP" ? (
        <Suspense fallback={<p>Abrindo mapa…</p>}>
          <NetworkCenter
            member={member}
            base={active}
            sites={sites.data}
            key={active.id}
          />
        </Suspense>
      ) : kind === "INCIDENTS" ? (
        <TransportIncidents
          key={active.id}
          siteId={active.id}
          tenant={member.tenantId}
          zone={active.zone}
          write={active.active && ["ADMIN", "TRANSPORT"].includes(member.role)}
        />
      ) : kind === "REPORT" ? (
        <TransportIndicators
          zone={active.zone}
          key={active.id}
          siteId={active.id}
          tenant={member.tenantId}
        />
      ) : kind === "ROUTES" ? (
        <RoutePlanner
          key={active.id}
          siteId={active.id}
          zone={active.zone}
          tenant={member.tenantId}
          write={active.active && ["ADMIN", "TRANSPORT"].includes(member.role)}
        />
      ) : kind === "LOADS" ? (
        <Loads
          key={active.id}
          siteId={active.id}
          zone={active.zone}
          tenant={member.tenantId}
          write={active.active && ["ADMIN", "TRANSPORT"].includes(member.role)}
        />
      ) : (
        <Directory
          key={active.id + kind}
          period={period}
          siteId={active.id}
          zone={active.zone}
          tenant={member.tenantId}
          kind={kind}
          write={active.active && ["ADMIN", "TRANSPORT"].includes(member.role)}
        />
      )}
    </div>
  );
}
