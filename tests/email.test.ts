import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { renderReportEmail } from "../src/sinks/email.ts";
import { da, en } from "../src/locales.ts";
import type { MarkdownOptions } from "../src/markdown.ts";

const report = {
  type: "bug",
  message: "The save button does nothing\nIt worked yesterday.",
  contact: "anna@example.com",
  context: { url: "/orders/91", viewport: "1440×900", userAgent: "Chrome 141" },
  elements: [{ selector: "form > button#save", tag: "button", text: "Save", attributes: {}, rect: { x: 1, y: 2, width: 3, height: 4 } }],
  breadcrumbs: [{ kind: "click", target: "button#save", ts: "2026-12-22T10:00:00.000Z" }],
  network: [{ method: "PUT", url: "/api/orders/91", status: 500, ms: 412 }],
  console: [{ level: "error", message: "save failed", ts: "2026-12-22T10:00:01.000Z" }],
  perf: { lcp: 1200 },
  storage: { cookies: ["theme"] },
};

function render(raw: unknown, markdown: MarkdownOptions = {}, locale = en): string {
  return renderReportEmail(raw, { locale, markdown }).html;
}

function dom(html: string) {
  const { document } = new Window();
  document.write(html);
  return document;
}

test("the mail has the message, the facts and the evidence, each under its heading", () => {
  const html = render(report);
  const page = dom(html);
  assert.equal(page.querySelector("h1")?.textContent, "The save button does nothing");
  assert.deepEqual(
    [...page.querySelectorAll("h2")].map((h) => h.textContent),
    [
      "Environment",
      "Element pointed at",
      "Console",
      "What happened before",
      "Requests",
      "Performance",
      "Storage",
    ],
  );
  const text = page.body.textContent ?? "";
  for (const expected of ["It worked yesterday.", "anna@example.com", "/orders/91", "1440×900", "Chrome 141", "save failed", "PUT 500", "1200 ms", "theme"]) {
    assert.ok(text.includes(expected), `the mail says ${expected}`);
  }
});

test("the layout is presentation tables that cannot grow wider than a phone", () => {
  const page = dom(render(report));
  const tables = [...page.querySelectorAll("table")];
  assert.ok(tables.length > 0);
  for (const table of tables) {
    assert.equal(table.getAttribute("role"), "presentation");
    assert.match(table.getAttribute("style") ?? "", /table-layout:fixed/);
  }
  const line = [...page.querySelectorAll("p")].find((p) => p.textContent?.includes("save failed"));
  assert.match(line?.getAttribute("style") ?? "", /white-space:pre-wrap/);
  assert.match(line?.getAttribute("style") ?? "", /overflow-wrap:anywhere/);
});

test("the inbox preview is the message, and dark mode is declared and styled", () => {
  const html = render(report);
  const preheader = dom(html).querySelector("body > div");
  assert.match(preheader?.getAttribute("style") ?? "", /display:none/);
  assert.match(preheader?.textContent ?? "", /^The save button does nothing It worked yesterday\./);
  assert.match(html, /<meta name="color-scheme" content="light dark">/);
  assert.match(html, /@media \(prefers-color-scheme:dark\)/);
});

test("markup in a report is text in the mail, wherever it was put", () => {
  const evil = `<script>alert(1)</script>"><img src=x onerror='alert(2)'>-->`;
  const html = render(
    {
      type: "bug",
      message: `${evil}\n${evil}`,
      contact: evil,
      context: { url: `/${evil}`, viewport: evil, userAgent: evil, language: evil, timezone: evil },
      elements: [{ selector: evil, tag: "a", text: evil, attributes: { title: evil }, rect: { x: 0, y: 0, width: 1, height: 1 } }],
      breadcrumbs: [{ kind: "click", target: evil, text: evil }],
      network: [{ method: "GET", url: evil, status: 0, ms: 1, error: evil }],
      console: [{ level: "error", message: evil, stack: [{ fn: evil, file: evil, line: 1, col: 1 }] }],
      notes: [evil],
      storage: { local: [{ key: evil, length: 1 }], cookies: [evil], values: { [evil]: evil } },
    },
    { facts: { [evil]: evil }, screenshotUrl: `https://files.example.com/${evil}` },
  );
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;\/script&gt;&quot;&gt;&lt;img src=x onerror=&#39;/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<img/i);
});

test("a stored screenshot is a button, and only a web address becomes a link", () => {
  const url = "https://files.example.com/a.png?x=1&y=2";
  const link = dom(render(report, { screenshotUrl: url })).querySelector("a");
  assert.equal(link?.textContent, "View screenshot");
  assert.equal(link?.getAttribute("href"), url);

  const script = render(report, { screenshotUrl: "javascript:alert(1)" });
  assert.equal(dom(script).querySelectorAll("a").length, 0);
  assert.doesNotMatch(script, /href="javascript/i);
});

test("the caller's own link is a link, and a reporter's address is not", () => {
  const html = render(
    { ...report, contact: "https://evil.example" },
    { facts: { Inbox: "https://bugs.example.com/r/91" } },
  );
  const hrefs = [...dom(html).querySelectorAll("a")].map((a) => a.getAttribute("href"));
  assert.deepEqual(hrefs, ["https://bugs.example.com/r/91"]);
});

test("a picture that could not come along is mentioned rather than promised", () => {
  const html = render({ ...report, screenshotDataUrl: "data:image/png;base64,AAAA" });
  assert.match(html, /The report has a screenshot, but it is not in this mail\./);
});

test("the text part calls a picture attached only when it is", () => {
  const raw = { ...report, screenshotDataUrl: "data:image/png;base64,AAAA" };
  const textOf = (inlineImage?: { cid: string; bytes: Uint8Array }) =>
    renderReportEmail(raw, { locale: en, markdown: {}, inlineImage }).markdown;
  assert.match(textOf(), /\| Screenshot \| in the report, but not in this mail \|/);
  assert.match(textOf({ cid: "c", bytes: new Uint8Array(24) }), /\| Screenshot \| attached \|/);
});

test("an attached picture is drawn at its own width, up to the column", () => {
  const png = (width: number) => {
    const bytes = new Uint8Array(24);
    new DataView(bytes.buffer).setUint32(16, width);
    return bytes;
  };
  const widthOf = (bytes: Uint8Array) =>
    dom(renderReportEmail(report, { locale: en, markdown: {}, inlineImage: { cid: "c", bytes } }).html)
      .querySelector("img")
      ?.getAttribute("width");
  assert.equal(widthOf(png(200)), "200");
  assert.equal(widthOf(png(2880)), "536");
  assert.equal(widthOf(new Uint8Array(3)), "536", "a header too short to read falls back");
});

test("a long first line is clipped in the heading and whole in the body", () => {
  const message = "word ".repeat(40).trim();
  const page = dom(render({ type: "bug", message }));
  assert.match(page.querySelector("h1")?.textContent ?? "", /…$/);
  assert.ok([...page.querySelectorAll("p")].some((p) => p.textContent === message));
});

test("the locale decides the language of the mail, and a malformed report still renders", () => {
  assert.match(render(report, {}, da), /<html lang="da"[\s\S]*Der er kommet en ny rapport/);
  for (const raw of [null, 7, "x", { message: 4, console: "no", context: [] }]) {
    assert.equal(dom(render(raw)).querySelector("h1")?.textContent, "Feedback");
  }
});

/** A report with every field past its limit, written with one repeated string. */
function filled(unit: string) {
  const long = (n: number) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
  const many = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
  const keys = () => many(90, (i) => ({ key: `${i}${long(900)}`, length: 1 }));
  const names = ["id", "name", "role", "type", "href", "title", "alt", "placeholder", "aria-label", "data-testid", ...many(10, (i) => `data-${i}`)];
  return {
    type: "bug",
    message: long(9000),
    contact: long(900),
    context: Object.fromEntries(
      ["url", "viewport", "userAgent", "screen", "language", "timezone", "connection"].map((k) => [k, long(9000)]),
    ),
    screenshotRegion: { mode: "element", selector: long(900), rect: { x: 0, y: 0, width: 1, height: 1 } },
    notes: many(9, () => long(900)),
    elements: many(20, () => ({
      selector: long(900),
      tag: "a",
      text: long(900),
      attributes: Object.fromEntries(names.map((name) => [name, long(900)])),
      rect: { x: 0, y: 0, width: 1, height: 1 },
    })),
    breadcrumbs: many(90, () => ({ kind: "click", target: long(900), text: long(900) })),
    network: many(90, () => ({ method: "GET", url: long(9000), status: 500, ms: 1 })),
    console: many(90, () => ({
      level: "error",
      message: long(9000),
      stack: many(10, () => ({ fn: long(900), file: long(900), line: 1, col: 1 })),
    })),
    storage: {
      local: keys(),
      session: keys(),
      cookies: many(190, (i) => `${i}${long(900)}`),
      values: Object.fromEntries(many(40, (i) => [`${i}${long(90)}`, long(900)])),
    },
  };
}

// One byte a character, two, three, and the ones that escaping or a code span
// makes longer than they were.
for (const unit of ["x", "é", "漢", "😀", "<", '"', "`x", '`"']) {
  test(`a report filled to its limits with ${unit} stays under the size Gmail cuts a mail at`, () => {
    const html = render(filled(unit));
    const bytes = Buffer.byteLength(html);
    assert.ok(bytes < 102_000, `the mail is ${bytes} bytes`);
    const page = dom(html);
    assert.match(page.body.textContent ?? "", /Console \(last \d+ of 50\)/);
    const message = unit.repeat(4000 / unit.length);
    assert.ok([...page.querySelectorAll("p")].some((p) => p.textContent === message), "the message is whole");
  });
}

test("a list is only shortened below ten when the mail would be too big", () => {
  const console = Array.from({ length: 50 }, (_, i) => ({ level: "error", message: `entry ${i}` }));
  assert.match(render({ ...report, console }), /Console \(last 10 of 50\)/);
});
