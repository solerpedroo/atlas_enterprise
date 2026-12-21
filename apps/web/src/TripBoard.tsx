import { ReportFault } from "./DepotFaults";
import { TripSchedule } from "./TripSchedule";
import TripFailure from "./TripFailure";
import TripExpenses from "./TripExpenses";
import TripTelemetry from "./TripTelemetry";
import { TripProgress, stopStatus } from "./TripProgress";
import { DriverNotes } from "./DriverPortal";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
import type { Alternative } from "./routeScene";
type M = components["schemas"];
type Row<K extends keyof M> = Required<M[K]>;
type Props = { siteId: string; tenant: string; zone: string; write: boolean };
const root = "transport/trips";
const loads = "transport/loads";
const local = (time: string, zone: string) =>
  new Date(time).toLocaleString("pt-BR", { timeZone: zone });
const status: Record<string, string> = {
  PLANNED: "Planejada",
  APPROVED: "Aprovada",
  DISPATCHED: "Despachada",
  IN_TRANSIT: "Em trânsito",
  FAILED: "Encerrada por falha",
  COMPLETED: "Concluída",
  CANCELLED: "Cancelada",
};
const alternativeName = (key: string) =>
  key === "OR_TOOLS" ? "OR-Tools" : "Referência";

function useCommand(tenant: string) {
  const cache = useQueryClient();
  const retry = useRef({ request: "", key: "" });
  return useMutation({
    mutationFn: ({
      path,
      body,
    }: {
      path: string;
      body: M["PlanTrip"] | M["TripDecision"];
    }) => {
      const request = JSON.stringify([path, body]);
      if (retry.current.request !== request)
        retry.current = { request, key: crypto.randomUUID() };
      return api<{ id: string }>(path, tenant, body, retry.current.key);
    },
    onSuccess: () => {
      retry.current.request = "";
    },
    onSettled: () =>
      Promise.all(
        [
          "trips",
          "transport/depot-faults",
          "fleet",
          "routes",
          "loads",
          "orders",
          "inventory",
          "warehouse",
        ].map((name) => cache.invalidateQueries({ queryKey: [name, tenant] })),
      ),
  });
}

export function LinkGate({
  tenant,
  ...trip
}: {
  tenant: string;
  siteId: string;
  loadId: string;
  cargoId: string;
  runId: string;
  alternative: Alternative;
}) {
  const plan = useCommand(tenant);
  return (
    <div className="trip-link">
      <h3>Viagem ao portão · {alternativeName(trip.alternative)}</h3>
      <p>
        Carga {trip.loadId.slice(0, 8)} · Arranjo {trip.cargoId.slice(0, 8)}. A
        aprovação reserva o motorista e estende a ocupação do caminhão para
        cobrir todo o trajeto.
      </p>
      <form
        className="fleet-form"
        onSubmit={(event) => {
          event.preventDefault();
          const reason = String(
            new FormData(event.currentTarget).get("reason"),
          ).trim();
          if (reason) plan.mutate({ path: root, body: { ...trip, reason } });
        }}
      >
        <label>
          Motivo da viagem ao portão
          <input name="reason" required maxLength={200} pattern=".*\S.*" />
        </label>
        <button disabled={plan.isPending || plan.isSuccess}>
          Planejar viagem ao portão
        </button>
      </form>
      {plan.data && (
        <p role="status">
          Viagem {plan.data.id.slice(0, 8)} planejada. Confira as paradas em
          Viagens da base.
        </p>
      )}
      {plan.error && <p role="alert">{plan.error.message}</p>}
    </div>
  );
}

export function LinkCargo({
  siteId,
  tenant,
  zone,
  runId,
  alternative,
  vehicleCode,
}: Props & { runId: string; alternative: Alternative; vehicleCode: string }) {
  const [loadId, choose] = useState(""),
    [cargoId, pick] = useState("");
  const [page, turn] = useState(0),
    [batch, move] = useState(0);
  const scope = ["trips", tenant, siteId, "link"];
  const q = "?siteId=" + siteId + "&page=";
  const drafts = useQuery({
    queryKey: [...scope, page],
    queryFn: () => api<Row<"LoadSummary">[]>(loads + q + page, tenant),
  });
  const choices =
    drafts.data?.filter(
      (d) => d.vehicleCode === vehicleCode && d.state === "DRAFT",
    ) ?? [];
  const packing = useQuery({
    queryKey: [...scope, loadId, batch],
    queryFn: () =>
      api<Row<"CargoRun">[]>(
        loads + "/" + loadId + "/packing" + q + batch,
        tenant,
      ),
    enabled: !!loadId,
  });
  const runs =
    packing.data?.filter((c) => c.current && c.state === "SUCCEEDED") ?? [];
  const plan = useCommand(tenant);
  const error = drafts.error ?? packing.error ?? plan.error;
  return (
    <div className="trip-link">
      <h3>
        Vincular carga · {vehicleCode} · {alternativeName(alternative)}
      </h3>
      <p>
        Use um arranjo completo deste veículo, com as mesmas coletas e ordem de
        descarga. A frota será reservada após aprovação.
      </p>
      <form
        className="fleet-form"
        onSubmit={(e) => {
          e.preventDefault();
          const reason = String(
            new FormData(e.currentTarget).get("reason"),
          ).trim();
          if (reason)
            plan.mutate({
              path: root,
              body: { siteId, runId, alternative, loadId, cargoId, reason },
            });
        }}
      >
        <label>
          Carga da viagem
          <select
            required
            value={loadId}
            onChange={(e) => {
              choose(e.target.value);
              move(0);
              pick("");
              plan.reset();
            }}
          >
            <option value="">
              {choices.length ? "Selecionar…" : "Sem carga nesta página"}
            </option>
            {choices.map((d) => (
              <option value={d.id} key={d.id}>
                {d.id.slice(0, 8)} · {d.packages} vol. · {d.grossG / 1000} kg
              </option>
            ))}
          </select>
        </label>
        {(page > 0 || drafts.data?.length === 50) && (
          <Pager
            page={page}
            size={drafts.data?.length}
            turn={(n) => {
              turn(n);
              choose("");
              pick("");
              move(0);
            }}
          />
        )}
        <label>
          Arranjo completo
          <select
            required
            disabled={!loadId}
            value={cargoId}
            onChange={(e) => {
              pick(e.target.value);
              plan.reset();
            }}
          >
            <option value="">
              {!loadId || runs.length
                ? "Selecionar…"
                : "Sem arranjo válido nesta página"}
            </option>
            {runs.map((c) => (
              <option key={c.id} value={c.id}>
                {local(c.createdAt, zone)} · {c.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        {(batch > 0 || packing.data?.length === 50) && (
          <Pager
            page={batch}
            size={packing.data?.length}
            turn={(n) => {
              move(n);
              pick("");
            }}
          />
        )}
        <label>
          Motivo do vínculo
          <input required pattern=".*\S.*" name="reason" maxLength={200} />
        </label>
        <button
          disabled={
            !runs.some((c) => c.id === cargoId) ||
            !choices.some((d) => d.id === loadId) ||
            plan.isPending ||
            plan.isSuccess
          }
        >
          Planejar viagem
        </button>
      </form>
      {plan.data && (
        <p role="status">
          Viagem {plan.data.id.slice(0, 8)} planejada. Revise as paradas em
          Viagens da base.
        </p>
      )}
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}
function Pager({
  page,
  size,
  turn,
}: {
  page: number;
  size: number | undefined;
  turn: (n: number) => void;
}) {
  return (
    <div className="route-pairs">
      <button type="button" disabled={!page} onClick={() => turn(page - 1)}>
        Anterior
      </button>
      <small>{page + 1}</small>
      <button
        type="button"
        disabled={size !== 50 || page >= 10000}
        onClick={() => turn(page + 1)}
      >
        Próxima
      </button>
    </div>
  );
}

function Review({
  tenant,
  siteId,
  zone,
  write,
  trip,
}: { trip: Row<"TripSummary"> } & Props) {
  const path = root + "/" + trip.id;
  const detail = useQuery({
    queryKey: ["trips", tenant, siteId, trip.id, trip.version],
    queryFn: () => api<Row<"TripDetail">>(path + "?siteId=" + siteId, tenant),
    refetchInterval: ["DISPATCHED", "IN_TRANSIT"].includes(trip.state)
      ? 10000
      : false,
  });
  const decision = useCommand(tenant);
  const [reason, type] = useState("");
  const [confirmed, confirm] = useState(false);
  const window = detail.data?.dispatchWindow;
  const validWindow =
    window?.startsAt &&
    window.endsAt &&
    Date.parse(window.startsAt) < Date.parse(window.endsAt);
  const submit = (action: "approve" | "cancel" | "dispatch") =>
    decision.mutate({
      path: path + "/" + action,
      body: { siteId, version: trip.version, reason: reason.trim() },
    });
  const error = detail.error ?? decision.error;
  const disabled =
    !reason.trim() ||
    decision.isPending ||
    detail.data?.trip.version !== trip.version;
  return (
    <>
      <div className="route-pairs">
        <strong>
          {status[trip.state]} · v{trip.version}
        </strong>
        <div>
          <small>Veículo · Motorista</small>
          {trip.vehicleCode} · {trip.driverCode}
        </div>
        <div>
          <small>Saída · Fim ({zone})</small>
          {local(trip.startsAt, zone)} · {local(trip.endsAt, zone)}
        </div>
        <div>
          <small>Rota · {alternativeName(trip.alternative)}</small>
          {trip.runId.slice(0, 8)}
        </div>
        <div>
          <small>Carga · Arranjo</small>
          {trip.loadId.slice(0, 8)} · {trip.cargoId.slice(0, 8)}
        </div>
      </div>
      {detail.data && (
        <div className="fleet-scroll">
          <table aria-label="Paradas da viagem">
            <thead>
              <tr>
                <th>Sequência</th>
                <th>Local</th>
                <th>Chegada prevista</th>
                <th>Serviço</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {detail.data.stops.map((s) => (
                <tr key={s.seq}>
                  <td>
                    {s.seq} ·{" "}
                    {s.kind === "PICKUP"
                      ? "Coleta"
                      : trip.appointmentId
                        ? "Portão"
                        : "Entrega"}
                  </td>
                  <td>
                    {s.siteCode}
                    <small>{s.visitId}</small>
                  </td>
                  <td>{local(s.arrivalAt!, zone)}</td>
                  <td>
                    {local(s.serviceAt!, zone)}
                    <small>até {local(s.endsAt!, zone)}</small>
                  </td>
                  <td>{stopStatus(s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {detail.data && (
        <TripProgress execution={detail.data.execution} zone={zone} />
      )}
      {detail.data &&
        !trip.appointmentId &&
        ["IN_TRANSIT", "COMPLETED", "FAILED"].includes(
          detail.data.trip.state!,
        ) && (
          <TripSchedule
            tenant={tenant}
            detail={detail.data}
            zone={zone}
            write={write}
          />
        )}
      {detail.data && <DriverNotes notes={detail.data.reports} zone={zone} />}
      {write &&
        !trip.appointmentId &&
        detail.data?.trip.state === "IN_TRANSIT" && (
          <TripFailure
            key={detail.data.trip.version}
            tenant={tenant}
            detail={detail.data}
          />
        )}
      {trip.state === "COMPLETED" && (
        <TripExpenses trip={trip} tenant={tenant} zone={zone} write={write} />
      )}
      {["IN_TRANSIT", "COMPLETED", "FAILED"].includes(trip.state) && (
        <TripTelemetry trip={trip} tenant={tenant} zone={zone} write={write} />
      )}
      {trip.dispatchedAt && (
        <p role="status">
          Saída de estoque registrada em {local(trip.dispatchedAt, zone)} ·{" "}
          {zone}.{" "}
          {trip.appointmentId
            ? "Contêiner em transporte terrestre. Entrada no terminal pendente."
            : detail.data?.stops.every((s) => s.state === "DELIVERED")
              ? "Volumes entregues."
              : trip.state === "FAILED"
                ? detail.data?.execution.failure?.transferredAt
                  ? "Custódia transferida à equipe de socorro."
                  : "Custódia pendente de recuperação."
                : "Entrega pendente."}
        </p>
      )}
      {detail.data?.reassignment && (
        <p role="status">
          Reatribuição da viagem{" "}
          {detail.data.reassignment.originalId?.slice(0, 8)}.{" "}
          {trip.state === "PLANNED" &&
            (detail.data.reassignment.ownProposal
              ? "Outra pessoa precisa aprovar a sua proposta."
              : "Confira os volumes, o veículo e o turno antes da aprovação.")}
        </p>
      )}
      {write && ["PLANNED", "APPROVED"].includes(trip.state) && (
        <ReportFault key={trip.id} tenant={tenant} trip={trip} />
      )}
      {write && ["PLANNED", "APPROVED"].includes(trip.state) && (
        <div className="route-pairs">
          <label>
            Motivo da decisão
            <input
              value={reason}
              maxLength={200}
              onChange={(e) => type(e.target.value)}
            />
          </label>
          {trip.state === "PLANNED" && (
            <button
              className="primary"
              disabled={disabled || detail.data?.reassignment?.ownProposal}
              onClick={() => submit("approve")}
            >
              Aprovar viagem
            </button>
          )}
          {trip.appointmentId && (
            <p>
              Reserva portuária {trip.appointmentId.slice(0, 8)}. O despacho
              exige motorista com conta ativa. Cancelar a viagem preserva a
              janela do portão.
            </p>
          )}
          {trip.state === "APPROVED" && (
            <>
              {window?.startsAt &&
                window.endsAt &&
                (validWindow ? (
                  <small>
                    Confirmar na doca a partir de {local(window.startsAt, zone)}{" "}
                    e antes de {local(window.endsAt, zone)} · {zone}
                  </small>
                ) : (
                  <p role="alert">Sem intervalo comum para despacho.</p>
                ))}
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => confirm(e.target.checked)}
                />
                Confirmo a expedição física e a baixa de estoque
              </label>
              <button
                className="primary"
                disabled={disabled || !confirmed || !validWindow}
                onClick={() => submit("dispatch")}
              >
                Confirmar despacho
              </button>
            </>
          )}
          <button
            disabled={disabled || confirmed}
            onClick={() => submit("cancel")}
          >
            Cancelar viagem
          </button>
          {!trip.appointmentId && (
            <small>
              Cancelar mantém os volumes na carga. O despacho exige a janela de
              coleta vigente e impede o cancelamento.
            </small>
          )}
        </div>
      )}
      {error && <p role="alert">{error.message}</p>}
    </>
  );
}

export function TripBoard(props: Props) {
  const { tenant, siteId } = props;
  const [page, turn] = useState(0),
    [id, pick] = useState("");
  const trips = useQuery({
    queryKey: ["trips", tenant, siteId, "history", page],
    queryFn: () =>
      api<Row<"TripSummary">[]>(
        root + "?siteId=" + siteId + "&page=" + page,
        tenant,
      ),
    refetchInterval: 20000,
  });
  const current = trips.data?.find((t) => t.id === id) ?? trips.data?.[0];
  return (
    <section aria-label="Viagens da base">
      <header>
        <div>
          <p className="eyebrow">Transporte · Aprovação manual</p>
          <h2>Viagens da base</h2>
        </div>
        {current && (
          <label>
            Viagem registrada
            <select value={current.id} onChange={(e) => pick(e.target.value)}>
              {trips.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id.slice(0, 8)} · {t.vehicleCode} · {status[t.state]}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {trips.error ? (
        <p role="alert">{trips.error.message}</p>
      ) : current ? (
        <Review key={current.id + current.version} {...props} trip={current} />
      ) : (
        <p>
          {trips.isPending
            ? "Consultando viagens…"
            : "Sem viagens nesta página."}
        </p>
      )}
      {(page > 0 || trips.data?.length === 50) && (
        <Pager
          page={page}
          size={trips.data?.length}
          turn={(n) => {
            turn(n);
            pick("");
          }}
        />
      )}
    </section>
  );
}
