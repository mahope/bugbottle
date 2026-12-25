/**
 * The smoke test of the annotator, in a browser that actually has a canvas.
 *
 * `node:test` has no 2D context, so `tests/annotate.test.ts` can only prove
 * which drawing calls a drag makes. The claim that matters is about pixels:
 * a blur must destroy the pixels it covers — that is what makes it a privacy
 * control rather than a sticker — and it must leave everything else exactly as
 * it was. That can only be checked by exporting the PNG and reading it back.
 *
 * This serves `dist/` on a scratch page, paints a noisy picture so that any
 * unchanged region is recognisable, drags a blur across part of it with real
 * pointer events, exports, and compares the decoded pixels of the export with
 * the decoded pixels of the original:
 *
 *   - every whole block inside the blurred region is one flat colour,
 *   - the region really changed (a no-op would otherwise pass the first test),
 *   - and every pixel outside it is byte-for-byte what it was.
 *
 * A rectangle is drawn as well, to prove the two tools coexist and that the
 * stroke lands inside the picture rather than on some scaled version of it.
 *
 * A second, partly transparent picture shows that undo, clear and an abandoned
 * drag put every RGBA value back, and that a drag belongs to the pointer that
 * began it: two fingers, a cancelled touch, lost capture, the right button and
 * `destroy()` in the middle of a drag, all through Chrome's own input pipeline.
 *
 *     npm run build
 *     node scripts/annotate-smoke.mjs
 *
 * Chrome and `puppeteer-core` are both found by `scripts/chrome.mjs`:
 * CHROME_BIN or CHROME_PATH, then the usual Linux, macOS and Windows
 * locations, and puppeteer-core from this repository or the global root. The same procedure as `scripts/a11y-audit.mjs`.
 */

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findChrome, loadPuppeteer } from "./chrome.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const chromePath = findChrome();

const TYPES = { ".js": "text/javascript", ".json": "application/json", ".map": "application/json" };

/** The picture and the region the blur will cover, in the picture's own pixels. */
const WIDTH = 240;
const HEIGHT = 180;
const BLOCK = 12;
const REGION = { x: 48, y: 48, w: 96, h: 96 };

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>bugbottle annotate smoke</title></head>
<body>
<canvas id="shot" width="${WIDTH}" height="${HEIGHT}"></canvas>
<script type="module">
  import { createAnnotator } from "/dist/annotate.js";
  window.createAnnotator = createAnnotator;
  window.ready = true;
</script>
</body></html>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(PAGE);
    return;
  }
  const file = join(root, normalize(url.pathname).replace(/^[\\/]+/, ""));
  if (!file.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});

await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({ executablePath: chromePath, headless: "new" });
const tab = await browser.newPage();
await tab.goto(origin, { waitUntil: "networkidle0" });
await tab.waitForFunction(() => window.ready === true);

/**
 * Paints the noisy source picture, sets the annotator on a second canvas, and
 * hands back the geometry the drags need in client coordinates.
 */
const setup = await tab.evaluate(
  async (width, height) => {
    const source = document.getElementById("shot");
    const sctx = source.getContext("2d");
    const noise = sctx.createImageData(width, height);
    // A deterministic pattern rather than random values: every pixel differs
    // from its neighbours, so a flat block is unmistakably the blur's doing,
    // and a rerun compares against the same picture.
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        noise.data[p] = (x * 7 + y * 13) % 256;
        noise.data[p + 1] = (x * 31 + y * 3) % 256;
        noise.data[p + 2] = (x * 17 + y * 29) % 256;
        noise.data[p + 3] = 255;
      }
    }
    sctx.putImageData(noise, 0, 0);
    const original = source.toDataURL("image/png");

    const canvas = document.createElement("canvas");
    document.body.append(canvas);
    const annotator = window.createAnnotator(canvas, original);
    await annotator.ready;
    // One CSS pixel per picture pixel, so a client coordinate is a pixel and
    // the drag lands where this script says it does.
    canvas.style.width = `${canvas.width}px`;
    canvas.style.height = `${canvas.height}px`;
    window.annotator = annotator;
    window.original = original;
    const box = canvas.getBoundingClientRect();
    return { left: box.left, top: box.top, width: canvas.width, height: canvas.height };
  },
  WIDTH,
  HEIGHT,
);

if (setup.width !== WIDTH || setup.height !== HEIGHT) {
  throw new Error(`the canvas took ${setup.width}x${setup.height}, not ${WIDTH}x${HEIGHT}`);
}

/** A real pointer drag, through Chrome's input pipeline rather than a synthetic event. */
async function drag(x1, y1, x2, y2) {
  await tab.mouse.move(setup.left + x1, setup.top + y1);
  await tab.mouse.down();
  await tab.mouse.move(setup.left + (x1 + x2) / 2, setup.top + (y1 + y2) / 2);
  await tab.mouse.move(setup.left + x2, setup.top + y2);
  await tab.mouse.up();
}

await tab.evaluate(() => window.annotator.setTool("blur"));
await drag(REGION.x, REGION.y, REGION.x + REGION.w, REGION.y + REGION.h);
await tab.evaluate(() => window.annotator.setTool("rect"));
await drag(8, 8, 40, 40);

const marks = await tab.evaluate(() => window.annotator.count());
if (marks !== 2) throw new Error(`expected two marks, got ${marks}`);

/** Decodes both PNGs and compares them pixel by pixel. */
const result = await tab.evaluate(
  async (region, block) => {
    const decode = async (url) => {
      const image = new Image();
      await new Promise((done, fail) => {
        image.onload = done;
        image.onerror = fail;
        image.src = url;
      });
      const scratch = document.createElement("canvas");
      scratch.width = image.naturalWidth;
      scratch.height = image.naturalHeight;
      const c = scratch.getContext("2d");
      c.drawImage(image, 0, 0);
      return c.getImageData(0, 0, scratch.width, scratch.height);
    };

    const before = await decode(window.original);
    const after = await decode(window.annotator.toDataUrl());
    if (before.width !== after.width || before.height !== after.height) {
      return { error: "the export changed the size of the picture" };
    }

    const width = before.width;
    const inRegion = (x, y) =>
      x >= region.x && x < region.x + region.w && y >= region.y && y < region.y + region.h;
    const at = (data, x, y) => {
      const p = (y * width + x) * 4;
      return [data[p], data[p + 1], data[p + 2], data[p + 3]];
    };

    // Every whole block inside the region is one colour, and no block is the
    // colour the original had there — the pixels are gone, not merely tinted.
    let blocks = 0;
    let ragged = 0;
    let unchanged = 0;
    for (let by = region.y; by + block <= region.y + region.h; by += block) {
      for (let bx = region.x; bx + block <= region.x + region.w; bx += block) {
        blocks++;
        const first = at(after.data, bx, by).join();
        let flat = true;
        let same = true;
        for (let y = by; y < by + block; y++) {
          for (let x = bx; x < bx + block; x++) {
            if (at(after.data, x, y).join() !== first) flat = false;
            if (at(after.data, x, y).join() !== at(before.data, x, y).join()) same = false;
          }
        }
        if (!flat) ragged++;
        if (same) unchanged++;
      }
    }

    // Outside the blur, only the pixels the rectangle was stroked over may
    // differ, and that rectangle is nowhere near the region.
    let outsideChanged = 0;
    let strokeChanged = 0;
    for (let y = 0; y < before.height; y++) {
      for (let x = 0; x < width; x++) {
        if (inRegion(x, y)) continue;
        if (at(after.data, x, y).join() === at(before.data, x, y).join()) continue;
        if (x <= 44 && y <= 44) strokeChanged++;
        else outsideChanged++;
      }
    }
    return { blocks, ragged, unchanged, outsideChanged, strokeChanged };
  },
  REGION,
  BLOCK,
);

const transparentResult = await tab.evaluate(async () => {
  const source = document.createElement("canvas");
  source.width = 64;
  source.height = 48;
  const sourceContext = source.getContext("2d");
  const pixels = sourceContext.createImageData(source.width, source.height);
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const p = (y * source.width + x) * 4;
      pixels.data[p] = (x * 19 + y * 7) % 256;
      pixels.data[p + 1] = (x * 5 + y * 23) % 256;
      pixels.data[p + 2] = (x * 13 + y * 11) % 256;
      pixels.data[p + 3] = x < 24 ? 0 : x % 3 === 0 ? 128 : 255;
    }
  }
  sourceContext.putImageData(pixels, 0, 0);
  const original = source.toDataURL("image/png");
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const annotator = window.createAnnotator(canvas, original);
  await annotator.ready;
  canvas.style.width = `${canvas.width}px`;
  canvas.style.height = `${canvas.height}px`;
  const box = canvas.getBoundingClientRect();

  const difference = async () => {
    const decode = async (url) => {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = url;
      });
      const scratch = document.createElement("canvas");
      scratch.width = image.naturalWidth;
      scratch.height = image.naturalHeight;
      const context = scratch.getContext("2d");
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, scratch.width, scratch.height).data;
    };
    const before = await decode(original);
    const after = await decode(annotator.toDataUrl());
    let changed = 0;
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) changed++;
    return changed;
  };

  // A finger on the canvas draws rather than scrolls, as it does in the panel.
  canvas.style.touchAction = "none";
  window.transparentCanvas = canvas;
  window.transparentAnnotator = annotator;
  window.transparentBox = { left: box.left, top: box.top };
  window.transparentDifference = difference;
  return { width: canvas.width, height: canvas.height };
});

if (transparentResult.width !== 64 || transparentResult.height !== 48) {
  throw new Error("the transparent fixture did not retain its natural dimensions");
}

async function transparentDrag(x1, y1, x2, y2) {
  const box = await tab.evaluate(() => window.transparentBox);
  await tab.mouse.move(box.left + x1, box.top + y1);
  await tab.mouse.down();
  await tab.mouse.move(box.left + (x1 + x2) / 2, box.top + (y1 + y2) / 2);
  await tab.mouse.move(box.left + x2, box.top + y2);
  await tab.mouse.up();
}

await transparentDrag(4, 4, 20, 20);
const undoTransparentPixels = await tab.evaluate(() => window.transparentAnnotator.undo());
const undoTransparentDifference = await tab.evaluate(() => window.transparentDifference());
await transparentDrag(4, 4, 20, 20);
await tab.evaluate(() => window.transparentAnnotator.clear());
const clearTransparentDifference = await tab.evaluate(() => window.transparentDifference());
const box = await tab.evaluate(() => window.transparentBox);
await tab.mouse.move(box.left + 4, box.top + 4);
await tab.mouse.down();
await tab.mouse.move(box.left + 16, box.top + 16);
await tab.mouse.move(box.left + 22, box.top + 22);
await tab.keyboard.press("Escape");
const previewTransparentDifference = await tab.evaluate(() => window.transparentDifference());

/** What each interrupted drag left behind: marks kept, and pixels changed. */
const gestures = [];
async function gesture(name, expectedMarks) {
  const marks = await tab.evaluate(() => window.transparentAnnotator.count());
  await tab.evaluate(() => window.transparentAnnotator.undo());
  const changed = await tab.evaluate(() => window.transparentDifference());
  gestures.push({ name, marks, expectedMarks, changed });
}
await tab.mouse.up();
await gesture("Escape, then release", 0);

await tab.mouse.move(box.left + 4, box.top + 4);
await tab.mouse.down({ button: "right" });
await tab.mouse.move(box.left + 22, box.top + 22);
await tab.mouse.up({ button: "right" });
await gesture("right button", 0);

const pointers = await tab.evaluate(() => {
  window.pointers = [];
  for (const type of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture"]) {
    window.transparentCanvas.addEventListener(type, (e) => {
      window.pointers.push(type);
      if (type === "pointerdown") window.lastPointer = e.pointerId;
    });
  }
  return window.pointers;
});
if (pointers.length) throw new Error("the pointer log did not start empty");

const input = await tab.createCDPSession();
const finger = (id, x, y) => ({ id, x: box.left + x, y: box.top + y });
const touch = (type, ...touchPoints) =>
  input.send("Input.dispatchTouchEvent", { type, touchPoints });

// The second finger lands, moves and lifts while the first is still drawing.
await touch("touchStart", finger(0, 4, 4));
await touch("touchMove", finger(0, 20, 20));
await touch("touchStart", finger(0, 20, 20), finger(1, 50, 10));
await touch("touchMove", finger(0, 20, 20), finger(1, 60, 40));
await touch("touchEnd", finger(1, 60, 40));
const whileOwned = await tab.evaluate(() => ({
  marks: window.transparentAnnotator.count(),
  log: window.pointers.splice(0),
}));
await touch("touchEnd", finger(0, 20, 20));
await gesture("two fingers", 1);

await touch("touchStart", finger(0, 4, 4));
await touch("touchMove", finger(0, 20, 20));
await tab.evaluate(() => window.pointers.splice(0));
await touch("touchCancel");
const cancelLog = await tab.evaluate(() => window.pointers.splice(0));
await gesture("cancelled touch", 0);

await tab.mouse.move(box.left + 4, box.top + 4);
await tab.mouse.down();
await tab.mouse.move(box.left + 20, box.top + 20);
await tab.evaluate(() => {
  window.pointers.splice(0);
  window.transparentCanvas.releasePointerCapture(window.lastPointer);
});
await tab.mouse.move(box.left + 22, box.top + 22);
const lostLog = await tab.evaluate(() => window.pointers.splice(0));
await tab.mouse.up();
await gesture("lost capture", 0);

await transparentDrag(4, 4, 20, 20);
await gesture("an ordinary drag afterwards", 1);

await tab.mouse.move(box.left + 4, box.top + 4);
await tab.mouse.down();
await tab.mouse.move(box.left + 20, box.top + 20);
const captured = await tab.evaluate(() => {
  const held = () => window.transparentCanvas.hasPointerCapture(window.lastPointer);
  const before = held();
  window.transparentAnnotator.destroy();
  return { before, after: held() };
});
await tab.mouse.up();
await gesture("destroy during a drag", 0);

await browser.close();
server.close();

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

const failures = [];
console.log(`transparent undo: ${undoTransparentDifference} RGBA channel differences`);
console.log(`transparent clear: ${clearTransparentDifference} RGBA channel differences`);
console.log(`cancelled preview: ${previewTransparentDifference} RGBA channel differences`);
if (!undoTransparentPixels) failures.push("the transparent fixture mark was not undoable");
if (undoTransparentDifference !== 0) failures.push("undo did not restore the original transparent RGBA pixels");
if (clearTransparentDifference !== 0) failures.push("clear did not restore the mixed-alpha fixture exactly");
if (previewTransparentDifference !== 0) failures.push("moving and cancelling the live preview left a trail");
for (const { name, marks, expectedMarks, changed } of gestures) {
  console.log(`${name}: ${marks} marks, ${changed} RGBA channel differences once undone`);
  if (marks !== expectedMarks) failures.push(`${name}: ${marks} marks, not ${expectedMarks}`);
  if (changed !== 0) failures.push(`${name}: left something on the picture`);
}
if (whileOwned.marks !== 0) failures.push("the second finger finished the first one's mark");
// Without these the gestures above could pass because Chrome never made them.
if (whileOwned.log.filter((type) => type === "pointerdown").length !== 2) {
  failures.push(`the second finger never landed: ${whileOwned.log}`);
}
if (!whileOwned.log.includes("pointerup")) failures.push("the second finger never lifted");
if (!cancelLog.includes("pointercancel")) failures.push("Chrome sent no pointercancel");
if (!lostLog.includes("lostpointercapture")) failures.push("Chrome sent no lostpointercapture");
if (!captured.before) failures.push("the drag did not capture its pointer");
if (captured.after) failures.push("destroy kept the pointer captured");
console.log(`blur region: ${result.blocks} whole ${BLOCK}px blocks checked`);
console.log(`  ragged blocks (not one flat colour): ${result.ragged}`);
console.log(`  blocks the blur left as they were:   ${result.unchanged}`);
console.log(`outside the region: ${result.outsideChanged} pixels changed`);
console.log(`  under the rectangle stroke:          ${result.strokeChanged} pixels changed`);

if (result.blocks < 4) failures.push("the region was too small to have been blurred at all");
if (result.ragged > 0) failures.push(`${result.ragged} blocks are not a flat colour`);
if (result.unchanged > 0) failures.push(`${result.unchanged} blocks still carry the original pixels`);
if (result.outsideChanged > 0) {
  failures.push(`${result.outsideChanged} pixels outside the region and the stroke changed`);
}
if (result.strokeChanged < 1) failures.push("the rectangle was not drawn");

if (failures.length) {
  for (const line of failures) console.error(line);
  process.exit(1);
}
console.log("the blur destroyed its region and left the rest of the picture alone");
