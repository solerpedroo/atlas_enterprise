import { WarehouseReport } from "./WarehouseReport";
import { Docks } from "./Docks";
import { Packing } from "./Packing";
import { Picking, type PickRoute } from "./Picking";
import { Putaway } from "./Putaway";
import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, Plus, PenLine } from "lucide-react";
import type { Membership } from "./Jobs";
import type { components } from "./schema";
import { api } from "./session";
import { useStockStream } from "./useStockStream";
import { WarehouseEditor, kinds, climates } from "./WarehouseEditor";
import "./warehouse.css";

type Model = components["schemas"];
import { cube, load, warehouseScene, type Place } from "./warehouseScene";
const WarehouseTwin = lazy(() => import("./WarehouseTwin"));
const fmt = (value: number) =>
  value.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
const kg = (g: number) => fmt(g / 1000) + " kg";
function tint(b: Place) {
  if (b.kind === "AISLE") return "aisle";
  if (b.kind === "DOCK") return "dock";
  const ratio = load(b);
  return ratio >= 0.9
    ? "full"
    : ratio >= 0.75
      ? "wh-high"
      : ratio >= 0.5
        ? "wh-mid"
        : b.lots
          ? "used"
          : "wh-vacant";
}
function Inspector({
  tenant,
  site,
  b,
  edit,
}: {
  tenant: string;
  site: string;
  b: Place;
  edit?: () => void;
}) {
  const [page, move] = useState(0);
  const lots = useQuery({
    queryKey: ["stock", tenant, site, "place", b.id, page],
    queryFn: () =>
      api<Required<Model["StoredLot"]>[]>(
        "warehouse/places/" + b.id + "?siteId=" + site + "&page=" + page,
        tenant,
      ),
    enabled: !!b.maxMassG,
  });
  return (
    <section data-testid="warehouse-inspector">
      <header>
        <div>
          <p className="eyebrow">
            {kinds[b.kind]} · Zona {b.area}
          </p>
          <h2>{b.code}</h2>
        </div>
        {edit && (
          <button disabled={!!b.lots} onClick={edit}>
            <PenLine />
            Editar endereço
          </button>
        )}
      </header>
      <div className="wh-info">
        <dl>
          <dt>Dimensões X × Z × Y (mm)</dt>
          <dd>
            {b.widthMm} × {b.depthMm} × {b.heightMm}
          </dd>
          <dt>Origem X / Z / Y (mm)</dt>
          <dd>
            {b.xMm} / {b.zMm} / {b.yMm}
          </dd>
          {b.rack && (
            <>
              <dt>Rack · Nível</dt>
              <dd>
                {b.rack} · {b.tier}
              </dd>
            </>
          )}
          {b.maxMassG && (
            <>
              <dt>Massa</dt>
              <dd>
                {kg(b.usedMassG)} / {kg(b.maxMassG)}
              </dd>
              <dt>Volume (L)</dt>
              <dd>
                {fmt(b.usedVolumeMm3 / 1e6)} / {fmt(cube(b) / 1e6)}
              </dd>
              <dt>Condições</dt>
              <dd>
                {climates[b.temperature ?? ""]} ·{" "}
                {b.allowedSku ?? "SKU compatível"}
              </dd>
            </>
          )}
        </dl>
        {b.maxMassG && (
          <>
            <h2>Lotes armazenados · {b.lots}</h2>
            {lots.isError ? (
              <p role="alert">{lots.error.message}</p>
            ) : lots.isPending ? (
              <p>Consultando lotes…</p>
            ) : !lots.data.length ? (
              <p>Sem lotes nesta página.</p>
            ) : (
              lots.data.map((l) => (
                <article key={l.stockId}>
                  <strong>
                    {l.sku} · {l.lot}
                  </strong>
                  <p>
                    {l.physical} físicos · {l.reserved} reservados · {l.blocked}{" "}
                    bloqueados
                  </p>
                  <small>
                    {l.expiresOn ? "Validade " + l.expiresOn : "Sem validade"} ·{" "}
                    {kg(l.massG)}
                  </small>
                  <details>
                    <summary>Rastreabilidade</summary>Estoque {l.stockId}
                    <br />
                    Lote {l.lotId}
                  </details>
                </article>
              ))
            )}
            {(page > 0 || b.lots > 50) && (
              <div className="flex gap-2">
                <button disabled={!page} onClick={() => move(page - 1)}>
                  Anterior
                </button>
                <button
                  disabled={(page + 1) * 50 >= b.lots}
                  onClick={() => move(page + 1)}
                >
                  Próxima
                </button>
              </div>
            )}
            {!!b.lots && (
              <p>Para editar o endereço, transfira antes todo o estoque.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
export default function Warehouse({
  member,
  site,
}: {
  member: Membership;
  site: Required<Model["Site"]>;
}) {
  const tenant = member.tenantId;
  const status = useStockStream(tenant, site.id);
  const [selected, select] = useState("");
  const [route, trace] = useState<PickRoute>();
  const [sku, search] = useState("");
  const [level, change] = useState(1);
  const [editor, edit] = useState<"floor" | "new" | "edit">();
  const [mode, display] = useState<"map" | "table" | "3d">("map");
  const table = mode === "table";
  const layout = useQuery({
    queryKey: ["stock", tenant, site.id, "warehouse", sku],
    queryFn: () =>
      api<unknown>(
        "warehouse/layout?siteId=" +
          site.id +
          "&sku=" +
          encodeURIComponent(sku.trim()),
        tenant,
      ).then((raw) => warehouseScene(raw, site.id)),
    refetchInterval: 15000,
    placeholderData: (previous) => previous,
  });
  if (layout.isError || status === "Acesso interrompido")
    return <p role="alert">{layout.error?.message ?? status}</p>;
  if (!layout.data) return <p>Conferindo ocupação…</p>;
  const { floor, places } = layout.data;

  const writable = site.active && ["ADMIN", "WAREHOUSE"].includes(member.role);
  const levels = [
    ...new Set(places.filter((b) => b.kind === "BIN").map((b) => b.tier!)),
  ].sort((a, b) => a - b);
  const shown = route && route.revision === floor?.revision ? route : undefined;
  const currentLevel = levels.includes(level) ? level : (levels[0] ?? 1);
  const visible = places.filter((b) => !b.tier || b.tier === currentLevel);
  const active =
    visible.find((b) => b.id === selected) ??
    visible
      .filter((b) => b.kind === "BIN")
      .sort((a, b) => a.zMm - b.zMm || a.xMm - b.xMm)[0] ??
    visible[0];
  const matches = places.filter((p) => p.matches);
  const storage = places.filter((p) => p.kind === "BIN");
  const filtered = sku.trim() ? matches : places;
  function choose(b: Place) {
    select(b.id);
    if (b.tier) change(b.tier);
    edit(undefined);
  }
  const font = floor ? Math.min(floor.widthMm, floor.depthMm) * 0.022 : 0;
  return (
    <div className="warehouse">
      <section>
        <header>
          <div>
            <p className="eyebrow">
              {site.code} · {status}
            </p>
            <h2>
              {floor ? (
                <>
                  {fmt(floor.widthMm / 1000)} × {fmt(floor.depthMm / 1000)} m ·
                  Pé-direito {fmt(floor.heightMm / 1000)} m
                </>
              ) : (
                "Sem planta cadastrada"
              )}
            </h2>
            {floor && <small>Revisão {floor.revision}</small>}
          </div>
          <div className="flex gap-2 flex-wrap">
            {writable && (
              <>
                <button onClick={() => edit("floor")}>
                  {floor ? "Editar planta" : "Criar planta"}
                </button>
                {floor && (
                  <button className="primary" onClick={() => edit("new")}>
                    <Plus />
                    Novo endereço
                  </button>
                )}
              </>
            )}
            <button
              aria-label="Atualizar planta"
              onClick={() => void layout.refetch()}
            >
              <RefreshCw />
            </button>
          </div>
        </header>
        {floor && (
          <div className="wh-strip">
            <span>
              <b>
                {storage.filter((p) => p.lots).length} / {storage.length}
              </b>{" "}
              posições ocupadas
            </span>
            <span>
              <b>{kg(places.reduce((v, p) => v + p.usedMassG, 0))}</b>{" "}
              armazenados
            </span>
            <span>
              <b>{places.filter((b) => b.kind === "DOCK").length}</b> docas
            </span>
            <span>Movimento {layout.data.cursor}</span>
          </div>
        )}
      </section>
      {floor && (
        <Putaway
          tenant={tenant}
          site={site.id}
          writable={writable}
          inspect={(id) => {
            const b = places.find((p) => p.id === id);
            if (b) choose(b);
          }}
        />
      )}
      {floor && (
        <Picking
          role={member.role}
          tenant={tenant}
          site={site.id}
          revision={floor.revision}
          stages={places.filter((p) => p.kind === "STAGING")}
          writable={writable}
          display={(r) => {
            trace(r);
            if (r) display("map");
          }}
        />
      )}
      {floor && <Packing tenant={tenant} site={site.id} writable={writable} />}
      {floor && (
        <Docks
          tenant={tenant}
          site={site.id}
          writable={writable}
          zone={site.zone}
          docks={places.filter((p) => p.kind === "DOCK")}
        />
      )}
      {floor && (
        <WarehouseReport
          tenant={tenant}
          site={site.id}
          zone={site.zone}
          places={places}
        />
      )}
      {shown && (
        <section>
          <header>
            <h2>
              Trajeto proposto {shown.number} · {shown.distanceMm / 1000} m ·{" "}
              {shown.job.slice(0, 8)}
            </h2>
            <button onClick={() => trace(undefined)}>Ocultar percurso</button>
          </header>
        </section>
      )}
      {editor && writable && (
        <WarehouseEditor
          key={editor}
          tenant={tenant}
          siteId={site.id}
          floor={floor}
          place={editor === "edit" ? active : undefined}
          resize={editor === "floor"}
          close={() => edit(undefined)}
          done={async (id) => {
            const fresh = await layout.refetch();
            edit(undefined);
            const b = fresh.data?.places.find((p) => p.id === id);
            if (b) choose(b);
          }}
        />
      )}
      {floor && (
        <div className="wh-split">
          <section>
            <header>
              <div className="flex gap-2">
                <button
                  aria-pressed={mode === "map"}
                  onClick={() => display("map")}
                >
                  Planta
                </button>
                <button
                  aria-pressed={mode === "3d"}
                  onClick={() => display("3d")}
                >
                  3D
                </button>
                <button aria-pressed={table} onClick={() => display("table")}>
                  Tabela
                </button>
              </div>
              {!table && levels.length > 0 && (
                <label>
                  Nível
                  <select
                    value={currentLevel}
                    onChange={(e) => {
                      change(Number(e.target.value));
                      select("");
                      edit(undefined);
                    }}
                  >
                    {levels.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Buscar SKU na planta
                <input
                  value={sku}
                  maxLength={40}
                  placeholder="Prefixo do SKU"
                  onChange={(e) => search(e.target.value)}
                />
              </label>
            </header>
            {sku.trim() && (
              <div className="wh-strip">
                <span>
                  {layout.isPlaceholderData
                    ? "Consultando…"
                    : matches.length === 1
                      ? "1 posição com o SKU"
                      : matches.length + " posições com o SKU"}
                </span>
                {matches.slice(0, 10).map((b) => (
                  <button className="link" key={b.id} onClick={() => choose(b)}>
                    {b.code}
                  </button>
                ))}
              </div>
            )}
            {mode === "3d" ? (
              <Suspense fallback={<p>Preparando armazém 3D…</p>}>
                <WarehouseTwin
                  route={shown}
                  scene={layout.data}
                  selected={active?.id ?? ""}
                  choose={choose}
                  query={sku.trim()}
                  level={currentLevel}
                />
              </Suspense>
            ) : table ? (
              <div className="wh-table">
                <table>
                  <thead>
                    <tr>
                      <th>Endereço</th>
                      <th>Zona</th>
                      <th>Tipo</th>
                      <th>Massa</th>
                      <th>Ocupação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((b) => (
                      <tr
                        key={b.id}
                        className={active?.id === b.id ? "selected" : ""}
                      >
                        <td>
                          <button className="link" onClick={() => choose(b)}>
                            {b.code}
                          </button>
                        </td>
                        <td>{b.area}</td>
                        <td>{kinds[b.kind]}</td>
                        <td>{b.maxMassG ? kg(b.usedMassG) : "—"}</td>
                        <td>{b.maxMassG ? fmt(load(b) * 100) + "%" : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <>
                <div className="wh-map">
                  <svg
                    viewBox={`0 0 ${floor.widthMm} ${floor.depthMm}`}
                    role="group"
                    aria-label="Planta em milímetros"
                  >
                    {visible.map((b) => (
                      <g
                        key={b.id}
                        transform={`translate(${b.xMm} ${b.zMm})`}
                        role="button"
                        tabIndex={0}
                        aria-label={"Inspecionar " + b.code}
                        aria-pressed={active?.id === b.id}
                        onClick={() => choose(b)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            choose(b);
                          }
                        }}
                        className={
                          tint(b) + (sku.trim() && !b.matches ? " muted" : "")
                        }
                      >
                        <title>
                          {b.code} · {kinds[b.kind]} · {b.lots} lotes
                        </title>
                        <rect
                          x={0}
                          y={0}
                          width={b.widthMm}
                          height={b.depthMm}
                          strokeWidth={font * 0.16}
                        />
                        <text
                          x={b.widthMm / 2}
                          y={b.depthMm / 2}
                          fontSize={Math.min(
                            font,
                            b.widthMm / (b.code.length * 0.78),
                            b.depthMm * 0.48,
                          )}
                          dominantBaseline="middle"
                          textAnchor="middle"
                        >
                          {b.code}
                        </text>
                      </g>
                    ))}
                    {shown && (
                      <polyline
                        data-testid="pick-path"
                        pointerEvents="none"
                        fill="none"
                        stroke="#ffbf4b"
                        strokeWidth={font * 0.42}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={shown.points
                          .map((p) => p.x + "," + p.z)
                          .join(" ")}
                      />
                    )}
                  </svg>
                </div>
                <div className="wh-strip">
                  {[
                    ["wh-vacant", "Livre"],
                    ["used", "Em uso < 50%"],
                    ["wh-mid", "50 a < 75%"],
                    ["wh-high", "75 a < 90%"],
                    ["full", "≥ 90%"],
                    ["aisle", "Corredor"],
                    ["dock", "Doca"],
                  ].map(([k, label]) => (
                    <span key={k}>
                      <i className={k} />
                      {label}
                    </span>
                  ))}
                </div>
              </>
            )}
            <p>
              Ocupação pelo maior percentual entre massa e volume. O recebimento
              inicial em MAIN fica fora da planta.
            </p>
          </section>
          {active && (
            <Inspector
              key={active.id}
              tenant={tenant}
              site={site.id}
              b={active}
              edit={writable ? () => edit("edit") : undefined}
            />
          )}
        </div>
      )}
    </div>
  );
}
