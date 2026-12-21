import DriverRescue from "./DriverRescue";
import { DriverStep, TripProgress, stopStatus } from "./TripProgress";
import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PackageCheck, RefreshCw, TriangleAlert, Truck } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
import "./driver.css";

type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Kind = Row<"DriverCommand">["kind"];
const labels: Record<Kind, string> = {
  CUSTODY: "Recebimento da carga",
  DELAY: "Atraso",
  ROAD_CLOSED: "Via bloqueada",
  BREAKDOWN: "Falha do veículo",
};
const path = "driver/trips";
const when = (time: string, zone: string) =>
  new Date(time).toLocaleString("pt-BR", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "medium",
  });
export function DriverNotes({
  notes,
  zone,
}: {
  notes: M["DriverNote"][];
  zone: string;
}) {
  if (!notes.length) return null;
  return (
    <div className="driver-notes">
      <h3>Registros do motorista</h3>
      {notes.map((note) => (
        <article key={note.id}>
          <div>
            {note.kind === "CUSTODY" ? <PackageCheck /> : <TriangleAlert />}
            <b>{labels[note.kind as Kind]}</b>
            {note.kind !== "CUSTODY" && (
              <small>{note.resolved ? "Reparo aprovado" : "Em aberto"}</small>
            )}
          </div>
          <p>{note.reason}</p>
          <small>
            {when(note.occurredAt!, zone)} · {note.id!.slice(0, 8)}
          </small>
        </article>
      ))}
    </div>
  );
}

function Assignment({ tenant, id }: { tenant: string; id: string }) {
  const cache = useQueryClient();
  const key = useRef({ request: "", key: "" });
  const [kind, pick] = useState<Kind>("CUSTODY"),
    [reason, type] = useState("");
  const url = path + "/" + id;
  const detail = useQuery({
    queryKey: [path, tenant, id],
    queryFn: () => api<Row<"DriverDetail">>(url, tenant),
    refetchInterval: 15000,
    retry: false,
  });
  const report = useMutation({
    mutationFn: (body: Row<"DriverCommand">) => {
      const request = JSON.stringify(body);
      if (request !== key.current.request)
        key.current = { request, key: crypto.randomUUID() };
      return api<{ id: string }>(
        url + "/reports",
        tenant,
        body,
        key.current.key,
      );
    },
    onSuccess: () => {
      type("");
      key.current.request = "";
    },
    onSettled: () => cache.invalidateQueries({ queryKey: [path, tenant] }),
  });
  if (detail.error)
    return <p role="alert">Viagem indisponível. {detail.error.message}</p>;
  if (!detail.data) return <p role="status">Carregando paradas…</p>;
  const { trip, stops, reports } = detail.data,
    zone = trip.zone!;
  const failed = trip.state === "FAILED";
  const complete = trip.state === "COMPLETED";
  const received = reports.some((n) => n.kind === "CUSTODY");
  const closed =
    reports.some((n) => n.kind === "ROAD_CLOSED" && !n.resolved) &&
    trip.state === "IN_TRANSIT" &&
    stops.find((s) => s.state !== "DELIVERED")?.state === "PENDING";
  const broken = reports.some((n) => n.kind === "BREAKDOWN" && !n.resolved);
  const choice =
    (received && kind === "CUSTODY") || (broken && kind === "BREAKDOWN")
      ? "DELAY"
      : kind;
  return (
    <>
      <section className="driver-plan" aria-label="Roteiro atribuído">
        <header>
          <div>
            <p className="eyebrow">
              {trip.base} · {trip.driver}
            </p>
            <h2>{trip.vehicle}</h2>
          </div>
          <Truck aria-hidden="true" />
        </header>
        <div className="driver-facts">
          <div>
            <small>
              {trip.container
                ? "Contêiner " + trip.container + " · massa bruta"
                : "Carga"}
            </small>
            <b>
              {trip.packages} vol. ·{" "}
              {(trip.grossG! / 1000).toLocaleString("pt-BR")} kg
            </b>
          </div>
          <div>
            <small>Saída prevista</small>
            <b>{when(trip.startsAt!, zone)}</b>
          </div>
        </div>
        <div className="driver-stops">
          <p className="eyebrow">Sequência planejada · {zone}</p>
          <ol>
            {stops.map((stop) => (
              <li key={stop.seq}>
                <span>{stop.seq}</span>
                <div>
                  <b>
                    {stop.kind === "PICKUP"
                      ? "Coleta"
                      : trip.container
                        ? "Portão"
                        : "Entrega"}{" "}
                    · {stop.siteCode}
                  </b>
                  <p>
                    {stop.name} · {stop.packages} vol. · {stopStatus(stop)}
                  </p>
                  <small>
                    {when(stop.serviceAt!, zone)} a {when(stop.endsAt!, zone)}
                  </small>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section>
        <header>
          <div>
            <p className="eyebrow">
              {failed
                ? "Falha terminal"
                : complete
                  ? "Concluída"
                  : trip.state === "IN_TRANSIT"
                    ? "Em trânsito"
                    : trip.dispatchedAt
                      ? "Despachada"
                      : "Aprovada"}
            </p>
            <h2>
              {failed
                ? detail.data.execution.failure?.transferredAt
                  ? "Custódia transferida"
                  : "Custódia mantida"
                : complete
                  ? "Viagem concluída"
                  : received
                    ? "Carga recebida"
                    : "Conferência da carga"}
            </h2>
          </div>
        </header>
        {closed && (
          <p className="driver-blocked" role="status">
            Via bloqueada. Aguarde a orientação do transporte antes de
            prosseguir.
          </p>
        )}
        {trip.container && trip.state === "IN_TRANSIT" && (
          <p role="status">
            Aguardando registro de entrada pelo terminal. O recebimento pelo
            cliente ocorre no trecho final.
          </p>
        )}
        {received &&
          !closed &&
          !broken &&
          !failed &&
          !complete &&
          (!trip.container || trip.state === "DISPATCHED") && (
            <DriverStep
              key={trip.version}
              tenant={tenant}
              detail={detail.data}
            />
          )}
        {broken && (
          <p className="driver-blocked" role="status">
            Veículo bloqueado por falha. Aguarde a equipe de transporte.
          </p>
        )}
        <TripProgress execution={detail.data.execution} zone={zone} />
        {complete || failed ? null : trip.dispatchedAt ? (
          <form
            className="driver-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim())
                report.mutate({
                  kind: choice,
                  reason: reason.trim(),
                  version: trip.version!,
                });
            }}
          >
            <label>
              Registro
              <select
                value={choice}
                disabled={report.isPending}
                onChange={(e) => {
                  pick(e.target.value as Kind);
                  report.reset();
                  type("");
                }}
              >
                {Object.entries(labels)
                  .filter(
                    ([k]) =>
                      !(
                        (k === "CUSTODY" && received) ||
                        (k === "BREAKDOWN" && broken)
                      ),
                  )
                  .map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Observação
              <textarea
                required
                rows={3}
                maxLength={200}
                value={reason}
                disabled={report.isPending}
                onChange={(e) => {
                  type(e.target.value);
                  report.reset();
                }}
              />
            </label>
            <button
              className="primary"
              disabled={!reason.trim() || report.isPending}
            >
              {choice === "CUSTODY"
                ? "Confirmar recebimento da carga"
                : "Registrar ocorrência"}
            </button>
            <small>
              {choice === "CUSTODY"
                ? "Confirme após conferir os volumes. A entrega ao cliente continua pendente."
                : choice === "BREAKDOWN"
                  ? "Esta ocorrência bloqueia o veículo para novas viagens."
                  : "A equipe de transporte verá o registro nesta viagem."}
            </small>
            {report.error && <p role="alert">{report.error.message}</p>}
            {report.data && (
              <p role="status">Registro salvo · {report.data.id.slice(0, 8)}</p>
            )}
          </form>
        ) : (
          <p>Aguarde o despacho pela expedição.</p>
        )}
        <DriverNotes notes={reports} zone={zone} />
      </section>
    </>
  );
}

export default function DriverPortal({ tenant }: { tenant: string }) {
  const [page, turn] = useState(0),
    [id, select] = useState("");
  const list = useQuery({
    queryKey: [path, tenant, "list", page],
    queryFn: () => api<Row<"DriverTrip">[]>(path + "?page=" + page, tenant),
    refetchInterval: 15000,
    retry: false,
  });
  const current = list.data?.find((t) => t.id === id) ?? list.data?.[0];
  const client = useQueryClient();
  return (
    <div className="driver">
      <div className="heading">
        <div>
          <p className="eyebrow">Portal do motorista</p>
          <h1>Minhas viagens</h1>
        </div>
        <button
          aria-label="Atualizar viagens"
          onClick={() =>
            Promise.all(
              [path, "driver/rescues"].map((name) =>
                client.invalidateQueries({ queryKey: [name, tenant] }),
              ),
            )
          }
        >
          <RefreshCw />
        </button>
      </div>
      <DriverRescue key={tenant} tenant={tenant} />
      {list.error ? (
        <p role="alert">{list.error.message}</p>
      ) : list.isPending ? (
        <p>Consultando viagens…</p>
      ) : (
        <>
          {current ? (
            <>
              <label>
                Viagem atribuída
                <select
                  value={current.id}
                  onChange={(e) => select(e.target.value)}
                >
                  {list.data.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.vehicle} · {t.id.slice(0, 8)} ·{" "}
                      {new Date(t.startsAt).toLocaleDateString("pt-BR", {
                        timeZone: t.zone,
                      })}
                    </option>
                  ))}
                </select>
              </label>
              <div className="driver-grid">
                <Assignment key={current.id} tenant={tenant} id={current.id} />
              </div>
            </>
          ) : (
            <section>
              <p>Nenhuma viagem atribuída nesta página.</p>
            </section>
          )}
          {(page > 0 || list.data.length === 20) && (
            <footer>
              <button
                disabled={page === 0}
                onClick={() => {
                  turn(page - 1);
                  select("");
                }}
              >
                Anterior
              </button>
              {page + 1}
              <button
                disabled={list.data.length < 20 || page === 10000}
                onClick={() => {
                  turn(page + 1);
                  select("");
                }}
              >
                Próxima
              </button>
            </footer>
          )}
        </>
      )}
    </div>
  );
}
