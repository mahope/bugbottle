# Contributing

Thanks for looking. bugbottle is small on purpose, and the bar for adding to it
is "does this make a report more useful without making the library bigger for
people who do not need it".

## Setting up

```bash
git clone https://github.com/mahope/bugbottle.git
cd bugbottle
npm ci
npm run check   # typecheck, test, build, build:docs, check:dist
```

The site-image history tests build their own dated Git repositories, so the
same assertions run in ordinary clones, shallow clones and linked worktrees.

Node 22 or newer is needed to run the tests (they run the TypeScript source
directly with `--experimental-strip-types`). Consumers of the package only
need Node 18.

The reusable `min-node-smoke.yml` workflow takes the dist CI built on Node 22,
then packs and installs the tarball in a temporary consumer outside the checkout on Node 18.
It installs no peers or development dependencies and runs emitted JavaScript
through every dependency-free public entry (including the type-only Svelte
adapter), resolves both JSON contracts, and checks `handleReport` rejection,
validation and storage. React, Vue, Solid and html-to-image need application
peers and are outside this runtime smoke; browser behaviour still needs the
browser audits. Both CI and the release workflow require this job before
publishing. To reproduce: `npm run build` on Node 22+, then
`node scripts/smoke-packed.mjs` on Node 18. No TypeScript loader is used there.

## Packed Express and Fastify consumer

On Node 22 or 24, run exactly:

```bash
npm ci --ignore-scripts
npm run build
npm run smoke:frameworks
```

`scripts/smoke-frameworks.mjs` packs the build and installs only that tarball
in a temporary consumer outside the checkout, with optional peers and scripts
disabled. It links the lockfile-installed development frameworks into that
consumer; bugbottle is imported through its published exports, without source
or a TypeScript loader. Express **5.2.1** and Fastify **5.12.6** are pinned dev
dependencies, never runtime dependencies. CI runs this on Node 22 and 24.

The fixture starts real servers on ephemeral `127.0.0.1` ports. Each request
has a three-second deadline; child commands have a two-minute deadline.
Listeners close in `finally`, reports are removed in `finally`, and the parent
removes the entire consumer (including report storage) even if the child fails.
It checks normalised UTF-8 messages on disk, exactly one write per accepted
request, signed whitespace, replay refusal, parsed-object signature refusal
and its once-per-handler diagnostic, malformed JSON, exact 512-byte parser
boundaries, receiver limits, and OPTIONS/CORS.

Parser ownership matters: Express `express.json({ limit })` and Fastify's
default JSON parser reject malformed JSON and oversized bodies **before** the
adapter runs. The Express fixture's error middleware exposes body-parser's
`error.type`; Fastify keeps its native error codes. These framework errors do
not acquire bugbottle's CORS headers. Raw routes use
`express.raw({ type: "application/json", limit })` or Fastify's
`addContentTypeParser("application/json", { parseAs: "string" }, ...)`.
There, bugbottle owns malformed-JSON and receiver-limit errors and adds its
CORS headers. OPTIONS must be routed to the adapter explicitly and a browser
preflight carries no JSON content type or body.

Express and Fastify are development dependencies, pinned to the versions the
documentation names. Neither they nor what they bring along run an install
script. Look at the advisories and release dates again when you move a pin.

## React compatibility

The separate `Packed React 18 and 19 StrictMode consumers` CI job runs
`npm run build && npm run smoke:react` on Node 22+. It installs the tarball
outside the checkout with React/React DOM **18.3.1** and **19.3.0**, each with
matching React types (18.3.12 and 19.3.0). Locked fixture dependencies are
installed with scripts disabled. A mounted happy-dom form runs React's
development StrictMode effect replay, input and submission, pending-delivery
unmount and remount; delivery is a local fake, with no external endpoint.
A strict TypeScript consumer also compiles against each installed package.
See [the fixture dependency audit](docs/react-consumer-audit.md).

The runtime peer requirement remains `react >=18`; React DOM belongs to the
consumer application. These two pinned versions are compatibility checkpoints,
not a claim that every React release, renderer or browser has been tested.
Repository development uses React/React DOM 19.3.0 and Node 22+, while the
dependency-free runtime's Node 18 minimum is checked separately above.
React 19's root error handlers are a React 19 API, not a React 18 capability.

For the local Workers integration, run `npm run build` then
`npm run smoke:workers` on Node 22+. It installs a locally packed tarball in an
isolated consumer, bundles the public server export, and starts and stops
`workerd` without Node compatibility or Cloudflare credentials. It checks
storage, malformed JSON, origin authorization and native WebCrypto signatures.
The [example](examples/workers/) documents the portable import boundary.
`workerd` is a pinned development dependency. Its install script can download a
missing binary, so install with `npm ci --ignore-scripts`, as CI does; the binary
for your platform comes as an optional package.

## Release gate and recovery

The release script pushes `main` and the version tag together with
`git push --atomic origin main vX.Y.Z`. A rejected ref or a remote without
atomic-push support fails the release without updating either remote ref.
There is no non-atomic fallback. The local release commit and tag remain for
inspection and recovery; the script does not print `Released` after failure.

After a failed push, fetch and inspect `origin/main` and the remote tag with
`git ls-remote origin refs/heads/main refs/tags/vX.Y.Z` before retrying. For a
transient failure with unchanged refs, retry the same atomic push above;
do not rerun the version-bumping script. If `main` advanced, keep the original
local commit/tag as recovery state, create a fresh checkout from `origin/main`,
reapply the intended changes, and prepare a new version with the release script.
Do not force-push, move an existing version tag, or delete remote refs. If the
remote lacks atomic support, stop until support is enabled or use an approved
remote that supports it; never split the push into separate ref updates.

`npm run release -- patch|minor|major|<x.y.z>` first resolves a stable version
without changing files. It must exceed package.json, every available local
stable version tag (`vX.Y.Z` or `X.Y.Z`), and every version returned by
`npm view bugbottle versions --json --prefer-online`. Components are compared
numerically, including multi-digit components. Fetch release tags before
preparing a release when working from a shallow or outdated clone.
Valid registry prereleases are compared by their numeric core: a stable release
exceeds a prerelease of the same core, but must exceed any higher core first.
Build metadata does not affect precedence. Malformed versions still stop preflight.

Registry errors, timeouts (30 seconds), missing evidence and invalid responses
stop before `npm version`, documentation edits, builds, staging or tagging.
Check npm registry access and retry the same release command; there is no local
preflight mutation to undo. Do not bypass the lookup or reuse an existing
version/tag: choose an explicit version above all known releases if an ordinary
bump is too low. These checks are a snapshot, so publication can still lose a
race with another release; follow the recovery policy below in that case.
Preflight fixtures mock registry responses and use temporary local Git repos:
`node --experimental-strip-types --test tests/release.test.ts` needs no network,
credentials or publication.

Tag pushes and manual Release runs call the complete reusable `ci.yml` workflow
at the release commit. Publication waits for all its jobs: both Node versions
(including the OpenAPI linter), bundle budgets, browser audits, the Node 18
packed-consumer smoke and the packed React consumers. Only a successful
aggregate result enables `publish`;
missing, pending, failed, skipped or cancelled validation cannot publish.
Checks from another commit or a separate CI run do not authorise publication.

Both paths require `refs/tags/v<package.json version>`, with the tag peeled to
the exact release SHA and the publish checkout at that SHA. For manual recovery,
select the existing version **tag**, not `main`, in Run workflow (or use
`gh workflow run release.yml --ref vX.Y.Z`). A branch dispatch is refused.

If validation fails, inspect the failing job in the Release run. For transient
failures, rerun the failed jobs on that same run/tag; publication still waits
for successful validation. If code needs changing, commit the fix and prepare
a new version/tag with `npm run release -- patch`; do not move a published tag
or bypass the gate. Before retrying a publish failure, check npm for that version:
if it already exists, do not attempt to republish it, and recover the GitHub
release separately. Gate fixtures run with `node --experimental-strip-types
--test tests/release-gate.test.ts` and need neither npm credentials nor publishing.

## Before opening a pull request

- `npm run check` is green.
- Adapter changes also pass `npm run smoke:forms` after the build. It compiles
  Vue, Svelte and Solid forms in temporary consumers outside the checkout,
  installs the packed tarball offline with scripts and peer installation
  disabled, and serves an in-memory receiver on localhost. Chrome and
  `puppeteer-core` are found through `scripts/chrome.mjs`; CI bounds the command
  to two minutes. Browser pages, the server and temporary package storage are
  closed in `finally` blocks, including on assertion failures.
  The Solid form is compiled with `babel-preset-solid`, a development dependency
  like Babel itself, both pinned and without install scripts; `overrides` lifts the
  `parse5` it brings along past a known advisory. The fixture checks
  that the browser runtime is the one bundled, that the form follows its accessors,
  the sending, error and sent states, and an owner disposed during a pending send
  and mounted again. A send already in progress may finish after disposal; the old
  accessors must stay as they were and the replacement independent.
- Queue storage changes also pass `npm run smoke:queue-idb` after the build.
  It uses Chrome and `puppeteer-core` through `scripts/chrome.mjs`, without
  downloading a browser, and runs in CI's browser job.
- Panel and queue changes also pass `npm run smoke:engines` after the build, in
  Firefox and WebKit. See [Firefox and WebKit](#firefox-and-webkit).
- New behaviour has a test. Anything that handles browser input has a test for
  the malformed case, not just the happy path.
- Nothing outside `src/html-to-image.ts` imports `html-to-image`. Bundlers
  resolve every import they see, so an import anywhere else becomes a hard
  dependency for everyone.
- The client entry points stayed small. Pack, install the tarball in a scratch
  project without `html-to-image`, and bundle `bugbottle/react` with esbuild.
  It should build, and the budgets CI enforces are: bare core 1632 bytes gzipped,
  2560 bytes with `sendReport`, `bugbottle/html-to-image` under 300 bytes with its
  library split off,
  `bugbottle/react` 6400 bytes, `bugbottle/ui` 13440 bytes, `bugbottle/annotate` 2048
  bytes, `bugbottle/region` 6144 bytes, `bugbottle/breadcrumbs`
  1.5 kB, `bugbottle/network` 1408 bytes, `bugbottle/perf` 1536 bytes,
  `bugbottle/queue` 2304 bytes, `bugbottle/queue-idb` 1024 bytes,
  `bugbottle/triggers` 1300 bytes, `bugbottle/shake` 768 bytes,
  `bugbottle/sign` 512 bytes, `bugbottle/rrweb` 1024 bytes,
  `bugbottle/locales-extra` printed but never budgeted — it is data, about
  5.4 kB gzipped for all five languages and 1.2 to 1.7 kB for one of them, and
  what matters is that nothing imports it,
  `bugbottle/vue`, `bugbottle/svelte` and `bugbottle/solid` 1856 bytes each *over* a bundle of
  `buildReport`/`sendReport`/`captureScreenshot`/`pickElement` (the adapters
  are small; the core they share is not), `dist/bugbottle.js` 28608 bytes and
  `dist/bugbottle.slim.js` 25024 bytes (the current CI limit; they measure
  28403/24756 bytes with `gzip -c` on Linux, so about 200 and 270 are left). 1.1's area and element modes took the
  panel and both script tags up by about half a kilobyte and one kilobyte
  respectively, for three buttons and five strings in eight languages. The
  panel and the script tag grew with the accessibility pass, and everything
  grew by about 0.45 kB in 0.6 when stack frames and the wider page context
  landed in code every consumer of the core runs. They grew again with the
  picture annotator, and the panel gave most of it back when `annotate` became
  a function you hand in rather than a boolean: `src/annotate.ts` (1441 bytes then, about 1.6 kB now)
  is now in the bundles that ask for it and no others, leaving the panel about
  720 bytes over what it weighed before — its own toolbar, that toolbar's CSS
  and eight English strings, none of which a bundler can drop from a static
  import. The script-tag build carries everything, including those strings in
  eight languages, so its budget did not come down. Every budget rise is argued
  in a comment beside it in `.github/workflows/ci.yml`; a new one needs the
  same, and so does every fall. `bugbottle/perf` then took the script tag past
  22 kB: the timings and the storage snapshot are opt-in behind `data-perf` at
  run time, but the script tag carries every recorder it can switch on. The bare
  core moved 1272 → 1310 bytes for it, which is the two registry reads in
  `buildReport` and nothing else — the observers, the store walk and the cookie
  parse are only ever bundled by an application that imports `bugbottle/perf`.
  `bugbottle/server` is budgeted at 1024 bytes and measures 654; it was 583, and 584 with
  retention on `fileStore` (#89) — a byte esbuild's choice of identifier
  letters can move on its own, since none of that code reaches this bundle: it
  is a
  server entry, and everything in it — the sinks and `fileStore` included — is
  tree-shaken away
  from a consumer that imports only the validators, so staying about half a
  kilobyte is the proof that no sink leaked into the shared path. CI also greps
  that minified bundle for `document`, `window.`, `navigator` and
  `localStorage` and fails on any of them, which is the only check the rule "a
  server bundle must never pull in DOM code" has ever had — one `document` is
  the rule broken and far too few bytes for a size budget to catch. `bugbottle/shake` is its own entry rather than a third
  function in `bugbottle/triggers`, which measures 1281 bytes against a 1300
  budget: a phone gesture is not something a desktop application should be made
  to carry. It measures 685 bytes, adds 94 to the panel (the wiring, not the
  module — `shake` is a function you hand in) and 572 to the script tag, which
  carries everything and must also expose `requestShakePermission`, since a page
  with no bundler has no other way to ask iOS. The optional contact field then
  took the panel from 11 086 to 11 342 bytes and the script tag from 23 072 to
  23 839, and #70's two recorder seams — `network` and `perf` handed in like
  `annotate`, types only — 54 and 46 bytes more (11 485 and 24 174), so the
  budgets stay 12288 and 24576: one input, its label, its hint and
  the required check are about 256 bytes, and three locale strings in eight
  languages are most of the rest. The field is off by default and its markup is
  static, so those bytes are paid by every panel — a second entry point for one
  input would cost more than it saved.
  `bugbottle/rrweb` measures 711 bytes and costs the bare core 19 more
  (1316 → 1335): one registry read, and none of the adapter, because rrweb's
  `record` is handed in by the application rather than imported here. The
  script tag does not carry it at all — without a bundler there is no `record`
  to hand in. The pre-1.0 API audit (#62) then cost every client bundle a few
  dozen bytes: `initConsoleBuffer`, `initBreadcrumbs` and `initNetwork` return
  their `reset*`, so a bundler can no longer drop the stop from a page that
  only starts a recorder. The core went 1335 → 1384, breadcrumbs to 1321,
  the network log to 1250, and the two script tags to 24 128 and 20 576.
  The slim script tag is the one budget
  that was written down after the measurement rather than before it: #58 aimed
  at 18432 bytes and the file measures 20477, so the budget is 20992. Leaving
  the annotator, the timings snapshot, the shake gesture and the network log
  out took 3512 bytes off the 23 989 the full build weighs — less than the
  4.5 kB the four modules weigh separately, because in one bundle they share
  gzip's dictionary — and 18 kB was never reachable with the eight locales
  kept: of 55 kB minified, `src/locales.ts` is 16.5 kB and `src/ui/index.ts`
  15.9 kB, and neither shrinks by dropping a recorder. Both files are built by
  the same `scripts/build-iife.mjs` from the same settings, so anything that
  makes one smaller makes the other smaller too.
- The docs moved with the code: the section and API list in `docs/reference.md`,
  the README when the quickstart changes, CHANGELOG under
  Unreleased, `docs/roadmap.md`, and the layout table in AGENTS.md when a
  file is added.
- Any string a reporter can see goes through `src/locales.ts`, in every
  bundled language. The locale test fails on a missing key. A new control in
  `src/ui/` also has an accessible name, and that name is a locale string too.
- A change to `src/ui/` keeps `node scripts/a11y-audit.mjs` at zero axe
  violations, over all eleven states — two of which force the Windows High
  Contrast palette and then measure the picture, since axe cannot see a
  colour the browser threw away, and one of which asks for
  `prefers-reduced-motion: reduce` and then reads the computed durations back
  out of the shadow root, since axe has no rule for motion, and one of which is a
  phone, where fields under 16px and controls under 44px fail — and a change to
  `site/` keeps
  `node scripts/a11y-site.mjs` at zero over its forty-two page-and-scheme runs, two
  of which are the same reduced-motion check on the pages —
  a console message counts there too. A change to `src/annotate.ts` also keeps
  `node scripts/annotate-smoke.mjs` green, which is the only place the blur is
  proved to destroy pixels rather than to cover them. All three need Chrome and
  `puppeteer-core`, so none of them is part of `npm run check` — but the
  `browser` job runs them on every push and pull request, so a violation is
  caught whether or not anybody remembered. Run them by hand to see a failure
  before CI does.
- A new or changed sink has a row in the table at the top of the reference's
  "Sending it somewhere" — what you need, whether the picture travels or is
  linked, whether a self-hosted instance works, what one report becomes, and
  what a server bundle importing only that sink weighs. `tests/exports.test.ts`
  fails when a sink has no row or a row names an export that does not exist,
  and `npm run check:sizes` when the size is off.
- A size in the README or the documentation is a claim in `scripts/sizes.mjs`,
  so it is checked against the build. After `npm run build`,
  `npm run check:sizes -- --write` puts the measured numbers in. It needs the
  `gzip` program on the PATH, and so does `npm run check`; on Windows, run them
  from Git Bash. The two landing pages are not covered.
- `CHANGELOG.md` has a line under *Unreleased*.

## What CI runs

`.github/workflows/ci.yml` requires these checks for a pull request. A new push
to the pull request cancels the run it replaces.

- **Build** — `npm run build` and `npm run build:docs`, once. The other jobs that
  need `dist/` or the generated site download them from here.

- **Minimum Node consumer** — the isolated Node 18 tarball smoke described above,
  also required by the release workflow before publishing.

- **Packed React 18 and 19 StrictMode consumers** — mounted forms and strict
  TypeScript consumers against isolated tarball installs, as described above.
- **Packed Express and Fastify consumers** — `npm run smoke:frameworks` on Node
  22 and 24, as described above.

- **Node 22 / Node 24** — `npm run typecheck` and `npm test`, with
  `FUZZ_ITERATIONS=2000`. The fuzz test runs 200 without it.
- **Bundles without html-to-image** — lints the OpenAPI document, runs
  `npm run check:sizes`, `npm run check:dist` (the committed `dist/` is both
  current and complete) and `npm pack --dry-run`, then packs the tarball,
  installs it in a
  scratch project that has no `html-to-image`, bundles every entry point with
  esbuild and weighs each against its budget, and greps the server bundle for
  DOM globals.
- **Browser audits** — five jobs, the panel, three parts of the site
  (`node scripts/a11y-site.mjs --shard 1/3`) and the landing pages' first screen
  (`node scripts/landing-check.mjs`), that together run `npm run a11y`
  (axe over the panel's eleven states and the site's forty-two page-and-scheme
  runs, with the real security headers served, plus the reduced-motion duration
  check on both, then the install command, the hero's button and the 44x44
  targets on both landing pages) and `npm run smoke:annotate`
  (the blur destroyed the pixels it covered), plus `npm run smoke:region`
  (scrolled area and element PNG pixels at DPR 1 and 2) and `npm run smoke:csp`
  (the panel and the overlay styled under a policy without `'unsafe-inline'`),
  in the Chrome shipped
  with the runner image. `puppeteer-core` is installed globally there and downloads no browser;
  `scripts/chrome.mjs` finds the executable through `CHROME_BIN`, `CHROME_PATH`
  or the usual paths, which is the same lookup a local run uses. The axe
  reports are uploaded as an artifact when the job fails, and only then.

The region screenshot smoke runs locally after `npm run build`:

```bash
npm run smoke:region
```

It uses the existing `html-to-image` dependency and the same Chrome lookup as
the other browser audits. At device pixel ratios 1 and 2 it scrolls a coloured
fixture, captures a dragged area and a selected element, decodes their PNGs,
and checks dimensions, interior pixels and `screenshotRegion` metadata. It
also compares masked input pixels and checks that Escape removes both selection
overlays. Chrome and the localhost server are closed in `finally`, including
when an assertion fails. No browser or package is downloaded by this command.

The same command then checks masking (`scripts/mask-pixels.mjs`) on a local page
with text and a field in an open shadow root, editable text, and
`data-bugbottle-block` on an image, a canvas, a box with positioned content and a
box that scrolls. For each of them only a synthetic secret changes: the two
masked pictures must be identical pixel for pixel, and the two unmasked ones must
differ. It compares both the PNG from `html-to-image` and what Chrome paints while
the page is masked, before and after scrolling, and checks that text, values and
styles are back and no cover is left after a render that succeeds and one that
fails. Closed shadow roots and the content of iframes are outside what it checks:
masking does not reach into either. The reference, under masking, says what to do
instead.

To prove the pixel assertions detect a bad crop, run
`npm run smoke:region -- --shift-crop`. This shifts the real crop by 24 source
pixels in the in-memory test bundle and **must exit non-zero** on an interior
pixel assertion. It does not change `dist/`.

## Picking from the keyboard

`npm run smoke:keyboard-picker`, after a build, drives the picker with real key
events in Chrome: from the panel, on its own and through `bugbottle/region`.

## Firefox and WebKit

```bash
npm ci --ignore-scripts
npx playwright-core install firefox webkit
npm run build
npm run smoke:engines            # both engines
npm run smoke:engines -- webkit  # one of them
```

`scripts/engines-smoke.mjs` installs the packed tarball in a temporary consumer
outside the checkout and serves it on localhost, with `handleReport` from the same
tarball as the receiver. In each engine it opens the panel, follows the focus with
Tab and Shift+Tab, checks that it returns to the button when the panel closes, and
sends a report until the panel confirms it. Then it stops the receiver and takes
the browser offline, queues a report, reloads, and comes back online: the receiver
must get that report once and the queue must be empty. All of it runs
twice, with the queue in `localStorage` and in IndexedDB (`bugbottle/queue-idb`).
Every step has a ten-second limit and each engine one minute, and browsers, servers
and the temporary consumer are removed whether it passes or fails.

This is **engine coverage**. Playwright's WebKit is the engine Safari is built on,
but it is neither Safari nor an iPhone, and a pass proves nothing about a physical
device. It also sends no `online` event when the network is back, so the script
dispatches that one itself in WebKit. Screenshots are not taken here; those checks
run in Chrome.

`playwright-core` is a pinned development dependency without install scripts or
dependencies of its own. It downloads a browser only when the `install` command
above is run. On Linux, WebKit also needs system libraries, which
`npx playwright-core install --with-deps firefox webkit` installs with `sudo`.
Run `npm audit` and look at the release date when you move the pin.

## What fits

Things that make the evidence in a report better, cheaper, or safer: more
context, better validation, privacy controls, framework adapters that are a
few lines over `buildReport`/`sendReport`. See `docs/roadmap.md` for what is
planned and `docs/research-features.md` for the reasoning behind it.

Things that do not fit in the core: a UI, a dashboard, a hosted backend, a
session-replay engine. Some of those may become separate entry points or
separate packages; open an issue first so we can talk about the shape.

## Style

Match what is there. TypeScript strict, double quotes, trailing commas,
British spelling (`normalise`), comments that explain why rather than what.
Tests are named as plain sentences describing behaviour.

## Reporting a security issue

See [SECURITY.md](./SECURITY.md). Please do not open a public issue for
anything that could expose a reporter's data.
