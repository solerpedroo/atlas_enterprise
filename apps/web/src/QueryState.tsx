import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
export function Loading({ children }: { children: ReactNode }) {
  return (
    <div className="loading" role="status">
      {children}
      <i />
      <i />
      <i />
    </div>
  );
}
export function QueryState({
  queries,
}: {
  queries: UseQueryResult<unknown, Error>[];
}) {
  const errors = queries.filter((q) => q.isError);
  if (errors.length)
    return (
      <div className="query-error" role="alert">
        {[...new Set(errors.map((q) => q.error?.message))].join(" ")}
        <button
          disabled={errors.some((q) => q.isFetching)}
          onClick={() => errors.forEach((q) => void q.refetch())}
        >
          Tentar novamente
        </button>
      </div>
    );
  return queries.some((q) => q.isLoading) ? (
    <Loading>Consultando dados…</Loading>
  ) : null;
}
