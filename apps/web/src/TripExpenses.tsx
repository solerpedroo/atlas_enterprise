import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
import { money } from "./transportMetrics";

type M = components["schemas"];
type Command = Required<M["ExpenseCommand"]>;
type Props = {
  tenant: string;
  trip: Required<M["TripSummary"]>;
  write: boolean;
  zone: string;
};
const categories: Record<Command["category"], string> = {
  FREIGHT: "Frete",
  FUEL: "Combustível",
  TOLL: "Pedágio",
  PARKING: "Estacionamento",
  OTHER: "Outros",
};

export default function TripExpenses({ tenant, trip, write, zone }: Props) {
  const path = "transport/trips/" + trip.id + "/expenses";
  const [expanded, show] = useState(false);
  const [page, turn] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const retry = useRef({ body: "", key: "" });
  const cache = useQueryClient();
  const receipts = useQuery({
    queryKey: [path, tenant, page],
    enabled: expanded,
    queryFn: () =>
      api<Required<M["TripExpense"]>[]>(
        path + "?siteId=" + trip.siteId + "&page=" + page,
        tenant,
      ),
  });
  const save = useMutation({
    mutationFn: (command: Command) => {
      const body = JSON.stringify(command);
      if (body !== retry.current.body)
        retry.current = { body, key: crypto.randomUUID() };
      return api<{ id: string }>(path, tenant, command, retry.current.key);
    },
    onSuccess: () => {
      retry.current.body = "";
      turn(0);
      form.current?.reset();
    },
    onSettled: () =>
      Promise.all([
        cache.invalidateQueries({ queryKey: [path, tenant] }),
        cache.invalidateQueries({
          queryKey: ["performance", tenant, trip.siteId],
        }),
      ]),
  });
  return (
    <details onToggle={(e) => show(e.currentTarget.open)}>
      <summary>Despesas da viagem</summary>
      {write && (
        <form
          className="fleet-form"
          aria-label="Lançar despesa"
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save.mutate({
              siteId: trip.siteId,
              document: String(f.get("document")).trim(),
              amountCents: Number(f.get("amount")),
              category: f.get("category") as Command["category"],
              reason: String(f.get("reason")).trim(),
            });
          }}
        >
          <label>
            Categoria da despesa
            <select name="category">
              {Object.entries(categories).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Documento interno
            <input
              name="document"
              required
              placeholder="EXP-0001"
              maxLength={60}
              pattern="EXP-[A-Z0-9\-]{4,56}"
            />
          </label>
          <label>
            Valor em centavos (BRL)
            <input
              required
              type="number"
              name="amount"
              min={1}
              max={1000000000}
              step={1}
            />
          </label>
          <label>
            Justificativa da despesa
            <input name="reason" required maxLength={200} pattern=".*\S.*" />
          </label>
          <button className="primary" disabled={save.isPending}>
            Registrar despesa
          </button>
          <small>
            Registro permanente. Use um código único por organização.
          </small>
          {save.error && <p role="alert">{save.error.message}</p>}
        </form>
      )}
      {receipts.error ? (
        <p role="alert">{receipts.error.message}</p>
      ) : receipts.data ? (
        <>
          <div className="fleet-scroll">
            {receipts.data.length === 0 ? (
              <p>
                {page ? "Fim dos lançamentos." : "Nenhuma despesa lançada."}
              </p>
            ) : (
              <table aria-label="Despesas registradas">
                <thead>
                  <tr>
                    <th>Documento</th>
                    <th>Categoria</th>
                    <th>Valor</th>
                    <th>Lançamento · {zone}</th>
                    <th>Justificativa</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.data.map((row) => (
                    <tr key={row.id}>
                      <td>{row.document}</td>
                      <td>{categories[row.category as Command["category"]]}</td>
                      <td>{money(row.amountCents)}</td>
                      <td>
                        {new Date(row.recordedAt).toLocaleString("pt-BR", {
                          timeZone: zone,
                        })}
                      </td>
                      <td>{row.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {(page > 0 || receipts.data.length === 50) && (
            <footer>
              <button disabled={page === 0} onClick={() => turn(page - 1)}>
                Anteriores
              </button>
              Página {page + 1}
              <button
                disabled={page === 10000 || receipts.data.length < 50}
                onClick={() => turn(page + 1)}
              >
                Próximas
              </button>
            </footer>
          )}
        </>
      ) : (
        <p role="status">Consultando despesas…</p>
      )}
    </details>
  );
}
