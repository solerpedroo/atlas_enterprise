import { useGraphics } from "./useGraphics";
import {
  Component,
  lazy,
  Suspense,
  useMemo,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Focus,
  Plus,
  Minus,
  Scan,
  OctagonAlert,
} from "lucide-react";
import { useFactoryScene } from "./useFactoryScene";
import { colors, states, type Station } from "./factoryScene";
import { api } from "./session";
import type { Membership } from "./Jobs";
import type { View } from "./features/twin/engine/camera/orthographic";
import { FloorPlan } from "./features/twin/factory/FloorPlan";
import "./factoryTwin.css";
const ShopFloor = lazy(() => import("./ShopFloor"));
const local = (t: string) => new Date(t).toLocaleString("pt-BR");
const fallback = (
  <p role="status" className="p-5">
    WebGL indisponível. A planta e a tabela usam a mesma revisão da fábrica.
  </p>
);
class RenderGuard extends Component<{
  children: ReactNode;
  onFailure: () => void;
}> {
  componentDidCatch() {
    this.props.onFailure();
  }
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? fallback : this.props.children;
  }
}
function Badge({ m }: { m: Station }) {
  return (
    <span className="machine-state">
      <i style={{ background: colors[m.state] }} />
      {states[m.state]}
    </span>
  );
}
function Downtime({
  m,
  tenant,
  siteId,
}: {
  m: Station;
  tenant: string;
  siteId: string;
}) {
  const [open, edit] = useState(false);
  const retry = useRef<
    | {
        reason: string;
        minutes: number;
        key: string;
        kind: string;
        startsAt: string;
        endsAt: string;
      }
    | undefined
  >(undefined);
  const save = useMutation({
    mutationFn: async ({
      reason,
      minutes,
      kind,
    }: {
      reason: string;
      minutes: number;
      kind: string;
    }) => {
      const last = retry.current;
      if (
        !last ||
        last.reason !== reason ||
        last.minutes !== minutes ||
        last.kind !== kind
      ) {
        const now = Math.floor(Date.now() / 1000) * 1000;
        retry.current = {
          reason,
          minutes,
          kind,
          key: crypto.randomUUID(),
          startsAt: new Date(now).toISOString(),
          endsAt: new Date(now + minutes * 60000).toISOString(),
        };
      }
      const { key, startsAt, endsAt } = retry.current!;
      return api(
        "manufacturing/factory/stops",
        tenant,
        { siteId, machine: m.metadataRef, reason, kind, startsAt, endsAt },
        key,
      );
    },
    onSuccess: () => {
      retry.current = undefined;
      edit(false);
    },
  });
  if (!open)
    return (
      <>
        <button
          className="mt-4"
          disabled={!!m.stopEnd}
          onClick={() => {
            save.reset();
            edit(true);
          }}
        >
          <OctagonAlert />
          Registrar parada
        </button>
        {save.isSuccess && <p role="status">Parada registrada.</p>}
      </>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        save.mutate({
          kind: String(data.get("kind")),
          minutes: Number(data.get("minutes")),
          reason: String(data.get("reason")).trim(),
        });
      }}
    >
      <label>
        Tipo de parada
        <select name="kind">
          <option value="FAULT">Falha</option>
          <option value="MAINTENANCE">Manutenção</option>
        </select>
      </label>
      <label>
        Duração em minutos
        <input
          type="number"
          name="minutes"
          min={1}
          max={44640}
          required
          defaultValue={30}
        />
      </label>
      <label>
        Motivo da parada
        <input name="reason" required maxLength={200} pattern=".*\S.*" />
      </label>
      <p>
        Início imediato em {m.metadataRef}. A alocação da ordem será mantida.
      </p>
      <button disabled={save.isPending} className="primary">
        Confirmar parada
      </button>
      <button
        disabled={save.isPending}
        type="button"
        onClick={() => edit(false)}
      >
        Cancelar
      </button>
      {save.isError && <p role="alert">{save.error.message}</p>}
    </form>
  );
}
export default function FactoryTwin({
  member,
  site,
}: {
  member: Membership;
  site: string;
}) {
  const { frame, head, selected, choose, status, revision, seek, error } =
    useFactoryScene(member.tenantId, site);
  const items = useMemo(() => Array.from(frame?.byId.values() ?? []), [frame]);
  const [filter, filterBy] = useState("");
  const [machine, search] = useState("");
  const visible = useMemo(
    () =>
      items.filter(
        (item) =>
          (!filter || item.state === filter) &&
          [item.metadataRef, item.entityId].some((value) =>
            value.toLowerCase().includes(machine.trim().toLowerCase()),
          ),
      ),
    [items, machine, filter],
  );
  const m = visible.find((item) => item.entityId === selected) ?? visible[0];
  const [view, setView] = useState<View>({ mode: "iso" });
  const {
    profile: tier,
    setProfile: quality,
    unavailable,
    fail,
  } = useGraphics();
  const supported = !unavailable;
  const [show, toggle] = useState(true);
  const [plan, setPlan] = useState(false);
  const [labels, setLabels] = useState(true);
  const spatial = show && supported && !plan;
  const aim = useMemo<View>(
    () =>
      view.mode === "focus" && m ? { mode: "focus", point: m.pose } : view,
    [view, m],
  );
  const cursor = revision ?? head;
  const live = !revision && status === "Ao vivo";
  return (
    <div className="twin">
      <section>
        <header>
          <div className="flex gap-3 flex-wrap items-center">
            <span className="eyebrow" role="status">
              {revision ? "Histórico" : status}
            </span>
            <span className="machine-state">Operacional · Core</span>
            <b data-testid="frame-number">Revisão {cursor}</b>
            <small>{frame && local(frame.time)}</small>
          </div>
          <div className="twin-tools">
            <button
              title="Revisão anterior"
              disabled={cursor <= 1}
              onClick={() => seek(cursor - 1)}
            >
              <ChevronLeft />
            </button>
            {head > 0 && (
              <input
                type="range"
                min={1}
                max={head}
                value={cursor}
                aria-label="Revisão da fábrica"
                onChange={(e) => seek(Number(e.target.value))}
              />
            )}
            <button
              title="Próxima revisão"
              disabled={cursor >= head}
              onClick={() => seek(cursor + 1)}
            >
              <ChevronRight />
            </button>
            <button aria-pressed={!revision} onClick={() => seek(undefined)}>
              Agora
            </button>
          </div>
        </header>
        {frame && items.length > 0 && (
          <div className="twin-tools px-4 py-3">
            <label>
              Buscar máquina ou ID
              <input
                type="search"
                value={machine}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <label>
              Estado da máquina
              <select value={filter} onChange={(e) => filterBy(e.target.value)}>
                <option value="">Todos</option>
                {Object.entries(states).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <small>
              {visible.length} de {items.length} máquinas
            </small>
          </div>
        )}
        {!frame ? (
          <p role="status">
            {error ||
              (status === "Acesso interrompido"
                ? status
                : "Consultando a fábrica…")}
          </p>
        ) : !m ? (
          <p>Nenhuma máquina encontrada nesta revisão.</p>
        ) : (
          <>
            <div className="twin-room">
              <div className="min-w-0">
                <div className="twin-tools px-4 py-3">
                  <button onClick={() => toggle(!show)}>
                    {show ? "Só tabela" : "Mostrar cena"}
                  </button>
                  {show && supported && (
                    <button aria-pressed={plan} onClick={() => setPlan(!plan)}>
                      {plan ? "Voltar ao 3D" : "Planta 2D"}
                    </button>
                  )}
                  {show && !supported && (
                    <button
                      onClick={() => {
                        setPlan(false);
                        fail(false);
                      }}
                    >
                      Tentar 3D novamente
                    </button>
                  )}
                  {spatial && (
                    <>
                      <button
                        title="Vista isométrica inicial"
                        onClick={() => setView({ mode: "iso" })}
                      >
                        <Box />
                      </button>
                      <button
                        title="Vista superior"
                        onClick={() => setView({ mode: "top" })}
                      >
                        <Scan />
                      </button>
                      <button onClick={() => setView({ mode: "front" })}>
                        Frente
                      </button>
                      <button onClick={() => setView({ mode: "side" })}>
                        Lateral
                      </button>
                      <button
                        aria-pressed={labels}
                        onClick={() => setLabels(!labels)}
                        disabled={view.mode === "front" || view.mode === "side"}
                      >
                        Rótulos
                      </button>
                      <button
                        title="Focar máquina"
                        onClick={() =>
                          setView({ mode: "focus", point: m.pose })
                        }
                      >
                        <Focus />
                      </button>
                      <button
                        title="Aproximar"
                        onClick={() => setView({ mode: "in" })}
                      >
                        <Plus />
                      </button>
                      <button
                        title="Afastar"
                        onClick={() => setView({ mode: "out" })}
                      >
                        <Minus />
                      </button>
                      <select
                        aria-label="Qualidade gráfica"
                        value={tier}
                        onChange={(e) => quality(e.target.value as typeof tier)}
                      >
                        <option value="low">Leve</option>
                        <option value="medium">Média</option>
                        <option value="high">Alta</option>
                      </select>
                    </>
                  )}
                </div>
                {show && !supported && fallback}
                {show &&
                  (spatial ? (
                    <RenderGuard onFailure={() => fail(true)}>
                      <Suspense
                        fallback={
                          <p className="p-5">Carregando piso industrial…</p>
                        }
                      >
                        <ShopFloor
                          key={tier}
                          items={visible}
                          {...{ choose, tier, labels }}
                          view={aim}
                          selected={m.entityId}
                          lost={() => fail(true)}
                        />
                      </Suspense>
                    </RenderGuard>
                  ) : (
                    <FloorPlan
                      items={visible}
                      selected={m.entityId}
                      choose={choose}
                    />
                  ))}
                <div className="twin-key">
                  {Object.entries(states).map(([k, label]) => (
                    <span className="machine-state" key={k}>
                      <i
                        style={{ background: colors[k as keyof typeof colors] }}
                      />
                      {label}
                    </span>
                  ))}
                </div>
                <div className="twin-totals">
                  <h2>Saídas acumuladas até esta revisão</h2>
                  {(
                    [
                      ["Em inspeção", frame.totals.pending],
                      ["Aprovadas", frame.totals.passed],
                      ["Reprovadas", frame.totals.failed],
                      ["Refugo", frame.totals.scrap],
                    ] as const
                  ).map(([name, n]) => (
                    <div key={name}>
                      <small>{name}</small>
                      <b>{n.toLocaleString("pt-BR")}</b>
                    </div>
                  ))}
                </div>
              </div>
              <aside aria-label="Detalhe da máquina">
                <div className="flex items-center gap-3 justify-between flex-wrap">
                  <h2>{m.metadataRef}</h2>
                  <Badge m={m} />
                </div>
                <p>
                  {m.center} · {m.onShift ? "Em turno" : "Fora do turno"}
                </p>
                <details className="twin-binding">
                  <summary>Vínculo operacional</summary>
                  <p>Produção · Máquina · Revisão {cursor}</p>
                  <code>{m.entityId}</code>
                  <p>Posição X / Y / Z · {m.pose.join(" / ")} m</p>
                  <p>Estado observado no Core · Layout calculado</p>
                </details>
                {m.stopReason && m.stopStart && m.stopEnd && (
                  <div className="stop-note">
                    <b>{m.stopReason}</b>
                    <p>
                      De {local(m.stopStart)} até {local(m.stopEnd)}
                    </p>
                  </div>
                )}
                <dl>
                  <dt>Dimensões na cena</dt>
                  <dd>
                    {m.dimensions
                      .map((n) => n.toLocaleString("pt-BR"))
                      .join(" × ")}{" "}
                    m
                  </dd>
                  <dt>Capacidade por ordem</dt>
                  <dd>{m.capacity}</dd>
                  <dt>Operações em espera</dt>
                  <dd>{m.pending}</dd>
                  <dt>Unidades na fila</dt>
                  <dd>{m.queuedUnits}</dd>
                </dl>
                <h2>Operação e fila</h2>
                {!m.queue.length && <p>Nenhuma operação alocada.</p>}
                {m.queue.map((q) => (
                  <div
                    className="queue-line"
                    key={q.orderId + "-" + q.position}
                  >
                    <b>
                      {q.orderCode} · Etapa {q.position}
                    </b>
                    <p>
                      {q.paused
                        ? "Pausada"
                        : q.started
                          ? "Iniciada"
                          : "Programada"}{" "}
                      · {local(q.paused ?? q.started ?? q.planned)}
                    </p>
                    <small>{q.quantity} unidades</small>
                  </div>
                ))}
                {m.pending + Number(!!m.queue[0]?.started) > 20 && (
                  <p>Mostrando as primeiras 20 operações.</p>
                )}
                {live && ["ADMIN", "SUPERVISOR"].includes(member.role) && (
                  <Downtime
                    key={m.entityId}
                    m={m}
                    tenant={member.tenantId}
                    siteId={site}
                  />
                )}
              </aside>
            </div>
            <div className="overflow-x-auto">
              <table aria-label="Máquinas da fábrica">
                <thead>
                  <tr>
                    {[
                      "Máquina",
                      "Centro",
                      "Estado",
                      "Turno",
                      "Fila",
                      "Unidades",
                      "Capacidade",
                    ].map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((st) => (
                    <tr
                      key={st.entityId}
                      className={st === m ? "selected" : ""}
                    >
                      <td>
                        <button
                          className="link"
                          aria-pressed={st === m}
                          onClick={() => choose(st.entityId)}
                        >
                          {st.metadataRef}
                        </button>
                      </td>
                      <td>{st.center}</td>
                      <td>
                        <Badge m={st} />
                      </td>
                      <td>{st.onShift ? "Aberto" : "Fechado"}</td>
                      <td>{st.pending}</td>
                      <td>{st.queuedUnits}</td>
                      <td>{st.capacity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
