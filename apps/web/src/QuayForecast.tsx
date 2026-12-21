import { useMutation } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";

type Impact = Required<components["schemas"]["QuayImpact"]>;
const outcome: Record<Impact["outcome"], string> = {
  WITHIN_WINDOW: "Dentro da janela",
  MISSED_CALL: "Escala perdida",
  GATE_RISK: "Risco na entrada",
  NO_MANIFEST: "Sem trecho marítimo confirmado",
};

export default function QuayForecast({
  tenant,
  site,
  zone,
  calls,
}: {
  tenant: string;
  site: string;
  zone: string;
  calls: { id: string; code: string }[];
}) {
  const date = new Intl.DateTimeFormat("pt-BR", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "medium",
  });
  const when = (value?: string) => (value ? date.format(new Date(value)) : "—");
  const forecast = useMutation({
    mutationFn: async (form: FormData) => {
      const call = String(form.get("call"));
      const seconds = Number(form.get("delay"));
      return api<Impact[]>(
        "port/forecast?siteId=" +
          site +
          "&callId=" +
          call +
          "&delayS=" +
          seconds,
        tenant,
      );
    },
  });
  return (
    <section aria-label="Simulação de atraso de berço">
      <header>
        <div>
          <h3>Simular atraso de berço</h3>
          <p>
            A simulação mantém a ordem e a duração dos serviços. O horário
            aprovado permanece intacto.
          </p>
        </div>
      </header>
      <form
        onChange={() => forecast.reset()}
        onSubmit={(e) => {
          e.preventDefault();
          forecast.mutate(new FormData(e.currentTarget));
        }}
      >
        <fieldset disabled={forecast.isPending}>
          <label>
            Escala afetada
            <select name="call" required>
              {calls.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </select>
          </label>
          <label>
            Atraso em segundos
            <input
              name="delay"
              type="number"
              required
              min={0}
              max={604800}
              defaultValue={300}
            />
          </label>
          <button>Simular atraso</button>
        </fieldset>
      </form>
      {forecast.isPending && <p role="status">Calculando impacto…</p>}
      {forecast.error && <p role="alert">{forecast.error.message}</p>}
      {forecast.data && (
        <>
          <p>
            Horários em {zone}. Uma escala perdida exige replanejamento. Os
            horários seguintes mostram o efeito de manter a sequência original.
          </p>
          <div
            className="port-scroll"
            tabIndex={0}
            role="region"
            aria-label="Impacto por escala"
          >
            <table aria-label="Previsão de atraso">
              <thead>
                <tr>
                  {[
                    "Escala",
                    "Atraso",
                    "Fim aprovado",
                    "Fim simulado",
                    "Chegada original",
                    "Chegada simulada",
                    "Situação",
                  ].map((s) => (
                    <th key={s} scope="col">
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {forecast.data.map((r) => (
                  <tr key={r.callId}>
                    <td>{r.code}</td>
                    <td>+{r.delayS} s</td>
                    <td>{when(r.plannedEnd)}</td>
                    <td>{when(r.endAt)}</td>
                    <td>{when(r.plannedEta)}</td>
                    <td>{when(r.forecastEta)}</td>
                    <td>{outcome[r.outcome]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            A previsão de chegada soma a duração marítima ao fim do serviço.
            Exige todas as reservas na mesma rota, capacidade suficiente e
            janelas de entrada encerradas até o início do serviço. Sem
            confirmação de embarque.
          </p>
        </>
      )}
    </section>
  );
}
