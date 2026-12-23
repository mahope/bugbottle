/**
 * The README is a quickstart that sends the reader to bugbottle.dev for the
 * rest (#240), so a page or a heading that moves would strand them, and so
 * would a link between two pages of the documentation. This builds the real
 * site in a scratch copy and follows every link that stays on it: from each
 * generated page, from both landing pages and from the README. A link to a
 * page has to find its file, and a link to a `#anchor` has to find the id.
 *
 * Links to files in this repository on GitHub are checked against the working
 * tree. Nothing here touches the network.
 */

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const ORIGIN = "https://bugbottle.dev";
const BLOB = "https://github.com/mahope/bugbottle/blob/main/";

let repo = "";
/** The site's pages, as the path they are served at and their HTML. */
const pages = new Map<string, string>();

before(() => {
  repo = mkdtempSync(join(tmpdir(), "bugbottle-links-"));
  for (const name of ["scripts", "site", "docs", "package.json", "CHANGELOG.md"]) {
    cpSync(join(root, name), join(repo, name), { recursive: true });
  }
  symlinkSync(join(root, "node_modules"), join(repo, "node_modules"), "dir");
  /* A page left over from an earlier local build would answer a link the build
     no longer does. The Markdown files beside these directories stay. */
  for (const dir of [
    "docs",
    "compare",
    "self-hosted",
    "support",
    "privacy",
    "terms",
    "da/sammenlign",
    "da/kom-i-gang",
    "da/privatliv",
    "da/privatlivspolitik",
    "da/vilkaar",
  ]) {
    rmSync(join(repo, "site", dir), { recursive: true, force: true });
  }
  execFileSync(process.execPath, [join(repo, "scripts", "build-docs.mjs")], { cwd: repo, stdio: "pipe" });

  const site = join(repo, "site");
  for (const file of readdirSync(site, { recursive: true, encoding: "utf8" })) {
    if (!/(^|[\\/])(index|404)\.html$/.test(file)) continue;
    const path = `/${file.replace(/\\/g, "/").replace(/index\.html$/, "")}`;
    pages.set(path, readFileSync(join(site, file), "utf8"));
  }
});

after(() => rmSync(repo, { recursive: true, force: true }));

/** The addresses nginx answers from a file with another name. */
const aliases = new Map(
  [
    ...readFileSync(join(root, "site/nginx.conf"), "utf8").matchAll(
      /location = (\S+) \{[^}]*?alias \/usr\/share\/nginx\/html(\/[^;]+);/g,
    ),
  ].map((m) => [m[1]!, m[2]!]),
);

const unescape = (text: string): string => text.replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** Why `href`, followed from the page at `from`, goes nowhere; or undefined. */
function broken(href: string, from: string): string | undefined {
  if (href.startsWith(BLOB)) {
    const file = decodeURIComponent(href.slice(BLOB.length).split("#")[0]!);
    return existsSync(join(root, file)) ? undefined : "no such file in the repository";
  }
  const url = new URL(href, ORIGIN + from);
  if (url.origin !== ORIGIN) return undefined;
  const asked = decodeURIComponent(url.pathname);
  const path = aliases.get(asked) ?? asked;
  if (/\.[a-z0-9]+$/i.test(path)) {
    const file = path.startsWith("/dist/") ? join(root, path) : join(repo, "site", path);
    return existsSync(file) ? undefined : "no such file on the site";
  }
  const html = pages.get(path);
  if (html === undefined) return "no such page";
  const id = decodeURIComponent(url.hash.slice(1));
  return !id || html.includes(` id="${id}"`) ? undefined : "no such heading on that page";
}

test("every link on the site that stays on the site goes somewhere", () => {
  assert.ok(pages.size > 60, `the build should write every page, got ${pages.size}`);
  const dead: string[] = [];
  let followed = 0;
  for (const [path, html] of pages) {
    for (const match of html.matchAll(/<(?:a|img|link|script)\s[^>]*?(?:href|src)="([^"]*)"/g)) {
      followed += 1;
      const href = unescape(match[1]!);
      const why = broken(href, path);
      if (why) dead.push(`${path} -> ${href}: ${why}`);
    }
  }
  assert.ok(followed > 1000, `only ${followed} links were read, so the pattern no longer matches`);
  assert.deepEqual([...new Set(dead)], []);
});

test("llms.txt lists the pages of the documentation index, in its order", () => {
  const llms = readFileSync(join(repo, "site", "llms.txt"), "utf8");
  const listed = [...llms.matchAll(/^- \[[^\]]+\]\((\S+)\): \S.*$/gm)].map((m) => m[1]!);
  const index = [...pages.get("/docs/")!.matchAll(/<li><a href="([^"]+)">[^\n]*<\/a><span>/g)].map(
    (m) => ORIGIN + m[1]!,
  );
  assert.ok(index.length > 40, `only ${index.length} pages were read off the index`);
  assert.deepEqual(listed, index);
});

test("every link in the README goes somewhere", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const links = [...readme.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!);
  assert.ok(links.some((href) => href.startsWith(`${ORIGIN}/docs/`)), "the README links the docs");
  const dead = links.flatMap((href) => {
    const why = broken(href, "/");
    return why ? [`${href}: ${why}`] : [];
  });
  assert.deepEqual(dead, []);
});

test("a link that goes nowhere is reported", () => {
  assert.equal(broken("/docs/no-such-page/", "/"), "no such page");
  assert.equal(broken("/docs/api/#no-such-heading", "/"), "no such heading on that page");
  assert.equal(broken("#no-such-heading", "/docs/api/"), "no such heading on that page");
  assert.equal(broken(`${BLOB}no-such-file.md`, "/"), "no such file in the repository");
});
