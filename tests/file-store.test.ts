/**
 * `fileStore` — the directory of reports the inbox example runs on.
 *
 * Every test works on a real temporary directory, because the properties worth
 * checking are properties of a filesystem: a rename is atomic and a write is
 * not, a name built from a URL can leave the directory it was meant to stay
 * in, and a file half-written by a process that died still parses as nothing.
 */

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fileStore, type StoredReport } from "../src/server/file-store.ts";
import type { ValidatedReport } from "../src/server/handle.ts";
import { PNG_DATA_URL } from "./report-fixtures.ts";

/** The bytes behind `PNG_DATA_URL`: a real PNG, signature and all. */
const PNG = Buffer.from(PNG_DATA_URL.slice("data:image/png;base64,".length), "base64");

const dirs: string[] = [];

async function scratch(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "bugbottle-file-store-"));
  dirs.push(dir);
  return dir;
}

test.after(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

/** A report the way `handleReport` hands one over. */
function report(message: string, receivedAt = new Date().toISOString()): ValidatedReport {
  return {
    type: "bug",
    message,
    context: { url: "/orders?page=2", userAgent: "test", viewport: { width: 800, height: 600 } },
    console: [],
    elements: [],
    breadcrumbs: [],
    network: [],
    perf: null,
    storage: null,
    replay: null,
    extra: {},
    receivedAt,
  } as unknown as ValidatedReport;
}

/** Stamps that sort, so "oldest first" means something in a fast test. */
const at = (minute: number) => `2026-09-08T10:${String(minute).padStart(2, "0")}:00.000Z`;

test("out-of-order arrivals retain the newest reports across refresh and restart", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxReports: 2 });
  const newest = await store.store(report("Newest", at(3)));
  const middle = await store.store(report("Middle", at(2)));
  const oldest = await store.store(report("Oldest", at(1)), PNG);
  const expected = [newest.id, middle.id];
  assert.deepEqual((await store.list()).map(({ id }) => id), expected);
  assert.deepEqual((await store.refresh()).map(({ id }) => id), expected);
  assert.deepEqual((await fileStore({ dir }).list()).map(({ id }) => id), expected);
  assert.equal(await store.read(oldest.id), null);
  assert.equal((await readdir(dir)).includes(`${oldest.id}.png`), false);
});

test("an older concurrent screenshot finishing last cannot evict newer reports", async (t) => {
  const dir = await scratch();
  const store = fileStore({ dir, maxReports: 2 });
  let release!: () => void;
  let started!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const entered = new Promise<void>((resolve) => { started = resolve; });
  const write = fs.writeFile;
  const mocked = t.mock.method(fs, "writeFile", async (...args: Parameters<typeof write>) => {
    if (String(args[0]).includes(".png.")) {
      started();
      await blocked;
    }
    return write(...args);
  });
  syncBuiltinESMExports();
  const older = store.store(report("Oldest", at(1)), PNG);
  try {
    await entered;
    const middle = await store.store(report("Middle", at(2)));
    const newest = await store.store(report("Newest", at(3)));
    release();
    const oldest = await older;
    const expected = [newest.id, middle.id];
    assert.deepEqual((await store.list()).map(({ id }) => id), expected);
    assert.deepEqual((await store.refresh()).map(({ id }) => id), expected);
    assert.deepEqual((await fileStore({ dir }).list()).map(({ id }) => id), expected);
    assert.equal(await store.read(oldest.id), null);
    assert.equal((await readdir(dir)).includes(`${oldest.id}.png`), false);
  } finally {
    release();
    await older;
    mocked.mock.restore();
    syncBuiltinESMExports();
  }
});

test("equal timestamps use descending UUID order for listing and retention", async (t) => {
  const dir = await scratch();
  const store = fileStore({ dir });
  const stored = [];
  let next = 100;
  const mocked = t.mock.method(crypto, "randomUUID", () =>
    `00000000-0000-4000-8000-${String(next--).padStart(12, "0")}` as ReturnType<typeof crypto.randomUUID>);
  syncBuiltinESMExports();
  try {
    for (let n = 0; n < 8; n++) stored.push(await store.store(report("Same time", at(1))));
  } finally {
    mocked.mock.restore();
    syncBuiltinESMExports();
  }
  const expected = stored.map(({ id }) => id).sort().reverse();
  assert.deepEqual((await store.list()).map(({ id }) => id), expected);
  assert.deepEqual((await store.refresh()).map(({ id }) => id), expected);
  const restarted = fileStore({ dir, maxReports: 2 });
  assert.deepEqual((await restarted.list()).map(({ id }) => id), expected);
  assert.equal(await restarted.prune(), 6);
  assert.deepEqual((await restarted.list()).map(({ id }) => id), expected.slice(0, 2));
  assert.deepEqual((await restarted.refresh()).map(({ id }) => id), expected.slice(0, 2));
});

for (const extension of ["png", "json"]) {
  for (const boundary of ["writeFile", "rename"] as const) {
    test(`${extension} ${boundary} failure preserves only successfully stored reports`, async (t) => {
      const dir = await scratch();
      const store = fileStore({ dir });
      const input = report("Keep the message", at(1));
      const failure = new Error("Injected filesystem failure");
      const write = fs.writeFile;
      const rename = fs.rename;
      let injected = 0;
      if (boundary === "writeFile") {
        t.mock.method(fs, "writeFile", async (...args: Parameters<typeof write>) => {
          if (String(args[0]).includes(`.${extension}.`)) {
            injected++;
            await write(args[0], "partial write");
            throw failure;
          }
          return write(...args);
        });
      } else {
        t.mock.method(fs, "rename", async (...args: Parameters<typeof rename>) => {
          if (String(args[1]).endsWith(`.${extension}`)) {
            injected++;
            throw failure;
          }
          return rename(...args);
        });
      }
      syncBuiltinESMExports();
      try {
        if (extension === "json") {
          await assert.rejects(store.store(input, PNG), (error) => error === failure);
          assert.deepEqual(await store.list(), []);
          assert.deepEqual(await readdir(dir), [], "no report, picture or temporary file survives");
        } else {
          const { id } = await store.store(input, PNG);
          const entries = await store.list();
          assert.equal(entries.length, 1);
          assert.equal(entries[0]?.id, id);
          assert.equal(entries[0]?.screenshot, false);
          const found = await store.read(id, { screenshot: true });
          assert.deepEqual(found?.report, input);
          assert.equal(found?.screenshot, undefined);
          assert.deepEqual(await readdir(dir), [entries[0]?.file], "only the JSON survives");
          assert.deepEqual(await store.refresh(), entries);
          assert.deepEqual(await fileStore({ dir }).list(), entries);
        }
        assert.equal(injected, 1, "the intended filesystem boundary was reached");
      } finally {
        t.mock.restoreAll();
        syncBuiltinESMExports();
      }
    });
  }
}

test("a report is written, listed, read back and removed", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });

  const { id } = await store.store(report("The save button does nothing"));
  assert.match(id, /^[0-9a-f-]{36}$/);

  const listed = await store.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.id, id);
  assert.equal(listed[0]?.title, "The save button does nothing");
  assert.equal(listed[0]?.type, "bug");
  assert.equal(listed[0]?.url, "/orders?page=2");
  assert.equal(listed[0]?.screenshot, false);

  const found = await store.read(id);
  assert.equal(found?.report.message, "The save button does nothing");
  assert.equal(found?.entry.id, id);
  assert.equal(found?.screenshot, undefined, "the picture is not read unless it is asked for");

  assert.equal(await store.remove(id), true);
  assert.deepEqual(await store.list(), []);
  assert.equal(await store.read(id), null);
  assert.equal(await store.remove(id), false, "removing it twice is not an error");
  assert.deepEqual(
    (await readdir(dir)).filter((name) => !name.startsWith(".")),
    [],
    "both files went",
  );
});

test("the list is newest first, and it is a copy", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });
  await store.store(report("First", at(1)));
  const second = await store.store(report("Second", at(2)));

  const listed = await store.list();
  assert.deepEqual(
    listed.map((entry) => entry.title),
    ["Second", "First"],
  );

  // A caller that sorted the array it was handed would be sorting the index.
  listed.length = 0;
  assert.equal((await store.list()).length, 2);
  assert.equal(listed.length, 0);
  assert.equal((await store.list())[0]?.id, second.id);
});

test("the index is built lazily from a directory an earlier run wrote", async () => {
  const dir = await scratch();
  const first = fileStore({ dir });
  const { id } = await first.store(report("Written before the restart", at(3)));
  await first.store(report("And this one too", at(4)));

  // A second store over the same directory has never seen a write.
  const second = fileStore({ dir });
  const listed = await second.list();
  assert.deepEqual(
    listed.map((entry) => entry.title),
    ["And this one too", "Written before the restart"],
  );
  assert.equal((await second.read(id))?.report.message, "Written before the restart");
});

test("the picture is written beside the report and read back on request", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });
  const { id } = await store.store(report("With a screenshot"), PNG);

  assert.ok((await readdir(dir)).includes(`${id}.png`));
  assert.equal((await store.list())[0]?.screenshot, true);

  const withPicture = await store.read(id, { screenshot: true });
  assert.deepEqual(Buffer.from(withPicture!.screenshot!), PNG);

  // The data URL is accepted too, for a caller that has not decoded one.
  const second = await store.store(report("From a data URL"), PNG_DATA_URL);
  const decoded = await store.read(second.id, { screenshot: true });
  assert.deepEqual(Buffer.from(decoded!.screenshot!), PNG);

  await store.remove(id);
  assert.ok(!(await readdir(dir)).includes(`${id}.png`), "the picture went with the report");
});

test("`screenshots: false` keeps the JSON and nothing else", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, screenshots: false });
  const { id } = await store.store(report("No pictures here"), PNG);

  assert.deepEqual(
    (await readdir(dir)).filter((name) => name.endsWith(".png")),
    [],
  );
  assert.equal((await store.list())[0]?.screenshot, false);
  assert.equal((await store.read(id, { screenshot: true }))?.screenshot, undefined);
});

test("anything that is not a PNG is refused, and the report is still stored", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });

  // The signature is checked in the bytes, not in what the caller called them.
  const gif = Buffer.from("GIF89a and then some rubbish", "utf8");
  const { id } = await store.store(report("A picture that is not one"), gif);
  assert.equal((await store.list())[0]?.screenshot, false, "no picture was claimed");
  assert.deepEqual(
    (await readdir(dir)).filter((name) => name.endsWith(".png")),
    [],
    "and none was written",
  );
  assert.equal((await store.read(id))?.report.message, "A picture that is not one");

  // Too short to hold a signature at all, rather than holding a wrong one.
  await store.store(report("Two bytes"), Buffer.from([0x89, 0x50]));
  // A data URL of something that is not a PNG.
  await store.store(report("A JPEG in disguise"), "data:image/png;base64,/9j/4AAQSkZJRg==");
  assert.deepEqual(
    (await readdir(dir)).filter((name) => name.endsWith(".png")),
    [],
  );
  assert.equal((await store.list()).length, 3, "every report was stored regardless");
});

test("the directory is capped at maxReports, oldest deleted first", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxReports: 2 });
  const first = await store.store(report("First", at(1)), PNG);
  const second = await store.store(report("Second", at(2)));
  const third = await store.store(report("Third", at(3)));

  assert.deepEqual(
    (await store.list()).map((entry) => entry.title),
    ["Third", "Second"],
  );
  assert.equal(await store.read(first.id), null, "the oldest is gone");
  const names = await readdir(dir);
  assert.equal(names.filter((name) => name.endsWith(".json")).length, 2);
  assert.ok(!names.includes(`${first.id}.png`), "its picture went too");
  assert.ok(names.some((name) => name.endsWith(`-${second.id}.json`)));
  assert.ok(names.some((name) => name.endsWith(`-${third.id}.json`)));
});

test("maxReports of zero keeps everything", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxReports: 0 });
  for (let i = 1; i <= 5; i++) await store.store(report(`Report ${i}`, at(i)));
  assert.equal((await store.list()).length, 5);
});

/** What the reports and pictures in a directory weigh together. */
async function bytesIn(dir: string): Promise<number> {
  let total = 0;
  for (const name of await readdir(dir)) total += (await stat(join(dir, name))).size;
  return total;
}

/** A PNG signature followed by padding: a picture of exactly this many bytes. */
const pictureOf = (bytes: number) => Buffer.concat([PNG, Buffer.alloc(bytes - PNG.length, 7)]);

test("the directory is capped at maxTotalBytes, oldest deleted first", async () => {
  const dir = await scratch();
  const maxTotalBytes = 50_000;
  const store = fileStore({ dir, maxTotalBytes });
  const ids: string[] = [];
  // Ten reports of a little over 10 kB each, so only the newest four fit. The
  // JSON alone would never reach the cap: the picture has to be counted.
  for (let i = 1; i <= 10; i++) {
    ids.push((await store.store(report(`Report ${i}`, at(i)), pictureOf(10_000))).id);
    assert.ok((await bytesIn(dir)) <= maxTotalBytes, `over the cap after report ${i}`);
  }

  assert.deepEqual(
    (await store.list()).map((entry) => entry.title),
    ["Report 10", "Report 9", "Report 8", "Report 7"],
  );
  assert.ok(await store.read(ids[9]!), "the newest report survives");
  assert.equal((await readdir(dir)).length, 8, "each deleted report took its picture with it");
});

test("the byte cap counts the JSON, not only the pictures", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxTotalBytes: 12_000 });
  // Three bytes a character on the disk, so a count of characters is too low.
  for (let i = 1; i <= 5; i++) await store.store(report(`${i}${"\u4e2d".repeat(1_500)}`, at(i)));
  assert.ok((await bytesIn(dir)) <= 12_000);
  assert.deepEqual((await store.list()).map((entry) => entry.title[0]), ["5", "4"]);
});

test("the byte cap counts what an earlier run left behind", async () => {
  const dir = await scratch();
  const earlier = fileStore({ dir });
  for (let i = 1; i <= 4; i++) await earlier.store(report(`Report ${i}`, at(i)), pictureOf(10_000));

  const pruned = fileStore({ dir, maxTotalBytes: 25_000 });
  assert.equal(await pruned.prune(), 2, "prune applies the byte cap too");
  assert.deepEqual((await pruned.list()).map((entry) => entry.title), ["Report 4", "Report 3"]);
  assert.ok((await bytesIn(dir)) <= 25_000);
});

test("removing a report makes room for another under the byte cap", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxTotalBytes: 35_000 });
  const first = await store.store(report("Removed", at(1)), pictureOf(10_000));
  await store.store(report("Second", at(2)), pictureOf(10_000));
  await store.store(report("Third", at(3)), pictureOf(10_000));
  await store.remove(first.id);
  // Room for exactly one more: a count that forgot the removal would delete a
  // report. No `refresh` here, because that counts afresh and would hide it.
  await store.store(report("Fourth", at(4)), pictureOf(10_000));
  assert.deepEqual(
    (await store.list()).map((entry) => entry.title),
    ["Fourth", "Third", "Second"],
  );
});

test("refreshing does not count the same files twice", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxTotalBytes: 35_000 });
  for (let i = 1; i <= 3; i++) await store.store(report(`Report ${i}`, at(i)), pictureOf(10_000));
  await store.refresh();
  assert.equal(await store.prune(), 0, "the directory is still under the cap");
  assert.equal((await store.list()).length, 3);
});

/** A promise and the function that settles it, for holding a write or a scan still. */
function gate(): { opened: Promise<void>; open: () => void } {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

test("a refresh that saw the JSON before the picture keeps the full size", async (t) => {
  const dir = await scratch();
  const store = fileStore({ dir, maxTotalBytes: 25_000 });
  await store.list();

  const pictureReached = gate();
  const pictureMayGo = gate();
  const scanReached = gate();
  const scanMayGo = gate();
  const write = fs.writeFile;
  const read = fs.readFile;
  t.mock.method(fs, "writeFile", async (...args: Parameters<typeof write>) => {
    if (String(args[0]).includes(".png.")) {
      pictureReached.open();
      await pictureMayGo.opened;
    }
    return write(...args);
  });
  t.mock.method(fs, "readFile", async (...args: Parameters<typeof read>) => {
    scanReached.open();
    await scanMayGo.opened;
    return read(...args);
  });
  syncBuiltinESMExports();
  try {
    // The scan lists the directory while only the JSON is in it, and finishes
    // after the store has written the picture and recorded what both weigh.
    const storing = store.store(report("Report 1", at(1)), pictureOf(10_000));
    await pictureReached.opened;
    const refreshing = store.refresh();
    await scanReached.opened;
    pictureMayGo.open();
    await storing;
    scanMayGo.open();
    const listed = await refreshing;
    assert.deepEqual(listed.map((entry) => [entry.title, entry.screenshot]), [["Report 1", true]]);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }

  await store.store(report("Report 2", at(2)), pictureOf(10_000));
  await store.store(report("Report 3", at(3)), pictureOf(10_000));
  assert.ok((await bytesIn(dir)) <= 25_000, "the cap still counts the first picture");
  assert.deepEqual((await store.list()).map((entry) => entry.title), ["Report 3", "Report 2"]);
});

test("a refresh that finishes in the middle of a store does not list the report twice", async (t) => {
  const dir = await scratch();
  const store = fileStore({ dir });
  await store.list();
  const pictureReached = gate();
  const pictureMayGo = gate();
  const write = fs.writeFile;
  t.mock.method(fs, "writeFile", async (...args: Parameters<typeof write>) => {
    if (String(args[0]).includes(".png.")) {
      pictureReached.open();
      await pictureMayGo.opened;
    }
    return write(...args);
  });
  syncBuiltinESMExports();
  try {
    const storing = store.store(report("Once", at(1)), pictureOf(10_000));
    await pictureReached.opened;
    await store.refresh();
    pictureMayGo.open();
    await storing;
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  const listed = await store.list();
  assert.deepEqual(listed.map((entry) => [entry.title, entry.screenshot]), [["Once", true]]);
});

test("a refresh keeps what was stored and removed while it was reading", async (t) => {
  const dir = await scratch();
  const store = fileStore({ dir });
  const removed = await store.store(report("Removed", at(1)), PNG);
  await store.store(report("Kept", at(2)), PNG);

  const scanReached = gate();
  const scanMayGo = gate();
  const read = fs.readFile;
  // Holds the scan after it has read the older report, so it goes on to report
  // one that is gone by then and to miss one that has arrived.
  t.mock.method(fs, "readFile", async (...args: Parameters<typeof read>) => {
    const data = await read(...args);
    if (String(args[0]).includes(removed.id)) {
      scanReached.open();
      await scanMayGo.opened;
    }
    return data;
  });
  syncBuiltinESMExports();
  try {
    const refreshing = store.refresh();
    await scanReached.opened;
    await store.store(report("Arrived", at(3)), PNG);
    await store.remove(removed.id);
    scanMayGo.open();
    assert.deepEqual((await refreshing).map((entry) => entry.title), ["Arrived", "Kept"]);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.deepEqual((await store.list()).map((entry) => entry.title), ["Arrived", "Kept"]);
});

test("the newest report is kept even when it is over the byte cap on its own", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxTotalBytes: 5_000 });
  await store.store(report("Small", at(1)));
  const { id } = await store.store(report("Larger than the cap", at(2)), pictureOf(10_000));
  assert.deepEqual((await store.list()).map((entry) => entry.id), [id]);
  assert.equal((await store.read(id, { screenshot: true }))?.screenshot?.length, 10_000);
});

test("reports stored at once stay inside the byte cap", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxTotalBytes: 25_000 });
  await Promise.all(
    Array.from({ length: 8 }, (_, i) => store.store(report(`Report ${i}`, at(i)), pictureOf(10_000))),
  );
  assert.ok((await bytesIn(dir)) <= 25_000);
  assert.equal((await store.list()).length, 2, "and no more was deleted than had to be");
});

test("maxTotalBytes of zero or Infinity keeps everything", async () => {
  for (const maxTotalBytes of [0, Infinity]) {
    const dir = await scratch();
    const store = fileStore({ dir, maxTotalBytes });
    for (let i = 1; i <= 5; i++) await store.store(report(`Report ${i}`, at(i)), pictureOf(10_000));
    assert.equal((await store.list()).length, 5);
  }
});

test("without the option the directory is capped at 500 MB", async (t) => {
  const dir = await scratch();
  const store = fileStore({ dir });
  await store.store(report("Old", at(1)), PNG);
  await store.store(report("New", at(2)), PNG);
  // Half a gigabyte is not something a test should write, so the filesystem is
  // asked to say that each picture weighs 260 MB when the directory is walked.
  const real = fs.stat;
  t.mock.method(fs, "stat", async (path: string) =>
    path.endsWith(".png") ? { size: 260_000_000 } : real(path),
  );
  syncBuiltinESMExports();
  try {
    await store.refresh();
    assert.equal(await store.prune(), 1);
    assert.deepEqual((await store.list()).map((entry) => entry.title), ["New"]);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

/**
 * Runs `body` with every stored picture claiming to weigh `bytes(id)` when the
 * directory is walked, and with the warnings collected rather than printed.
 */
async function withPictureSizes(
  t: TestContext,
  bytes: (id: string) => number,
  body: (warnings: string[]) => Promise<void>,
): Promise<void> {
  const warnings: string[] = [];
  const real = fs.stat;
  t.mock.method(console, "warn", (text: string) => void warnings.push(text));
  t.mock.method(fs, "stat", async (path: string) =>
    path.endsWith(".png") ? { size: bytes(path.slice(-40, -4)) } : real(path),
  );
  syncBuiltinESMExports();
  try {
    await body(warnings);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
}

/** A directory an earlier run left behind: `count` reports with a picture each. */
async function leftBehind(count: number): Promise<{ dir: string; ids: string[] }> {
  const dir = await scratch();
  const earlier = fileStore({ dir, maxTotalBytes: 0 });
  const ids: string[] = [];
  for (let i = 1; i <= count; i++) ids.push((await earlier.store(report(`Old ${i}`, at(i)), PNG)).id);
  return { dir, ids };
}

test("a directory already over the built-in byte limit keeps every report and warns once", async (t) => {
  const { dir } = await leftBehind(3);
  await withPictureSizes(t, () => 260_000_000, async (warnings) => {
    const store = fileStore({ dir });
    assert.equal(await store.prune(), 0);
    await store.store(report("New 1", at(4)), PNG);
    await store.refresh();
    await store.store(report("New 2", at(5)), PNG);
    assert.equal(await store.prune(), 0);
    assert.equal((await store.list()).length, 5);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /780 MB/);
    assert.match(warnings[0]!, /500 MB/);
    assert.match(warnings[0]!, /maxTotalBytes/);

    // A restart decides again from what is on the disk, so it needs no memory
    // of the run before it to leave the reports alone.
    const restarted = fileStore({ dir });
    await restarted.store(report("New 3", at(6)), PNG);
    assert.equal((await restarted.list()).length, 6);
    assert.equal(warnings.length, 2, "one warning per start");
  });
});

test("refresh as the first call also leaves a directory over the built-in limit alone", async (t) => {
  const { dir } = await leftBehind(3);
  await withPictureSizes(t, () => 260_000_000, async (warnings) => {
    const store = fileStore({ dir });
    await store.refresh();
    assert.equal(await store.prune(), 0);
    assert.equal(warnings.length, 1);
  });
});

test("the count limit still applies to a directory over the built-in byte limit", async (t) => {
  const { dir } = await leftBehind(4);
  await withPictureSizes(t, () => 260_000_000, async () => {
    const store = fileStore({ dir, maxReports: 3 });
    assert.equal(await store.prune(), 1);
    assert.deepEqual((await store.list()).map((entry) => entry.title), ["Old 4", "Old 3", "Old 2"]);
  });
});

test("an explicit maxTotalBytes applies to a directory that is already over it", async (t) => {
  const { dir } = await leftBehind(3);
  await withPictureSizes(t, () => 260_000_000, async (warnings) => {
    const store = fileStore({ dir, maxTotalBytes: 500_000_000 });
    await store.store(report("New", at(4)), PNG);
    assert.deepEqual((await store.list()).map((entry) => entry.title), ["New", "Old 3"]);
    assert.deepEqual(warnings, []);
  });
});

test("a directory that grows past the built-in byte limit loses its oldest reports", async (t) => {
  const { dir, ids } = await leftBehind(2);
  // Together just under the limit, so one more picture of 10 kB is over it.
  await withPictureSizes(t, (id) => (id === ids[0] ? 200_000_000 : 299_995_000), async (warnings) => {
    const store = fileStore({ dir });
    assert.equal(await store.prune(), 0, "below the limit nothing goes");
    await store.store(report("New", at(3)), pictureOf(10_000));
    assert.deepEqual((await store.list()).map((entry) => entry.title), ["New", "Old 2"]);
    assert.deepEqual(warnings, []);
  });
});

test("an id that is not a UUID never reaches a path", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });
  await store.store(report("Somewhere in the directory"));

  // The secret a traversal would be reaching for, one level up.
  const secret = join(dir, "..", `bugbottle-secret-${Date.now()}.json`);
  await writeFile(secret, JSON.stringify({ message: "not yours" }));
  dirs.push(secret);

  for (const id of [
    "../etc/passwd",
    "..\\..\\windows\\win.ini",
    "a/b",
    "%2e%2e%2fpasswd",
    "../bugbottle-secret",
    "",
    ".",
    "0123456789abcdef0123456789abcdef",
    "0123456789ab-cdef-0123-4567-89abcdef0123-extra",
    "ZZZZZZZZ-0000-0000-0000-000000000000",
  ]) {
    assert.equal(await store.read(id), null, `read refused ${id}`);
    assert.equal(await store.remove(id), false, `remove refused ${id}`);
  }

  // Nothing outside the directory was touched by any of that.
  assert.equal(
    JSON.parse(await readFile(secret, "utf8")).message,
    "not yours",
  );
  await rm(secret, { force: true });
});

test("a crash mid-write leaves debris that is never read as a report", async () => {
  const dir = await scratch();
  await mkdir(dir, { recursive: true });
  const store = fileStore({ dir });
  const good = await store.store(report("A whole report", at(1)));

  // What a process killed halfway through a write leaves behind: a temporary
  // file holding half a report. It is never a `.json`, so no listing sees it.
  const debris = join(dir, `${at(2).replace(/[:.]/g, "-")}-${good.id}.json.abc.tmp`);
  await writeFile(debris, '{"type":"bug","message":"half a rep');
  // And, for good measure, a truncated `.json` written by something that is
  // not this library at all: skipped rather than allowed to empty the list.
  await writeFile(
    join(dir, `${at(3).replace(/[:.]/g, "-")}-11111111-2222-3333-4444-555555555555.json`),
    '{"type":"bug","messag',
  );

  const next = fileStore({ dir });
  const listed = await next.list();
  assert.deepEqual(
    listed.map((entry: StoredReport) => entry.title),
    ["A whole report"],
  );
  assert.equal(await next.read("11111111-2222-3333-4444-555555555555"), null);
  assert.ok((await readdir(dir)).includes(debris.split(/[\\/]/).pop()!), "debris is left alone");
});

test("a report is renamed into place, so it is never on disk half-written", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });

  // A picture big enough that a plain `writeFile` would be several chunks — and
  // still inside `MAX_SCREENSHOT_BYTES`, or it would be dropped rather than
  // written. If the write went straight to the final name, a reader watching
  // the directory would catch it short. With a rename it is absent or whole.
  const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024 - PNG.length, 7)]);
  let watching = true;
  const seen: number[] = [];
  const watch = (async () => {
    while (watching) {
      for (const name of await readdir(dir).catch(() => [])) {
        if (!name.endsWith(".png")) continue;
        seen.push((await stat(join(dir, name)).catch(() => ({ size: -1 }) as never)).size);
      }
    }
  })();

  const { id } = await store.store(report("A large picture"), big);
  watching = false;
  await watch;

  for (const size of seen) {
    assert.ok(
      size === big.length || size === -1,
      `a ${size}-byte picture was visible under its final name`,
    );
  }
  assert.deepEqual(
    (await readdir(dir)).filter((name) => name.endsWith(".tmp")),
    [],
    "and no temporary file was left behind",
  );
  assert.equal((await store.read(id, { screenshot: true }))?.screenshot?.length, big.length);
});

test("a report can be stored into a directory that does not exist yet", async () => {
  const dir = join(await scratch(), "deeper", "still");
  const store = fileStore({ dir });
  assert.deepEqual(await store.list(), [], "an absent directory is an empty inbox");
  const { id } = await store.store(report("Written where dir said"));
  assert.ok((await readdir(dir)).some((name) => name.endsWith(`-${id}.json`)));
  assert.equal((await store.list()).length, 1);
});

test("the file name carries the arrival time, so names sort by age", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });
  const { id } = await store.store(report("Named by its time", "2026-09-08T10:11:12.345Z"));
  const names = await readdir(dir);
  assert.ok(
    names.includes(`2026-09-08T10-11-12-345Z-${id}.json`),
    `unexpected names: ${names.join(", ")}`,
  );
});

/* -------------------------------------------------------------------------- */
/* Two writes at once                                                          */
/* -------------------------------------------------------------------------- */

test("two reports stored at once are both listed", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });
  // Both calls find no index and both walk the directory. A walk that finished
  // second used to replace what the first had already remembered, so one of
  // the two reports was on disk and in no listing until the process restarted.
  const stored = await Promise.all([store.store(report("First")), store.store(report("Second"))]);
  const listed = await store.list();
  assert.equal(listed.length, 2, `only ${listed.map((entry) => entry.title).join(", ")}`);
  for (const { id } of stored) assert.ok(await store.read(id), `${id} is not readable`);
});

test("a report stored while the cap is deleting another is still listed", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxReports: 2 });
  await store.store(report("Oldest", "2026-09-08T10:00:00.000Z"));
  // The eviction the second write triggers must not throw away what the third
  // write is in the middle of remembering.
  await Promise.all([
    store.store(report("Middle", "2026-09-08T11:00:00.000Z")),
    store.store(report("Newest", "2026-09-08T12:00:00.000Z")),
  ]);
  const listed = await store.list();
  assert.equal(listed.length, 2);
  assert.deepEqual(
    listed.map((entry) => entry.title).sort(),
    ["Middle", "Newest"],
    "the cap kept the newest two",
  );
});

test("a report deleted from outside is dropped from the listing when it is read", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });
  const { id } = await store.store(report("Deleted by hand", "2026-09-08T10:00:00.000Z"));
  await store.store(report("Still here", "2026-09-08T11:00:00.000Z"));
  const entry = (await store.list()).find((other) => other.id === id);
  assert.ok(entry, "it was listed to begin with");

  // Somebody's `rm`, a backup restore, a volume remounted: this process is
  // assumed to be the only writer and sometimes it is not.
  await rm(join(dir, entry.file));

  assert.equal(await store.read(id), null, "there is nothing to read");
  assert.equal(
    (await store.list()).some((other) => other.id === id),
    false,
    "and the entry that read found nothing behind is gone from the listing",
  );
  assert.deepEqual(
    (await store.list()).map((other) => other.title),
    ["Still here"],
    "the rest of the index is untouched",
  );
});

test("refresh walks the directory again and picks up what changed underneath", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });
  await store.store(report("From this process", "2026-09-08T10:00:00.000Z"));
  assert.equal((await store.list()).length, 1);

  // A second process wrote one report and deleted the other. Neither is
  // something the index could know about.
  const outsider = {
    type: "bug",
    message: "From somewhere else",
    receivedAt: "2026-09-08T12:00:00.000Z",
  };
  await writeFile(
    join(dir, "2026-09-08T12-00-00-000Z-3f1b8c2e-0a4d-4c9e-9b1a-2f6d5e4c3b2a.json"),
    JSON.stringify(outsider),
  );
  assert.equal((await store.list()).length, 1, "the index knows nothing about it yet");

  const listed = await store.refresh();
  assert.deepEqual(
    listed.map((entry) => entry.title).sort(),
    ["From somewhere else", "From this process"],
  );
  assert.deepEqual(
    (await store.list()).map((entry) => entry.title).sort(),
    ["From somewhere else", "From this process"],
    "and the walk it did is the index from now on",
  );
});

test("an arrival time cannot walk out of the directory it names a file in", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });
  // `handleReport` sets `receivedAt` itself, but `store` is a function anybody
  // can call, and it is half of a file name.
  const { id } = await store.store(report("Escaping", "../../2026-09-08T10:00:00.000Z"));
  const names = await readdir(dir);
  assert.ok(
    names.some((name) => name.endsWith(`-${id}.json`)),
    `the report was written outside the directory: ${names.join(", ")}`,
  );
  assert.equal((await store.list()).length, 1);
});

/** An arrival time this many days ago, as a report carries it. */
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

for (const source of ["list", "read", "refresh"] as const) {
  test(`${source} entries are independent snapshots across writes, refresh and prune`, async () => {
    const dir = await scratch();
    const store = fileStore({ dir, maxReports: 2, maxAgeDays: 7 });
    const old = await store.store(report("Old", daysAgo(10)), PNG);
    const fresh = await store.store(report("Fresh", daysAgo(1)));
    const before = await store.list();
    const snapshots = source === "read"
      ? await Promise.all(before.map(async ({ id }) => (await store.read(id))!.entry))
      : await store[source]();

    for (const entry of snapshots) {
      entry.id = "11111111-2222-3333-4444-555555555555";
      entry.file = "changed.json";
      entry.receivedAt = entry.title === "Old" ? daysAgo(0) : daysAgo(20);
    }
    const mutatedSnapshots = snapshots.map((entry) => ({ ...entry }));
    assert.deepEqual(await store.list(), before);
    assert.ok(await store.read(old.id), "the original id and file remain readable");
    assert.ok(await store.read(fresh.id));
    assert.equal(await store.prune(), 1, "age uses the original arrival times");
    assert.equal(await store.read(old.id), null);
    assert.ok(await store.read(fresh.id));

    const retained = (await store.list())[0];
    assert.ok(retained);
    await store.refresh();
    retained.receivedAt = daysAgo(30);
    const newer = await store.store(report("Newer", daysAgo(0.5)));
    const newest = await store.store(report("Newest", daysAgo(0)));
    assert.equal(await store.read(fresh.id), null, "the cap evicts the original oldest");
    assert.equal(await store.prune(), 0);
    assert.deepEqual((await store.list()).map(({ id }) => id), [newest.id, newer.id]);
    assert.equal(await store.remove(newer.id), true);
    assert.equal(await store.remove(newest.id), true);
    assert.deepEqual(await store.refresh(), []);
    assert.deepEqual(snapshots, mutatedSnapshots, "later operations leave snapshots unchanged");
    assert.equal(snapshots.find(({ title }) => title === "Old")!.screenshot, true,
      "deletion does not edit earlier entries");
  });
}

test("mutating list entries cannot prevent removal of the original report", async () => {
  const dir = await scratch();
  const store = fileStore({ dir });
  const { id } = await store.store(report("Remove me"), PNG);
  const [entry] = await store.list();
  assert.ok(entry);
  entry.id = "11111111-2222-3333-4444-555555555555";
  entry.file = "changed.json";
  entry.receivedAt = daysAgo(30);
  assert.ok(await store.read(id));
  assert.equal(await store.remove(id), true);
  assert.deepEqual(await readdir(dir), []);
});

test("prune deletes what is older than maxAgeDays and keeps what is not", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxAgeDays: 7 });
  const old = await store.store(report("Eight days old", daysAgo(8)));
  // Either side of the boundary. The one stamped exactly seven days ago is a
  // few milliseconds over seven days by the time `prune` reads the clock,
  // which is the sense in which the limit is "older than".
  const boundary = await store.store(report("Seven days old", daysAgo(7)));
  const fresh = await store.store(report("An hour old", daysAgo(1 / 24)));

  assert.equal(await store.prune(), 2);
  assert.deepEqual(
    (await store.list()).map((entry) => entry.title),
    ["An hour old"],
  );
  assert.equal(await store.read(old.id), null);
  assert.equal(await store.read(boundary.id), null);
  assert.ok(await store.read(fresh.id));
  assert.equal(
    (await readdir(dir)).filter((name) => name.endsWith(".json")).length,
    1,
    "the files went with the entries",
  );
  assert.equal(await store.prune(), 0, "a second run finds nothing left to do");
});

test("prune deletes the picture with the report it ages out", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxAgeDays: 1 });
  const { id } = await store.store(report("With a picture", daysAgo(3)), PNG);
  assert.ok((await readdir(dir)).includes(`${id}.png`));

  assert.equal(await store.prune(), 1);
  assert.equal((await readdir(dir)).includes(`${id}.png`), false, "the picture went too");
});

test("without maxAgeDays prune deletes nothing the cap would not", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxReports: 0 });
  await store.store(report("Ancient", "2019-01-01T00:00:00.000Z"));
  assert.equal(await store.prune(), 0, "age is off, and so is the cap");
  assert.equal((await store.list()).length, 1);
});

test("prune applies the age limit and the cap together", async () => {
  const dir = await scratch();
  // Four reports: one well over the age limit, three inside it, and one more
  // than a cap of two allows. Both rules have to run for the right two to be
  // the ones left.
  const store = fileStore({ dir, maxReports: 2, maxAgeDays: 10 });
  await store.store(report("Ancient", daysAgo(40)));
  await store.store(report("Oldest inside the window", daysAgo(9)));
  await store.store(report("Middle", daysAgo(2)));
  await store.store(report("Newest", daysAgo(1)));
  // The cap runs on every write too, so by now it has already taken the two
  // oldest; what is asked of `prune` here is that it leaves the rest alone.
  assert.equal(await store.prune(), 0);
  assert.deepEqual(
    (await store.list()).map((entry) => entry.title),
    ["Newest", "Middle"],
    "the newest two, and neither of them over the age limit",
  );

  // Now the other order: a directory whose newest report is also too old.
  const second = await scratch();
  const aged = fileStore({ dir: second, maxReports: 2, maxAgeDays: 10 });
  await aged.store(report("Old one", daysAgo(30)));
  await aged.store(report("Old two", daysAgo(20)));
  await aged.store(report("Old three", daysAgo(15)));
  assert.equal(await aged.prune(), 2, "the cap took one on the way in, age takes both that are left");
  assert.deepEqual(await aged.list(), []);
});

test("prune deletes an old report an earlier run left behind", async () => {
  const dir = await scratch();
  // Nothing has been stored in this process, so there is no index yet: a
  // prune at start has to walk the directory before it can delete anything.
  await mkdir(dir, { recursive: true });
  const id = "3f1b8c2e-0a4d-4c9e-9b1a-2f6d5e4c3b2a";
  await writeFile(
    join(dir, `2019-01-01T00-00-00-000Z-${id}.json`),
    JSON.stringify({
      type: "bug",
      message: "From last year",
      receivedAt: "2019-01-01T00:00:00.000Z",
    }),
  );

  const store = fileStore({ dir, maxAgeDays: 30 });
  assert.equal(await store.prune(), 1);
  assert.deepEqual(await store.list(), []);
  assert.deepEqual(await readdir(dir), []);
});

test("prune never touches a file this store did not name", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxAgeDays: 1 });
  await store.store(report("Mine, and old", daysAgo(5)));

  // Everything else somebody might keep in the same directory: a note, an
  // export, a picture with no report beside it, half a file from a crash, and
  // a report whose name carries no id at all.
  const foreign: Record<string, string> = {
    "notes.txt": "the volume is shared with the backup script",
    "export-2026-09.json": JSON.stringify({ type: "bug", message: "Exported by hand" }),
    "0f0f0f0f-0a4d-4c9e-9b1a-2f6d5e4c3b2a.png": "not a picture of ours",
    "2019-01-01T00-00-00-000Z-9c8b7a6d-1e2f-4a3b-8c9d-0e1f2a3b4c5d.json.tmp": "half a report",
  };
  for (const [name, body] of Object.entries(foreign)) await writeFile(join(dir, name), body);

  assert.equal(await store.prune(), 1, "its own report, and only that");
  assert.deepEqual(
    (await readdir(dir)).sort(),
    Object.keys(foreign).sort(),
    "every foreign file is still there",
  );
});

test("a report stored while prune is deleting another is still listed", async () => {
  const dir = await scratch();
  const store = fileStore({ dir, maxAgeDays: 1 });
  await store.store(report("Old enough to go", daysAgo(4)));
  // The deletion and the write are interleaved on purpose: `prune` splices the
  // one index a `store` is holding across its own awaits, so neither may lose
  // what the other is in the middle of.
  const [deleted, stored] = await Promise.all([
    store.prune(),
    store.store(report("Arriving while it runs", daysAgo(0))),
  ]);
  assert.equal(deleted, 1);
  assert.deepEqual(
    (await store.list()).map((entry) => entry.title),
    ["Arriving while it runs"],
  );
  assert.ok(await store.read(stored.id), "the report stored during the prune is readable");
});


for (const code of ["EACCES", "EIO"]) {
  test(`${code} directory failures reject initial callers and preserve a refreshed index`, async (t) => {
    const dir = await scratch();
    const existing = fileStore({ dir });
    const { id } = await existing.store(report("Keep me"));
    const before = await existing.list();
    const failure = Object.assign(new Error("directory unavailable"), { code });
    const mocked = t.mock.method(fs, "readdir", async () => { throw failure; });
    syncBuiltinESMExports();
    try {
      for (const call of [
        () => fileStore({ dir }).list(),
        () => fileStore({ dir }).prune(),
        () => fileStore({ dir }).remove(id),
        () => fileStore({ dir }).store(report("Not written")),
        () => existing.refresh(),
      ]) await assert.rejects(call, (error) => error === failure);
      assert.deepEqual(await existing.list(), before);
    } finally {
      mocked.mock.restore();
      syncBuiltinESMExports();
    }
    assert.equal((await fileStore({ dir }).list()).length, 1);
  });
}

for (const caller of ["remove", "age", "cap", "store"] as const) {
  for (const extension of ["json", "png"]) {
    test(`${caller} retains a retryable report after failed ${extension} deletion`, async (t) => {
      const dir = await scratch();
      const seed = fileStore({ dir });
      const { id } = await seed.store(report("Old", daysAgo(5)), PNG);
      await seed.store(report("New"));
      const store = fileStore({ dir, maxReports: caller === "cap" || caller === "store" ? 1 : 0,
        maxAgeDays: caller === "age" ? 1 : 0 });
      await store.list();
      const failure = Object.assign(new Error("deletion refused"), { code: "EACCES" });
      const original = fs.rm;
      const mocked = t.mock.method(fs, "rm", async (...args: Parameters<typeof fs.rm>) => {
        const path = String(args[0]);
        if (path.endsWith(extension === "json" ? `-${id}.json` : `${id}.png`)) throw failure;
        return original(...args);
      });
      syncBuiltinESMExports();
      try {
        const action = caller === "remove" ? () => store.remove(id)
          : caller === "store" ? () => store.store(report("Newest")) : () => store.prune();
        await assert.rejects(action, (error) => error === failure);
        const entry = (await store.list()).find((entry) => entry.id === id);
        assert.ok(entry, "failed deletion remains discoverable");
        assert.equal(entry.screenshot, extension === "png");
        assert.ok(await store.read(id), "JSON remains readable");
        const restarted = fileStore({ dir });
        assert.equal((await restarted.list()).find((entry) => entry.id === id)?.screenshot,
          extension === "png", "disk and index agree after partial deletion");
      } finally {
        mocked.mock.restore();
        syncBuiltinESMExports();
      }
      if (caller === "remove") assert.equal(await store.remove(id), true);
      else assert.ok(await store.prune() >= 1);
      assert.equal((await store.list()).some((entry) => entry.id === id), false);
      assert.equal((await readdir(dir)).includes(`${id}.png`), false);
    });
  }
}
