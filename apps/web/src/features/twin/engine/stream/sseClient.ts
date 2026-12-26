import { createParser } from "eventsource-parser";
import { auth } from "../../../../session";
import {
  twinEventV2Schema,
  type FreshnessState,
  type TwinEventV2,
} from "../scene/contract";

export interface TwinStreamOptions {
  path: string;
  tenantId: string;
  initialCursor?: string;
  onEvent: (
    kind: "snapshot" | "change",
    id: string,
    event: TwinEventV2,
  ) => void;
  onStatus: (state: FreshnessState) => void;
  onRevoked?: () => void;
}

/**
 * Authenticated fetch-based SSE client (INT-02, REL3D-01).
 * Sends JWT strictly in Authorization header (never URL query), tracks Last-Event-ID,
 * handles backoff reconnection, and tears down cleanly via AbortController.
 */
export function connectTwinStream(opts: TwinStreamOptions): () => void {
  const controller = new AbortController();
  let cursor = opts.initialCursor;
  let attempts = 0;

  async function loop() {
    while (!controller.signal.aborted) {
      try {
        const user = await auth.getUser();
        if (!user || user.expired) {
          opts.onStatus("OFFLINE");
          opts.onRevoked?.();
          return;
        }
        opts.onStatus(attempts === 0 ? "LIVE" : "RECONNECTING");
        const headers: Record<string, string> = {
          Authorization: `Bearer ${user.access_token}`,
          "X-Tenant-ID": opts.tenantId,
          Accept: "text/event-stream",
        };
        if (cursor) headers["Last-Event-ID"] = cursor;

        const res = await fetch(`/api/v1/${opts.path}`, {
          headers,
          signal: controller.signal,
        });
        if (res.status === 401 || res.status === 403) {
          opts.onStatus("OFFLINE");
          opts.onRevoked?.();
          return;
        }
        if (!res.ok || !res.body) {
          throw new Error(`Stream HTTP ${res.status}`);
        }
        attempts = 0;
        opts.onStatus("LIVE");

        const parser = createParser({
          onEvent(ev) {
            if (ev.event === "revoked") {
              opts.onStatus("OFFLINE");
              opts.onRevoked?.();
              controller.abort();
              return;
            }
            if (ev.event !== "snapshot" && ev.event !== "change") return;
            try {
              const parsed = twinEventV2Schema.parse(JSON.parse(ev.data));
              if (ev.id) cursor = ev.id;
              opts.onEvent(ev.event, ev.id ?? parsed.cursor, parsed);
            } catch {
              // Ignore malformed frames; keep stream alive and mark stale
              opts.onStatus("STALE");
            }
          },
        });

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          parser.feed(decoder.decode(value, { stream: true }));
        }
      } catch {
        if (controller.signal.aborted) return;
        attempts += 1;
        opts.onStatus(attempts > 2 ? "STALE" : "RECONNECTING");
        const delayMs = Math.min(
          8000,
          600 * Math.pow(1.6, Math.min(attempts, 6)),
        );
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  void loop();
  return () => controller.abort();
}
