import { useEffect, useRef } from "react";
import { openEventStream, tokenStore } from "@/lib/api";
import type { AppNotification, Booking, Emergency, IntegrationEvent, LiveBeds } from "@/types/api";

/**
 * Live updates from the backend (Server-Sent Events). One shared connection per tab, opened
 * while any screen is listening and reconnected automatically. fetch() is used instead of
 * EventSource so the access token goes in a header rather than the URL.
 */

export interface LiveEventMap {
  ready: { channels: string[] };
  notification: AppNotification;
  "beds.updated": { externalId: string; beds: LiveBeds };
  "booking.updated": Booking;
  "emergency.updated": Emergency & { status: Emergency["status"] | "redirected" };
  "admission.updated": { id: string; status: string };
  "integration.event": IntegrationEvent;
  "record.shared": { patientId: string; reason: string; sourceId: string };
}

export type LiveEventType = keyof LiveEventMap;
type Handler = (data: never) => void;

const handlers = new Map<LiveEventType, Set<Handler>>();
let controller: AbortController | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;
// Moving between screens unmounts one listener just before the next mounts; wait before closing
let idleTimer: ReturnType<typeof setTimeout> | null = null;
const IDLE_CLOSE_MS = 5000;

function dispatch(type: string, data: unknown) {
  handlers.get(type as LiveEventType)?.forEach((h) => (h as (d: unknown) => void)(data));
}

function listenerCount() {
  let n = 0;
  handlers.forEach((set) => (n += set.size));
  return n;
}

/** Parses "event: x\ndata: {...}" blocks out of the stream text. */
function parseBlocks(buffer: string, onEvent: (type: string, data: unknown) => void): string {
  const blocks = buffer.split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    let type = "message";
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) type = line.slice(6).trim();
      else if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (!data) continue;
    try {
      onEvent(type, JSON.parse(data).data);
    } catch {
      // ignore a malformed event
    }
  }
  return rest;
}

async function connect() {
  if (controller || !tokenStore.access) return;
  controller = new AbortController();
  const { signal } = controller;
  try {
    const res = await openEventStream(signal);
    if (!res.ok || !res.body) throw new Error(`status ${res.status}`);
    attempt = 0;
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = parseBlocks(buffer + value.replace(/\r\n/g, "\n"), dispatch);
    }
  } catch {
    // network drop or server restart: retried below
  }
  const aborted = signal.aborted;
  controller = null;
  if (!aborted && listenerCount() > 0) {
    attempt += 1;
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, delay);
  }
}

function disconnect() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  controller?.abort();
  controller = null;
}

/** Closes the stream (e.g. on logout). It reopens the next time a screen listens. */
export function closeLiveUpdates() {
  disconnect();
}

/**
 * Calls `handler` for each live event of the given type while the component is mounted.
 * The latest handler is always used, so it can read current state without re-subscribing.
 */
export function useLiveEvent<T extends LiveEventType>(type: T, handler: (data: LiveEventMap[T]) => void) {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    const h = ((data: LiveEventMap[T]) => ref.current(data)) as Handler;
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type)!.add(h);
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    void connect();
    return () => {
      handlers.get(type)!.delete(h);
      if (listenerCount() === 0) {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => listenerCount() === 0 && disconnect(), IDLE_CLOSE_MS);
      }
    };
  }, [type]);
}
