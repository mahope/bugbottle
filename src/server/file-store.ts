/**
 * A directory of reports: the storage most small deployments want before they
 * want a database.
 *
 * One JSON file per report with the decoded picture beside it, an in-memory
 * index of the few strings a list shows, a ceiling on how many reports the
 * directory holds and how much they weigh and, when it is asked for, a limit
 * on how long they are kept. It is the `store` function `handleReport` takes,
 * plus the calls whoever builds a page over it needs: `list`, `read`, `remove`,
 * `prune`.
 *
 * This is the one module under `src/server/` that reaches for Node — `node:fs`,
 * `node:path`, `node:crypto`. It is re-exported from `bugbottle/server` like
 * everything else there, and nothing the validators reach imports it, so a
 * bundle that only wanted `normaliseConsole` still carries no filesystem: CI
 * greps the minified text for `node:fs` and `readFile` and fails if either
 * arrives.
 *
 * ```ts
 * import { fileStore, handleReport } from "bugbottle/server";
 *
 * const reports = fileStore({ dir: "./reports", maxReports: 2000 });
 *
 * export const POST = (req: Request) =>
 *   handleReport(req, { store: reports.store, rateLimit: { limit: 20, windowMs: 60_000 } });
 * ```
 */

import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

import {
  decodeScreenshotDataUrl,
  InvalidScreenshotError,
  MAX_SCREENSHOT_BYTES,
} from "../report-core.ts";
import type { ValidatedReport } from "./handle.ts";

/** How many reports the directory holds before the oldest are deleted. */
export const DEFAULT_MAX_REPORTS = 2000;

/** How many bytes of reports the directory holds before the oldest are deleted. */
const DEFAULT_MAX_TOTAL_BYTES = 500_000_000;

/** One day in milliseconds, because `maxAgeDays` is given in days. */
const DAY_MS = 86_400_000;

/** Arrival order, with a stable tie-breaker shared by writes and directory walks. */
function newestFirst(a: StoredReport, b: StoredReport): number {
  const arrivedA = Date.parse(a.receivedAt);
  const arrivedB = Date.parse(b.receivedAt);
  const age = (Number.isFinite(arrivedB) ? arrivedB : -Infinity)
    - (Number.isFinite(arrivedA) ? arrivedA : -Infinity);
  return age || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

/**
 * The shape `crypto.randomUUID()` writes, and the only thing that is ever
 * allowed to become part of a path.
 *
 * An id arrives from a URL — `/r/<id>` — which makes it attacker-controlled
 * text on its way to `join()`. Matching the shape before a path is built is
 * what stops `../../etc/passwd` and `a/b` from ever being one; there is no
 * normalising afterwards to get wrong, because nothing else is accepted.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The same shape at the end of a file name, which is where the id is kept. */
const UUID_IN_NAME =
  /-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/;

/** The eight bytes every PNG begins with. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** What the list of a directory knows about one report, without reading it. */
export type StoredReport = {
  /** The UUID the report was stored under, and the name of its picture. */
  id: string;
  /** The name of the JSON file, which begins with the arrival time. */
  file: string;
  /** The first line of the message. */
  title: string;
  /** The report type, as a string, because the file is not revalidated. */
  type: string;
  /** The page it came from. */
  url: string;
  /** The ISO timestamp the server accepted it at. */
  receivedAt: string;
  /** Whether a picture was stored beside it. */
  screenshot: boolean;
};

/** One report, read back off the disk. */
export type StoredReportFile = {
  /** An independent snapshot of the list entry. */
  entry: StoredReport;
  /**
   * The JSON that was written. It was a `ValidatedReport` when it was stored;
   * it is whatever is in the file now, which is the same thing unless somebody
   * has been editing the directory by hand.
   */
  report: ValidatedReport;
  /** The picture, when it was asked for and there is one. */
  screenshot?: Uint8Array;
};

export type FileStoreOptions = {
  /** Where the files go. Created on the first write, parents and all. */
  dir: string;
  /**
   * How many reports to keep. The oldest are deleted once the directory is
   * over it. Zero or `Infinity` switches this limit off and no other: the
   * reports still count towards `maxTotalBytes`, so keeping everything means
   * switching both off.
   */
  maxReports?: number;
  /**
   * How many bytes the reports may take up together, JSON and pictures both.
   * 500 MB by default. The oldest are deleted once the directory is over it;
   * the newest is always kept, even when it is over the limit on its own. Zero
   * or `Infinity` switches it off.
   *
   * The 500 MB is for a directory that is inside it when this store first
   * reads it. One that already holds more loses nothing for its size: the
   * store says so with one `console.warn` and applies no byte limit until it is
   * given one here. A number set here always applies.
   */
  maxTotalBytes?: number;
  /**
   * How long a report is kept, in days. Off by default, because how long you
   * may keep somebody's screenshot is a decision about your obligations rather
   * than one this library should make for you. Set it and `prune()` deletes
   * every report that arrived longer ago than this; nothing else applies it,
   * so a process that never calls `prune()` keeps whatever the cap leaves.
   */
  maxAgeDays?: number;
  /** Whether to write the picture at all. `false` keeps the JSON only. */
  screenshots?: boolean;
};

export type FileStore = {
  /** The directory, as it was given. */
  dir: string;
  /**
   * The `store` function `handleReport` takes. It accepts the decoded bytes
   * `handleReport` hands it, and a PNG data URL for a caller that has one.
   */
  store: (
    report: ValidatedReport,
    screenshot?: Uint8Array | string,
  ) => Promise<{ id: string }>;
  /** Every stored report, newest first, as independent entry snapshots. */
  list: () => Promise<StoredReport[]>;
  /** One report by id, or null when there is no such thing. */
  read: (
    id: string,
    options?: { screenshot?: boolean },
  ) => Promise<StoredReportFile | null>;
  /** Deletes a report and its picture. True when there was one. */
  remove: (id: string) => Promise<boolean>;
  /**
   * Applies retention, and answers with how many reports it deleted.
   *
   * Everything that arrived longer than `maxAgeDays` ago goes first, then
   * everything over `maxReports` or `maxTotalBytes`, JSON and picture
   * together. It is safe beside a `store` that is halfway through a write:
   * both work on the one index in place, and a report stored while this runs
   * is simply a report it did not consider.
   *
   * Nothing calls it on a schedule, because a library has no business owning a
   * timer. Call it when the process starts and on whatever interval suits the
   * directory; `examples/inbox` does it hourly.
   */
  prune: () => Promise<number>;
  /**
   * Walks the directory again and answers with independent entry snapshots.
   *
   * Nothing calls it on its own account: the index is kept up to date by every
   * write and delete, and this process is assumed to be the only writer. When
   * it is not — a backup restored underneath it, a volume remounted, a second
   * process with the same directory — this is how to say so. Reports written
   * by something else appear and reports it deleted go in the internal index.
   * Previously returned snapshots stay unchanged.
   */
  refresh: () => Promise<StoredReport[]>;
};

/**
 * A directory of reports, with an index built on the first call that needs it.
 *
 * Reading and parsing every file on every request is fine for the first
 * hundred reports and quietly quadratic after that, so the directory is walked
 * once and the few strings a list shows are kept. After that a write appends
 * and a delete removes; nothing re-reads the directory, because this process is
 * assumed to be the only thing that writes to it. Two processes over one
 * directory is a database, and this is not one.
 */
export function fileStore(options: FileStoreOptions): FileStore {
  const dir = options.dir;
  const maxReports = options.maxReports ?? DEFAULT_MAX_REPORTS;
  let maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const maxAgeDays = options.maxAgeDays ?? 0;
  const screenshots = options.screenshots ?? true;

  /**
   * `null` until the first walk. It is not a cache to be invalidated: dropping
   * an entry that is still on disk would hide a report, so every path that
   * touches the directory touches this in the same breath.
   */
  let index: StoredReport[] | null = null;

  /**
   * What each indexed report weighs on the disk, by id, and the sum of it.
   *
   * Kept beside the index rather than on its entries, because those are what
   * `list` hands out. The sum is carried along so that a write does not add up
   * the whole directory to find out whether it is over the ceiling.
   */
  let sizes = new Map<string, number>();
  let totalBytes = 0;

  function setSizes(next: Map<string, number>): void {
    sizes = next;
    totalBytes = 0;
    for (const bytes of next.values()) totalBytes += bytes;
  }

  /**
   * The walk in flight, so two calls that both find no index share one.
   *
   * Without it the second walk finishes last and its array becomes the index,
   * throwing away whatever the first one had already been handed and added to
   * — a report on disk that no listing mentions until the process restarts.
   * Once there is an index it is never replaced, only added to and taken from,
   * which is what lets a caller hold on to it across an `await`.
   */
  let walking: Promise<StoredReport[]> | null = null;

  function ensureIndex(): Promise<StoredReport[]> {
    if (index) return Promise.resolve(index);
    walking ??= walk().finally(() => void (walking = null));
    return walking;
  }

  async function walk(): Promise<StoredReport[]> {
    const found = await readDirectory();
    index = found.entries;
    setSizes(found.sizes);
    spareExisting();
    return index;
  }

  /**
   * Lifts the built-in byte limit when the directory is already over it.
   *
   * Those reports were stored before anybody had heard of the limit, and an
   * upgrade is not permission to delete them. It is decided once, from the
   * first walk, and nothing is written down for the next run, because a restart
   * comes to the same answer by looking.
   *
   * Looking cannot tell every case apart. A write lands before the cap deletes
   * for it, so a process that dies in between, or a delete that fails, can leave
   * a directory the limit did apply to just over it. The next start then lifts
   * the limit there as well. That errs towards keeping reports, and the warning
   * says so.
   */
  function spareExisting(): void {
    if (options.maxTotalBytes != null || totalBytes <= DEFAULT_MAX_TOTAL_BYTES) return;
    maxTotalBytes = Infinity;
    const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;
    console.warn(
      `bugbottle fileStore: ${dir} holds ${megabytes(totalBytes)} of reports (${totalBytes} bytes), ` +
        `over the built-in limit of ${megabytes(DEFAULT_MAX_TOTAL_BYTES)}. ` +
        "No report is deleted for its size, and the directory can keep growing. " +
        "Set maxTotalBytes (MAX_TOTAL_BYTES in examples/inbox) to the number of bytes to keep, " +
        "which deletes the oldest reports " +
        "over it, or to 0 for no byte limit.",
    );
  }

  /** Reports this process is writing right now, by id. */
  const writing = new Set<string>();

  /** One set per `refresh` under way: the ids that changed since it started. */
  const scans = new Set<Set<string>>();

  /** Tells every `refresh` under way that what it read about this id is stale. */
  function touch(id: string): void {
    for (const changed of scans) changed.add(id);
  }

  /** One pass over the directory, answering with what it found and touching nothing. */
  async function readDirectory(): Promise<{
    entries: StoredReport[];
    sizes: Map<string, number>;
  }> {
    const entries: StoredReport[] = [];
    const found = new Map<string, number>();
    let files: string[] = [];
    try {
      files = await readdir(dir);
    } catch (error) {
      // No directory yet is an empty inbox, not an error.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { entries, sizes: found };
      throw error;
    }
    const pictures = new Set(files.filter((name) => name.endsWith(".png")));
    for (const file of files.filter((name) => name.endsWith(".json"))) {
      const id = UUID_IN_NAME.exec(file)?.[1];
      if (!id) continue;
      try {
        const json = await readFile(join(dir, file));
        const report = JSON.parse(json.toString("utf8")) as ValidatedReport;
        const picture = pictures.has(`${id}.png`);
        entries.push(summarise(id, file, report, picture));
        found.set(id, json.length + (picture ? await sizeOf(join(dir, `${id}.png`)) : 0));
      } catch {
        // A file something else half-wrote is skipped rather than allowed to
        // empty the list. Our own writes cannot land here: see `writeAtomic`.
      }
    }
    return { entries: entries.sort(newestFirst), sizes: found };
  }

  /**
   * Whether the directory holds too many reports, or too many bytes of them.
   *
   * The byte ceiling never asks for the last report: one that is over it on
   * its own has just been answered with an id, and deleting it would leave the
   * reporter with a receipt for nothing.
   */
  function overCap(entries: StoredReport[]): boolean {
    const limits = (max: number) => Number.isFinite(max) && max > 0;
    if (limits(maxReports) && entries.length > maxReports) return true;
    return limits(maxTotalBytes) && totalBytes > maxTotalBytes && entries.length > 1;
  }

  /**
   * Deletes the oldest reports until the directory is back inside both ceilings.
   *
   * An inbox with no ceiling is a disk that fills: each report may carry four
   * megabytes of picture, so a fortnight of somebody's script is a full volume
   * and an endpoint that has stopped accepting anything. Oldest first, because
   * the newest report is the one somebody is about to read.
   */
  async function pruneToCap(): Promise<number> {
    if (!index) return 0;
    let deleted = 0;
    while (overCap(index)) {
      const oldest = index[index.length - 1];
      if (!oldest) break;
      await forget(oldest);
      deleted++;
    }
    return deleted;
  }

  /**
   * Deletes every report that arrived longer than `maxAgeDays` ago.
   *
   * The walk is over a copy of the index, because `forget` splices the live
   * array and a loop over that array would step past a neighbour every time it
   * deleted something. Each entry is checked for still being in the index
   * before it is deleted, so an entry a concurrent `store`, `remove` or second
   * `prune` already took is not deleted twice.
   *
   * An arrival time nothing can parse is left where it is: age is the only
   * thing that would justify deleting it, we do not know it, and the cap will
   * take the report eventually. A retention policy that deleted on a guess
   * would be worse than one that keeps a file too long.
   */
  async function pruneToAge(): Promise<number> {
    if (!index || !Number.isFinite(maxAgeDays) || maxAgeDays <= 0) return 0;
    const cutoff = Date.now() - maxAgeDays * DAY_MS;
    let deleted = 0;
    for (const entry of [...index]) {
      const arrived = Date.parse(entry.receivedAt);
      if (!Number.isFinite(arrived) || arrived > cutoff) continue;
      if (!index.includes(entry)) continue;
      await forget(entry);
      deleted++;
    }
    return deleted;
  }

  /**
   * Forgets one entry and deletes both of its files.
   *
   * The entry is spliced out rather than filtered into a new array: a `store`
   * that is between its write and the line that remembers it is holding this
   * array, and replacing it would leave that report remembered nowhere.
   */
  /**
   * Takes one entry out of the index, in place.
   *
   * Spliced rather than filtered into a new array, for the same reason
   * `forget` does it: a `store` between its write and the line that remembers
   * it is holding this array, and replacing it would leave that report
   * remembered nowhere.
   */
  function drop(id: string): void {
    touch(id);
    const at = index?.findIndex((other) => other.id === id) ?? -1;
    if (index && at !== -1) index.splice(at, 1);
    totalBytes -= sizes.get(id) ?? 0;
    sizes.delete(id);
  }

  /**
   * Whether an entry names files this store could have written.
   *
   * Deleting is the one thing here that cannot be taken back, and the index is
   * not built from our own writes alone: `refresh` walks a directory something
   * else may have written to, and an entry carries the name it found there. So
   * a name is checked against the shape this store writes — the id, a hyphen
   * before it and `.json` after it, and no path separator anywhere — before
   * anything is deleted. A directory that also holds notes, a backup or a
   * colleague's export keeps every one of them, whatever retention says.
   */
  function ownFile(entry: StoredReport): boolean {
    if (!UUID.test(entry.id)) return false;
    if (entry.file.includes("/") || entry.file.includes("\\")) return false;
    return UUID_IN_NAME.exec(entry.file)?.[1] === entry.id;
  }

  async function forget(entry: StoredReport): Promise<void> {
    if (!ownFile(entry)) {
      drop(entry.id);
      return;
    }
    // Keep the JSON discoverable until both deletions succeed. If only the
    // picture was deleted, a retry can finish from a report without a picture.
    await rm(join(dir, `${entry.id}.png`), { force: true });
    entry.screenshot = false;
    await rm(join(dir, entry.file), { force: true });
    drop(entry.id);
  }

  const store: FileStore["store"] = async (report, screenshot) => {
    const id = randomUUID();
    // Before the write, not after: the first report of a run is what triggers
    // the one walk of the directory, and a walk that ran afterwards would find
    // this report on disk and then be handed it a second time below.
    const entries = await ensureIndex();

    await mkdir(dir, { recursive: true });
    const receivedAt = String(report?.receivedAt ?? new Date().toISOString());
    const file = `${nameSafe(receivedAt)}-${id}.json`;
    const picture = screenshots ? pngBytes(screenshot) : undefined;

    const json = JSON.stringify(report, null, 2);
    let screenshotStored = false;
    // A `refresh` that overlaps this may find the JSON without its picture, or
    // neither. It leaves the id alone, and what is recorded here stands.
    writing.add(id);
    touch(id);
    try {
      await writeAtomic(join(dir, file), json);
      if (picture) {
        try {
          await writeAtomic(join(dir, `${id}.png`), picture);
          screenshotStored = true;
        } catch {
          // The JSON is already stored. Rejecting would invite a retry of the
          // message, so a picture failure leaves a report without a screenshot.
        }
      }
    } finally {
      writing.delete(id);
    }

    // `index` rather than the `entries` this call was handed: the two are the
    // same array unless the walk was replaced under us, and the index is the
    // one a listing reads.
    const current = index ?? entries;
    current.push(summarise(id, file, report, screenshotStored));
    current.sort(newestFirst);
    const bytes = Buffer.byteLength(json) + (picture && screenshotStored ? picture.length : 0);
    totalBytes += bytes;
    sizes.set(id, bytes);
    // The caps only: age is what `prune()` is for, and a write is not the
    // moment to walk every entry's timestamp.
    await pruneToCap();
    return { id };
  };

  return {
    dir,
    store,

    async list() {
      return (await ensureIndex()).map((entry) => ({ ...entry }));
    },

    async read(id, readOptions = {}) {
      if (!UUID.test(id)) return null;
      const entry = (await ensureIndex()).find((other) => other.id === id);
      if (!entry) return null;
      let report: ValidatedReport;
      try {
        report = JSON.parse(await readFile(join(dir, entry.file), "utf8")) as ValidatedReport;
      } catch {
        // The index says this report is here and the disk says it is not:
        // something outside this process deleted it, or the file was replaced
        // with something that no longer parses. Either way the listing is now
        // lying, and a link to a report that answers 404 for the rest of the
        // run is worse than a listing one entry shorter. The picture, if there
        // was one, is left where it is: a read does not delete files.
        drop(id);
        return null;
      }
      const found: StoredReportFile = { entry: { ...entry }, report };
      if (readOptions.screenshot && entry.screenshot) {
        try {
          found.screenshot = await readFile(join(dir, `${entry.id}.png`));
        } catch {
          // The JSON is the report. A missing picture is not a missing report.
        }
      }
      return found;
    },

    async prune() {
      // The index first: what a fresh process most wants to prune is what the
      // run before it left on the disk, and nothing has walked the directory
      // yet if this is the first call of the run.
      await ensureIndex();
      return (await pruneToAge()) + (await pruneToCap());
    },

    async refresh() {
      // The first walk of the run is a refresh already, and the one that
      // decides whether the built-in byte limit applies.
      const first = !index && !walking;
      const live = await ensureIndex();
      if (first) return live.map((entry) => ({ ...entry }));

      const changed = new Set(writing);
      scans.add(changed);
      let found: Awaited<ReturnType<typeof readDirectory>>;
      try {
        found = await readDirectory();
      } finally {
        scans.delete(changed);
      }
      // Whatever this process stored or deleted while the directory was being
      // read, it knows better than the scan does: keep its entry and its size,
      // or the absence of them.
      const fresh = found.entries.filter((entry) => !changed.has(entry.id));
      for (const id of changed) {
        found.sizes.delete(id);
        const entry = live.find((other) => other.id === id);
        if (!entry) continue;
        fresh.push(entry);
        found.sizes.set(id, sizes.get(id) ?? 0);
      }
      fresh.sort(newestFirst);
      // In place: the array is the index, and a `store` holding it across an
      // `await` must still be holding the live one when this returns.
      live.splice(0, live.length, ...fresh);
      setSizes(found.sizes);
      return live.map((entry) => ({ ...entry }));
    },

    async remove(id) {
      if (!UUID.test(id)) return false;
      const entry = (await ensureIndex()).find((other) => other.id === id);
      if (!entry) return false;
      await forget(entry);
      return true;
    },
  };
}

/**
 * The arrival time as the front half of a file name.
 *
 * `handleReport` writes `receivedAt` itself, so in the ordinary path this is an
 * ISO timestamp and the colons and dots are all that need replacing. But
 * `store` is a function anybody can call with a report from anywhere, and half
 * a file name is half a path: `../..` in this field would put the report
 * somewhere the directory does not reach and the listing never looks. Only the
 * characters a timestamp is made of survive, for the same reason the id is
 * matched against the UUID shape before it becomes a path.
 */
function nameSafe(receivedAt: string): string {
  const cleaned = receivedAt.replace(/[^0-9A-Za-z]/g, "-").slice(0, 40);
  return cleaned.replace(/^-+/, "") || "undated";
}

/** What a file weighs, or nothing when it went away while we were looking. */
async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

/** The strings a list shows, taken from a report once and then kept. */
function summarise(
  id: string,
  file: string,
  report: ValidatedReport | null | undefined,
  screenshot: boolean,
): StoredReport {
  return {
    id,
    file,
    title: String(report?.message ?? "").split(/\r?\n/)[0] ?? "",
    type: String(report?.type ?? ""),
    url: String(report?.context?.url ?? ""),
    receivedAt: String(report?.receivedAt ?? ""),
    screenshot,
  };
}

/**
 * Writes through a temporary name and renames it into place.
 *
 * `rename` within one directory is atomic on every filesystem this runs on, so
 * a reader either sees the whole file or does not see it at all. A plain
 * `writeFile` is not: a process killed halfway through four megabytes leaves a
 * truncated `.json` that parses as nothing and a truncated `.png` that renders
 * as half a screenshot, and both of them look like reports. What a crash can
 * leave behind here is a `.tmp` file, which no listing looks at.
 */
async function writeAtomic(path: string, data: string | Uint8Array): Promise<void> {
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

/**
 * The picture to write, or nothing.
 *
 * `handleReport` hands over bytes it has already decoded and signature-checked,
 * but `store` is a function anybody can call, so the check is made here as
 * well rather than assumed: what gets written under a `.png` name is a PNG. A
 * picture that fails it is dropped and the report is stored without it —
 * screenshots fail open throughout this library, because the message is the
 * valuable part and the reporter is not the one who broke the encoding.
 */
function pngBytes(screenshot: Uint8Array | string | undefined): Uint8Array | undefined {
  if (!screenshot || screenshot.length === 0) return undefined;
  if (typeof screenshot === "string") {
    try {
      return decodeScreenshotDataUrl(screenshot);
    } catch (error) {
      if (error instanceof InvalidScreenshotError) return undefined;
      throw error;
    }
  }
  if (screenshot.length > MAX_SCREENSHOT_BYTES) return undefined;
  if (screenshot.length < PNG_SIGNATURE.length) return undefined;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (screenshot[i] !== PNG_SIGNATURE[i]) return undefined;
  }
  return screenshot;
}
