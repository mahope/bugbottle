import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { pickElementWithKeyboard } from "../src/keyboard-picker.ts";
import { createReportState } from "../src/report-state.ts";
import { da, de, en, es, fr, nb, nl, sv } from "../src/locales.ts";
import { localesExtra } from "../src/locales-extra.ts";

/**
 * The picker's contract without a layout: happy-dom gives every element a size
 * of zero, so the size is a stand-in. What is visible, where focus goes and what
 * reaches the page is `scripts/keyboard-picker-smoke.mjs`, in Chrome.
 */
const win = new Window({ url: "https://example.test/" });
const doc = win.document;
Object.assign(globalThis, {
  window: win,
  document: doc,
  Element: win.Element,
  NodeFilter: win.NodeFilter,
  getComputedStyle: () => ({ display: "block", opacity: "1", visibility: "visible" }),
});
win.Element.prototype.getBoundingClientRect = () => new win.DOMRect(0, 0, 10, 10);
win.Element.prototype.scrollIntoView = () => {};

const surface = () => doc.querySelector<never>('[data-bugbottle="picker"]') as unknown as HTMLElement | null;
const key = (type: "keydown" | "keyup", name: string, init: object = {}) => {
  const event = new win.KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, ...init });
  (surface() ?? doc.body as unknown as HTMLElement).dispatchEvent(event as unknown as Event);
  return event;
};
const press = (name: string) => {
  key("keydown", name);
  key("keyup", name);
};

/** Long enough for a picker that has stopped to have cleaned up. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  doc.documentElement.lang = "en";
  doc.body.innerHTML = '<h1 id="title">Orders</h1><p id="text">Two</p><button id="save">Save</button>';
});

test("Enter attaches on release, so it cannot press the button that gets focus back", async () => {
  const picking = pickElementWithKeyboard();
  press("Tab");
  key("keydown", "Enter");
  await settle();
  assert.ok(surface(), "still picking while the key is down");
  key("keyup", "Enter");
  assert.equal((await picking)?.selector, "h1#title");
  assert.equal(surface(), null);
});

test("a held Enter attaches nothing that was not outlined when it was pressed", async () => {
  const picking = pickElementWithKeyboard();
  // The Enter that started the picker is still held down.
  key("keydown", "Enter", { repeat: true });
  press("Tab");
  key("keydown", "Enter", { repeat: true });
  key("keyup", "Enter");
  assert.ok(surface(), "nothing was attached");
  press("Escape");
  assert.equal(await picking, null);
});

test("moving between two elements that read the same changes what is said", async () => {
  doc.body.innerHTML = "<img><img><img>";
  const said = () => surface()!.querySelector('[role="status"]')!.textContent;
  const picking = pickElementWithKeyboard();
  const lines: (string | null)[] = [];
  for (let i = 0; i < 3; i++) {
    press("Tab");
    lines.push(said());
  }
  assert.deepEqual(lines.map((line) => line?.trim()), ["img", "img", "img"]);
  assert.notEqual(lines[0], lines[1]);
  assert.notEqual(lines[1], lines[2]);
  press("Escape");
  await picking;
});

test("Escape stops on release, so it does not also close what is behind", async () => {
  const picking = pickElementWithKeyboard();
  key("keydown", "Escape");
  await settle();
  assert.ok(surface(), "still picking while the key is down");
  assert.equal(key("keyup", "Escape").defaultPrevented, true);
  assert.equal(await picking, null);
});

test("browser shortcuts and other keys are left to the page", async () => {
  const picking = pickElementWithKeyboard();
  assert.equal(key("keydown", "Tab", { ctrlKey: true }).defaultPrevented, false);
  assert.equal(key("keydown", "ArrowLeft", { altKey: true }).defaultPrevented, false);
  assert.equal(key("keydown", "a").defaultPrevented, false);
  assert.equal(key("keydown", "Tab").defaultPrevented, true);
  press("Escape");
  await picking;
});

test("ignore and removed elements are passed over", async () => {
  const picking = pickElementWithKeyboard({ ignore: (el) => el.id === "text" });
  press("Home");
  press("ArrowDown");
  doc.getElementById("save")!.remove();
  press("Enter");
  assert.ok(surface(), "an element that is gone cannot be attached");
  press("ArrowDown");
  press("Enter");
  assert.equal((await picking)?.selector, "h1#title");
});

test("a signal that is already aborted never shows the picker", async () => {
  const picking = pickElementWithKeyboard({ signal: AbortSignal.abort() });
  assert.equal(surface(), null);
  assert.equal(await picking, null);
});

test("the instructions are in every language the package has", async () => {
  const read = async (tag: string) => {
    doc.documentElement.lang = tag;
    const picking = pickElementWithKeyboard();
    const line = surface()!.getAttribute("aria-label")!;
    press("Escape");
    await picking;
    return line;
  };
  const english = await read("en-GB");
  assert.equal(await read("xx"), english, "an unknown language is answered in English");
  assert.equal(await read("__proto__"), english);
  const lines = new Set([english]);
  const locales = [en, da, sv, nb, de, nl, fr, es, ...Object.values(localesExtra)];
  for (const locale of locales) lines.add(await read(locale.code));
  assert.equal(lines.size, new Set(locales.map((locale) => locale.code)).size);
  assert.equal(await read("no"), await read("nb-NO"));
});

test("instructions replaces the line", async () => {
  const picking = pickElementWithKeyboard({ instructions: "Pick one" });
  assert.equal(surface()!.getAttribute("aria-label"), "Pick one");
  press("Escape");
  await picking;
});

test("a form starts the picker it was given", async () => {
  const form = createReportState({ endpoint: "/reports", picker: pickElementWithKeyboard });
  const picking = form.actions.pickElement();
  press("Tab");
  press("Enter");
  await picking;
  assert.deepEqual(form.getState().elements.map((el) => el.selector), ["h1#title"]);
  const cancelled = form.actions.pickElement();
  form.destroy();
  assert.equal(await cancelled, null);
  assert.equal(surface(), null);
});
