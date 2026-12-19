import RouteIndicators from "./RouteIndicators";
import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api } from "./session";
import { money, perDelivery, kilometers, share } from "./transportMetrics";
import type { components } from "./schema";
import "./indicators.css";

type M = components["schemas"];
type Report = {
  [P in keyof M["TransportIndicators"]]-?: Required<
    NonNullable<M["TransportIndicators"][P]>
  >;
};
function Metric({
  name,
  value,
  note,
  warning = false,
}: {
  name: string;
  value: string | number;
  note: string;
  warning?: boolean;
}) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className={warning ? "attention" : undefined}>{value}</dd>
      <dd>{note}</dd>
    </div>
  );
}
const localDay = (date: string) => date.split("-").reverse().join("/");
const count = (n: number, singular: string, plural: string) =>
  n + " " + (n === 1 ? singular : plural);
function Metrics({ period, journeys: j, service: s }: Report) {
  return (
    <>
      <p>
        De {localDay(period.firstDay)} até{" "}
        {new Date(period.asOf).toLocaleString("pt-BR", {
          timeZone: period.zone,
        })}{" "}
        · {period.zone}
      </p>
      <h3>Viagens concluídas</h3>
      <dl>
        <Metric
          name="Distância total"
          value={kilometers(j.meters)}
          note={
            count(j.journeys, "viagem", "viagens") +
            " · " +
            count(j.deliveries, "entrega", "entregas")
          }
        />
        <Metric
          name="Retorno vazio"
          value={kilometers(j.emptyMeters)}
          note={share(j.emptyMeters, j.meters) + " da distância"}
        />
        <Metric
          name="Ocupação em peso"
          value={share(j.grossG, j.payloadG)}
          note={(j.grossG / 1000).toLocaleString("pt-BR") + " kg embarcados"}
        />
        <Metric
          name="Ocupação em volume"
          value={share(j.volumeMm3, j.capacityMm3)}
          note={(j.volumeMm3 / 1e6).toLocaleString("pt-BR") + " L embarcados"}
        />
        <Metric
          name="Custo por entrega"
          value={perDelivery(j.amountCents, j.reportedDeliveries)}
          note={
            count(j.reportedDeliveries, "entrega", "entregas") + " com despesas"
          }
        />
        <Metric
          name="Despesas lançadas"
          value={j.documents ? money(j.amountCents) : "N/A"}
          note={
            j.reportedJourneys +
            " de " +
            count(j.journeys, "viagem", "viagens") +
            " com lançamento"
          }
        />
        <Metric
          name="Entregas em atraso"
          value={j.late}
          note="Após a janela da parada"
          warning={j.late > 0}
        />
        <Metric
          name="Tentativas sem sucesso"
          value={s.failures}
          note="Inclui viagens em andamento"
          warning={s.failures > 0}
        />
      </dl>
      <h3>Atendimento e frota</h3>
      <dl>
        <Metric
          name="OTIF doméstico"
          value={share(s.onTime, s.due)}
          note={
            s.onTime + " de " + count(s.due, "pedido", "pedidos") + " no prazo"
          }
        />
        <Metric
          name="Pedidos vencidos"
          value={s.overdue}
          note={s.partial + " com entrega parcial"}
          warning={s.overdue > 0}
        />
        <Metric
          name="Disponibilidade atual"
          value={share(s.available, s.vehicles)}
          note={
            s.available +
            " de " +
            count(s.vehicles, "veículo livre", "veículos livres")
          }
        />
      </dl>
      <details>
        <summary>Como os indicadores são calculados</summary>
        <p>
          A distância segue os trechos do grafo percorridos entre marcos de
          execução. A ocupação compara a soma das cargas na partida à capacidade
          total dos veículos nessas viagens. Entregas parciais contam uma vez ao
          concluir a parada.
        </p>
        <p>
          O custo divide as despesas registradas pelas entregas das viagens com
          lançamento. Novas despesas atualizam o período da viagem. N/A indica
          falta de dados para o cálculo.
        </p>
        <p>
          O OTIF considera pedidos domésticos confirmados e não cancelados com
          data prometida já encerrada no período. Só entregas completas até essa
          data entram no numerador. Os pedidos vencidos incluem pendências
          anteriores ao período.
        </p>
      </details>
    </>
  );
}

function OperationalIndicators({
  tenant,
  siteId,
  days,
  setDays,
}: {
  tenant: string;
  siteId: string;
  days: number;
  setDays: (days: number) => void;
}) {
  const report = useQuery({
    queryKey: ["performance", tenant, siteId, days],
    queryFn: () =>
      api<Report>(
        "transport/performance?siteId=" + siteId + "&days=" + days,
        tenant,
      ),
  });
  return (
    <section
      aria-label="Indicadores operacionais"
      className="transport-indicators"
    >
      <header>
        <div>
          <p className="eyebrow">Operação · Eventos do laboratório</p>
          <h2>Desempenho do transporte</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Período dos indicadores"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {[7, 30, 90].map((n) => (
              <option key={n} value={n}>
                Últimos {n} dias
              </option>
            ))}
          </select>
          <button
            disabled={report.isFetching}
            onClick={() => void report.refetch()}
          >
            <RefreshCw />
            Atualizar
          </button>
        </div>
      </header>
      {report.error ? (
        <p role="alert">{report.error.message}</p>
      ) : report.isPending ? (
        <p role="status">Conferindo as viagens…</p>
      ) : (
        <Metrics {...report.data} />
      )}
    </section>
  );
}

const views = ["Operação", "Simulações"] as const;
export default function TransportIndicators(props: {
  tenant: string;
  siteId: string;
  zone: string;
}) {
  const [active, select] = useState(0);
  const [days, setDays] = useState(7);
  const id = useId();
  return (
    <div className="indicator-views">
      <div role="tablist" aria-label="Fonte dos indicadores">
        {views.map((name, i) => (
          <button
            key={name}
            role="tab"
            id={id + "-tab-" + i}
            aria-controls={id + "-panel-" + i}
            aria-selected={active === i}
            tabIndex={active === i ? 0 : -1}
            onClick={() => select(i)}
            onKeyDown={(e) => {
              const target = {
                Home: 0,
                End: 1,
                ArrowLeft: 1 - i,
                ArrowRight: 1 - i,
              }[e.key];
              if (target === undefined) return;
              e.preventDefault();
              select(target);
              document.getElementById(id + "-tab-" + target)?.focus();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {views.map((name, i) => (
        <div
          key={name}
          role="tabpanel"
          id={id + "-panel-" + i}
          aria-labelledby={id + "-tab-" + i}
          hidden={active !== i}
        >
          {active === i &&
            (i === 0 ? (
              <OperationalIndicators {...props} days={days} setDays={setDays} />
            ) : (
              <RouteIndicators {...props} />
            ))}
        </div>
      ))}
    </div>
  );
}
