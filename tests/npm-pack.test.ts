import { test } from "node:test";
import assert from "node:assert/strict";
import { packedFilename } from "../scripts/npm-pack.mjs";

const entry = { id: "bugbottle@1.1.0", name: "bugbottle", filename: "bugbottle-1.1.0.tgz" };

test("the tarball is found in the array npm 11 and older print", () => {
  assert.equal(packedFilename(JSON.stringify([entry])), "bugbottle-1.1.0.tgz");
});

test("the tarball is found in the object npm 12 prints", () => {
  assert.equal(packedFilename(JSON.stringify({ bugbottle: entry })), "bugbottle-1.1.0.tgz");
});

test("an output that names no tarball is refused", () => {
  for (const output of ["[]", "{}", '[{"name":"bugbottle"}]', '{"error":{"code":"E404"}}']) {
    assert.throws(() => packedFilename(output), /named no tarball/);
  }
});
