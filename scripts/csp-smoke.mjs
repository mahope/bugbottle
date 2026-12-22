/**
 * The panel and the area overlay under a Content-Security-Policy with no
 * `'unsafe-inline'`, in a real Chrome.
 *
 * The stylesheet used to be a `<style>` element in the shadow root, which
 * `style-src 'self'` refuses: the panel then opens as an unstyled form in the
 * flow of the page. No unit test can see that, because a fake DOM enforces no
 * policy, so this serves `dist/` with the header set, reads computed styles
 * back out, and fails on any violation the page or the console reports.
 *
 * Four runs of the policy: the strict policy with no screenshots; the same policy with a
 * renderer, where the picture is refused and the report must still go out; and
 * the policy with the one source a screenshot needs, `img-src data:`, once with the
 * modules and once with the slim script tag, which carries no renderer and is
 * handed one. Every run imports the renderer, and only the ones that take a
 * picture may download the library behind it.
 *
 * A fifth run refuses that download: the report must still go out, without a
 * picture, and a reload must bring the pictures back. Whether a second try on
 * the same page works is the browser's business, so it is not asserted.
 *
 *     npm run build
 *     npm run smoke:csp
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { basename } from "node:path";
import { build } from "esbuild";
import { findChrome, loadPuppeteer } from "./chrome.mjs";

const STRICT = "default-src 'self'; style-src 'self'; script-src 'self'";
const RUNS = [
  { name: "strict", policy: STRICT, path: "/", picture: false },
  { name: "strict, screenshots on", policy: STRICT, path: "/?shot", picture: false, refused: "img-src" },
  { name: "strict with img-src data:", policy: `${STRICT}; img-src 'self' data:`, path: "/?shot", picture: true },
  { name: "slim script tag with img-src data:", policy: `${STRICT}; img-src 'self' data:`, path: "/slim?shot", picture: true },
  { name: "library download refused", policy: `${STRICT}; img-src 'self' data:`, path: "/?shot", picture: false, refused: "503", down: true },
];

const bundle = await build({
  stdin: {
    contents: `import { mountBugbottle } from './dist/ui/index.js';
import { captureRegion, selectArea } from './dist/region.js';
import { htmlToImage } from './dist/html-to-image.js';
const shot = location.search === '?shot' ? { screenshot: htmlToImage, region: captureRegion } : {};
const mount = window.bugbottle?.mount ?? mountBugbottle;
mount({ endpoint: '/reports', theme: { primary: '#0a7a3d' }, ...shot });
window.selectArea = () => { window.pending = selectArea(); };`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: "esm", platform: "browser",
  splitting: true, outdir: "smoke", entryNames: "smoke", chunkNames: "chunk-[hash]",
});
const files = new Map(bundle.outputFiles.map((file) => [`/${basename(file.path)}`, file.text]));
const library = [...files].find(([, text]) => text.includes("foreignObject"))?.[0];
assert.ok(library && library !== "/smoke.js", "the screenshot library is a chunk of its own");
files.set("/slim.js", await readFile("dist/bugbottle.slim.js", "utf8"));

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Strict CSP</title>
<link rel="stylesheet" href="/page.css"><h1>Orders</h1><p>Three orders are waiting.</p>
<script type="module" src="/smoke.js"></script></html>`;
const slimHtml = html.replace("<script ", '<script src="/slim.js"></script><script ');

let policy = STRICT;
let libraryDown = false;
let reports = [];
const server = createServer(async (req, res) => {
  const send = (type, body) =>
    res.writeHead(200, { "Content-Type": type, "Content-Security-Policy": policy }).end(body);
  if (req.url === "/" || req.url === "/?shot") send("text/html", html);
  else if (req.url === "/slim?shot") send("text/html", slimHtml);
  else if (req.url === "/page.css") send("text/css", "body{margin:24px;font-family:sans-serif;height:1200px}");
  else if (libraryDown && req.url === library) res.writeHead(503).end();
  else if (files.has(req.url)) send("text/javascript", files.get(req.url));
  else if (req.url === "/reports") {
    let body = "";
    for await (const chunk of req) body += chunk;
    reports.push(JSON.parse(body));
    res.writeHead(201, { "Content-Type": "application/json" }).end('{"id":"csp-1"}');
  } else res.writeHead(204).end();
});

let browser;
try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  browser = await loadPuppeteer().launch({
    executablePath: findChrome(), headless: "new", timeout: 10_000, protocolTimeout: 15_000,
  });

  for (const { name, path, picture, refused, down = false, ...run } of RUNS) {
    policy = run.policy;
    libraryDown = down;
    reports = [];
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    await page.setViewport({ width: 1000, height: 800 });
    const problems = [];
    page.on("console", (m) => {
      if (["error", "warn", "warning"].includes(m.type())) problems.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
    await page.exposeFunction("reportViolation", (text) => problems.push(text));
    await page.evaluateOnNewDocument(() => {
      document.addEventListener("securitypolicyviolation", (e) =>
        window.reportViolation(`CSP: ${e.violatedDirective} blocked ${e.blockedURI || "inline"}`));
    });
    const requested = [];
    page.on("request", (r) => requested.push(new URL(r.url()).pathname));
    await page.goto(`http://127.0.0.1:${server.address().port}${path}`);

    const trigger = await page.waitForSelector('[data-bugbottle="ui"] >>> .trigger');
    await trigger.evaluate((button) => button.click());
    await page.waitForSelector('[data-bugbottle="ui"] >>> .panel', { visible: true });
    const panel = await page.evaluate(() => {
      const host = document.querySelector('[data-bugbottle="ui"]');
      const style = (selector) => getComputedStyle(host.shadowRoot.querySelector(selector));
      return {
        position: getComputedStyle(host).position,
        bottom: getComputedStyle(host).bottom,
        width: style(".panel").width,
        background: style(".panel").backgroundColor,
        sendBackground: style(".send").backgroundColor,
        sendColour: style(".send").color,
        sendWeight: style(".send").fontWeight,
      };
    });
    assert.deepEqual(panel, {
      position: "fixed", bottom: "16px", width: "360px", background: "rgb(255, 255, 255)",
      sendBackground: "rgb(10, 122, 61)", sendColour: "rgb(255, 255, 255)", sendWeight: "600",
    }, `${name}: the panel is styled`);

    await page.evaluate(() => window.selectArea());
    await page.waitForSelector('[data-bugbottle="region"]');
    await page.mouse.move(100, 200);
    await page.mouse.down();
    await page.mouse.move(300, 350, { steps: 3 });
    const overlay = await page.evaluate(() => {
      const host = document.querySelector('[data-bugbottle="region"]');
      const hint = getComputedStyle(host.shadowRoot.querySelector(".hint"));
      const box = getComputedStyle(host.shadowRoot.querySelector(".box"));
      return {
        position: getComputedStyle(host).position,
        hintPosition: hint.position, hintBackground: hint.backgroundColor,
        boxWidth: box.width, boxOutline: box.outlineStyle, boxDims: box.boxShadow !== "none",
      };
    });
    assert.deepEqual(overlay, {
      position: "fixed", hintPosition: "fixed", hintBackground: "rgb(17, 24, 39)",
      boxWidth: "200px", boxOutline: "solid", boxDims: true,
    }, `${name}: the area overlay is styled`);
    await page.mouse.up();
    const selected = await page.evaluate(() => window.pending);
    assert.deepEqual(selected.viewport, { x: 100, y: 200, width: 200, height: 150 });

    if (picture) {
      // A bug report opens with the whole page chosen, so it is already taken.
      const preview = await page.waitForSelector('[data-bugbottle="ui"] >>> .preview', { visible: true });
      await preview.evaluate((img) => img.decode());
    }
    const message = await page.$('[data-bugbottle="ui"] >>> #bb-message');
    await message.type("The total is wrong");
    const sendButton = await page.$('[data-bugbottle="ui"] >>> .form .send');
    await sendButton.click();
    await page.waitForSelector('[data-bugbottle="ui"] >>> .thanks', { visible: true });
    assert.equal(reports.length, 1);
    assert.equal(typeof reports[0].screenshotDataUrl === "string", picture, `${name}: the picture`);

    if (refused) {
      assert.ok(problems.length > 0, `${name}: the picture was refused`);
      const others = problems.filter((p) => !p.includes(refused));
      assert.deepEqual(others, [], `${name}: nothing but ${refused} was refused`);
    } else {
      assert.deepEqual(problems, [], `${name}: no violations and a quiet console`);
    }
    assert.equal(requested.includes(library), path.endsWith("?shot"),
      `${name}: the screenshot library is downloaded by a capture and by nothing else`);
    if (down) {
      libraryDown = false;
      await page.reload();
      const reopen = await page.waitForSelector('[data-bugbottle="ui"] >>> .trigger');
      await reopen.evaluate((button) => button.click());
      await page.waitForSelector('[data-bugbottle="ui"] >>> .preview', { visible: true });
    }
    await page.close();
    console.log(`${name}: styled panel and overlay, report sent, ${refused ?? "nothing"} refused`);
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
