import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
import { cube, type Place } from "./warehouseScene";

type Model = components["schemas"];
type Report = {
  totals: Required<Model["FlowTotals"]>;
  differences: Required<Model["Variance"]>[];
  overdue: Required<Model["Overdue"]>[];
};
type Props = { tenant: string; site: string; zone: string; places: Place[] };
const percent = (n: number) =>
  n > 0 && n < 0.0001
    ? "< 0,01%"
    : n > 0.9999 && n < 1
      ? "> 99,99%"
      : n.toLocaleString("pt-BR", {
          style: "percent",
          maximumFractionDigits: 2,
        });
function areas(places: Place[]) {
  const map = new Map<
    string,
    {
      bins: number;
      mass: bigint;
      limit: bigint;
      volume: bigint;
      capacity: bigint;
    }
  >();
  for (const b of places) {
    if (!b.maxMassG) continue;
    const z = map.get(b.area) ?? {
      bins: 0,
      mass: 0n,
      limit: 0n,
      volume: 0n,
      capacity: 0n,
    };
    z.bins++;
    z.mass += BigInt(b.usedMassG);
    z.limit += BigInt(b.maxMassG);
    z.volume += BigInt(b.usedVolumeMm3);
    z.capacity += BigInt(cube(b));
    map.set(b.area, z);
  }
  return Array.from(map, ([name, z]) => ({
    name,
    bins: z.bins,
    mass: Number(z.mass) / Number(z.limit),
    volume: Number(z.volume) / Number(z.capacity),
  })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
function PageBar({
  page,
  move,
  size,
  name,
}: {
  page: number;
  move: (n: number) => void;
  size: number;
  name: string;
}) {
  if (!page && size < 50) return null;
  return (
    <nav aria-label={name} className="wh-strip">
      <button disabled={!page} onClick={() => move(page - 1)}>
        Anterior
      </button>
      Página {page + 1}
      <button
        disabled={size < 50 || page === 10000}
        onClick={() => move(page + 1)}
      >
        Próxima
      </button>
    </nav>
  );
}
function Content({ tenant, site, zone, places }: Props) {
  const [hours, period] = useState(24),
    [diff, change] = useState(0),
    [late, move] = useState(0);
  const report = useQuery({
    queryKey: ["stock", tenant, site, "report", hours, diff, late],
    queryFn: () =>
      api<Report>(
        "warehouse/report?siteId=" +
          site +
          "&hours=" +
          hours +
          "&differencesPage=" +
          diff +
          "&overduePage=" +
          late,
        tenant,
      ),
    refetchInterval: 15000,
  });
  const stamp = (date: string) =>
    new Date(date).toLocaleString("pt-BR", { timeZone: zone });
  const totals = report.data?.totals;
  const base = totals ? totals.staged + totals.approvedShort : 0;
  const zones = areas(places);
  return (
    <div className="wh-info wh-report">
      <header>
        <h2>Fluxo de separação</h2>
        <label>
          Período
          <select
            value={hours}
            onChange={(e) => {
              period(Number(e.target.value));
              change(0);
            }}
          >
            {[1, 8, 24, 168, 744].map((h) => (
              <option key={h} value={h}>
                Últimas {h} h
              </option>
            ))}
          </select>
        </label>
      </header>
      {report.isError ? (
        <p role="alert">{report.error.message}</p>
      ) : !totals || !report.data ? (
        <p>Calculando indicadores…</p>
      ) : (
        <>
          <dl>
            {[
              [
                "Acurácia",
                base ? percent(totals.staged / base) : "Sem amostra",
              ],
              [
                "Coletas por hora",
                (totals.staged / hours).toLocaleString("pt-BR", {
                  maximumFractionDigits: 3,
                }),
              ],
              ["Coletas completas", totals.staged],
              ["Faltas aprovadas", totals.approvedShort],
              ["Volumes fechados", totals.packages],
              ["QR conferidos", totals.checks],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p>
            Até {stamp(totals.asOf)} · {zone}. Coletas completas sobre completas
            e faltas aprovadas. Horas corridas. Contagens pendentes (
            {totals.pending}) e invalidadas ({totals.stale}) ficam fora da
            acurácia.
          </p>
          <h2>Ocupação atual por zona</h2>
          {!zones.length ? (
            <p>Sem posições de armazenagem.</p>
          ) : (
            <div className="wh-table">
              <table aria-label="Ocupação por zona">
                <thead>
                  <tr>
                    <th>Zona</th>
                    <th>Posições</th>
                    <th>Massa</th>
                    <th>Volume</th>
                  </tr>
                </thead>
                <tbody>
                  {zones.map((z) => (
                    <tr key={z.name}>
                      <th scope="row">{z.name}</th>
                      <td>{z.bins}</td>
                      {(["mass", "volume"] as const).map((k) => (
                        <td key={k}>
                          <meter
                            min={0}
                            max={1}
                            low={0.75}
                            high={0.9}
                            optimum={0}
                            value={z[k]}
                            aria-label={
                              (k === "mass" ? "Massa" : "Volume") +
                              " em " +
                              z.name
                            }
                          />{" "}
                          {percent(z[k])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h2>Tarefas em atraso agora</h2>
          {!report.data.overdue.length ? (
            <p>Sem atrasos nesta página.</p>
          ) : (
            <div className="wh-table">
              <table aria-label="Tarefas em atraso">
                <thead>
                  <tr>
                    <th>Operação</th>
                    <th>Endereço</th>
                    <th>Prazo local</th>
                    <th>Referência</th>
                  </tr>
                </thead>
                <tbody>
                  {report.data.overdue.map((o) => (
                    <tr key={o.id}>
                      <td>{o.kind === "PICK" ? "Separação" : "Doca"}</td>
                      <td>{o.location}</td>
                      <td>{stamp(o.dueAt)}</td>
                      <td>{o.id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <PageBar
            name="Atrasos"
            page={late}
            move={move}
            size={report.data.overdue.length}
          />
          <h2>Divergências abertas no período</h2>
          {!report.data.differences.length ? (
            <p>Sem divergências nesta página.</p>
          ) : (
            <div className="wh-table">
              <table aria-label="Divergências de separação">
                <thead>
                  <tr>
                    <th>Abertura</th>
                    <th>SKU · lote</th>
                    <th>Origem</th>
                    <th>Encontrado / pedido</th>
                    <th>Contagem / saldo</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {report.data.differences.map((v) => (
                    <tr key={v.taskId + v.openedAt}>
                      <td>{stamp(v.openedAt)}</td>
                      <td>
                        {v.sku} · {v.lot}
                      </td>
                      <td>{v.location}</td>
                      <td>
                        {v.found} / {v.requested}
                      </td>
                      <td>
                        {v.counted} / {v.expected}
                      </td>
                      <td>
                        {v.state === "STALE"
                          ? "Invalidada"
                          : v.state === "RECONCILED"
                            ? "Reconciliada"
                            : "Pendente"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <PageBar
            name="Divergências"
            page={diff}
            move={change}
            size={report.data.differences.length}
          />
        </>
      )}
    </div>
  );
}
export function WarehouseReport(props: Props) {
  const [open, show] = useState(false);
  return (
    <section className="wh-tasks">
      <details onToggle={(e) => show(e.currentTarget.open)}>
        <summary>Indicadores do armazém</summary>
        {open && <Content key={props.site} {...props} />}
      </details>
    </section>
  );
}
