import { test, beforeEach, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { da, en } from "../src/locales.ts";

/**
 * The area and element modes in a page: the overlay, the keys that leave it,
 * the crop that comes out at the device's pixel ratio, the panel's three
 * buttons, and the form state that carries the region to the report.
 *
 * happy-dom has no renderer and no canvas, so the renderer, the canvas and
 * `Image` are stand-ins that record what they are asked for: the picture a
 * renderer returns names its own size, `Image` reads it back, and the canvas
 * records every `drawImage` and `strokeRect`.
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
  "HTMLCanvasElement",
  "Node",
  "Event",
  "CustomEvent",
  "MouseEvent",
  "KeyboardEvent",
  "PointerEvent",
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

/** The picture's size travels inside its own data URL, so `Image` can read it back. */
class FakeImage {
  naturalWidth = 0;
  naturalHeight = 0;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(value: string) {
    const size = /W(\d+)x(\d+)/.exec(value);
    setTimeout(() => {
      if (!size) return this.onerror?.();
      this.naturalWidth = Number(size[1]);
      this.naturalHeight = Number(size[2]);
      this.onload?.();
    }, 0);
  }
}
globals.Image = FakeImage;

type Call = [string, ...unknown[]];
let calls: Call[] = [];
const context = {
  drawImage: (...args: unknown[]) => calls.push(["drawImage", ...args]),
  strokeRect: (...args: unknown[]) => calls.push(["strokeRect", ...args]),
  strokeStyle: "",
  lineWidth: 0,
};
const canvasProto = (win as unknown as { HTMLCanvasElement: { prototype: Record<string, unknown> } })
  .HTMLCanvasElement.prototype;
canvasProto.getContext = () => context;
canvasProto.toDataURL = function (this: { width: number; height: number }) {
  return `data:image/png;base64,W${this.width}x${this.height}`;
};

const { selectArea, captureArea, captureElement } = await import("../src/region.ts");
const { mountBugbottle } = await import("../src/ui/index.ts");
const { createReportState } = await import("../src/report-state.ts");
const { captureScreenshot } = await import("../src/capture.ts");

/** A renderer that renders nothing and returns a picture of the body's size at the ratio asked. */
let rendered: number[] = [];
const renderer = async (_root: HTMLElement, opts: { pixelRatio: number }) => {
  rendered.push(opts.pixelRatio);
  return `data:image/png;base64,W${1000 * opts.pixelRatio}x${3000 * opts.pixelRatio}`;
};

function setScroll(x: number, y: number) {
  Object.defineProperty(window, "scrollX", { value: x, configurable: true });
  Object.defineProperty(window, "scrollY", { value: y, configurable: true });
}

function setRect(node: Element, r: { left: number; top: number; width: number; height: number }) {
  (node as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({
    ...r,
    x: r.left,
    y: r.top,
    right: r.left + r.width,
    bottom: r.top + r.height,
  });
}

const overlay = () => document.querySelector<HTMLElement>('[data-bugbottle="region"]');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function pointer(target: EventTarget, type: string, x: number, y: number) {
  target.dispatchEvent(
    new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, bubbles: true, button: 0 }),
  );
}
function key(name: string) {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
}

beforeEach(() => {
  document.body.innerHTML = "";
  calls = [];
  rendered = [];
  setScroll(0, 0);
  Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true });
  Object.defineProperty(window, "innerWidth", { value: 1000, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 600, configurable: true });
  setRect(document.body, { left: 0, top: 0, width: 1000, height: 3000 });
});

test("the overlay is a named dialog that takes focus, says what to do and gives focus back", async () => {
  const before = document.createElement("button");
  document.body.append(before);
  before.focus();
  const pending = selectArea({ instructions: "Drag it" });
  const layer = overlay();
  assert.ok(layer, "an overlay is mounted");
  assert.equal(layer.getAttribute("role"), "dialog");
  assert.equal(layer.getAttribute("aria-modal"), "true");
  assert.equal(layer.getAttribute("aria-label"), "Drag it");
  assert.equal(document.activeElement, layer);
  const hint = layer.shadowRoot?.querySelector(".hint");
  assert.equal(hint?.textContent, "Drag it");
  assert.equal(hint?.getAttribute("role"), "status");
  key("Escape");
  assert.equal(await pending, null);
  assert.equal(overlay(), null, "the overlay is gone");
  assert.equal(document.activeElement, before, "focus is back where it was");
});

test("a drag resolves with the rectangle in page and viewport coordinates", async () => {
  setScroll(0, 1800);
  const pending = selectArea();
  const layer = overlay()!;
  pointer(layer, "pointerdown", 300, 120);
  pointer(layer, "pointermove", 200, 160);
  const box = layer.shadowRoot!.querySelector<HTMLElement>(".box")!;
  assert.equal(box.style.display, "block", "the box follows the pointer");
  assert.equal(box.style.left, "200px");
  pointer(layer, "pointerup", 100, 220);
  assert.deepEqual(await pending, {
    rect: { x: 100, y: 1920, width: 200, height: 100 },
    viewport: { x: 100, y: 120, width: 200, height: 100 },
  });
});

test("a drag smaller than the minimum is a stray click, and the overlay stays", async () => {
  const pending = selectArea({ minSize: 10 });
  const layer = overlay()!;
  pointer(layer, "pointerdown", 100, 100);
  pointer(layer, "pointerup", 105, 140);
  await tick();
  assert.ok(overlay(), "still selecting");
  key("Escape");
  assert.equal(await pending, null);
});

test("Enter takes the visible page, which is the keyboard's way through", async () => {
  setScroll(0, 400);
  const pending = selectArea();
  key("Enter");
  assert.deepEqual(await pending, {
    rect: { x: 0, y: 400, width: 1000, height: 600 },
    viewport: { x: 0, y: 0, width: 1000, height: 600 },
  });
});

test("a held Enter from the button that opened the overlay is not a choice", async () => {
  const pending = selectArea();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true }));
  await tick();
  assert.ok(overlay(), "still selecting");
  key("Escape");
  assert.equal(await pending, null);
});

test("a nonsense minimum size falls back to the default rather than accepting a click", async () => {
  const pending = selectArea({ minSize: Number.NaN });
  const layer = overlay()!;
  pointer(layer, "pointerdown", 100, 100);
  pointer(layer, "pointerup", 101, 101);
  await tick();
  assert.ok(overlay(), "a one-pixel drag is still a stray click");
  key("Escape");
  assert.equal(await pending, null);
});

test("the signal cancels a selection, and an aborted one never mounts", async () => {
  const controller = new AbortController();
  const pending = selectArea({ signal: controller.signal });
  controller.abort();
  assert.equal(await pending, null);
  assert.equal(overlay(), null);
  assert.equal(await selectArea({ signal: controller.signal }), null);
  assert.equal(overlay(), null);
});

test("an area is rendered at the device pixel ratio and cut out at it", async () => {
  Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });
  setScroll(0, 1000);
  // Scrolled, the body's box starts above the viewport.
  setRect(document.body, { left: 0, top: -1000, width: 1000, height: 3000 });
  const pending = captureArea(renderer);
  const layer = overlay()!;
  pointer(layer, "pointerdown", 100, 50);
  pointer(layer, "pointerup", 400, 200);
  const shot = await pending;
  assert.deepEqual(rendered, [2], "rendered once, at the device's ratio");
  assert.deepEqual(calls[0], ["drawImage", calls[0]![1], 200, 2100, 600, 300, 0, 0, 600, 300]);
  assert.equal(shot?.dataUrl, "data:image/png;base64,W600x300");
  assert.deepEqual(shot?.region, {
    mode: "area",
    rect: { x: 100, y: 1050, width: 300, height: 150 },
    viewport: { x: 100, y: 50, width: 300, height: 150 },
  });
});

test("an area waits for the renderer's library like a whole page does", async () => {
  let loads = 0;
  const pending = captureArea(Object.assign(renderer.bind(null), { load: async () => void loads++ }));
  const layer = overlay()!;
  pointer(layer, "pointerdown", 100, 50);
  pointer(layer, "pointerup", 400, 200);
  await pending;
  assert.equal(loads, 1);
});

test("a very long page requests a safe ratio and crops using the actual picture", async () => {
  setRect(document.body, { left: 0, top: 0, width: 2000, height: 1000000 });
  Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });
  const pending = captureArea(async (_root, opts) => {
    assert.ok(opts.pixelRatio > 0 && opts.pixelRatio < 0.1);
    assert.ok(2000 * 1000000 * opts.pixelRatio ** 2 <= 16000000);
    return "data:image/png;base64,W100x50000";
  });
  pointer(overlay()!, "pointerdown", 100, 100);
  pointer(overlay()!, "pointerup", 500, 300);
  const shot = await pending;
  assert.equal(shot?.dataUrl, "data:image/png;base64,W20x10");
  assert.deepEqual(calls[0]!.slice(2), [5, 5, 20, 10, 0, 0, 20, 10]);
});

test("annotate draws the rectangle on the whole page instead of cutting it out", async () => {
  const pending = captureArea(renderer, { annotate: true });
  const layer = overlay()!;
  pointer(layer, "pointerdown", 10, 20);
  pointer(layer, "pointerup", 110, 70);
  const shot = await pending;
  assert.equal(shot?.region?.annotated, true);
  assert.equal(shot?.dataUrl, "data:image/png;base64,W1000x3000", "the whole page");
  const strokes = calls.filter(([name]) => name === "strokeRect");
  assert.equal(strokes.length, 2, "a dark stroke under a light one");
  assert.deepEqual(strokes[1]!.slice(1), [10, 20, 100, 50]);
});

test("an area waiting behind another capture is cut out of the page as it is rendered", async () => {
  Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });
  let release!: () => void;
  const first = captureScreenshot(
    () => new Promise<string>((resolve) => (release = () => resolve("data:image/png;base64,W1x1"))),
  );
  // A renderer that pictures the root at the size it has when it is called.
  const sized = async (root: HTMLElement, opts: { pixelRatio: number }) => {
    const r = root.getBoundingClientRect();
    rendered.push(opts.pixelRatio);
    return `data:image/png;base64,W${r.width * opts.pixelRatio}x${r.height * opts.pixelRatio}`;
  };
  const pending = captureArea(sized);
  const layer = overlay()!;
  pointer(layer, "pointerdown", 100, 50);
  pointer(layer, "pointerup", 400, 200);
  await tick();
  // While it waits, the page narrows, grows taller and scrolls.
  setScroll(0, 500);
  setRect(document.body, { left: 0, top: -500, width: 800, height: 4000 });
  release();
  await first;
  const shot = await pending;
  assert.deepEqual(rendered, [2]);
  assert.deepEqual(calls[0]!.slice(2), [200, 100, 600, 300, 0, 0, 600, 300]);
  assert.deepEqual(shot?.region?.rect, { x: 100, y: 50, width: 300, height: 150 });
});

test("an annotated area waiting behind another capture is framed where it is rendered", async () => {
  let release!: () => void;
  const first = captureScreenshot(
    () => new Promise<string>((resolve) => (release = () => resolve("data:image/png;base64,W1x1"))),
  );
  const sized = async (root: HTMLElement, opts: { pixelRatio: number }) => {
    const r = root.getBoundingClientRect();
    return `data:image/png;base64,W${r.width * opts.pixelRatio}x${r.height * opts.pixelRatio}`;
  };
  const pending = captureArea(sized, { annotate: true });
  const layer = overlay()!;
  pointer(layer, "pointerdown", 10, 20);
  pointer(layer, "pointerup", 110, 70);
  await tick();
  setRect(document.body, { left: 0, top: 0, width: 500, height: 6000 });
  release();
  await first;
  await pending;
  const strokes = calls.filter(([name]) => name === "strokeRect");
  assert.deepEqual(strokes[1]!.slice(1), [10, 20, 100, 50]);
});

test("an element is picked with a high-contrast box and cut out with its padding", async () => {
  Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });
  const button = document.createElement("button");
  button.setAttribute("aria-label", "Save order");
  button.textContent = "Save";
  document.body.append(button);
  setRect(button, { left: 100, top: 300, width: 80, height: 30 });

  const pending = captureElement(renderer, { instructions: "Pick it" });
  const layer = overlay()!;
  assert.equal(layer.getAttribute("role"), null, "the page underneath keeps the pointer");
  assert.match(layer.style.cssText, /pointer-events: ?none/);
  assert.equal(layer.shadowRoot!.querySelector(".hint")?.textContent, "Pick it");

  pointer(button, "pointermove", 120, 310);
  const box = layer.shadowRoot!.querySelector<HTMLElement>(".box")!;
  assert.equal(box.style.display, "block");
  assert.equal(box.style.width, "80px");

  button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  const shot = await pending;
  assert.equal(overlay(), null);
  assert.equal(shot?.element?.tag, "button");
  assert.equal(shot?.element?.text, "Save");
  assert.equal(shot?.region?.mode, "element");
  assert.equal(shot?.region?.selector, shot?.element?.selector);
  // 8 CSS pixels of padding on every side, at 2x.
  assert.deepEqual(calls[0]!.slice(2), [184, 584, 192, 92, 0, 0, 192, 92]);
});

test("Escape leaves the element picker with nothing taken", async () => {
  const pending = captureElement(renderer);
  key("Escape");
  assert.equal(await pending, null);
  assert.equal(overlay(), null);
  assert.deepEqual(rendered, []);
});

// ---- the panel

const ENDPOINT = "https://example.test/api/bug-reports";

function recordingFetch() {
  const bodies: Record<string, unknown>[] = [];
  const fetch = async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({ id: "rep_1" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { bodies, fetch: fetch as typeof globalThis.fetch };
}

const fakeShot = {
  dataUrl: "data:image/png;base64,W10x10",
  region: {
    mode: "element" as const,
    rect: { x: 1, y: 2, width: 3, height: 4 },
    viewport: { x: 1, y: 2, width: 3, height: 4 },
    selector: "button#save",
  },
  element: {
    selector: "button#save",
    tag: "button",
    text: "Save",
    rect: { x: 1, y: 2, width: 3, height: 4 },
    attributes: {},
  },
};

test("without region the panel offers no modes at all", () => {
  const widget = mountBugbottle({ endpoint: ENDPOINT, screenshot: renderer });
  const row = widget.host.shadowRoot!.querySelector<HTMLElement>(".modes")!;
  assert.equal(row.hidden, true);
  assert.equal(row.querySelectorAll("button").length, 0);
  widget.destroy();
});

test("the four choices are a labelled group in the reporter's language", () => {
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    screenshot: renderer,
    region: async () => null,
    locale: da,
  });
  const row = widget.host.shadowRoot!.querySelector<HTMLElement>(".modes")!;
  assert.equal(row.hidden, false);
  assert.equal(row.getAttribute("role"), "group");
  assert.equal(row.getAttribute("aria-label"), da.ui.shotModeLabel);
  const labels = [...row.querySelectorAll("button")].map((b) => b.textContent);
  assert.deepEqual(labels, [da.ui.shotNone, da.ui.shotPage, da.ui.shotArea, da.ui.shotElement]);
  // A locale written before the modes existed falls back to English.
  const { shotModeLabel: _a, shotNone: _n, shotPage: _b, shotArea: _c, shotElement: _d, ...old } = da.ui;
  widget.setLocale({ ...da, ui: old });
  assert.equal(row.getAttribute("aria-label"), en.ui.shotModeLabel);
  assert.equal(row.querySelector("button")!.textContent, en.ui.shotNone);
  widget.destroy();
});

test("picking an element for the picture hides the panel, then sends the region and the element", async () => {
  const { bodies, fetch } = recordingFetch();
  const asked: { mode: string; instructions?: string }[] = [];
  let release: (value: typeof fakeShot) => void = () => {};
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    fetch,
    screenshot: renderer,
    locale: da,
    region: (_render, mode, options) => {
      asked.push({ mode, instructions: options?.instructions });
      return new Promise((resolve) => (release = resolve));
    },
  });
  widget.open();
  await tick();
  const root = widget.host.shadowRoot!;
  const panel = root.querySelector<HTMLElement>(".panel")!;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(".modes button")];
  buttons[3]!.click();
  assert.equal(panel.hidden, true, "the panel is out of the way while picking");
  assert.deepEqual(asked, [{ mode: "element", instructions: da.ui.picking }]);

  release(fakeShot);
  await tick();
  await tick();
  assert.equal(panel.hidden, false);
  assert.equal(root.activeElement, buttons[3], "focus returns to the button");
  assert.equal(buttons[3]!.getAttribute("aria-pressed"), "true");
  assert.equal(buttons[0]!.getAttribute("aria-pressed"), "false");
  assert.equal(buttons[1]!.getAttribute("aria-pressed"), "false");
  assert.equal(root.querySelector<HTMLImageElement>(".preview")!.src, fakeShot.dataUrl);

  root.querySelector("textarea")!.value = "The save button does nothing";
  root.querySelector<HTMLButtonElement>(".send")!.click();
  await tick();
  await tick();
  assert.equal(bodies.length, 1);
  assert.deepEqual(bodies[0]!.screenshotRegion, fakeShot.region);
  assert.deepEqual(bodies[0]!.elements, [fakeShot.element]);
  assert.equal(bodies[0]!.screenshotDataUrl, fakeShot.dataUrl);
  widget.destroy();
});

test("a cancelled selection leaves the picture that was there", async () => {
  let calls = 0;
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    screenshot: renderer,
    region: async () => {
      calls++;
      return null;
    },
  });
  widget.open();
  await tick();
  await tick();
  const root = widget.host.shadowRoot!;
  const before = root.querySelector<HTMLImageElement>(".preview")!.src;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(".modes button")];
  assert.equal(buttons[1]!.getAttribute("aria-pressed"), "true", "the whole page, as it opened");
  buttons[2]!.click();
  await tick();
  assert.equal(calls, 1);
  assert.equal(root.querySelector<HTMLImageElement>(".preview")!.src, before);
  assert.equal(buttons[1]!.getAttribute("aria-pressed"), "true");
  widget.destroy();
});

test("with the modes there is one way to choose the picture, and no picture is the start", async () => {
  const { bodies, fetch } = recordingFetch();
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    fetch,
    screenshot: renderer,
    region: async () => null,
    types: ["other", "bug"],
  });
  const root = widget.host.shadowRoot!;
  const box = root.querySelector<HTMLElement>(".check")!;
  const note = root.querySelector<HTMLElement>("#bb-shot-note")!;
  const pickBtn = root.querySelector<HTMLElement>(".pick")!;
  const row = root.querySelector<HTMLElement>(".modes")!;
  assert.equal(box.hidden, true, "the box is not a second way to say it");
  assert.equal(pickBtn.hidden, true, "the Element mode is the picker");
  assert.equal(row.getAttribute("aria-describedby"), note.id);
  assert.equal(row.nextElementSibling, note, "the note sits under the row");
  widget.open();
  await tick();
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(".modes button")];
  const pressed = () => buttons.map((b) => b.getAttribute("aria-pressed"));
  assert.deepEqual(pressed(), ["true", "false", "false", "false"], "no picture until one is chosen");
  assert.equal(note.hidden, true, "nothing to describe yet");

  buttons[1]!.click();
  await tick();
  await tick();
  assert.deepEqual(pressed(), ["false", "true", "false", "false"]);
  assert.equal(note.hidden, false);
  assert.equal(root.querySelector<HTMLImageElement>(".preview")!.hidden, false);

  buttons[0]!.click();
  assert.deepEqual(pressed(), ["true", "false", "false", "false"]);
  assert.equal(note.hidden, true);
  assert.equal(root.querySelector<HTMLImageElement>(".preview")!.hidden, true);

  root.querySelector("textarea")!.value = "No picture, please";
  root.querySelector<HTMLButtonElement>(".send")!.click();
  await tick();
  await tick();
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0]!.screenshotDataUrl, undefined);
  widget.destroy();
});

test("a cancelled area with no picture before leaves no picture chosen", async () => {
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    screenshot: renderer,
    region: async () => null,
    types: ["other"],
  });
  widget.open();
  await tick();
  const root = widget.host.shadowRoot!;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(".modes button")];
  buttons[2]!.click();
  await tick();
  await tick();
  assert.deepEqual(
    buttons.map((b) => b.getAttribute("aria-pressed")),
    ["true", "false", "false", "false"],
  );
  assert.equal(root.querySelector<HTMLElement>("#bb-shot-note")!.hidden, true);
  widget.destroy();
});

/** A renderer that waits for `open()` before it answers, the way a slow page renders. */
function gatedRenderer(fail = false) {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  const render = async (_root: HTMLElement, _opts: { pixelRatio: number }) => {
    await gate;
    if (fail) throw new Error("the renderer gave up");
    return "data:image/png;base64,W1000x3000";
  };
  return { render, open: () => open() };
}

test("None wins over a whole-page picture that is still being taken", async () => {
  const { bodies, fetch } = recordingFetch();
  const slow = gatedRenderer();
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    fetch,
    screenshot: slow.render,
    region: async () => null,
    types: ["other"],
  });
  widget.open();
  await tick();
  const root = widget.host.shadowRoot!;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(".modes button")];
  buttons[1]!.click();
  await tick();
  buttons[0]!.click();
  slow.open();
  await tick();
  await tick();
  assert.deepEqual(
    buttons.map((b) => b.getAttribute("aria-pressed")),
    ["true", "false", "false", "false"],
  );
  assert.equal(root.querySelector<HTMLImageElement>(".preview")!.hidden, true);
  root.querySelector("textarea")!.value = "No picture, please";
  root.querySelector<HTMLButtonElement>(".send")!.click();
  await tick();
  await tick();
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0]!.screenshotDataUrl, undefined);
  widget.destroy();
});

test("a whole-page picture that finishes late in the panel does not replace an attached area", async () => {
  const { bodies, fetch } = recordingFetch();
  const slow = gatedRenderer();
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    fetch,
    screenshot: slow.render,
    region: async () => fakeShot,
    types: ["bug"],
  });
  // A bug ticks the picture, so opening starts a whole-page render.
  widget.open();
  await tick();
  const root = widget.host.shadowRoot!;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(".modes button")];
  buttons[0]!.click();
  buttons[2]!.click();
  await tick();
  await tick();
  assert.equal(root.querySelector<HTMLImageElement>(".preview")!.src, fakeShot.dataUrl);
  slow.open();
  await tick();
  await tick();
  assert.equal(root.querySelector<HTMLImageElement>(".preview")!.src, fakeShot.dataUrl);
  root.querySelector("textarea")!.value = "The save button does nothing";
  root.querySelector<HTMLButtonElement>(".send")!.click();
  await tick();
  await tick();
  assert.equal(bodies[0]!.screenshotDataUrl, fakeShot.dataUrl);
  assert.deepEqual(bodies[0]!.screenshotRegion, fakeShot.region);
  widget.destroy();
});

test("a picture that fails after None was chosen is not reported as a failure", async () => {
  const slow = gatedRenderer(true);
  const errors: unknown[] = [];
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    screenshot: slow.render,
    region: async () => null,
    types: ["bug"],
    onError: (err) => errors.push(err),
  });
  widget.open();
  await tick();
  const root = widget.host.shadowRoot!;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(".modes button")];
  buttons[0]!.click();
  slow.open();
  await tick();
  await tick();
  await tick();
  assert.deepEqual(errors, []);
  assert.equal(root.querySelector<HTMLElement>(".status")!.textContent, "");
  assert.equal(buttons[0]!.getAttribute("aria-pressed"), "true");
  widget.destroy();
});

test("two quick clicks on Whole page leave the page's fields as they were", async () => {
  const field = document.createElement("input");
  field.type = "password";
  field.value = "hunter2";
  document.body.append(field);
  // Every render waits for its own gate, so the second click is queued behind the first.
  const gates: (() => void)[] = [];
  const seen: string[] = [];
  const render = async (_root: HTMLElement, _opts: { pixelRatio: number }) => {
    seen.push(field.value);
    const n = gates.length;
    await new Promise<void>((resolve) => gates.push(resolve));
    return `data:image/png;base64,SHOT${n}`;
  };
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    screenshot: render,
    region: async () => null,
    types: ["other"],
  });
  widget.open();
  await tick();
  const root = widget.host.shadowRoot!;
  const page = root.querySelectorAll<HTMLButtonElement>(".modes button")[1]!;
  page.click();
  await tick();
  page.click();
  await tick();
  assert.equal(gates.length, 1, "the second render waits for the first");
  gates[0]!();
  await tick();
  await tick();
  assert.equal(gates.length, 2, "the second click is not ignored");
  assert.deepEqual(seen, ["•••••••", "•••••••"]);
  assert.equal(field.value, "•••••••", "masked again under the second render");
  gates[1]!();
  await tick();
  await tick();
  assert.equal(field.value, "hunter2");
  assert.equal(root.querySelector<HTMLImageElement>(".preview")!.src, "data:image/png;base64,SHOT1");
  widget.destroy();
  field.remove();
});

test("elementPicker: false leaves the Element mode out of the row as well", () => {
  // The privacy table names elementPicker: false as the switch that keeps
  // elements off the report, and the Element mode attaches one.
  const widget = mountBugbottle({
    endpoint: ENDPOINT,
    screenshot: renderer,
    region: async () => null,
    elementPicker: false,
    locale: da,
  });
  const root = widget.host.shadowRoot!;
  const labels = [...root.querySelectorAll(".modes button")].map((b) => b.textContent);
  assert.deepEqual(labels, [da.ui.shotNone, da.ui.shotPage, da.ui.shotArea]);
  assert.equal(root.querySelector<HTMLElement>(".pick")!.hidden, true);
  widget.destroy();
});

test("without region the box, its note and the picker are as they were", () => {
  const widget = mountBugbottle({ endpoint: ENDPOINT, screenshot: renderer, types: ["other"] });
  const root = widget.host.shadowRoot!;
  assert.equal(root.querySelector<HTMLElement>(".check")!.hidden, false);
  assert.equal(root.querySelector<HTMLElement>("#bb-shot-note")!.hidden, false);
  assert.equal(root.querySelector<HTMLElement>(".pick")!.hidden, false);
  widget.destroy();
});

// ---- the headless form

test("attachScreenshot puts a region on the form state and the report", async () => {
  const { bodies, fetch } = recordingFetch();
  const original = globalThis.fetch;
  globalThis.fetch = fetch;
  try {
    const store = createReportState({ endpoint: ENDPOINT, screenshot: renderer });
    store.actions.attachScreenshot(null);
    assert.equal(store.getState().screenshot, null, "a cancelled selection changes nothing");
    store.actions.attachScreenshot(fakeShot);
    const state = store.getState();
    assert.equal(state.screenshot, fakeShot.dataUrl);
    assert.equal(state.includeScreenshot, true);
    assert.deepEqual(state.screenshotRegion, fakeShot.region);
    assert.deepEqual(state.elements, [fakeShot.element]);

    store.actions.setMessage("The total is wrong");
    assert.equal(await store.actions.submit(), true);
    assert.deepEqual(bodies[0]!.screenshotRegion, fakeShot.region);
    assert.equal(store.getState().screenshotRegion, null, "a sent report leaves an empty form");

    store.actions.attachScreenshot(fakeShot);
    store.actions.toggleScreenshot(false);
    assert.equal(store.getState().screenshotRegion, null, "no picture, no region");
  } finally {
    globalThis.fetch = original;
  }
});

test("a whole-page capture that finishes late does not replace an attached area", async () => {
  let finish: (value: string) => void = () => {};
  const slow = (_root: HTMLElement, _opts: { pixelRatio: number }) =>
    new Promise<string>((resolve) => (finish = resolve));
  const store = createReportState({ endpoint: ENDPOINT, screenshot: slow });
  void store.actions.recapture();
  store.actions.attachScreenshot(fakeShot);
  // The render starts once the capture queue reaches it.
  await tick();
  finish("data:image/png;base64,W1x1");
  await tick();
  assert.equal(store.getState().screenshot, fakeShot.dataUrl);
  assert.deepEqual(store.getState().screenshotRegion, fakeShot.region);
  assert.equal(store.getState().status.kind, "idle");
});

test("a whole-page capture that fails late does not take an attached area off the report", async () => {
  let fail: (err: Error) => void = () => {};
  const slow = (_root: HTMLElement, _opts: { pixelRatio: number }) =>
    new Promise<string>((_resolve, reject) => (fail = reject));
  const store = createReportState({ endpoint: ENDPOINT, screenshot: slow });
  void store.actions.recapture();
  store.actions.attachScreenshot(fakeShot);
  // The render starts once the capture queue reaches it.
  await tick();
  fail(new Error("the renderer gave up"));
  await tick();
  await tick();
  assert.equal(store.getState().includeScreenshot, true);
  assert.equal(store.getState().screenshot, fakeShot.dataUrl);
  assert.equal(store.getState().status.kind, "idle");
});

for (const lifecycle of ["reset", "opt-out", "destroy", "attach", "submit"] as const) {
  for (const outcome of ["success", "failure"] as const) {
    test(`${lifecycle}: late capture ${outcome} leaves current form untouched`, async (t) => {
      t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 201 }));
      let finish!: (value: string) => void;
      let fail!: (error: Error) => void;
      const store = createReportState({
        endpoint: ENDPOINT,
        screenshot: () => new Promise<string>((resolve, reject) => {
          finish = resolve;
          fail = reject;
        }),
      });
      const pending = store.actions.recapture();
      await tick();
      if (lifecycle === "reset") store.actions.reset();
      if (lifecycle === "opt-out") store.actions.toggleScreenshot(false);
      if (lifecycle === "destroy") store.destroy();
      if (lifecycle === "submit") {
        store.actions.setMessage("The total is wrong");
        assert.equal(await store.actions.submit(), true);
        assert.equal(store.getState().status.kind, "sent");
      }
      if (lifecycle === "attach") {
        store.actions.attachScreenshot(fakeShot);
        await store.actions.submit(); // A newer validation error owns the status.
      }
      const current = store.getState();
      if (outcome === "success") finish("data:image/png;base64,W1x1");
      else fail(new Error("the renderer gave up"));
      await pending;
      assert.equal(store.getState(), current, "stale completion must not notify or change state");
    });
  }
}

test("reset allows a fresh capture while the old renderer is still pending", async () => {
  let finish!: (value: string) => void;
  let started = 0;
  const store = createReportState({
    endpoint: ENDPOINT,
    screenshot: () => {
      started++;
      return started === 1
        ? new Promise<string>((resolve) => { finish = resolve; })
        : Promise.resolve("data:image/png;base64,W2x2");
    },
  });
  const old = store.actions.recapture();
  await tick();
  store.actions.reset();
  const fresh = store.actions.recapture();
  finish("data:image/png;base64,W1x1");
  await Promise.all([old, fresh]);
  assert.equal(started, 2);
  assert.equal(store.getState().screenshot, "data:image/png;base64,W2x2");
  assert.equal(store.getState().status.kind, "idle");
});

for (const outcome of ["success", "failure"] as const) {
  test(`submission keeps its status and attachment after late capture ${outcome}`, async () => {
    let finish!: (value: string) => void;
    let fail!: (error: Error) => void;
    let approve!: () => void;
    const approval = new Promise<void>((resolve) => { approve = resolve; });
    const store = createReportState({
      endpoint: ENDPOINT,
      screenshot: () => new Promise<string>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      }),
      beforeSend: async () => { await approval; return null; },
    });
    const capture = store.actions.recapture();
    await tick();
    store.actions.toggleScreenshot(false);
    store.actions.attachScreenshot(fakeShot);
    store.actions.setMessage("The total is wrong");
    const submission = store.actions.submit();
    const current = store.getState();
    assert.equal(current.status.kind, "sending");
    try {
      if (outcome === "success") finish("data:image/png;base64,W1x1");
      else fail(new Error("the renderer gave up"));
      await capture;
      assert.equal(store.getState(), current);
      assert.deepEqual(current.screenshotRegion, fakeShot.region);
      assert.equal(current.includeScreenshot, true);
    } finally {
      approve();
      await submission;
    }
  });
}

const LATE_SHOT = "data:image/png;base64,W1x1";

/** A form whose renderer and whose network both wait to be told how they ended. */
function pendingForm(t: TestContext) {
  let finish!: (value: string) => void;
  let fail!: (error: Error) => void;
  let answer!: (response: Response) => void;
  const bodies: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", (_url: unknown, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Promise<Response>((resolve) => { answer = resolve; });
  });
  const store = createReportState({
    endpoint: ENDPOINT,
    screenshot: () => new Promise<string>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    }),
  });
  return {
    store,
    bodies,
    finish: (value: string) => finish(value),
    fail: (error: Error) => fail(error),
    answer: (status: number) => answer(new Response("{}", { status })),
  };
}

test("a picture still rendering when an empty form is sent is in the next attempt", async (t) => {
  const { store, bodies, finish, answer } = pendingForm(t);
  const capture = store.actions.recapture();
  await tick();
  assert.equal(await store.actions.submit(), false);
  finish(LATE_SHOT);
  await capture;
  const { status, screenshot } = store.getState();
  assert.equal(screenshot, LATE_SHOT);
  assert.equal(status.kind === "error" && status.reason, "empty", "the validation error stays");
  store.actions.setMessage("The total is wrong");
  const submission = store.actions.submit();
  await tick();
  answer(201);
  assert.equal(await submission, true);
  assert.equal(bodies[0]?.screenshotDataUrl, LATE_SHOT);
});

for (const landing of ["during", "after"] as const) {
  test(`a picture that lands ${landing} a failed delivery is in the next attempt`, async (t) => {
    const { store, bodies, finish, answer } = pendingForm(t);
    const capture = store.actions.recapture();
    await tick();
    store.actions.setMessage("The total is wrong");
    const first = store.actions.submit();
    await tick();
    if (landing === "during") {
      finish(LATE_SHOT);
      await capture;
      assert.equal(store.getState().status.kind, "sending");
    }
    answer(500);
    assert.equal(await first, false);
    if (landing === "after") {
      finish(LATE_SHOT);
      await capture;
    }
    const { status, screenshot } = store.getState();
    assert.equal(screenshot, LATE_SHOT);
    assert.equal(status.kind === "error" && status.reason, "send-failed");
    const second = store.actions.submit();
    await tick();
    answer(201);
    assert.equal(await second, true);
    assert.equal(bodies[0]?.screenshotDataUrl ?? null, null);
    assert.equal(bodies[1]?.screenshotDataUrl, LATE_SHOT);
  });
}

test("a render that fails during a delivery turns the picture off and keeps the status", async (t) => {
  const { store, fail, answer } = pendingForm(t);
  const capture = store.actions.recapture();
  await tick();
  store.actions.setMessage("The total is wrong");
  const submission = store.actions.submit();
  await tick();
  fail(new Error("the renderer gave up"));
  await capture;
  assert.equal(store.getState().status.kind, "sending");
  assert.equal(store.getState().includeScreenshot, false);
  answer(500);
  assert.equal(await submission, false);
});

test("a capture started by a listener that hears 'sent' belongs to the next report", async (t) => {
  const { store, finish, answer } = pendingForm(t);
  store.actions.setMessage("The total is wrong");
  let next: Promise<void> | undefined;
  store.subscribe(() => {
    if (store.getState().status.kind === "sent" && !next) next = store.actions.recapture();
  });
  const submission = store.actions.submit();
  await tick();
  answer(201);
  assert.equal(await submission, true);
  await tick();
  finish(LATE_SHOT);
  await next;
  assert.equal(store.getState().screenshot, LATE_SHOT);
  assert.equal(store.getState().status.kind, "idle");
});
