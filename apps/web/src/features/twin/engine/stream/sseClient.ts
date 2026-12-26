import { EventSourceParserStream } from "eventsource-parser/stream";
import { auth } from "../../../../session";
import {
  twinEventV2Schema,
  twinSnapshotV2Schema,
  type FreshnessState,
  type TwinEventV2,
  type TwinSnapshotV2,
} from "../scene/contract";

interface TwinStreamOptions {
  siteId: string;
  tenantId: string;
  sceneType: string;
  onEvent: (
    kind: "snapshot" | "change",
    id: string,
    event: TwinEventV2,
  ) => "advance" | "refresh" | "ignore";
  onSnapshot: (data: TwinSnapshotV2) => void;
  onStatus: (state: FreshnessState) => void;
  onRevoked: () => void;
}

class AccessLost extends Error {}

/** An invalidation is not an acknowledgement. Resume from the last applied snapshot. */
export function connectTwinStream(opts: TwinStreamOptions): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  let cursor: number | undefined;
  let failures = 0;
  let awaitingProjection = false;
  let retry: number | undefined;
  const root = "/api/v1/twin/scenes/" + opts.siteId;

  async function read(stream: boolean) {
    const user = await auth.getUser();
    signal.throwIfAborted();
    if (!user || user.expired) throw new AccessLost();
    const headers = new Headers({
      Authorization: "Bearer " + user.access_token,
      "X-Tenant-ID": opts.tenantId,
      Accept: stream ? "text/event-stream" : "application/json",
    });
    if (stream && cursor !== undefined)
      headers.set("Last-Event-ID", String(cursor));
    const query = opts.sceneType
      ? "?sceneType=" + encodeURIComponent(opts.sceneType)
      : "";
    const res = await fetch(root + (stream ? "/stream" : "/snapshot" + query), {
      headers,
      cache: "no-store",
      signal: AbortSignal.any([
        signal,
        AbortSignal.timeout(stream ? 65000 : 10000),
      ]),
    });
    signal.throwIfAborted();
    if ([401, 403, 404].includes(res.status)) throw new AccessLost();
    if (!res.ok || !res.body) throw Error("Projeção indisponível");
    return res;
  }

  async function refresh(minimum: number) {
    const snapshot = twinSnapshotV2Schema.parse(
      await (await read(false)).json(),
    );
    signal.throwIfAborted();
    const next = Number(snapshot.cursor);
    if (
      snapshot.siteId !== opts.siteId ||
      snapshot.tenantId !== opts.tenantId ||
      snapshot.context !== "OPERATIONAL" ||
      snapshot.runId != null ||
      snapshot.sceneId !==
        snapshot.sceneType.toLowerCase() + "/" + opts.siteId ||
      (opts.sceneType && snapshot.sceneType !== opts.sceneType) ||
      !Number.isSafeInteger(next) ||
      next < minimum
    )
      throw Error("Projeção incompatível");
    opts.onSnapshot(snapshot);
    cursor = next;
    awaitingProjection = false;
    failures = 0;
  }

  async function connect() {
    try {
      if (cursor === undefined) await refresh(0);
      const res = await read(true);
      const reader = res
        .body!.pipeThrough(new TextDecoderStream())
        .pipeThrough(
          new EventSourceParserStream({
            onError: "terminate",
            maxBufferSize: 65536,
          }),
        )
        .getReader();
      try {
        // Opening a new connection does not settle an earlier invalidation.
        if (!awaitingProjection) opts.onStatus("LIVE");
        while (!signal.aborted) {
          const { done, value } = await reader.read();
          signal.throwIfAborted();
          if (done) break;
          if (value.event === "revoked") throw new AccessLost();
          if (value.event !== "snapshot" && value.event !== "change")
            throw Error("Evento desconhecido");
          const event = twinEventV2Schema.parse(JSON.parse(value.data));
          if (
            event.tenantId !== opts.tenantId ||
            event.siteId !== opts.siteId ||
            event.aggregateId !== "site/" + opts.siteId ||
            event.context !== "OPERATIONAL" ||
            event.cursor !== String(event.sequence) ||
            value.id !== event.cursor ||
            event.eventId !==
              opts.tenantId + "/" + event.aggregateId + "/" + event.cursor
          )
            throw Error("Evento incompatível");
          if (opts.onEvent(value.event, value.id, event) === "ignore") continue;
          awaitingProjection = true;
          opts.onStatus("STALE");
          await refresh(event.sequence);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof AccessLost) {
        opts.onRevoked();
        opts.onStatus("OFFLINE");
        return;
      }
      failures++;
    }
    if (!signal.aborted) {
      opts.onStatus(failures ? "STALE" : "RECONNECTING");
      retry = window.setTimeout(
        connect,
        Math.min(8000, 500 * 2 ** Math.min(failures, 4)),
      );
    }
  }
  opts.onStatus("RECONNECTING");
  void connect();
  return () => {
    controller.abort();
    window.clearTimeout(retry);
  };
}
