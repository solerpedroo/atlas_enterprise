import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
import type { Asset } from "./PortRegistration";

type Reservation = Required<components["schemas"]["GateReservation"]>;
const labels: Record<Reservation["status"], string> = {
  PLANNED: "Agendada",
  OPEN: "Janela aberta",
  REVIEW: "Revisão necessária",
  EXPIRED: "Vencida",
  RELEASED: "Liberada",
};
const mass = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 3,
  style: "unit",
  unit: "kilogram",
});

export default function GateSchedule({
  tenant,
  site,
  zone,
  gates,
}: {
  tenant: string;
  site: string;
  zone: string;
  gates: Asset[];
}) {
  const [gate, filter] = useState("");
  const [history, archive] = useState(false);
  const [page, go] = useState(0);
  const date = new Intl.DateTimeFormat("pt-BR", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "short",
  });
  const book = useQuery({
    queryKey: ["port", tenant, site, "gates", gate, history, page],
    queryFn: () =>
      api<Reservation[]>(
        "port/gates?siteId=" +
          site +
          "&history=" +
          history +
          "&page=" +
          page +
          (gate ? "&gateId=" + gate : ""),
        tenant,
      ),
    refetchInterval: 15000,
  });
  return (
    <section aria-label="Agenda de portões">
      <header>
        <div>
          <h2>Agenda de portões</h2>
          <p>Horários em {zone}. A janela indica a previsão de chegada.</p>
        </div>
        <button onClick={() => book.refetch()} disabled={book.isFetching}>
          <RefreshCw />
          Atualizar agenda
        </button>
      </header>
      <div className="flex flex-wrap gap-3 p-4">
        <label>
          Portão de entrada
          <select
            value={gate}
            onChange={(e) => {
              filter(e.target.value);
              go(0);
            }}
          >
            <option value="">Todos os portões</option>
            {gates.map((g) => (
              <option key={g.id} value={g.id}>
                {g.code} · {g.lanes} {g.lanes === 1 ? "faixa" : "faixas"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Período da agenda
          <select
            value={history ? "past" : "active"}
            onChange={(e) => {
              archive(e.target.value === "past");
              go(0);
            }}
          >
            <option value="active">Janelas vigentes e futuras</option>
            <option value="past">Vencidas e liberadas</option>
          </select>
        </label>
      </div>
      {book.isPending ? (
        <p>Consultando janelas…</p>
      ) : book.error ? (
        <p role="alert">{book.error.message}</p>
      ) : !book.data.length ? (
        <p>Nenhuma reserva nesta página.</p>
      ) : (
        <div
          className="port-scroll"
          tabIndex={0}
          role="region"
          aria-label="Reservas de entrada"
        >
          <table aria-label="Janelas por faixa">
            <thead>
              <tr>
                {[
                  "Janela",
                  "Portão",
                  "Veículo",
                  "Contêiner",
                  "Massa bruta",
                  "Situação",
                ].map((title) => (
                  <th scope="col" key={title}>
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {book.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <time dateTime={r.startsAt}>
                      {date.format(new Date(r.startsAt))}
                    </time>{" "}
                    –{" "}
                    <time dateTime={r.endsAt}>
                      {date.format(new Date(r.endsAt))}
                    </time>
                  </td>
                  <td>
                    {r.gate} · faixa {r.channel}
                  </td>
                  <td>{r.vehicle}</td>
                  <td>{r.container}</td>
                  <td>{mass.format(r.grossG / 1000)}</td>
                  <td>
                    {labels[r.status]}
                    {r.position === "INLAND" && (
                      <small> · Em transporte terrestre</small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(page > 0 || book.data?.length === 50) && (
        <nav aria-label="Páginas da agenda" className="flex gap-2 p-4">
          <button disabled={!page} onClick={() => go(page - 1)}>
            Anterior
          </button>
          <span>Página {page + 1}</span>
          <button
            disabled={page >= 10000 || book.data?.length !== 50}
            onClick={() => go(page + 1)}
          >
            Próxima
          </button>
        </nav>
      )}
    </section>
  );
}
