/**
 * The site counts visits with the self-hosted Umami on stats.mahoje.dk. Two
 * things have to stay true, and neither shows in a unit test of the product:
 *
 * - every page that can be served carries the tracker tag with this site's
 *   website id and `data-domains`, and the Content-Security-Policy lets exactly
 *   that host in and nothing else (the policy allows no inline script, which is
 *   why the hooks are a file);
 * - what the tracker sends is the path and the campaign tags, never a query
 *   string, because Umami stores the whole URL it is given.
 *
 * Like the other site checks this reads the sources (the two landing pages, the
 * template in `scripts/build-docs.mjs` that gives every documentation page its
 * head, the headers file and the Dockerfile) and runs `site/visit-counter.js`
 * against a fake window, because the real tracker needs a browser and a host.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");

const WEBSITE_ID = "994726b3-5a5f-4774-a19f-710864b3d96e";
const TRACKER =
  `<script defer src="https://stats.mahoje.dk/s.js" data-website-id="${WEBSITE_ID}" ` +
  `data-domains="bugbottle.dev" data-before-send="umamiBeforeSend"></script>`;
const HOOKS = `<script src="/visit-counter.js" defer></script>`;

const pages: [string, string][] = [
  ["site/index.html", read("site/index.html")],
  ["site/da/index.html", read("site/da/index.html")],
  ["site/404.html", read("site/404.html")],
  ["the head scripts/build-docs.mjs gives every generated page", read("scripts/build-docs.mjs")],
];

for (const [name, text] of pages) {
  test(`${name} loads the hooks, then the Umami tracker for this website`, () => {
    assert.equal(text.split(TRACKER).length - 1, 1, "exactly one tracker tag, with this website id and domain");
    assert.equal(text.split(HOOKS).length - 1, 1, "exactly one tag for the hooks file");
    assert.ok(text.indexOf(HOOKS) < text.indexOf(TRACKER), "the hooks come first, so the hook exists for the first page view");
    assert.doesNotMatch(text, /holstjensen|plausible-init/i, "no trace of the old counter");
  });
}

test("the Content-Security-Policy lets stats.mahoje.dk send and receive, and no other host", () => {
  const conf = read("site/security-headers.conf");
  const policy = /add_header Content-Security-Policy "([^"]+)"/.exec(conf)?.[1];
  assert.ok(policy, "no Content-Security-Policy header in site/security-headers.conf");
  const directive = (name: string) => policy.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `));
  assert.equal(directive("script-src"), "script-src 'self' https://stats.mahoje.dk");
  assert.equal(directive("connect-src"), "connect-src 'self' https://stats.mahoje.dk");
  assert.doesNotMatch(policy, /holstjensen/);
  assert.doesNotMatch(directive("script-src") ?? "", /unsafe-inline/, "an inline script would need this; the hooks are a file");
});

test("the image ships the hooks file", () => {
  assert.match(read("site/Dockerfile"), /^COPY site\/visit-counter\.js \/usr\/share\/nginx\/html\/$/m);
});

/** `site/visit-counter.js` run against a fake window; returns what a page would have. */
function load(address = "https://bugbottle.dev") {
  const url = new URL(address);
  const listeners: Record<string, { fn: (e: unknown) => void; capture: unknown }[]> = {};
  const timers: (() => void)[] = [];
  const sandbox: Record<string, unknown> = {
    URL,
    URLSearchParams,
    location: { origin: url.origin, host: url.host, pathname: url.pathname, search: url.search },
    document: {
      addEventListener: (type: string, fn: (e: unknown) => void, capture: unknown) => {
        (listeners[type] ??= []).push({ fn, capture });
      },
    },
    setTimeout: (fn: () => void) => timers.push(fn),
  };
  sandbox.window = sandbox;
  /* Any touch of browser storage is recorded. The storage holds an old campaign, so a read would show on the link. */
  const touched: string[] = [];
  const storage = { getItem: () => '{"utm_source":"stored"}', setItem: () => {} };
  for (const name of ["sessionStorage", "localStorage"]) {
    Object.defineProperty(sandbox, name, {
      get: () => {
        touched.push(name);
        return storage;
      },
    });
  }
  Object.defineProperty(sandbox.document as object, "cookie", {
    get: () => {
      touched.push("cookie");
      return "";
    },
    set: () => touched.push("cookie"),
  });
  createContext(sandbox);
  runInContext(read("site/visit-counter.js"), sandbox);
  return { sandbox, listeners, timers, touched };
}

type Payload = { url: string; referrer?: string; name?: string };
const beforeSend = (payload: Payload, ctx = load()) =>
  (ctx.sandbox.umamiBeforeSend as (type: string, p: Payload) => Payload | false)("event", payload);

test("umamiBeforeSend keeps the path and only the campaign tags", () => {
  const out = beforeSend({ url: "/docs/install/?token=SECRET&utm_source=Nyhedsbrev&REF=x&code=abc#top" });
  assert.deepEqual(out, { url: "/docs/install/?utm_source=Nyhedsbrev&REF=x" });
  assert.equal((beforeSend({ url: "https://bugbottle.dev/?reset=SECRET" }) as Payload).url, "/");
});

test("umamiBeforeSend reduces a same-site referrer to its path and any other to origin and path", () => {
  assert.equal((beforeSend({ url: "/", referrer: "/da/?token=SECRET" }) as Payload).referrer, "/da/");
  assert.equal((beforeSend({ url: "/", referrer: "https://bugbottle.dev/docs/?x=1" }) as Payload).referrer, "/docs/");
  assert.equal(
    (beforeSend({ url: "/", referrer: "https://www.google.com/search?q=bugbottle" }) as Payload).referrer,
    "https://www.google.com/search",
  );
  assert.equal("referrer" in (beforeSend({ url: "/", referrer: "http://" }) as Payload), false);
});

test("umamiBeforeSend drops a page view whose URL did not change, but never an event", () => {
  const ctx = load();
  assert.ok(beforeSend({ url: "/?a=1" }, ctx));
  assert.equal(beforeSend({ url: "/?b=2" }, ctx), false);
  assert.ok(beforeSend({ url: "/", name: "File Download" }, ctx));
  assert.ok(beforeSend({ url: "/", name: "File Download" }, ctx));
  assert.ok(beforeSend({ url: "/docs/" }, ctx));
  assert.equal(beforeSend({ url: "http://" }, ctx), false);
});

const link = (href: string) => {
  const u = new URL(href);
  return { protocol: u.protocol, host: u.host, pathname: u.pathname, href: u.href };
};
const click = (a: unknown, type = "click", button = 0) => ({ type, button, target: { closest: () => a } });

type Ctx = ReturnType<typeof load>;
/** The page's capture-phase handler for a click or an auxclick. */
const handler = (ctx: Ctx, type: "click" | "auxclick") => {
  const entry = ctx.listeners[type]?.[0];
  assert.ok(entry, `a ${type} listener is registered`);
  return entry.fn;
};
/** `umami.track` calls as plain data. The objects are made inside the vm context, so compare their JSON, not their prototypes. */
const plain = (calls: unknown[][]) => JSON.parse(JSON.stringify(calls)) as unknown[][];

test("a click on an external link or a file is reported with its address", () => {
  const ctx = load();
  const calls: unknown[][] = [];
  ctx.sandbox.umami = { track: (...args: unknown[]) => calls.push(args) };
  assert.deepEqual(
    (ctx.listeners.click ?? []).map((l) => l.capture),
    [true],
  );
  const onClick = handler(ctx, "click");
  onClick(click(link("https://github.com/mahope/bugbottle")));
  onClick(click(link("https://bugbottle.dev/files/report.pdf")));
  onClick(click(link("https://bugbottle.dev/docs/install/")));
  onClick(click({ protocol: "mailto:", host: "", pathname: "a@b.dk", href: "mailto:a@b.dk" }));
  onClick({ type: "click", target: { closest: () => null } });
  const onAux = handler(ctx, "auxclick");
  onAux(click(link("https://example.org/"), "auxclick", 2));
  assert.deepEqual(plain(calls), [
    ["Outbound Link: Click", { url: "https://github.com/mahope/bugbottle" }],
    ["github-klik", { url: "https://github.com/mahope/bugbottle", kilde: "ingen-utm" }],
    ["File Download", { url: "https://bugbottle.dev/files/report.pdf" }],
  ]);
  onAux(click(link("https://example.org/"), "auxclick", 1));
  assert.equal(calls.length, 4);
});

test("a click before the tracker has loaded waits for it, and nothing ever throws", () => {
  const ctx = load();
  assert.doesNotThrow(() => handler(ctx, "click")(click(link("https://example.org/"))));
  assert.equal(ctx.timers.length, 1);
  const calls: unknown[][] = [];
  ctx.sandbox.umami = { track: (...args: unknown[]) => calls.push(args) };
  ctx.timers.shift()?.();
  assert.deepEqual(plain(calls), [["Outbound Link: Click", { url: "https://example.org/" }]]);

  // A tracker that never arrives (an ad blocker): 30 retries 500 ms apart (15 s), then it stops.
  const blocked = load();
  handler(blocked, "click")(click(link("https://example.org/")));
  let runs = 0;
  while (blocked.timers.length) {
    blocked.timers.shift()?.();
    runs++;
    assert.ok(runs <= 40, "the retries must stop");
  }
  assert.equal(runs, 30);
});

const DONATE = "https://donate.stripe.com/7sYeVcbn50wieFM8gDbMQ0c";
/** Clicks `href` on a page and returns the link afterwards with the events it sent. */
function follow(href: string, ctx: Ctx, type: "click" | "auxclick" = "click") {
  const calls: unknown[][] = [];
  ctx.sandbox.umami = { track: (...args: unknown[]) => calls.push(args) };
  const a = link(href);
  const event = click(a, type, type === "auxclick" ? 1 : 0);
  handler(ctx, type)(event);
  return { a, event, calls: plain(calls) };
}

test("a donation link carries the page, the source and the campaign tags, and is counted", () => {
  const ctx = load("https://bugbottle.dev/support/?utm_source=newsletter&utm_campaign=dec&token=SECRET");
  const { a, event, calls } = follow(DONATE, ctx);
  const expected = `${DONATE}?utm_source=newsletter&utm_campaign=dec&client_reference_id=bugbottle_support_newsletter`;
  assert.equal(a.href, expected);
  assert.deepEqual(calls, [
    ["Outbound Link: Click", { url: DONATE }],
    ["checkout-klik", { produkt: "bugbottle-donation", kilde: "newsletter" }],
  ]);
  handler(ctx, "click")(event);
  assert.equal(a.href, expected, "a second click does not add the tags twice");
  assert.equal(follow(DONATE, ctx, "auxclick").a.href, expected, "nor does a middle click lose them");
});

test("the campaign stays on its own page: nothing is stored or read back", () => {
  const first = load("https://bugbottle.dev/?utm_source=linkedin&utm_medium=social");
  follow(DONATE, first);
  assert.deepEqual(first.touched, []);

  const next = load("https://bugbottle.dev/support/");
  const { a, calls } = follow(DONATE, next);
  assert.equal(a.href, `${DONATE}?client_reference_id=bugbottle_support`);
  assert.deepEqual(calls[1], ["checkout-klik", { produkt: "bugbottle-donation", kilde: "ingen-utm" }]);
  const npm = follow("https://www.npmjs.com/package/bugbottle", next);
  assert.equal(npm.a.href, "https://www.npmjs.com/package/bugbottle", "only the donation link is rewritten");
  assert.deepEqual(next.touched, []);
});

test("the address is read at the click, and old tags do not stay on the link", () => {
  const ctx = load("https://bugbottle.dev/support/?utm_source=before");
  const { a, event } = follow(DONATE, ctx);
  (ctx.sandbox.location as { search: string }).search = "?utm_medium=now";
  handler(ctx, "click")(event);
  assert.equal(a.href, `${DONATE}?client_reference_id=bugbottle_support&utm_medium=now`);
});

test("a visit without campaign tags adds only the reference", () => {
  const { a } = follow(DONATE, load("https://bugbottle.dev/?ref=x&token=SECRET"));
  assert.equal(a.href, `${DONATE}?client_reference_id=bugbottle_home`);
});

test("a hostile or endless tag is cut down to what Stripe accepts", () => {
  const source = encodeURIComponent(`a@b.dk <script>${"x".repeat(5000)}`);
  const { a } = follow(DONATE, load(`https://bugbottle.dev/docs/api/?utm_source=${source}`));
  const params = new URL(a.href).searchParams;
  assert.match(params.get("utm_source") ?? "", /^[A-Za-z0-9_-]{150}$/);
  assert.match(params.get("client_reference_id") ?? "", /^bugbottle_docs-api_[A-Za-z0-9_-]{1,181}$/);
  assert.ok((params.get("client_reference_id") ?? "").length <= 200);
});
