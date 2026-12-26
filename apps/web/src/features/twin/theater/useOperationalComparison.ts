import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../../../session";
import { z } from "../../../validation";
import type { Membership } from "../../../Jobs";

const reading = z.object({
  tenantId: z.guid(),
  observedAt: z.iso.datetime({ offset: true }),
  scope: z.literal("simulation-inputs-v1"),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});

export function useOperationalComparison(member: Membership) {
  const allowed = ["ADMIN", "PLANNER", "AUDITOR"].includes(member.role);
  const read = async () => {
    const value = reading.parse(
      await api<unknown>("simulation/operational-fingerprint", member.tenantId),
    );
    if (value.tenantId !== member.tenantId)
      throw Error("Organização divergente.");
    return value;
  };
  const initial = useQuery({
    queryKey: ["theater", member.tenantId, "initial-reading"],
    enabled: allowed,
    queryFn: read,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const current = useMutation({ mutationFn: read, retry: false, gcTime: 0 });
  const before =
    allowed && initial.data?.tenantId === member.tenantId ? initial.data : null;
  const after =
    before && current.data?.tenantId === member.tenantId && current.isSuccess
      ? current.data
      : null;
  const equal =
    before && after ? before.fingerprint === after.fingerprint : null;
  const busy = initial.isFetching || current.isPending;
  const status = !allowed
    ? "Sem permissão para comparar"
    : busy
      ? "Consultando o Core…"
      : initial.isError || current.isError
        ? "Leitura indisponível"
        : equal === null
          ? "Referência coletada"
          : equal
            ? "Sem alteração entre leituras"
            : "Alteração detectada entre leituras";
  return {
    report: { before, after, equal },
    status,
    allowed,
    busy,
    compare: () => {
      if (!allowed || busy) return;
      if (!before) void initial.refetch();
      else current.mutate();
    },
  };
}
