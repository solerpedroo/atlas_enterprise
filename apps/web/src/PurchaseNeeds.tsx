import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";

type Model = components["schemas"];
type Need = Required<Model["Need"]>;
type Offer = Required<Model["Offer"]>;
type Submit = (c: { path: string; body: Model["FromNeed"] }) => void;
const display = (day: string) => day.split("-").reverse().join("/");
const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

function Sourcing({
  need,
  tenant,
  busy,
  submit,
}: {
  need: Need;
  tenant: string;
  busy: boolean;
  submit: Submit;
}) {
  const [choice, setChoice] = useState("");
  const options = useQuery({
    queryKey: ["purchases", tenant, "need-offers", need.productId],
    queryFn: async () => {
      const all: Offer[] = [];
      for (let page = 0; ; page++) {
        const batch = await api<Offer[]>(
          "offers?productId=" + need.productId + "&page=" + page,
          tenant,
        );
        all.push(...batch);
        if (batch.length < 50) return all;
      }
    },
  });
  if (options.isPending) return <p>Consultando fornecedores…</p>;
  if (options.isError) return <p role="alert">{options.error.message}</p>;
  const offer = options.data.find((o) => o.id === choice);
  const compatible = (o: Offer) =>
    need.quantity >= o.minimum &&
    need.quantity % o.multiple === 0 &&
    need.quantity <= o.dailyLimit;
  return (
    <section className="mt-5">
      <header>
        <div>
          <p className="eyebrow">Solicitação · {need.sku}</p>
          <h2>
            {need.quantity} {need.uom} para {need.destination}
          </h2>
        </div>
        <p>Necessário até {display(need.dueOn)}</p>
      </header>
      {options.data.some(compatible) ? (
        <>
          <form
            className="edit"
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              submit({
                path: "purchases/from-need",
                body: {
                  needId: need.id,
                  offerId: choice,
                  dueOn: String(fields.get("due")),
                  reason: String(fields.get("reason")).trim(),
                },
              });
            }}
          >
            <label>
              Oferta de compra
              <select
                required
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
              >
                <option value="">Selecione uma oferta</option>
                {options.data.map((o) => (
                  <option key={o.id} value={o.id} disabled={!compatible(o)}>
                    {o.supplier} · {money.format(o.unitCents / 100)} ·{" "}
                    {o.leadDays} {o.leadDays === 1 ? "dia" : "dias"}
                    {!compatible(o) ? " · lote incompatível" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Data de recebimento
              <input
                type="date"
                name="due"
                required
                max={need.dueOn}
                defaultValue={need.dueOn}
              />
            </label>
            <label>
              Justificativa da compra
              <input required maxLength={200} name="reason" pattern=".*\S.*" />
            </label>
            <button
              className="primary"
              disabled={busy || !offer || !compatible(offer)}
            >
              Solicitar compra
            </button>
          </form>
          {offer && (
            <p>
              Valor previsto de{" "}
              {money.format((need.quantity * offer.unitCents) / 100)} · Oferta v
              {offer.revision} · Lote mínimo {offer.minimum}, múltiplo de{" "}
              {offer.multiple}. A emissão exige aprovação.
            </p>
          )}
        </>
      ) : (
        <p>
          Nenhuma oferta disponível atende à quantidade solicitada. Confira as
          cotações e os limites diários.
        </p>
      )}
    </section>
  );
}

export default function PurchaseNeeds({
  tenant,
  busy,
  submit,
}: {
  tenant: string;
  busy: boolean;
  submit: Submit;
}) {
  const [page, turn] = useState(0);
  const [id, choose] = useState("");
  const needs = useQuery({
    queryKey: ["purchases", tenant, "needs", page],
    queryFn: () => api<Need[]>("purchases/needs?page=" + page, tenant),
    staleTime: 0,
  });
  if (needs.isPending) return <p>Consultando necessidades liberadas…</p>;
  if (needs.isError) return <p role="alert">{needs.error.message}</p>;
  const current = needs.data.find((n) => n.id === id && !n.stale);
  return (
    <>
      <section>
        <header>
          <h2>Necessidades de compra</h2>
          <p>Materiais encaminhados pelo planejamento</p>
        </header>
        {!needs.data.length ? (
          <p>Nenhuma necessidade pendente nesta página.</p>
        ) : (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Fábrica</th>
                  <th>Quantidade</th>
                  <th>Necessário até</th>
                  <th>Cálculo</th>
                  <th>Oferta</th>
                </tr>
              </thead>
              <tbody>
                {needs.data.map((n) => (
                  <tr key={n.id} className={id === n.id ? "selected" : ""}>
                    <td>{n.sku}</td>
                    <td>{n.destination}</td>
                    <td>
                      {n.quantity} {n.uom}
                    </td>
                    <td>{display(n.dueOn)}</td>
                    <td className="font-mono">{n.runId.slice(0, 8)}</td>
                    <td>
                      {n.stale ? (
                        <span className="text-[var(--bad)]">Recalcular</span>
                      ) : (
                        <button
                          disabled={busy}
                          className="link"
                          aria-label={"Cotar " + n.sku + " " + n.id.slice(0, 8)}
                          onClick={() => choose(n.id)}
                        >
                          Cotar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <footer>
          <button disabled={busy || !page} onClick={() => turn(page - 1)}>
            Anterior
          </button>
          Página {page + 1}
          <button
            disabled={busy || needs.data.length < 20}
            onClick={() => turn(page + 1)}
          >
            Próxima
          </button>
        </footer>
      </section>
      {current && (
        <Sourcing key={id} need={current} {...{ tenant, busy, submit }} />
      )}
    </>
  );
}
