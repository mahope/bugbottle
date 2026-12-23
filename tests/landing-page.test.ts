/**
 * The landing pages state facts that live somewhere else: the version is in
 * `package.json`, the release date in `CHANGELOG.md`, the pictures' sizes in
 * the pictures. The pages have no build step to copy them in, so the copies are
 * compared here. The stamp once gave 1.1.0 the release date of 1.0, above a
 * script tag still pinned to 1.0.1 (#247).
 *
 * Where things end up on the screen is `scripts/landing-check.mjs`'s question.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

const { version } = JSON.parse(read("package.json")) as { version: string };
const released = new RegExp(`^## ${version.replaceAll(".", "\\.")} — (\\d{4}-\\d{2}-\\d{2})$`, "m").exec(
  read("CHANGELOG.md"),
)?.[1];
const dockerfile = read("site/Dockerfile");

const PAGES = [
  { file: "site/index.html", locale: "en-GB", stamp: /Version (\S+), released ([^.]+)\./ },
  { file: "site/da/index.html", locale: "da-DK", stamp: /Version (\S+), udgivet (\d+\. [^.]+)\./ },
];

for (const { file, locale, stamp } of PAGES) {
  const html = read(file);

  test(`${file} gives the version and release date the changelog gives`, () => {
    assert.ok(released, `CHANGELOG.md has no dated heading for ${version}`);
    const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" });
    const [, shown, on] = stamp.exec(html) ?? [];
    assert.equal(shown, version);
    assert.equal(on, date.format(new Date(released)));
    assert.ok(html.includes(`/docs/changelog/#${version.replaceAll(".", "-")}"`), "links to this release");
  });

  test(`${file} pins the script tag to the current version`, () => {
    const pins = [...html.matchAll(/npm\/bugbottle(?:@|&#64;)([^/]+)\//g)].map((m) => m[1]);
    assert.ok(pins.length > 0, "no script tag found");
    assert.deepEqual(pins, pins.map(() => version));
  });

  test(`${file} serves a small hero picture at its real size`, () => {
    const [picture] = /<picture>[\s\S]*?<\/picture>/.exec(html) ?? [];
    assert.ok(picture);
    assert.match(picture, /<source type="image\/webp"/);
    assert.match(picture, /fetchpriority="high"/);
    const files = [...picture.matchAll(/src(?:set)?="\/([^"]+)"/g)].map((m) => `site/${m[1]}`);
    assert.equal(files.length, 2, "a WebP and a PNG");
    for (const path of files) {
      assert.ok(existsSync(join(root, path)), `${path} is missing`);
      assert.ok(statSync(join(root, path)).size < 50_000, `${path} is 50 kB or more`);
      assert.ok(dockerfile.includes(path), `site/Dockerfile does not copy ${path}`);
    }
    const png = readFileSync(join(root, files.find((path) => path.endsWith(".png"))!));
    assert.match(picture, new RegExp(`width="${png.readUInt32BE(16)}" height="${png.readUInt32BE(20)}"`));
  });
}
