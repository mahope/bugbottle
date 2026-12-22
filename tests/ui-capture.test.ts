import { mock, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { da, en } from "../src/locales.ts";

/**
 * Send pressed before the picture is there, and send pressed with no network.
 * happy-dom is installed on `globalThis` before the module under test is
 * imported, as in `ui-queue.test.ts`.
 */
const win = new Window({ url: "https://example.test/orders" });
const globals = globalThis as unknown as Record<string, unknown>;
const forced = new Set([
  "window",
  "document",
  "navigator",
  "location",
  "getComputedStyle",
  "Element",
  "HTMLElement",
  "Node",
  "Event",
  "CustomEvent",
  "MouseEvent",
  "KeyboardEvent",
]);
for (const key of Object.getOwnPropertyNames(win)) {
  if (key.startsWith("_")) continue;
  if (!forced.has(key) && key in globals) continue;
  try {
    globals[key] = (win as unknown as Record<string, unknown>)[key];
  } catch {
    // A few window properties are getter-only; none of them matter here.
  }
}

const { mountBugbottle } = await import("../src/ui/index.ts");

const ENDPOINT = "https://example.test/api/bug-reports";
const PICTURE = "data:image/png;base64,UElDVFVSRQ==";

/** Lets every microtask and the queue behind `captureScreenshot` run. */
async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

type Overrides = Partial<Parameters<typeof mountBugbottle>[0]>;

/**
 * A panel whose renders wait to be told how they went. A form that opens on
 * "idea" takes no picture by itself, so each test ticks the box when it wants one.
 * The clean-up is the test's own, failed or not: a render left open would hold
 * the capture queue, and every test after this one, for thirty seconds.
 */
function setup(t: TestContext, overrides: Overrides = {}) {
  const bodies: Record<string, unknown>[] = [];
  const renders: { finish: (url: string) => void; fail: (err: Error) => void }[] = [];
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    initialType: "idea",
    screenshot: () =>
      new Promise<string>((finish, fail) => {
        renders.push({ finish, fail });
      }),
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "B-1" }), { status: 201 });
    },
    ...overrides,
  });
  t.after(async () => {
    widget.destroy();
    for (const render of renders) render.finish(PICTURE);
    await settle();
  });
  widget.open();
  const root = widget.host.shadowRoot!;
  const box = root.querySelector<HTMLInputElement>(".check input")!;
  const message = root.querySelector("textarea")!;
  message.value = "The save button does nothing";
  return {
    widget, bodies, renders, message,
    send: root.querySelector<HTMLButtonElement>(".send")!,
    status: root.querySelector<HTMLElement>(".status")!,
    thanks: root.querySelector<HTMLElement>(".thanks")!,
    tick(on: boolean) {
      box.checked = on;
      box.dispatchEvent(new Event("change"));
    },
    box,
  };
}

const SENT = en.messages.sentWithId!.replace("{id}", "B-1");

test("Send waits for the picture that is still being taken, and says so", async (t) => {
  const p = setup(t);
  p.tick(true);
  await settle();
  assert.equal(p.status.textContent, en.ui.capturing, "the capture is visible before Send");
  p.send.click();
  await settle();
  assert.equal(p.bodies.length, 0, "nothing leaves without the picture");
  assert.equal(p.send.textContent, en.ui.capturing);
  assert.equal(p.send.disabled, true);

  p.renders[0]!.finish(PICTURE);
  await settle();
  assert.equal(p.bodies.length, 1);
  assert.equal(p.bodies[0]!.screenshotDataUrl, PICTURE);
  assert.equal(p.thanks.hidden, false);
  assert.equal(p.thanks.querySelector("p")!.textContent, SENT);
  assert.equal(p.send.textContent, en.ui.send);
});

test("a picture that never comes is given up on after five seconds, and the reporter is told", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const errors: unknown[] = [];
    const p = setup(t, { locale: da, onError: (err) => errors.push(err) });
    p.tick(true);
    await settle();
    p.send.click();
    await settle();
    mock.timers.tick(4_999);
    await settle();
    assert.equal(p.bodies.length, 0, "still waiting");
    mock.timers.tick(1);
    await settle();
    assert.equal(p.bodies.length, 1, "the words are sent anyway");
    assert.equal(p.bodies[0]!.screenshotDataUrl, undefined);
    assert.ok(p.thanks.querySelector("p")!.textContent!.endsWith(da.ui.withoutScreenshot!));
    assert.equal(errors.length, 1);
    p.renders[0]!.finish(PICTURE);
    await settle();
  } finally {
    mock.timers.reset();
  }
});

test("a picture that fails while Send waits sends the report and says it is missing", async (t) => {
  const p = setup(t);
  p.tick(true);
  await settle();
  p.send.click();
  await settle();
  p.renders[0]!.fail(new Error("tainted canvas"));
  await settle();
  assert.equal(p.bodies.length, 1);
  assert.equal(p.thanks.querySelector("p")!.textContent, `${SENT}\n${en.ui.withoutScreenshot}`);
});

test("an onError that throws over a failed picture does not leave Send waiting, and is still heard", async (t) => {
  const thrown: unknown[] = [];
  // Where the browser would report it as uncaught, which would fail this test.
  t.mock.method(globalThis, "queueMicrotask", (job: () => void) => {
    try {
      job();
    } catch (err) {
      thrown.push(err);
    }
  });
  const p = setup(t, {
    onError: () => {
      throw new Error("host bug");
    },
  });
  p.tick(true);
  await settle();
  p.send.click();
  await settle();
  p.renders[0]!.fail(new Error("tainted canvas"));
  await settle();
  assert.equal(p.bodies.length, 1);
  assert.equal(p.thanks.hidden, false);
  assert.equal(p.send.disabled, false);
  assert.deepEqual(thrown.map(String), ["Error: host bug"]);
});

test("the confirmation is about the report that left, not a box ticked while it was leaving", async (t) => {
  for (const queued of [false, true]) {
    let answer!: () => void;
    const p = setup(t, {
      fetch: () =>
        new Promise<Response>((resolve, reject) => {
          answer = () =>
            queued
              ? reject(new TypeError("Failed to fetch"))
              : resolve(new Response(JSON.stringify({ id: "B-1" }), { status: 201 }));
        }),
      queue: {
        enqueue: () => {},
        flush: async () => 0,
        size: () => 0,
        clear: () => {},
        destroy: () => {},
      },
    });
    p.tick(true);
    await settle();
    p.send.click();
    await settle();
    p.renders[0]!.fail(new Error("tainted canvas"));
    await settle();
    p.tick(true);
    answer();
    await settle();
    assert.equal(
      p.thanks.querySelector("p")!.textContent,
      `${queued ? en.messages.queued : SENT}\n${en.ui.withoutScreenshot}`,
    );
    for (const render of p.renders) render.finish(PICTURE);
    await settle();
  }
});

test("opening the panel keeps the picture already on its way", async (t) => {
  // A form that starts on "bug" takes its picture when it is mounted.
  const p = setup(t, { initialType: "bug" });
  await settle();
  p.send.click();
  await settle();
  assert.equal(p.bodies.length, 0);
  p.renders[0]!.finish(PICTURE);
  await settle();
  assert.equal(p.renders.length, 1, "one picture, not one for the mount and one for the opening");
  assert.equal(p.bodies.length, 1);
  assert.equal(p.bodies[0]!.screenshotDataUrl, PICTURE);
});

test("a queued report says that its picture is missing too", async (t) => {
  const queued: unknown[] = [];
  const p = setup(t, {
    fetch: async () => { throw new TypeError("Failed to fetch"); },
    queue: {
      enqueue: (report) => void queued.push(report),
      flush: async () => 0,
      size: () => queued.length,
      clear: () => {},
      destroy: () => {},
    },
  });
  p.tick(true);
  await settle();
  p.renders[0]!.fail(new Error("tainted canvas"));
  await settle();
  assert.equal(p.status.textContent, en.messages.screenshotFailed);
  p.send.click();
  await settle();
  assert.equal(queued.length, 1);
  assert.equal(
    p.thanks.querySelector("p")!.textContent,
    `${en.messages.queued}\n${en.ui.withoutScreenshot}`,
  );
});

test("unticking the box while Send waits sends at once, with nothing to apologise for", async (t) => {
  const p = setup(t);
  p.tick(true);
  await settle();
  p.send.click();
  await settle();
  p.tick(false);
  await settle();
  assert.equal(p.bodies.length, 1);
  assert.equal(p.bodies[0]!.screenshotDataUrl, undefined);
  assert.equal(p.thanks.querySelector("p")!.textContent, SENT);
  p.renders[0]!.finish(PICTURE);
  await settle();
});

test("what is written during the wait is what is sent, and an emptied box is not sent", async (t) => {
  const p = setup(t);
  p.tick(true);
  await settle();
  p.send.click();
  await settle();
  p.message.value = "";
  p.renders[0]!.finish(PICTURE);
  await settle();
  assert.equal(p.bodies.length, 0);
  assert.equal(p.status.textContent, en.messages.empty);
  assert.equal(p.send.disabled, false);
  p.message.value = "The save button does nothing on Safari";
  p.send.click();
  await settle();
  assert.equal(p.bodies[0]!.message, "The save button does nothing on Safari");
  assert.equal(p.bodies[0]!.screenshotDataUrl, PICTURE);
});

test("the capturing line does not wipe an error shown meanwhile", async (t) => {
  const p = setup(t);
  p.message.value = "";
  p.tick(true);
  await settle();
  p.send.click();
  await settle();
  assert.equal(p.status.textContent, en.messages.empty);
  p.renders[0]!.finish(PICTURE);
  await settle();
  assert.equal(p.status.textContent, en.messages.empty);
});

test("offline without a queue says so, in the reporter's language, and keeps the draft", async (t) => {
  const original = Object.getOwnPropertyDescriptor(navigator, "onLine");
  Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
  try {
    for (const locale of [en, da]) {
      const p = setup(t, { locale, fetch: async () => { throw new TypeError("Failed to fetch"); } });
      p.tick(true);
      await settle();
      p.renders[0]!.finish(PICTURE);
      await settle();
      p.send.click();
      await settle();
      assert.equal(p.status.textContent, locale.ui.offline);
      assert.equal(p.status.dataset.kind, "error");
      assert.equal(p.message.value, "The save button does nothing");
      assert.equal(p.box.checked, true, "the picture is still on the draft");
      assert.equal(p.send.disabled, false, "and it can be sent again");
    }
  } finally {
    if (original) Object.defineProperty(navigator, "onLine", original);
    else delete (navigator as unknown as Record<string, unknown>).onLine;
  }
});

test("an answer from the server is shown as it is, even when the browser thinks it is offline", async (t) => {
  Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
  try {
    const p = setup(t, {
      fetch: async () => new Response(JSON.stringify({ error: "That project is closed" }), { status: 400 }),
    });
    p.send.click();
    await settle();
    assert.equal(p.status.textContent, "That project is closed");
  } finally {
    delete (navigator as unknown as Record<string, unknown>).onLine;
  }
});
