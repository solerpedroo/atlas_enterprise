import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
import type { Membership } from "./Jobs";
type Model = components["schemas"];
type Product = Required<Model["Product"]>;
type Supplier = Required<Model["Partner"]>;
type Revision = Required<Model["PriceRevision"]>;
type Offer = Required<Model["Offer"]>;
async function list<T extends { active: boolean }>(
  resource: string,
  tenant: string,
) {
  const result: T[] = [];
  for (let i = 0; ; i++) {
    const batch = await api<T[]>(resource + "?page=" + i, tenant);
    result.push(...batch.filter((o) => o.active));
    if (batch.length < 50) return result;
  }
}
const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
export default function Quotation({
  member,
  initial,
  close,
}: {
  member: Membership;
  initial?: Offer;
  close: () => void;
}) {
  const tenant = member.tenantId;
  const [supplierId, supplier] = useState(initial?.supplierId ?? "");
  const [productId, product] = useState(initial?.productId ?? "");
  const [page, go] = useState(0);
  const cache = useQueryClient();
  const retry = useRef({ key: "", signature: "" });
  const companies = useQuery({
    queryKey: ["catalog", tenant, "suppliers-active"],
    queryFn: () => list<Supplier>("suppliers", tenant),
  });
  const products = useQuery({
    queryKey: ["catalog", tenant, "all-active"],
    queryFn: () => list<Product>("products", tenant),
  });
  const revisions = useQuery({
    queryKey: ["purchases", tenant, "history", supplierId, productId, page],
    enabled: !!supplierId && !!productId,
    refetchOnWindowFocus: false,
    queryFn: () =>
      api<Revision[]>(
        "offers/history?" +
          new URLSearchParams({ supplierId, productId, page: String(page) }),
        tenant,
      ),
  });
  const publish = useMutation({
    mutationFn: (body: Model["Quotation"]) => {
      const signature = JSON.stringify(body);
      if (signature !== retry.current.signature)
        retry.current = { signature, key: crypto.randomUUID() };
      return api("offers", tenant, body, retry.current.key);
    },
    onSuccess: async () => {
      retry.current.signature = "";
      await cache.invalidateQueries({ queryKey: ["purchases", tenant] });
    },
  });
  const current = revisions.data?.[0];
  const failed = [companies, products, revisions].find((q) => q.isError);
  const pending = publish.isPending;
  return (
    <>
      <div className="heading mt-5">
        <h2>Condições de fornecimento</h2>
        <button disabled={pending} onClick={close}>
          Voltar ao ranking
        </button>
      </div>
      {failed ? (
        <p role="alert">
          {failed.error?.message}
          <button onClick={() => void failed.refetch()}>
            Tentar novamente
          </button>
        </p>
      ) : !companies.data || !products.data ? (
        <p>Carregando cadastros…</p>
      ) : !companies.data.length || !products.data.length ? (
        <p>Cadastre um fornecedor e um produto ativos.</p>
      ) : (
        <>
          <section className="mt-5 detail flex flex-wrap gap-5">
            <label>
              Fornecedor
              <select
                disabled={pending}
                value={supplierId}
                onChange={(e) => {
                  go(0);
                  supplier(e.target.value);
                  publish.reset();
                }}
              >
                <option value="">Selecione o fornecedor</option>
                {companies.data.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Produto
              <select
                disabled={pending}
                value={productId}
                onChange={(e) => {
                  go(0);
                  product(e.target.value);
                  publish.reset();
                }}
              >
                <option value="">Selecione o produto</option>
                {products.data.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sku} · {s.uom}
                  </option>
                ))}
              </select>
            </label>
          </section>
          {publish.isError && (
            <p role="alert">
              {publish.error.message}
              <button
                onClick={() => {
                  publish.reset();
                  void revisions.refetch();
                }}
              >
                Recarregar histórico
              </button>
            </p>
          )}
          {publish.isSuccess && (
            <p role="status" className="my-4">
              Condições registradas. A revisão anterior permanece nas compras já
              emitidas.
            </p>
          )}
          {revisions.isLoading ? (
            <p>Carregando histórico…</p>
          ) : (
            revisions.data && (
              <>
                {member.role !== "AUDITOR" && !page && (
                  <form
                    className="edit"
                    key={supplierId + productId + current?.revision}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      const n = (k: string) => Number(f.get(k));
                      publish.mutate({
                        supplierId,
                        productId,
                        previousRevision: current?.revision ?? 0,
                        unitCents: n("price"),
                        leadDays: n("lead"),
                        minimum: n("minimum"),
                        multiple: n("multiple"),
                        dailyLimit: n("capacity"),
                        reason: String(f.get("reason")).trim(),
                      });
                    }}
                  >
                    <label>
                      Preço por unidade em centavos
                      <input
                        name="price"
                        type="number"
                        min={1}
                        max={1000000000}
                        required
                        defaultValue={current?.unitCents}
                      />
                    </label>
                    <label>
                      Prazo em dias
                      <input
                        name="lead"
                        type="number"
                        min={0}
                        max={730}
                        required
                        defaultValue={current?.leadDays}
                      />
                    </label>
                    <label>
                      Quantidade mínima
                      <input
                        name="minimum"
                        type="number"
                        min={1}
                        max={1000000}
                        required
                        defaultValue={current?.minimum ?? 1}
                      />
                    </label>
                    <label>
                      Múltiplo
                      <input
                        name="multiple"
                        type="number"
                        min={1}
                        max={1000000}
                        required
                        defaultValue={current?.multiple ?? 1}
                      />
                    </label>
                    <label>
                      Capacidade diária
                      <input
                        name="capacity"
                        type="number"
                        min={1}
                        max={1000000}
                        required
                        defaultValue={current?.dailyLimit}
                      />
                    </label>
                    <label>
                      Motivo da cotação
                      <input
                        required
                        pattern=".*\S.*"
                        name="reason"
                        maxLength={200}
                      />
                    </label>
                    <button
                      disabled={pending || revisions.isFetching}
                      className="primary"
                    >
                      Publicar revisão {(current?.revision ?? 0) + 1}
                    </button>
                  </form>
                )}
                <section className="mt-5">
                  <header>
                    <h2>Histórico de cotações</h2>
                  </header>
                  {!revisions.data.length ? (
                    <p>Nenhuma revisão nesta página.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table>
                        <thead>
                          <tr>
                            {[
                              "Revisão",
                              "Registrada em",
                              "Preço",
                              "Prazo",
                              "Mínimo",
                              "Múltiplo",
                              "Limite diário",
                            ].map((t) => (
                              <th key={t}>{t}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {revisions.data.map((r) => (
                            <tr key={r.revision}>
                              <td>{r.revision}</td>
                              <td>
                                {new Date(r.createdAt).toLocaleString("pt-BR", {
                                  timeZone: "America/Sao_Paulo",
                                })}
                              </td>
                              <td>{money.format(r.unitCents / 100)}</td>
                              <td>{r.leadDays} dias</td>
                              <td>{r.minimum}</td>
                              <td>{r.multiple}</td>
                              <td>{r.dailyLimit}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <footer>
                    <button
                      disabled={!page || pending}
                      onClick={() => go(page - 1)}
                    >
                      Anterior
                    </button>
                    Página {page + 1}
                    <button
                      disabled={revisions.data.length < 50 || pending}
                      onClick={() => go(page + 1)}
                    >
                      Próxima
                    </button>
                  </footer>
                </section>
              </>
            )
          )}
        </>
      )}
    </>
  );
}
