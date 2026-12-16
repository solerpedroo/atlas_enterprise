import { useState, useRef, lazy, Suspense } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, GitBranch, RefreshCw } from "lucide-react";
import Factory from "./Factory";
import MaterialPlan from "./MaterialPlan";
import { api } from "./session";
import { useLocations } from "./Network";
import type { Membership } from "./Jobs";
import type { components } from "./schema";

const FactoryTwin = lazy(() => import("./FactoryTwin"));
type Model = components["schemas"];
type Product = Required<Model["Product"]>;
type Row = Required<Model["BomRow"]>;
type Info = { today: string; latest: number; rows: Row[] };
type Line = { key: string; componentId: string; quantity: string };
const path = "manufacturing/boms";
const date = (d: string) => d.split("-").reverse().join("/");
const percent = (bps: number) => (bps / 100).toLocaleString("pt-BR") + "%";
const blank = (): Line => ({
  key: crypto.randomUUID(),
  componentId: "",
  quantity: "1",
});

function Editor({
  tenant,
  siteId,
  product,
  items,
  info,
  close,
}: {
  tenant: string;
  siteId: string;
  product: Product;
  items: Product[];
  info: Info;
  close: (saved: boolean) => void;
}) {
  const cache = useQueryClient();
  const initial = info.rows.filter((r) => r.version === info.latest);
  const base = initial[0];
  const min =
    base && base.effectiveFrom > info.today ? base.effectiveFrom : info.today;
  const [lines, update] = useState<Line[]>(() =>
    initial.length
      ? initial.map((r) => ({
          key: r.componentId,
          componentId: r.componentId,
          quantity: String(r.quantity),
        }))
      : [blank()],
  );
  const retry = useRef({ body: "", key: "" });
  const publish = useMutation({
    mutationFn: (request: Model["PublishBom"]) => {
      const body = JSON.stringify(request);
      if (body !== retry.current.body)
        retry.current = { body, key: crypto.randomUUID() };
      return api(path, tenant, request, retry.current.key);
    },
    onSuccess: async () => {
      await cache.invalidateQueries({
        queryKey: ["boms", tenant, siteId, product.id],
      });
      close(true);
    },
  });
  function change(key: string, patch: Partial<Line>) {
    update((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  return (
    <form
      className="bom-editor"
      onSubmit={(event) => {
        event.preventDefault();
        const f = new FormData(event.currentTarget);
        publish.mutate({
          siteId,
          productId: product.id,
          uom: product.uom,
          version: info.latest,
          effectiveFrom: String(f.get("effective")),
          yieldBps: Math.round(Number(f.get("yield")) * 100),
          reason: String(f.get("reason")).trim(),
          lines: lines.map((l) => ({
            componentId: l.componentId,
            uom: items.find((i) => i.id === l.componentId)!.uom,
            quantity: Number(l.quantity),
          })),
        });
      }}
    >
      <fieldset disabled={publish.isPending}>
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h2>
            {product.sku} · Nova versão {info.latest + 1}
          </h2>
          <button type="button" onClick={() => close(false)}>
            Cancelar
          </button>
        </div>
        <div className="grid md:grid-cols-3 gap-4 my-5">
          <label>
            Início da vigência
            <input
              name="effective"
              type="date"
              required
              min={min}
              defaultValue={min}
            />
          </label>
          <label>
            Rendimento (%)
            <input
              type="number"
              name="yield"
              step="0.01"
              min="0.01"
              max="100"
              required
              defaultValue={(base?.yieldBps ?? 10000) / 100}
            />
          </label>
          <label>
            Motivo da revisão
            <input name="reason" required maxLength={200} pattern=".*\S.*" />
          </label>
        </div>
        <p>
          Informe o consumo por 1 {product.uom} antes das perdas. A nova versão
          vale para planos a partir da data escolhida.
        </p>
        {lines.map((line, index) => {
          const item = items.find((p) => p.id === line.componentId);
          return (
            <div key={line.key} className="bom-line">
              <label>
                Componente {index + 1}
                <select
                  required
                  value={line.componentId}
                  onChange={(e) =>
                    change(line.key, { componentId: e.target.value })
                  }
                >
                  <option value="">Selecione um material</option>
                  {items
                    .filter(
                      (p) =>
                        p.id !== product.id &&
                        (!lines.some((l) => l.componentId === p.id) ||
                          p.id === line.componentId),
                    )
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} · {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Quantidade {index + 1}
                <input
                  type="number"
                  required
                  step={1}
                  min={1}
                  max={1000000}
                  value={line.quantity}
                  onChange={(e) =>
                    change(line.key, { quantity: e.target.value })
                  }
                />
              </label>
              <span>{item?.uom ?? "—"}</span>
              <button
                type="button"
                disabled={lines.length === 1}
                aria-label={"Remover componente " + (index + 1)}
                onClick={() => update(lines.filter((l) => l.key !== line.key))}
              >
                <Trash2 />
              </button>
            </div>
          );
        })}
        {publish.isError && (
          <p role="alert">
            {publish.error.message} Confira a vigência e se algum componente
            depende do próprio produto.
          </p>
        )}
        <div className="flex gap-3 flex-wrap justify-between mt-6">
          <button
            type="button"
            disabled={lines.length >= Math.min(100, items.length - 1)}
            onClick={() => update([...lines, blank()])}
          >
            <Plus />
            Adicionar componente
          </button>
          <button
            className="primary"
            disabled={lines.some(
              (l) =>
                l.componentId && !items.some((i) => i.id === l.componentId),
            )}
          >
            {publish.isPending
              ? "Publicando…"
              : "Publicar versão " + (info.latest + 1)}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function History({
  member,
  siteId,
  product,
  items,
}: {
  member: Membership;
  siteId: string;
  product: Product;
  items: Product[];
}) {
  const tenant = member.tenantId;
  const [page, setPage] = useState(0);
  const [chosen, choose] = useState(0);
  const [draft, edit] = useState<Info>();
  const [saved, success] = useState(false);
  const query = useQuery({
    queryKey: ["boms", tenant, siteId, product.id, page],
    queryFn: () =>
      api<Info>(
        path +
          "?" +
          new URLSearchParams({
            siteId,
            productId: product.id,
            page: String(page),
          }),
        tenant,
      ),
    refetchOnWindowFocus: false,
  });
  if (draft)
    return (
      <Editor
        {...{ tenant, siteId, product, items }}
        info={draft}
        close={(done) => {
          edit(undefined);
          success(done);
          choose(0);
        }}
      />
    );
  if (query.isPending) return <p>Consultando versões…</p>;
  if (query.isError)
    return (
      <p role="alert">
        {query.error.message}
        <button onClick={() => void query.refetch()}>Tentar novamente</button>
      </p>
    );
  const info = query.data;
  const heads = info.rows.filter((r, i) => r.id !== info.rows[i - 1]?.id);
  const head =
    heads.find((h) => h.version === chosen) ??
    heads.find((h) => h.currentVersion) ??
    heads[0];
  const lines = info.rows.filter((r) => r.id === head?.id);
  function turn(n: number) {
    setPage(n);
    choose(0);
    success(false);
  }
  return (
    <>
      {saved && (
        <p role="status" className="mb-4">
          Versão publicada. Confira a vigência no histórico.
        </p>
      )}
      <div className="bom-layout">
        <section>
          <header>
            <h2>Versões</h2>
            <button
              aria-label="Atualizar versões"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw />
            </button>
          </header>
          {heads.length === 0 ? (
            <p>Sem versões publicadas.</p>
          ) : (
            heads.map((h) => (
              <button
                className="bom-version"
                key={h.id}
                aria-pressed={h.id === head?.id}
                onClick={() => choose(h.version)}
              >
                <span>
                  V{h.version} · {date(h.effectiveFrom)}
                </span>
                <small>
                  {h.currentVersion
                    ? "Vigente"
                    : h.effectiveFrom > info.today
                      ? "Programada"
                      : "Anterior"}
                </small>
              </button>
            ))
          )}
          {info.latest > 10 && (
            <footer>
              <button disabled={!page} onClick={() => turn(page - 1)}>
                Anterior
              </button>
              <button
                disabled={(page + 1) * 10 >= info.latest}
                onClick={() => turn(page + 1)}
              >
                Próxima
              </button>
            </footer>
          )}
        </section>
        <section>
          <header>
            <div>
              <p className="eyebrow">
                {product.sku} {head && "· V" + head.version}
              </p>
              <h2>{product.name}</h2>
            </div>
            {member.role === "ADMIN" && page === 0 && (
              <button
                className="primary"
                disabled={query.isFetching}
                onClick={() => edit(info)}
              >
                <GitBranch />
                {info.latest
                  ? "Revisar versão " + info.latest
                  : "Criar composição"}
              </button>
            )}
          </header>
          {head ? (
            <>
              <div className="detail grid sm:grid-cols-3 gap-5">
                <div>
                  <p>Consumo por</p>
                  <strong>1 {product.uom}</strong>
                </div>
                <div>
                  <p>Rendimento</p>
                  <strong>{percent(head.yieldBps)}</strong>
                </div>
                <div>
                  <p>Componentes</p>
                  <strong>{lines.length}</strong>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Componente</th>
                      <th>Descrição</th>
                      <th>Quantidade</th>
                      <th>Unidade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((r) => (
                      <tr key={r.componentId}>
                        <td className="font-mono">{r.sku}</td>
                        <td>
                          {items.find((i) => i.id === r.componentId)?.name ??
                            "Inativo"}
                        </td>
                        <td>{r.quantity.toLocaleString("pt-BR")}</td>
                        <td>{r.uom}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm">
                Quantidades antes das perdas · Início em{" "}
                {date(head.effectiveFrom)} no calendário da fábrica.
              </p>
            </>
          ) : (
            <p>Nenhuma lista de materiais para este produto nesta fábrica.</p>
          )}
        </section>
      </div>
    </>
  );
}

export default function Materials({ member }: { member: Membership }) {
  const tenant = member.tenantId;
  const sites = useLocations(tenant);
  const [tab, selectTab] = useState<"bom" | "plan" | "floor" | "twin">("bom");
  const plan = tab === "plan";
  const catalog = useQuery({
    queryKey: ["catalog", tenant, "all-active"],
    queryFn: async () => {
      const items: Product[] = [];
      for (let page = 0; ; page++) {
        const rows = await api<Product[]>("products?page=" + page, tenant);
        items.push(...rows.filter((r) => r.active));
        if (rows.length < 50) return items;
      }
    },
  });
  const [site, setSite] = useState("");
  const [sku, setSku] = useState("");
  const factories =
    sites.data?.filter((s) => s.active && s.kind === "FACTORY") ?? [];
  const items = catalog.data ?? [];
  const factory = factories.find((f) => f.id === site) ?? factories[0];
  const product =
    items.find((p) => p.id === sku) ??
    items.find((p) => p.sku === "KIT-A") ??
    items[0];
  return (
    <>
      <div className="heading">
        <div>
          <p className="eyebrow">Produção · Engenharia</p>
          <h1>
            {tab === "twin"
              ? "Fábrica 3D"
              : tab === "floor"
                ? "Programação da fábrica"
                : plan
                  ? "Planejamento de materiais"
                  : "Lista de materiais"}
          </h1>
        </div>
        <div className="flex gap-2 flex-wrap">
          {tab !== "bom" && (
            <button onClick={() => selectTab("bom")}>Lista de materiais</button>
          )}
          {["ADMIN", "PLANNER"].includes(member.role) && !plan && (
            <button onClick={() => selectTab("plan")}>
              Planejar materiais
            </button>
          )}
          {tab !== "twin" && (
            <button onClick={() => selectTab("twin")}>Fábrica 3D</button>
          )}
          {tab !== "floor" && (
            <button onClick={() => selectTab("floor")}>
              Programar fábrica
            </button>
          )}
        </div>
      </div>
      {sites.isError || catalog.isError ? (
        <p role="alert">
          Não foi possível carregar o cadastro.
          <button
            onClick={() => {
              void sites.refetch();
              void catalog.refetch();
            }}
          >
            Tentar novamente
          </button>
        </p>
      ) : sites.isPending || catalog.isPending ? (
        <p>Carregando cadastro…</p>
      ) : factory && product ? (
        <>
          <div className="edit my-6 gap-5">
            <label>
              Fábrica
              <select
                value={factory.id}
                onChange={(e) => setSite(e.target.value)}
              >
                {factories.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code} · {f.name}
                  </option>
                ))}
              </select>
            </label>
            {tab !== "twin" && (
              <label>
                Produto fabricado
                <select
                  value={product.id}
                  onChange={(e) => setSku(e.target.value)}
                >
                  {items.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} · {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {tab === "twin" ? (
            <Suspense fallback={<p>Carregando fábrica…</p>}>
              <FactoryTwin
                key={tenant + factory.id}
                site={factory.id}
                member={member}
              />
            </Suspense>
          ) : tab === "floor" ? (
            <Factory
              key={factory.id}
              member={member}
              siteId={factory.id}
              productId={product.id}
              locationId={factory.mainLocation}
              sku={product.sku}
            />
          ) : plan ? (
            <MaterialPlan
              key={factory.id + product.id}
              tenant={tenant}
              siteId={factory.id}
              productId={product.id}
            />
          ) : (
            <History
              key={factory.id + product.id}
              siteId={factory.id}
              {...{ member, product, items }}
            />
          )}
        </>
      ) : (
        <p>Nenhuma fábrica autorizada ou produto ativo.</p>
      )}
    </>
  );
}
