import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { EventSourceParserStream } from "eventsource-parser/stream";
import { auth, api } from "./session";
import { change, sceneStore, normalize, type Frame } from "./factoryScene";

export function useFactoryScene(tenant: string, site: string) {
  const [store] = useState(() => sceneStore(site));
  const { live, selected, choose } = useStore(store);
  const [status, setStatus] = useState("Conectando…");
  const [revision, seek] = useState<number>();
  const [past, restore] = useState<Frame>();
  const [error, report] = useState("");
  const path = "manufacturing/scene";
  const url = path + "?siteId=" + site;
  useEffect(() => {
    if (!revision) return;
    let active = true;
    report("");
    void api<unknown>(url + "&revision=" + revision, tenant)
      .then((raw) => {
        const snapshot = normalize(raw, site);
        if (snapshot.revision !== revision)
          throw new Error("Revisão divergente.");
        if (active) restore(snapshot);
      })
      .catch(() => {
        if (active) report("Falha ao recuperar a revisão.");
      });
    return () => {
      active = false;
    };
  }, [revision, url, tenant, site]);
  useEffect(() => {
    const stop = new AbortController();
    let retry = 500,
      timer: number | undefined;
    function revoked() {
      store.getState().clear();
      restore(undefined);
      seek(undefined);
      setStatus("Acesso interrompido");
    }
    async function connect() {
      try {
        const user = await auth.getUser();
        if (stop.signal.aborted) return;
        if (!user || user.expired) return revoked();
        const stream = await fetch(
          "/api/v1/" + path + "/stream?siteId=" + site,
          {
            headers: {
              Authorization: "Bearer " + user.access_token,
              "X-Tenant-ID": tenant,
            },
            signal: AbortSignal.any([stop.signal, AbortSignal.timeout(68000)]),
          },
        );
        if ([401, 403, 404].includes(stream.status)) return revoked();
        if (!stream.ok || !stream.body) throw new Error();
        const reader = stream.body
          .pipeThrough(new TextDecoderStream())
          .pipeThrough(new EventSourceParserStream())
          .getReader();
        try {
          while (!stop.signal.aborted) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value.event === "revoked") return revoked();
            const event = change.parse(JSON.parse(value.data));
            if (event.siteId !== site || String(event.revision) !== value.id)
              throw new Error();
            const before = store.getState().live?.cursor;
            if (
              value.event === "change" &&
              before !== undefined &&
              event.revision <= before
            )
              continue;
            if (
              value.event === "snapshot" ||
              event.revision !== (before ?? -1) + 1
            )
              setStatus("Sincronizando…");
            const raw = await api<unknown>(url, tenant);
            if (stop.signal.aborted) return;
            store.getState().replace(raw);
            if ((store.getState().live?.cursor ?? -1) < event.revision)
              throw new Error();
            retry = 500;
            setStatus("Ao vivo");
          }
        } finally {
          await reader.cancel();
        }
      } catch {
        retry = Math.min(12000, retry * 2);
      }
      if (!stop.signal.aborted) {
        setStatus("Reconectando…");
        timer = window.setTimeout(connect, retry);
      }
    }
    void connect();
    return () => {
      stop.abort();
      window.clearTimeout(timer);
    };
  }, [store, site, tenant, url]);
  return {
    frame: !revision ? live : past?.revision === revision ? past : undefined,
    head: live?.revision ?? 0,
    selected,
    choose,
    status,
    revision,
    seek,
    error: revision ? error : "",
  };
}
