import { useState } from "react";
import { useRouteHistory } from "./useRouteHistory";
import { routeMetrics } from "./routeMetrics";
import type { RouteScene } from "./routeScene";
import { kilometers, money, perDelivery, share } from "./transportMetrics";

type Values = ReturnType<typeof routeMetrics>;
const measures: [string, (v: Values) => string | number][] = [
  ["Entregas previstas", (v) => v.deliveries],
  ["Remessas sem rota", (v) => v.omitted],
  ["Entregas em atraso", (v) => v.late],
  ["Veículos utilizados", (v) => v.trips],
  ["Distância total", (v) => kilometers(v.meters)],
  ["Percurso vazio", (v) => kilometers(v.emptyMeters)],
  ["Ocupação em peso", (v) => share(v.grossG, v.payloadG)],
  ["Ocupação em volume", (v) => share(v.volumeMm3, v.capacityMm3)],
  ["Custo previsto", (v) => money(v.costCents)],
  ["Custo por entrega", (v) => perDelivery(v.costCents, v.deliveries)],
];

function compare({ problem, plans }: RouteScene) {
  try {
    return {
      baseline: routeMetrics(problem, plans.BASELINE),
      solver: plans.OR_TOOLS && routeMetrics(problem, plans.OR_TOOLS),
    };
  } catch {
    return {
      error:
        "Proposta inconsistente. Confira as remessas e os veículos na execução.",
    };
  }
}
function Comparison({ scene }: { scene: RouteScene }) {
  const data = compare(scene);
  if ("error" in data) return <p role="alert">{data.error}</p>;
  const { baseline, solver } = data;
  return (
    <>
      <p>
        ALG-04 v{scene.solution.version} · Semente {scene.solution.seed} ·{" "}
        {scene.problem.shipments.length}{" "}
        {scene.problem.shipments.length === 1 ? "remessa" : "remessas"} na
        entrada
      </p>
      {!solver && (
        <p role="status">
          O OR-Tools não produziu uma alternativa para esta execução.
        </p>
      )}
      <table
        aria-label="Indicadores previstos por alternativa"
        className="route-comparison"
      >
        <thead>
          <tr>
            <th scope="col">Indicador</th>
            <th scope="col">Referência</th>
            {solver && <th scope="col">OR-Tools</th>}
          </tr>
        </thead>
        <tbody>
          {measures.map(([name, format]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{format(baseline)}</td>
              {solver && <td>{format(solver)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        O custo considera as tarifas das viagens, sem penalidades. Cada remessa
        atendida conta uma vez. Atraso indica serviço concluído após a janela
        prevista. A ocupação divide a soma dos picos de cada viagem pela
        capacidade dos veículos usados. N/A indica ausência de base para o
        cálculo.
      </p>
      <p>
        OTIF, falhas de entrega e disponibilidade atual dependem de eventos
        operacionais. Consulte a aba Operação.
      </p>
    </>
  );
}

export default function RouteIndicators({
  tenant,
  siteId,
  zone,
}: {
  tenant: string;
  siteId: string;
  zone: string;
}) {
  const [page, turn] = useState(0),
    [selected, show] = useState("");
  const { history, active, detail, error } = useRouteHistory(
    tenant,
    siteId,
    page,
    selected,
  );
  return (
    <section
      aria-label="Indicadores simulados"
      className="transport-indicators"
    >
      <header>
        <div>
          <p className="eyebrow">Simulação · Sem efeito na operação</p>
          <h2>Comparação de rotas</h2>
        </div>
        {active && (
          <label>
            Execução simulada
            <select value={active.id} onChange={(e) => show(e.target.value)}>
              {history.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(r.createdAt).toLocaleString("pt-BR", {
                    timeZone: zone,
                  })}{" "}
                  · {r.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : history.isPending ? (
        <p role="status">Consultando propostas…</p>
      ) : !active ? (
        <p role="status">
          Sem propostas nesta página. Para simular uma rota, abra Rotas.
        </p>
      ) : active.state === "TIMED_OUT" ? (
        <p role="status">Tempo esgotado. Execução sem resultado.</p>
      ) : !detail.data ? (
        <p role="status">Aguardando o cálculo da rota…</p>
      ) : (
        <Comparison scene={detail.data} />
      )}
      {(page > 0 || history.data?.length === 50) && (
        <footer>
          <button onClick={() => turn(page - 1)} disabled={!page}>
            Anterior
          </button>
          {page + 1}
          <button
            onClick={() => turn(page + 1)}
            disabled={page >= 10000 || history.data?.length !== 50}
          >
            Próxima
          </button>
        </footer>
      )}
    </section>
  );
}
