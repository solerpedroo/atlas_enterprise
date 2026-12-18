import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
import { climates } from "./WarehouseEditor";

type Model = components["schemas"];
type Source = Required<Model["PackSource"]>;
type Unit = Required<Model["PackageSummary"]>;
type Detail = {
  unit: Unit;
  items: Required<Model["PackedItem"]>[];
  qr: string[];
  code?: string;
};
type Props = { tenant: string; site: string; writable: boolean };
type Line = { source: Source; quantity: number };
const path = "warehouse/packages";
const kinds = { BOX: "Caixa", PALLET: "Palete" };
const angles = { FIXED: "Fixa", UPRIGHT: "Manter em pé", FREE: "Giro livre" };
const state: Record<string, string> = {
  SEALED: "Lacrado",
  REOPENED: "Reaberto",
  VOID: "Invalidado",
  SHIPPED: "Expedido",
};
const label = (u: Unit) => (u.kind === "BOX" ? "Caixa" : "Palete");
const badge = (u: Unit) =>
  u.state === "SEALED" && !u.eligible ? "Bloqueado" : state[u.state];
const compatible = (a: Source, b: Source) =>
  a.staging === b.staging &&
  a.temperature === b.temperature &&
  (a.orderId
    ? a.orderId === b.orderId
    : !b.orderId && a.reservationId === b.reservationId);
const fmt = (n: number) => n.toLocaleString("pt-BR");
export function Packing(props: Props) {
  const [open, set] = useState(false);
  return (
    <section className="wh-tasks">
      <details onToggle={(e) => set(e.currentTarget.open)}>
        <summary>Embalagem e etiquetas</summary>
        {open && <Station {...props} />}
      </details>
    </section>
  );
}
function Pages({
  page,
  set,
  more,
}: {
  page: number;
  set: (n: number) => void;
  more: boolean;
}) {
  if (!page && !more) return null;
  return (
    <div className="flex gap-2">
      <button disabled={!page} onClick={() => set(page - 1)}>
        Página anterior
      </button>
      <button disabled={!more} onClick={() => set(page + 1)}>
        Próxima página
      </button>
    </div>
  );
}
function Station({ site, tenant, writable }: Props) {
  const [page, move] = useState(0),
    [history, browse] = useState(0),
    [selected, choose] = useState("");
  const [lines, set] = useState<Line[]>([]);
  const [fragile, protect] = useState(false);
  const [tare, weigh] = useState("");
  const base = ["stock", tenant, site, "packing"],
    query = "?siteId=" + site;
  const cache = useQueryClient();
  const rows = useQuery({
    queryKey: [...base, "sources", page],
    queryFn: () =>
      api<Source[]>(path + "/sources" + query + "&page=" + page, tenant),
    refetchInterval: 10000,
  });
  const units = useQuery({
    queryKey: [...base, "history", history],
    queryFn: () => api<Unit[]>(path + query + "&page=" + history, tenant),
    refetchInterval: 10000,
  });
  const id = selected || units.data?.[0]?.id;
  const detail = useQuery({
    queryKey: [...base, "unit", id],
    queryFn: () => api<Detail>(path + "/" + id + query, tenant),
    enabled: !!id,
    retry: false,
    refetchInterval: 10000,
  });
  const retry = useRef({ signature: "", key: "" });
  const action = useMutation({
    mutationFn: ({
      url,
      body,
    }: {
      url: string;
      body: Model["PackCommand"] | Model["ReopenPackage"];
    }) => {
      const signature = url + JSON.stringify(body);
      if (signature !== retry.current.signature)
        retry.current = { signature, key: crypto.randomUUID() };
      return api<{ id: string }>(url, tenant, body, retry.current.key);
    },
    onSuccess: ({ id }) => {
      choose(id);
      set([]);
      move(0);
      browse(0);
      protect(false);
      weigh("");
    },
    onSettled: () =>
      cache.invalidateQueries({ queryKey: ["stock", tenant, site] }),
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const field = (key: string) => Number(f.get(key));
    action.mutate({
      url: path,
      body: {
        siteId: site,
        kind: f.get("kind") as keyof typeof kinds,
        orientation: f.get("orientation") as keyof typeof angles,
        widthMm: field("widthMm"),
        depthMm: field("depthMm"),
        heightMm: field("heightMm"),
        maxGrossG: field("maxGrossG"),
        tareG: Number(tare),
        maxStackG: fragile ? 0 : field("maxStackG"),
        fragile,
        reason: String(f.get("reason")),
        items: lines.map(({ source, quantity }) => ({
          taskId: source.taskId,
          version: source.version,
          quantity,
        })),
      },
    });
  }
  const total = lines.reduce((s, l) => s + l.quantity, 0);
  const mass = lines.reduce((s, l) => s + l.source.massG * l.quantity, 0);
  const first = lines[0]?.source;
  const error = rows.error ?? units.error ?? detail.error ?? action.error;
  const data = detail.isError ? undefined : detail.data;

  return (
    <div className="wh-info wh-pack">
      <p>
        Reúna coletas do mesmo pedido e área de pré-expedição. Para reservas
        avulsas, escolha parcelas da mesma reserva.
      </p>
      {error && <p role="alert">{error.message}</p>}
      {rows.isPending ? (
        <p>Consultando itens…</p>
      ) : !rows.data?.length ? (
        <p>Sem itens para embalar nesta página.</p>
      ) : (
        <div className="wh-table">
          <table>
            <thead>
              <tr>
                <th>Pedido ou reserva</th>
                <th>Endereço · SKU · Lote</th>
                <th>Separado</th>
                <th>Embalado</th>
                <th>Por unidade</th>
                {writable && <th>Neste volume</th>}
              </tr>
            </thead>
            <tbody>
              {rows.data.map((r) => {
                const line = lines.find((l) => l.source.taskId === r.taskId);
                const limit = Math.min(10000, r.quantity - r.packed);
                return (
                  <tr key={r.taskId}>
                    <td>
                      <details>
                        <summary>
                          {(r.orderId || r.reservationId).slice(0, 8)}
                        </summary>
                        {r.orderId || r.reservationId}
                      </details>
                    </td>
                    <td>
                      {r.location} · {r.sku} · {r.lot}
                    </td>
                    <td>
                      {r.quantity} {r.uom}
                    </td>
                    <td>{r.packed}</td>
                    <td>
                      {r.widthMm} × {r.depthMm} × {r.heightMm} mm · {r.massG} g
                    </td>
                    {writable && (
                      <td>
                        <input
                          aria-label={"Embalar " + r.sku + " lote " + r.lot}
                          type="number"
                          min={0}
                          max={limit}
                          value={line?.quantity ?? ""}
                          placeholder={"Até " + limit}
                          disabled={
                            action.isPending ||
                            (!!first && !compatible(first, r))
                          }
                          onChange={(e) => {
                            const count = Number(e.target.value);
                            const rest = lines.filter(
                              (l) => l.source.taskId !== r.taskId,
                            );
                            set(
                              count > 0
                                ? [...rest, { source: r, quantity: count }]
                                : rest,
                            );
                          }}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pages page={page} set={move} more={rows.data?.length === 50} />
      {writable && !!lines.length && (
        <>
          <div className="wh-strip">
            <b>
              {lines.length} parcelas · {fmt(total)} unidades de estoque
            </b>
            <span>Conteúdo {fmt(mass)} g</span>
            <span>Bruto {fmt(mass + Number(tare))} g</span>
            <button
              onClick={() => {
                set([]);
                protect(false);
                weigh("");
              }}
            >
              Limpar volume
            </button>
          </div>
          <form onSubmit={submit} aria-label="Novo volume">
            <label>
              Embalagem
              <select name="kind">
                {Object.entries(kinds).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {(
              [
                ["widthMm", "Largura externa"],
                ["depthMm", "Profundidade externa"],
                ["heightMm", "Altura externa"],
              ] as const
            ).map(([k, v]) => (
              <label key={k}>
                {v} (mm)
                <input name={k} type="number" min={1} max={20000} required />
              </label>
            ))}
            <label>
              Tara (g)
              <input
                name="tareG"
                type="number"
                min={1}
                max={1e9}
                value={tare}
                onChange={(e) => weigh(e.target.value)}
                required
              />
            </label>
            <label>
              Limite bruto (g)
              <input
                name="maxGrossG"
                type="number"
                min={1}
                max={1e9}
                required
              />
            </label>
            <label>
              Orientação no transporte
              <select name="orientation">
                {Object.entries(angles).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="wh-check">
              <input
                type="checkbox"
                checked={fragile}
                onChange={(e) => protect(e.target.checked)}
              />
              Frágil · sem empilhamento
            </label>
            {!fragile && (
              <label>
                Carga suportada no topo (g)
                <input
                  name="maxStackG"
                  type="number"
                  required
                  min={0}
                  max={1e9}
                />
              </label>
            )}
            <label>
              Motivo da embalagem
              <input required maxLength={200} name="reason" />
            </label>
            <button
              className="primary"
              disabled={
                action.isPending ||
                total > 10000 ||
                lines.length > 100 ||
                lines.some(
                  (l) =>
                    !Number.isSafeInteger(l.quantity) ||
                    l.quantity > l.source.quantity - l.source.packed,
                )
              }
            >
              Lacrar volume
            </button>
            <p>
              Até 100 parcelas e 10.000 unidades. Itens em pé, em pilhas de
              perfil compatível. O lacre preserva o saldo reservado.
            </p>
          </form>
        </>
      )}
      <h3>Histórico de volumes</h3>
      {!!units.data?.length && (
        <label>
          Volume para consulta
          <select value={id ?? ""} onChange={(e) => choose(e.target.value)}>
            {units.data.map((u) => (
              <option key={u.id} value={u.id}>
                {label(u)} · {u.id.slice(0, 8)} · {badge(u)} · {fmt(u.grossG)} g
              </option>
            ))}
          </select>
        </label>
      )}
      <Pages
        page={history}
        set={(n) => {
          browse(n);
          choose("");
        }}
        more={units.data?.length === 20}
      />
      {data && (
        <>
          <Sticker key={data.unit.id} data={data} />
          {data.unit.eligible && (
            <button
              key={"print-" + data.unit.id}
              disabled={detail.isFetching || action.isPending}
              onClick={async (event) => {
                const button = event.currentTarget;
                const current = await detail.refetch();
                if (
                  button.isConnected &&
                  !current.isError &&
                  current.data?.unit.eligible &&
                  current.data.code === data.code
                )
                  window.print();
              }}
            >
              Imprimir etiqueta
            </button>
          )}
          {writable && data.unit.state === "SEALED" && (
            <form
              key={data.unit.id}
              onSubmit={(e) => {
                e.preventDefault();
                action.mutate({
                  url: path + "/" + data.unit.id + "/reopen",
                  body: {
                    siteId: site,
                    version: data.unit.version,
                    reason: String(new FormData(e.currentTarget).get("reason")),
                  },
                });
              }}
            >
              <p>
                A reabertura invalida a etiqueta e devolve os itens à fila de
                embalagem.
              </p>
              <label>
                Motivo da reabertura
                <input name="reason" maxLength={200} required />
              </label>
              <button disabled={action.isPending}>Reabrir volume</button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
function Sticker({ data }: { data: Detail }) {
  const { unit: u, items, code, qr } = data;
  return (
    <article className="wh-unit">
      <div className="wh-label" data-testid="package-label">
        {u.eligible && code && qr.length > 0 && (
          <svg
            role="img"
            aria-label="QR do volume"
            viewBox={"0 0 " + qr.length + " " + qr.length}
            shapeRendering="crispEdges"
          >
            <rect width="100%" height="100%" fill="white" />
            <path
              fill="black"
              d={qr
                .map((row, y) =>
                  [...row.matchAll(/1+/g)]
                    .map(
                      (m) =>
                        "M" +
                        m.index +
                        " " +
                        y +
                        "h" +
                        m[0].length +
                        "v1h-" +
                        m[0].length +
                        "Z",
                    )
                    .join(""),
                )
                .join("")}
            />
          </svg>
        )}
        <div>
          <small>ATLAS · ETIQUETA DE LABORATÓRIO</small>
          <h2>
            {label(u)} · {badge(u)} · {fmt(u.grossG)} g
          </h2>
          <p>
            {u.widthMm} × {u.depthMm} × {u.heightMm} mm ·{" "}
            {climates[u.temperature]} ·{" "}
            {angles[u.orientation as keyof typeof angles]}
          </p>
          <p>
            {u.fragile
              ? "Frágil · não empilhar"
              : "Carga superior até " + fmt(u.maxStackG) + " g"}{" "}
            · Tara {fmt(u.tareG)} g
          </p>
          <code>{code || u.id}</code>
          {u.orderId && <p>Pedido {u.orderId}</p>}
          {items.map((i) => (
            <p key={i.taskId}>
              {i.sku} · Lote {i.lot} · {i.quantity} {i.uom}
            </p>
          ))}
        </div>
      </div>
      <details>
        <summary>Rastreabilidade do volume</summary>
        {items.map((i) => (
          <p key={i.taskId}>
            Lote {i.lotId} · Estoque {i.stagedStock} · Reserva {i.reservationId}{" "}
            · Coleta {i.taskId}
          </p>
        ))}
      </details>
    </article>
  );
}
