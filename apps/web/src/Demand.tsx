import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { api } from "./session";
import type { components } from "./schema";
import type { Membership } from "./Jobs";
import { useLocations } from "./Network";
type Model = components["schemas"];
type Product = Required<Model["Product"]>;
type Bucket = Required<Model["Bucket"]>;
type Past = Required<Model["History"]>;
type Projection = Omit<Required<Model["Projection"]>, "buckets" | "history"> & {
  buckets: Bucket[];
  history: Past[];
};
const date = (day: string) => day.split("-").reverse().join("/");
const number = (n: number | null | undefined) =>
  n == null ? "N/A" : n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
type Filter = {
  siteId: string;
  productId: string;
  window: string;
  horizon: string;
  history: string;
};
function Report({
  tenant,
  filter,
  editable,
}: {
  tenant: string;
  filter: Filter;
  editable: boolean;
}) {
  const cache = useQueryClient();
  const [past, history] = useState(false);
  const [chosen, choose] = useState("");
  const retry = useRef({ signature: "", key: "" });
  const result = useQuery({
    queryKey: ["demand", tenant, filter],
    queryFn: () =>
      api<Projection>("demand?" + new URLSearchParams(filter), tenant),
    refetchOnWindowFocus: false,
  });
  const save = useMutation({
    mutationFn: (body: Model["Reading"]) => {
      const signature = JSON.stringify(body);
      if (signature !== retry.current.signature)
        retry.current = { signature, key: crypto.randomUUID() };
      return api("demand", tenant, body, retry.current.key);
    },
    onSuccess: async () => {
      retry.current.signature = "";
      choose("");
      await cache.invalidateQueries({ queryKey: ["demand", tenant] });
    },
  });
  if (result.isPending) return <p>Calculando necessidades por dia…</p>;
  if (result.isError)
    return (
      <p role="alert">
        {result.error.message}
        <button onClick={() => void result.refetch()}>Tentar novamente</button>
      </p>
    );
  const data = result.data;
  const forecast = data.buckets[0]?.baseline;
  const selected = (past ? data.history : data.buckets).find(
    (row) => row.day === chosen,
  );
  const value =
    selected && ("observed" in selected ? selected.observed : selected.plan);
  const selectDay = (day: string) => (
    <button
      className="link"
      disabled={save.isPending}
      onClick={() => {
        choose(day);
        save.reset();
      }}
    >
      {past ? "Informar" : "Ajustar"} {date(day)}
    </button>
  );
  const missing = data.buckets.reduce((n, b) => n + b.shortage, 0);
  function changeTab(flag: boolean) {
    history(flag);
    choose("");
    save.reset();
  }
  return (
    <>
      <section className="mb-5">
        <header>
          <h2>Projeção a partir de {date(data.today)}</h2>
          <button
            disabled={result.isFetching || save.isPending}
            onClick={() => {
              choose("");
              save.reset();
              void result.refetch();
            }}
          >
            <RefreshCw />
            Atualizar
          </button>
        </header>
        <div className="detail grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p>Média móvel diária</p>
            <strong>{number(forecast)}</strong>
            <p>Últimos {data.window} dias completos</p>
          </div>
          <div>
            <p>Erro absoluto médio · MAE</p>
            <strong>{number(data.mae)}</strong>
            <p>{data.comparisons} dias comparáveis</p>
          </div>
          <div>
            <p>Erro ponderado · WAPE</p>
            <strong>
              {data.wape == null ? "N/A" : number(data.wape * 100) + "%"}
            </strong>
            <p>Sobre o volume observado</p>
          </div>
          <div>
            <p>Falta projetada</p>
            <strong className={missing ? "text-[var(--bad)]" : ""}>
              {number(missing)}
            </strong>
            <p>No horizonte de {data.horizon} dias</p>
          </div>
        </div>
      </section>
      <div className="flex gap-2 flex-wrap">
        <button
          disabled={save.isPending}
          aria-pressed={!past}
          onClick={() => changeTab(false)}
        >
          Necessidades
        </button>
        <button
          disabled={save.isPending}
          aria-pressed={past}
          onClick={() => changeTab(true)}
        >
          Observado e previsto
        </button>
      </div>
      <p className="my-4 max-w-5xl">
        {past
          ? "A previsão de cada dia usa apenas os dias anteriores. Um dia sem dado interrompe a média. WAPE fica indisponível quando o volume comparado é zero."
          : "A previsão é uma estimativa. Pedidos confirmados consomem o plano do dia. Descontamos as reservas uma vez e simulamos as compras na chegada, sujeitas a inspeção. A projeção não garante disponibilidade."}
      </p>
      {forecast == null && (
        <p className="my-4" role="status">
          Histórico incompleto. Sem estimativa automática, entram apenas pedidos
          e planos informados.
        </p>
      )}
      {editable && selected && (
        <form
          className="edit"
          key={selected.day + "-" + selected.version}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save.mutate({
              siteId: filter.siteId,
              productId: filter.productId,
              day: selected.day,
              kind: past ? "OBSERVED" : "PLAN",
              version: selected.version,
              quantity: Number(f.get("quantity")),
              reason: String(f.get("reason")).trim(),
            });
          }}
        >
          <div>
            <h2>{date(selected.day)}</h2>
            <p>
              {past
                ? "Total observado, incluindo pedidos"
                : "Plano total para o dia, incluindo pedidos"}
            </p>
          </div>
          <label>
            {past ? "Quantidade observada" : "Quantidade planejada"}
            <input
              type="number"
              required
              min={0}
              max={1000000000}
              name="quantity"
              defaultValue={value ?? ""}
            />
          </label>
          <label>
            Motivo da revisão
            <input required maxLength={200} name="reason" pattern=".*\S.*" />
          </label>
          <button className="primary" disabled={save.isPending}>
            Salvar revisão
          </button>
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              choose("");
            }}
          >
            Cancelar
          </button>
        </form>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && (
        <p role="status" className="mb-3">
          Revisão registrada.
        </p>
      )}
      <section>
        <div className="overflow-auto max-h-[34rem]">
          {past ? (
            <table>
              <thead>
                <tr>
                  {[
                    "Data",
                    "Observado",
                    "Previsto",
                    "Erro absoluto",
                    "Revisão",
                  ].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...data.history].reverse().map((h) => (
                  <tr
                    key={h.day}
                    className={h.day === chosen ? "selected" : ""}
                  >
                    <td>{editable ? selectDay(h.day) : date(h.day)}</td>
                    <td>{number(h.observed)}</td>
                    <td>{number(h.forecast)}</td>
                    <td>
                      {h.observed == null || h.forecast == null
                        ? "N/A"
                        : number(Math.abs(h.observed - h.forecast))}
                    </td>
                    <td>{h.version || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="demand-table">
              <thead>
                <tr>
                  {[
                    "Data",
                    "Previsão",
                    "Plano manual",
                    "Pedidos",
                    "Reservado",
                    "Em atraso",
                    "Previsão residual",
                    "A cobrir",
                    "Compras",
                    "Falta",
                    "Saldo final",
                  ].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.buckets.map((b) => (
                  <tr
                    key={b.day}
                    className={b.day === chosen ? "selected" : ""}
                  >
                    <td>{editable ? selectDay(b.day) : date(b.day)}</td>
                    <td>{number(b.baseline)}</td>
                    <td>{b.plan ?? "—"}</td>
                    <td>{b.confirmed}</td>
                    <td>{b.allocated}</td>
                    <td>{b.overdue}</td>
                    <td>{b.independent}</td>
                    <td>{b.requirement}</td>
                    <td>{b.plannedReceipts}</td>
                    <td
                      className={
                        b.shortage ? "text-[var(--bad)] font-bold" : ""
                      }
                    >
                      {b.shortage}
                    </td>
                    <td>{b.remaining}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </>
  );
}
export default function Demand({
  member,
  back,
}: {
  member: Membership;
  back: () => void;
}) {
  const tenant = member.tenantId;
  const sites = useLocations(tenant);
  const products = useQuery({
    queryKey: ["catalog", tenant, "all-active"],
    queryFn: async () => {
      const items: Product[] = [];
      for (let page = 0; ; page++) {
        const batch = await api<Product[]>("products?page=" + page, tenant);
        items.push(...batch.filter((p) => p.active));
        if (batch.length < 50) return items;
      }
    },
  });
  const [filter, setFilter] = useState<Filter>();
  const failure = sites.error ?? products.error;
  const places = sites.data?.filter(
    (s) => s.active && ["FACTORY", "DC"].includes(s.kind),
  );
  return (
    <>
      <div className="heading">
        <div>
          <p className="eyebrow">Planejamento comercial</p>
          <h1>Demanda e previsão</h1>
        </div>
        <button onClick={back}>
          <ArrowLeft />
          Voltar aos pedidos
        </button>
      </div>
      {failure ? (
        <p role="alert">
          {failure.message}
          <button
            onClick={() => {
              void sites.refetch();
              void products.refetch();
            }}
          >
            Tentar novamente
          </button>
        </p>
      ) : !places || !products.data ? (
        <p>Carregando unidades e produtos…</p>
      ) : !places.length || !products.data.length ? (
        <p>Sem unidade ou produto ativo no seu escopo.</p>
      ) : (
        <>
          <form
            className="edit demand-filters"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              setFilter({
                siteId: String(f.get("site")),
                productId: String(f.get("product")),
                window: String(f.get("window")),
                horizon: String(f.get("horizon")),
                history: String(f.get("history")),
              });
            }}
          >
            <label>
              Unidade
              <select required name="site" defaultValue="">
                <option value="">Selecionar</option>
                {places.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Produto
              <select required name="product" defaultValue="">
                <option value="">Selecionar</option>
                {products.data.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.uom}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Janela em dias
              <input
                type="number"
                name="window"
                required
                min={1}
                max={90}
                defaultValue={7}
              />
            </label>
            <label>
              Histórico em dias
              <input
                type="number"
                name="history"
                required
                min={1}
                max={365}
                defaultValue={28}
              />
            </label>
            <label>
              Horizonte em dias
              <input
                type="number"
                name="horizon"
                required
                min={1}
                max={366}
                defaultValue={14}
              />
            </label>
            <button className="primary">Calcular demanda</button>
          </form>
          {filter ? (
            <>
              <div className="heading mb-3">
                <h2>
                  {places.find((s) => s.id === filter.siteId)?.code} ·{" "}
                  {products.data.find((p) => p.id === filter.productId)?.sku}
                </h2>
                <small>Quantidades na unidade base do SKU</small>
              </div>
              <Report
                key={JSON.stringify(filter)}
                filter={filter}
                tenant={tenant}
                editable={member.role !== "AUDITOR"}
              />
            </>
          ) : (
            <section>
              <p>
                Escolha uma unidade e um produto para consultar o histórico,
                registrar observações e calcular necessidades.
              </p>
            </section>
          )}
        </>
      )}
    </>
  );
}
