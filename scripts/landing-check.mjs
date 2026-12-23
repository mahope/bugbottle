/**
 * What the two landing pages owe somebody who has just arrived, measured in a
 * real Chrome because only a layout engine knows where a button ended up:
 *
 *   - At 390x844 and 1440x900 the first screen holds the install command with a
 *     working copy button, the link to star the repository, and the links to
 *     the WordPress plugin and the Marketplace action.
 *   - The corner button of the demo panel covers none of the text on that
 *     screen.
 *   - The hero's "Open the panel" opens it, and still lands on the demo, with a
 *     second chance to open the panel, when the network drops its files. The
 *     page stays where it is until every one of them is back, and then loads
 *     again in a browser that will not import a failed module twice.
 *   - At 390 pixels every link and button is at least 44x44, and no two of
 *     them claim the same spot. Offenders are listed, not counted. The panel
 *     itself is closed; its own controls are `scripts/a11y-audit.mjs`'s.
 *
 *     npm run build                            # the demo runs the real dist/
 *     node scripts/landing-check.mjs
 *     node scripts/landing-check.mjs --origin http://127.0.0.1:8089
 *
 * The third part of `npm run a11y`, so CI's `browser` job runs it.
 */

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findChrome, loadPuppeteer } from "./chrome.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const flag = process.argv.indexOf("--origin");
let origin = flag === -1 ? undefined : process.argv[flag + 1];
let server;
if (!origin) {
  // site/ at the root and dist/ under /dist/, the pair site/nginx.conf serves.
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://localhost").pathname));
    const base = path.startsWith("/dist/") ? root : join(root, "site");
    const file = join(base, extname(path) ? path : join(path, "index.html"));
    if (!file.startsWith(base)) return void res.writeHead(403).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${server.address().port}`;
}

const CORNER_SHOWS = () =>
  document
    .querySelector("[data-bugbottle=ui]")
    ?.shadowRoot.querySelector(".trigger")
    .checkVisibility({ visibilityProperty: true });
const CORNER_HIDDEN = () =>
  !document
    .querySelector("[data-bugbottle=ui]")
    ?.shadowRoot.querySelector(".trigger")
    .checkVisibility({ visibilityProperty: true });
const PANEL_HAS_FOCUS = () =>
  document.querySelector("[data-bugbottle=ui]")?.shadowRoot.activeElement?.matches("textarea");
/* The panel's entry, and a module only another module imports. */
const PANEL_ENTRY = "/dist/ui/index.js";
const PANEL_IMPORT = "/dist/sheet.js";
const MINIMUM = 44;
const COMMAND = "npm i bugbottle";
const LINKS = [
  "https://github.com/mahope/bugbottle",
  "https://github.com/mahope/bugbottle-wordpress",
  "https://github.com/marketplace/actions/bugbottle-report-validator",
];

/** Runs in the page: what is missing from the first screen, and what is covered. */
function readFirstScreen(command, links) {
  const problems = [];
  const inside = (el) => {
    if (!el || !el.checkVisibility({ visibilityProperty: true })) return false;
    const { top, left, right, bottom } = el.getBoundingClientRect();
    return top >= 0 && left >= 0 && right <= innerWidth && bottom <= innerHeight;
  };
  const slab = [...document.querySelectorAll(".slab")].find(
    (el) => el.querySelector("pre")?.textContent.trim() === command,
  );
  if (!inside(slab)) problems.push(`"${command}" is not on the first screen`);
  if (!inside(slab?.querySelector("button"))) problems.push("its copy button is not on the first screen");
  for (const href of links) {
    if (!inside(document.querySelector(`main a[href="${href}"]`))) {
      problems.push(`no link to ${href} on the first screen`);
    }
  }

  const corner = document.querySelector("[data-bugbottle=ui]")?.shadowRoot?.querySelector(".trigger");
  if (corner?.checkVisibility({ visibilityProperty: true })) {
    const box = corner.getBoundingClientRect();
    const text = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (text.nextNode()) {
      if (!text.currentNode.data.trim()) continue;
      range.selectNodeContents(text.currentNode);
      const covered = [...range.getClientRects()].some(
        (r) => r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top,
      );
      if (covered) problems.push(`the corner button covers "${text.currentNode.data.trim().slice(0, 50)}"`);
    }
  }
  return problems;
}

/** Runs in the page: every target that is too small, and every pair that overlap. */
function readTargets(minimum) {
  const targets = [];
  const walk = (scope) => {
    for (const el of scope.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
    for (const el of scope.querySelectorAll("a[href],button,input,select,textarea,summary")) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      const name = (el.getAttribute("aria-label") ?? el.textContent).trim().replace(/\s+/g, " ");
      // The corner button is fixed over the page, so it overlaps by design.
      const floating = scope !== document;
      // A wrapped link is one target in two pieces.
      targets.push({ box, name, floating, pieces: [...el.getClientRects()] });
    }
  };
  walk(document);
  const problems = targets
    .filter(({ box }) => box.width < minimum || box.height < minimum)
    .map(({ box, name }) => `${box.width.toFixed(1)}x${box.height.toFixed(1)} "${name}"`);
  const still = targets.filter((t) => !t.floating);
  still.forEach((a, i) => {
    for (const b of still.slice(i + 1)) {
      // A pixel of slack for boxes that share an edge at a fraction.
      const meet = a.pieces.some((p) =>
        b.pieces.some(
          (q) =>
            p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1,
        ),
      );
      if (meet) problems.push(`"${a.name}" and "${b.name}" overlap`);
    }
  });
  return { count: targets.length, problems };
}

const browser = await loadPuppeteer().launch({ executablePath: findChrome(), headless: "new" });
await browser.defaultBrowserContext().overridePermissions(origin, [
  "clipboard-read",
  "clipboard-write",
  "clipboard-sanitized-write",
]);
let failures = 0;
const report = (label, problems, good) => {
  console.log(`${label}: ${problems.length ? `${problems.length} problems` : good}`);
  for (const line of problems) console.error(`  ${line}`);
  failures += problems.length;
};

for (const path of ["/", "/da/"]) {
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const phone = width === 390;
    const tab = await browser.newPage();
    // The visit counter is not what is being measured, and CI should not call it.
    await tab.setRequestInterception(true);
    let lost = [];
    // Files a `fetch` reaches and an `import` does not, until the page loads again.
    let remembered = [];
    tab.on("request", (request) => {
      const url = new URL(request.url());
      if (request.isNavigationRequest()) remembered = [];
      const dropped =
        url.origin !== origin ||
        lost.includes(url.pathname) ||
        (request.resourceType() === "script" && remembered.includes(url.pathname));
      return dropped ? request.abort() : request.continue();
    });
    await tab.setViewport({ width, height, isMobile: phone, hasTouch: phone });
    await tab.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await tab.goto(origin + path, { waitUntil: "networkidle0" });
    const label = `${path} ${width}x${height}`;

    // On a desktop the corner button is there from the start.
    if (!phone) await tab.waitForFunction(CORNER_SHOWS, { timeout: 5000 });
    const problems = await tab.evaluate(readFirstScreen, COMMAND, LINKS);
    const button = await tab.$(".install button");
    if (button) {
      // The clipboard belongs to the tab in front, and only that one.
      await tab.bringToFront();
      await button.click();
      await new Promise((done) => setTimeout(done, 100));
      const copied = await tab.evaluate(() => navigator.clipboard.readText());
      const says = await button.evaluate((el) => el.textContent);
      if (copied !== COMMAND) problems.push(`the copy button copied "${copied}" and says "${says}"`);
    }
    report(`${label} first screen`, problems, "complete, nothing covered");

    if (phone) {
      // Past the hero, where the corner button arrives and is a target too.
      await tab.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await tab.waitForFunction(CORNER_SHOWS, { timeout: 5000 });
      const { count, problems: small } = await tab.evaluate(readTargets, MINIMUM);
      report(`${label} targets`, small, `${count} at ${MINIMUM}x${MINIMUM} or more`);

      // Back at the top the corner button exists, which it did not on arrival,
      // so this is where it can cover the hero. The page hides it once it has
      // noticed the scroll. One that never does is not an error here: the
      // check below then says what the button covers.
      await tab.evaluate(() => window.scrollTo(0, 0));
      await tab.waitForFunction(CORNER_HIDDEN, { timeout: 5000 }).catch(() => {});
      const covered = await tab.evaluate(readFirstScreen, COMMAND, LINKS);
      report(`${label} back at the top`, covered, "complete, nothing covered");
    }

    // The hero's button opens the panel, with the reader ready to type.
    await tab.evaluate(() => window.scrollTo(0, 0));
    await tab.click('.hero a[href="#demo"]');
    const opened = await tab
      .waitForFunction(PANEL_HAS_FOCUS, { timeout: 5000 })
      .then(() => [], () => ["the hero's button did not open the panel"]);
    const top = await tab.evaluate(() => document.getElementById("demo").getBoundingClientRect().top);
    if (Math.abs(top) > 2) opened.push(`the demo section landed ${Math.round(top)} px from the top`);
    report(`${label} open`, opened, "the panel opens over the demo and takes the focus");

    // The same tap while the network is gone, and another once it is back. The
    // cache goes as well: nginx lets it keep /dist/ for an hour, and a file it
    // still has from the visit above was never lost.
    await tab.setCacheEnabled(false);
    lost = [PANEL_ENTRY, PANEL_IMPORT];
    await tab.goto(origin + path, { waitUntil: "networkidle0" });
    await tab.click('.hero a[href="#demo"]');
    const recovered = await tab
      .waitForFunction(() => Math.abs(document.getElementById("demo").getBoundingClientRect().top) <= 2, {
        timeout: 5000,
      })
      .then(() => [], () => ["offline, the hero's button did not reach the demo"]);
    await tab.waitForNetworkIdle();

    // The entry is back and one of its imports is not. Loading the page again
    // now would only lose the reader's place, so it has to stay.
    if (await tab.$("[data-bugbottle=ui]")) recovered.push("the panel loaded without its files");
    lost = [PANEL_IMPORT];
    await tab.evaluate(() => (window.sameDocument = true));
    await tab.click("#demo-open");
    await tab.waitForNetworkIdle();
    if (!(await tab.evaluate(() => window.sameDocument))) {
      recovered.push(`the page loaded again while ${PANEL_IMPORT} was still lost`);
    }

    lost = [];
    await tab.click("#demo-open");
    await tab
      .waitForFunction(PANEL_HAS_FOCUS, { timeout: 5000 })
      .catch(() => recovered.push("the panel does not open once the network is back"));
    report(`${label} dropped network`, recovered, "the demo is reached, and the panel opens on the next try");

    // This Chrome imports a lost module again by itself, so the run above never
    // needs the page to load again. A browser that remembers the failure does:
    // here every import keeps failing until there is a new document.
    lost = [PANEL_ENTRY];
    await tab.goto(origin + path, { waitUntil: "networkidle0" });
    await tab.click("#demo-open");
    await tab.waitForNetworkIdle();
    const reloaded = [];
    if (await tab.$("[data-bugbottle=ui]")) reloaded.push("the panel loaded without its files");
    lost = [];
    remembered = [PANEL_ENTRY];
    await tab.evaluate(() => (window.sameDocument = true));
    await tab.click("#demo-open");
    await tab
      .waitForFunction(() => !window.sameDocument && location.hash === "#demo-open", { timeout: 5000 })
      .catch(() => reloaded.push("the page did not load again at #demo-open"));
    await tab
      .waitForFunction(PANEL_HAS_FOCUS, { timeout: 5000 })
      .catch(() => reloaded.push("the panel is not open after the page loaded again"));
    report(`${label} remembered failure`, reloaded, "the page loads again with the panel open");
    await tab.close();
  }
}

await browser.close();
server?.close();
process.exitCode = failures ? 1 : 0;
