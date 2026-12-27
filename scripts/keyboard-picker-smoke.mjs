/** Picking an element with real key events in Chrome. Run after `npm run build`. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { build } from "esbuild";
import { findChrome, loadPuppeteer } from "./chrome.mjs";

const bundle = await build({
  stdin: {
    contents: `import { mountBugbottle } from "./dist/ui/index.js";
import { captureRegion } from "./dist/region.js";
import { pickElementWithKeyboard } from "./dist/keyboard-picker.js";
const answer = async (_url, init) => {
  window.report = JSON.parse(init.body);
  return new Response("{}", { status: 201 });
};
window.mountPanel = (options) => {
  window.panel?.destroy();
  window.report = undefined;
  window.panel = mountBugbottle({ endpoint: "/reports", fetch: answer, ...options });
  window.panel.open();
};
window.plainPanel = () => mountPanel({ picker: pickElementWithKeyboard });
window.regionPanel = () => mountPanel({
  screenshot: async () => window.picture,
  region: { on: captureRegion, picker: pickElementWithKeyboard },
});
window.start = (options = {}) => {
  window.controller = new AbortController();
  window.result = undefined;
  window.seen = [];
  pickElementWithKeyboard({
    ...options, signal: controller.signal,
    onHover: (el) => { seen.push(el?.id ?? null); if (options.throws) throw new Error("observer"); },
  }).then((value) => { window.result = value; });
};
const canvas = document.createElement("canvas");
canvas.width = 1280; canvas.height = 2000;
window.picture = canvas.toDataURL();
window.ready = true;`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: "esm", platform: "browser",
});

const html = `<!doctype html><html lang="da"><meta charset="utf-8"><title>Picker</title>
<style>img,svg{width:80px;height:60px;display:block} main{padding:20px}</style>
<main id="main"><h1 id="heading">Orders</h1>
<img id="image" alt="Order diagram" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E">
<span id="sr" style="position:absolute;width:1px;height:1px;overflow:hidden">For a screen reader</span>
<h2 id="none" style="display:none">None</h2><h2 id="unseen" style="visibility:hidden">Unseen</h2>
<div inert><h2 id="inert">Inert</h2></div><div aria-hidden="true"><h2 id="aria">Aria</h2></div>
<div style="opacity:0"><h2 id="clear" style="opacity:1">Clear</h2></div>
<details id="details"><summary id="summary">More</summary><p id="closed">Closed</p></details>
<div id="contents" style="display:contents"><p id="inside">Inside</p></div>
<svg id="svg" role="img" aria-label="Chart"><rect id="rect" width="40" height="40"/></svg>
<form id="form"><button id="submit">Submit</button></form>
<a id="link" href="#activated">Link</a>
<button id="button" type="button" style="display:block;margin-top:1400px">Button</button></main>
<script>
window.hits = [];
for (const type of ["click", "submit", "keydown", "keyup"])
  document.addEventListener(type, (e) => { if (type === "submit") e.preventDefault(); hits.push(type + ":" + (e.key ?? e.target.id)); });
</script><script type="module" src="/smoke.js"></script></html>`;
/** Everything Tab should stop at, in document order. */
const ORDER = ["main", "heading", "image", "details", "summary", "inside", "svg", "form", "submit", "link", "button"];

const server = createServer((req, res) => {
  if (req.url === "/smoke.js") res.writeHead(200, { "Content-Type": "text/javascript" }).end(bundle.outputFiles[0].text);
  else res.writeHead(200, { "Content-Type": "text/html" }).end(html);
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
  const page = await browser.newPage();
  page.setDefaultTimeout(5_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(() => window.ready);
  await page.addScriptTag({ content: await readFile(new URL("../node_modules/axe-core/axe.min.js", import.meta.url), "utf8") });

  const press = async (...keys) => { for (const key of keys) await page.keyboard.press(key); };
  const shiftTab = async () => { await page.keyboard.down("Shift"); await press("Tab"); await page.keyboard.up("Shift"); };
  const seen = () => page.evaluate(() => window.seen.at(-1));
  const start = async (options) => {
    await page.evaluate((o) => window.start(o), options);
    await page.waitForSelector('[data-bugbottle="picker"]');
  };
  const result = async () => {
    await page.waitForFunction(() => window.result !== undefined);
    assert.equal(await page.$('[data-bugbottle="picker"]'), null, "the instructions are gone");
    assert.equal(await page.$('[data-bugbottle="highlight"]'), null, "the outline is gone");
    return page.evaluate(() => window.result);
  };
  const said = () => page.$eval('[data-bugbottle="picker"] [role="status"]', (el) => el.textContent);

  // Order, both ways round, and what is skipped.
  await start();
  const forward = [];
  for (const _ of ORDER) { await press("Tab"); forward.push(await seen()); }
  assert.deepEqual(forward, ORDER);
  await press("ArrowDown");
  assert.equal(await seen(), "main", "the end wraps to the start");
  await shiftTab();
  assert.equal(await seen(), "button", "and the start to the end");
  await press("ArrowUp");
  assert.equal(await seen(), "link");
  await press("Home", "ArrowRight");
  assert.equal(await seen(), "heading");
  assert.equal(await said(), "h1: Orders");
  await press("ArrowRight");
  assert.equal(await said(), "img: Order diagram");

  // The outline is on the element, in view, and not under the instructions.
  await press("End");
  assert.deepEqual(await page.evaluate(() => {
    const r = document.querySelector("#button").getBoundingClientRect();
    const box = document.querySelector('[data-bugbottle="highlight"]').getBoundingClientRect();
    const bar = document.querySelector('[data-bugbottle="picker"]').getBoundingClientRect();
    return {
      outlined: Math.abs(r.left - box.left) < 1 && Math.abs(r.top - box.top) < 1 && Math.abs(r.width - box.width) < 1,
      inView: r.top >= 0 && r.bottom <= innerHeight,
      clear: bar.bottom <= r.top || bar.top >= r.bottom,
    };
  }), { outlined: true, inView: true, clear: true });
  assert.match(await page.$eval('[data-bugbottle="picker"]', (el) => el.textContent), /^Klik på et element/, "the page's language");
  assert.deepEqual(await page.evaluate(async () =>
    (await window.axe.run(document.querySelector('[data-bugbottle="picker"]'))).violations.map((v) => v.id)), []);
  await press("Escape");
  assert.equal(await result(), null);
  assert.equal(await seen(), null, "the observer hears that it is over");

  // Attaching never activates the page, and focus goes back.
  await page.focus("#link");
  await page.evaluate(() => { window.hits = []; });
  await start();
  await press("Escape");
  assert.equal(await result(), null);
  assert.deepEqual(await page.evaluate(() => window.hits), [], "Escape reached the page");
  for (const [keys, key, id] of [[["End", "ArrowUp", "ArrowUp"], "Enter", "submit"], [["End", "ArrowUp"], "Enter", "link"], [["End"], "Space", "button"]]) {
    await page.evaluate(() => { window.hits = []; });
    await start();
    await press(...keys, key);
    assert.equal((await result()).attributes.id, id);
    assert.deepEqual(await page.evaluate(() => window.hits), [], `${key} on #${id} reached the page`);
    assert.equal(await page.evaluate(() => document.activeElement.id), "link");
  }
  assert.equal(await page.evaluate(() => location.hash), "");

  // Enter with nothing outlined, an abort, ignore, and an observer that throws.
  await start();
  await press("Enter");
  assert.equal(await page.evaluate(() => window.result), undefined);
  await press("Tab");
  await page.evaluate(() => window.controller.abort());
  assert.equal(await result(), null);
  assert.equal(await page.evaluate(() => document.activeElement.id), "link", "focus is back after an abort");
  await start({ throws: true });
  await press("Home", "ArrowDown", "Enter");
  assert.equal((await result()).selector, "h1#heading");
  await press("Tab");
  assert.notEqual(await page.evaluate(() => window.hits.length), 0, "keys reach the page again");

  // The pointer still works, and the keys carry on from where it was.
  await page.evaluate(() => scrollTo(0, 0));
  await start();
  await page.hover("#heading");
  assert.equal(await seen(), "heading");
  await press("ArrowDown");
  assert.equal(await seen(), "image");
  const point = (x, on = "#heading") => page.evaluate((screenX, selector) => document.querySelector(selector)
    .dispatchEvent(new PointerEvent("pointermove", { bubbles: true, screenX })), x, on);
  await point(5000);
  assert.equal(await seen(), "heading");
  await press("ArrowDown");
  await point(5000);
  assert.equal(await seen(), "image", "a pointer that did not move leaves the outline alone");
  await point(5000, '[data-bugbottle="picker"]');
  assert.equal(await seen(), "image", "also over something that cannot be picked");
  await page.click("#heading");
  assert.equal((await result()).selector, "h1#heading");
  await start();
  await press("Home");
  await point(5000);
  assert.equal(await seen(), "main", "the first report does not say the pointer moved");
  await page.evaluate(() => document.querySelector("#image").click());
  assert.equal((await result()).selector, "img#image");
  assert.equal(await seen(), null, "the observer hears that it is over after a click");

  // The panel, from its own button, with a heading and an image in the report.
  const inPanel = (fn, ...args) => page.evaluate(`(${fn})(document.querySelector('[data-bugbottle="ui"]').shadowRoot, ...${JSON.stringify(args)})`);
  const focused = () => inPanel((root) => root.activeElement?.className ?? null);
  const tabTo = async (name) => {
    for (let i = 0; i < 30; i++) {
      if (await focused() === name) return;
      await press("Tab");
    }
    assert.fail(`Tab did not reach .${name}`);
  };
  const back = async (name) => {
    await page.waitForFunction(() => !document.querySelector('[data-bugbottle="picker"]'));
    assert.equal(await focused(), name, "focus is back on the button");
  };
  await page.evaluate(() => window.plainPanel());
  await tabTo("pick");
  await press("Enter");
  await page.waitForSelector('[data-bugbottle="picker"]');
  assert.match(await page.$eval('[data-bugbottle="picker"]', (el) => el.textContent), /^Click an element/, "the panel's language");
  await press("Home", "ArrowDown", "Enter");
  await back("pick");
  await press("Space");
  await page.waitForSelector('[data-bugbottle="picker"]');
  await press("Home", "ArrowDown", "ArrowDown", "Space");
  await back("pick");
  await press("Enter");
  await page.waitForSelector('[data-bugbottle="picker"]');
  await press("Home", "Escape");
  await back("pick");
  const send = async () => {
    await inPanel((root) => {
      const box = root.querySelector("textarea");
      box.value = "From the keyboard";
      box.dispatchEvent(new Event("input"));
      root.querySelector(".send").click();
    });
    await page.waitForFunction(() => window.report);
    return page.evaluate(() => window.report);
  };
  assert.deepEqual((await send()).elements.map((el) => el.selector), ["h1#heading", "img#image"]);

  // The element mode of the region row takes the same picker, with one hint.
  await page.evaluate(() => window.regionPanel());
  await inPanel((root) => [...root.querySelectorAll(".mode")].at(-1).focus());
  await press("Enter");
  await page.waitForSelector('[data-bugbottle="picker"]');
  assert.equal(await page.$eval('[data-bugbottle="region"]', (el) => el.shadowRoot.querySelector(".hint").checkVisibility()), false);
  await press("Home", "ArrowDown", "Enter");
  await page.waitForFunction(() => document.querySelector('[data-bugbottle="ui"]').shadowRoot.activeElement?.classList.contains("mode"));
  const report = await send();
  assert.deepEqual(report.elements.map((el) => el.selector), ["h1#heading"]);
  assert.equal(report.screenshotRegion.selector, "h1#heading");

  assert.deepEqual(errors, []);
  console.log("Keyboard picker: order, skipped elements, focus, panel, region and pointer passed");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
