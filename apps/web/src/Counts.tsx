import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useRef } from "react";
import type { Membership } from "./Jobs";
import type { components } from "./schema";
import { api } from "./session";
type Count = Required<components["schemas"]["Session"]>;
type Balance = Required<components["schemas"]["Balance"]>;
const labels: Record<string, string> = {
  OPEN: "Em contagem",
  COUNTED: "Aguardando aprovação",
  STALE: "Obsoleta · faça uma nova contagem",
  RECONCILED: "Reconciliada",
};
export function Counts({
  siteId,
  balance,
  member,
}: {
  siteId: string;
  balance: Balance;
  member: Membership;
}) {
  const [reason, explain] = useState("");
  const [amount, enter] = useState("");
  const tenant = member.tenantId;
  const query = useQueryClient();
  const prefix = ["stock", tenant, siteId];
  const counts = useQuery({
    queryKey: [...prefix, "counts", balance.id],
    queryFn: () =>
      api<Count[]>(
        "inventory/counts?siteId=" + siteId + "&stockId=" + balance.id,
        tenant,
      ),
  });
  const latest = counts.data?.[0];
  const admin = member.role === "ADMIN";
  const operator = member.role === "WAREHOUSE";
  const open = latest?.state === "OPEN";
  const waiting = latest?.state === "COUNTED";
  const pending = useRef({ body: "", key: "" });
  const save = useMutation({
    mutationFn: async () => {
      const action = waiting ? "reconcile" : "observe";
      const path =
        "inventory/counts" +
        (waiting || open ? "/" + latest?.id + "/" + action : "");
      const body = waiting
        ? {
            siteId,
            reason,
            reservationId: latest.pickingReservation ?? undefined,
          }
        : open
          ? { siteId, counted: Number(amount), reason }
          : { siteId, stockId: balance.id };
      const signature = path + JSON.stringify(body);
      if (signature !== pending.current.body)
        pending.current = { body: signature, key: crypto.randomUUID() };
      await api(path, tenant, body, pending.current.key);
      pending.current.body = "";
    },
    onSuccess: () => {
      explain("");
      enter("");
    },
    onSettled: () => query.invalidateQueries({ queryKey: prefix }),
  });
  return (
    <section className="mb-5">
      <header>
        <h2>
          Contagem cíclica · {balance.sku} / {balance.lot}
        </h2>
        <small>
          {counts.isPending
            ? "Consultando…"
            : latest
              ? labels[latest.state]
              : "Sem contagens"}
        </small>
      </header>
      {counts.isError ? (
        <p role="alert">{counts.error.message}</p>
      ) : (
        counts.isSuccess && (
          <>
            {waiting && (
              <p>
                Físico na abertura {latest.expected} · Contado {latest.counted}{" "}
                · Diferença {latest.counted - latest.expected} {balance.uom} ·{" "}
                {latest.reason}
              </p>
            )}
            {waiting && latest.pickingReservation && (
              <p role="alert">
                A falta de separação libera a reserva inteira{" "}
                {latest.pickingReservation}, inclusive parcelas já separadas, ao
                aprovar o ajuste.
              </p>
            )}
            {((operator && !waiting) || (admin && waiting)) && (
              <form
                className="m-0 border-0"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (
                    !waiting ||
                    confirm(
                      "Aprovar o ajuste de " +
                        (latest.counted - latest.expected) +
                        " " +
                        balance.uom +
                        " no saldo físico" +
                        (latest.pickingReservation
                          ? " e liberar a reserva inteira"
                          : "") +
                        "?",
                    )
                  )
                    save.mutate();
                }}
              >
                {open && (
                  <label>
                    Quantidade contada
                    <input
                      required
                      type="number"
                      min="0"
                      step="1"
                      value={amount}
                      onChange={(e) => enter(e.target.value)}
                    />
                  </label>
                )}
                {(waiting || open) && (
                  <label>
                    Motivo da contagem
                    <input
                      required
                      maxLength={200}
                      value={reason}
                      onChange={(e) => explain(e.target.value)}
                    />
                  </label>
                )}
                <button className="primary" disabled={save.isPending}>
                  {waiting
                    ? "Aprovar reconciliação"
                    : open
                      ? "Registrar contagem"
                      : "Iniciar contagem"}
                </button>
              </form>
            )}
            {save.error && <p role="alert">{save.error.message}</p>}
          </>
        )
      )}
    </section>
  );
}
