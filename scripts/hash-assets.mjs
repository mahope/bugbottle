/*
 * Gives every stylesheet, script and font a page loads a name that carries a
 * hash of its content, in a finished copy of the site:
 *
 *   node scripts/hash-assets.mjs <directory>
 *
 * site/Dockerfile runs it over the assembled docroot. The files in site/ keep
 * their plain names, so nothing that serves the directory has to know.
 *
 * A name rather than a `?v=` query, because a query is ignored by whatever
 * serves the file: during a deploy the old container would answer the new
 * page's `style.css?v=new` with the old stylesheet, and a cache would keep that
 * for a year. A name the old container does not have is a 404, which nobody
 * keeps.
 *
 * Fonts go first and stylesheets second, because a stylesheet names its fonts:
 * its hash has to be taken after those names have changed, or a new font would
 * leave the stylesheet at its old, cached address. The plain copies stay beside
 * the hashed ones for whoever still asks for them.
 */

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Rewrites `dir` in place and returns the map from plain to hashed address. */
export function hashAssets(dir) {
  const hashed = new Map();

  const add = (path, body) => {
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 10);
    const name = path.replace(/\.(\w+)$/, `.${hash}.$1`);
    writeFileSync(join(dir, name), body);
    hashed.set(path, name);
  };
  /* An address nothing here hashed would be served without the long cache, or
     not exist at all, and the page would look fine either way. */
  const rename = (path, from) => {
    const name = hashed.get(path);
    if (!name) throw new Error(`${from} loads ${path}, which is not a file hash-assets.mjs hashed`);
    return name;
  };

  const top = readdirSync(dir);
  for (const file of readdirSync(join(dir, "fonts"))) {
    if (file.endsWith(".woff2")) add(`/fonts/${file}`, readFileSync(join(dir, "fonts", file)));
  }
  for (const file of top.filter((name) => name.endsWith(".css"))) {
    const css = readFileSync(join(dir, file), "utf8");
    add(
      `/${file}`,
      css.replace(/url\("(\/[^"]+)"\)/g, (_, path) => `url("${rename(path, file)}")`),
    );
  }
  for (const file of top.filter((name) => name.endsWith(".js"))) {
    add(`/${file}`, readFileSync(join(dir, file)));
  }

  /* Only the tags that load something. A code sample on a documentation page
     has its quotes and brackets escaped, so it is never one of them. */
  for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".html")) continue;
    const html = readFileSync(join(dir, file), "utf8");
    const out = html.replace(
      /(<(?:link|script)\s[^>]*?(?:href|src)=")(\/(?!\/)[^"]+\.(?:css|js|woff2))"/g,
      (_, before, path) => `${before}${rename(path, file)}"`,
    );
    if (out !== html) writeFileSync(join(dir, file), out);
  }
  return hashed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  if (!dir) throw new Error("usage: node scripts/hash-assets.mjs <directory>");
  for (const [path, name] of hashAssets(dir)) console.log(`${path} -> ${name}`);
}
