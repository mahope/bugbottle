import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import {
  createQueue,
  SCREENSHOT_NOTE,
  type QueuedReport,
  type QueueOptions,
  type QueueStorage,
} from "../src/queue.ts";
import type { BugReport } from "../src/report-core.ts";
import {
  computeSignature,
  createSigner,
  DEFAULT_SIGNATURE_HEADER,
  hmacHex,
} from "../src/sign.ts";

/**
 * The queue talks to two things it does not own: `localStorage` and `fetch`.
 * Both are replaced here, so a test can watch a report survive a reload, or a
 * server answer 503 twice and 200 on the third try, without a browser.
 */

const globals = globalThis as unknown as Record<string, unknown>;

/** A `localStorage` that is a plain map, with an optional quota that throws. */
function fakeStorage(initial: Record<string, string> = {}, quota = Infinity) {
  const map = new Map(Object.entries(initial));
  let broken = false;
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (broken || value.length > quota) throw new Error("QuotaExceededError");
      map.set(key, value);
    },
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
  return {
    storage: storage as unknown as Storage,
    map,
    break() {
      broken = true;
    },
  };
}

/** A fetch stand-in answering with the given statuses in order, then the last. */
function fakeFetch(...statuses: (number | "network-error")[]) {
  const calls: { url: string; body: unknown }[] = [];
  let i = 0;
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const status = statuses[Math.min(i, statuses.length - 1)] ?? 200;
    i += 1;
    calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? "null")) });
    if (status === "network-error") throw new TypeError("Failed to fetch");
    return new Response("{}", { status, headers: { "Content-Type": "application/json" } });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

function report(message: string): BugReport & Record<string, unknown> {
  return {
    type: "bug",
    message,
    context: { url: "/orders", viewport: "800x600", userAgent: "test" },
  };
}

const KEY = "bugbottle:queue";

/**
 * Waits for a condition rather than for a number of milliseconds: a storage
 * that answers later answers when it answers, and a fixed sleep is a test that
 * fails on a loaded machine.
 */
async function until(done: () => boolean, ms = 2_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!done() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

/** Builds a queue and remembers it, so the listeners never outlive the test. */
const made: { destroy(): void }[] = [];
function makeQueue(options: QueueOptions) {
  const queue = createQueue(options);
  made.push(queue);
  return queue;
}

beforeEach(() => {
  for (const queue of made.splice(0)) queue.destroy();
  delete globals["localStorage"];
});

for (const asynchronous of [false, true]) {
  for (const action of ["recover", "mixed", "clear", "destroy"] as const) {
    test(`${asynchronous ? "asynchronous storage" : "localStorage"} wakes for abandoned claims: ${action}`, async (t) => {
      t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2026, 10, 3) });
      const active = new Set<ReturnType<typeof setTimeout>>();
      const schedule = globalThis.setTimeout;
      const cancel = globalThis.clearTimeout;
      t.mock.method(globalThis, "setTimeout", (callback: () => void, delay: number) => {
        const timer = schedule(() => {
          active.delete(timer);
          callback();
        }, delay);
        active.add(timer);
        return timer;
      });
      t.mock.method(globalThis, "clearTimeout", (timer: ReturnType<typeof setTimeout>) => {
        active.delete(timer);
        cancel(timer);
      });
      let stored: QueuedReport[] = [
        { id: "later", endpoint: "/reports", at: Date.now() - 3, claimedAt: Date.now(), body: report("later") },
        { id: "earlier", endpoint: "/reports", at: Date.now() - 2, claimedAt: Date.now() - 10_000, body: report("earlier") },
      ];
      if (action === "mixed") stored.push({ id: "free", endpoint: "/reports", at: Date.now(), body: report("free") });
      const storage: QueueStorage | undefined = asynchronous ? {
        async update(change) {
          await Promise.resolve();
          stored = change(stored);
          return stored;
        },
      } : undefined;
      if (!asynchronous) globals["localStorage"] = fakeStorage({ [KEY]: JSON.stringify(stored) }).storage;
      const { fetch, calls } = fakeFetch(200);
      const queue = makeQueue({ endpoint: "/reports", storage, fetch });
      t.after(() => queue.destroy());
      // Drain asynchronous storage and delivery without triggering a flush.
      const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
      await settle();
      assert.equal(calls.length, action === "mixed" ? 1 : 0);
      assert.equal(active.size, 1, "one wake-up waits for the earliest claim");
      if (action !== "recover") {
        for (let i = 0; i < 10; i++) {
          await Promise.all([queue.flush(), queue.flush()]);
          assert.equal(active.size, 1, "repeated flushes replace rather than accumulate timers");
        }
        if (action !== "mixed") queue[action]();
        await settle();
        assert.equal(active.size, action === "mixed" ? 1 : 0);
      }
      t.mock.timers.tick(19_999);
      await settle();
      assert.equal(calls.length, action === "mixed" ? 1 : 0, "no claimed report sends early");
      t.mock.timers.tick(1);
      await settle();
      const cancelled = action === "clear" || action === "destroy";
      assert.equal(calls.length, cancelled ? 0 : action === "mixed" ? 2 : 1);
      t.mock.timers.tick(10_000);
      await settle();
      assert.deepEqual(calls.map((call) => (call.body as BugReport).message),
        cancelled ? [] : action === "mixed" ? ["free", "earlier", "later"] : ["earlier", "later"]);
      if (!cancelled) assert.equal(queue.size(), 0);
      assert.equal(active.size, 0, "draining or cancelling leaves no wake-up");
      t.mock.timers.tick(60_000);
      await settle();
      assert.equal(calls.length, cancelled ? 0 : action === "mixed" ? 3 : 2, "no duplicate sends");
    });
  }
}

test("a queued report is written to storage and read back by the next page load", async () => {
  const { storage, map } = fakeStorage();
  globals["localStorage"] = storage;
  const first = fakeFetch("network-error");
  const queue = makeQueue({ endpoint: "/api/feedback", fetch: first.fetch });
  queue.enqueue(report("it broke"));
  assert.equal(queue.size(), 1);
  assert.ok(map.get(KEY)?.includes("it broke"), "the report is in storage");

  // A new page load, the same storage, a server that answers this time.
  const second = fakeFetch(200);
  const reloaded = makeQueue({ endpoint: "/api/feedback", fetch: second.fetch });
  assert.equal(reloaded.size(), 1, "the report survived the reload");
  await reloaded.flush();
  assert.equal(reloaded.size(), 0);
  assert.equal(second.calls.length, 1);
  assert.equal((second.calls[0]?.body as BugReport).message, "it broke");
  assert.equal(map.get(KEY), undefined, "an empty queue leaves no key behind");
});

test("reports are delivered oldest first", async () => {
  const { fetch, calls } = fakeFetch(200);
  const queue = makeQueue({ endpoint: "/api/feedback", fetch });
  queue.enqueue(report("one"));
  queue.enqueue(report("two"));
  queue.enqueue(report("three"));
  await queue.flush();
  assert.deepEqual(
    calls.map((c) => (c.body as BugReport).message),
    ["one", "two", "three"],
  );
});

test("a permanent 4xx drops the report and a 5xx keeps it", async () => {
  const rejected = fakeFetch(422);
  const dropping = makeQueue({ endpoint: "/api/feedback", fetch: rejected.fetch });
  dropping.enqueue(report("malformed"));
  await dropping.flush();
  assert.equal(dropping.size(), 0, "the server refused it; retrying changes nothing");

  const broken = fakeFetch(503);
  const keeping = makeQueue({ endpoint: "/api/feedback", fetch: broken.fetch });
  keeping.enqueue(report("try again later"));
  await keeping.flush();
  assert.equal(keeping.size(), 1, "a server having a bad day is worth retrying");
});

for (const status of [400, 401, 403]) {
  test(`queued ${status} permanently drops the report`, async () => {
    const { fetch } = fakeFetch(status);
    const queue = makeQueue({ endpoint: "/reports", fetch });
    queue.enqueue(report("rejected"));
    assert.equal(await queue.flush(), 0);
  });
}

for (const [header, expected] of [
  [null, 1_000],
  ["2", 2_000],
  ["0", 1_000],
  ["999999999999999999999999", 300_000],
  ["Tue, 03 Nov 2026 00:00:03 GMT", 3_000],
  ["Tuesday, 03-Nov-26 00:02:00 GMT", 120_000],
  ["Tue Nov  3 00:02:00 2026", 120_000],
  ["Wednesday, 04-Nov-26 00:00:00 GMT", 300_000],
  ["Mon Nov  2 00:00:00 2026", 1_000],
  ["Tuesday, 31-Nov-26 00:02:00 GMT", 1_000],
  ["Tue Nov 31 00:02:00 2026", 1_000],
  ["Monday, 03-Nov-26 00:02:00 GMT", 1_000],
  ["Mon Nov  3 00:02:00 2026", 1_000],
  ["Wed, 04 Nov 2026 00:00:00 GMT", 300_000],
  ["Mon, 02 Nov 2026 00:00:00 GMT", 1_000],
  ["invalid", 1_000],
  ["-1", 1_000],
  ["1.5", 1_000],
  ["Tue, 31 Nov 2026 00:00:00 GMT", 1_000],
] as const) {
  test(`429 Retry-After ${header} waits ${expected} ms then delivers`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2026, 10, 3) });
    let calls = 0;
    const fetch: typeof globalThis.fetch = async () => {
      calls++;
      return calls === 1
        ? new Response("{}", { status: 429, headers: header === null ? {} : { "Retry-After": header } })
        : new Response("{}", { status: 200 });
    };
    const queue = makeQueue({ endpoint: "/reports", fetch });
    t.after(() => queue.destroy());
    queue.enqueue(report("rate limited"));
    assert.equal(await queue.flush(), 1);
    t.mock.timers.tick(expected - 1);
    await queue.flush();
    assert.equal(calls, 1);
    t.mock.timers.tick(1);
    await queue.flush();
    assert.equal(calls, 2);
    assert.equal(queue.size(), 0);
  });
}

test("a network error keeps the report and the next flush waits for the backoff", async () => {
  const { fetch, calls } = fakeFetch("network-error");
  const queue = makeQueue({ endpoint: "/api/feedback", fetch });
  queue.enqueue(report("offline"));
  await queue.flush();
  assert.equal(calls.length, 1);
  assert.equal(queue.size(), 1);
  await queue.flush();
  assert.equal(calls.length, 1, "the second flush is inside the first second of backoff");
});

test("two flushes at once send the report once", async () => {
  let inFlight = 0;
  let overlapped = false;
  const calls: string[] = [];
  const fetch = (async (_url: string, init?: RequestInit) => {
    inFlight += 1;
    if (inFlight > 1) overlapped = true;
    calls.push(String((JSON.parse(String(init?.body)) as BugReport).message));
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight -= 1;
    return new Response("{}", { status: 200 });
  }) as unknown as typeof globalThis.fetch;

  const queue = makeQueue({ endpoint: "/api/feedback", fetch });
  queue.enqueue(report("once"));
  await Promise.all([queue.flush(), queue.flush(), queue.flush()]);
  assert.equal(overlapped, false, "no two deliveries were in flight together");
  assert.deepEqual(calls, ["once"]);
});

test("only the newest maxEntries reports are kept", () => {
  const queue = makeQueue({
    endpoint: "/api/feedback",
    maxEntries: 2,
    fetch: fakeFetch(503).fetch,
  });
  queue.enqueue(report("one"));
  queue.enqueue(report("two"));
  queue.enqueue(report("three"));
  assert.equal(queue.size(), 2);
});

test("a queue told to keep no reports keeps none", () => {
  const queue = makeQueue({
    endpoint: "/api/feedback",
    maxEntries: 0,
    fetch: fakeFetch(503).fetch,
  });
  queue.enqueue(report("one"));
  queue.enqueue(report("two"));
  // `slice(-0)` is the whole array, so the bound would be no bound at all, and
  // the key would only ever grow until the quota is refused.
  assert.equal(queue.size(), 0, "a bound of nothing is nothing, not everything");
});

test("a maxEntries that is not a number falls back to the default bound", () => {
  const queue = makeQueue({
    endpoint: "/api/feedback",
    maxEntries: Number.NaN,
    fetch: fakeFetch(503).fetch,
  });
  for (let i = 0; i < 8; i++) queue.enqueue(report(`report ${i}`));
  assert.equal(queue.size(), 5, "NaN must not remove the bound");
});

test("a report older than maxAgeMs is dropped rather than sent", async () => {
  const stale = JSON.stringify([{ id: "fixture", endpoint: "/api/feedback", at: Date.now() - 10_000, body: report("last week") }]);
  globals["localStorage"] = fakeStorage({ [KEY]: stale }).storage;
  const { fetch, calls } = fakeFetch(200);
  const queue = makeQueue({ endpoint: "/api/feedback", maxAgeMs: 1_000, fetch });
  assert.equal(queue.size(), 0);
  await queue.flush();
  assert.equal(calls.length, 0, "nothing was sent");
});

test("a report whose picture fits keeps it", () => {
  const { storage, map } = fakeStorage();
  globals["localStorage"] = storage;
  const queue = makeQueue({ endpoint: "/api/feedback", fetch: fakeFetch(503).fetch });
  const big = report("the page went white");
  big.screenshotDataUrl = `data:image/png;base64,${"A".repeat(1_100_000)}`;
  queue.enqueue(big);
  assert.equal(queue.size(), 1);
  // Nothing is dropped on a guess about where the quota is. Only the storage
  // knows, and this one had the room.
  const stored = JSON.parse(map.get(KEY) ?? "[]") as { body: BugReport }[];
  assert.equal(stored[0]?.body.screenshotDataUrl, big.screenshotDataUrl, "the picture is there");
  assert.equal(stored[0]?.body.notes, undefined, "and there is nothing to explain");
});

test("a storage that refuses to be written degrades to memory-only", async () => {
  const broken = fakeStorage();
  broken.break();
  globals["localStorage"] = broken.storage;
  const { fetch, calls } = fakeFetch(200);
  const queue = makeQueue({ endpoint: "/api/feedback", fetch });
  queue.enqueue(report("no storage here"));
  assert.equal(queue.size(), 1, "the report is still queued in memory");
  await queue.flush();
  assert.equal(calls.length, 1);
  assert.equal(queue.size(), 0);
});

test("rubbish in the storage key is ignored rather than thrown", () => {
  globals["localStorage"] = fakeStorage({ [KEY]: "{not json" }).storage;
  const queue = makeQueue({ endpoint: "/api/feedback", fetch: fakeFetch(200).fetch });
  assert.equal(queue.size(), 0);

  globals["localStorage"] = fakeStorage({ [KEY]: JSON.stringify(["nonsense", 3, null]) }).storage;
  const second = makeQueue({ endpoint: "/api/feedback", fetch: fakeFetch(200).fetch });
  assert.equal(second.size(), 0, "entries that are not queued reports are skipped");
});

test("a queue flushes what it found in storage without being asked", async () => {
  const waiting = JSON.stringify([{ id: "fixture", endpoint: "/api/feedback", at: Date.now(), body: report("from last time") }]);
  globals["localStorage"] = fakeStorage({ [KEY]: waiting }).storage;
  const { fetch, calls } = fakeFetch(200);
  const queue = makeQueue({ endpoint: "/api/feedback", fetch });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, 1, "the flush on init has already happened");
  assert.equal(queue.size(), 0);
});

test("coming back online and returning to the tab both flush", async () => {
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const on = (type: string, fn: (event: unknown) => void) => {
    listeners.set(type, [...(listeners.get(type) ?? []), fn]);
  };
  const off = () => {};
  const fire = async (type: string) => {
    for (const fn of listeners.get(type) ?? []) fn({});
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  globals["window"] = { addEventListener: on, removeEventListener: off };
  globals["document"] = { addEventListener: on, removeEventListener: off, visibilityState: "visible" };
  try {
    const { fetch, calls } = fakeFetch("network-error", 200, 200);
    const queue = makeQueue({ endpoint: "/api/feedback", fetch });
    queue.enqueue(report("offline"));
    await queue.flush();
    assert.equal(calls.length, 1, "the first attempt failed");

    // `online` means the network is back, so the remaining backoff is stale.
    await fire("online");
    assert.equal(calls.length, 2);
    assert.equal(queue.size(), 0);

    queue.enqueue(report("second"));
    await fire("visibilitychange");
    assert.equal(calls.length, 3);
    assert.equal(queue.size(), 0);
  } finally {
    delete globals["window"];
    delete globals["document"];
  }
});

/** What is actually in the storage key, in the order it is stored. */
function storedMessages(map: Map<string, string>): string[] {
  const stored = JSON.parse(map.get(KEY) ?? "[]") as { body: BugReport }[];
  return stored.map((item) => String(item.body.message));
}

/**
 * Two tabs on the same origin share one `localStorage` and cannot change it
 * atomically. A queue that read the array once and wrote it back whole lost the
 * other tab's reports, sent the same one twice, and put back reports the other
 * tab had just delivered. Each of the three has a test.
 */
test("two tabs queueing at once keep both reports", () => {
  const { storage, map } = fakeStorage();
  globals["localStorage"] = storage;
  const tabA = makeQueue({ endpoint: "/api/feedback", fetch: fakeFetch(503).fetch });
  const tabB = makeQueue({ endpoint: "/api/feedback", fetch: fakeFetch(503).fetch });

  tabA.enqueue(report("from the first tab"));
  tabB.enqueue(report("from the second tab"));

  assert.deepEqual(storedMessages(map), ["from the first tab", "from the second tab"]);
  assert.equal(tabB.size(), 2, "the second tab merged rather than overwrote");
});

test("two tabs do not deliver the same queued report twice", async () => {
  const waiting = JSON.stringify([{ endpoint: "/api/feedback", id: "r1", at: Date.now(), body: report("only once") }]);
  globals["localStorage"] = fakeStorage({ [KEY]: waiting }).storage;
  const first = fakeFetch(200);
  const second = fakeFetch(200);

  // Both tabs load, both find the same report waiting, and both flush on init.
  makeQueue({ endpoint: "/api/feedback", fetch: first.fetch });
  makeQueue({ endpoint: "/api/feedback", fetch: second.fetch });
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(
    first.calls.length + second.calls.length,
    1,
    "the claim kept the other tab off a report already going out",
  );
});

test("a report one tab has delivered is not written back by the other", async () => {
  const { storage, map } = fakeStorage();
  globals["localStorage"] = storage;
  const stale = makeQueue({ endpoint: "/api/feedback", fetch: fakeFetch(503).fetch });
  stale.enqueue(report("sent once"));

  const sender = fakeFetch(200);
  const sending = makeQueue({ endpoint: "/api/feedback", fetch: sender.fetch });
  await sending.flush();
  assert.equal(sender.calls.length, 1);
  assert.equal(map.get(KEY), undefined, "delivered, so gone from storage");

  // The other tab still holds the delivered report in its own memory. Nothing
  // it writes afterwards may put it back.
  stale.enqueue(report("written later"));
  assert.deepEqual(storedMessages(map), ["written later"]);
});

test("destroying the queue during a flush stops it retrying for ever", async () => {
  let fail!: () => void;
  const calls: string[] = [];
  const fetch = (async (_url: string, init?: RequestInit) => {
    calls.push(String((JSON.parse(String(init?.body)) as BugReport).message));
    await new Promise<void>((resolve) => (fail = resolve));
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof globalThis.fetch;

  const queue = makeQueue({ endpoint: "/api/feedback", fetch });
  queue.enqueue(report("in flight"));
  const flushing = queue.flush();
  // The storage seam may be asynchronous, so a flush reads before it posts and
  // the first request is one turn away rather than in this one.
  await new Promise((resolve) => setTimeout(resolve, 0));

  // The tab is torn down while the POST is still open. The failure that comes
  // back used to schedule a retry, which failed and scheduled the next one.
  const scheduled: number[] = [];
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number) => {
    scheduled.push(Number(ms ?? 0));
    return realSetTimeout(fn, ms);
  }) as unknown as typeof globalThis.setTimeout;
  try {
    queue.destroy();
    fail();
    await flushing;
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }

  assert.deepEqual(scheduled, [], "no retry timer was armed after destroy");
  await queue.flush();
  assert.equal(calls.length, 1, "and nothing else was sent");
});

test("a report delivered while the queue shifted under it is removed by identity", async () => {
  globals["localStorage"] = fakeStorage().storage;
  let deliver!: () => void;
  const sent: string[] = [];
  const fetch = (async (_url: string, init?: RequestInit) => {
    sent.push(String((JSON.parse(String(init?.body)) as BugReport).message));
    if (sent.length === 1) await new Promise<void>((resolve) => (deliver = resolve));
    return new Response("{}", { status: 200 });
  }) as unknown as typeof globalThis.fetch;

  const queue = makeQueue({ endpoint: "/api/feedback", maxEntries: 2, fetch });
  queue.enqueue(report("one"));
  queue.enqueue(report("two"));
  const flushing = queue.flush();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent, ["one"]);

  // A third report while the first is still in flight. At maxEntries that evicts
  // the head, so the item at position 0 is no longer the one being delivered —
  // and removing by position would throw away a report nobody has sent.
  queue.enqueue(report("three"));
  deliver();
  await flushing;

  assert.deepEqual(sent, ["one", "two", "three"]);
  assert.equal(queue.size(), 0);
});

test("a storage that reads but refuses writes still delivers what it held", async () => {
  const waiting = JSON.stringify([{ endpoint: "/api/feedback", id: "r1", at: Date.now(), body: report("queued yesterday") }]);
  const broken = fakeStorage({ [KEY]: waiting });
  broken.break();
  globals["localStorage"] = broken.storage;
  const { fetch, calls } = fakeFetch(200);

  const queue = makeQueue({ endpoint: "/api/feedback", fetch });
  assert.equal(queue.size(), 1, "a full quota must not hide what is already stored");
  await queue.flush();
  assert.equal(calls.length, 1);
  assert.equal((calls[0]?.body as BugReport).message, "queued yesterday");
  assert.equal(queue.size(), 0);
});

test("a storage that breaks after the queue was made keeps the reports in memory", async () => {
  const broken = fakeStorage();
  globals["localStorage"] = broken.storage;
  const { fetch, calls } = fakeFetch(200);
  const queue = makeQueue({ endpoint: "/api/feedback", fetch });

  queue.enqueue(report("while there was room"));
  broken.break();
  queue.enqueue(report("after the quota filled"));
  queue.enqueue(report("and one more"));
  assert.equal(queue.size(), 3, "storage stopped being the copy that counts");

  await queue.flush();
  assert.deepEqual(
    calls.map((c) => (c.body as BugReport).message),
    ["while there was room", "after the quota filled", "and one more"],
  );
});

test("clear throws the queue away in memory and in storage", () => {
  const { storage, map } = fakeStorage();
  globals["localStorage"] = storage;
  const queue = makeQueue({ endpoint: "/api/feedback", fetch: fakeFetch(503).fetch });
  queue.enqueue(report("never mind"));
  queue.clear();
  assert.equal(queue.size(), 0);
  assert.equal(map.get(KEY), undefined);
});

/**
 * What a full quota costs. Until 0.13 a refused `setItem` turned the queue
 * memory-only and that was the whole of it: the report reached `localStorage`
 * nowhere, so the next page load found nothing — and the outage a report is
 * written during is exactly the kind of thing that ends in a reload.
 */
test("a report refused for its size is stored without the picture, not lost", async () => {
  // A quota one report with a picture fits inside and two do not.
  const { storage, map } = fakeStorage({}, 600_000);
  globals["localStorage"] = storage;
  const queue = makeQueue({ endpoint: "/api/feedback", fetch: fakeFetch(503).fetch });
  const big = report("the page went white");
  big.screenshotDataUrl = `data:image/png;base64,${"A".repeat(400_000)}`;
  queue.enqueue(big);
  assert.ok(map.get(KEY)?.includes("screenshotDataUrl"), "it fitted, picture and all");

  const second = report("and again");
  second.screenshotDataUrl = `data:image/png;base64,${"B".repeat(400_000)}`;
  queue.enqueue(second);
  await new Promise((resolve) => setTimeout(resolve, 0));

  const stored = JSON.parse(map.get(KEY) ?? "[]") as { body: BugReport }[];
  assert.deepEqual(
    stored.map((item) => item.body.message),
    ["the page went white", "and again"],
    "both reports survived the refusal",
  );
  assert.equal(stored[1]?.body.screenshotDataUrl, undefined, "the picture is gone");
  assert.deepEqual(stored[1]?.body.notes, [SCREENSHOT_NOTE], "and it says so");
});

/**
 * The storage is a seam, and `localStorage` is only its default. Everything
 * above is the default; these two are the seam itself, synchronous and not.
 */
test("a storage handed in is used instead of localStorage", () => {
  const { storage: unused, map } = fakeStorage();
  globals["localStorage"] = unused;
  let stored: QueuedReport[] = [];
  const custom: QueueStorage = {
    update(change) {
      stored = change(stored);
      return stored;
    },
  };
  const queue = makeQueue({
    endpoint: "/api/feedback",
    storage: custom,
    fetch: fakeFetch(503).fetch,
  });
  queue.enqueue(report("through the seam"));
  assert.equal(queue.size(), 1);
  assert.equal(stored[0]?.body.message, "through the seam");
  assert.equal(map.size, 0, "localStorage was never touched");
});

test("a storage that answers with promises queues, merges and delivers", async () => {
  let stored: QueuedReport[] = [];
  const slow: QueueStorage = {
    async update(change) {
      // A real asynchronous storage does not answer in the same turn, and a
      // read-modify-write that spans one is where two commits would collide.
      await new Promise((resolve) => setTimeout(resolve, 1));
      stored = change(stored);
      return stored;
    },
  };
  const { fetch, calls } = fakeFetch(200);
  const queue = makeQueue({ endpoint: "/api/feedback", storage: slow, fetch });
  queue.enqueue(report("one"));
  queue.enqueue(report("two"));
  await until(() => stored.length === 2);
  assert.deepEqual(
    stored.map((item) => item.body.message),
    ["one", "two"],
    "the second commit did not overwrite the first",
  );

  await queue.flush();
  assert.deepEqual(
    calls.map((c) => (c.body as BugReport).message),
    ["one", "two"],
  );
  assert.equal(queue.size(), 0);
  assert.deepEqual(stored, []);
});

test("an asynchronous storage that refuses a write drops the picture too", async () => {
  let stored: QueuedReport[] = [];
  const refusing: QueueStorage = {
    async update(change) {
      const next = change(stored);
      if (JSON.stringify(next).length > 200_000) {
        throw new Error("QuotaExceededError");
      }
      stored = next;
      return next;
    },
  };
  const queue = makeQueue({
    endpoint: "/api/feedback",
    storage: refusing,
    fetch: fakeFetch(503).fetch,
  });
  const big = report("the page went white");
  big.screenshotDataUrl = `data:image/png;base64,${"A".repeat(300_000)}`;
  queue.enqueue(big);
  await until(() => stored.length === 1);

  assert.equal(stored.length, 1, "the report was kept");
  assert.equal(stored[0]?.body.screenshotDataUrl, undefined, "without the picture");
  assert.deepEqual(stored[0]?.body.notes, [SCREENSHOT_NOTE]);
});

for (const asynchronous of [false, true]) {
  test(`quota fallback removes regions with pictures (${asynchronous ? "async" : "sync"})`, async () => {
    let stored: QueuedReport[] = [];
    let refusePictures = false;
    let refusals = 0;
    const storage: QueueStorage = {
      update(change) {
        const write = () => {
          const next = change(stored);
          if (refusePictures && next.some((item) => item.body.screenshotDataUrl)) {
            refusals++;
            throw new Error("QuotaExceededError");
          }
          stored = JSON.parse(JSON.stringify(next)) as QueuedReport[];
          return stored;
        };
        return asynchronous ? Promise.resolve().then(write) : write();
      },
    };
    const queue = makeQueue({ endpoint: "/api/feedback", storage, fetch: fakeFetch(503).fetch });
    const pictured = {
      ...report("the crop explains the problem"),
      screenshotDataUrl: "data:image/png;base64,AAAA",
      screenshotRegion: {
        mode: "area" as const,
        rect: { x: 10, y: 20, width: 30, height: 40 },
        viewport: { x: 10, y: 20, width: 30, height: 40 },
      },
      notes: ["Existing evidence note"],
    };
    queue.enqueue(pictured);
    await until(() => stored.length === 1);
    assert.deepEqual(stored[0]?.body, pictured, "a successful write keeps picture and region");

    refusePictures = true;
    const plain = report("no picture was taken");
    queue.enqueue(plain);
    await until(() => stored.length === 2);
    const { screenshotDataUrl: _picture, screenshotRegion: _region, ...evidence } = pictured;
    const expected = { ...evidence, notes: [...pictured.notes, SCREENSHOT_NOTE] };
    assert.deepEqual(stored[0]?.body, expected, "only picture and region are removed");
    assert.deepEqual(stored[1]?.body, plain, "reports without pictures are unchanged");

    queue.enqueue(pictured);
    await until(() => stored.length === 3);
    assert.equal(refusals, 2, "two separate writes invoked quota fallback");
    assert.deepEqual(stored.map((item) => item.body), [expected, plain, expected]);
    queue.destroy();

    const { fetch, calls } = fakeFetch(200);
    const reloaded = makeQueue({ endpoint: "/api/feedback", storage, fetch });
    assert.equal(await reloaded.flush(), 0);
    assert.deepEqual(calls.map((call) => call.body), [expected, plain, expected]);
    assert.deepEqual(stored, []);
  });
}

test("a storage need only implement update", () => {
  // `read` was in the seam and never called: every path through the queue goes
  // through `update`, because it is the one that cannot race. A storage that
  // implements only `update` is a whole storage.
  let stored: QueuedReport[] = [];
  const minimal: QueueStorage = {
    update(change) {
      stored = change(stored);
      return stored;
    },
  };
  const queue = makeQueue({
    endpoint: "/api/feedback",
    storage: minimal,
    fetch: fakeFetch(503).fetch,
  });
  queue.enqueue(report("no read anywhere"));
  assert.equal(queue.size(), 1);
  assert.equal(stored[0]?.body.message, "no read anywhere");
});

/**
 * A fetch that records the headers and the body text of every attempt before
 * handing the call on. The queue signs the serialised body it is about to
 * send, so both halves have to be seen exactly as they left.
 */
function watchHeaders(inner: typeof globalThis.fetch) {
  const seen: { headers: Record<string, string>; body: string }[] = [];
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({
      headers: { ...(init?.headers as Record<string, string>) },
      body: String(init?.body),
    });
    return inner(url, init);
  }) as typeof globalThis.fetch;
  return { fetch, seen };
}

const SIGN_KEY = "the-key-your-server-knows";

test("a queued report is delivered with a signature over the bytes that were sent", async () => {
  const { fetch, seen } = watchHeaders(fakeFetch(200).fetch);
  const queue = makeQueue({
    endpoint: "/api/feedback",
    fetch,
    sign: createSigner({ key: SIGN_KEY }),
  });
  queue.enqueue(report("signed on the way out"));
  await queue.flush();

  assert.equal(seen.length, 1);
  const header = seen[0]?.headers[DEFAULT_SIGNATURE_HEADER];
  assert.ok(header, "the queue delivered without a signature header");
  const match = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header);
  assert.ok(match, `the header is not in the t=…,v1=… shape: ${header}`);
  // Recomputed over the exact text that was POSTed rather than over a fresh
  // serialisation of the report: that is the whole promise the header makes.
  assert.equal(match[2], await hmacHex(SIGN_KEY, `${match[1]}.${seen[0]?.body}`));
});

test("a retry after the backoff signs again, with a fresh timestamp", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2026, 10, 3) });
  const { fetch, seen } = watchHeaders(fakeFetch(503, 200).fetch);
  const queue = makeQueue({
    endpoint: "/api/feedback",
    fetch,
    sign: createSigner({ key: SIGN_KEY }),
    // The shortened backoff timer must not also give WebCrypto a 5 ms deadline.
    timeoutMs: 0,
  });
  queue.enqueue(report("the outage it describes"));
  assert.equal(await queue.flush(), 1);
  assert.equal(seen.length, 1);
  t.mock.timers.tick(999);
  assert.equal(seen.length, 1, "the retry must wait for the backoff");
  t.mock.timers.tick(1);
  const deadline = performance.now() + 5_000;
  while (queue.size() > 0 && performance.now() < deadline) await wait(1);
  assert.equal(seen.length, 2, "the backoff retry never ran");
  assert.equal(queue.size(), 0, "the second attempt was accepted");
  const first = /^t=(\d+),/.exec(seen[0]!.headers[DEFAULT_SIGNATURE_HEADER]!)?.[1];
  const retry = seen[1]!.headers[DEFAULT_SIGNATURE_HEADER]!;
  const second = /^t=(\d+),/.exec(retry)?.[1];
  assert.ok(Number(second) > Number(first), "the retry reused the first attempt's timestamp");
  // And the retry's signature is valid for its own timestamp, not merely new.
  assert.equal(retry, await computeSignature(SIGN_KEY, seen[1]!.body, Number(second)));
});

test("a queue without a signer sends no signature header", async () => {
  const { fetch, seen } = watchHeaders(fakeFetch(200).fetch);
  const queue = makeQueue({ endpoint: "/api/feedback", fetch });
  queue.enqueue(report("unsigned, as before"));
  await queue.flush();
  assert.equal(seen[0]?.headers[DEFAULT_SIGNATURE_HEADER], undefined);
  assert.equal(seen[0]?.headers["Content-Type"], "application/json");
});

for (const late of ["resolve", "reject"] as const) {
  test(`a hanging signer expires, releases its claim and ignores late ${late}`, async () => {
    const stored = fakeStorage();
    globals["localStorage"] = stored.storage;
    const { fetch, calls } = fakeFetch(200);
    let resolve!: (headers: Record<string, string>) => void;
    let reject!: (error: Error) => void;
    const queue = makeQueue({
      endpoint: "/api/feedback", fetch, timeoutMs: 10,
      sign: () => new Promise((yes, no) => { resolve = yes; reject = no; }),
    });
    queue.enqueue(report("signing stalled"));
    let left: number | undefined;
    void queue.flush().then((count) => { left = count; });
    await until(() => left !== undefined, 200);
    assert.equal(left, 1, "flush must finish even when signing never settles");
    assert.equal(JSON.parse(stored.map.get(KEY)!)[0].claimedAt, 0);
    assert.equal(calls.length, 0);

    // A second queue has no backoff: it can only retry if the claim was released.
    const retry = makeQueue({
      endpoint: "/api/feedback", fetch, sign: async () => ({ "X-Signature": "fresh" }),
    });
    assert.equal(await retry.flush(), 0);
    assert.equal(calls.length, 1);
    if (late === "resolve") resolve({ "X-Signature": "expired" });
    else reject(new Error("late signing failure"));
    await new Promise((done) => setTimeout(done, 0));
    assert.equal(calls.length, 1, "expired signing must never send a duplicate");
    assert.equal(stored.map.get(KEY), undefined);
  });
}

for (const synchronous of [false, true]) {
  test(`a ${synchronous ? "throwing" : "rejected"} signer retains the report and releases its claim`, async () => {
    const stored = fakeStorage();
    globals["localStorage"] = stored.storage;
    const { fetch, calls } = fakeFetch(200);
    const queue = makeQueue({
      endpoint: "/api/feedback", fetch, timeoutMs: 10,
      sign: () => {
        if (synchronous) throw new Error("signing failed");
        return Promise.reject(new Error("signing failed"));
      },
    });
    queue.enqueue(report("retry signing"));
    assert.equal(await queue.flush(), 1);
    assert.equal(JSON.parse(stored.map.get(KEY)!)[0].claimedAt, 0);
    assert.equal(calls.length, 0);
  });
}

test("signing and fetching share one deadline and the backoff retry signs again", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2026, 10, 3) });
  let signed = 0;
  let finishSigning!: (headers: Record<string, string>) => void;
  let finishFetch!: (response: Response) => void;
  let fetched = 0;
  const queue = makeQueue({
    endpoint: "/api/feedback", timeoutMs: 100,
    sign: async () => {
      signed++;
      return signed === 1 ? new Promise((resolve) => { finishSigning = resolve; }) : {};
    },
    fetch: async () => {
      fetched++;
      return fetched === 1 ? new Promise((resolve) => { finishFetch = resolve; }) : new Response("{}");
    },
  });
  t.after(() => queue.destroy());
  queue.enqueue(report("shared deadline"));
  const flushed = queue.flush();
  // Let claimNext and signing start before advancing the attempt's clock.
  await Promise.resolve();
  t.mock.timers.tick(60);
  finishSigning({});
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(fetched, 1);
  t.mock.timers.tick(40);
  assert.equal(await flushed, 1, "fetch gets only the time left after signing");
  t.mock.timers.tick(1_000);
  assert.equal(await queue.flush(), 0);
  assert.equal(signed, 2);
  assert.equal(fetched, 2);
  finishFetch(new Response("{}"));
  await Promise.resolve();
  assert.equal(queue.size(), 0);
});

test("timeoutMs zero waits for signing and fetching without a deadline", async () => {
  let sign!: (headers: Record<string, string>) => void;
  let respond!: (response: Response) => void;
  let fetched = false;
  let settled = false;
  const queue = makeQueue({
    endpoint: "/api/feedback", timeoutMs: 0,
    sign: () => new Promise((resolve) => { sign = resolve; }),
    fetch: async (_url, init) => {
      fetched = true;
      assert.equal(init?.signal?.aborted, false);
      return new Promise((resolve) => { respond = resolve; });
    },
  });
  queue.enqueue(report("wait without a deadline"));
  const flushed = queue.flush().then((left) => { settled = true; return left; });
  await new Promise((done) => setTimeout(done, 30));
  assert.equal(settled, false);
  assert.equal(fetched, false);
  sign({});
  await until(() => fetched);
  await new Promise((done) => setTimeout(done, 30));
  assert.equal(settled, false);
  respond(new Response("{}"));
  assert.equal(await flushed, 0);
});

test("a delivery attempt that is never answered is given up on rather than wedging the queue", async () => {
  let attempts = 0;
  // The connection drops after the request is written: the promise never
  // settles until the attempt's signal aborts, which is what a real request
  // that was accepted and then never answered looks like from here.
  const fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    attempts += 1;
    return await new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  }) as typeof globalThis.fetch;

  const queue = makeQueue({ endpoint: "/api/feedback", fetch, timeoutMs: 20 });
  queue.enqueue(report("written on a train, in a tunnel"));
  // Unbounded, this `await` never returns, and with it the whole queue: the
  // flush stays pending, so every later flush, `online` and tab focus hands
  // back the same stuck promise and no report is ever delivered again.
  const left = await queue.flush();
  assert.equal(attempts, 1, "one attempt, and no retry inside the same flush");
  assert.equal(left, 1, "the report is still waiting rather than lost");
  assert.equal(queue.size(), 1, "the report is in the queue and no longer claimed");
});

for (const mode of ["localStorage", "custom key", "async storage"]) {
  test(`destinations sharing ${mode} stay isolated`, async () => {
    const local = fakeStorage();
    globals["localStorage"] = local.storage;
    let stored: QueuedReport[] = [];
    const storage: QueueStorage | undefined = mode === "async storage" ? {
      async update(change) { stored = change(stored); return stored; },
    } : undefined;
    const storageKey = mode === "custom key" ? "shared-custom" : undefined;
    const a = makeQueue({ endpoint: "/receiver-a", storage, storageKey, fetch: fakeFetch(200).fetch });
    a.enqueue(report("a"));
    await until(() => a.size() === 1);
    a.destroy();
    const receiver = fakeFetch(200);
    const b = makeQueue({ endpoint: "/receiver-b", storage, storageKey, maxEntries: 1, fetch: receiver.fetch });
    await b.flush();
    assert.equal(receiver.calls.length, 0);
    b.enqueue(report("b-old"));
    b.enqueue(report("b-new"));
    await until(() => b.size() === 1);
    await b.flush();
    assert.deepEqual(receiver.calls.map((call) => [call.url, (call.body as BugReport).message]),
      [["/receiver-b", "b-new"]]);
    b.enqueue(report("clear b"));
    b.clear();
    await b.flush();
    const recovered = fakeFetch(200);
    const reload = makeQueue({ endpoint: "/receiver-a", storage, storageKey, fetch: recovered.fetch });
    await reload.flush();
    assert.deepEqual(recovered.calls.map((call) => [call.url, (call.body as BugReport).message]),
      [["/receiver-a", "a"]]);
  });
}

/** Reports as 1.2.0 and the versions before it stored them: no address, and once no id either. */
const unaddressed = () => [
  { at: Date.now() - 1, body: report("from before reports had ids") },
  { id: "legacy", at: Date.now(), body: report("queued before the upgrade") },
];

for (const asynchronous of [false, true]) {
  const where = asynchronous ? "async storage" : "localStorage";
  const seed = () => {
    let stored = unaddressed() as QueuedReport[];
    const local = fakeStorage(asynchronous ? {} : { [KEY]: JSON.stringify(stored) });
    globals["localStorage"] = local.storage;
    const storage: QueueStorage | undefined = asynchronous
      ? { async update(change) { return (stored = change(stored)); } }
      : undefined;
    const messages = () =>
      (asynchronous ? stored : (JSON.parse(local.map.get(KEY) ?? "[]") as QueuedReport[]))
        .map((item) => (item.body as BugReport).message);
    return { storage, messages };
  };

  test(`a report stored without an address is kept, not sent to whoever opens the ${where}`, async (t) => {
    const warned = t.mock.method(console, "warn", () => {});
    const { storage, messages } = seed();
    const receiver = fakeFetch(200);
    for (const endpoint of ["/receiver-b", "/receiver-a"]) {
      const queue = makeQueue({ endpoint, storage, maxEntries: 1, maxAgeMs: 0, fetch: receiver.fetch });
      await queue.flush();
      assert.equal(queue.size(), 0);
      queue.clear();
      await queue.flush();
    }
    assert.equal(receiver.calls.length, 0);
    assert.deepEqual(messages(), ["from before reports had ids", "queued before the upgrade"]);
    assert.equal(warned.mock.callCount(), 2, "each queue says so once");
    const text = String(warned.mock.calls[0]?.arguments[0]);
    assert.match(text, /adoptUnaddressed/);
    assert.doesNotMatch(text, /upgrade|orders/, "the warning quotes nothing from the report");
  });

  test(`adoptUnaddressed delivers what the ${where} held without an address, once`, async (t) => {
    const warned = t.mock.method(console, "warn", () => {});
    const { storage, messages } = seed();
    const receiver = fakeFetch(200);
    const queue = makeQueue({ endpoint: "/receiver-a", storage, adoptUnaddressed: true, fetch: receiver.fetch });
    await queue.flush();
    await queue.flush();
    assert.deepEqual(receiver.calls.map((call) => [call.url, (call.body as BugReport).message]), [
      ["/receiver-a", "from before reports had ids"],
      ["/receiver-a", "queued before the upgrade"],
    ]);
    assert.deepEqual(messages(), []);
    assert.equal(warned.mock.callCount(), 0);
  });
}

test("adoptUnaddressed takes no report that has another address", async () => {
  const foreign = { id: "a", endpoint: "/receiver-a", at: Date.now(), body: report("a") };
  const local = fakeStorage({ [KEY]: JSON.stringify([foreign]) });
  globals["localStorage"] = local.storage;
  const receiver = fakeFetch(200);
  await makeQueue({ endpoint: "/receiver-b", adoptUnaddressed: true, fetch: receiver.fetch }).flush();
  assert.equal(receiver.calls.length, 0);
  assert.deepEqual(JSON.parse(local.map.get(KEY)!), [foreign]);
});

test("a console that throws on the warning costs no report its picture", async (t) => {
  t.mock.method(console, "warn", () => { throw new Error("Logger failed"); });
  const own = { id: "own", endpoint: "/receiver-a", at: Date.now(), claimedAt: Date.now(),
    body: { ...report("own"), screenshotDataUrl: "data:image/png;base64,AAAA" } };
  const local = fakeStorage({ [KEY]: JSON.stringify([...unaddressed(), own]) });
  globals["localStorage"] = local.storage;
  const queue = makeQueue({ endpoint: "/receiver-a", fetch: fakeFetch(200).fetch });
  await queue.flush();
  assert.equal(queue.size(), 1);
  assert.deepEqual((JSON.parse(local.map.get(KEY)!) as QueuedReport[]).at(-1), own);
});

test("a claim from a clock that ran weeks ahead does not make the queue spin", async (t) => {
  // `setTimeout` answers a delay it cannot hold, about 25 days, by firing at once.
  const delays: number[] = [];
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (callback: () => void, delay: number) => {
    delays.push(delay);
    return schedule(callback, 2 ** 30);
  });
  const month = 30 * 24 * 60 * 60 * 1000;
  const claimed = { id: "own", endpoint: "/receiver-a", at: Date.now(), claimedAt: Date.now() + month, body: report("own") };
  globals["localStorage"] = fakeStorage({ [KEY]: JSON.stringify([claimed]) }).storage;
  const queue = makeQueue({ endpoint: "/receiver-a", fetch: fakeFetch(200).fetch });
  await queue.flush();
  queue.destroy();
  assert.ok(delays.length > 0);
  assert.ok(delays.every((delay) => delay > 0 && delay <= 300_000), `waits of ${delays}`);
});

test("reports for an address no queue uses any more are dropped when they are old", () => {
  const day = 24 * 60 * 60 * 1000;
  const foreign = (id: string, days: number) =>
    ({ id, endpoint: "/gone", at: Date.now() - days * day, body: report(id) });
  const local = fakeStorage({ [KEY]: JSON.stringify([foreign("old", 8), foreign("recent", 6)]) });
  globals["localStorage"] = local.storage;
  makeQueue({ endpoint: "/receiver-b", maxAgeMs: 1000 });
  const stored = JSON.parse(local.map.get(KEY)!) as QueuedReport[];
  assert.deepEqual(stored.map((item) => item.id), ["recent"]);
});

test("quota fallback leaves another destination's picture untouched", () => {
  const foreign = { id: "foreign", endpoint: "/receiver-a", at: Date.now() - 5000,
    body: { ...report("a"), screenshotDataUrl: "data:image/png;base64,AAAA" } };
  const local = fakeStorage({ [KEY]: JSON.stringify([foreign]) }, 900);
  globals["localStorage"] = local.storage;
  const b = makeQueue({ endpoint: "/receiver-b", storageKey: KEY, maxAgeMs: 1000 });
  b.enqueue({ ...report("b"), screenshotDataUrl: "data:image/png;base64," + "A".repeat(2000) });
  const stored = JSON.parse(local.map.get(KEY)!) as QueuedReport[];
  assert.deepEqual(stored[0], foreign);
  assert.equal(stored[1]?.body.screenshotDataUrl, undefined);
  assert.deepEqual(stored[1]?.body.notes, [SCREENSHOT_NOTE]);
});

test("relative destinations are resolved before persistence and stay fixed during delivery", async () => {
  globals["document"] = { baseURI: "https://example.test/one/" };
  try {
    const local = fakeStorage();
    globals["localStorage"] = local.storage;
    const receiver = fakeFetch(200);
    const a = makeQueue({ endpoint: "receiver", fetch: receiver.fetch });
    a.enqueue(report("a"));
    globals["document"] = { baseURI: "https://example.test/two/" };
    const other = fakeFetch(200);
    const b = makeQueue({ endpoint: "receiver", fetch: other.fetch });
    await b.flush();
    assert.equal(other.calls.length, 0);
    await a.flush();
    assert.equal(receiver.calls[0]?.url, "https://example.test/one/receiver");
  } finally {
    delete globals["document"];
  }
});
