import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("CI and publishing require the isolated Node 18 consumer smoke", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const smoke = read("../.github/workflows/min-node-smoke.yml");
  assert.match(smoke, /download-artifact@v\d+\s+with:\s+name: build/);
  assert.match(smoke, /node-version: 18/);
  assert.match(smoke, /node scripts\/smoke-packed.mjs/);
  const ci = read("../.github/workflows/ci.yml");
  assert.match(ci, /min-node-smoke:\s+needs: build\s+uses: \.\/\.github\/workflows\/min-node-smoke.yml/);
  assert.match(read("../.github/workflows/release.yml"), /validation:\s+uses: \.\/\.github\/workflows\/ci.yml/);
  assert.match(read("../.github/workflows/release.yml"), /publish:\s+needs: validation/);
});
