import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { applySheet } from "../src/sheet.ts";

/**
 * Which of the two ways a stylesheet reaches a shadow root. That the first one
 * is what a strict Content-Security-Policy lets through is a browser's answer,
 * not happy-dom's: `scripts/csp-smoke.mjs` asks one.
 */
const win = new Window({ url: "https://example.test/orders" });
const globals = globalThis as unknown as Record<string, unknown>;
globals.document = win.document;

const CSS = ".panel{color:red}";

function shadow(): ShadowRoot {
  const host = document.createElement("div");
  document.body.append(host);
  return host.attachShadow({ mode: "open" });
}

afterEach(() => {
  globals.CSSStyleSheet = win.CSSStyleSheet;
  document.body.innerHTML = "";
});
globals.CSSStyleSheet = win.CSSStyleSheet;

test("the sheet is constructed, and no style element is written", () => {
  const root = shadow();
  applySheet(root, CSS);
  assert.equal(root.adoptedStyleSheets.length, 1);
  assert.match(root.adoptedStyleSheets[0]!.cssRules[0]!.cssText, /color: red/);
  assert.equal(root.querySelector("style"), null);
});

test("a browser without constructable stylesheets gets a style element", () => {
  // Safari before 16.4 has the class and refuses to construct it.
  globals.CSSStyleSheet = class {
    constructor() {
      throw new TypeError("Illegal constructor");
    }
  };
  const root = shadow();
  applySheet(root, CSS);
  assert.equal(root.querySelector("style")?.textContent, CSS);
});

test("a shadow root that refuses the constructed sheet gets a style element", () => {
  // What a browser does when the host was mounted in another document.
  const root = shadow();
  Object.defineProperty(root, "adoptedStyleSheets", {
    set() {
      throw new Error("NotAllowedError");
    },
  });
  applySheet(root, CSS);
  assert.equal(root.querySelector("style")?.textContent, CSS);
});
