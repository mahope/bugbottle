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
import type { ValidatedReport } from "./handle.ts";
/** How many reports the directory holds before the oldest are deleted. */
export declare const DEFAULT_MAX_REPORTS = 2000;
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
    store: (report: ValidatedReport, screenshot?: Uint8Array | string) => Promise<{
        id: string;
    }>;
    /** Every stored report, newest first, as independent entry snapshots. */
    list: () => Promise<StoredReport[]>;
    /** One report by id, or null when there is no such thing. */
    read: (id: string, options?: {
        screenshot?: boolean;
    }) => Promise<StoredReportFile | null>;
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
export declare function fileStore(options: FileStoreOptions): FileStore;
//# sourceMappingURL=file-store.d.ts.map