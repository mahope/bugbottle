import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  initConsoleBuffer,
  getConsoleBuffer,
  resetConsoleBuffer,
} from "../src/console-buffer.ts";
import { buildReport } from "../src/send.ts";
import { MAX_CONSOLE_ENTRIES } from "../src/report-core.ts";

afterEach(() => resetConsoleBuffer());

for (const level of ["error", "warn"] as const) {
  test(`stopping preserves later console.${level} wrappers across sessions`, () => {
    const { seen } = withSilencedConsole(() => {
      const retained: typeof console.error[] = [];
      for (let cycle = 0; cycle < 3; cycle++) {
        const stop = initConsoleBuffer();
        const patched = console[level];
        retained.push(patched);
        const hostCalls: unknown[][] = [];
        const host = (...args: unknown[]) => {
          hostCalls.push(args);
          patched(...args);
        };
        console[level] = host;
        console[level]("active", cycle);
        assert.deepEqual(getConsoleBuffer().map((entry) => entry.message), [`active ${cycle}`]);
        stop();
        assert.equal(console[level], host, "the host keeps its logging integration");
        console[level]("stopped", cycle);
        for (const old of retained) old("retained", cycle);
        assert.deepEqual(getConsoleBuffer(), [], "stopped wrappers are inert");
        initConsoleBuffer();
        for (const old of retained) old("old session", cycle);
        assert.deepEqual(getConsoleBuffer(), [], "old wrappers cannot record in a new session");
        console[level]("restarted", cycle);
        assert.deepEqual(getConsoleBuffer().map((entry) => entry.message), [`restarted ${cycle}`]);
        resetConsoleBuffer();
        assert.equal(console[level], host);
        assert.deepEqual(hostCalls, [["active", cycle], ["stopped", cycle], ["restarted", cycle]]);
      }
    });
    const expected: unknown[][] = [];
    for (let cycle = 0; cycle < 3; cycle++) {
      expected.push(["active", cycle], ["stopped", cycle]);
      for (let i = 0; i <= cycle; i++) expected.push(["retained", cycle]);
      for (let i = 0; i <= cycle; i++) expected.push(["old session", cycle]);
      expected.push(["restarted", cycle]);
    }
    assert.deepEqual(seen, expected, "every call reaches the original exactly once");
  });
}

/** Silences the real console while a block runs, and returns what it saw. */
function withSilencedConsole<T>(fn: () => T): { result: T; seen: unknown[][] } {
  const seen: unknown[][] = [];
  const realError = console.error;
  const realWarn = console.warn;
  console.error = (...a: unknown[]) => void seen.push(a);
  console.warn = (...a: unknown[]) => void seen.push(a);
  try {
    return { result: fn(), seen };
  } finally {
    console.error = realError;
    console.warn = realWarn;
  }
}

test("errors and warnings are recorded", () => {
  withSilencedConsole(() => {
    initConsoleBuffer();
    console.error("save failed");
    console.warn("slow response");
  });
  const entries = getConsoleBuffer();
  assert.equal(entries.length, 2);
  const [first, second] = entries;
  assert.ok(first && second, "both entries were recorded");
  assert.equal(first.level, "error");
  assert.equal(first.message, "save failed");
  assert.equal(second.level, "warn");
  assert.ok(!Number.isNaN(Date.parse(first.ts)), "each entry is timestamped");
});

test("the original console is still called", () => {
  const { seen } = withSilencedConsole(() => {
    initConsoleBuffer();
    console.error("passed through");
  });
  assert.deepEqual(seen, [["passed through"]], "nothing disappears from the console");
});

for (const level of ["error", "warn"] as const) {
  for (const kind of ["conversion", "name", "message", "proxy"] as const) {
    test(`${level} preserves unreadable ${kind} arguments and readable neighbours`, () => {
      const fail = () => { throw new Error("cannot inspect"); };
      let unreadable: unknown;
      if (kind === "conversion") {
        unreadable = { toJSON: fail, toString: fail };
      } else if (kind === "proxy") {
        const revocable = Proxy.revocable({}, {});
        revocable.revoke();
        unreadable = revocable.proxy;
      } else {
        unreadable = Object.defineProperty(new Error("hidden"), kind, { get: fail });
      }
      const args = ["before", unreadable, "after"];
      const { seen } = withSilencedConsole(() => {
        initConsoleBuffer({ maxMessageLength: 32 });
        assert.doesNotThrow(() => console[level](...args));
        assert.equal(getConsoleBuffer()[0]?.message, "before [Unserialisable] after");
        console[level](...args, "x".repeat(100));
      });
      assert.equal(seen.length, 2);
      assert.equal(seen[0]?.length, args.length);
      assert.equal(seen[1]?.length, args.length + 1);
      assert.equal(seen[1]?.[3], "x".repeat(100));
      for (const received of seen) {
        args.forEach((arg, i) => assert.equal(received[i], arg));
      }
      assert.equal(getConsoleBuffer()[1]?.message, "before [Unserialisable] after xx");
      assert.equal(getConsoleBuffer()[1]?.message.length, 32);
    });
  }

  test(`${level} calls the original once even when recording itself fails`, () => {
    const args = ["readable", { code: 42 }];
    const { seen } = withSilencedConsole(() => {
      initConsoleBuffer();
      const original = Date.prototype.toISOString;
      Date.prototype.toISOString = () => { throw new Error("clock failed"); };
      try {
        assert.doesNotThrow(() => console[level](...args));
      } finally {
        Date.prototype.toISOString = original;
      }
    });
    assert.equal(seen.length, 1);
    args.forEach((arg, i) => assert.equal(seen[0]?.[i], arg));
    assert.equal(getConsoleBuffer().length, 0);
  });
}

test("log and debug are deliberately not captured", () => {
  withSilencedConsole(() => {
    initConsoleBuffer();
    console.log("a customer email could sit in here");
    console.debug("and here");
  });
  assert.equal(getConsoleBuffer().length, 0);
});

test("Errors are serialised readably, and odd values do not throw", () => {
  withSilencedConsole(() => {
    initConsoleBuffer();
    console.error(new TypeError("x is not a function"));
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    console.error("circular:", circular);
    console.error(undefined, null, 42, Symbol("s"));
  });
  const messages = getConsoleBuffer().map((e) => e.message);
  assert.equal(messages[0], "TypeError: x is not a function");
  assert.ok(messages[1]?.startsWith("circular:"), "a circular structure degrades instead of throwing");
  assert.equal(getConsoleBuffer().length, 3);
});

test("the buffer keeps the most recent 50 entries, not the first 50", () => {
  withSilencedConsole(() => {
    initConsoleBuffer();
    for (let i = 0; i < 60; i++) console.error(`entry ${i}`);
  });
  const entries = getConsoleBuffer();
  assert.equal(entries.length, 50);
  assert.equal(entries[0]?.message, "entry 10", "the oldest were dropped");
  assert.equal(entries[49]?.message, "entry 59", "the newest is kept");
});

test("a very long message is clipped", () => {
  withSilencedConsole(() => {
    initConsoleBuffer();
    console.error("y".repeat(5000));
  });
  assert.equal(getConsoleBuffer()[0]?.message.length, 500);
});

test("initialising twice does not double-record", () => {
  withSilencedConsole(() => {
    initConsoleBuffer();
    initConsoleBuffer();
    console.error("once");
  });
  assert.equal(getConsoleBuffer().length, 1);
});

test("the returned buffer is a copy", () => {
  withSilencedConsole(() => {
    initConsoleBuffer();
    console.error("first");
  });
  const snapshot = getConsoleBuffer();
  snapshot[0]!.message = "redacted";
  snapshot.push({ ts: "", level: "error", message: "injected" });
  assert.equal(getConsoleBuffer().length, 1, "callers cannot mutate the buffer");
  assert.equal(getConsoleBuffer()[0]?.message, "first");
  assert.equal(buildReport({ type: "bug", message: "snapshot" }).console?.[0]?.message, "first");
});

test("uncaught errors are recorded once, even after a reset and re-init", () => {
  // Node has EventTarget but no window; a bare one is enough to stand in.
  const fakeWindow = new EventTarget();
  (globalThis as { window?: unknown }).window = fakeWindow;
  try {
    const fire = () =>
      fakeWindow.dispatchEvent(
        Object.assign(new Event("error"), { message: "boom", filename: "app.js", lineno: 7 }),
      );
    withSilencedConsole(() => {
      initConsoleBuffer();
      resetConsoleBuffer();
      initConsoleBuffer();
      fire();
    });
    const entries = getConsoleBuffer();
    assert.equal(entries.length, 1, "the old listener was removed on reset");
    assert.equal(entries[0]?.message, "Uncaught: boom (app.js:7)");

    resetConsoleBuffer();
    fire();
    assert.equal(getConsoleBuffer().length, 0, "nothing is recorded after a reset");
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});

test("an uncaught error carries the frames from its error object", () => {
  const fakeWindow = new EventTarget();
  (globalThis as { window?: unknown }).window = fakeWindow;
  try {
    withSilencedConsole(() => {
      initConsoleBuffer();
      const error = new TypeError("order.save is not a function");
      error.stack = [
        "TypeError: order.save is not a function",
        "    at saveOrder (https://app.test/main.js:12:9)",
        "    at https://app.test/vendor.js:1:1",
      ].join("\n");
      fakeWindow.dispatchEvent(
        Object.assign(new Event("error"), {
          message: "order.save is not a function",
          filename: "https://app.test/main.js",
          lineno: 12,
          error,
        }),
      );
    });
    const entry = getConsoleBuffer()[0];
    assert.equal(
      entry?.message,
      "Uncaught: order.save is not a function (https://app.test/main.js:12)",
      "the one-line message is unchanged",
    );
    assert.equal(entry?.stack?.length, 2, "the header line is not a frame");
    assert.equal(entry?.stack?.[0]?.fn, "saveOrder");
    assert.equal(entry?.stack?.[0]?.line, 12);
    const original = structuredClone(entry);
    assert.ok(entry?.stack?.[0]);
    entry.stack[0].file = "redacted.js";
    entry.stack[0].line = 99;
    entry.stack[0].fn = "redacted";
    entry.stack.pop();
    assert.deepEqual(getConsoleBuffer()[0], original);
    delete (globalThis as { window?: unknown }).window;
    assert.deepEqual(buildReport({ type: "bug", message: "snapshot" }).console?.[0], original);
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});

test("a rejection with no usable stack is still recorded, without one", () => {
  const fakeWindow = new EventTarget();
  (globalThis as { window?: unknown }).window = fakeWindow;
  try {
    withSilencedConsole(() => {
      initConsoleBuffer();
      // A promise can be rejected with anything at all, including a string.
      fakeWindow.dispatchEvent(
        Object.assign(new Event("unhandledrejection"), { reason: "gateway timeout" }),
      );
      const withFrames = Object.assign(new Error("nope"), {
        stack: "Error: nope\nretry@https://app.test/main.js:88:3",
      });
      fakeWindow.dispatchEvent(
        Object.assign(new Event("unhandledrejection"), { reason: withFrames }),
      );
    });
    const [plain, framed] = getConsoleBuffer();
    assert.equal(plain?.message, "Unhandled rejection: gateway timeout");
    assert.equal(plain?.stack, undefined, "no frames means no key at all");
    assert.deepEqual(framed?.stack, [
      { file: "https://app.test/main.js", line: 88, col: 3, fn: "retry" },
    ]);
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});

test("initConsoleBuffer returns the stop, and it is resetConsoleBuffer", () => {
  withSilencedConsole(() => {
    const originalError = console.error;
    const originalWarn = console.warn;
    const stop = initConsoleBuffer();
    console.error("save failed");
    assert.equal(typeof stop, "function");
    assert.equal(stop, resetConsoleBuffer, "the same function under both names");
    assert.equal(getConsoleBuffer().length, 1);
    stop();
    assert.equal(getConsoleBuffer().length, 0, "the stop empties the buffer");
    assert.equal(console.error, originalError, "and restores the original error function");
    assert.equal(console.warn, originalWarn, "and restores the original warn function");
  });
});

test("a second initConsoleBuffer returns the stop as well", () => {
  withSilencedConsole(() => {
    initConsoleBuffer();
    assert.equal(typeof initConsoleBuffer(), "function");
  });
});

test("maxEntries: 0 records nothing and patches nothing", () => {
  const { seen } = withSilencedConsole(() => {
    const real = console.error;
    initConsoleBuffer({ maxEntries: 0 });
    assert.equal(console.error, real, "an inert recorder does not patch the console");
    console.error("save failed");
    assert.equal(typeof initConsoleBuffer({ maxEntries: 0 }), "function");
  });
  assert.deepEqual(seen, [["save failed"]], "the application's own console is untouched");
  assert.equal(getConsoleBuffer().length, 0, "and nothing was recorded");
});

test("a maxEntries that is not a number falls back to the default bound", () => {
  withSilencedConsole(() => {
    initConsoleBuffer({ maxEntries: Number.NaN });
    for (let i = 0; i < MAX_CONSOLE_ENTRIES + 5; i++) console.error(`entry ${i}`);
  });
  assert.equal(
    getConsoleBuffer().length,
    MAX_CONSOLE_ENTRIES,
    "NaN must not remove the bound",
  );
  assert.equal(
    getConsoleBuffer().at(-1)?.message,
    `entry ${MAX_CONSOLE_ENTRIES + 4}`,
    "and the newest is the one that is kept",
  );
});
