import type { components } from "./schema";
type Model = components["schemas"];
type Value = number | null | undefined;
const percent = (v: Value) =>
  v == null
    ? "N/A"
    : v.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const seconds = (ms: Value) =>
  ms == null
    ? "N/A"
    : (ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 }) + " s";
const issues: Record<string, string> = {
  CALENDAR_OR_TIME:
    "Verifique se a execução ocorreu nos turnos e fora das paradas. O cálculo de calendário abrange até 365 dias.",
  INVALID_RATE:
    "A duração registrada é inferior ao ciclo ideal ou o ciclo não é válido.",
  PENDING_QUALITY: "A qualidade e o OEE dependem do resultado da inspeção.",
};
export function ProductionMetrics({ data }: { data: Model["Indicators"] }) {
  const values = [
    ["Planejado", seconds(data.plannedMs)],
    ["Realizado", seconds(data.elapsedMs)],
    ["Pausas", seconds(data.pausedMs)],
    ["Tempo ativo", seconds(data.runMs)],
    ["Ciclo ideal total", seconds(data.idealMs)],
    ["Liberação até fechamento", seconds(data.leadMs)],
    ["Unidades previstas", data.plannedUnits],
    ["Aprovadas", data.accepted ?? "N/A"],
    ["Refugo", data.scrap],
    ["Utilização ponderada", percent(data.utilization)],
    ["Disponibilidade", percent(data.availability)],
    ["Desempenho", percent(data.performance)],
    ["Qualidade", percent(data.quality)],
    ["OEE", percent(data.oee)],
  ] as const;
  return (
    <div
      className="border-t border-[var(--edge)]"
      aria-label="Indicadores da ordem"
      role="region"
    >
      <header>
        <h2>Desempenho da ordem</h2>
        <small>
          {new Date(data.releasedAt!).toLocaleString("pt-BR", {
            timeZone: "UTC",
          })}{" "}
          até{" "}
          {new Date(data.closedAt!).toLocaleString("pt-BR", {
            timeZone: "UTC",
          })}{" "}
          UTC
        </small>
      </header>
      <div className="operation">
        {values.map(([name, value]) => (
          <div key={name}>
            <p>{name}</p>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {data.issue && (
        <p className="px-6 pb-3 text-sm">
          {issues[data.issue] ?? "Dados insuficientes para o cálculo."}
        </p>
      )}
      <details className="p-6 pt-2 text-sm">
        <summary className="cursor-pointer">
          Origem, perdas e utilização por máquina
        </summary>
        <div className="overflow-x-auto my-4">
          <table>
            <thead>
              <tr>
                <th>Máquina</th>
                <th>Turnos</th>
                <th>Paradas</th>
                <th>Ativo</th>
                <th>Utilização</th>
              </tr>
            </thead>
            <tbody>
              {data.machines?.map((m) => (
                <tr key={m.machine}>
                  <td>{m.machine}</td>
                  <td>{seconds(m.calendarMs)}</td>
                  <td>{seconds(m.downtimeMs)}</td>
                  <td>{seconds(m.runMs)}</td>
                  <td>{percent(m.utilization)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          O plano soma as janelas reservadas. O realizado soma os intervalos
          apontados, incluindo pausas. A utilização desta ordem divide o tempo
          ativo pelos turnos líquidos de paradas entre o primeiro início e o
          último fim. A média usa os tempos totais.
        </p>
        <p className="mt-2">
          O OEE da ordem multiplica disponibilidade (ativo sobre realizado),
          desempenho (tempos unitários da rota vezes quantidade sobre ativo) e
          qualidade (aprovadas sobre produzidas). Preparação e perda de
          velocidade reduzem o desempenho. O refugo vem do encerramento e a
          aprovação vem da inspeção.
        </p>
      </details>
    </div>
  );
}
