import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Ship } from "lucide-react";
import { api } from "./session";
import { pages } from "./transportPages";

type Terminal = { id: string; code: string; name: string };

type LiftPlanRow = {
  callId: string;
  seq: number;
  containerId: string;
  container: string;
  berthId: string;
  berth: string;
  craneId: string;
  crane: string;
  vesselId: string;
  vessel: string;
  stage: string;
  atBerthAt?: string | null;
  onVesselAt?: string | null;
};

type MetricsSnapshot = {
  yardCapacitySlots: number;
  yardOccupiedSlots: number;
  yardUtilizationPct: number;
  gateQueueCount: number;
  gateCheckedInCount: number;
  berthCount: number;
  craneCount: number;
  activeBookings: number;
  completedLifts: number;
  avgDwellSeconds?: number | null;
  pendingInYardCount: number;
  movesLast24h: number;
  movesPerHour: number;
  handlingCents: number;
  storageCents: number;
  waitingCents: number;
  totalCostCents: number;
  currency: string;
};

type ChargeView = {
  id: string;
  container: string;
  category: string;
  tariffVersion: number;
  quantity: number;
  unitCents: number;
  amountCents: number;
  currency: string;
  note: string;
  occurredAt: string;
};

type VoyageView = {
  callId: string;
  callCode: string;
  vessel: string;
  originSiteId: string;
  origin: string;
  destinationSiteId?: string | null;
  destination: string;
  sailedAt?: string | null;
  plannedEta?: string | null;
  arrivedAt?: string | null;
  delayS: number;
  stage: string;
  containers: number;
  released: number;
};

type ManifestContainer = {
  seq: number;
  containerId: string;
  code: string;
  feet: number;
  tareG: number;
  grossG: number;
  stage: string;
  orderId?: string | null;
  customer?: string | null;
  volumes: number;
  units: number;
};

type InternalManifest = {
  notice: string;
  callId: string;
  callCode: string;
  vessel: string;
  berth: string;
  crane: string;
  originTerminal: string;
  destinationTerminal: string;
  startsAt: string;
  endsAt: string;
  voyageStage: string;
  totalContainers: number;
  totalTeu: number;
  totalTareG: number;
  totalGrossG: number;
  containers: ManifestContainer[];
};

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });

const stageLabel: Record<string, string> = {
  REGISTERED: "Cadastrado",
  INLAND: "Em transporte terrestre",
  AT_GATE: "No portão",
  IN_YARD: "No pátio",
  AT_BERTH: "No berço",
  ON_VESSEL: "Embarcado no navio",
  IN_TRANSIT: "Em trânsito marítimo",
  AT_DESTINATION: "No terminal destino",
  RELEASED: "Liberado / entregue",
  LOADING: "Embarcando na origem",
};

export default function PortMultimodal({
  tenant,
  site,
  zone,
  write,
}: {
  tenant: string;
  site: string;
  zone: string;
  write: boolean;
}) {
  const [notice, setNotice] = useState("");
  const [manifestCall, setManifestCall] = useState("");
  const [sailTarget, setSailTarget] = useState<VoyageView | null>(null);
  const [arriveTarget, setArriveTarget] = useState<VoyageView | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<{
    callId: string;
    containerId: string;
    code: string;
  } | null>(null);
  const last = useRef<{ body: string; key: string } | null>(null);
  const cache = useQueryClient();

  const date = new Intl.DateTimeFormat("pt-BR", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "short",
  });

  const lifts = useQuery({
    queryKey: ["port", tenant, site, "ops-lifts"],
    queryFn: () =>
      api<LiftPlanRow[]>("port/operations/lifts?siteId=" + site, tenant),
  });

  const metrics = useQuery({
    queryKey: ["port", tenant, site, "metrics"],
    queryFn: () => api<MetricsSnapshot>("port/metrics?siteId=" + site, tenant),
  });

  const charges = useQuery({
    queryKey: ["port", tenant, site, "charges"],
    queryFn: () => api<ChargeView[]>("port/charges?siteId=" + site, tenant),
  });

  const voyages = useQuery({
    queryKey: ["port", tenant, site, "voyages"],
    queryFn: () => api<VoyageView[]>("port/voyages?siteId=" + site, tenant),
  });

  const terminals = useQuery({
    queryKey: ["terminals", tenant],
    queryFn: () => pages<Terminal>("port/terminals", tenant),
  });

  const manifest = useQuery({
    queryKey: ["port", tenant, site, "manifest", manifestCall],
    enabled: !!manifestCall,
    queryFn: () =>
      api<InternalManifest>(
        "port/manifest/" + manifestCall + "?siteId=" + site,
        tenant,
      ),
  });

  const act = useMutation({
    mutationFn: async ({
      path,
      data,
    }: {
      path: string;
      data: Record<string, unknown>;
    }) => {
      const body = JSON.stringify({ path, data });
      if (last.current?.body !== body)
        last.current = { body, key: crypto.randomUUID() };
      return api<{ id: string }>(path, tenant, data, last.current.key);
    },
    onSuccess: () => {
      setNotice("Operação portuária / multimodal registrada.");
      setSailTarget(null);
      setArriveTarget(null);
      setReleaseTarget(null);
      cache.invalidateQueries({ queryKey: ["port", tenant] });
    },
  });

  const otherTerminals = (terminals.data ?? []).filter((t) => t.id !== site);

  return (
    <>
      <section aria-label="Indicadores e custos portuários">
        <header>
          <div>
            <h2>Indicadores operacionais e custos do terminal</h2>
            <p>
              Dwell time, ocupação, fila do gate, movimentações e custeio
              gerencial (handling, armazenagem e espera).
            </p>
          </div>
          <button
            onClick={() => {
              metrics.refetch();
              charges.refetch();
              lifts.refetch();
              voyages.refetch();
            }}
          >
            <RefreshCw />
            Atualizar indicadores
          </button>
        </header>
        {metrics.data && (
          <div className="port-summary">
            <div>
              <small>Ocupação do pátio</small>
              <b>
                {metrics.data.yardOccupiedSlots}/
                {metrics.data.yardCapacitySlots} (
                {metrics.data.yardUtilizationPct}%)
              </b>
            </div>
            <div>
              <small>Fila / check-in gate</small>
              <b>
                {metrics.data.gateQueueCount} fila ·{" "}
                {metrics.data.gateCheckedInCount} check-in
              </b>
            </div>
            <div>
              <small>Dwell médio (concluídos)</small>
              <b>
                {metrics.data.avgDwellSeconds == null
                  ? "N/A"
                  : `${Math.round(metrics.data.avgDwellSeconds)} s`}
              </b>
              <small>
                Pendentes no pátio: {metrics.data.pendingInYardCount}
              </small>
            </div>
            <div>
              <small>Movimentos (24h / por hora)</small>
              <b>
                {metrics.data.movesLast24h} ({metrics.data.movesPerHour}/h)
              </b>
            </div>
            <div>
              <small>Custo total portuário</small>
              <b>{money(metrics.data.totalCostCents)}</b>
              <small>
                Handling {money(metrics.data.handlingCents)} · Armaz.{" "}
                {money(metrics.data.storageCents)} · Espera{" "}
                {money(metrics.data.waitingCents)}
              </small>
            </div>
          </div>
        )}
        {charges.data && charges.data.length > 0 && (
          <div
            className="port-scroll"
            tabIndex={0}
            role="region"
            aria-label="Lançamentos de custos portuários"
          >
            <table aria-label="Lançamentos de custos do terminal">
              <thead>
                <tr>
                  {[
                    "Instante",
                    "Contêiner",
                    "Categoria",
                    "Tarifa",
                    "Qtd",
                    "Valor",
                    "Nota",
                  ].map((c) => (
                    <th scope="col" key={c}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {charges.data.map((ch) => (
                  <tr key={ch.id}>
                    <td>{date.format(new Date(ch.occurredAt))}</td>
                    <td>{ch.container}</td>
                    <td>{ch.category}</td>
                    <td>v{ch.tariffVersion}</td>
                    <td>{ch.quantity}</td>
                    <td>{money(ch.amountCents)}</td>
                    <td>{ch.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-label="Execução de embarque no cais">
        <header>
          <div>
            <h2>Execução de içamentos (pátio → berço → navio)</h2>
            <p>
              Respeita a sequência aprovada da escala e impede dupla posse entre
              pátio e navio.
            </p>
          </div>
        </header>
        {notice && <p role="status">{notice}</p>}
        {act.error && <p role="alert">{act.error.message}</p>}
        {!lifts.data?.length ? (
          <p>Nenhum içamento aprovado para este terminal.</p>
        ) : (
          <div
            className="port-scroll"
            tabIndex={0}
            role="region"
            aria-label="Sequência de içamentos"
          >
            <table aria-label="Içamentos programados e executados">
              <thead>
                <tr>
                  {[
                    "Seq",
                    "Contêiner",
                    "Navio",
                    "Berço / Guindaste",
                    "Estágio",
                    ...(write ? ["Ação"] : []),
                  ].map((c) => (
                    <th scope="col" key={c}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lifts.data.map((l) => (
                  <tr key={`${l.callId}-${l.seq}`}>
                    <td>#{l.seq}</td>
                    <td>{l.container}</td>
                    <td>{l.vessel}</td>
                    <td>
                      {l.berth} · {l.crane}
                    </td>
                    <td>{stageLabel[l.stage] ?? l.stage}</td>
                    {write && (
                      <td>
                        {l.stage === "IN_YARD" && (
                          <button
                            disabled={act.isPending}
                            onClick={() =>
                              act.mutate({
                                path: "port/operations/to-berth",
                                data: {
                                  siteId: site,
                                  callId: l.callId,
                                  containerId: l.containerId,
                                  reason: `Transferência ao berço ${l.berth} para embarque`,
                                },
                              })
                            }
                          >
                            Mover ao berço
                          </button>
                        )}
                        {l.stage === "AT_BERTH" && (
                          <button
                            className="primary"
                            disabled={act.isPending}
                            onClick={() =>
                              act.mutate({
                                path: "port/operations/load-vessel",
                                data: {
                                  siteId: site,
                                  callId: l.callId,
                                  containerId: l.containerId,
                                  reason: `Içamento no navio ${l.vessel} pelo guindaste ${l.crane}`,
                                },
                              })
                            }
                          >
                            Carregar no navio
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-label="Travessias marítimas e destino">
        <header>
          <div>
            <h2>
              <Ship /> Travessias marítimas, manifesto interno e destino
            </h2>
            <p>
              Trânsito marítimo abstrato por lane configurada; nenhum caminho
              implica navegação real.
            </p>
          </div>
        </header>

        {sailTarget && (
          <form
            className="port-form"
            aria-label="Registrar partida do navio"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              act.mutate({
                path: "port/voyages/sail",
                data: {
                  siteId: site,
                  callId: sailTarget.callId,
                  destinationSiteId: String(f.get("destinationSiteId")),
                  reason: String(f.get("reason")).trim(),
                },
              });
            }}
          >
            <h3>
              Registrar partida · {sailTarget.callCode} ({sailTarget.vessel})
            </h3>
            <fieldset disabled={act.isPending}>
              <label>
                Terminal de destino
                <select
                  name="destinationSiteId"
                  defaultValue={sailTarget.destinationSiteId ?? ""}
                  required
                >
                  <option value="">Selecione</option>
                  {otherTerminals.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} · {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Motivo da partida
                <input
                  name="reason"
                  required
                  maxLength={200}
                  defaultValue="Embarque concluído e liberação de saída"
                />
              </label>
              <div className="flex gap-2">
                <button className="primary" type="submit">
                  Confirmar partida
                </button>
                <button type="button" onClick={() => setSailTarget(null)}>
                  Cancelar
                </button>
              </div>
            </fieldset>
          </form>
        )}

        {arriveTarget && (
          <form
            className="port-form"
            aria-label="Registrar chegada no terminal destino"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              act.mutate({
                path: "port/voyages/arrive",
                data: {
                  siteId: site,
                  callId: arriveTarget.callId,
                  delayS: Number(f.get("delayS")),
                  reason: String(f.get("reason")).trim(),
                },
              });
            }}
          >
            <h3>
              Receber navio no destino · {arriveTarget.callCode} (
              {arriveTarget.vessel})
            </h3>
            <fieldset disabled={act.isPending}>
              <label>
                Atraso observado (s)
                <input
                  name="delayS"
                  type="number"
                  min={0}
                  max={604800}
                  defaultValue={0}
                  required
                />
              </label>
              <label>
                Motivo / observação da chegada
                <input
                  name="reason"
                  required
                  maxLength={200}
                  defaultValue="Atracação confirmada no terminal de destino"
                />
              </label>
              <div className="flex gap-2">
                <button className="primary" type="submit">
                  Confirmar chegada
                </button>
                <button type="button" onClick={() => setArriveTarget(null)}>
                  Cancelar
                </button>
              </div>
            </fieldset>
          </form>
        )}

        {releaseTarget && (
          <form
            className="port-form"
            aria-label="Liberar contêiner e entregar no destino"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              act.mutate({
                path: "port/voyages/release",
                data: {
                  siteId: site,
                  callId: releaseTarget.callId,
                  containerId: releaseTarget.containerId,
                  proof: String(f.get("proof")).trim(),
                  reason: String(f.get("reason")).trim(),
                },
              });
            }}
          >
            <h3>Liberar e entregar contêiner {releaseTarget.code}</h3>
            <fieldset disabled={act.isPending}>
              <label>
                Comprovante fictício (POD-...)
                <input
                  name="proof"
                  required
                  pattern="POD-[A-Z0-9-]{4,60}"
                  defaultValue={`POD-EXP-${releaseTarget.code.replace(/[^A-Z0-9]/g, "").slice(0, 12)}`}
                />
              </label>
              <label>
                Motivo da liberação e entrega final
                <input
                  name="reason"
                  required
                  maxLength={200}
                  defaultValue="Transferência terrestre final e entrega ao cliente concluídas"
                />
              </label>
              <div className="flex gap-2">
                <button className="primary" type="submit">
                  Confirmar entrega final
                </button>
                <button type="button" onClick={() => setReleaseTarget(null)}>
                  Cancelar
                </button>
              </div>
            </fieldset>
          </form>
        )}

        {!voyages.data?.length ? (
          <p>Nenhuma travessia registrada para este terminal.</p>
        ) : (
          <div
            className="port-scroll"
            tabIndex={0}
            role="region"
            aria-label="Lista de travessias"
          >
            <table aria-label="Escalas e travessias marítimas">
              <thead>
                <tr>
                  {[
                    "Escala",
                    "Navio",
                    "Trecho",
                    "Situação",
                    "ETA / Chegada",
                    "Contêineres",
                    "Ações",
                  ].map((c) => (
                    <th scope="col" key={c}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {voyages.data.map((v) => (
                  <tr key={v.callId}>
                    <td>{v.callCode}</td>
                    <td>{v.vessel}</td>
                    <td>
                      {v.origin} → {v.destination}
                    </td>
                    <td>{stageLabel[v.stage] ?? v.stage}</td>
                    <td>
                      {v.arrivedAt
                        ? `Chegou ${date.format(new Date(v.arrivedAt))}${v.delayS ? ` (+${v.delayS}s)` : ""}`
                        : v.plannedEta
                          ? `ETA ${date.format(new Date(v.plannedEta))}`
                          : "—"}
                    </td>
                    <td>
                      {v.released}/{v.containers} liberados
                    </td>
                    <td>
                      <div className="row-actions">
                        <button onClick={() => setManifestCall(v.callId)}>
                          Manifesto
                        </button>
                        {write &&
                          v.stage === "LOADING" &&
                          v.originSiteId === site && (
                            <button
                              className="primary"
                              onClick={() => setSailTarget(v)}
                            >
                              Zarpar navio
                            </button>
                          )}
                        {write &&
                          v.stage === "IN_TRANSIT" &&
                          v.destinationSiteId === site && (
                            <button
                              className="primary"
                              onClick={() => setArriveTarget(v)}
                            >
                              Confirmar chegada
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {manifest.data && (
          <div
            className="port-form"
            role="region"
            aria-label="Manifesto interno"
          >
            <h3>
              Manifesto interno · {manifest.data.callCode} (
              {manifest.data.vessel})
            </h3>
            <p>
              <strong>{manifest.data.notice}</strong>
            </p>
            <p>
              Trecho: {manifest.data.originTerminal} →{" "}
              {manifest.data.destinationTerminal} · Berço {manifest.data.berth}{" "}
              · Guindaste {manifest.data.crane} ·{" "}
              {manifest.data.totalContainers} contêineres (
              {manifest.data.totalTeu} TEU) · Massa bruta{" "}
              {(manifest.data.totalGrossG / 1000).toLocaleString("pt-BR")} kg
            </p>
            <table aria-label="Contêineres do manifesto">
              <thead>
                <tr>
                  {[
                    "Seq",
                    "Contêiner",
                    "Estágio",
                    "Massa bruta",
                    "Pedido / Cliente",
                    "Ação",
                  ].map((c) => (
                    <th scope="col" key={c}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {manifest.data.containers.map((c) => (
                  <tr key={c.containerId}>
                    <td>#{c.seq}</td>
                    <td>
                      {c.code} ({c.feet} pés)
                    </td>
                    <td>{stageLabel[c.stage] ?? c.stage}</td>
                    <td>{(c.grossG / 1000).toLocaleString("pt-BR")} kg</td>
                    <td>
                      {c.orderId
                        ? `${c.customer} (${c.units} un / ${c.volumes} vol)`
                        : "Sem pedido vinculado"}
                    </td>
                    <td>
                      {write && c.stage === "AT_DESTINATION" && (
                        <button
                          className="primary"
                          onClick={() =>
                            setReleaseTarget({
                              callId: manifest.data!.callId,
                              containerId: c.containerId,
                              code: c.code,
                            })
                          }
                        >
                          Liberar e entregar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
