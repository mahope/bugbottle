/**
 * The code in the README and in docs/reference.md is the code people paste,
 * and nothing in the build can tell a snippet that runs from a snippet that
 * 500s. This file pins the kinds of snippet that have actually been wrong.
 *
 * The first is `fileStore` (#33). It answers an *object* — `store`, `list`,
 * `read`, `remove`, `prune`, `refresh` — while `handleReport`'s `store` option
 * is a function it calls. Six snippets passed the object straight in, and a
 * reader who pasted one got a `TypeError` and a 500 with no report.
 *
 * The second is the README itself (#240): it is a quickstart, so it has to
 * stay one. Install, the panel, the script tag and the ways onward sit before
 * line 50, the file stays small because it ships in the package, and every
 * `bugbottle` import in it is a name the package still exports.
 *
 * The third is the opening of the reference, which is `/docs/install/`: it
 * names the whole round trip.
 *
 * The fourth is the receiving route (#243). People paste it as it stands, so
 * it is type-checked, run, and has to carry a rate limit.
 *
 * The fifth is the Pages Router's `_app.tsx` (#237), type-checked and run
 * against a stand-in for the router.
 *
 * It reads the repository rather than `dist/`, like `exports.test.ts`: the
 * documentation is changed in the same commit as the code it describes.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const readme = readFileSync(root + "README.md", "utf8");
const reference = readFileSync(root + "docs/reference.md", "utf8");
const selfHosted = readFileSync(root + "site/self-hosted.md", "utf8");

/** The fenced code blocks, the way a reader meets them: one page of code at a time. */
function fences(markdown: string): string[] {
  const blocks: string[] = [];
  let open: string | null = null;
  let body: string[] = [];
  for (const line of markdown.split("\n")) {
    const marker = /^\s*(```+|~~~+)/.exec(line);
    if (!marker) {
      if (open !== null) body.push(line);
      continue;
    }
    if (open === null) {
      open = marker[1]!;
      body = [];
      continue;
    }
    if (marker[1]![0] === open[0]) {
      blocks.push(body.join("\n"));
      open = null;
    }
  }
  return blocks;
}

/** The index just past the `)` that closes the call starting at `from`. */
function callEnd(fence: string, from: number): number {
  let depth = 0;
  for (let i = from; i < fence.length; i += 1) {
    if (fence[i] === "(") depth += 1;
    else if (fence[i] === ")") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return fence.length;
}

test("fileStore answers an object, so a store option is its .store", async () => {
  const { fileStore } = await import("../src/server/index.ts");
  /* No I/O: the directory is walked on the first call that needs it, not here,
     so a temporary path that does not exist is safe to construct against. */
  const store = fileStore({ dir: `${tmpdir()}/bugbottle-readme-test` });
  assert.notEqual(typeof store, "function", "if this changed, every snippet changed with it");
  assert.equal(typeof store.store, "function", "handleReport calls this one");
  assert.equal(typeof store.list, "function", "and the inbox reads through this one");
});

test("every snippet that stores a report reaches fileStore's .store", () => {
  /* The three names that take a `store`. A fence that only *reads* the
     directory — the retention example calls `prune()` and never hands the
     object anywhere — is not a fence that can be wrong this way. */
  const receivers = /\b(handleReport|expressHandler|fastifyHandler)\s*\(/;
  const wrong: string[] = [];
  for (const fence of [...fences(readme), ...fences(reference)]) {
    if (!fence.includes("fileStore(") || !receivers.test(fence)) continue;
    for (const match of fence.matchAll(/fileStore\(/g)) {
      /* Everything after the call: `.store` on the same expression, or a
         variable the rest of the block then reaches through (the shape
         "Storing it" uses, because it also calls list() and prune()). */
      const after = fence.slice(callEnd(fence, match.index!));
      if (!after.includes(".store")) {
        wrong.push(fence.split("\n").find((line) => line.includes("fileStore("))!.trim());
      }
    }
  }
  assert.deepEqual(
    wrong,
    [],
    "fileStore() answers an object; a store option is a function handleReport calls. " +
      "Write `.store` — a pasted object throws and the reader gets a 500 instead of a report.",
  );
});

/** Everything above the first `##` of the reference, which is /docs/install/. */
const intro = reference.slice(0, reference.indexOf("\n## "));

/** The snippets that put a public endpoint in front of a directory on the disk. */
const storingRoutes = [readme, reference, selfHosted]
  .flatMap(fences)
  .filter((fence) => fence.includes("fileStore(") && /\b(handleReport|\w+Handler)\(/.test(fence));

test("every snippet that receives reports onto the disk has a rate limit", () => {
  assert.ok(storingRoutes.length >= 9, `only ${storingRoutes.length} snippets were found`);
  assert.deepEqual(
    storingRoutes.filter((fence) => !/rateLimit: \{ limit: \d+, windowMs: [\d_]+ \}/.test(fence)),
    [],
  );
});

/**
 * What the compiler says about `snippets`, keyed by file name. They are compiled
 * where they would sit in this repository, without being written there, and
 * against the source: `dist/` is built after the tests have run.
 */
function typeErrors(snippets: Map<string, string>): string[] {
  const sources = new Map([...snippets].map(([name, code]) => [`${root}tests/${name}`, code]));
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types: ["node"],
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    paths: {
      bugbottle: [`${root}src/index.ts`],
      "bugbottle/server": [`${root}src/server/index.ts`],
      "bugbottle/ui": [`${root}src/ui/index.ts`],
    },
  };
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (name) => sources.has(name) || fileExists(name);
  host.readFile = (name) => sources.get(name) ?? readFile(name);
  host.getSourceFile = (name, target, ...rest) => {
    const code = sources.get(name);
    return code === undefined
      ? getSourceFile(name, target, ...rest)
      : ts.createSourceFile(name, code, target);
  };
  const program = ts.createProgram([...sources.keys()], options, host);
  return ts.getPreEmitDiagnostics(program).map((found) => {
    const message = ts.flattenDiagnosticMessageText(found.messageText, "\n");
    return `${message}\n${sources.get(found.file?.fileName ?? "") ?? found.file?.fileName}`;
  });
}

test("the receiving snippets that need nothing but bugbottle type-check", () => {
  const standalone = storingRoutes.filter((fence) =>
    [...fence.matchAll(/from "([^"]+)"/g)].every((match) => match[1] === "bugbottle/server"),
  );
  assert.ok(standalone.length >= 5, `only ${standalone.length} snippets were found`);

  assert.deepEqual(typeErrors(new Map(standalone.map((code, i) => [`snippet-${i}.ts`, code]))), []);
});

/** The Pages Router's `_app.tsx`, the one fence that listens for `routeChangeError`. */
const pagesApp = fences(reference).filter((fence) => fence.includes('"routeChangeError"'));

/* Next.js is not a dependency here. These are the parts of its types the snippet
   touches, as next@16.5.3 declares them. */
const NEXT_TYPES = `
declare module "next/app" {
  export type AppProps<P = any> = { Component: import("react").ComponentType<P>; pageProps: P };
}
declare module "next/router" {
  type Handler = (...evts: any[]) => void;
  const Router: { events: { on(type: string, handler: Handler): void; off(type: string, handler: Handler): void } };
  export default Router;
}`;

test("the Pages Router snippet type-checks", () => {
  assert.equal(pagesApp.length, 1);
  const check = (code: string) =>
    typeErrors(new Map([["snippet-app.tsx", code], ["snippet-next.d.ts", NEXT_TYPES]]));
  assert.deepEqual(check(pagesApp[0]!), []);
  assert.notDeepEqual(check(pagesApp[0]!.replace("panel.open(", "panel.show(")), [], "the check reads the panel's type");
});

test("the Pages Router snippet keeps a cancelled navigation out of the reports, and nothing else", async () => {
  const { sendReport } = await import("../src/index.ts");
  type Hook = NonNullable<import("../src/index.ts").SendOptions["beforeSend"]>;
  const opened: unknown[] = [];
  const stopped: string[] = [];
  const listeners = new Set<(error: Error) => void>();
  let beforeSend: Hook | undefined;
  let unmount = (): void => {};
  const modules: Record<string, unknown> = {
    react: { useEffect: (effect: () => () => void) => (unmount = effect()) },
    "react/jsx-runtime": { jsx: () => null },
    "next/router": {
      __esModule: true,
      default: {
        events: {
          on: (_: string, fn: (error: Error) => void) => listeners.add(fn),
          off: (_: string, fn: (error: Error) => void) => listeners.delete(fn),
        },
      },
    },
    bugbottle: { initConsoleBuffer: () => () => stopped.push("console") },
    "bugbottle/ui": {
      mountBugbottle: (options: { beforeSend: Hook }) => {
        beforeSend = options.beforeSend;
        return { open: (seed: unknown) => opened.push(seed), destroy: () => stopped.push("panel") };
      },
    },
  };
  const { outputText } = ts.transpileModule(pagesApp[0]!, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const exports: { default?: (props: object) => unknown } = {};
  new Function("require", "exports", outputText)((name: string) => modules[name], exports);
  exports.default!({ Component: () => null, pageProps: {} });

  const abort = 'Abort fetching component for route: "/orders"';
  const emit = (error: Error) => listeners.forEach((fn) => fn(error));
  emit(Object.assign(new Error("Route Cancelled"), { cancelled: true }));
  emit(Object.assign(new Error(abort), { cancelled: true }));
  assert.deepEqual(opened, [], "a cancelled navigation opens nothing");
  emit(new Error("boom"));
  assert.deepEqual(opened, [{ message: "boom" }]);

  const bodies: { message: string; console?: { message: string }[] }[] = [];
  const failures: unknown[] = [];
  const send = (message: string) => {
    const entry = (text: string) => ({ ts: "2026-01-01T00:00:00.000Z", level: "error" as const, message: text });
    const report = {
      type: "bug" as const,
      message,
      context: { url: "/", viewport: "1x1", userAgent: "test" },
      console: [
        entry(`Unhandled rejection: Error: ${abort}`),
        entry("Error: Route Cancelled"),
        entry(abort),
        entry("boom"),
        entry("Route Cancelled: recovery failed Error: boom"),
        entry(`Saving failed after ${abort}`),
      ],
    };
    return sendReport("/api/feedback", report, {
      beforeSend,
      onError: (failed) => void failures.push(failed),
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response("{}", { status: 201 });
      },
    });
  };
  for (const own of [abort, `Error: ${abort}`, "Route Cancelled", "Loading initial props cancelled", "Cancel rendering route"]) {
    assert.equal((await send(own)).dropped, true, own);
  }
  assert.deepEqual([bodies, failures], [[], []], "neither sent nor handed to onError, where a queue sits");

  await send(`I clicked twice and saw ${abort}`);
  assert.equal(bodies.length, 1, "a person's own words are sent");
  assert.deepEqual(
    bodies[0]!.console?.map((line) => line.message),
    ["boom", "Route Cancelled: recovery failed Error: boom", `Saving failed after ${abort}`],
    "an error that only mentions a cancellation stays in the report",
  );

  unmount();
  assert.equal(listeners.size, 0);
  assert.deepEqual(stopped, ["panel", "console"]);
});

for (const [where, markdown] of [
  ["the README", readme],
  ["the opening of the reference", intro],
] as const) {
  test(`the receiving route in ${where} stores twenty reports a minute and refuses the next`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "bugbottle-quickstart-"));
    try {
      const { resetRateLimits } = await import("../src/server/index.ts");
      resetRateLimits();
      const route = fences(markdown).find((fence) => fence.includes("fileStore("))!;
      const file = join(dir, "route.ts");
      const reports = join(dir, "reports");
      writeFileSync(
        file,
        route
          .replace('"bugbottle/server"', JSON.stringify(`${pathToFileURL(root)}src/server/index.ts`))
          .replace('"./reports"', JSON.stringify(reports)),
      );
      const { POST } = (await import(pathToFileURL(file).href)) as {
        POST: (request: Request) => Promise<Response>;
      };
      const statuses: number[] = [];
      for (let i = 0; i < 21; i++) {
        const body = JSON.stringify({ type: "bug", message: `Report ${i}`, context: { url: "/" } });
        const headers = { "Content-Type": "application/json" };
        const request = new Request("http://localhost/api", { method: "POST", headers, body });
        statuses.push((await POST(request)).status);
      }
      assert.deepEqual(statuses, [...Array<number>(20).fill(201), 429]);
      assert.equal(readdirSync(reports).length, 20, "the refused one is not on the disk");
      resetRateLimits();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("the README is a quickstart: everything a new reader needs is before line 50", () => {
  const top = readme.split("\n").slice(0, 49).join("\n");
  const places = [
    ["the install command", "npm i bugbottle"],
    ["the panel", "mountBugbottle({"],
    ["the script tag", "dist/bugbottle.js"],
    ["the documentation", "](https://bugbottle.dev/docs/)"],
    ["the WordPress plugin", "](https://github.com/mahope/bugbottle-wordpress)"],
    ["the GitHub Action", "](https://github.com/marketplace/actions/bugbottle-report-validator)"],
  ].map(([what, needle]) => {
    const at = top.indexOf(needle!);
    assert.notEqual(at, -1, `the first 49 lines are missing ${what}: ${needle}`);
    return at;
  });
  assert.ok(places[0]! < places[1]! && places[1]! < places[2]!, "install, then panel, then script tag");
});

test("the README stays under 40 kB, because every install downloads it", () => {
  const bytes = Buffer.byteLength(readme);
  assert.ok(bytes < 40_000, `README.md is ${bytes} bytes; move the detail to docs/reference.md`);
});

test("the opening of the reference carries a whole report, both halves of it", () => {
  for (const [what, needle] of [
    ["the browser half's import", 'from "bugbottle"'],
    ["the receiving half's import", 'from "bugbottle/server"'],
    ["the console buffer, or the report arrives empty", "initConsoleBuffer("],
    ["the builder", "buildReport("],
    ["the send", "sendReport("],
    ["the endpoint", "handleReport("],
    ["the store that makes it 201 rather than 202", "fileStore("],
  ] as const) {
    assert.ok(intro.includes(needle), `the opening is missing ${what}: ${needle}`);
  }
});

test("every bugbottle import in the README and the opening of the reference is a name the package still exports", async () => {
  const entries: Record<string, object> = {
    bugbottle: await import("../src/index.ts"),
    "bugbottle/server": await import("../src/server/index.ts"),
    "bugbottle/ui": await import("../src/ui/index.ts"),
    "bugbottle/html-to-image": await import("../src/html-to-image.ts"),
  };
  for (const fence of [...fences(readme), ...fences(intro)]) {
    for (const match of fence.matchAll(/import\s*\{([^}]*)\}\s*from\s*"(bugbottle[^"]*)"/g)) {
      const [, names, from] = match;
      const entry = entries[from!];
      assert.ok(entry, `${from} is imported in the opening; add it to the entries above`);
      for (const name of names!.split(",")) {
        const bare = name.trim().split(/\s+as\s+/)[0]!.trim();
        if (!bare || bare.startsWith("type ")) continue;
        assert.ok(
          bare in entry,
          `the opening imports ${bare} from ${from}, which no longer exports it — ` +
            `the first thing a reader pastes would not resolve`,
        );
      }
    }
  }
});

/**
 * GitHub serves both files from its own host, npm serves the README from
 * npmjs.com, and `scripts/build-docs.mjs` serves the reference from the docs
 * site. A link written `./LICENSE`, `examples/vue/README.md` or `/docs/svelte/`
 * is right for at most one of them and dead for the rest.
 */
test("no link in the README or the reference is relative", () => {
  const relative = [...(readme + reference).matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1]!)
    .filter((href) => !/^(https?:|mailto:|#)/.test(href));
  assert.deepEqual(
    [...new Set(relative)],
    [],
    "Write the whole address: https://bugbottle.dev/docs/… for a page and the " +
      "blob URL for a file in the repository.",
  );
});

test("the docs point back at npm", () => {
  const generator = readFileSync(root + "scripts/build-docs.mjs", "utf8");
  assert.ok(
    generator.includes('<a href="https://www.npmjs.com/package/bugbottle">'),
    "the docs footer must go on linking npm, which is how a reader who found the " +
      "reference gets to the package",
  );
});

/**
 * The version is pinned in fences a reader pastes rather than reads: the script
 * tag in the README, the GitHub install and the jsDelivr import in the
 * reference. A release moves them all with one string replacement in
 * `scripts/release.mjs`, so the only way they can disagree is a hand edit — and
 * then an address 404s while the page still looks right. `npm run release` is the supported way to
 * bump, and this is what says so out loud.
 */
test("every pinned install snippet names the version this build is", () => {
  const { version } = JSON.parse(readFileSync(root + "package.json", "utf8")) as { version: string };
  const pins = new Set(
    [...(readme + intro).matchAll(/(?:github:mahope\/bugbottle#|bugbottle@)v?(\d[\d.]+)/g)].map(
      (m) => m[1]!,
    ),
  );
  assert.deepEqual(
    [...pins],
    [version],
    `the snippets pin ${[...pins].join(" and ")} but package.json is ${version}. ` +
      "A pasted snippet that names a tag that does not exist is a 404 with no " +
      "explanation; scripts/release.mjs moves every pin at once, and this fails " +
      "if one was edited by hand.",
  );
});

/**
 * The one thing in the reference a reader can *run* pointed at a directory the
 * tarball does not contain. `examples/vanilla-js` and `examples/inbox` are in
 * the repository and not in the package, and `npm pack` ships `dist/` and
 * nothing else, so the reader who arrived from npmjs.com — which is the only
 * channel that measurably finds this package, its description ranking first
 * for its own phrase — read `cd examples/vanilla-js` and had no such
 * directory. The three commands are correct for a clone and were verified as
 * such; what was missing is the sentence that says which reader they are for.
 *
 * So the two ways to see a report point at each other: the example names the
 * two files in the reader's own app, and the opening names the example. The
 * anchors are read out of the headings rather than written here, because a
 * renamed heading would otherwise leave a dead link that still looks right on
 * all three readers — the docs site, GitHub and npm all render these anchors
 * from the same text, and none of them 404s a link they cannot check.
 */
test("the two ways to see a report find each other, and the example says it is not in the tarball", () => {
  const slug = (heading: string): string =>
    heading
      .toLowerCase()
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-");

  const exampleSection = reference.slice(reference.indexOf("## A working example"));
  const opening = reference.slice(0, reference.indexOf("## Recording console errors"));
  const exampleSlug = slug(
    /^## (.+)$/m.exec(reference.slice(reference.indexOf("## A working example")))![1]!,
  );
  const firstReportSlug = slug(
    /^### (.+)$/m.exec(opening.slice(opening.indexOf("### A first report")))![1]!,
  );

  assert.match(
    exampleSection.slice(0, 900),
    new RegExp(`\\(#${firstReportSlug}\\)`),
    `the example section must link #${firstReportSlug}, the two-file round trip a ` +
      "reader with only the installed package can actually follow. It is the " +
      "only runnable proof in the reference and it is 8 000 lines further down.",
  );
  assert.match(
    opening,
    new RegExp(`\\(#${exampleSlug}\\)`),
    `the opening must link #${exampleSlug}, or a reader who arrived to be ` +
      "convinced is never told that the repository has something they can run.",
  );

  const { files } = JSON.parse(readFileSync(root + "package.json", "utf8")) as { files: string[] };
  assert.deepEqual(
    files,
    ["dist"],
    "the paragraph that says the examples are not in the tarball is only true " +
      `while files is ["dist"]; it now is ${JSON.stringify(files)}. Either the ` +
      "sentence is wrong or the package grew — do not change one without the other.",
  );
});
