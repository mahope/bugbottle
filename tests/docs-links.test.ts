/**
 * The README is a quickstart that sends the reader to bugbottle.dev for the
 * rest (#240), so a page or a heading that moves would strand them, and so
 * would a link between two pages of the documentation. This builds the real
 * site in a scratch copy and follows every link that stays on it: from each
 * generated page, from both landing pages and from the README. A link to a
 * page has to find its file, and a link to a `#anchor` has to find the id.
 *
 * The same build answers for the structured data and the language versions of
 * each page (#237), so they are checked here rather than in a second build.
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
// @ts-expect-error a build script, plain JavaScript without types
import { jsonLdScript } from "../scripts/json-ld.mjs";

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

/** The pages `scripts/build-docs.mjs` writes; the landing pages and the 404 page are by hand. */
const generated = () => [...pages].filter(([path]) => !["/", "/da/", "/404.html"].includes(path));

const jsonLd = (html: string): any[] =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));

const canonical = (html: string) => /<link rel="canonical" href="([^"]+)">/.exec(html)?.[1];
const language = (html: string) => /<html lang="([^"]+)">/.exec(html)?.[1];
const alternates = (html: string) =>
  new Map([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => [m[1]!, m[2]!]));

test("every generated page says where it sits, from the front page in its own language to itself", () => {
  assert.ok(generated().length > 60);
  for (const [path, html] of generated()) {
    const blocks = jsonLd(html);
    assert.equal(blocks.length, 1, path);
    assert.equal(blocks[0]["@context"], "https://schema.org", path);
    if (path === "/docs/") continue;
    assert.equal(blocks[0]["@type"], "BreadcrumbList", path);
    const trail: { "@type": string; position: number; name: string; item: string }[] = blocks[0].itemListElement;
    assert.deepEqual(trail.map((step) => step.position), trail.map((_, i) => i + 1), path);
    const front = language(html) === "da" ? "/da/" : "/";
    const between = path.startsWith("/docs/") ? [`${ORIGIN}/docs/`] : [];
    assert.deepEqual(trail.map((step) => step.item), [ORIGIN + front, ...between, ORIGIN + path], path);
    for (const step of trail) {
      assert.equal(step["@type"], "ListItem", path);
      assert.ok(step.name, path);
      assert.doesNotMatch(step.name, /&(?:#\d+|\w+);/, `${path}: an entity is not decoded in JSON-LD`);
      assert.equal(broken(step.item, path), undefined, `${path} -> ${step.item}`);
    }
  }
});

test("each landing page describes the application in its own language, and claims no more than the repository", () => {
  for (const path of ["/", "/da/"]) {
    const html = pages.get(path)!;
    assert.deepEqual(jsonLd(html), [
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: "bugbottle",
        description: /<meta name="description" content="([^"]+)">/.exec(html)?.[1],
        url: ORIGIN + path,
        inLanguage: language(html),
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Web",
        license: `${BLOB}LICENSE`,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        author: { "@type": "Person", name: "Mads Holst Jensen", url: "https://mahoje.dk" },
      },
    ], path);
  }
});

test("the documentation's front page describes the package, with nothing package.json does not say", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.deepEqual(jsonLd(pages.get("/docs/")!), [
    {
      "@context": "https://schema.org",
      "@type": "SoftwareSourceCode",
      name: "bugbottle",
      description: pkg.description,
      url: `${pkg.homepage}/`,
      codeRepository: pkg.repository.url.replace(/^git\+|\.git$/g, ""),
      programmingLanguage: "TypeScript",
      version: pkg.version,
      license: `${BLOB}LICENSE`,
      author: { "@type": "Person", name: "Mads Holst Jensen", url: "https://mahoje.dk" },
    },
  ]);
});

test("text in the structured data cannot close its script element", () => {
  const name = `</script><!-- <script> & "quoted" \\ æøå`;
  const html: string = jsonLdScript({ name });
  assert.equal(html.match(/<\/?script/g)?.length, 2);
  assert.doesNotMatch(html, /<!--/);
  assert.equal(jsonLd(html)[0].name, name);
});

test("each language version points at itself, and at a twin that points back", () => {
  let pairs = 0;
  for (const [path, html] of pages) {
    if (path === "/404.html") continue;
    const own = ORIGIN + path;
    assert.equal(canonical(html), own, path);
    const versions = alternates(html);
    assert.equal(versions.get(language(html)!), own, `${path} names itself in its own language`);
    for (const [lang, href] of versions) {
      if (lang === "x-default" || href === own) continue;
      pairs += 1;
      const twin = pages.get(href.slice(ORIGIN.length));
      assert.ok(twin, `${path} -> ${href}`);
      assert.equal(language(twin), lang, href);
      assert.deepEqual(alternates(twin), versions, `${href} answers with the same versions`);
    }
  }
  assert.ok(pairs >= 8, `only ${pairs} translated pages were found`);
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
