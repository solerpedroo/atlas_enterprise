import { useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, download } from "./session";
import type { components } from "./schema";
type Snapshot = Required<components["schemas"]["Snapshot"]>;
const stamp = (value: string) =>
  new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
export function Archives({
  tenant,
  sourcePage,
}: {
  tenant: string;
  sourcePage: number;
}) {
  const [page, go] = useState(0);
  const client = useQueryClient();
  const attempt = useRef({ page: -1, key: "" });
  const files = useQuery({
    queryKey: ["files", tenant, page],
    queryFn: () => api<Snapshot[]>("files?page=" + page, tenant),
    refetchInterval: 60000,
  });
  const create = useMutation({
    mutationFn: () => {
      if (attempt.current.page !== sourcePage)
        attempt.current = { page: sourcePage, key: crypto.randomUUID() };
      return api<{ id: string }>(
        "products/exports",
        tenant,
        { page: sourcePage },
        attempt.current.key,
      );
    },
    onSuccess: async () => {
      attempt.current.page = -1;
      go(0);
      await client.invalidateQueries({ queryKey: ["files", tenant] });
      await client.invalidateQueries({
        queryKey: ["catalog", tenant, "audit"],
      });
    },
  });
  const retrieve = useMutation({
    mutationFn: (id: string) =>
      download("files/" + id, tenant, "produtos-" + id + ".csv"),
  });
  return (
    <section className="mb-5">
      <header>
        <h2>Meus arquivos</h2>
        <button
          className="primary"
          disabled={create.isPending}
          onClick={() => create.mutate()}
        >
          Arquivar página {sourcePage + 1}
        </button>
      </header>
      <p>
        O arquivo guarda a página atual do catálogo em CSV por 24 horas. Horário
        de Brasília.
      </p>
      {create.isPending && <p role="status">Gravando arquivo…</p>}
      {create.data && <p role="status">Página arquivada · {create.data.id}</p>}
      {(retrieve.error || create.error) && (
        <p role="alert">{(retrieve.error || create.error)?.message}</p>
      )}
      {files.isPending ? (
        <p>Consultando arquivos…</p>
      ) : files.isError ? (
        <p role="alert">
          {files.error.message}
          <button onClick={() => void files.refetch()}>Tentar novamente</button>
        </p>
      ) : !files.data.length ? (
        <p>Nenhum arquivo disponível.</p>
      ) : (
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                {[
                  "Criado em",
                  "Expira em",
                  "Página",
                  "Tamanho",
                  "SHA-256",
                  "Arquivo",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {files.data.map((f) => (
                <tr key={f.id}>
                  <td>{stamp(f.createdAt)}</td>
                  <td>{stamp(f.expiresAt)}</td>
                  <td>{f.page + 1}</td>
                  <td>{f.byteCount} bytes</td>
                  <td>
                    <details>
                      <summary className="cursor-pointer">
                        {f.sha256.slice(0, 12)}…
                      </summary>
                      <code className="block max-w-xs break-all">
                        {f.sha256}
                      </code>
                    </details>
                  </td>
                  <td>
                    <button
                      disabled={retrieve.isPending}
                      onClick={() => retrieve.mutate(f.id)}
                    >
                      Baixar CSV
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <footer>
        <button disabled={!page} onClick={() => go(page - 1)}>
          Anterior
        </button>
        <small>Página {page + 1}</small>
        <button
          disabled={files.data?.length !== 50}
          onClick={() => go(page + 1)}
        >
          Próxima
        </button>
      </footer>
    </section>
  );
}
