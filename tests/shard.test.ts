import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shard } from "../scripts/shard.mjs";

const items = Array.from({ length: 40 }, (_, i) => i);

test("without the flag the whole list is audited", () => {
  assert.deepEqual(shard(items, ["node", "a11y-site.mjs", "--out", "reports"]), items);
});

test("the parts together are the whole list, with nothing in two of them", () => {
  for (const count of [1, 2, 3, 7, 40]) {
    const parts = Array.from({ length: count }, (_, i) =>
      shard(items, ["--shard", `${i + 1}/${count}`]),
    );
    assert.deepEqual(parts.flat().sort((a, b) => a - b), items);
    for (const part of parts) assert.ok(part.length >= Math.floor(items.length / count));
  }
});

test("a part that does not exist is refused rather than audited as nothing", () => {
  for (const value of ["0/3", "4/3", "1/0", "1/41", "1", "a/b", "", undefined]) {
    const argv = value === undefined ? ["--shard"] : ["--shard", value];
    assert.throws(() => shard(items, argv), /--shard wants/);
  }
});

test("CI audits every part of the site", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const parts = [...ci.matchAll(/a11y-site\.mjs --shard (\d+)\/(\d+)/g)];
  const count = Number(parts[0]?.[2]);
  assert.ok(count >= 2);
  assert.deepEqual(
    parts.map((m) => `${m[1]}/${m[2]}`),
    Array.from({ length: count }, (_, i) => `${i + 1}/${count}`),
  );
});

test("CI runs every script that `npm run a11y` runs", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const ci = read("../.github/workflows/ci.yml");
  const scripts = JSON.parse(read("../package.json")).scripts.a11y.match(/scripts\/[\w-]+\.mjs/g);
  assert.ok(scripts.length >= 3);
  for (const script of scripts) assert.ok(ci.includes(`audit: node ${script}`), `${script} is not in CI`);
});
