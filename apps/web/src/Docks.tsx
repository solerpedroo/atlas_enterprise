import { useState, useRef, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "./schema";
import type { Place } from "./warehouseScene";
import { api } from "./session";

type M = components["schemas"];
type Slot = Required<M["DockSlot"]>;
type Order = Required<M["DockOrder"]>;
type Visit = Required<M["DockVisit"]>;
type Item = Required<M["CheckItem"]>;
type Props = {
  site: string;
  tenant: string;
  writable: boolean;
  docks: Place[];
  zone: string;
};
type Payload =
  M["Enqueue"] | M["DockAction"] | M["SlotRequest"] | M["VerifyUnit"];
const names: Record<string, string> = {
  QUEUED: "Em conferência",
  READY: "Pronto para expedição",
  SHIPPED: "Expedido",
  INVALID: "Invalidado",
  CANCELLED: "Cancelado",
};
const path = "warehouse/docks/";
const measures = (g: number, v: number) =>
  g.toLocaleString("pt-BR") +
  " g · " +
  (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 6 }) +
  " L";
const inputZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function why(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const fields = new FormData(e.currentTarget);
  return { fields, reason: String(fields.get("reason")) };
}
function Submit({ title, busy }: { title: string; busy: boolean }) {
  return (
    <>
      <label>
        Motivo · {title}
        <input name="reason" required maxLength={200} />
      </label>
      <button disabled={busy}>{title}</button>
    </>
  );
}
function usePage<T>({ tenant, site }: Props, resource: string) {
  const [page, move] = useState(0);
  const { data, error, isPending } = useQuery({
    queryKey: ["stock", tenant, site, "docks", resource, page],
    queryFn: () =>
      api<T[]>(path + resource + "?siteId=" + site + "&page=" + page, tenant),
    refetchInterval: 10000,
  });
  const nav =
    page > 0 || data?.length === 50 ? (
      <div className="flex gap-2">
        <button disabled={!page} onClick={() => move(page - 1)}>
          Anteriores
        </button>
        <button disabled={data?.length !== 50} onClick={() => move(page + 1)}>
          Próximos
        </button>
      </div>
    ) : null;
  return { rows: data ?? [], error, nav, isPending };
}
export function Docks(props: Props) {
  const [open, show] = useState(false);
  return (
    <section className="wh-tasks">
      <details onToggle={(e) => show(e.currentTarget.open)}>
        <summary>Docas e fila de carregamento</summary>
        {open && <Board {...props} />}
      </details>
    </section>
  );
}
function Board(props: Props) {
  const { tenant, site, zone, writable, docks } = props;
  const slots = usePage<Slot>(props, "slots"),
    orders = usePage<Order>(props, "orders"),
    visits = usePage<Visit>(props, "visits");
  const [selected, select] = useState("");
  const visit = visits.rows.find((v) => v.id === selected) ?? visits.rows[0];
  const checklist = useQuery({
    queryKey: [
      "stock",
      tenant,
      site,
      "docks",
      "items",
      visit?.id,
      visit?.version,
    ],
    enabled: !!visit,
    queryFn: () =>
      api<Item[]>(path + "visits/" + visit!.id + "?siteId=" + site, tenant),
    refetchInterval: 10000,
  });
  const retry = useRef({ signature: "", key: "" });
  const cache = useQueryClient();
  const action = useMutation({
    mutationFn: ({
      resource,
      payload,
    }: {
      resource: string;
      payload: Payload;
    }) => {
      const signature = resource + JSON.stringify(payload);
      if (signature !== retry.current.signature)
        retry.current = { signature, key: crypto.randomUUID() };
      return api<{ id: string }>(
        path + resource,
        tenant,
        payload,
        retry.current.key,
      );
    },
    onSuccess: ({ id }, vars) => {
      if (vars.resource === "visits") select(id);
    },
    onSettled: () =>
      cache.invalidateQueries({ queryKey: ["stock", tenant, site, "docks"] }),
  });
  const submit = (resource: string, payload: Payload) =>
    action.mutate({ resource, payload });
  const busy = action.isPending;
  const fmt = (s: string) =>
    new Date(s).toLocaleString("pt-BR", {
      timeZone: zone,
      dateStyle: "short",
      timeStyle: "short",
    });
  const range = (s: Slot | Visit) =>
    s.dock + " · " + fmt(s.startsAt) + " – " + fmt(s.endsAt);
  const available = slots.rows.filter((s) => !s.visitId);
  const error =
    slots.error ??
    orders.error ??
    visits.error ??
    checklist.error ??
    action.error;
  return (
    <div className="wh-info wh-docks">
      {error && <p role="alert">{error.message}</p>}
      {!docks.length && <p>Cadastre uma doca na planta para abrir janelas.</p>}
      {writable && !!docks.length && (
        <details>
          <summary>Abrir janela de carregamento</summary>
          <p>
            Informe as horas no fuso do navegador ({inputZone}). A agenda usa o
            fuso da unidade ({zone}).
          </p>
          <form
            aria-label="Nova janela"
            onSubmit={(e) => {
              const { fields: f, reason } = why(e);
              submit("slots", {
                siteId: site,
                dockId: String(f.get("dock")),
                startsAt: new Date(String(f.get("from"))).toISOString(),
                endsAt: new Date(String(f.get("to"))).toISOString(),
                maxGrossG: Number(f.get("mass")),
                maxVolumeMm3: Number(f.get("volume")) * 1e6,
                reason,
              });
            }}
          >
            <label>
              Doca
              <select name="dock">
                {docks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Início da janela
              <input name="from" type="datetime-local" required />
            </label>
            <label>
              Fim da janela
              <input name="to" type="datetime-local" required />
            </label>
            <label>
              Capacidade bruta (g)
              <input name="mass" type="number" required min="1" max={1e12} />
            </label>
            <label>
              Volume máximo (L)
              <input name="volume" type="number" required min="1" max={9e9} />
            </label>
            <Submit title="Abrir janela" busy={busy} />
          </form>
        </details>
      )}
      <h3>Agenda · {zone}</h3>
      {slots.isPending ? (
        <p>Consultando agenda…</p>
      ) : !slots.rows.length ? (
        <p>Sem janelas vigentes ou futuras nesta página.</p>
      ) : (
        <div className="wh-table">
          <table>
            <thead>
              <tr>
                <th>Doca e intervalo</th>
                <th>Limites</th>
                <th>Disponibilidade</th>
              </tr>
            </thead>
            <tbody>
              {slots.rows.map((s) => (
                <tr key={s.id}>
                  <td>{range(s)}</td>
                  <td>{measures(s.maxGrossG, s.maxVolumeMm3)}</td>
                  <td>
                    {s.visitId ? (
                      "Ocupada"
                    ) : writable ? (
                      <details>
                        <summary>Livre · cancelar</summary>
                        <form
                          onSubmit={(e) =>
                            submit("slots/" + s.id + "/cancel", {
                              siteId: site,
                              version: s.version,
                              reason: why(e).reason,
                            })
                          }
                        >
                          <Submit title="Cancelar janela" busy={busy} />
                        </form>
                      </details>
                    ) : (
                      "Livre"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {slots.nav}
      <h3>Pedidos com embalagem completa</h3>
      {orders.isPending ? (
        <p>Conferindo lacres…</p>
      ) : !orders.rows.length ? (
        <p>Sem pedidos aptos aguardando agendamento nesta página.</p>
      ) : (
        <>
          {orders.rows.map((o) => (
            <article key={o.orderId}>
              <b>
                {o.destination} · {o.orderId}
              </b>
              <p>
                {o.packages} volume(s) · {measures(o.grossG, o.volumeMm3)} ·
                Reserva e lote válidos até {fmt(o.validUntil)}
              </p>
              {writable && !!available.length && (
                <form
                  onSubmit={(e) => {
                    const { fields, reason } = why(e);
                    const s = available.find(
                      (v) => v.id === fields.get("slot"),
                    );
                    if (s)
                      submit("visits", {
                        siteId: site,
                        slotId: s.id,
                        slotVersion: s.version,
                        orderId: o.orderId,
                        orderVersion: o.orderVersion,
                        reason,
                      });
                  }}
                >
                  <label>
                    Janela disponível
                    <select required name="slot">
                      <option value="">Selecione a janela</option>
                      {available.map((s) => (
                        <option
                          key={s.id}
                          value={s.id}
                          disabled={
                            o.grossG > s.maxGrossG ||
                            o.volumeMm3 > s.maxVolumeMm3 ||
                            Date.parse(s.endsAt) > Date.parse(o.validUntil)
                          }
                        >
                          {range(s)} · {measures(s.maxGrossG, s.maxVolumeMm3)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Submit title="Agendar pedido" busy={busy} />
                </form>
              )}
            </article>
          ))}
        </>
      )}
      {orders.nav}
      <h3>Fila de carregamento</h3>
      {visits.isPending ? (
        <p>Consultando fila…</p>
      ) : !visit ? (
        <p>Sem carregamentos nesta página.</p>
      ) : (
        <>
          <label>
            Carregamento
            <select value={visit.id} onChange={(e) => select(e.target.value)}>
              {visits.rows.map((v) => (
                <option key={v.id} value={v.id}>
                  {range(v)} · {v.orderId.slice(0, 8)} · {names[v.state]}
                </option>
              ))}
            </select>
          </label>
          <article key={visit.id + "-" + visit.version} data-testid="dock-load">
            <div className="wh-strip">
              <b>{names[visit.state]}</b>
              <span>
                {visit.verified} de {visit.packages} conferidos
              </span>
              <span>{measures(visit.grossG, visit.volumeMm3)}</span>
            </div>
            <p>
              {visit.destination} · Pedido {visit.orderId}
            </p>
            <p>
              Esta etapa prepara o carregamento. O despacho depende da validação
              da carga e da viagem.
            </p>
            <ol>
              {checklist.data?.map((i) => (
                <li key={i.unitId}>
                  {i.location} · {i.kind === "PALLET" ? "Palete" : "Caixa"} ·{" "}
                  {i.unitId} · {i.grossG} g ·{" "}
                  {i.verifiedAt
                    ? "Conferido em " + fmt(i.verifiedAt)
                    : "A conferir"}
                </li>
              ))}
            </ol>
            {writable && visit.state === "QUEUED" && (
              <form
                aria-label="Conferência de doca"
                onSubmit={(e) => {
                  const { fields, reason } = why(e);
                  submit("visits/" + visit.id + "/verify", {
                    siteId: site,
                    version: visit.version,
                    code: String(fields.get("code")).trim(),
                    reason,
                  });
                }}
              >
                <label>
                  Código da etiqueta
                  <input
                    name="code"
                    required
                    maxLength={100}
                    autoComplete="off"
                  />
                </label>
                <Submit title="Conferir volume" busy={busy} />
              </form>
            )}
            {writable && ["QUEUED", "READY"].includes(visit.state) && (
              <details>
                <summary>Retirar da fila</summary>
                <form
                  onSubmit={(e) =>
                    submit("visits/" + visit.id + "/cancel", {
                      siteId: site,
                      version: visit.version,
                      reason: why(e).reason,
                    })
                  }
                >
                  <Submit title="Cancelar agendamento" busy={busy} />
                </form>
              </details>
            )}
          </article>
        </>
      )}
      {visits.nav}
    </div>
  );
}
