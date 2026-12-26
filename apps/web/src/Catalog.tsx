import { Archives } from "./Archives";
import {
  SiteEditor,
  LaneEditor,
  RevisionFields,
  revision,
  NetworkCells,
  useLocations,
} from "./Network";
import { useRef, useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "./validation";
import { Plus, Download, Upload } from "lucide-react";
import { api, download } from "./session";
import type { components } from "./schema";
import type { Membership } from "./Jobs";
type Schema = components["schemas"];
type Product = Required<Schema["Product"]>;
type Site = Required<Schema["Site"]>;
type Audit = Required<Schema["Entry"]>;
type Lane = Required<Schema["Lane"]>;
type Partner = Required<Schema["Partner"]>;
const options = {
  products: "Produtos",
  sites: "Unidades",
  lanes: "Ligações",
  suppliers: "Fornecedores",
  customers: "Clientes",
  audit: "Auditoria",
};
const types = {
  FACTORY: "Fábrica",
  DC: "Centro de distribuição",
  TERMINAL: "Terminal",
  DESTINATION: "Destino",
  SUPPLIER: "Fornecedor",
};
const name = z.string().trim().min(1).max(120);
const code = z.string().regex(/^[A-Z0-9_-]+$/);
const product = z.object({
  sku: code.max(40),
  name,
  uom: z.enum(["UN", "G", "ML"]),
  packaging: name.max(80),
  massG: z.int().positive(),
  widthMm: z.int().positive(),
  depthMm: z.int().positive(),
  heightMm: z.int().positive(),
  costCents: z.int().nonnegative(),
  safety: z.int().nonnegative(),
  leadDays: z.int().nonnegative(),
  maxStackG: z.int().nonnegative(),
  temperature: z.enum(["AMBIENT", "CHILLED", "FROZEN"]),
  perishable: z.boolean(),
});
const site = z.object({
  code: code.max(32),
  name,
  kind: z.enum(typesKeys()),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  zone: name,
});
function typesKeys() {
  return Object.keys(types) as (keyof typeof types)[];
}
const fields = {
  massG: "Massa (g)",
  widthMm: "Largura (mm)",
  heightMm: "Altura (mm)",
  depthMm: "Profundidade (mm)",
  costCents: "Custo (centavos)",
  safety: "Estoque de segurança",
  leadDays: "Prazo (dias)",
  maxStackG: "Carga superior (g)",
};
function CreateProduct({
  initial,
  save,
  pending,
}: {
  initial?: Product;
  save: (v: Schema["NewProduct"] | Schema["Revision"]) => void;
  pending: boolean;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof product>>({
    resolver: zodResolver(product),
    defaultValues: initial
      ? product.parse(initial)
      : {
          uom: "UN",
          packaging: "Caixa",
          temperature: "AMBIENT",
          safety: 0,
          leadDays: 0,
          maxStackG: 0,
          perishable: false,
        },
  });
  return (
    <form
      className="edit"
      onSubmit={(e) => {
        const f = new FormData(e.currentTarget);
        void handleSubmit((v) =>
          save(
            initial
              ? { product: v, version: initial.version, ...revision(f) }
              : v,
          ),
        )(e);
      }}
    >
      <label>
        SKU
        <input
          required
          readOnly={!!initial}
          {...register("sku")}
          placeholder="Ex. COMP-C"
          pattern="[A-Z0-9_\-]+"
          maxLength={40}
        />
      </label>
      <label>
        Nome do produto
        <input required {...register("name")} maxLength={120} />
      </label>
      <label>
        Unidade base
        <select disabled={!!initial} {...register("uom")}>
          <option>UN</option>
          <option>G</option>
          <option>ML</option>
        </select>
      </label>
      <label>
        Embalagem
        <input required {...register("packaging")} />
      </label>
      {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
        <label key={k}>
          {fields[k]}
          <input
            type="number"
            min={k.endsWith("Mm") || k === "massG" ? 1 : 0}
            step="1"
            required
            {...register(k, { valueAsNumber: true })}
          />
        </label>
      ))}
      <label>
        Temperatura
        <select {...register("temperature")}>
          <option value="AMBIENT">Ambiente</option>
          <option value="CHILLED">Refrigerado</option>
          <option value="FROZEN">Congelado</option>
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          disabled={!!initial}
          {...register("perishable")}
        />
        Exige validade
      </label>
      {initial && <RevisionFields record={initial} />}
      <button className="primary" disabled={pending}>
        Salvar produto
      </button>
      {Object.keys(errors).length > 0 && (
        <p role="alert">
          Revise os campos. Use letras maiúsculas, números, hífen e sublinhado
          no SKU.
        </p>
      )}
    </form>
  );
}
function CreateSite({
  save,
  pending,
}: {
  save: (v: Schema["NewSite"]) => void;
  pending: boolean;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof site>>({
    resolver: zodResolver(site),
    defaultValues: { kind: "DC", zone: "America/Sao_Paulo" },
  });
  return (
    <form className="edit" onSubmit={handleSubmit(save)}>
      <label>
        Código da unidade
        <input required {...register("code")} maxLength={32} />
      </label>
      <label>
        Nome da unidade
        <input required {...register("name")} maxLength={120} />
      </label>
      <label>
        Tipo de unidade
        <select {...register("kind")}>
          {typesKeys().map((k) => (
            <option key={k} value={k}>
              {types[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Fuso horário IANA
        <input required {...register("zone")} />
      </label>
      <label>
        Longitude
        <input
          type="number"
          step="any"
          required
          min="-180"
          max="180"
          {...register("longitude", { valueAsNumber: true })}
        />
      </label>
      <label>
        Latitude
        <input
          type="number"
          step="any"
          required
          min="-90"
          max="90"
          {...register("latitude", { valueAsNumber: true })}
        />
      </label>
      <button className="primary" disabled={pending}>
        Salvar unidade
      </button>
      {Object.keys(errors).length > 0 && (
        <p role="alert">Confira as coordenadas e o código em maiúsculas.</p>
      )}
    </form>
  );
}
function ImportCsv({
  tenant,
  refresh,
}: {
  tenant: string;
  refresh: () => void;
}) {
  const [file, select] = useState<File>();
  const key = useRef("");
  const batch = useMutation({
    mutationFn: async (dryRun: boolean) => {
      if (!file || file.size > 131072)
        throw new Error("Selecione um arquivo de até 128 KiB.");
      return api<Required<Schema["Report"]>>(
        "products/import?dryRun=" + dryRun,
        tenant,
        { csv: await file.text() },
        key.current,
      );
    },
    onSuccess: (data) => {
      if (data.applied) refresh();
    },
  });
  const report = batch.data;
  return (
    <section className="detail">
      <h2>Importar produtos</h2>
      <p>
        CSV UTF-8 com até 500 produtos e 128 KiB. A importação exige que todas
        as linhas sejam válidas.
      </p>
      <a className="underline" href="/produtos.csv" download>
        Baixar modelo CSV
      </a>
      <div className="flex flex-wrap items-end gap-3 my-4">
        <label>
          Arquivo de produtos
          <input
            type="file"
            accept=".csv"
            disabled={batch.isPending}
            onChange={(e) => {
              select(e.target.files?.[0]);
              key.current = crypto.randomUUID();
              batch.reset();
            }}
          />
        </label>
        <button
          disabled={!file || batch.isPending}
          onClick={() => batch.mutate(true)}
        >
          Validar arquivo
        </button>
        {report && !report.applied && !report.issues.length && (
          <button
            className="primary"
            onClick={() => batch.mutate(false)}
            disabled={batch.isPending}
          >
            Importar {report.rows} produto(s)
          </button>
        )}
      </div>
      {batch.isPending && <p role="status">Processando arquivo…</p>}
      {batch.error && <p role="alert">{batch.error.message}</p>}
      {report && (
        <p role="status">
          {report.applied
            ? "Importação concluída"
            : report.issues.length
              ? "Arquivo rejeitado"
              : "Arquivo válido"}{" "}
          · {report.rows} registro(s)
        </p>
      )}
      {report?.issues.map((issue, i) => (
        <p key={i} role="alert">
          Registro {issue.line} · {issue.detail}
        </p>
      ))}
    </section>
  );
}
export default function Catalog({ member }: { member: Membership }) {
  const [tab, setTab] = useState<keyof typeof options>("products");
  const [page, setPage] = useState(0);
  const [editor, edit] = useState<
    "new" | "csv" | "files" | "none" | Product | Site | Lane
  >("none");
  const tenant = member.tenantId;
  const client = useQueryClient();
  const latest = useRef({ value: "", key: "" });
  const locations = useLocations(tenant, tab === "lanes");
  const changing = typeof editor === "object" ? editor : null;
  const editable = adminTab(tab);
  function adminTab(t: string) {
    return (
      member.role === "ADMIN" && ["products", "sites", "lanes"].includes(t)
    );
  }
  const [auditFilter, setAuditFilter] = useState("");
  const suffix = tab === "audit" ? auditFilter : "";
  const rows = useQuery({
    queryKey: ["catalog", tenant, tab, page, suffix],
    queryFn: () =>
      api<(Product | Site | Audit | Lane | Partner)[]>(
        tab + "?page=" + page + suffix,
        tenant,
      ),
  });
  function refresh() {
    void client.invalidateQueries({ queryKey: ["catalog", tenant] });
    void client.invalidateQueries({ queryKey: ["sites", tenant] });
    void client.invalidateQueries({ queryKey: ["stock", tenant] });
  }
  const save = useMutation({
    mutationFn: (data: object) => {
      const path = changing
        ? tab +
          "/" +
          changing.id +
          (tab === "products" ? "/revise" : "/configure")
        : tab;
      const value = path + JSON.stringify(data);
      if (latest.current.value !== value)
        latest.current = { value, key: crypto.randomUUID() };
      return api<{ id: string }>(path, tenant, data, latest.current.key);
    },
    onSuccess: () => {
      latest.current.value = "";
      edit("none");
      refresh();
    },
  });
  const csv = useMutation({
    mutationFn: () =>
      download(
        "products/export?page=" + page,
        tenant,
        "produtos-" + (page + 1) + ".csv",
      ),
  });
  const admin = member.role === "ADMIN";
  const headers =
    tab === "products"
      ? [
          "SKU",
          "Produto",
          "Massa",
          "Dimensões (mm)",
          "Custo unitário",
          "Segurança",
          "Estado",
        ]
      : tab === "sites"
        ? [
            "Código",
            "Unidade",
            "Tipo",
            "Longitude",
            "Latitude",
            "Capacidade",
            "Expediente local",
            "Estado",
          ]
        : tab === "lanes"
          ? [
              "Origem",
              "Destino",
              "Modal",
              "Duração",
              "Capacidade",
              "Custo",
              "Estado",
            ]
          : tab === "suppliers" || tab === "customers"
            ? ["Código", "Nome", "Estado"]
            : [
                "Horário de Brasília",
                "Ação",
                "Ator",
                "Recurso",
                "Motivo",
                "Correlação",
              ];
  return (
    <>
      <div className="heading">
        <div>
          <p className="eyebrow">Organização / Dados mestres</p>
          <h1>Cadastros</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(options) as (keyof typeof options)[])
            .filter((k) => admin || member.role === "AUDITOR" || k !== "audit")
            .map((k) => (
              <button
                key={k}
                disabled={save.isPending}
                aria-pressed={k === tab}
                onClick={() => {
                  setTab(k);
                  setAuditFilter("");
                  setPage(0);
                  edit("none");
                  save.reset();
                  csv.reset();
                }}
              >
                {options[k]}
              </button>
            ))}
        </div>
      </div>
      {tab === "audit" && (
        <form
          className="flex flex-wrap items-end"
          onSubmit={(event) => {
            event.preventDefault();
            const f = new FormData(event.currentTarget);
            const search = new URLSearchParams();
            for (const field of ["action", "correlationId"]) {
              const value = String(f.get(field)).trim();
              if (value) search.set(field, value);
            }
            setPage(0);
            setAuditFilter("&" + search.toString());
          }}
        >
          <label>
            Ação exata
            <input name="action" placeholder="StockReserved" maxLength={80} />
          </label>
          <label>
            ID de correlação
            <input
              name="correlationId"
              pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"
              placeholder="UUID completo"
            />
          </label>
          <button type="submit">Pesquisar trilha</button>
          <button
            type="reset"
            onClick={() => {
              setPage(0);
              setAuditFilter("");
            }}
          >
            Limpar pesquisa
          </button>
          {!admin && (
            <p>
              Acesso a ações próprias, catálogo de produtos e diagnósticos da
              organização.
            </p>
          )}
        </form>
      )}
      <div className="flex flex-wrap gap-2 my-5">
        {editable && (
          <button
            className="primary"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              edit(editor === "new" || changing ? "none" : "new");
            }}
          >
            <Plus />
            {editor === "new" || changing
              ? "Cancelar"
              : tab === "products"
                ? "Novo produto"
                : tab === "sites"
                  ? "Nova unidade"
                  : "Nova ligação"}
          </button>
        )}
        {tab === "products" && (
          <>
            {admin && (
              <button
                disabled={save.isPending}
                onClick={() => {
                  save.reset();
                  edit(editor === "csv" ? "none" : "csv");
                }}
              >
                <Upload />
                {editor === "csv" ? "Fechar importação" : "Importar CSV"}
              </button>
            )}
            <button
              onClick={() => csv.mutate()}
              disabled={csv.isPending || !rows.data?.length}
            >
              <Download />
              Exportar página
            </button>
            {admin && (
              <button
                aria-pressed={editor === "files"}
                disabled={save.isPending}
                onClick={() => {
                  save.reset();
                  edit(editor === "files" ? "none" : "files");
                }}
              >
                Arquivos CSV
              </button>
            )}
          </>
        )}
      </div>
      {locations.isError && tab === "lanes" && (
        <p role="alert">{locations.error.message}</p>
      )}
      {(editor === "new" || changing) && (
        <div key={changing?.id ?? "new"}>
          {tab === "products" ? (
            <CreateProduct
              initial={changing && "sku" in changing ? changing : undefined}
              save={save.mutate}
              pending={save.isPending}
            />
          ) : tab === "lanes" ? (
            locations.data ? (
              <LaneEditor
                lane={changing && "mode" in changing ? changing : undefined}
                sites={locations.data}
                save={save.mutate}
                pending={save.isPending}
              />
            ) : (
              locations.isPending && <p role="status">Consultando unidades…</p>
            )
          ) : changing && "kind" in changing ? (
            <SiteEditor
              site={changing}
              pending={save.isPending}
              save={save.mutate}
            />
          ) : (
            <CreateSite save={save.mutate} pending={save.isPending} />
          )}
        </div>
      )}
      {(tab === "suppliers" || tab === "customers") && (
        <p>
          Para cadastrar ou alterar, use Unidades e o tipo{" "}
          {tab === "suppliers" ? "Fornecedor" : "Destino"}.
        </p>
      )}
      {editor === "files" && <Archives tenant={tenant} sourcePage={page} />}
      {editor === "csv" && <ImportCsv tenant={tenant} refresh={refresh} />}
      {save.data && <p role="status">Cadastro salvo · {save.data.id}</p>}
      {(save.error || csv.error) && (
        <p role="alert">{(save.error || csv.error)?.message}</p>
      )}
      <section className="mt-5">
        <header>
          <h2>{options[tab]}</h2>
          <small>Página {page + 1}</small>
        </header>
        {rows.isPending ? (
          <p>Consultando registros…</p>
        ) : rows.isError ? (
          <p role="alert">
            {rows.error.message}{" "}
            <button onClick={() => void rows.refetch()}>
              Tentar novamente
            </button>
          </p>
        ) : !rows.data.length ? (
          <p className="empty">Nenhum registro nesta página.</p>
        ) : (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  {headers.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                  {editable && <th>Ações</th>}
                </tr>
              </thead>
              <tbody>
                {rows.data.map((r) => (
                  <tr key={r.id}>
                    {"sku" in r ? (
                      <>
                        <td>{r.sku}</td>
                        <td>{r.name}</td>
                        <td>{r.massG} g</td>
                        <td>
                          {r.widthMm} × {r.heightMm} × {r.depthMm}
                        </td>
                        <td>
                          {(r.costCents / 100).toLocaleString("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          })}
                        </td>
                        <td>
                          {r.safety} {r.uom}
                        </td>
                        <td>{r.active ? "Ativo" : "Inativo"}</td>
                      </>
                    ) : "kind" in r ? (
                      <>
                        <td>{r.code}</td>
                        <td>{r.name}</td>
                        <td>{types[r.kind as keyof typeof types]}</td>
                        <td>{r.longitude}</td>
                        <td>{r.latitude}</td>
                        <td>{r.capacityKg} kg</td>
                        <td>
                          {r.weekdays
                            .split("")
                            .map(
                              (d) =>
                                [
                                  "",
                                  "Seg",
                                  "Ter",
                                  "Qua",
                                  "Qui",
                                  "Sex",
                                  "Sáb",
                                  "Dom",
                                ][Number(d)],
                            )
                            .join(" · ")}
                          <br />
                          {r.opens} – {r.closes} · {r.zone}
                        </td>
                        <td>{r.active ? "Ativa" : "Inativa"}</td>
                      </>
                    ) : "mode" in r || "siteId" in r ? (
                      <NetworkCells record={r} sites={locations.data ?? []} />
                    ) : (
                      <>
                        <td>
                          {new Date(r.occurredAt).toLocaleString("pt-BR", {
                            timeZone: "America/Sao_Paulo",
                          })}
                        </td>
                        <td>
                          <details>
                            <summary className="cursor-pointer">
                              {r.action}
                            </summary>
                            <div className="max-w-sm break-all py-3">
                              <p>Ator · {r.actor}</p>
                              <p>Recurso · {r.resource}</p>
                              <p>Correlação · {r.correlationId}</p>
                              <h3>Antes</h3>
                              <pre className="max-h-52 overflow-auto whitespace-pre-wrap">
                                {r.beforeData ?? "—"}
                              </pre>
                              <h3>Depois</h3>
                              <pre className="max-h-52 overflow-auto whitespace-pre-wrap">
                                {r.afterData}
                              </pre>
                            </div>
                          </details>
                        </td>
                        <td>
                          {r.actor === "00000000-0000-4000-8000-000000000001"
                            ? "Sistema"
                            : r.actor.slice(-8)}
                        </td>
                        <td>{r.resource.slice(0, 8)}</td>
                        <td>{r.reason}</td>
                        <td>{r.correlationId.slice(0, 8)}</td>
                      </>
                    )}
                    {editable && "version" in r && (
                      <td>
                        <button
                          disabled={save.isPending}
                          onClick={() => {
                            save.reset();
                            edit(r);
                            window.scrollTo({ top: 0 });
                          }}
                        >
                          Editar · v{r.version}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <footer>
          <button disabled={!page} onClick={() => setPage(page - 1)}>
            Anterior
          </button>
          <button
            disabled={rows.data?.length !== 50}
            onClick={() => setPage(page + 1)}
          >
            Próxima
          </button>
        </footer>
      </section>
    </>
  );
}
