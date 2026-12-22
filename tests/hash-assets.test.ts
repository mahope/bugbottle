/**
 * The stylesheets, scripts and fonts are served for a year without being asked
 * about again, which is only safe while a change to a file always changes the
 * address the pages load it from. These run `scripts/hash-assets.mjs` over a
 * small site, and over the real hand-written pages.
 */

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error a build script, plain JavaScript without types
import { hashAssets as hash } from "../scripts/hash-assets.mjs";

const hashAssets = hash as (dir: string) => Map<string, string>;
const root = fileURLToPath(new URL("../", import.meta.url));
const scratch: string[] = [];

after(() => scratch.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const PAGE =
  `<link rel="preload" href="/fonts/a.woff2" as="font"><link rel="stylesheet" href="/style.css">` +
  `<script src="https://stats.mahoje.dk/s.js"></script><script type="module" src="/demo.js"></script>` +
  `<code>&lt;script src=&quot;/other.js&quot;&gt;</code>`;

function site(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "bugbottle-hash-"));
  scratch.push(dir);
  mkdirSync(join(dir, "fonts"));
  mkdirSync(join(dir, "da"));
  const all = {
    "fonts/a.woff2": "font",
    "style.css": `@font-face { src: url("/fonts/a.woff2") format("woff2"); }`,
    "demo.js": "demo()",
    "index.html": PAGE,
    "da/index.html": PAGE,
    ...files,
  };
  for (const [name, body] of Object.entries(all)) writeFileSync(join(dir, name), body);
  return dir;
}

test("every page loads the hashed names, and the files are there", () => {
  const dir = site();
  const names = hashAssets(dir);
  for (const page of ["index.html", "da/index.html"]) {
    const html = readFileSync(join(dir, page), "utf8");
    for (const [plain, hashed] of names) {
      assert.match(hashed, /\.[0-9a-f]{10}\.(css|js|woff2)$/);
      assert.ok(existsSync(join(dir, hashed)), `${hashed} was not written`);
      assert.ok(html.includes(`"${hashed}"`), `${page} does not load ${hashed}`);
      assert.ok(!html.includes(`"${plain}"`), `${page} still loads ${plain}`);
    }
    assert.ok(html.includes("https://stats.mahoje.dk/s.js"), "another host's script is left alone");
    assert.ok(html.includes("&quot;/other.js&quot;"), "a code sample is left alone");
  }
});

test("a new font moves the stylesheet that names it as well", () => {
  const before = hashAssets(site());
  const after = hashAssets(site({ "fonts/a.woff2": "another font" }));
  assert.notEqual(after.get("/fonts/a.woff2"), before.get("/fonts/a.woff2"));
  assert.notEqual(after.get("/style.css"), before.get("/style.css"));
  assert.equal(after.get("/demo.js"), before.get("/demo.js"), "an unchanged file keeps its address");
});

test("a page that loads a file nobody hashed stops the build", () => {
  const dir = site({ "index.html": `<script src="/gone.js"></script>` });
  assert.throws(() => hashAssets(dir), /index\.html loads \/gone\.js/);
});

test("the way an address is written does not get it past the hashing", () => {
  const dir = site({
    "index.html": `<link rel='stylesheet' href='/style.css'><script src=/demo.js></script>`,
    "style.css": `a { src: url(/fonts/a.woff2); b: url('/fonts/a.woff2'); c: url(data:font/woff2;base64,AA); }`,
  });
  const names = hashAssets(dir);
  const font = names.get("/fonts/a.woff2");
  assert.equal(
    readFileSync(join(dir, "index.html"), "utf8"),
    `<link rel='stylesheet' href="${names.get("/style.css")}"><script src="${names.get("/demo.js")}"></script>`,
  );
  assert.equal(
    readFileSync(join(dir, names.get("/style.css")!), "utf8"),
    `a { src: url("${font}"); b: url("${font}"); c: url(data:font/woff2;base64,AA); }`,
  );

  for (const tag of [`<script src="/demo.js?v=1"></script>`, `<link href="style.css">`]) {
    assert.throws(() => hashAssets(site({ "index.html": tag })), /index\.html loads/, tag);
  }
  assert.throws(() => hashAssets(site({ "style.css": "a { src: url(/fonts/gone.woff2) }" })), /style\.css loads/);
});

test("nginx keeps exactly the hashed names for a year", () => {
  const conf = readFileSync(join(root, "site/nginx.conf"), "utf8");
  const block = /location ~ "([^"]+)" \{([^}]*)\}/.exec(conf);
  assert.ok(block, "no location for the hashed files in site/nginx.conf");
  assert.match(block[2]!, /Cache-Control "public, max-age=31536000, immutable"/);
  assert.equal(conf.split(/add_header [^\n]*immutable/).length - 1, 1, "and nothing else");
  const missing = /location = \/404\.html \{([^}]*)\}/.exec(conf);
  assert.match(missing?.[1] ?? "", /Cache-Control "no-store"/, "a 404 is not kept at all");

  const dir = mkdtempSync(join(tmpdir(), "bugbottle-hash-"));
  scratch.push(dir);
  cpSync(join(root, "site"), dir, { recursive: true });
  const pattern = new RegExp(block[1]!);
  for (const [plain, hashed] of hashAssets(dir)) {
    assert.match(hashed, pattern);
    assert.doesNotMatch(plain, pattern);
  }
  assert.doesNotMatch("/dist/bugbottle.js", pattern);
});
