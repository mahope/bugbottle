/**
 * Masking, proved on pixels. Part of `npm run smoke:region`.
 *
 * Every case changes one synthetic secret and nothing else. With masking on,
 * the two pictures must be the same pixel for pixel; with it off they must
 * differ, or the comparison could not have seen a leak in the first place.
 *
 * Each case is looked at twice: in the PNG html-to-image renders, and in what
 * the browser itself paints while the page is masked. The two disagree about a
 * scrolled box — html-to-image clones it scrolled back to the top — and
 * `captureScreenshot` takes any renderer, so the mask has to hold in both.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

/** Bundled by region-smoke.mjs and served as /mask.js. */
export const maskEntry = `import { captureScreenshot } from './dist/capture.js';
import { htmlToImage } from './dist/html-to-image.js';

const shadow = document.querySelector("#shadow").attachShadow({ mode: "open" });
shadow.innerHTML = \`<style>p, input { margin: 0; font: 20px monospace; width: 220px }</style>
<p data-bugbottle-mask></p><input placeholder="synthetic hint">\`;
const $ = (selector) => document.querySelector(selector);
const context = $("#canvas").getContext("2d");

function draw(ctx, secret) {
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 200, 60);
  ctx.fillStyle = "black";
  ctx.font = "24px monospace";
  ctx.fillText(secret, 10, 40);
}
const setters = {
  "shadow text": (secret) => { shadow.querySelector("p").textContent = secret; },
  "shadow field": (secret) => { shadow.querySelector("input").value = secret; },
  "editable text": (secret) => { $("#editable b").textContent = secret; },
  "blocked image": async (secret) => {
    const source = document.createElement("canvas");
    source.width = 200;
    source.height = 60;
    draw(source.getContext("2d"), secret);
    $("#image").src = source.toDataURL();
    await $("#image").decode();
  },
  "blocked canvas": (secret) => draw(context, secret),
  "blocked box with positioned content": (secret) => {
    for (const el of document.querySelectorAll("#box span")) el.textContent = secret;
  },
  "blocked scrolling box": (secret) => {
    for (const el of document.querySelectorAll("#scroller span")) el.textContent = secret;
  },
};
window.cases = Object.keys(setters);
window.setSecret = (name, secret) => setters[name](secret);

/** Everything masking may touch, read through the open shadow root as well. */
window.pageState = () => {
  const all = [];
  const walk = (parent) => {
    for (const el of parent.querySelectorAll("*")) {
      all.push([
        el.tagName, el.style.cssText, el.value ?? null, el.placeholder ?? null,
        el.scrollLeft, el.scrollTop,
        [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.data),
      ]);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  return JSON.stringify(all);
};
window.overlays = () => {
  const count = (parent) => [...parent.querySelectorAll("*")].reduce((sum, el) =>
    sum + (el.hasAttribute("data-bugbottle-mask-overlay") ? 1 : 0) + (el.shadowRoot ? count(el.shadowRoot) : 0), 0);
  return count(document);
};

window.shoot = async (mask, pixelRatio) => {
  const image = new Image();
  image.src = await captureScreenshot(htmlToImage, { mask, pixelRatio });
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const at = (selector) => {
    const box = $(selector).getBoundingClientRect();
    const x = Math.round((box.left + scrollX + box.width / 2) * pixelRatio);
    const y = Math.round((box.top + scrollY + box.height / 2) * pixelRatio);
    return [...data.slice((y * canvas.width + x) * 4, (y * canvas.width + x) * 4 + 4)];
  };
  return {
    pixels: [...new Uint8Array(digest)].join(),
    width: canvas.width,
    covers: ["#image", "#canvas", "#box", "#scroller"].map(at),
  };
};
/** Holds the page as a renderer sees it until release() is called. */
window.hold = async (mask) => {
  await held(mask);
  // Text that changes can leave an antialiased edge pixel behind in what the
  // browser already painted, so the whole page is painted afresh.
  for (const colour of ["black", ""]) {
    document.body.style.background = colour;
    await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)));
  }
};
const held = (mask) => new Promise((ready) => {
  window.held = captureScreenshot(() => new Promise((resolve) => {
    window.release = () => resolve("data:image/png;base64,");
    ready();
  }), { mask });
});
/** Renders for real and then fails, as a renderer that dies half way does. */
window.fail = async () => {
  let during;
  let covered;
  const message = await captureScreenshot(async (root, options) => {
    during = window.pageState();
    covered = window.overlays();
    await htmlToImage(root, options);
    throw new Error("synthetic renderer failure");
  }).then(() => "no failure", (error) => error.message);
  return { during, covered, message };
};
window.ready = true;`;

/**
 * The body, which hosts the covers of the image and the canvas, and `#box` are
 * left static, because masking makes such an element relative for the render
 * and has to undo it. `#scroller` is the block that is positioned already.
 */
export const maskHtml = `<!doctype html><meta charset="utf-8"><title>Masked pixels</title>
<style>
* { box-sizing: border-box }
body { margin: 0; width: 600px; height: 1400px; background: white; color: black; font: 20px monospace }
body > * { position: absolute; left: 40px }
#shadow { top: 420px } #editable { top: 500px; width: 220px }
#image { top: 560px; width: 200px; height: 60px } #canvas { top: 640px }
#frame { top: 720px }
#box { width: 240px; height: 80px; background: #cde }
#box span { position: absolute; left: 10px; top: 10px; z-index: 10 }
#box span + span { left: 180px; top: 60px; z-index: 2147483647 }
#scroller { top: 820px; width: 240px; height: 80px; overflow: auto; background: #cde }
#tall { position: relative; width: 480px; height: 300px }
#scroller span { position: absolute; z-index: 10 }
</style>
<div id="shadow"></div>
<div id="editable" contenteditable="true">Note: <b></b></div>
<img id="image" alt="" data-bugbottle-block>
<canvas id="canvas" width="200" height="60" data-bugbottle-block></canvas>
<div id="frame"><div id="box" data-bugbottle-block><span></span><span></span></div></div>
<div id="scroller" data-bugbottle-block><div id="tall">
${[0, 30, 60, 90, 120, 150, 180, 210, 240, 270].map((top) => `<span style="left:0;top:${top}px"></span><span style="left:240px;top:${top}px"></span>`).join("")}
</div></div>
<script type="module" src="/mask.js"></script>`;

const FIRST = "ALPHA-1111";
const SECOND = "OMEGA-2222";

export async function checkMaskPixels(browser, origin, dpr) {
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewport({ width: 600, height: 600, deviceScaleFactor: dpr });
    await page.goto(`${origin}/mask`);
    await page.waitForFunction(() => window.ready);
    const cases = await page.evaluate(() => window.cases);
    const set = (name, secret) => page.evaluate((n, s) => window.setSecret(n, s), name, secret);
    const state = () => page.evaluate(() => window.pageState());
    const unmasked = async (when, before) => {
      assert.equal(await state(), before, `${when}: text, values, styles and scrolling must be back`);
      assert.equal(await page.evaluate(() => window.overlays()), 0, `${when}: no overlay may stay on the page`);
    };
    /** The page as the browser paints it while a renderer has it. */
    const paint = async (mask) => {
      await page.evaluate((m) => window.hold(m), mask);
      try {
        return createHash("sha256").update(await page.screenshot({ type: "png" })).digest("hex");
      } finally {
        await page.evaluate(async () => { window.release(); await window.held; });
      }
    };

    assert.deepEqual(await page.evaluate(() => ["body", "#box", "#scroller"].map((selector) =>
      getComputedStyle(document.querySelector(selector)).position)), ["static", "static", "absolute"]);
    for (const name of cases) await set(name, FIRST);
    for (const scrolled of [false, true]) {
      const where = `DPR ${dpr}, ${scrolled ? "scrolled" : "not scrolled"}`;
      await page.evaluate((on) => {
        // Both ways the page and the box can be somewhere else than at the top.
        window.scrollTo(0, on ? 380 : 330);
        document.querySelector("#scroller").scrollTo(on ? 70 : 0, on ? 45 : 0);
      }, scrolled);
      const look = async (mask) => ({
        png: await page.evaluate((m, ratio) => window.shoot(m, ratio), mask, dpr),
        paint: await paint(mask),
      });

      const before = await state();
      const masked = await look(undefined);
      await unmasked(`${where}, after a render`, before);
      const open = await look(false);
      assert.equal(masked.png.width, 600 * dpr);
      for (const colour of masked.png.covers) {
        assert.deepEqual(colour, [153, 153, 153, 255], `${where}: a blocked region must be covered`);
      }

      for (const name of cases) {
        await set(name, SECOND);
        const other = await look(undefined);
        assert.equal(other.png.pixels, masked.png.pixels, `${where}: ${name} leaks into the rendered PNG`);
        assert.equal(other.paint, masked.paint, `${where}: ${name} leaks into the painted page`);
        // The positive control: the same change is visible without the mask.
        const seen = await look(false);
        assert.notEqual(seen.png.pixels, open.png.pixels, `${where}: ${name} must show in an unmasked PNG`);
        assert.notEqual(seen.paint, open.paint, `${where}: ${name} must show on the unmasked page`);
        await set(name, FIRST);
      }

      const failed = await page.evaluate(() => window.fail());
      assert.equal(failed.message, "synthetic renderer failure");
      assert.notEqual(failed.during, before, "the page must have been masked when the renderer failed");
      assert.equal(failed.covered, 4, "every blocked region must have had its overlay");
      await unmasked(`${where}, after a failed render`, before);
    }
    assert.deepEqual(errors, []);
    console.log(`mask DPR ${dpr}: ${cases.join(", ")}: identical pixels masked, different unmasked, page restored`);
  } finally {
    await page.close();
  }
}
