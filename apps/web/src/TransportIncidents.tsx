import { DepotFaults } from "./DepotFaults";
import RescueAssignment from "./RescueAssignment";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
import "./incidents.css";

type M = components["schemas"];
type Incident = Required<M["TransportIncident"]>;
type Review = Required<M["RepairReview"]>;
type Props = { tenant: string; siteId: string; write: boolean; zone: string };
const path = "transport/incidents";
const labels: Record<string, string> = {
  PROPOSE: "Aguardando revisão",
  APPROVE: "Reparo aprovado",
  REJECT: "Reparo recusado",
  OPEN: "Em aberto",
  BREAKDOWN: "Falha do veículo",
  DELAY: "Atraso",
  ROAD_CLOSED: "Via bloqueada",
  DISPATCHED: "Despachada",
  IN_TRANSIT: "Em trânsito",
  FAILED: "Encerrada por falha",
  COMPLETED: "Concluída",
};
function Repair({
  item,
  tenant,
  siteId,
}: {
  item: Incident;
  tenant: string;
  siteId: string;
}) {
  const cache = useQueryClient();
  const retry = useRef({ data: "", key: "" });
  const review = useMutation({
    mutationFn: (body: Review) => {
      const data = JSON.stringify(body);
      if (retry.current.data !== data)
        retry.current = { data, key: crypto.randomUUID() };
      return api<{ id: string }>(
        path + "/" + item.id + "/reviews",
        tenant,
        body,
        retry.current.key,
      );
    },
    onSettled: () =>
      Promise.all(
        [path, "fleet", "trips", "performance", "rescue"].map((prefix) =>
          cache.invalidateQueries({ queryKey: [prefix, tenant] }),
        ),
      ),
  });
  const returning = item.kind !== "BREAKDOWN";
  if (returning && !item.fieldReviewId)
    return (
      <p>
        Ocorrência em aberto. Confira a viagem e os volumes em Rotas antes de
        decidir sobre a reatribuição.
      </p>
    );
  if (item.state !== "DISPATCHED" && !item.fieldReviewId)
    return (
      <p>
        A ocorrência continua aberta. A revisão de reparo atende somente
        veículos que ainda estão na base.
      </p>
    );
  const proposed = item.decision === "PROPOSE";
  if (proposed && item.ownReview)
    return (
      <p>
        Outro operador precisa revisar esta ordem. O veículo continua bloqueado.
      </p>
    );
  return (
    <form
      aria-label={
        returning
          ? "Retorno no encontro"
          : item.fieldReviewId
            ? "Reparo no encontro"
            : "Reparo na base"
      }
      className="fleet-form"
      onSubmit={(e) => {
        e.preventDefault();
        const action = (e.nativeEvent as SubmitEvent).submitter;
        if (!(action instanceof HTMLButtonElement) || review.isPending) return;
        const f = new FormData(e.currentTarget);
        review.mutate({
          siteId,
          revision: item.revision,
          evidence: proposed ? item.evidence : String(f.get("evidence")).trim(),
          decision: action.value as Review["decision"],
          reason: String(f.get("reason")).trim(),
        });
      }}
    >
      {!proposed && (
        <label>
          {returning ? "Autorização de retorno" : "Ordem de serviço"}
          <input
            name="evidence"
            required
            pattern={
              (returning ? "RET-" : "OS-") + String.raw`[A-Z0-9\-]{4,57}`
            }
            placeholder={returning ? "RET-0123" : "OS-0123"}
            maxLength={60}
          />
        </label>
      )}
      <label>
        Justificativa
        <input name="reason" required maxLength={200} pattern=".*\S.*" />
      </label>
      {proposed ? (
        <>
          <button value="REJECT" disabled={review.isPending}>
            {returning ? "Recusar retorno" : "Recusar reparo"}
          </button>
          <button
            value="APPROVE"
            className="primary"
            disabled={review.isPending}
          >
            {returning ? "Aprovar retorno" : "Aprovar reparo"}
          </button>
        </>
      ) : (
        <button value="PROPOSE" className="primary" disabled={review.isPending}>
          {returning
            ? "Propor retorno"
            : item.fieldReviewId
              ? "Propor reparo em campo"
              : "Propor liberação"}
        </button>
      )}
      {review.error && <p role="alert">{review.error.message}</p>}
    </form>
  );
}
export default function TransportIncidents({
  tenant,
  siteId,
  write,
  zone,
}: Props) {
  const cache = useQueryClient();
  const [page, turn] = useState(0);
  const [resolved, filter] = useState(false);
  const list = useQuery({
    queryKey: [path, tenant, siteId, resolved, page],
    queryFn: () =>
      api<Incident[]>(
        path + "?siteId=" + siteId + "&resolved=" + resolved + "&page=" + page,
        tenant,
      ),
    refetchInterval: 15000,
  });
  const when = (date: string) =>
    new Date(date).toLocaleString("pt-BR", { timeZone: zone });
  return (
    <section aria-label="Ocorrências da base" className="incident-queue">
      <header>
        <div>
          <p className="eyebrow">Transporte · {zone}</p>
          <h2>Relatos dos motoristas</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {[false, true].map((done) => (
            <button
              key={String(done)}
              aria-pressed={resolved === done}
              onClick={() => {
                filter(done);
                turn(0);
              }}
            >
              {done ? "Resolvidas" : "Em aberto"}
            </button>
          ))}
          <button
            onClick={() => {
              void list.refetch();
              void cache.invalidateQueries({
                queryKey: ["transport/depot-faults", tenant, siteId],
              });
            }}
            disabled={list.isFetching}
            aria-label="Atualizar ocorrências"
          >
            <RefreshCw />
          </button>
        </div>
      </header>
      <DepotFaults
        key={siteId + String(resolved)}
        tenant={tenant}
        siteId={siteId}
        zone={zone}
        write={write}
        resolved={resolved}
      />
      {list.error ? (
        <p role="alert">{list.error.message}</p>
      ) : list.isPending ? (
        <p role="status">Buscando ocorrências…</p>
      ) : (
        <>
          {list.data.length === 0 ? (
            <p>
              {page
                ? "Fim da lista."
                : resolved
                  ? "Nenhuma ocorrência resolvida entre os relatos dos motoristas."
                  : "Nenhuma ocorrência em aberto relatada por motoristas."}
            </p>
          ) : (
            list.data.map((item) => (
              <article
                key={item.id + ":" + item.revision}
                aria-label={"Ocorrência de " + item.vehicle}
              >
                <div className="incident-line">
                  <div>
                    <p className="eyebrow">
                      {labels[item.kind]} · {when(item.occurredAt)}
                    </p>
                    <h3>
                      {item.vehicle} · {item.driver}
                    </h3>
                  </div>
                  <strong className={resolved ? "fleet-free" : "fleet-busy"}>
                    {item.kind !== "BREAKDOWN" && item.decision === "APPROVE"
                      ? "Retorno autorizado"
                      : item.kind !== "BREAKDOWN" && item.decision === "REJECT"
                        ? "Retorno recusado"
                        : labels[item.decision]}
                  </strong>
                </div>
                <p>
                  Viagem {item.tripId.slice(0, 8)} · {labels[item.state]}
                </p>
                <div>{item.reason}</div>
                {item.revision > 0 && (
                  <div className="incident-decision">
                    <b>
                      {item.evidence} · Revisão {item.revision}
                    </b>
                    <small>{when(item.reviewedAt)}</small>
                    <p>{item.justification}</p>
                  </div>
                )}
                {item.blockedFrom && (
                  <p>
                    Sentido interditado · {item.blockedFrom} → {item.blockedTo}
                  </p>
                )}
                {item.state === "FAILED" && item.recoveryCause ? (
                  <>
                    {write &&
                      !resolved &&
                      item.fieldReviewId &&
                      item.decision !== "APPROVE" && (
                        <Repair tenant={tenant} item={item} siteId={siteId} />
                      )}
                    <RescueAssignment
                      tenant={tenant}
                      siteId={siteId}
                      reportId={item.id}
                      zone={zone}
                      write={write && !resolved}
                    />
                  </>
                ) : (
                  write &&
                  !resolved && (
                    <Repair tenant={tenant} item={item} siteId={siteId} />
                  )
                )}
              </article>
            ))
          )}
          {write &&
            !resolved &&
            list.data.some(
              (r) => r.kind === "BREAKDOWN" && r.state === "DISPATCHED",
            ) && (
              <p>
                Proponha a liberação somente após o reparo na base. A aprovação
                retira o bloqueio mecânico e mantém o veículo na viagem. O
                motorista ainda precisa confirmar a partida dentro do turno.
              </p>
            )}
          {(page > 0 || list.data.length === 50) && (
            <footer>
              <button disabled={!page} onClick={() => turn(page - 1)}>
                Anteriores
              </button>
              Página {page + 1}
              <button
                disabled={page === 10000 || list.data.length < 50}
                onClick={() => turn(page + 1)}
              >
                Próximas
              </button>
            </footer>
          )}
        </>
      )}
    </section>
  );
}
