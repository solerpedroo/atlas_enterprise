import { useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import { useLocations } from "./Network";
import type { components } from "./schema";

type Account = Required<components["schemas"]["Account"]>;
export default function Permissions({ tenant }: { tenant: string }) {
  const [page, go] = useState(0);
  const client = useQueryClient();
  const [selected, choose] = useState<Account>();
  const last = useRef({ value: "", key: "" });
  const users = useQuery({
    queryKey: ["permissions", tenant, page],
    queryFn: () => api<Account[]>("permissions?page=" + page, tenant),
  });
  const locations = useLocations(tenant, !!selected);
  const change = useMutation({
    mutationFn: async ({
      account,
      form,
    }: {
      account: Account;
      form: FormData;
    }) => {
      const data = {
        version: account.version,
        enabled: form.has("enabled"),
        role: String(form.get("role")),
        sites: form.getAll("site").map(String),
        reason: String(form.get("reason")).trim(),
      } satisfies components["schemas"]["Delegation"];
      const value = account.subject + JSON.stringify(data);
      if (last.current.value !== value)
        last.current = { value, key: crypto.randomUUID() };
      return api<{ id: string }>(
        "permissions/" + account.subject,
        tenant,
        data,
        last.current.key,
      );
    },
    onSuccess: () => {
      choose(undefined);
      last.current.value = "";
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ["permissions", tenant] });
      await client.invalidateQueries({
        queryKey: ["catalog", tenant, "audit"],
      });
    },
  });
  if (users.isPending) return <p>Consultando vínculos…</p>;
  if (users.isError)
    return (
      <p role="alert">
        {users.error.message}
        <button onClick={() => void users.refetch()}>Tentar novamente</button>
      </p>
    );
  return (
    <section className="mt-5">
      <header>
        <h2>Usuários e permissões</h2>
        <small>Vínculos administráveis · Página {page + 1}</small>
      </header>
      {change.error && (
        <p role="alert">
          {change.error.message} Feche e reabra o vínculo antes de tentar
          novamente.
        </p>
      )}
      {change.data && <p role="status">Permissões atualizadas.</p>}
      {selected ? (
        <div className="detail">
          <div className="flex flex-wrap items-center justify-between">
            <h2>
              {selected.displayName} · v{selected.version}
            </h2>
            <button
              disabled={change.isPending}
              onClick={() => {
                choose(undefined);
                change.reset();
              }}
            >
              Cancelar
            </button>
          </div>
          {locations.isPending ? (
            <p>Consultando escopo…</p>
          ) : locations.isError ? (
            <p role="alert">
              {locations.error.message}
              <button onClick={() => void locations.refetch()}>
                Tentar novamente
              </button>
            </p>
          ) : (
            <form
              className="edit"
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  confirm(
                    "Aplicar as novas permissões de " +
                      selected.displayName +
                      " nesta empresa?",
                  )
                )
                  change.mutate({
                    account: selected,
                    form: new FormData(e.currentTarget),
                  });
              }}
            >
              <label>
                Papel
                <select name="role" defaultValue={selected.role}>
                  <option value="AUDITOR">Auditor</option>
                  <option value="WAREHOUSE">Operador de armazém</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={selected.enabled}
                />
                Vínculo ativo
              </label>
              <fieldset className="col-span-full">
                <legend>Unidades autorizadas</legend>
                <small>
                  Sem seleção, o usuário não acessa o estoque de nenhuma
                  unidade. O catálogo de produtos é comum à empresa.
                </small>
                <div className="mt-3 grid max-h-64 overflow-y-auto gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {locations.data.map((s) => (
                    <label className="flex gap-2 items-center" key={s.id}>
                      <input
                        type="checkbox"
                        name="site"
                        value={s.id}
                        defaultChecked={selected.sites.includes(s.id)}
                      />
                      {s.code} · {s.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label>
                Motivo da alteração
                <input
                  required
                  name="reason"
                  maxLength={200}
                  pattern=".*\S.*"
                />
              </label>
              <button className="primary" disabled={change.isPending}>
                Aplicar permissões
              </button>
            </form>
          )}
        </div>
      ) : (
        <>
          {!users.data.length ? (
            <p>Nenhum vínculo disponível nesta página.</p>
          ) : (
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    {["Conta", "Papel", "Unidades", "Estado", "Ação"].map(
                      (h) => (
                        <th key={h}>{h}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {users.data.map((u) => (
                    <tr key={u.subject}>
                      <td>{u.displayName}</td>
                      <td>
                        {u.role === "AUDITOR"
                          ? "Auditor"
                          : "Operador de armazém"}
                      </td>
                      <td>{u.sites.length}</td>
                      <td>{u.enabled ? "Ativo" : "Suspenso"}</td>
                      <td>
                        <button
                          onClick={() => {
                            change.reset();
                            choose(u);
                          }}
                        >
                          Gerenciar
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
            <button
              disabled={users.data.length < 50}
              onClick={() => go(page + 1)}
            >
              Próxima
            </button>
          </footer>
        </>
      )}
    </section>
  );
}
