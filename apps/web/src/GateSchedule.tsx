import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
import type { Asset } from "./PortRegistration";

type Reservation = Omit<
  Required<components["schemas"]["GateReservation"]>,
  "position" | "arrivedAt" | "checkedAt" | "gateOutAt" | "queueNumber"
> & {
  position?: string;
  arrivedAt?: string;
  checkedAt?: string;
  gateOutAt?: string;
  queueNumber?: number;
};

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
  write = false,
}: {
  tenant: string;
  site: string;
  zone: string;
  gates: Asset[];
  write?: boolean;
}) {
  const [gate, filter] = useState("");
  const [history, archive] = useState(false);
  const [page, go] = useState(0);
  const [active, select] = useState<{
    row: Reservation;
    step: "ARRIVE" | "CHECK_IN";
  } | null>(null);
  const [notice, setNotice] = useState("");
  const last = useRef<{ body: string; key: string } | null>(null);
  const cache = useQueryClient();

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

  const observe = useMutation({
    mutationFn: async (form: FormData) => {
      if (!active) throw Error("Selecione uma reserva.");
      const data = {
        siteId: site,
        appointmentId: active.row.id,
        step: active.step,
        vehicle: String(form.get("vehicle")).trim(),
        container: String(form.get("container")).trim(),
        reason: String(form.get("reason")).trim(),
      };
      const body = JSON.stringify(data);
      if (last.current?.body !== body)
        last.current = { body, key: crypto.randomUUID() };
      return api<{ id: string }>(
        "port/gates/events",
        tenant,
        data,
        last.current.key,
      );
    },
    onSuccess: () => {
      const msg =
        active?.step === "ARRIVE"
          ? `Chegada registrada para ${active.row.container}.`
          : `Check-in concluído para ${active?.row.container}.`;
      setNotice(msg);
      select(null);
      cache.invalidateQueries({ queryKey: ["port", tenant, site] });
    },
  });

  return (
    <section aria-label="Agenda de portões">
      <header>
        <div>
          <h2>Agenda de portões</h2>
          <p>
            Horários em {zone}. A janela indica previsão; chegada e check-in
            dependem da conferência física no portão.
          </p>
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
      {notice && <p role="status">{notice}</p>}
      {observe.error && <p role="alert">{observe.error.message}</p>}
      {active && (
        <form
          className="port-form"
          aria-label={
            active.step === "ARRIVE"
              ? "Registrar chegada no portão"
              : "Confirmar check-in no portão"
          }
          onSubmit={(e) => {
            e.preventDefault();
            observe.mutate(new FormData(e.currentTarget));
          }}
        >
          <h3>
            {active.step === "ARRIVE"
              ? "Registrar chegada no portão"
              : "Confirmar check-in"}{" "}
            · {active.row.gate} faixa {active.row.channel}
          </h3>
          <fieldset disabled={observe.isPending}>
            <label>
              Código do veículo conferido
              <input
                name="vehicle"
                required
                maxLength={64}
                defaultValue={active.row.vehicle}
              />
            </label>
            <label>
              Código do contêiner conferido
              <input
                name="container"
                required
                maxLength={64}
                defaultValue={active.row.container}
              />
            </label>
            <label>
              Motivo da conferência
              <input name="reason" required maxLength={200} />
            </label>
            <div className="flex gap-2">
              <button className="primary" type="submit">
                {active.step === "ARRIVE"
                  ? "Confirmar chegada"
                  : "Confirmar check-in"}
              </button>
              <button
                type="button"
                onClick={() => {
                  select(null);
                  observe.reset();
                }}
              >
                Cancelar
              </button>
            </div>
          </fieldset>
        </form>
      )}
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
                  ...(write ? ["Ações"] : []),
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
                    {r.position === "AT_GATE" && !r.checkedAt && (
                      <small>
                        {" "}
                        · Na fila do portão (posição #{r.queueNumber})
                        {r.arrivedAt
                          ? ` · Chegada ${date.format(new Date(r.arrivedAt))}`
                          : ""}
                      </small>
                    )}
                    {r.position === "AT_GATE" && r.checkedAt && (
                      <small>
                        {" "}
                        · Check-in concluído em{" "}
                        {date.format(new Date(r.checkedAt))}
                      </small>
                    )}
                    {r.position === "IN_YARD" && (
                      <small>
                        {" "}
                        · No pátio
                        {r.gateOutAt
                          ? ` · Gate-out ${date.format(new Date(r.gateOutAt))}`
                          : ""}
                      </small>
                    )}
                  </td>
                  {write && (
                    <td>
                      {r.position === "INLAND" && (
                        <button
                          onClick={() => {
                            setNotice("");
                            observe.reset();
                            select({ row: r, step: "ARRIVE" });
                          }}
                        >
                          Registrar chegada
                        </button>
                      )}
                      {r.position === "AT_GATE" &&
                        !r.checkedAt &&
                        r.queueNumber === 1 && (
                          <button
                            className="primary"
                            onClick={() => {
                              setNotice("");
                              observe.reset();
                              select({ row: r, step: "CHECK_IN" });
                            }}
                          >
                            Fazer check-in
                          </button>
                        )}
                    </td>
                  )}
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
