/**
 * The picture in the hero of the landing page.
 *
 * `site/panel-narrow.png` is not an illustration and must not become one: it
 * is the real `bugbottle/ui` panel, mounted by `site/demo.js` from the
 * committed `dist/`, open on the real landing page with a message typed in and
 * an element pointed at. This script serves `site/` (with `/dist/` mapped to
 * the repository's own build, exactly as nginx does), drives that panel with
 * the global `puppeteer-core` and Chrome, and clips the panel, whole, at 2x.
 *
 * The page behind the panel is hidden for the shutter. A crop with the page in
 * it cuts through whatever sentence stands there, and half a word beside the
 * panel reads as a broken picture.
 *
 * Each shot is written twice: WebP, which the page asks for, and PNG, which is
 * the fallback and the file the README and the documentation point at. The
 * same pair comes from /da/ as `panel-da-narrow`, because the panel on the
 * Danish page is in Danish and a hero that is not would be a picture of a
 * different product.
 *
 *     npm run build          # the demo runs the real dist/
 *     npm run shot:panel
 *
 * Re-run it whenever the panel's own look changes. Nothing keeps the pictures
 * in sync automatically, and a hero that shows a panel the library no longer
 * draws is worse than no hero at all.
 */

import { createServer } from "node:http";
import { readFile, stat, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { findChrome, loadPuppeteer } from "./chrome.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const site = join(root, "site");
const chromePath = findChrome();

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = normalize(decodeURIComponent(url.pathname)).replace(/^[\\/]+/, "");
  // /dist/ is the library, everywhere else is the site — the same two roots
  // site/nginx.conf serves in the image.
  const base = path === "dist" || path.startsWith("dist/") || path.startsWith("dist\\") ? root : site;
  let file = join(base, path);
  if (!file.startsWith(base)) return void res.writeHead(403).end();
  if (path === "" || !extname(file)) file = join(file, "index.html");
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

const view = { width: 1010, height: 800 };
const air = 18;
const BUDGET = 50 * 1024;
const round = (n) => Math.round(n);

/* The panel is set in `system-ui`, which is a different face on every machine
   that runs this. The page's own face is served from this repository, so the
   picture comes out the same wherever it is taken. */
const FONT = '"Source Sans 3", system-ui, sans-serif';

/* One shot per language. The Danish page mounts the panel in Danish, so an
   English capture in its hero would be a picture of a different product; the
   message is the one from that page's own opening paragraph, so the picture
   and the sentence above it tell the same story. */
const SHOTS = [
  {
    path: "/",
    name: "panel-narrow",
    message:
      "The save button does nothing. I filled the address in, pressed save, and the page just sat there.",
  },
  {
    path: "/da/",
    name: "panel-da-narrow",
    message:
      "Gem-knappen g\u00f8r ingenting. Jeg udfyldte adressen, trykkede gem, og siden stod bare stille.",
  },
];

/**
 * The same picture as an indexed PNG, which is a third of the weight of the
 * one Chrome writes. The panel is flat colour and grey type, so its 256 most
 * common colours are nearly all of it and the rest go to their nearest
 * neighbour. The browser decodes the pixels, so nothing has to be installed.
 */
async function indexedPng(tab, png) {
  const { width, height, palette, pixels } = await tab.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const paint = canvas.getContext("2d", { willReadFrequently: true });
    paint.drawImage(image, 0, 0);
    const { data } = paint.getImageData(0, 0, canvas.width, canvas.height);
    const counts = new Map();
    const colours = [];
    for (let i = 0; i < data.length; i += 4) {
      const colour = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      colours.push(colour);
      counts.set(colour, (counts.get(colour) ?? 0) + 1);
    }
    const kept = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 256).map(([colour]) => colour);
    const distance = (a, b) =>
      ((a >> 16) - (b >> 16)) ** 2 +
      (((a >> 8) & 255) - ((b >> 8) & 255)) ** 2 +
      ((a & 255) - (b & 255)) ** 2;
    const index = new Map();
    for (const colour of counts.keys()) {
      let best = 0;
      for (let i = 1; i < kept.length; i += 1) {
        if (distance(colour, kept[i]) < distance(colour, kept[best])) best = i;
      }
      index.set(colour, best);
    }
    return {
      width: canvas.width,
      height: canvas.height,
      palette: kept.flatMap((colour) => [colour >> 16, (colour >> 8) & 255, colour & 255]),
      pixels: colours.map((colour) => index.get(colour)),
    };
  }, png.toString("base64"));

  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 3], 8); // eight bits per pixel, indexed
  // Every row starts with its filter byte, and 0 is "none".
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y += 1) {
    rows.set(pixels.slice(y * width, (y + 1) * width), y * (width + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("PLTE", Buffer.from(palette)),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const made = [];

for (const shot of SHOTS) {
  const tab = await browser.newPage();
  // A viewport with room for the page behind the panel, captured at 2x so the
  // picture holds up on a dense screen. The panel is fixed to the corner.
  await tab.setViewport({ ...view, deviceScaleFactor: 2 });
  await tab.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  await tab.goto(origin + shot.path, { waitUntil: "networkidle0" });
  await tab.waitForSelector("[data-bugbottle=ui]");

  /* Open it, say what went wrong, and point at something — the three things a
     reporter does. */
  await tab.evaluate(async (message, font) => {
    const shadow = document.querySelector("[data-bugbottle=ui]").shadowRoot;
    shadow.host.style.setProperty("--bb-font", font);
    shadow.querySelector(".trigger").click();
    await new Promise((r) => setTimeout(r, 120));
    const field = shadow.querySelector("textarea");
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    setter.call(field, message);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    shadow.querySelector(".pick").click();
    await new Promise((r) => setTimeout(r, 80));
    document.getElementById("demo-open").click();
    await new Promise((r) => setTimeout(r, 200));

    /* No picture in the picture: the demo's drawing makes the panel twice as
       tall as the column of text it stands beside. */
    const attach = shadow.querySelector(".check input");
    if (attach.checked) attach.click();
    shadow.activeElement?.blur();

    /* The paper stays, everything on it goes, and so does the corner button:
       the crop would otherwise take a slice off the top of it. */
    document.body.style.visibility = "hidden";
    shadow.host.style.visibility = "visible";
    shadow.querySelector(".trigger").style.visibility = "hidden";
    await document.fonts.ready;
  }, shot.message, FONT);

  /* The panel is fixed to the corner of the viewport, so its rectangle is in
     viewport coordinates — and a screenshot clip is in page coordinates. The
     page is scrolled by the time we get here, so the two differ by exactly the
     scroll offset, and forgetting it clips the top of the document instead. */
  const box = await tab.evaluate(() => {
    const shadow = document.querySelector("[data-bugbottle=ui]").shadowRoot;
    const { x, y, width, height } = shadow.querySelector(".panel").getBoundingClientRect();
    return { x: x + window.scrollX, y: y + window.scrollY, width, height, top: window.scrollY };
  });

  const clip = {
    x: round(Math.max(0, box.x - air)),
    y: round(Math.max(0, box.y - air)),
    width: round(Math.min(view.width - Math.max(0, box.x - air), box.width + air * 2)),
    height: round(
      Math.min(box.top + view.height - Math.max(0, box.y - air), box.height + air * 2),
    ),
  };
  await tab.screenshot({ path: join(site, `${shot.name}.webp`), type: "webp", quality: 70, clip });
  const png = Buffer.from(await tab.screenshot({ type: "png", clip }));
  await writeFile(join(site, `${shot.name}.png`), await indexedPng(tab, png));
  made.push([`${shot.name}.webp`, clip], [`${shot.name}.png`, clip]);
  await tab.close();
}

await browser.close();
server.close();

for (const [name, clip] of made) {
  const { size } = await stat(join(site, name));
  // The hero is the first thing the page paints; every picture is budgeted.
  console.log(`site/${name}: ${clip.width * 2}x${clip.height * 2}, ${(size / 1024).toFixed(1)} kB`);
  if (size > BUDGET) {
    console.error(`site/${name} is ${(size / 1024).toFixed(1)} kB; the budget is 50 kB`);
    process.exitCode = 1;
  }
}
