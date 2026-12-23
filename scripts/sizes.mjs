/**
 * The size numbers in the README and the documentation, held to the build.
 *
 * A size written by hand is right on the day it is written. The README said
 * 1.5 kB for a bundle of 2.3 and two different numbers for the panel, and
 * nothing failed (#244). So every published size is listed below as a claim:
 * which file, the words around the number, and the bundle it is about. This
 * script bundles `dist/` once per entry, gzips the result, and fails when a
 * number is more than 0.1 kB off, or when a claim no longer finds its sentence.
 *
 *     npm run build
 *     npm run check:sizes             # part of `npm run check`
 *     npm run check:sizes -- --write  # puts the measured numbers in
 *
 * A kB here is 1024 bytes, as in the budgets. The margin is what a different
 * esbuild or gzip can move a bundle by; the budgets themselves are bytes, and
 * `.github/workflows/ci.yml` enforces those with its own pinned esbuild.
 *
 * The two landing pages are not here: `site/index.html` and
 * `site/da/index.html` carry their own table, written by hand.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

/** How far a published number may be from the measured one, in kB. */
export const MARGIN = 0.1;

const names = (from, list) => `export { ${list} } from "${from}";`;

/** What an application that imports this much and nothing else would bundle. */
const BROWSER = {
  // The first report in the documentation: the buffer, the builder, the send.
  hello:
    'import { initConsoleBuffer, buildReport, sendReport } from "bugbottle"; initConsoleBuffer(); ' +
    'sendReport("/api/feedback", buildReport({ type: "bug", message: "x" }));',
  react: names("bugbottle/react", "useBugReport"),
  ui: names("bugbottle/ui", "mountBugbottle"),
  annotate: names("bugbottle/annotate", "createAnnotator"),
  breadcrumbs: 'import { initBreadcrumbs } from "bugbottle/breadcrumbs"; initBreadcrumbs();',
  network: 'import { initNetwork } from "bugbottle/network"; initNetwork();',
  perf: 'import { initPerf } from "bugbottle/perf"; initPerf();',
  queue: names("bugbottle/queue", "createQueue"),
  queueIdb: names("bugbottle/queue-idb", "createIdbStorage"),
  triggers: names("bugbottle/triggers", "onShortcut, onUncaughtError"),
  shake: names("bugbottle/shake", "onShake, requestShakePermission"),
  // Two files: what the page loads, and what the first picture downloads.
  renderer: names("bugbottle/html-to-image", "htmlToImage"),
};

/** One entry per row of the reference's sinks table. */
const SINKS = {
  Resend: "sendReportEmail",
  SMTP: "smtpSink, sendReportSmtp",
  Webhook: "sendReportWebhook",
  Slack: "slackSink",
  Discord: "discordSink",
  Teams: "teamsSink",
  GitHub: "createGithubIssue",
  GitLab: "gitlabSink",
  Jira: "jiraSink",
  Linear: "createLinearIssue",
  Sentry: "sentrySink",
};

const claim = (file, pattern, size) => ({ file, pattern, size });
const N = "(\\d+[.,]\\d)";
/** Prose is wrapped, so a space in a claim is any run of white space. */
const prose = (text) => new RegExp(text.replace(/ /g, "\\s+").replace("#", N));

const REFERENCE = "docs/reference.md";

/** Every published size. The group in each pattern is the number. */
export const CLAIMS = [
  claim("README.md", prose("sending a report is about # kB"), "hello"),
  claim("README.md", prose("with the element picker # kB"), "react"),
  claim("README.md", prose("the panel # kB"), "ui"),
  claim("README.md", prose("which carries everything, is # kB"), "full"),
  claim("README.md", prose("the slim one # kB"), "slim"),
  claim("README.md", prose("about # kB gzipped, is downloaded"), "rendererLazy"),

  claim(REFERENCE, prose("sending a report is about # kB"), "hello"),
  claim(REFERENCE, prose("or Solid adapter, # kB"), "react"),
  claim(REFERENCE, prose("ready-made panel, # kB"), "ui"),
  claim(REFERENCE, prose("annotator # kB on top"), "annotate"),
  claim(REFERENCE, prose("breadcrumbs # kB;"), "breadcrumbs"),
  claim(REFERENCE, prose("the network log # kB;"), "network"),
  claim(REFERENCE, prose("storage snapshot # kB;"), "perf"),
  claim(REFERENCE, prose("the offline queue # kB;"), "queue"),
  claim(REFERENCE, prose("shake-to-report # kB;"), "shake"),
  claim(REFERENCE, prose("the everything script tag, # kB"), "full"),
  claim(REFERENCE, prose("and the slim one # kB"), "slim"),
  claim(REFERENCE, prose("two listeners, about # kB"), "triggers"),
  claim(REFERENCE, prose("is that gesture in # kB"), "shake"),
  claim(REFERENCE, prose("`bugbottle/queue` is about # kB"), "queue"),
  claim(REFERENCE, prose("and this is another # kB"), "queueIdb"),
  claim(REFERENCE, prose("call `open\\(\\)` yourself. About # kB"), "ui"),
  claim(REFERENCE, prose("the annotator included. About # kB"), "full"),
  claim(REFERENCE, prose("\\| `dist/bugbottle.js` \\| # kB"), "full"),
  claim(REFERENCE, prose("\\| `dist/bugbottle.slim.js` \\| # kB"), "slim"),
  claim(REFERENCE, prose("own entry point, about # kB"), "annotate"),
  claim(REFERENCE, prose("the library itself, about # kB"), "rendererLazy"),
  ...Object.keys(SINKS).map((sink) =>
    claim(REFERENCE, new RegExp(`^\\| ${sink} \\|.*\\| ${N} kB \\|$`, "m"), sink),
  ),

  claim("site/compare.md", prose("About # kB gzipped to record"), "hello"),
  claim("site/compare.md", prose("# kB for the React hook"), "react"),
  claim("site/compare.md", prose("# kB for the ready-made panel"), "ui"),
  claim("site/da/sammenlign.md", prose("Cirka # kB gzippet for at optage"), "hello"),
  claim("site/da/sammenlign.md", prose("# kB for React-hooket"), "react"),
  claim("site/da/sammenlign.md", prose("# kB for det færdige panel"), "ui"),
  claim("site/self-hosted.md", prose("\\[# kB gzipped\\]"), "ui"),
  claim("site/self-hosted.md", prose("sends a report about # kB"), "hello"),
  claim("site/support.md", prose("\\[about # kB gzipped\\]"), "ui"),
  claim("scripts/page-descriptions.mjs", prose("eight languages in about # kB"), "ui"),
];

/**
 * Checks `text` against the claims made about it. `sizes` is in bytes. Returns
 * the problems found, and the text with the measured numbers in their place.
 */
export function applySizes(text, claims, sizes) {
  const problems = [];
  for (const { file, pattern, size } of claims) {
    const found = new RegExp(pattern.source, `${pattern.flags}d`).exec(text);
    if (!found) {
      problems.push(`${file}: no sentence matches ${pattern} any more; move the claim with it`);
      continue;
    }
    const measured = sizes[size] / 1024;
    if (!Number.isFinite(measured)) throw new Error(`nothing was measured for "${size}"`);
    if (Math.abs(Number(found[1].replace(",", ".")) - measured) <= MARGIN) continue;
    const right = measured.toFixed(1).replace(".", found[1].includes(",") ? "," : ".");
    problems.push(`${file}: "${found[0].replace(/\s+/g, " ").slice(-80)}" should say ${right} kB`);
    const [from, to] = found.indices[1];
    text = text.slice(0, from) + right + text.slice(to);
  }
  return { text, problems };
}

/**
 * The `gzip` the budgets are measured with, rather than Node's zlib, which
 * reads the script tag about 150 bytes larger.
 */
const gzipped = (input) => execFileSync("gzip", ["-c"], { input }).length;

/** Gzipped bytes of every bundle a claim is about. */
async function measure() {
  const { build } = await import("esbuild");
  const bundle = async (contents, platform) => {
    const result = await build({
      stdin: { contents, resolveDir: root },
      outdir: "out",
      bundle: true,
      minify: true,
      splitting: true,
      write: false,
      format: "esm",
      platform,
      external: ["react"],
      logLevel: "error",
    });
    // The entry comes first; anything after it is loaded on demand.
    return result.outputFiles.map((file) => gzipped(file.contents));
  };

  const sizes = {
    full: gzipped(readFileSync(`${root}dist/bugbottle.js`)),
    slim: gzipped(readFileSync(`${root}dist/bugbottle.slim.js`)),
  };
  const jobs = [
    ...Object.entries(BROWSER).map(([name, code]) => [name, code, "browser"]),
    ...Object.entries(SINKS).map(([name, list]) => [name, names("bugbottle/server", list), "node"]),
  ];
  await Promise.all(
    jobs.map(async ([name, code, platform]) => {
      const [initial, ...later] = await bundle(code, platform);
      sizes[name] = initial;
      if (later.length > 0) sizes[`${name}Lazy`] = later.reduce((sum, bytes) => sum + bytes, 0);
    }),
  );
  return sizes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const write = process.argv.includes("--write");
  const sizes = await measure();
  for (const [name, bytes] of Object.entries(sizes)) console.log(`${name}: ${bytes} bytes gzipped`);

  const problems = [];
  for (const file of new Set(CLAIMS.map((c) => c.file))) {
    const before = readFileSync(root + file, "utf8");
    const { text, problems: found } = applySizes(before, CLAIMS.filter((c) => c.file === file), sizes);
    problems.push(...found);
    if (write && text !== before) writeFileSync(root + file, text);
  }
  for (const problem of problems) console.error(problem);
  if (problems.some((p) => !write || p.includes("move the claim"))) {
    console.error("\nPublished sizes and the build disagree. `npm run check:sizes -- --write` puts the numbers in.");
    process.exitCode = 1;
  } else console.log(`${CLAIMS.length} published sizes ${write ? "written" : "agree with the build"}`);
}
