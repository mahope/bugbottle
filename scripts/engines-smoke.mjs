/**
 * The packed panel in Firefox and WebKit. Run after `npm run build`:
 *
 *     npm run smoke:engines            both engines
 *     npm run smoke:engines -- webkit  one of them
 *
 * Playwright's WebKit is the engine Safari is built on, not Safari itself and
 * not an iPhone: a pass here is engine coverage, and says nothing about iOS.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import * as playwright from "playwright-core";
import { packedFilename } from "./npm-pack.mjs";

const ENGINES = ["firefox", "webkit"];
const STORAGES = ["localStorage", "IndexedDB"];
const STEP_MS = 10_000;
const ENGINE_MS = 60_000;
const CLOSE_MS = 10_000;

const root = fileURLToPath(new URL("../", import.meta.url));
const asked = process.argv.slice(2);
for (const name of asked) assert.ok(ENGINES.includes(name), `Unknown engine ${name}: choose ${ENGINES.join(" or ")}`);

function within(ms, what, promise) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took more than ${ms / 1000} seconds`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

const listen = (server, port = 0) => new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(port, "127.0.0.1", () => {
    server.off("error", reject);
    resolve(server.address().port);
  });
});
async function stop(server) {
  if (!server.listening) return;
  const closed = new Promise((resolve) => server.close(resolve));
  server.closeAllConnections();
  await closed;
}

/** Installs only the npm artefact, outside the checkout, and bundles a page from it. */
async function packedConsumer(dir) {
  const npm = (args, cwd) => execFileSync("npm", args, {
    cwd, encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "inherit"],
  });
  const tarball = packedFilename(npm(["pack", "--ignore-scripts", "--json", "--pack-destination", dir], root));
  npm(["install", "--offline", "--ignore-scripts", "--legacy-peer-deps", "--no-audit", "--no-fund",
    "--package-lock=false", "--prefix", dir, join(dir, tarball)], dir);
  await writeFile(join(dir, "main.js"), `import { mountBugbottle } from "bugbottle/ui";
import { createQueue } from "bugbottle/queue";
import { createIdbStorage } from "bugbottle/queue-idb";
import { en } from "bugbottle/locales";
const params = new URL(location.href).searchParams;
const endpoint = params.get("endpoint");
window.refusals = 0;
const queue = createQueue({
  endpoint,
  fetch: (...args) => fetch(...args).catch((error) => { window.refusals += 1; throw error; }),
  ...(params.get("storage") === "IndexedDB" ? { storage: createIdbStorage() } : {}),
});
mountBugbottle({ endpoint, queue, locale: en });
window.ready = true;`);
  const bundle = await build({
    entryPoints: [join(dir, "main.js")], bundle: true, write: false, format: "esm", platform: "browser",
  });
  const { handleReport } = await import(
    pathToFileURL(createRequire(join(dir, "main.js")).resolve("bugbottle/server")));
  return { script: bundle.outputFiles[0].text, handleReport };
}

async function checkEngine(name, { script, handleReport }) {
  /** Every POST that reached the receiver, whatever became of it. */
  const received = [];
  const problems = [];
  let phase = "start servers";
  let browser;
  const pages = createServer((req, res) => {
    if (req.url === "/main.js") res.writeHead(200, { "Content-Type": "text/javascript" }).end(script);
    else if (req.url.startsWith("/?")) {
      res.writeHead(200, { "Content-Type": "text/html" }).end(`<!doctype html><html lang="en"><meta charset="utf-8">
<title>Engine smoke</title><button id="before">Before</button>
<script type="module" src="/main.js"></script></html>`);
    } else res.writeHead(404).end();
  });
  // An origin of its own, so it can be gone while the page can still be loaded.
  const receiver = createServer(async (req, res) => {
    try {
      const response = await handleReport(new Request(`http://${req.headers.host}${req.url}`, {
        method: req.method, headers: req.headers,
        ...(req.method === "POST" ? { body: req, duplex: "half" } : {}),
      }), {
        cors: true,
        store: (report) => {
          received.push(report.message);
          return { id: `report-${received.length}` };
        },
      });
      res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
    } catch (error) {
      problems.push(`receiver: ${error.message}`);
      res.writeHead(500).end();
    }
  });

  async function run() {
    const port = await listen(receiver);
    const url = `http://127.0.0.1:${await listen(pages)}/?endpoint=${encodeURIComponent(`http://127.0.0.1:${port}/reports`)}`;

    phase = "launch";
    browser = await playwright[name].launch({ timeout: 20_000 });
    for (const storage of STORAGES) await round(storage, url, port);
  }

  /**
   * The whole visit with one storage, in a context of its own. Playwright's
   * Firefox fails a request at once the first time a context is offline and
   * leaves it hanging every time after that, whatever the page is.
   */
  async function round(storage, url, port) {
    received.length = 0;
    const context = await browser.newContext();
    context.setDefaultTimeout(STEP_MS);
    const page = await context.newPage();
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    const panel = page.locator(".panel");
    const trigger = page.locator(".trigger");
    const confirmation = page.locator(".thanks p");
    /** The class or tag of what has focus, and whether it is in the open panel. */
    const focus = () => page.evaluate(() => {
      const outer = document.activeElement;
      const inner = outer?.shadowRoot?.activeElement;
      return {
        at: inner ? inner.className || inner.localName : `page:${outer?.id || outer?.localName}`,
        inside: !!inner?.closest(".panel"),
      };
    });
    /** The reports stored on disk, read past the library in either storage. */
    const stored = () => page.evaluate(async (kind) => {
      const key = "bugbottle:queue";
      const items = kind === "localStorage"
        ? JSON.parse(localStorage.getItem(key) ?? "[]")
        : await new Promise((resolve, reject) => {
          const opening = indexedDB.open("bugbottle");
          // No database is an empty queue, and reading must not create one.
          opening.onupgradeneeded = () => { resolve([]); opening.transaction.abort(); };
          opening.onerror = () => reject(opening.error);
          opening.onsuccess = () => {
            const db = opening.result;
            const reading = db.transaction("queue").objectStore("queue").get(key);
            reading.onsuccess = () => { db.close(); resolve(reading.result ?? []); };
            reading.onerror = () => { db.close(); reject(reading.error); };
          };
        });
      return items.map((item) => ({ message: item.body.message, claimedAt: item.claimedAt }));
    }, storage);
    const queued = async () => (await stored()).map((item) => item.message);
    const until = async (what, read) => {
      const end = Date.now() + STEP_MS;
      while (!(await read())) {
        assert.ok(Date.now() < end, what);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    /** Playwright's WebKit cuts the network without telling the page, so there
     *  the event is ours and only the queue's answer to it is WebKit's. */
    const goOnline = async () => {
      await context.setOffline(false);
      if (name === "webkit") await page.evaluate(() => void window.dispatchEvent(new Event("online")));
    };
    /**
     * Runs `act`, which makes the queue try the receiver that is gone, and waits
     * for the attempt to give the report back. A page left in the middle of one
     * leaves its claim behind, and the next page respects that for 30 seconds.
     */
    const refused = async (act) => {
      await page.evaluate(() => { window.refusals = 0; });
      await act();
      await page.waitForFunction(() => window.refusals > 0);
      await until("a refused delivery must release the report",
        async () => (await stored()).every((item) => item.claimedAt === 0));
    };
    const load = async () => {
      await page.goto(`${url}&storage=${storage}`, { timeout: STEP_MS });
      await page.waitForFunction(() => window.ready);
    };

    phase = `${storage}, keyboard focus`;
    await load();
    await trigger.focus();
    await page.keyboard.press("Enter");
    await panel.waitFor();
    assert.deepEqual(await focus(), { at: "textarea", inside: true });
    for (const key of ["Tab", "Shift+Tab"]) {
      const visited = [];
      do {
        await page.keyboard.press(key);
        const now = await focus();
        assert.ok(now.inside, `${key} left the open panel for ${now.at}`);
        visited.push(now.at);
      } while (visited.at(-1) !== "textarea" && visited.length < 20);
      assert.deepEqual([...visited].sort(), ["close", "pick", "send", "textarea", "type"],
        `${key} must reach every control once and come round`);
    }
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    assert.equal((await focus()).at, "trigger", "Escape must hand focus back to the button");
    // WebKit does not focus a button that is clicked, so the panel cannot count
    // on finding the trigger focused when it opens.
    await page.evaluate(() => document.activeElement.shadowRoot?.activeElement?.blur());
    await trigger.click();
    await panel.waitFor();
    await page.locator(".close").click();
    await panel.waitFor({ state: "hidden" });
    assert.equal((await focus()).at, "trigger", "the close button must hand focus back to the button");
    console.log(`${name}, ${storage}: focus stays in the open panel and returns to the button`);

    phase = `${storage}, send`;
    await page.keyboard.press("Enter");
    await panel.waitFor();
    await page.keyboard.type("Synthetic report");
    await page.locator(".form .send").press("Enter");
    await confirmation.filter({ hasText: "report-1" }).waitFor();
    assert.deepEqual(received, ["Synthetic report"]);
    assert.deepEqual(await queued(), []);
    await page.keyboard.press("Enter");
    await panel.waitFor({ state: "hidden" });
    assert.equal((await focus()).at, "trigger", "closing the confirmation must hand focus back");
    console.log(`${name}, ${storage}: a report typed in the panel reaches the receiver and is confirmed`);

    phase = `${storage}, queue without a network`;
    await context.setOffline(true);
    await stop(receiver);
    await page.keyboard.press("Enter");
    await panel.waitFor();
    await page.keyboard.type("Synthetic offline report");
    await page.locator(".form .send").press("Enter");
    await confirmation.filter({ hasText: "Saved" }).waitFor();
    // The panel does not wait for the disk, and IndexedDB answers later.
    await until("the report must be stored", async () => (await queued()).length > 0);
    assert.deepEqual(await queued(), ["Synthetic offline report"]);

    phase = `${storage}, reload`;
    // Reaching the page's own server needs the browser online again; the
    // receiver is still gone, so nothing can be delivered yet.
    await refused(goOnline);
    await refused(load);
    assert.deepEqual(await queued(), ["Synthetic offline report"], "the report must survive the reload");
    await context.setOffline(true);
    assert.equal(received.length, 1);

    phase = `${storage}, back online`;
    await listen(receiver, port);
    await goOnline();
    await until("the queued report must be delivered", () => received.length > 1);
    await until("the queue must be empty", async () => (await queued()).length === 0);
    // Another load flushes again: a report still stored anywhere would go now.
    await load();
    await page.waitForTimeout(500);
    assert.deepEqual(received, ["Synthetic report", "Synthetic offline report"], "delivered exactly once");
    assert.deepEqual(await queued(), []);
    assert.deepEqual(problems, []);
    console.log(`${name}, ${storage}: an offline report survives a reload and is delivered once`);
    await context.close();
  }

  try {
    await within(ENGINE_MS, name, run());
  } catch (error) {
    throw new Error([`${name}, ${phase}: ${error.message}`, ...problems].join("\n"), { cause: error });
  } finally {
    try {
      if (browser) {
        await within(CLOSE_MS, `closing ${name}`, browser.close());
        assert.equal(browser.isConnected(), false);
      }
    } finally {
      await Promise.all([stop(pages), stop(receiver)]);
    }
  }
}

const dir = await mkdtemp(join(tmpdir(), "bugbottle-engines-"));
let failed = false;
try {
  const consumer = await packedConsumer(dir);
  const results = await Promise.allSettled(
    (asked.length ? asked : ENGINES).map((name) => checkEngine(name, consumer)));
  for (const { reason } of results.filter((result) => result.status === "rejected")) {
    failed = true;
    console.error(reason);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
// Playwright kills any browser it still has when the process exits, so a launch
// or a close that never answered cannot outlive this line.
process.exit(failed ? 1 : 0);
