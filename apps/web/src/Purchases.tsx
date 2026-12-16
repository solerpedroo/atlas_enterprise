import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShoppingCart,
  ListOrdered,
} from "lucide-react";
import type { components } from "./schema";
import type { Membership } from "./Jobs";
import { api } from "./session";
import PurchaseNeeds from "./PurchaseNeeds";
import Quotation from "./Quotation";
import { useLocations } from "./Network";

type Model = components["schemas"];
type Exposure = Required<Model["Exposure"]>;
type Purchase = Required<Model["Purchase"]>;
type Posting = Required<Model["Posting"]>;
type Offer = Required<Model["Offer"]>;
type Command = { path: string; body: object };
type Submit = (c: Command) => void;
const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const brl = (cents: number) => money.format(cents / 100);
const date = (iso: string) => iso.split("-").reverse().join("/");
const states: Record<string, string> = {
  DRAFT: "Aguardando aprovação",
  APPROVED: "Aprovada",
  ORDERED: "Emitida",
  PARTIAL_RECEIPT: "Recebimento parcial",
  RECEIVED: "Recebida",
  CANCELLED: "Cancelada",
};
function text(f: FormData, k: string) {
  return String(f.get(k) ?? "").trim();
}
function Reason() {
  return (
    <label>
      Motivo ou divergência
      <input required maxLength={200} name="reason" pattern=".*\S.*" />
    </label>
  );
}
function Review({
  purchase: p,
  entries,
  atRisk,
  member,
  submit,
  busy,
}: {
  purchase: Purchase;
  entries: Posting[];
  atRisk: Exposure[];
  member: Membership;
  submit: Submit;
  busy: boolean;
}) {
  const [mode, choose] = useState("");
  const locations = useLocations(member.tenantId);
  const location = locations.data?.find((s) => s.id === p.siteId)?.mainLocation;
  const pending = p.quantity - p.received;
  const editable = ["ADMIN", "BUYER"].includes(member.role);
  const path = "purchases/" + p.id + "/";
  const originals = entries
    .filter((e) => e.quantity > 0)
    .map((e) => ({
      ...e,
      left:
        e.quantity +
        entries
          .filter((r) => r.reverses === e.id)
          .reduce((n, r) => n + r.quantity, 0),
    }))
    .filter((e) => e.left > 0);
  const action = (key: string, label: string) => (
    <button
      type="button"
      disabled={busy}
      aria-pressed={mode === key}
      onClick={() => choose(mode === key ? "" : key)}
    >
      {label}
    </button>
  );
  return (
    <section className="mt-6">
      <header>
        <div>
          <p className="eyebrow">Compra · {p.id}</p>
          {p.runId && (
            <p>
              Origem MRP · {p.runId} · Necessidade {p.needId}
            </p>
          )}
          <h2>
            {p.sku} · {states[p.status]}
          </h2>
        </div>
        <p>
          {p.supplier} → {p.destination} · Prazo contratado em {date(p.dueOn)}
        </p>
      </header>
      <div className="detail grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p>Contratado · revisão {p.revision}</p>
          <strong>{brl(p.unitCents * p.quantity)}</strong>
          <p>
            {p.quantity} {p.uom} × {brl(p.unitCents)}
          </p>
        </div>
        <div>
          <p>Recebido</p>
          <strong>
            {p.received} {p.uom}
          </strong>
          <p>
            {p.status === "CANCELLED"
              ? "Compra cancelada"
              : pending + " em aberto"}
          </p>
        </div>
        <div>
          <p>Devolvido</p>
          <strong>
            {p.returned} {p.uom}
          </strong>
          <p>Sem reabrir a compra</p>
        </div>
        <div>
          <p>Custo realizado líquido</p>
          <strong>{brl(p.totalCents)}</strong>
          <p>Recebimentos menos devoluções</p>
        </div>
      </div>
      {p.incidentId && (
        <div className="px-6 pb-5">
          <h2 className={p.delayed ? "text-[var(--bad)]" : ""}>
            {p.delayed ? "Atraso de fornecedor" : "Atraso encerrado"} ·{" "}
            {p.incidentId.slice(0, 8)}
          </h2>
          <p>
            {p.delayReason} ·{" "}
            {p.expectedOn
              ? "Previsão revisada para " + date(p.expectedOn)
              : "Sem nova data confirmada"}
          </p>
          {p.delayed && (
            <p>
              Atenção aos pedidos com falta do mesmo SKU nesta unidade. A lista
              mostra até 100 pedidos do seu escopo e não vincula automaticamente
              o material.
            </p>
          )}
          {atRisk.map((o) => (
            <p key={o.orderId}>
              Pedido {o.orderId} · {o.backorder} pendentes até{" "}
              {date(o.promisedOn)}
            </p>
          ))}
        </div>
      )}
      {editable && (
        <div className="px-6 pb-5 flex flex-wrap gap-2">
          {p.status === "DRAFT" &&
            member.role === "ADMIN" &&
            action("approve", "Aprovar solicitação")}
          {p.status === "APPROVED" && action("order", "Emitir compra")}
          {["ORDERED", "PARTIAL_RECEIPT"].includes(p.status) &&
            action("receipts", "Receber material")}
          {["ORDERED", "PARTIAL_RECEIPT"].includes(p.status) &&
            action("delays", "Informar atraso")}
          {!!originals.length && action("returns", "Devolver ao fornecedor")}
          {["DRAFT", "APPROVED", "ORDERED"].includes(p.status) &&
            action("cancel", "Cancelar compra")}
        </div>
      )}
      {mode && (
        <form
          key={mode}
          className="edit"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const decision = {
              version: p.version,
              reason: text(f, "reason"),
            } satisfies Model["Decision"];
            const note = {
              ...decision,
              document: text(f, "document"),
              quantity: Number(f.get("quantity")),
            };
            let body: object = decision;
            if (mode === "delays")
              body = {
                ...decision,
                expectedOn: text(f, "expectedOn"),
              } satisfies Model["Delay"];
            else if (mode === "receipts") {
              if (!location) return;
              const expiresOn = text(f, "expiresOn");
              body = {
                ...note,
                locationId: location,
                lot: text(f, "lot"),
                ...(expiresOn ? { expiresOn } : {}),
              } satisfies Model["DeliveryNote"];
            } else if (mode === "returns")
              body = {
                ...note,
                entryId: text(f, "entryId"),
                quarantined: f.get("source") === "blocked",
              } satisfies Model["DebitNote"];
            submit({ path: path + mode, body });
          }}
        >
          {mode === "receipts" && (
            <>
              <p>
                A entrada fica bloqueada até a inspeção em Estoque. Informe
                qualquer divergência no motivo.
              </p>
              <label>
                Lote
                <input
                  required
                  name="lot"
                  pattern="[A-Z0-9_\-]+"
                  maxLength={64}
                />
              </label>
              <label>
                Validade
                <input type="date" name="expiresOn" />
              </label>
              {locations.isError && (
                <p role="alert">{locations.error.message}</p>
              )}
            </>
          )}
          {mode === "returns" && (
            <>
              <label>
                Documento de origem
                <select name="entryId">
                  {originals.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.document} · {r.lot} · até {r.left}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Saldo de origem
                <select name="source">
                  <option value="blocked">Bloqueado</option>
                  <option value="free">Liberado sem reserva</option>
                </select>
              </label>
            </>
          )}
          {["receipts", "returns"].includes(mode) && (
            <>
              <label>
                Documento
                <input
                  required
                  name="document"
                  maxLength={64}
                  pattern="[A-Z0-9_\-]+"
                />
              </label>
              <label>
                Quantidade
                <input
                  name="quantity"
                  required
                  type="number"
                  min={1}
                  max={mode === "receipts" ? pending : p.received - p.returned}
                />
              </label>
            </>
          )}
          {mode === "delays" && (
            <label>
              Nova previsão de chegada
              <input
                required
                name="expectedOn"
                type="date"
                min={p.expectedOn ?? p.dueOn}
              />
            </label>
          )}
          <Reason />
          <button
            className="primary"
            disabled={busy || (mode === "receipts" && !location)}
          >
            {
              (
                {
                  delays: "Registrar atraso",
                  approve: "Confirmar aprovação",
                  order: "Confirmar emissão",
                  cancel: "Confirmar cancelamento",
                  receipts: "Registrar entrada",
                  returns: "Registrar devolução",
                } as Record<string, string>
              )[mode]
            }
          </button>
        </form>
      )}
      {!!entries.length && (
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                {[
                  "Documento",
                  "Lote",
                  "Validade",
                  "Quantidade",
                  "Custo",
                  "Motivo ou divergência",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>
                    {e.document}
                    <small className="block">
                      {new Date(e.createdAt).toLocaleString("pt-BR")}
                    </small>
                  </td>
                  <td>{e.lot}</td>
                  <td>{e.expiresOn ? date(e.expiresOn) : "—"}</td>
                  <td>{e.quantity}</td>
                  <td>{brl(e.amountCents)}</td>
                  <td className="break-words">
                    {e.reason}
                    {e.reverses && (
                      <small className="block">
                        Ref.{" "}
                        {entries.find((x) => x.id === e.reverses)?.document}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
function Ranking({
  member,
  submit,
  busy,
}: {
  member: Membership;
  submit: Submit;
  busy: boolean;
}) {
  const tenant = member.tenantId;
  const [weights, adjust] = useState("price=50&lead=30&quality=20");
  const [selection, select] = useState("");
  const [quote, editQuote] = useState<Offer | "new">();
  const sites = useLocations(tenant);
  const offers = useQuery({
    queryKey: ["purchases", tenant, "offers", weights],
    queryFn: async () => {
      const rows: Offer[] = [];
      for (let i = 0; ; i++) {
        const batch = await api<Offer[]>(
          "offers?" + weights + "&page=" + i,
          tenant,
        );
        rows.push(...batch);
        if (batch.length < 50) return rows;
      }
    },
  });
  const chosen = offers.data?.find((o) => o.id === selection);
  if (quote)
    return (
      <Quotation
        member={member}
        initial={quote === "new" ? undefined : quote}
        close={() => {
          editQuote(undefined);
          select("");
        }}
      />
    );
  return (
    <>
      <form
        className="edit"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          adjust(
            new URLSearchParams({
              price: text(f, "price"),
              lead: text(f, "lead"),
              quality: text(f, "quality"),
            }).toString(),
          );
        }}
      >
        {(
          [
            ["price", "Peso do preço", 50],
            ["lead", "Peso do prazo", 30],
            ["quality", "Peso do OTIF", 20],
          ] as const
        ).map(([id, label, n]) => (
          <label key={id}>
            {label}
            <input
              required
              type="number"
              min={0}
              max={100}
              name={id}
              defaultValue={n}
            />
          </label>
        ))}
        <button>
          <ListOrdered />
          Recalcular ranking
        </button>
      </form>
      {member.role !== "AUDITOR" && (
        <button
          className="mb-4"
          disabled={busy}
          onClick={() => editQuote("new")}
        >
          Nova cotação
        </button>
      )}
      <p className="mb-5">
        Comparação por produto. O OTIF só entra na nota quando cada fornecedor
        tem ao menos três compras vencidas. Sem histórico suficiente, a nota
        considera preço e prazo.
      </p>
      {offers.isError || sites.isError ? (
        <p role="alert">{offers.error?.message ?? sites.error?.message}</p>
      ) : offers.isPending ? (
        <p>Consultando ofertas…</p>
      ) : !offers.data.length ? (
        <p>Sem ofertas ativas para as unidades autorizadas.</p>
      ) : (
        <>
          {chosen && member.role === "BUYER" && (
            <form
              key={chosen.id}
              className="edit"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                submit({
                  path: "purchases",
                  body: {
                    offerId: chosen.id,
                    quantity: Number(f.get("quantity")),
                    siteId: text(f, "site"),
                    dueOn: text(f, "due"),
                    reason: text(f, "reason"),
                  } satisfies Model["Requisition"],
                });
              }}
            >
              <div>
                <h2>
                  {chosen.sku} · {chosen.supplier}
                </h2>
                <p>
                  {brl(chosen.unitCents)} por unidade · {chosen.leadDays} dias
                  de prazo mínimo
                </p>
              </div>
              <label>
                Receber em
                <select name="site" required defaultValue="">
                  <option value="">Selecione a unidade</option>
                  {sites.data
                    ?.filter(
                      (s) => s.active && ["FACTORY", "DC"].includes(s.kind),
                    )
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Quantidade
                <input
                  name="quantity"
                  required
                  type="number"
                  min={
                    Math.ceil(chosen.minimum / chosen.multiple) *
                    chosen.multiple
                  }
                  step={chosen.multiple}
                  max={chosen.dailyLimit}
                />
              </label>
              <label>
                Previsão de chegada
                <input name="due" required type="date" />
              </label>
              <Reason />
              <button className="primary" disabled={busy}>
                Enviar para aprovação
              </button>
            </form>
          )}
          <section className="overflow-x-auto">
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    {[
                      "SKU",
                      "Fornecedor",
                      "Nota / 100",
                      "Preço",
                      "Prazo",
                      "Mín. / múltiplo",
                      "Limite diário",
                      "OTIF",
                      "",
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {offers.data.map((o) => (
                    <tr
                      className={selection === o.id ? "selected" : ""}
                      key={o.id}
                    >
                      <td>{o.sku}</td>
                      <td>
                        <button
                          disabled={busy}
                          className="link"
                          onClick={() => editQuote(o)}
                          aria-label={"Histórico " + o.supplier + " " + o.sku}
                        >
                          {o.name}
                        </button>
                        <small className="block">
                          {o.supplier} · rev. {o.revision}
                        </small>
                      </td>
                      <td>
                        {o.score?.toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                        }) ?? "—"}
                      </td>
                      <td>{brl(o.unitCents)}</td>
                      <td>
                        {o.leadDays} d
                        <small className="block">
                          {o.weekdays
                            .split("")
                            .map((n) => "STQQSSD"[Number(n) - 1])
                            .join(" ")}
                        </small>
                      </td>
                      <td>
                        {o.minimum} / {o.multiple}
                      </td>
                      <td>{o.dailyLimit}</td>
                      <td>
                        {o.otif == null
                          ? "Insuficiente"
                          : (100 * o.otif).toFixed(1) + "%"}
                        <small className="block">{o.eligible} vencidas</small>
                      </td>
                      <td>
                        {member.role === "BUYER" && (
                          <button disabled={busy} onClick={() => select(o.id)}>
                            Solicitar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
export default function Purchases({ member }: { member: Membership }) {
  const tenant = member.tenantId;
  const [ranking, show] = useState(false);
  const [needs, showNeeds] = useState(false);
  const [page, go] = useState(0);
  const [active, select] = useState("");
  const cache = useQueryClient();
  const list = useQuery({
    queryKey: ["purchases", tenant, "list", page],
    enabled: !ranking && !needs,
    queryFn: () => api<Purchase[]>("purchases?page=" + page, tenant),
  });
  const id = active || list.data?.[0]?.id;
  const detail = useQuery({
    queryKey: ["purchases", tenant, "detail", id],
    enabled: !!id && !ranking && !needs,
    queryFn: () =>
      api<{ purchase: Purchase; entries: Posting[]; atRisk: Exposure[] }>(
        "purchases/" + id,
        tenant,
      ),
  });
  const refresh = () =>
    cache.invalidateQueries({ queryKey: ["purchases", tenant] });
  const retry = useRef({ signature: "", key: "" });
  const save = useMutation({
    mutationFn: (command: Command) => {
      const signature = JSON.stringify(command);
      if (retry.current.signature !== signature)
        retry.current = { signature, key: crypto.randomUUID() };
      return api<{ id: string }>(
        command.path,
        tenant,
        command.body,
        retry.current.key,
      );
    },
    onSuccess: async (r) => {
      retry.current.signature = "";
      select(r.id);
      go(0);
      show(false);
      showNeeds(false);
      await refresh();
      await cache.invalidateQueries({ queryKey: ["orders", tenant] });
      await cache.invalidateQueries({ queryKey: ["stock", tenant] });
    },
  });
  const data = detail.data;
  return (
    <>
      <div className="heading mb-6">
        <div>
          <p className="eyebrow">Suprimentos</p>
          <h1>
            {needs
              ? "Compras por MRP"
              : ranking
                ? "Ofertas de fornecedores"
                : "Compras"}
          </h1>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              void refresh();
            }}
          >
            <RefreshCw />
            Atualizar
          </button>
          {member.role === "BUYER" && (
            <button
              disabled={save.isPending}
              onClick={() => {
                show(false);
                showNeeds(!needs);
                save.reset();
              }}
            >
              {needs ? "Voltar às compras" : "Necessidades do MRP"}
            </button>
          )}
          <button
            className="primary"
            disabled={save.isPending}
            onClick={() => {
              showNeeds(false);
              show(!ranking);
              save.reset();
            }}
          >
            <ShoppingCart />
            {ranking ? "Ver compras" : "Comparar ofertas"}
          </button>
        </div>
      </div>
      {save.error && <p role="alert">{save.error.message}</p>}
      {needs && member.role === "BUYER" ? (
        <PurchaseNeeds
          tenant={tenant}
          busy={save.isPending}
          submit={save.mutate}
        />
      ) : ranking ? (
        <Ranking member={member} busy={save.isPending} submit={save.mutate} />
      ) : list.isError || detail.isError ? (
        <p role="alert">{list.error?.message ?? detail.error?.message}</p>
      ) : list.isPending ? (
        <p>Carregando compras…</p>
      ) : (
        <>
          <section>
            {!list.data.length ? (
              <p>Nenhuma compra nesta página.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Compra",
                        "Fornecedor",
                        "Destino",
                        "Produto",
                        "Recebido",
                        "Previsão",
                        "Situação",
                      ].map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.data.map((p) => (
                      <tr key={p.id} className={p.id === id ? "selected" : ""}>
                        <td>
                          <button
                            disabled={save.isPending}
                            className="link"
                            onClick={() => {
                              select(p.id);
                              save.reset();
                            }}
                          >
                            {p.id.slice(0, 8)}
                          </button>
                        </td>
                        <td>{p.supplier}</td>
                        <td>{p.destination}</td>
                        <td>{p.sku}</td>
                        <td>
                          {p.received} / {p.quantity}
                        </td>
                        <td>
                          {p.expectedOn ? date(p.expectedOn) : "A confirmar"}
                          {p.delayed && (
                            <small className="block text-[var(--bad)]">
                              Em atraso
                            </small>
                          )}
                        </td>
                        <td>{states[p.status]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <footer>
              <button
                aria-label="Página anterior"
                disabled={!page || save.isPending}
                onClick={() => {
                  select("");
                  go(page - 1);
                }}
              >
                <ChevronLeft />
              </button>
              Página {page + 1}
              <button
                aria-label="Próxima página"
                disabled={list.data.length < 50 || save.isPending}
                onClick={() => {
                  select("");
                  go(page + 1);
                }}
              >
                <ChevronRight />
              </button>
            </footer>
          </section>
          {data && (
            <Review
              key={data.purchase.id + data.purchase.version}
              member={member}
              purchase={data.purchase}
              entries={data.entries}
              atRisk={data.atRisk}
              busy={save.isPending}
              submit={save.mutate}
            />
          )}
        </>
      )}
    </>
  );
}
