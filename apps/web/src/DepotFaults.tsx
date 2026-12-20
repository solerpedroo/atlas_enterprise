import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
import "./depot-faults.css";

type M = components["schemas"];
type Affected = Required<M["AffectedTrip"]>;
type Repair = Required<M["RepairReview"]>;
type Props = { tenant: string; siteId: string; zone: string; write: boolean };
const path = "transport/depot-faults";
const state: Record<string, string> = {
  PLANNED: "Proposta em revisão",
  APPROVED: "Viagem aprovada",
  DISPATCHED: "Despachada",
  IN_TRANSIT: "Em trânsito",
  COMPLETED: "Concluída",
  FAILED: "Encerrada por falha",
  CANCELLED: "Proposta cancelada",
};
const faultState: Record<string, string> = {
  OPEN: "Veículo bloqueado",
  PROPOSE: "Reparo em revisão",
  REJECT: "Reparo recusado",
  APPROVE: "Reparo aprovado",
};

function useFaultCommand(tenant: string) {
  const cache = useQueryClient();
  const retry = useRef({ body: "", key: "" });
  return useMutation({
    mutationFn: ({
      url,
      body,
    }: {
      url: string;
      body: Repair | M["ReportDepotFault"];
    }) => {
      const data = JSON.stringify([url, body]);
      if (data !== retry.current.body)
        retry.current = { body: data, key: crypto.randomUUID() };
      return api<{ id: string }>(url, tenant, body, retry.current.key);
    },
    onSuccess: () => {
      retry.current.body = "";
    },
    onSettled: () =>
      Promise.all(
        [
          path,
          "fleet",
          "trips",
          "routes",
          "loads",
          "performance",
          "driver/trips",
        ].map((key) => cache.invalidateQueries({ queryKey: [key, tenant] })),
      ),
  });
}

export function ReportFault({
  tenant,
  trip,
}: {
  tenant: string;
  trip: Required<M["TripSummary"]>;
}) {
  const send = useFaultCommand(tenant);
  const [reason, edit] = useState("");
  const [atBase, confirm] = useState(false);
  const enabled = atBase && !!reason.trim() && !send.isPending;
  return (
    <details className="depot-warning">
      <summary>
        <AlertTriangle size={17} aria-hidden="true" /> Registrar pane antes do
        despacho
      </summary>
      <form
        aria-label="Pane antes do despacho"
        onSubmit={(e) => {
          e.preventDefault();
          if (enabled)
            send.mutate({
              url: path,
              body: {
                siteId: trip.siteId,
                tripId: trip.id,
                version: trip.version,
                reason: reason.trim(),
                atBase,
              },
            });
        }}
      >
        <p>
          O bloqueio de <b>{trip.vehicleCode}</b> cancela todas as viagens
          planejadas ou aprovadas desse veículo e os respectivos vínculos de
          carga. Os volumes permanecem lacrados na doca e o estoque continua
          reservado.
        </p>
        <label>
          Motivo da indisponibilidade
          <textarea
            required
            maxLength={200}
            value={reason}
            onChange={(e) => {
              edit(e.target.value);
              confirm(false);
            }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={atBase}
            onChange={(e) => confirm(e.target.checked)}
          />
          Confirmo que o veículo está na base e a carga não saiu
        </label>
        <button disabled={!enabled}>
          Bloquear veículo e cancelar vínculos
        </button>
        {send.error && (
          <p role="alert">
            {send.error.message} Consulte o estado da viagem antes de repetir.
          </p>
        )}
      </form>
    </details>
  );
}

function Review({
  tenant,
  siteId,
  row,
}: {
  tenant: string;
  siteId: string;
  row: Affected;
}) {
  const send = useFaultCommand(tenant);
  const proposed = row.decision === "PROPOSE";
  if (proposed && row.ownReview)
    return <p>Outra pessoa deve conferir esta ordem de serviço.</p>;
  return (
    <details className="depot-repair">
      <summary>
        {proposed ? "Conferir ordem de serviço" : "Registrar reparo do veículo"}
      </summary>
      <form
        aria-label="Reparo antes do despacho"
        onSubmit={(e) => {
          e.preventDefault();
          const button = (e.nativeEvent as SubmitEvent).submitter;
          if (!(button instanceof HTMLButtonElement) || send.isPending) return;
          const data = new FormData(e.currentTarget);
          send.mutate({
            url: path + "/" + row.faultId + "/reviews",
            body: {
              siteId,
              revision: row.revision,
              decision: button.value as Repair["decision"],
              reason: String(data.get("reason")).trim(),
              evidence: proposed
                ? row.evidence
                : String(data.get("evidence")).trim(),
            },
          });
        }}
      >
        <p>
          O reparo libera o veículo para a agenda e mantém os cancelamentos
          registrados.
        </p>
        {!proposed && (
          <label>
            Ordem de serviço
            <input
              name="evidence"
              required
              pattern="OS-[A-Z0-9\-]{4,57}"
              maxLength={60}
              placeholder="OS-0123"
            />
          </label>
        )}
        <label>
          Justificativa da revisão
          <input name="reason" required maxLength={200} pattern=".*\S.*" />
        </label>
        <div className="incident-line">
          {proposed && (
            <button value="REJECT" disabled={send.isPending}>
              Recusar reparo
            </button>
          )}
          <button
            className="primary"
            value={proposed ? "APPROVE" : "PROPOSE"}
            disabled={send.isPending}
          >
            {proposed ? "Aprovar reparo" : "Propor liberação"}
          </button>
        </div>
        {send.error && <p role="alert">{send.error.message}</p>}
      </form>
    </details>
  );
}

export function DepotFaults({
  tenant,
  siteId,
  zone,
  write,
  resolved,
}: Props & { resolved: boolean }) {
  const [page, move] = useState(0);
  const rows = useQuery({
    queryKey: [path, tenant, siteId, resolved, page],
    queryFn: () =>
      api<Affected[]>(
        path + "?siteId=" + siteId + "&resolved=" + resolved + "&page=" + page,
        tenant,
      ),
    refetchInterval: 15000,
  });
  const clock = (instant: string) =>
    new Date(instant).toLocaleString("pt-BR", { timeZone: zone });
  if (rows.error) return <p role="alert">{rows.error.message}</p>;
  if (rows.isPending) return <p role="status">Consultando viagens afetadas…</p>;
  if (!rows.data.length && !page) return null;
  return (
    <section aria-label="Panes antes do despacho" className="depot-faults">
      <h3>Viagens afetadas antes do despacho</h3>
      {rows.data.map((row) => (
        <article
          key={row.tripId + ":" + row.revision}
          aria-label={"Pane na base de " + row.vehicle}
        >
          <div className="incident-line">
            <strong>
              {row.vehicle} · {row.driver}
            </strong>
            <b
              className={
                row.decision === "APPROVE" ? "fleet-free" : "fleet-busy"
              }
            >
              {faultState[row.decision]}
            </b>
          </div>
          <small>
            Pane {row.faultId.slice(0, 8)} · {clock(row.occurredAt)} · {zone}
          </small>
          <p>{row.reason}</p>
          <div className="depot-pair">
            <div>
              <small>
                Viagem cancelada ·{" "}
                {row.priorState === "APPROVED" ? "aprovada" : "planejada"}
              </small>
              <b>
                {row.tripId.slice(0, 8)} · {row.packages} vol.
              </b>
              <small>Saída prevista em {clock(row.startsAt)}</small>
            </div>
            <ArrowRight size={20} aria-hidden="true" />
            <div>
              <small>Reatribuição</small>
              <b>
                {row.replacementId
                  ? row.substitute + " · " + row.replacementId.slice(0, 8)
                  : "Aguardando proposta"}
              </b>
              <small>
                {row.replacementState && state[row.replacementState]}
              </small>
            </div>
          </div>
          {row.successorFaultId ? (
            <p>
              Nova pane em {row.substitute}. Acompanhe a reatribuição na
              ocorrência <b>{row.successorFaultId.slice(0, 8)}</b>.
            </p>
          ) : (
            (!row.replacementId || row.replacementState === "CANCELLED") && (
              <p>
                Em Rotas, recalcule o trajeto com outro veículo antes de
                vincular os volumes. Em Cargas, confira o arranjo 3D com as
                mesmas visitas. Volte a Rotas para planejar a viagem.
              </p>
            )
          )}
          {row.replacementState === "PLANNED" && (
            <p>
              {row.ownProposal
                ? "Aguardando aprovação por outra pessoa."
                : "Confira a proposta em Rotas → Viagens da base."}
            </p>
          )}
          {row.evidence && (
            <p>
              {row.evidence} · revisão {row.revision} · {row.justification}
            </p>
          )}
          {write && row.decision !== "APPROVE" && (
            <Review tenant={tenant} siteId={siteId} row={row} />
          )}
        </article>
      ))}
      {(page > 0 || rows.data.length === 50) && (
        <footer>
          <button disabled={!page} onClick={() => move(page - 1)}>
            Panes anteriores
          </button>
          <span>Página {page + 1}</span>
          <button
            disabled={page >= 10000 || rows.data.length !== 50}
            onClick={() => move(page + 1)}
          >
            Próximas panes
          </button>
        </footer>
      )}
    </section>
  );
}
