import { useQuery } from "@tanstack/react-query";
import type { components } from "./schema";
import { api } from "./session";
import { routeScene } from "./routeScene";

export const routeRoot = "transport/routes";

export function useRouteHistory(
  tenant: string,
  siteId: string,
  page: number,
  selected: string,
) {
  const scope = ["routes", tenant, siteId];
  const q = "?siteId=" + siteId;
  const history = useQuery({
    queryKey: [...scope, "history", page],
    queryFn: () =>
      api<Required<components["schemas"]["RouteRun"]>[]>(
        routeRoot + q + "&page=" + page,
        tenant,
      ),
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.state === "QUEUED") ? 1000 : 20000,
  });
  const active =
    history.data?.find((r) => r.id === selected) ?? history.data?.[0];
  const detail = useQuery({
    queryKey: [...scope, "detail", active?.id, active?.state],
    enabled: !!active && ["SUCCEEDED", "PARTIAL"].includes(active.state),
    queryFn: async () =>
      routeScene(
        await api<unknown>(routeRoot + "/" + active!.id + q, tenant),
        active!.id,
        siteId,
      ),
    retry: false,
  });
  const error = history.error ?? detail.error;
  return { history, active, detail, error };
}
