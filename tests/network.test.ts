import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  initNetwork,
  getNetwork,
  resetNetwork,
  isNetworkActive,
} from "../src/network.ts";
import { buildReport } from "../src/send.ts";
import { normaliseNetwork, MAX_NETWORK_ENTRIES } from "../src/report-core.ts";
import { toMarkdown } from "../src/markdown.ts";
import { scrubReport } from "../src/scrub.ts";

/**
 * Node has `fetch` but no `XMLHttpRequest` and no `location`, so both are
 * stood up by hand — the same trick `breadcrumbs.test.ts` uses for `document`
 * and `history`. The fake `fetch` answers whatever the test asked for; the
 * fake `XMLHttpRequest` is an EventTarget, which is all the patch needs.
 */
type Globals = {
  fetch?: unknown;
  XMLHttpRequest?: unknown;
  location?: unknown;
};

type Answer = { status?: number; delayMs?: number; reject?: unknown };

type Browser = {
  /** The fake `fetch` as it was before `initNetwork` patched anything. */
  original: typeof globalThis.fetch;
  /** What every following call answers with. */
  answer: (next: Answer) => void;
  /** The calls the fake actually saw, so the host contract can be checked. */
  calls: string[];
  Xhr: FakeXhrConstructor;
};

type FakeXhr = EventTarget & {
  status: number;
  /** How many listeners the patch has hung on this instance. */
  listeners: number;
  open(method: string, url: string): void;
  send(body?: unknown): void;
  /** Ends the request the way the browser would, through `loadend`. */
  finish(status: number, afterMs?: number): Promise<void>;
};

type FakeXhrConstructor = new () => FakeXhr;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withBrowser(fn: (env: Browser) => Promise<void> | void): Promise<void> | void {
  const g = globalThis as Globals;
  const previousFetch = g.fetch;
  const calls: string[] = [];
  let next: Answer = { status: 200 };

  const fakeFetch = async (input: unknown, init?: unknown) => {
    calls.push(String((init as { method?: string } | undefined)?.method ?? "GET") + " " + String(input));
    if (next.delayMs) await delay(next.delayMs);
    if (next.reject) throw next.reject;
    return { status: next.status ?? 200, ok: (next.status ?? 200) < 400 };
  };

  class Xhr extends EventTarget {
    status = 0;
    method = "";
    url = "";
    /** Counted, because a listener per `send` is exactly the bug to catch. */
    listeners = 0;
    override addEventListener(type: string, fn: EventListenerOrEventListenerObject | null): void {
      this.listeners += 1;
      super.addEventListener(type, fn);
    }
    open(method: string, url: string): void {
      this.method = method;
      this.url = url;
    }
    send(_body?: unknown): void {
      // A real XMLHttpRequest sends; this one waits to be told how it ended.
    }
    async finish(status: number, afterMs = 0): Promise<void> {
      if (afterMs) await delay(afterMs);
      this.status = status;
      this.dispatchEvent(new Event("loadend"));
    }
  }

  g.fetch = fakeFetch;
  g.XMLHttpRequest = Xhr;
  g.location = { href: "https://app.example/orders/1", origin: "https://app.example" };

  const done = () => {
    g.fetch = previousFetch;
    delete g.XMLHttpRequest;
    delete g.location;
  };

  let result: Promise<void> | void;
  try {
    result = fn({
      original: fakeFetch as unknown as typeof globalThis.fetch,
      answer: (a) => {
        next = a;
      },
      calls,
      Xhr: Xhr as unknown as FakeXhrConstructor,
    });
  } catch (err) {
    done();
    throw err;
  }
  return result instanceof Promise ? result.finally(done) : done();
}

afterEach(() => resetNetwork());

for (const metadata of ["method", "init method", "url", "conversion", "status"] as const) {
  for (const rejects of [false, true]) {
    test(`throwing ${metadata} metadata preserves fetch ${rejects ? "rejection" : "response"}`, async () => {
      await withBrowser(async () => {
        const diagnosticError = new Error("metadata unavailable");
        const failure = new TypeError("host fetch failed");
        const response = { status: 200 } as Response;
        const options = metadata === "init method" ? {
          get method(): string { throw diagnosticError; },
        } : undefined;
        const input = {
          get method() {
            if (metadata === "method") throw diagnosticError;
            return "POST";
          },
          get url() {
            if (metadata === "url") throw diagnosticError;
            return metadata === "conversion" ? {
              toString() { throw diagnosticError; },
            } : "/api/orders";
          },
        } as unknown as Request;
        if (metadata === "status") {
          Object.defineProperty(response, "status", { get() { throw diagnosticError; } });
        }
        let calls = 0;
        globalThis.fetch = ((actual, init) => {
          calls += 1;
          assert.equal(actual, input);
          assert.equal(init, options);
          return rejects ? Promise.reject(failure) : Promise.resolve(response);
        }) as typeof fetch;
        initNetwork({ all: true });
        if (rejects) {
          await assert.rejects(() => fetch(input, options), (error) => error === failure);
        } else {
          assert.equal(await fetch(input, options), response);
        }
        assert.equal(calls, 1);
        assert.equal(getNetwork().length, metadata === "status" && rejects ? 1 : 0);
        resetNetwork();
      });
    });
  }
}

test("native fetch retains request validation when method extraction throws", async () => {
  const nativeFetch = globalThis.fetch;
  const failure = new Error("invalid method getter");
  const options = { get method(): string { throw failure; } };
  await assert.rejects(() => nativeFetch("https://app.example/", options), (err) => err === failure);
  initNetwork({ all: true });
  await assert.rejects(() => fetch("https://app.example/", options), (err) => err === failure);
  assert.deepEqual(getNetwork(), []);
});

test("native Request and URL inputs retain recording and query redaction", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({ all: true });
    answer({ status: 200 });
    await fetch(new Request("https://app.example/api/orders?token=example", { method: "PUT" }));
    await fetch(new URL("https://app.example/api/orders?token=example"));
    assert.deepEqual(getNetwork().map(({ method, url }) => ({ method, url })), [
      { method: "PUT", url: "/api/orders?token=[redacted]" },
      { method: "GET", url: "/api/orders?token=[redacted]" },
    ]);
  });
});

test("native fetch reads method before diagnostic getters can change validation", async () => {
  let reads = 0;
  const options = {
    get method(): string {
      if (++reads > 1) throw new Error("diagnostic read failed");
      return "GET";
    },
  };
  initNetwork({ all: true });
  const response = await fetch("data:text/plain,ok", options);
  assert.equal(await response.text(), "ok");
  assert.deepEqual(getNetwork(), []);
});

test("a fast, successful request is not recorded", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    answer({ status: 200 });
    await fetch("/api/orders");
    assert.equal(getNetwork().length, 0, "the requests that worked are not the story");
  });
});

test("a failed request is recorded with its method, url, status and duration", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    answer({ status: 500 });
    await fetch("/api/orders", { method: "post" });
    const entries = getNetwork();
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.method, "POST", "the method is recorded upper case");
    assert.equal(entries[0]?.url, "/api/orders");
    assert.equal(entries[0]?.status, 500);
    assert.equal(typeof entries[0]?.ms, "number");
    assert.ok(!Number.isNaN(Date.parse(entries[0]?.ts ?? "")), "each entry is timestamped");
  });
});

test("a slow but successful request is recorded", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({ slowMs: 0 });
    answer({ status: 200, delayMs: 8 });
    await fetch("/api/report");
    const entries = getNetwork();
    assert.equal(entries.length, 1, "slow is a symptom even when the status is 200");
    assert.equal(entries[0]?.status, 200);
    assert.ok((entries[0]?.ms ?? 0) > 0);
  });
});

test("a network failure is recorded as status 0 and rethrown unchanged", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    const failure = new TypeError("Failed to fetch");
    answer({ reject: failure });
    await assert.rejects(
      () => fetch("/api/orders"),
      (err) => err === failure,
      "the host sees exactly the error its fetch produced",
    );
    const entry = getNetwork()[0];
    assert.equal(entry?.status, 0);
    assert.equal(entry?.error, true);
  });
});

test("all: true records the successful requests too", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({ all: true });
    answer({ status: 200 });
    await fetch("/api/orders");
    await fetch("/api/customers");
    assert.equal(getNetwork().length, 2);
  });
});

test("the ring buffer keeps the most recent entries only", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({ all: true, maxEntries: 3 });
    answer({ status: 200 });
    for (let i = 0; i < 6; i++) await fetch(`/api/${i}`);
    const urls = getNetwork().map((e) => e.url);
    assert.deepEqual(urls, ["/api/3", "/api/4", "/api/5"]);
  });
});

test("a maxEntries that is not a number falls back to the default bound", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({ all: true, maxEntries: Number.NaN });
    answer({ status: 200 });
    for (let i = 0; i < MAX_NETWORK_ENTRIES + 3; i++) await fetch(`/api/${i}`);
    assert.equal(getNetwork().length, MAX_NETWORK_ENTRIES, "NaN must not remove the bound");
  });
});

test("maxEntries: 0 records nothing and patches nothing", async () => {
  await withBrowser(async ({ answer, original }) => {
    initNetwork({ maxEntries: 0 });
    assert.equal(isNetworkActive(), false, "there is nothing to be active for");
    assert.equal(globalThis.fetch, original, "an inert recorder does not patch fetch");
    answer({ status: 500 });
    await fetch("/api/orders");
    assert.equal(getNetwork().length, 0);
  });
});

test("reset puts fetch and XMLHttpRequest back as it found them", async () => {
  await withBrowser(async ({ original, Xhr }) => {
    const openBefore = Xhr.prototype.open;
    const sendBefore = Xhr.prototype.send;
    initNetwork();
    assert.notEqual(globalThis.fetch, original, "the patch is in place while recording");
    resetNetwork();
    assert.equal(globalThis.fetch, original);
    assert.equal(Xhr.prototype.open, openBefore);
    assert.equal(Xhr.prototype.send, sendBefore);
    assert.equal(isNetworkActive(), false);
  });
});

test("beforeRequest returning null drops the entry", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({ beforeRequest: (entry) => (entry.url.startsWith("/admin") ? null : entry) });
    answer({ status: 500 });
    await fetch("/admin/users");
    await fetch("/api/orders");
    assert.deepEqual(getNetwork().map((e) => e.url), ["/api/orders"]);
  });
});

test("beforeRequest may rewrite the entry", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({
      beforeRequest: (entry) => ({ ...entry, url: entry.url.replace(/\/\d+/, "/:id") }),
    });
    answer({ status: 404 });
    await fetch("/api/orders/42");
    assert.equal(getNetwork()[0]?.url, "/api/orders/:id");
  });
});

test("a beforeRequest that throws drops the entry and never reaches the caller", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({
      beforeRequest: () => {
        throw new Error("hook is broken");
      },
    });
    answer({ status: 500 });
    const response = await fetch("/api/orders");
    assert.equal(response.status, 500, "the host still gets its response");
    assert.equal(getNetwork().length, 0, "a hook that cannot decide drops the entry");
  });
});

test("an ignore that throws drops the entry rather than guessing", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({
      ignore: () => {
        throw new Error("ignore is broken");
      },
    });
    answer({ status: 500 });
    await fetch("/api/orders");
    assert.equal(getNetwork().length, 0);
  });
});

test("requests to the report endpoint itself are skipped", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({ endpoint: "/api/bug-reports" });
    answer({ status: 500 });
    await fetch("/api/bug-reports?retry=2", { method: "POST" });
    await fetch("/api/orders");
    assert.deepEqual(getNetwork().map((e) => e.url), ["/api/orders"]);
  });
});

test("sensitive query values are redacted, ordinary ones are kept", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    answer({ status: 500 });
    await fetch("/api/orders?tab=notes&token=sk-live-9f2&page=2");
    assert.equal(getNetwork()[0]?.url, "/api/orders?tab=notes&token=[redacted]&page=2");
  });
});

test("encoded query credentials cannot reach a report through network evidence", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    answer({ status: 500 });
    await fetch("/api?%74oken%=synthetic-credential&safe=1&%74oken%FF=synthetic-repeat#section");
    const report = buildReport({ type: "bug", message: "Request failed", scrub: scrubReport });
    assert.equal(report.network?.[0]?.url, "/api?%74oken%=[redacted]&safe=1&%74oken%FF=[redacted]");
    assert.ok(!JSON.stringify(report).includes("synthetic-"));
  });
});

test("a cross-origin request keeps its origin, a same-origin one does not", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork({ all: true });
    answer({ status: 200 });
    await fetch("https://api.stripe.com/v1/charges#section");
    await fetch("https://app.example/api/orders");
    assert.deepEqual(getNetwork().map((e) => e.url), [
      "https://api.stripe.com/v1/charges",
      "/api/orders",
    ]);
  });
});

test("a Request object is read for its method and url", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    answer({ status: 503 });
    await fetch({ url: "/api/orders", method: "PUT" } as unknown as Request);
    const entry = getNetwork()[0];
    assert.equal(entry?.method, "PUT");
    assert.equal(entry?.url, "/api/orders");
  });
});

test("an XMLHttpRequest is recorded when it ends, timed from send to loadend", async () => {
  await withBrowser(async ({ Xhr }) => {
    initNetwork();
    const xhr = new Xhr();
    xhr.open("get", "/api/orders?token=abc");
    xhr.send();
    await xhr.finish(500, 5);
    const entry = getNetwork()[0];
    assert.equal(entry?.method, "GET");
    assert.equal(entry?.url, "/api/orders?token=[redacted]");
    assert.equal(entry?.status, 500);
    assert.ok((entry?.ms ?? 0) >= 4, "the duration is measured across the request");
  });
});

test("an XMLHttpRequest that ends without a status is a network error", async () => {
  await withBrowser(async ({ Xhr }) => {
    initNetwork();
    const xhr = new Xhr();
    xhr.open("POST", "/api/orders");
    xhr.send();
    await xhr.finish(0);
    const entry = getNetwork()[0];
    assert.equal(entry?.status, 0);
    assert.equal(entry?.error, true);
  });
});

test("a successful XMLHttpRequest is not recorded by default", async () => {
  await withBrowser(async ({ Xhr }) => {
    initNetwork();
    const xhr = new Xhr();
    xhr.open("GET", "/api/orders");
    xhr.send();
    await xhr.finish(204);
    assert.equal(getNetwork().length, 0);
  });
});

test("initNetwork twice patches once", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    const patched = globalThis.fetch;
    initNetwork({ all: true });
    assert.equal(globalThis.fetch, patched, "the second call is a no-op");
    answer({ status: 200 });
    await fetch("/api/orders");
    assert.equal(getNetwork().length, 0, "including its options");
  });
});

test("buildReport attaches the recorded requests while the recorder is active", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    answer({ status: 500 });
    await fetch("/api/orders");
    const original = structuredClone(getNetwork());
    const snapshot = getNetwork();
    snapshot[0]!.url = "/redacted";
    snapshot[0]!.status = 200;
    snapshot.pop();
    assert.deepEqual(getNetwork(), original);
    const report = buildReport({ type: "bug", message: "Saving does nothing" });
    assert.deepEqual(report.network, original);
    assert.equal(report.network?.length, 1);
    assert.equal(report.network?.[0]?.status, 500);
    const without = buildReport({ type: "bug", message: "x", includeNetwork: false });
    assert.equal(without.network, undefined);
  });
  resetNetwork();
  const afterReset = buildReport({ type: "bug", message: "x" });
  assert.equal(afterReset.network, undefined, "nothing recording, nothing attached");
});

test("normaliseNetwork drops what is not a request and clips the rest", () => {
  const entries = normaliseNetwork([
    null,
    "GET /api",
    { method: "GET" },
    { url: "/api/orders", method: "G".repeat(60), status: 1e9, ms: -5 },
    { url: `/a${String.fromCharCode(0)}b`, status: "500", ms: 12.6, error: "yes", ts: "not a date" },
    { url: "/api/x", method: "POST", status: 500, ms: 40, error: true, ts: "2026-09-07T08:12:31.004Z" },
  ]);
  assert.equal(entries.length, 3, "an entry without a url is not a request");
  assert.equal(entries[0]?.method.length, 20, "a method is a short token");
  assert.equal(entries[0]?.status, 999, "an impossible status is clamped, not trusted");
  assert.equal(entries[0]?.ms, 0, "a negative duration is not a duration");
  assert.equal(entries[1]?.url, "/ab", "null bytes are stripped; Postgres refuses them");
  assert.equal(entries[1]?.status, 0, "a status that is not a number is no status");
  assert.equal(entries[1]?.ms, 13);
  assert.equal(entries[1]?.error, undefined, "only a literal true means it failed");
  assert.equal(entries[1]?.ts, "", "an unparseable timestamp is dropped");
  assert.equal(entries[2]?.error, true);
  assert.deepEqual(normaliseNetwork("not an array"), []);
  assert.deepEqual(normaliseNetwork(undefined), []);
});

test("normaliseNetwork keeps the most recent entries", () => {
  const raw = Array.from({ length: MAX_NETWORK_ENTRIES + 5 }, (_v, i) => ({ url: `/api/${i}` }));
  const entries = normaliseNetwork(raw);
  assert.equal(entries.length, MAX_NETWORK_ENTRIES);
  assert.equal(entries.at(-1)?.url, `/api/${MAX_NETWORK_ENTRIES + 4}`);
  assert.equal(normaliseNetwork(raw, { maxEntries: 2 }).length, 2);
});

test("toMarkdown renders a Requests table after breadcrumbs and before the console", () => {
  const md = toMarkdown({
    type: "bug",
    message: "The save button does nothing",
    breadcrumbs: [{ ts: "2026-09-07T08:12:30.400Z", kind: "click", target: "button#save" }],
    network: [
      { ts: "2026-09-07T08:12:31.004Z", method: "POST", url: "/api/orders", status: 500, ms: 812 },
      { ts: "2026-09-07T08:12:32.004Z", method: "GET", url: "/api/me", status: 0, ms: 30, error: true },
    ],
    console: [{ ts: "2026-09-07T08:12:31.104Z", level: "error", message: "TypeError" }],
  });
  assert.ok(md.includes("### Requests"));
  assert.ok(md.includes("| Method | URL | Status | ms |"));
  assert.ok(md.includes("| POST | `/api/orders` | 500 | 812 |"));
  assert.ok(md.includes("| GET | `/api/me` | failed | 30 |"), "status 0 reads as a failure");
  assert.ok(
    md.indexOf("What happened before") < md.indexOf("### Requests"),
    "the timeline comes first",
  );
  assert.ok(md.indexOf("### Requests") < md.indexOf("Console ("), "the console comes last");
  assert.ok(!toMarkdown({ type: "bug", message: "x" }).includes("### Requests"));
});

test("a reused XMLHttpRequest records one entry per send, timed from that send", async () => {
  await withBrowser(async ({ Xhr }) => {
    initNetwork();
    // The same object, opened and sent three times, is what an application
    // that keeps one XHR around does all day.
    const xhr = new Xhr();
    for (const path of ["/api/one", "/api/two", "/api/three"]) {
      xhr.open("GET", path);
      xhr.send();
      await xhr.finish(500, 5);
    }
    const entries = getNetwork();
    assert.deepEqual(
      entries.map((e) => e.url),
      ["/api/one", "/api/two", "/api/three"],
      "one entry per request, not one per request per send so far",
    );
    for (const entry of entries) {
      assert.ok(entry.ms >= 4, "each duration is measured from its own send");
      assert.ok(entry.ms < 200, "and not from the first one");
    }
    assert.equal(xhr.listeners, 1, "the listener is registered once per instance");
  });
});

test("a request in flight across a reset lands in no buffer at all", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    answer({ status: 500, delayMs: 20 });
    const inFlight = fetch("/api/orders");
    resetNetwork();
    initNetwork();
    await inFlight;
    assert.equal(getNetwork().length, 0, "a straggler belongs to the session that started it");
  });
});

test("a fetch another library wrapped after init is left alone by reset", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    const ours = globalThis.fetch;
    // Somebody else instruments fetch after we did. Their wrapper calls ours.
    const theirs = ((input: unknown, init?: unknown) =>
      (ours as (i: unknown, n?: unknown) => Promise<unknown>)(input, init)) as typeof globalThis.fetch;
    globalThis.fetch = theirs;
    resetNetwork();
    assert.equal(globalThis.fetch, theirs, "uninstalling a stranger is not ours to do");
    answer({ status: 500 });
    await fetch("/api/orders");
    assert.equal(getNetwork().length, 0, "and the wrapper it still calls records nothing");
  });
});

test("initNetwork starts from an empty buffer", async () => {
  await withBrowser(async ({ answer }) => {
    initNetwork();
    answer({ status: 500 });
    await fetch("/api/orders");
    assert.equal(getNetwork().length, 1);
    resetNetwork();
    initNetwork();
    assert.equal(getNetwork().length, 0, "a new session does not inherit the last one");
  });
});

test("initNetwork returns the stop, and it is resetNetwork", async () => {
  await withBrowser(async ({ original }) => {
    const stop = initNetwork();
    assert.equal(stop, resetNetwork, "the same function under both names");
    assert.notEqual(globalThis.fetch, original, "the patch is in place while recording");
    stop();
    assert.equal(globalThis.fetch, original, "the stop unpatches what it patched");
    assert.equal(isNetworkActive(), false);
  });
});

test("the stop comes back from a second call and from maxEntries: 0", async () => {
  await withBrowser(async () => {
    assert.equal(initNetwork({ maxEntries: 0 }), resetNetwork);
    initNetwork();
    assert.equal(initNetwork(), resetNetwork);
  });
});

/**
 * The parts of a native XMLHttpRequest the plain fake leaves out: `open`
 * refuses a bad method before it touches the request in flight, a successful
 * one replaces that request without an event, and `readystatechange` fires
 * inside `open`.
 */
function strictXhr() {
  const failure = new SyntaxError("invalid method");
  const sent: string[] = [];
  class StrictXhr extends EventTarget {
    readyState = 0;
    status = 0;
    request = "";
    open(method: string, url: string): void {
      if (method === "BAD METHOD") throw failure;
      this.request = `${method} ${url}`;
      this.status = 0;
      const changed = this.readyState !== 1;
      this.readyState = 1;
      if (changed) this.dispatchEvent(new Event("readystatechange"));
    }
    send(): void {
      sent.push(this.request);
    }
    finish(status: number, phase = "load"): void {
      this.status = status;
      this.readyState = 4;
      this.dispatchEvent(new Event(phase));
      this.dispatchEvent(new Event("loadend"));
    }
  }
  (globalThis as Globals).XMLHttpRequest = StrictXhr;
  return { StrictXhr, failure, sent };
}

function recorded(): string[] {
  return getNetwork().map(({ method, url, status }) => `${method} ${url} ${status}`);
}

test("an open that throws leaves the request in flight recorded as itself", async () => {
  await withBrowser(() => {
    const { StrictXhr, failure, sent } = strictXhr();
    initNetwork({ all: true });
    const xhr = new StrictXhr();
    xhr.open("GET", "/old");
    xhr.send();
    assert.throws(() => xhr.open("BAD METHOD", "/new"), (err) => err === failure);
    assert.deepEqual(getNetwork(), [], "a refused open is not a request");
    xhr.finish(500);
    assert.deepEqual(recorded(), ["GET /old 500"]);
    assert.deepEqual(sent, ["GET /old"]);
  });
});

test("an open that throws leaves an opened request ready to send", async () => {
  await withBrowser(() => {
    const { StrictXhr, failure } = strictXhr();
    initNetwork({ all: true });
    const xhr = new StrictXhr();
    assert.throws(() => xhr.open("BAD METHOD", "/first"), (err) => err === failure);
    xhr.open("GET", "/old");
    assert.throws(() => xhr.open("BAD METHOD", "/new"), (err) => err === failure);
    xhr.send();
    xhr.finish(200);
    assert.deepEqual(recorded(), ["GET /old 200"]);
  });
});

test("reopening an active request records only the one that replaced it", async () => {
  await withBrowser(() => {
    const { StrictXhr } = strictXhr();
    initNetwork({ all: true });
    const xhr = new StrictXhr();
    xhr.open("GET", "/old");
    xhr.send();
    xhr.open("POST", "/new");
    assert.deepEqual(getNetwork(), []);
    xhr.send();
    xhr.finish(201);
    assert.deepEqual(recorded(), ["POST /new 201"]);
  });
});

test("a request sent from inside open is recorded as the one being opened", async () => {
  await withBrowser(() => {
    const { StrictXhr } = strictXhr();
    initNetwork({ all: true });
    const xhr = new StrictXhr();
    xhr.addEventListener("readystatechange", () => {
      if (xhr.readyState === 1) xhr.send();
    });
    xhr.open("GET", "/one");
    xhr.finish(200);
    xhr.open("GET", "/two");
    xhr.finish(200);
    assert.deepEqual(recorded(), ["GET /one 200", "GET /two 200"]);
  });
});

for (const [phase, status] of [["load", 200], ["load", 500], ["error", 0]] as const) {
  test(`a retry from ${phase} keeps the ${status} that ended and is recorded once itself`, async () => {
    await withBrowser(() => {
      const { StrictXhr } = strictXhr();
      initNetwork({ all: true });
      const xhr = new StrictXhr();
      xhr.open("GET", "/one");
      xhr.send();
      xhr.addEventListener(phase, () => {
        xhr.open("GET", "/two");
        xhr.send();
      }, { once: true });
      xhr.finish(status, phase);
      assert.deepEqual(recorded(), [`GET /one ${status}`], "the second request has not ended");
      xhr.finish(200);
      assert.deepEqual(recorded(), [`GET /one ${status}`, "GET /two 200"]);
    });
  });
}

test("a request aborted by its own load handler is still recorded", async () => {
  await withBrowser(() => {
    const { StrictXhr } = strictXhr();
    initNetwork();
    const xhr = new StrictXhr();
    xhr.open("GET", "/one");
    xhr.send();
    xhr.addEventListener("load", () => {
      // abort() on a finished request goes back to unsent without an event.
      xhr.readyState = 0;
      xhr.status = 0;
    });
    xhr.finish(500);
    assert.deepEqual(recorded(), ["GET /one 0"]);
  });
});

test("a synchronous request that throws is recorded once and rethrown unchanged", async () => {
  await withBrowser(() => {
    const { StrictXhr } = strictXhr();
    const failure = new Error("network error");
    StrictXhr.prototype.send = function () {
      this.readyState = 4;
      throw failure;
    };
    initNetwork();
    const xhr = new StrictXhr();
    xhr.open("GET", "/sync");
    assert.throws(() => xhr.send(), (err) => err === failure);
    xhr.open("GET", "/next");
    assert.deepEqual(recorded(), ["GET /sync 0"]);
  });
});

test("a send refused while another request is in flight leaves that one alone", async () => {
  await withBrowser(() => {
    const { StrictXhr } = strictXhr();
    const failure = new Error("already sent");
    let calls = 0;
    StrictXhr.prototype.send = () => {
      if (++calls > 1) throw failure;
    };
    initNetwork({ all: true });
    const xhr = new StrictXhr();
    xhr.open("GET", "/one");
    xhr.send();
    assert.throws(() => xhr.send(), (err) => err === failure);
    assert.deepEqual(getNetwork(), []);
    xhr.finish(200);
    assert.deepEqual(recorded(), ["GET /one 200"]);
  });
});
