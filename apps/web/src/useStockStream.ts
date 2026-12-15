import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { EventSourceParserStream } from "eventsource-parser/stream";
import { auth } from "./session";

export function useStockStream(tenant: string, site: string) {
  const [status, setStatus] = useState("Conectando…");
  const query = useQueryClient();
  useEffect(() => {
    let cursor = "";
    let delay = 500;
    let timer: number | undefined;
    const stop = new AbortController();
    async function connect() {
      try {
        const user = await auth.getUser();
        if (!user || user.expired || stop.signal.aborted) return;
        const response = await fetch(
          "/api/v1/inventory/stream?siteId=" + encodeURIComponent(site),
          {
            headers: {
              Authorization: "Bearer " + user.access_token,
              "X-Tenant-ID": tenant,
              ...(cursor ? { "Last-Event-ID": cursor } : {}),
            },
            signal: AbortSignal.any([stop.signal, AbortSignal.timeout(70000)]),
          },
        );
        if (
          response.status === 403 ||
          response.status === 404 ||
          response.status === 401
        ) {
          query.removeQueries({ queryKey: ["stock", tenant, site] });
          setStatus("Acesso interrompido");
          await query.invalidateQueries({ queryKey: ["sites", tenant] });
          return;
        }
        if (!response.ok || !response.body) throw new Error();
        setStatus("Ao vivo");
        const reader = response.body
          .pipeThrough(new TextDecoderStream())
          .pipeThrough(new EventSourceParserStream())
          .getReader();
        try {
          while (!stop.signal.aborted) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value.id || !/^\d+$/.test(value.id)) continue;
            if (value.event !== "movement" && value.event !== "snapshot")
              continue;
            if (
              value.event === "movement" &&
              cursor &&
              BigInt(value.id) <= BigInt(cursor)
            )
              continue;
            // Reconsultar a projeção completa também reconcilia eventos agrupados ou ausentes.
            cursor = value.id;
            delay = 500;
            await query.invalidateQueries({
              queryKey: ["stock", tenant, site],
            });
          }
        } finally {
          await reader.cancel();
        }
      } catch {
        if (stop.signal.aborted) return;
        setStatus("Reconectando…");
        delay = Math.min(15000, delay * 2);
      }
      if (!stop.signal.aborted) timer = window.setTimeout(connect, delay);
    }
    void connect();
    return () => {
      stop.abort();
      window.clearTimeout(timer);
    };
  }, [tenant, site, query]);
  return status;
}
