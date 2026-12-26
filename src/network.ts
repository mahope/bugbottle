/**
 * The requests that failed or dragged, kept next to the console buffer.
 *
 * "The save button does nothing" is a different report when it arrives with
 * the 500 from `POST /api/orders` that caused it. The console buffer only sees
 * what the application chose to log; a failed request is often logged nowhere
 * at all, and a slow one never is.
 *
 * By default only the interesting ones are kept: a status of 400 or more, a
 * request that failed before it got a status, and anything slower than
 * `slowMs`. A successful, fast request is noise — it would evict the entry
 * that explains the report. `all: true` records everything for the sessions
 * where that is what you want.
 *
 * Recorded: method, URL, status, duration. Never recorded: request or response
 * bodies, and never headers — that is where tokens and personal data live, and
 * a bug report is not the place for either. The URL keeps its path and query,
 * with sensitive query values redacted by `scrubUrl`; a cross-origin URL keeps
 * its origin, because which host failed is half the answer.
 *
 * This is a separate entry point (`bugbottle/network`) so an application that
 * does not import it does not carry it, and it stays under 1.2 kB gzipped.
 */

import { registerNetworkSource } from "./registry.ts";
import { MAX_NETWORK_ENTRIES, type NetworkEntry } from "./report-core.ts";
import { scrubUrl } from "./scrub.ts";

export type { NetworkEntry };

export type NetworkOptions = {
  /** How many requests to keep. Oldest are dropped first. Default 30. */
  maxEntries?: number;
  /** A request slower than this is kept even when it succeeded. Default 2000 ms. */
  slowMs?: number;
  /** Record every request, not only the failed and the slow ones. Default false. */
  all?: boolean;
  /**
   * Where the reports go. Requests to it are never recorded — a report that
   * describes its own delivery is a mirror, not evidence.
   */
  endpoint?: string;
  /** Skip a request entirely, by URL. Replaces the endpoint check when given. */
  ignore?: (url: string) => boolean;
  /**
   * Inspect, change or drop each entry before it is recorded. Return null to
   * drop it. This runs before anything is stored, so it is the right place to
   * redact a path or refuse a whole host.
   */
  beforeRequest?: (entry: NetworkEntry) => NetworkEntry | null;
};

/** The bits of XMLHttpRequest the patch needs, so a fake one is enough to test it. */
type XhrLike = {
  status?: number;
  readyState?: number;
  addEventListener: (type: string, fn: () => void) => void;
};

type XhrConstructor = {
  prototype: {
    open: (this: XhrLike, method: string, url: string, ...rest: unknown[]) => void;
    send: (this: XhrLike, body?: unknown) => void;
  };
};

let buffer: NetworkEntry[] = [];
let initialised = false;
let maxEntries = MAX_NETWORK_ENTRIES;
let slowMs = 2000;
let recordAll = false;
let beforeRequest: ((entry: NetworkEntry) => NetworkEntry | null) | null = null;
let shouldIgnore: ((url: string) => boolean) | null = null;

/** One undo per thing `initNetwork` patched, so reset cannot forget one. */
let undo: (() => void)[] = [];

/**
 * Which run of `initNetwork` a patch belongs to. A request that is still in
 * flight when `resetNetwork` is called settles afterwards and calls back into
 * a patch that no longer speaks for anyone; comparing the era it was made in
 * against the current one keeps that late answer out of the buffer — including
 * out of the buffer of a later `initNetwork`, which is a different session and
 * must not inherit the previous one's stragglers.
 */
let generation = 0;

/**
 * Path and query for a same-origin request, the whole thing minus the fragment
 * for a cross-origin one. Which host failed is half the answer when the call
 * went somewhere else; when it did not, the origin is the page's own and says
 * nothing. The fragment is left out either way — it is the part of a URL that
 * applications habitually put identifiers in.
 *
 * Takes whatever `fetch` was handed: a string, a `URL`, or a `Request`.
 */
function urlOf(raw: unknown): string {
  const input =
    typeof raw === "string" ? raw : String((raw as { url?: unknown } | null)?.url ?? raw ?? "");
  try {
    const parsed = new URL(input, globalThis.location?.href);
    const path = parsed.pathname + parsed.search;
    return parsed.origin === globalThis.location?.origin ? path : parsed.origin + path;
  } catch {
    return input.split("#")[0] ?? "";
  }
}

function methodOf(raw: unknown, init: unknown): string {
  const method =
    (init as { method?: unknown } | null)?.method ?? (raw as { method?: unknown } | null)?.method;
  return (typeof method === "string" ? method : "GET").toUpperCase();
}

/**
 * Whether an entry is worth keeping. A fast 200 is the request that worked,
 * and there are hundreds of those in any session.
 */
function isInteresting(status: number, ms: number, error: boolean): boolean {
  return recordAll || error || status >= 400 || ms > slowMs;
}

function record(method: string, raw: unknown, status: number, ms: number, error: boolean): void {
  // Nothing is recording, so there is nothing to record into. A patch that
  // another library wrapped may outlive `resetNetwork` and keep calling here.
  if (!initialised) return;
  if (!isInteresting(status, ms, error)) return;
  const url = urlOf(raw);
  if (shouldIgnore) {
    try {
      if (shouldIgnore(url)) return;
    } catch {
      // An `ignore` that throws cannot say yes, and a request the caller may
      // have meant to hide is not one to record on a guess. Drop it.
      return;
    }
  }
  const entry: NetworkEntry = {
    ts: new Date().toISOString(),
    method,
    url: scrubUrl(url),
    status,
    ms: Math.round(ms),
  };
  if (error) entry.error = true;
  let kept: NetworkEntry | null = entry;
  if (beforeRequest) {
    try {
      kept = beforeRequest(entry);
    } catch {
      // `record` is reached from the host's own request handling. A hook that
      // cannot decide is read the same way as one that returned null: the
      // entry is dropped, and the application carries on.
      return;
    }
  }
  if (!kept) return;
  buffer.push(kept);
  if (buffer.length > maxEntries) buffer = buffer.slice(-maxEntries);
}

/**
 * How many entries to keep, given what the caller asked for. `slice(-0)` is
 * the whole array and `slice(-NaN)` is too, so an unchecked 0 or NaN removes
 * the bound instead of tightening it. An explicit 0 means "record nothing";
 * anything else that is not a finite positive number falls back to the default.
 */
function resolveMaxEntries(requested: number | undefined): number {
  if (requested === 0) return 0;
  return typeof requested === "number" && Number.isFinite(requested) && requested > 0
    ? Math.max(1, Math.floor(requested))
    : MAX_NETWORK_ENTRIES;
}

/**
 * The default `ignore`: the endpoint the reports themselves go to, matched on
 * everything but the query string, so a differing `?retry=2` does not let it
 * through. Both sides have been through `urlOf` by the time they are compared.
 */
function ignoreEndpoint(endpoint: string): (url: string) => boolean {
  const target = urlOf(endpoint).split("?")[0];
  return (url) => url.split("?")[0] === target;
}

function patchFetch(): void {
  const original = globalThis.fetch;
  if (typeof original !== "function") return;
  const era = generation;
  const patched: typeof globalThis.fetch = function (this: unknown, input, init) {
    const started = Date.now();
    // Let the host validate and dispatch before diagnostic getters are read.
    const pending = original.call(globalThis, input, init);
    let method: string | undefined;
    try {
      method = methodOf(input, init);
    } catch {
      // Unreadable diagnostic metadata drops the evidence, never the request.
    }
    // The original is always called, and its result is always handed back
    // untouched. Whatever this module does with the timing, the host sees the
    // fetch it wrote — including its rejections, rethrown as they were.
    return pending.then(
      (response) => {
        try {
          if (era === generation && method !== undefined)
            record(method, input, response.status, Date.now() - started, false);
        } catch {
          // Recording must not replace the host's response.
        }
        return response;
      },
      (err: unknown) => {
        try {
          if (era === generation && method !== undefined)
            record(method, input, 0, Date.now() - started, true);
        } catch {
          // Preserve the original rejection even when URL extraction fails.
        }
        throw err;
      },
    );
  };
  globalThis.fetch = patched;
  undo.push(() => {
    // Only if it is still ours: another library may have wrapped our patch
    // after we installed it, and putting the original back over the top of
    // that wrapper would silently uninstall a stranger's instrumentation.
    // Leaving the wrapper in place costs nothing — `record` no-ops once
    // `initialised` is false — whereas breaking it costs somebody their logs.
    if (globalThis.fetch === patched) globalThis.fetch = original;
  });
}

function patchXhr(): void {
  const ctor = globalThis.XMLHttpRequest as unknown as XhrConstructor | undefined;
  if (!ctor?.prototype?.open) return;
  const proto = ctor.prototype;
  const openOriginal = proto.open;
  const sendOriginal = proto.send;
  // WeakMaps rather than properties on the instance: the host's object is not
  // ours to add fields to, and a request that is never sent is collected as if
  // this module had never seen it. What `open` announced is kept apart from
  // what `send` started, because opening an object again can fail and leave the
  // request already in flight to finish as itself (#212).
  type Pending = { method: string; url: string; started: number };
  const opened = new WeakMap<XhrLike, Pending | undefined>();
  const sent = new WeakMap<XhrLike, Pending | undefined>();
  const era = generation;

  /**
   * Records the request `send` started, once, if it has ended: `readyState` is
   * 4, or 0 when a handler aborted it afterwards. In between, the object is
   * already on its way with the next one.
   */
  const settle = (xhr: XhrLike) => {
    const request = sent.get(xhr);
    if (!request || era !== generation || xhr.readyState! % 4) return;
    sent.set(xhr, undefined);
    const status = Number(xhr.status) || 0;
    record(request.method, request.url, status, Date.now() - request.started, !status);
  };

  proto.open = function (method, url, ...rest) {
    // A retry from an `error` or `load` handler opens the object before its
    // `loadend`, and takes the status with it.
    settle(this);
    const previous = opened.get(this);
    // Set before the call: `readystatechange` fires inside it, and a handler
    // may send from there.
    opened.set(this, { method: String(method).toUpperCase(), url: String(url), started: 0 });
    try {
      return openOriginal.call(this, method, url, ...rest);
    } catch (err) {
      opened.set(this, previous);
      throw err;
    }
  };

  proto.send = function (body) {
    const request = opened.get(this);
    if (request) {
      opened.delete(this);
      request.started = Date.now();
      // An XMLHttpRequest is reusable: the same object can be opened and sent
      // again and again. One `loadend` listener per `send` meant the second
      // request reported itself twice and the third three times, so it is
      // registered once per instance. `loadend` fires for load, error, abort
      // and timeout alike.
      if (!sent.has(this)) this.addEventListener("loadend", () => settle(this));
      sent.set(this, request);
    }
    try {
      return sendOriginal.call(this, body);
    } catch (err) {
      // A synchronous request that fails throws instead of firing `loadend`.
      settle(this);
      throw err;
    }
  };

  const patchedOpen = proto.open;
  const patchedSend = proto.send;
  undo.push(() => {
    // Same reasoning as `fetch`: restore only what is still ours.
    if (proto.open === patchedOpen) proto.open = openOriginal;
    if (proto.send === patchedSend) proto.send = sendOriginal;
  });
}

/**
 * Starts recording. Call it as early as your app can manage — a request that
 * finished before this is not in the buffer.
 *
 * Safe to call more than once; only the first call patches anything. Nothing
 * here throws in a server-rendered pass: without `fetch` or `XMLHttpRequest`
 * there is simply nothing to patch. `maxEntries: 0` records nothing and
 * patches nothing at all, since a buffer that throws every entry away is pure
 * cost.
 *
 * Returns the stop, `resetNetwork`, so a caller can unpatch what it patched
 * without importing a second name. Every `init*` in the package returns its
 * own; the call that patched nothing returns it too, and calling it is
 * harmless.
 */
export function initNetwork(options: NetworkOptions = {}): () => void {
  if (initialised) return resetNetwork;
  const cap = resolveMaxEntries(options.maxEntries);
  if (cap === 0) return resetNetwork;
  initialised = true;
  // A fresh session starts empty, whatever a previous one left behind.
  buffer = [];
  maxEntries = cap;
  slowMs =
    typeof options.slowMs === "number" && Number.isFinite(options.slowMs) && options.slowMs >= 0
      ? options.slowMs
      : 2000;
  recordAll = options.all === true;
  beforeRequest = options.beforeRequest ?? null;
  shouldIgnore = options.ignore ?? (options.endpoint ? ignoreEndpoint(options.endpoint) : null);

  patchFetch();
  patchXhr();

  registerNetworkSource(getNetwork);
  return resetNetwork;
}

/** A copy of what has been recorded so far, oldest first. */
export function getNetwork(): NetworkEntry[] {
  return buffer.map((entry) => ({ ...entry }));
}

/** Whether `initNetwork` has run and not been reset since. */
export function isNetworkActive(): boolean {
  return initialised;
}

/**
 * Empties the buffer and puts `fetch` and `XMLHttpRequest` back as they were —
 * but only where they are still ours. Another library may have wrapped our
 * patch after `initNetwork` ran, and assigning the original over the top of
 * that wrapper would uninstall somebody else's instrumentation without saying
 * so. A wrapper we cannot safely remove is left where it is instead; it goes
 * on calling a `record` that does nothing, which costs a function call and
 * nothing else.
 *
 * A request still in flight when this is called settles into no buffer at all,
 * not even the one a later `initNetwork` opens.
 */
export function resetNetwork(): void {
  buffer = [];
  generation += 1;
  registerNetworkSource(null);
  for (const step of undo) step();
  undo = [];
  beforeRequest = null;
  shouldIgnore = null;
  maxEntries = MAX_NETWORK_ENTRIES;
  slowMs = 2000;
  recordAll = false;
  initialised = false;
}
