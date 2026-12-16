import { useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { CalendarClock, Plus, RefreshCw } from "lucide-react";
import { Capacity, Disruptions } from "./Disruptions";
import WorkDetail from "./WorkDetail";
import Gantt from "./Gantt";
import { api } from "./session";
import type { Membership } from "./Jobs";
import type { components } from "./schema";
type Model = components["schemas"];
type Floor = {
  machines: Required<Model["Resource"]>[];
  orders: Required<Model["Ticket"]>[];
  stops: Required<Model["Stop"]>[];
  zone: string;
};
const base = "manufacturing/factory";
const days = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const time = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
const date = (s: string) =>
  new Date(s).toISOString().slice(0, 16).replace("T", " ");
const code = {
  pattern: "[A-Z0-9_\\-]{1,32}",
  required: true,
  maxLength: 32,
  title: "Use letras maiúsculas, números, hífen ou sublinhado.",
};
type Action = "machines" | "orders" | "stops" | "schedules";
const names = {
  machines: "Cadastrar máquina",
  orders: "Criar ordem",
  stops: "Registrar parada",
  schedules: "Calcular cronograma",
};
type Command =
  | Model["NewMachine"]
  | Model["NewWorkOrder"]
  | Model["StopMachine"]
  | Model["ScheduleCommand"];
type Context = {
  member: Membership;
  siteId: string;
  locationId: string;
  productId: string;
  sku: string;
};
function Editor({
  member,
  siteId,
  productId,
  sku,
  floor,
  action,
  orders,
  close,
}: {
  floor: Floor;
  action: Action;
  orders: string[];
  close: (id?: string) => void;
} & Context) {
  const tenant = member.tenantId;
  const [steps, resize] = useState(1);
  const [shiftCount, shifts] = useState(1);
  const centers = [...new Set(floor.machines.map((m) => m.center))];
  const retry = useRef({ body: "", key: "" });
  const recipes = useQuery({
    queryKey: ["factory-recipes", tenant, siteId, productId],
    enabled: action === "orders",
    staleTime: 0,
    queryFn: async () => {
      const rows = new Map<string, Required<Model["BomRow"]>>();
      for (let page = 0; page <= 10000; page++) {
        const data = await api<{ rows: Required<Model["BomRow"]>[] }>(
          "manufacturing/boms?siteId=" +
            siteId +
            "&productId=" +
            productId +
            "&page=" +
            page,
          tenant,
        );
        for (const row of data.rows) rows.set(row.id, row);
        if (data.rows.some((r) => r.currentVersion) || !data.rows.length) break;
      }
      return [...rows.values()];
    },
  });
  const submit = useMutation({
    mutationFn: (command: Command) => {
      const body = JSON.stringify(command);
      if (body !== retry.current.body)
        retry.current = { body, key: crypto.randomUUID() };
      return api<{ id: string }>(
        action === "schedules"
          ? "manufacturing/schedules"
          : base + "/" + action,
        tenant,
        command,
        retry.current.key,
      );
    },
    onSuccess: (r) => close(r.id),
  });
  const first = floor.orders
    .filter((o) => orders.includes(o.id))
    .map((o) => date(o.releaseAt))
    .sort()[0];
  return (
    <form
      className="bom-editor"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const field = (k: string) => String(f.get(k)).trim();
        const instant = (k: string) => new Date(field(k) + "Z").toISOString();
        const minutes = (k: string) =>
          Number(field(k).slice(0, 2)) * 60 + Number(field(k).slice(3));
        const reason = field("reason");
        if (action === "machines")
          submit.mutate({
            siteId,
            code: field("code"),
            center: field("center"),
            capacity: Number(field("capacity")),
            reason,
            shifts: f.getAll("day").flatMap((day) =>
              Array.from({ length: shiftCount }, (_, i) => ({
                weekday: Number(day),
                startMin: minutes("from" + i),
                endMin: minutes("to" + i) || 1440,
              })),
            ),
          });
        if (action === "stops")
          submit.mutate({
            siteId,
            machine: field("machine"),
            kind: field("kind"),
            startsAt: instant("start"),
            endsAt: instant("end"),
            reason,
          });
        if (action === "orders")
          submit.mutate({
            siteId,
            productId,
            code: field("code"),
            bomId: field("bom"),
            family: field("family"),
            quantity: Number(field("qty")),
            releaseAt: instant("start"),
            dueAt: instant("end"),
            hardDue: f.has("hard"),
            reason,
            steps: Array.from({ length: steps }, (_, i) => ({
              center: field("center" + i),
              unitS: Number(field("unit" + i)),
              setupS: Number(field("setup" + i)),
            })),
          });
        if (action === "schedules")
          submit.mutate({
            siteId,
            origin: instant("start"),
            horizon: Number(field("hours")) * 3600,
            orders,
            reason,
          });
      }}
    >
      <fieldset disabled={submit.isPending}>
        <header>
          <h2>{names[action]}</h2>
          <button type="button" onClick={() => close()}>
            Cancelar
          </button>
        </header>
        <div className="edit gap-4 my-5">
          {action === "machines" && (
            <>
              <label>
                Máquina
                <input name="code" {...code} />
              </label>
              <label>
                Centro de trabalho
                <input name="center" list="centers" {...code} />
              </label>
              <datalist id="centers">
                {centers.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </datalist>
              <label>
                Capacidade por lote
                <input
                  name="capacity"
                  type="number"
                  required
                  min={1}
                  max={1000000}
                />
              </label>
              <div className="col-span-full flex flex-wrap gap-4">
                {days.map((d, i) => (
                  <label key={d} className="flex gap-2">
                    <input
                      name="day"
                      value={i + 1}
                      type="checkbox"
                      defaultChecked={i < 5}
                    />
                    {d}
                  </label>
                ))}
              </div>
              {Array.from({ length: shiftCount }, (_, i) => (
                <div key={i} className="flex gap-4">
                  <label>
                    Início {i + 1} · local
                    <input name={"from" + i} type="time" required />
                  </label>
                  <label>
                    Fim {i + 1} · local
                    <input name={"to" + i} type="time" required />
                  </label>
                </div>
              ))}
              <button
                type="button"
                disabled={shiftCount >= 3}
                onClick={() => shifts((n) => n + 1)}
              >
                Adicionar turno
              </button>
              {shiftCount > 1 && (
                <button type="button" onClick={() => shifts((n) => n - 1)}>
                  Remover último turno
                </button>
              )}
            </>
          )}
          {action === "stops" && (
            <>
              <label>
                Máquina
                <select name="machine" required>
                  {floor.machines.map((m) => (
                    <option key={m.code}>{m.code}</option>
                  ))}
                </select>
              </label>
              <label>
                Tipo de parada
                <select name="kind">
                  <option value="MAINTENANCE">Manutenção</option>
                  <option value="FAULT">Falha</option>
                </select>
              </label>
            </>
          )}
          {action === "orders" && (
            <>
              <label>
                Código da ordem
                <input name="code" {...code} />
              </label>
              <label>
                Lista de {sku}
                <select name="bom" required>
                  {recipes.data?.map((r) => (
                    <option key={r.id} value={r.id}>
                      V{r.version} · A partir de {r.effectiveFrom}
                    </option>
                  ))}
                </select>
              </label>
              {recipes.isError ? (
                <p role="alert">Erro ao consultar as versões.</p>
              ) : recipes.data && !recipes.data.length ? (
                <p role="alert">Publique a lista de materiais deste produto.</p>
              ) : null}
              <label>
                Família
                <input name="family" {...code} />
              </label>
              <label>
                Quantidade
                <input
                  name="qty"
                  type="number"
                  min={1}
                  max={1000000}
                  required
                />
              </label>
              <label className="flex gap-2 items-center">
                <input name="hard" type="checkbox" />
                Prazo obrigatório
              </label>
            </>
          )}
          {action !== "machines" && (
            <label>
              Início UTC
              <input
                type="datetime-local"
                name="start"
                required
                defaultValue={
                  action === "schedules" ? first?.replace(" ", "T") : undefined
                }
              />
            </label>
          )}
          {(action === "orders" || action === "stops") && (
            <label>
              {action === "orders" ? "Entrega UTC" : "Fim UTC"}
              <input type="datetime-local" name="end" required />
            </label>
          )}
          {action === "schedules" && (
            <>
              <label>
                Horizonte em horas
                <input
                  name="hours"
                  required
                  type="number"
                  min={1}
                  max={744}
                  defaultValue={168}
                />
              </label>
              <p>
                {orders.length} ordens selecionadas. Inclua todos os prazos no
                horizonte.
              </p>
            </>
          )}
        </div>
        {action === "orders" && (
          <>
            {Array.from({ length: steps }, (_, i) => (
              <div className="edit gap-4 my-4" key={i}>
                <label>
                  Centro da operação {i + 1}
                  <select name={"center" + i} required>
                    {centers.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Segundos por unidade {i + 1}
                  <input
                    required
                    name={"unit" + i}
                    type="number"
                    min={1}
                    max={86400}
                  />
                </label>
                <label>
                  Preparação em segundos {i + 1}
                  <input
                    required
                    name={"setup" + i}
                    type="number"
                    min={0}
                    max={86400}
                  />
                </label>
              </div>
            ))}
            <div className="flex gap-2 flex-wrap">
              <button
                type="button"
                disabled={steps >= 32}
                onClick={() => resize((n) => n + 1)}
              >
                Adicionar operação
              </button>
              {steps > 1 && (
                <button type="button" onClick={() => resize((n) => n - 1)}>
                  Remover última operação
                </button>
              )}
            </div>
          </>
        )}
        <div className="edit gap-4 mt-5">
          <label>
            Motivo
            <input name="reason" pattern=".*\S.*" required maxLength={200} />
          </label>
          <button
            className="primary"
            disabled={action === "orders" && !recipes.data?.length}
          >
            {submit.isPending ? "Enviando…" : "Confirmar"}
          </button>
        </div>
        {submit.error && <p role="alert">{submit.error.message}</p>}
      </fieldset>
    </form>
  );
}
export default function Factory(props: Context) {
  const { member, siteId, productId } = props;
  const tenant = member.tenantId;
  const [page, turn] = useState(0);
  const [action, edit] = useState<Action>();
  const [orders, choose] = useState<string[]>([]);
  const [detail, inspect] = useState("");
  const [requested, show] = useState("");
  const [message, setMessage] = useState("");
  const floor = useQuery({
    queryKey: ["floor", tenant, siteId, page],
    staleTime: 0,
    queryFn: () =>
      api<Floor>(base + "?siteId=" + siteId + "&page=" + page, tenant),
  });
  const canOperate = ["ADMIN", "SUPERVISOR"].includes(member.role);
  const canPlan = member.role !== "AUDITOR";
  function close(id?: string) {
    if (id) {
      if (action === "schedules") show(id);
      if (action === "orders") choose((old) => [...old, id]);
      setMessage(
        action === "schedules"
          ? "Cálculo solicitado."
          : action === "orders"
            ? "Ordem em rascunho selecionada."
            : action === "stops"
              ? "Parada registrada. Consulte o impacto no cronograma."
              : "Máquina cadastrada.",
      );
      void floor.refetch();
    }
    edit(undefined);
  }
  if (floor.isError)
    return (
      <p role="alert">
        Falha ao consultar a fábrica.
        <button onClick={() => void floor.refetch()}>Tentar novamente</button>
      </p>
    );
  if (!floor.data) return <p>Consultando recursos…</p>;
  const { machines, orders: rows, stops, zone } = floor.data;
  return (
    <>
      <div className="flex flex-wrap gap-3 items-center">
        {canPlan && (
          <button
            onClick={() => edit("orders")}
            disabled={!!action || !machines.length}
          >
            <Plus />
            Criar ordem
          </button>
        )}
        {canOperate && (
          <>
            <button disabled={!!action} onClick={() => edit("machines")}>
              Cadastrar máquina
            </button>
            <button
              disabled={!!action || !machines.length}
              onClick={() => edit("stops")}
            >
              Registrar parada
            </button>
          </>
        )}
        {canPlan && (
          <button
            className="primary"
            disabled={!!action || !orders.length}
            onClick={() => edit("schedules")}
          >
            <CalendarClock />
            Calcular cronograma ({orders.length})
          </button>
        )}
        <button
          aria-label="Atualizar fábrica"
          onClick={() => void floor.refetch()}
        >
          <RefreshCw />
        </button>
      </div>
      {action ? (
        <Editor
          key={action + productId}
          {...props}
          floor={floor.data}
          orders={orders}
          action={action}
          close={close}
        />
      ) : (
        message && (
          <p role="status" className="mt-3">
            {message}
          </p>
        )
      )}
      <Disruptions tenant={tenant} siteId={siteId} open={show} />
      <Gantt
        key={requested}
        {...{ tenant, siteId, requested, canOperate }}
        onRelease={() => {
          choose([]);
          void floor.refetch();
        }}
      />
      {detail && (
        <WorkDetail
          key={detail}
          id={detail}
          tenant={tenant}
          siteId={siteId}
          canOperate={canOperate}
          locationId={props.locationId}
          close={() => inspect("")}
          refresh={() => {
            choose((old) => old.filter((id) => id !== detail));
            void floor.refetch();
          }}
        />
      )}
      <section>
        <header>
          <h2>Ordens da fábrica</h2>
          {canPlan && (
            <button
              disabled={!orders.length || !!action}
              onClick={() => choose([])}
            >
              Limpar seleção
            </button>
          )}
        </header>
        {!rows.length ? (
          <p>Nenhuma ordem nesta página.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="demand-table">
              <thead>
                <tr>
                  {[
                    "Ordem",
                    "Produto",
                    "Quantidade",
                    "Família",
                    "Roteiro",
                    "Entrega UTC",
                    "Estado",
                    "Execução",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <label className="flex items-center gap-2">
                        {canPlan && (
                          <input
                            className="w-5 min-h-5 m-0"
                            type="checkbox"
                            disabled={!!action || o.stage !== "DRAFT"}
                            checked={orders.includes(o.id)}
                            onChange={(e) =>
                              choose(
                                e.target.checked
                                  ? [...orders, o.id]
                                  : orders.filter((id) => id !== o.id),
                              )
                            }
                          />
                        )}
                        {o.code}
                      </label>
                    </td>
                    <td>
                      {o.sku} · V{o.bomVersion}
                    </td>
                    <td>{o.quantity}</td>
                    <td>{o.family}</td>
                    <td>{o.steps.map((s) => s.center).join(" → ")}</td>
                    <td>
                      {date(o.dueAt)}
                      {o.hardDue ? " · obrigatório" : ""}
                    </td>
                    <td>
                      {o.stage === "DRAFT"
                        ? "Rascunho"
                        : o.stage === "RELEASED"
                          ? "Liberada"
                          : ((
                              {
                                IN_PROGRESS: "Em produção",
                                PAUSED: "Pausada",
                                COMPLETED: "Concluída",
                                CANCELLED: "Cancelada",
                              } as Record<string, string>
                            )[o.stage] ?? o.stage)}
                    </td>
                    <td>
                      <button
                        className="link"
                        aria-label={"Consultar " + o.code}
                        onClick={() => inspect(o.id)}
                      >
                        Consultar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <header>
          <h2>Máquinas e turnos</h2>
          <p>Horário local · {zone}</p>
        </header>
        {!machines.length ? (
          <p>Cadastre uma máquina e seu turno para criar ordens.</p>
        ) : (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Máquina</th>
                  <th>Centro</th>
                  <th>Capacidade</th>
                  <th>Turnos por dia</th>
                </tr>
              </thead>
              <tbody>
                {machines.map((m) => (
                  <tr key={m.code}>
                    <td>{m.code}</td>
                    <td>{m.center}</td>
                    <td>
                      {canOperate ? (
                        <Capacity
                          key={m.capacityVersion}
                          machine={m}
                          tenant={tenant}
                          siteId={siteId}
                          refresh={() => void floor.refetch()}
                        />
                      ) : (
                        m.capacity
                      )}
                    </td>
                    <td>
                      <details>
                        <summary>{m.shifts.length} turnos semanais</summary>
                        {m.shifts.map((s) => (
                          <div key={s.weekday + "-" + s.startMin}>
                            {days[s.weekday! - 1]} · {time(s.startMin!)} –{" "}
                            {time(s.endMin!)}
                          </div>
                        ))}
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <header>
          <h2>Paradas registradas</h2>
        </header>
        {stops.length ? (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Máquina</th>
                  <th>Tipo</th>
                  <th>Início UTC</th>
                  <th>Fim UTC</th>
                  <th>Motivo</th>
                </tr>
              </thead>
              <tbody>
                {stops.map((s) => (
                  <tr key={s.id}>
                    <td>{s.machine}</td>
                    <td>{s.kind === "FAULT" ? "Falha" : "Manutenção"}</td>
                    <td>{date(s.startsAt)}</td>
                    <td>{date(s.endsAt)}</td>
                    <td>{s.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Nenhuma parada nesta página.</p>
        )}
        <footer>
          <button disabled={!page || !!action} onClick={() => turn(page - 1)}>
            Anterior
          </button>
          Página {page + 1}
          <button
            disabled={!!action || (rows.length < 50 && stops.length < 50)}
            onClick={() => turn(page + 1)}
          >
            Próxima
          </button>
        </footer>
      </section>
    </>
  );
}
