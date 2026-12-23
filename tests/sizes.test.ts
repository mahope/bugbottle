/**
 * The guard on the published sizes (#244). The measuring needs a build, so it
 * runs after one, as `npm run check:sizes`. What is held here is the guard
 * itself: that a wrong number, and a sentence that moved, are both found.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
// @ts-expect-error a plain script with no types of its own
import * as sizesScript from "../scripts/sizes.mjs";

type Claim = { file: string; pattern: RegExp; size: string };
const { CLAIMS, applySizes } = sizesScript as {
  CLAIMS: Claim[];
  applySizes: (
    text: string,
    claims: Claim[],
    sizes: Record<string, number>,
  ) => { text: string; problems: string[] };
};
const read = (file: string) =>
  readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), "utf8");

const claims = [{ file: "a.md", pattern: /the panel (\d+[.,]\d) kB/, size: "ui" }];

test("a published size that has drifted is found and corrected", () => {
  const { text, problems } = applySizes("and the panel 11.6 kB.", claims, { ui: 13_354 });
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /13\.0 kB/);
  assert.equal(text, "and the panel 13.0 kB.");
});

test("a Danish number keeps its comma", () => {
  assert.equal(applySizes("the panel 11,6 kB", claims, { ui: 13_354 }).text, "the panel 13,0 kB");
});

test("a size within the margin is left as it was written", () => {
  const { text, problems } = applySizes("the panel 13.1 kB", claims, { ui: 13_354 });
  assert.deepEqual(problems, []);
  assert.equal(text, "the panel 13.1 kB");
});

test("a claim whose sentence was rewritten is a problem, not a pass", () => {
  assert.equal(applySizes("the window 13.0 kB", claims, { ui: 13_354 }).problems.length, 1);
});

test("every published size is where its claim says", () => {
  for (const { file, pattern } of CLAIMS) assert.match(read(file), pattern, file);
});

test("every kB in the README is a claim the build is held to", () => {
  const readme = read("README.md");
  const claimed = CLAIMS.filter((c) => c.file === "README.md").length;
  assert.equal([...readme.matchAll(/\d\s*kB\b/g)].length, claimed);
});
