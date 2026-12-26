# Roadmap

Short version. The reasoning is in `research-features.md` and
`research-alternatives.md` (September 2026).

Guiding rule, borrowed from Sentry: every addition is a tree-shakeable module
you import, never a boolean flag in the core. CI enforces the budgets: the
bare core under 1.5 kB gzipped and 2.5 kB with `sendReport`, `bugbottle/html-to-image`
under 300 bytes before its first capture, `bugbottle/react` under 6272 bytes, `bugbottle/ui`
under 13440 bytes, `bugbottle/annotate` under 2 kB, `bugbottle/region` under 6 kB, `bugbottle/breadcrumbs` under
1.5 kB, `bugbottle/network` under 1.3 kB, `bugbottle/queue` under 2112 bytes,
`bugbottle/queue-idb` under 1024 bytes,
`bugbottle/perf` under 1.5 kB, `bugbottle/triggers` under 1.3 kB,
`bugbottle/vue`, `bugbottle/svelte` and `bugbottle/solid` under 1.5 kB each
over the shared core, `bugbottle/sign` under 512 bytes, `bugbottle/shake` under
768 bytes, `bugbottle/rrweb` under 1024 bytes, the script-tag build under
28160 bytes and its slim twin under 24704. The core budget was 1 kB until 0.6, when stack
frames and the wider context added about 0.45 kB that every consumer pays for.

## Already shipped

**1.3** — `bugbottle/keyboard-picker`: every visible element can be pointed at from
the keyboard, headings and images included (#197). The Firefox and WebKit run is
part of CI (#227).

**Unreleased** — the packed panel runs in Firefox and WebKit, with keyboard focus,
sending, and an offline report delivered once after a reload, from `localStorage`
and from IndexedDB (#227); masking is
compared pixel for pixel, and scrolled blocked boxes are covered in full (#226).

**Unreleased** — a local Workers example and packed-package smoke execute the
receiver and native WebCrypto signatures without Node compatibility (#146).

**Unreleased** — packed-consumer localhost Express and Fastify adapter coverage
for persistence, signatures, parser limits and OPTIONS/CORS (#155).

**Unreleased** — queued delivery resumes automatically after abandoned claims
expire, without blocking unclaimed reports. Clear and destroy cancel the wake-up;
localStorage claims remain best-effort leases rather than exactly-once delivery (#184).

**Unreleased** — console teardown preserves later host wrappers and keeps
retained recorder wrappers inert across recording sessions (#193).

**Unreleased** — console argument conversion tolerates throwing getters,
conversion hooks and revoked proxies; recorder failures preserve the original
console call (#194).

**Unreleased** — stale whole-page captures cannot change a reset, opted-out or
destroyed form, a newer attachment or submission status; a picture still rendering
when an attempt fails is kept for the next one (#134).

**Unreleased** — distinct IndexedDB queue stores can share a database (#206).
A missing configured `storeName` upgrades the current database version without
removing existing stores or reports. Existing queue connections close for the
upgrade and reopen on their next write. Real Chrome smoke coverage checks open
connections, concurrent store creators and persistence across page reloads.

**Unreleased** — the landing pages put install, star, the WordPress plugin and
the Marketplace action on the first screen, and their version, date and script
tag are held to `package.json` and the changelog by a test (#247);
the screenshot library is downloaded on the first capture, and
the sizes in the README and the documentation are checked against the build (#244).

**Unreleased** — the panel's Send waits for a screenshot that is still being
taken and says when a report goes without one, says when the device is offline,
suits a finger and iOS on a phone, and takes its dark accent from the host (#242).

**Unreleased** — safe server defaults (#243). `fileStore` takes `maxTotalBytes`,
500 MB unless told otherwise, and deletes the oldest reports over it; the
receiving snippets set a rate limit. A directory already over 500 MB is kept and
warned about until `maxTotalBytes` is set, and the inbox example refuses to
start on a limit that is not a number (#253).

**Unreleased** — the panel and the area overlay are styled under a
Content-Security-Policy without `'unsafe-inline'`, checked in a real Chrome (#241).

**Unreleased** — the README is a quickstart of about 8 kB and the reference
lives in `docs/reference.md`, the source of bugbottle.dev/docs, which takes
about 400 kB off the unpacked npm package. Every link on the site and from the
README into it is followed by a test (#240).

**Unreleased** — the project is actively maintained again after the pause in
November, and bugbottle.dev has a privacy policy and terms in English and
Danish.

**Unreleased** — send failure observers have a separate one-second completion
budget, retaining the original delivery error even when persistence hangs (#187).
**Unreleased** — file-store entry snapshots isolate caller mutations from
lookup, deletion and retention (#185).
**Unreleased** — packed React 18.3.1 and 19.3.0 consumers check StrictMode
forms, pending-delivery cleanup, remount and matching TypeScript types (#156).

**Unreleased** — form reset and destroy detach pending submissions while
preserving original delivery and queue ownership; Svelte adapter coverage (#133).

**Unreleased** — report mails as a designed HTML layout with a text version,
one template shared by the Resend and SMTP sinks (#246).

**Unreleased** — overlapping headless form submissions share one delivery
attempt and result, preventing duplicate sends and queue entries (#132).

**Unreleased** — real-browser IndexedDB queue coverage for screenshot
persistence across closed pages, concurrent enqueues and concurrent delivery
without duplicates under successful responses (#121).

**Unreleased** — HTTP 429 retains reports in initial submission and queued
delivery, with bounded `Retry-After` support on queued attempts (#116).

**0.3** — console buffer, page context, injectable screenshot renderer,
element picker (`pickElement`), framework-agnostic `buildReport`/`sendReport`,
server validators for every field, eight locales (`bugbottle/locales`), the
optional themed panel (`bugbottle/ui`), `toMarkdown` for issue bodies and
agent digests. The panel has since had an accessibility pass — focus trap and
return, a `radiogroup` with arrow keys, named controls, live-region
announcements, contrast in both schemes, and nothing that moves under
`prefers-reduced-motion: reduce` — audited with `axe-core` at zero
violations, and, for the motion, by reading the computed durations back out of
the shadow root, since axe has no rule for it (`npm run a11y`).

**0.4** — sinks in `bugbottle/server` (Resend email, json/Slack/Discord
webhook, GitHub Issues), `bugbottle/breadcrumbs` (clicks, navigation,
submits, visibility, with `beforeBreadcrumb` and masking), `scrubReport` with
built-in patterns and `beforeSend`, the one-script-tag build with `data-*`
auto-mount, screenshot scale chosen up front with `onCapture` timing, email
strings in every locale, hook tests on happy-dom, the landing page at
bugbottle.dev in English and Danish.

**0.5** — screenshot masking: field values, `contenteditable` text,
`data-bugbottle-mask` text and `data-bugbottle-block` regions are hidden while
the picture is taken and restored afterwards, on by default, `mask: false` to
switch it off. rrweb attribute names. And `bugbottle/network`: the failed and
slow requests before the report, `fetch` and `XMLHttpRequest` patched, no
bodies and no headers ever, URLs scrubbed, `normaliseNetwork` and a
"Requests" table in `toMarkdown`. And `handleReport` in `bugbottle/server`:
one universal receiver from web `Request` to `Response` — authorisation, a
body ceiling, every validator, optional scrubbing, a screenshot policy,
`store` and ordered sinks with `toResend`/`toWebhook`/`toGithub`, CORS and an
in-memory rate limit — with `expressHandler` for Express. Hardened after a
review: a body deadline as well as a body ceiling, a per-sink deadline, a
capped and clipped rate-limit map, 405 for anything that is not a POST, and a
screenshot store that may fail without taking the report with it. Since #90
that limit counts the connection address handed in as `remoteAddress`, and a
forwarding header names the caller only when `trustProxy` says it may.

**0.6** — stack frames on uncaught errors and unhandled rejections
(`ConsoleEntry.stack`, at most ten `{ file, line, col, fn? }`, one parser for
V8, Firefox and Safari, never any source text), and six optional context facts:
language, time zone, screen with pixel ratio, colour scheme, online state and
effective connection type — each guarded, each clipped by `normaliseContext`,
all of them in the facts table and in the schema.

**0.6** — `bugbottle/perf`: the Web Vitals the browser already measured (LCP,
CLS, INP with `first-input` as the fallback), the navigation milestones (TTFB,
DOM content loaded, load), long tasks by count and total, and the JS heap where
Chromium exposes it — all from buffered `PerformanceObserver` entries, with no
`web-vitals` dependency. Beside it a storage snapshot: `localStorage` and
`sessionStorage` key names with value lengths, and cookie names, capped at 50
keys per store and 100 cookies. Never values, except the keys named in
`allowValues`, and never a cookie value on any setting. `normalisePerf` and
`normaliseStorage` on the server, both blocks in the schema, a "Performance"
table and a collapsed "Storage" block in `toMarkdown`, and `scrubReport` over
the allow-listed values and the cookie names.

**0.6** — `bugbottle/shake`: `onShake(callback, options?)`, a `devicemotion`
detector with the gravity filtered out — three crossings of 15 m/s² with
alternating direction inside a second, then a three-second cool-down, and
nothing measured while the page is hidden. `requestShakePermission()` returns
`"granted"`, `"denied"` or `"unsupported"` and is the only thing that ever
prompts, from a button the application owns, because iOS 13 and later gate
motion behind a user gesture in Safari alone. The panel takes the detector the
way it takes the annotator — `shake: onShake`, or `{ on: onShake, threshold,
cooldownMs }` — and `data-shake` switches it on from the script tag. 685 bytes
gzipped against a 768-byte budget; the panel pays 94 bytes of wiring and none of
the module.

**0.8** — `jiraSink` and `gitlabSink`, for the teams on neither GitHub nor
Linear. Jira is the only sink that does not send Markdown: REST v3 takes the
Atlassian Document Format, so `buildJiraDescription` renders the report as a
node tree — a paragraph, a bullet list of facts and the element, a code block
of the last twenty console entries — and a refused create names the field,
because Jira's `errorMessages` and its per-field `errors` are both read.
`gitlabSink` sends the Markdown verbatim, defaults to gitlab.com with `host`
for a self-hosted instance, URL-encodes a namespaced project id into the one
segment, and comma-joins the labels. Neither takes an attachment: Jira wants a
multipart request against the created issue and GitLab a separate upload whose
answer is then referenced from the description, so both are a later job and the
screenshot travels as `screenshotUrl` in the meantime. The validator-only
`bugbottle/server` bundle is unchanged at 528 bytes gzipped.

**0.8** — `bugbottle/rrweb`: `attachRrweb(record, { seconds, maxBytes })`, a
rolling replay buffer over the application's own rrweb `record` — an adapter,
not a recorder, with rrweb neither imported nor depended on. A full snapshot
every ten seconds is what makes the buffer trimmable, since a replay can only
be cut at a checkout; whole checkout groups are dropped, oldest first, when
they fall outside the window and again over `maxBytes`. An oversized newest
group is released, and dependent events are discarded until a fresh full
snapshot restores capture (#175). `maskAllInputs` is on
by default and the screenshot markers map onto rrweb's own selectors, because
the scrubber cannot walk somebody else's event format. `normaliseReplay` and a
1 MB ceiling on the server, `replay: "keep" | "drop"` on `handleReport`, one
line in `toMarkdown`, `ReplayCapture` in the schema. 711 bytes gzipped against
a 768-byte budget, and 19 bytes of registry read in the core.

**0.6** — `report.schema.json` generated from the types by
`scripts/build-schema.ts`, shipped in the package and served at
bugbottle.dev/schema/report.json, so a receiver can be built in any language
without the library. And the Linear sink (`createLinearIssue`, `toLinear`).

**0.6** — `bugbottle/queue`: an offline queue in `localStorage` with
exponential backoff, flushed on `online`, on returning to the tab and on
creation, dropping what the server refuses and keeping what it could not
answer. Plus `keepalive` and `onFailure` on `sendReport`, a `queue` option on
the hook and the widget with a `queued` status and locale message, and
`data-queue` on the script tag.

**0.6** — `bugbottle/triggers`: a keyboard shortcut (`mod+shift+b`, quiet
while the reporter is typing) and an opt-in auto-open on uncaught errors,
deduplicated by fingerprint so a render loop opens one panel. `shortcut` and
`openOnError` on `mountBugbottle`, `data-shortcut` and `data-open-on-error` on
the script tag, and `ui.openedByError` in all eight locales. `BugReportBoundary`
and React 19's `createRootErrorHandlers` in `bugbottle/react`. And the shared
`fingerprint(report)`, which `handleReport` uses for `dedupe: { windowMs }` —
a repeat answers 200 `{ id, duplicate: true }` without storing or delivering it
twice. Equal reports that arrive together in one process share one attempt since
#164.

**0.6** — `bugbottle/vue` (`useBugReport`, a composable over refs),
`bugbottle/svelte` (`createBugReport`, a readable store plus the actions) and
`bugbottle/solid` (`createBugReport`, accessors torn down with the owner), over
the new framework-agnostic `createReportState` in `src/report-state.ts` that
the React hook was refactored onto — one state machine, four bindings, about
1.3, 1.2 and 1.27 kB gzipped over the core a form pays for anyway. All three
peers are optional.

**0.6** — `bugbottle/sign`: an optional HMAC-SHA-256 over `<timestamp>.<body>`
with a shared key (`createSigner`, WebCrypto, 366 bytes gzipped), a `sign` seam
on `sendReport` and every adapter, `data-sign-key` on the script tag, and
`signature` on `handleReport` — key rotation, a five-minute skew window, a
constant-time compare and a replay cache, all four failures answering one
`401 { error: "Bad signature" }`. Documented honestly: a key in the browser is
public, so it is spam deterrence beside a rate limit and never authentication —
which is also why the replay cache is bounded per signed second rather than
globally, and why `signature.replayStore` exists for the deployments that need
one answer across several instances.

**0.6** — `bugbottle/annotate`: `createAnnotator(canvas, dataUrl, options)`,
a rectangle, an arrow and a blur over the attached picture, with undo, pointer
and keyboard handling and a PNG export, in about 1.4 kB gzipped and with no
dependency. The blur pixelates in 12px blocks by reading the region back out
of the canvas, so the pixels are gone from the export rather than covered up —
it is the privacy tool as much as the marking one. The panel gained the "Edit
picture" flow over it: a labelled toolbar, the tools as a `radiogroup`, focus
back to the button that opened it, eight new strings in eight languages. The
panel does not carry the annotator, though — it takes `createAnnotator` as an
option, the same seam as `screenshot`, `scrub` and `sign`, so an application
that never marks a picture never bundles the canvas editor. The script tag is
the build that carries everything and hands it in itself, which is why
`data-annotate="off"` still switches the button off there.

**0.7** — `slackSink` and `discordSink` in `bugbottle/server`: one structured
message per report over an incoming webhook, Block Kit on one side and an
embed on the other, with the facts as fields, five console entries, the stored
screenshot as a picture and a link to the full report. Every Block Kit and
embed limit is a clip rather than a failure. Server-only, so they cost a
browser bundle nothing. Microsoft Teams is the same shape over Adaptive Cards
and was held back here, because its incoming webhooks were being retired in
favour of Workflows and the connector to write against was not the one to
write that day; it shipped as `teamsSink` below.

**0.8** — the optional contact field: `contact` on the report, off by default
everywhere, so a team can answer the person who wrote "the save button does
nothing". Free text — an address, a phone number, a handle — trimmed and
clipped at 200 characters, in the schema, in `createReportState` and all four
adapters, and in the panel as `contact: false | true | "required"`, where
`required` refuses a submit through the inline error an empty message already
uses. Three locale strings in eight languages and `data-contact` on the script
tag. It earns its keep at the far end: `reply_to` on the Resend mail when it
looks like an address, `contexts.feedback.contact_email` in Sentry on the same
test, a fact row in `toMarkdown` and so in the GitHub, GitLab and Linear
issues, the same row built by hand in the Jira document, and a
first field in Slack and Discord. `scrubReport(report, { contact: true })`
takes the line out whole for the teams that keep reports somewhere public.

**1.1** — the report's reference in the confirmation. `handleReport` answers
with the id it stored the report under and the panel read it into `status.id`
and then dropped it, so the reporter was told the report was on its way and had
nothing to quote. Both the panel and the four framework bindings now say "Thank
you — the report is on its way. Reference: B-4711" in the reporter's own
language, from the new optional `messages.sentWithId` with `{id}` in it;
`sentLine(messages, id)` in `bugbottle/locales` is the one place that knows
what `{id}` means, which is how the panel shares a sentence with the adapters
without importing the state machine. A locale without the key is thanked with
`sent`, so a hand-written `Messages` keeps working, and an id too long to be a
reference is left out rather than shown clipped. It came with a fix: the
thank-you sentence is now its own `role="status"`, because the status line it
used to share lives inside the form that is hidden the moment a report is sent,
so the confirmation reached sighted reporters and no screen reader.

**0.8** — `rateLimit.rateLimitStore` and `dedupe.dedupeStore` beside
`signature.replayStore`, so all three things `handleReport` remembers between
requests are seams rather than a `Map` in one process, and a fleet behind a
load balancer answers as one endpoint. `hit(key, windowMs)` for the limit,
`get`/`set(key, entry, expiresAt)` for the dedupe, sync or async, no dependency
and nothing bundled — the documentation shows a Redis-shaped example of each under
*Running more than one instance*. Both fail open, where the replay store fails
closed: an honest report is never refused because a shared store blinked.

**Alongside** — a second design pass over bugbottle.dev: two typefaces of its
own (Newsreader and Source Sans 3, served from the site rather than from
Google, so the page still makes no external request), one grid under the
landing page, the screenshot warning printed on the dark ground the code slabs
use, the documentation carrying the landing page's own header with a topic
list that collapses on a phone, and a language switch in the footer. Audited
with `scripts/a11y-site.mjs` — six pages, two colour schemes, zero violations
and no console message — and Lighthouse mobile at 97 with no layout shift.

**Alongside** — search over the documentation, from a field at the top of the
sidebar. The index is one entry per page and per heading, generated beside the
pages by `scripts/build-docs.mjs` and fetched on the first focus of the field
rather than with the page; matches are ranked title, heading, prose, top eight.
The field is built by `site/docs.js`, so a reader without JavaScript gets the
topic list they had before rather than a box that cannot answer. Documented in
`site/README.md` under *The search*.

**Alongside** — `dist/bugbottle.slim.js`, a second script-tag build: the same
panel and all eight locales without the annotator, the timings snapshot, the
shake gesture and the network log. 20.5 kB gzipped against the full build's
23.9. `data-annotate`, `data-perf`, `data-shake` and `data-network` are read,
ignored and warned about once on the console in English. Both files come out of
`scripts/build-iife.mjs` with the same settings and share their `data-*`
reading; 18 kB was the target and was not reachable with the locales kept —
they and the panel are two thirds of the file, and neither shrinks by dropping
a recorder.

**Alongside** — `bugbottle/locales-extra`: Italian, Polish, Portuguese,
Finnish and Ukrainian in the same `Locale` shape, in an entry point nothing
imports. A locale is data, so the eight bundled ones are already carried whole
by everything that shows a panel; these five are imported on purpose instead —
about 4.7 kB gzipped together, 1.1 kB for one of them. `resolveLocale` takes
the map to look in as a third argument, `pt-BR` resolves to `pt`, and the two
script-tag builds grew by the three bytes of that parameter.

**Alongside** — the WordPress plugin `mahope/bugbottle-wordpress` (panel plus
endpoint, private post type, admin, email, Danish and English), and the GitHub
Action `mahope/bugbottle@v0` that validates exported reports in CI. Its documented
glob dialect supports `*`, `?`, `**` and `**/`, including reports directly in
the search directory for recursive patterns (#153). Report size limits reject
invalid configuration before accessing files and accept positive whole KB,
with a 4096 KB default (#154).

**Alongside** — `examples/inbox`: a dependency-free Node server that receives
reports with `handleReport`, writes each one to disk as JSON beside its PNG,
and serves a read-only inbox — list, detail with the rendered Markdown and the
picture, copy as Markdown, delete — behind one password from `INBOX_PASSWORD`,
which it refuses to start without. The smallest honest answer to the thing the
comparison page says bugbottle lacks: a place the report lands. An example, not
a product, and never a hosted one — no accounts, no search, no assignment. It
deploys the way its readers deploy: a `node:22-alpine` `Dockerfile` running as
a non-root user, a `compose.yml` with the reports on a named volume and the
password from an env file, a `Caddyfile`, a public `GET /health`, and an
eight-line Dokploy walk-through in its README.

**Unreleased** — `bugbottle/openapi.json`, an OpenAPI 3.1 description of the
report endpoint, generated by `scripts/build-openapi.ts` and served at
bugbottle.dev/schema/openapi.json beside the report schema (#86). Neither half
is written by hand: the request body is the generated schema with its ceilings
intact, and the responses are the twelve answers `handleReport` can give, each
one exercised in `tests/openapi.test.ts` — per operation, so the preflight's
`204` and `405` are not credited to the POST — and a new status cannot ship
undocumented. The signature header is an `apiKey` scheme described as the spam
deterrence it is. The document lints clean under a pinned Redocly, which CI
runs after the build (#87).

**Unreleased** — the script tag is explained once. Next.js, Angular, Nuxt and
Astro each carried their own paragraph on what the tag covers, in four
formulations of one claim, so a correction to three of them could leave the
fourth asserting something no longer true. The explanation is now a single
section on `/docs/one-script-tag/`, which those four pages link to while saying
only what is different about their own copy — Angular's snippet, Nuxt's two
placements, Astro's `is:inline`, Next.js's `global-error.tsx` — and
`npm run build:docs` fails on a page that re-describes the tag, naming it.
Nothing in the package changed.

**Unreleased** — a theme playground on the documentation site
(`/docs/languages-and-branding/#branding-and-theme`): labelled controls for the
primary colour, ground, ink, radius, font, position and colour scheme,
restyling a real panel mounted into the page and printing the
`mountBugbottle({ theme })` call and the CSS-variable block to copy (#76).
Nothing in the package changed.

**Unreleased** — an Angular guide at `/docs/angular/`, beside the Next.js one.
Angular closes the error path more completely than any other framework here, so
the page is built on the one injectable that ends it: a `Feedback` service that
owns the panel and mounts it in the browser only, an `ErrorHandler` that keeps
the console and offers the form instead of POSTing on the reporter's behalf,
and both wired in `app.config.ts`. The gaps that decide whether it works are in
the guide, because Angular's own guide does not name them — an error before the
first render arrives before the panel exists, `onViewError` is the hook for
errors in a component's own view, and a throwing service method or an unread
`resource()` error reaches no handler at all. Nothing in the package changed.

**Unreleased** — a Next.js guide at `/docs/nextjs/`, under a new "Integrations"
group in the sidebar. The first of the framework pages, and the first page
aimed at the query people actually type — "nextjs error boundary" — rather than
at the category the rest of the documentation describes. It says how a report
leaves a Next.js application: the `error.tsx` fallback, `global-error.tsx`, the
React hook in a client component, the script tag for an application that does
not bundle, and a route handler receiving it, plus the `error.digest` a Server
Component error arrives with. Angular, Nuxt and Astro follow the same shape.
The page also covers the Pages Router: what `Abort fetching component for route`
means, and how a cancelled navigation is kept out of the reports (#237).
Nothing in the package changed.

**Unreleased** — `teamsSink`, the tenth sink and the third chat one, over a
Microsoft Teams Workflows webhook (#78). The wait since 0.7 was the point: the
Office 365 connector webhooks are retired, so the endpoint to write against is
the Workflows one, which takes a Bot Framework message with a schema 1.5
Adaptive Card attached rather than the card on its own. Title, the message as
plain text with `wrap` and every Markdown character escaped, the facts as a
`FactSet`, five console entries in a monospace block, an `Image` when there is
a URL to fetch, and an `Action.OpenUrl`. Workflows answers 202, so every 2xx is
a success, and the 28 kB a webhook accepts is a budget the card is measured
against before it is sent — console first, then the facts from the back, then
the reporter's own words. Server-only, so it costs a browser bundle nothing.

**Unreleased** — `smtpSink`, the eleventh sink and the first that is not an
HTTP API (#81). Email meant Resend, which meant an account and a verified
domain; most self-hosters already have an SMTP account and no reason to get
another one. So it speaks SMTP itself on `node:net` and `node:tls`: EHLO,
STARTTLS when the server offers it, AUTH PLAIN or LOGIN, one message, QUIT,
with a deadline on every phase. Receiver context cancellation also closes the
transport during connect, STARTTLS and command/message waits (#166); once DATA
is accepted, cancellation cannot recall delivery. The message is RFC 5322 with folded headers,
dot-stuffing and a `multipart/alternative` of the report as text and as
Markdown; the `Reply-To` comes from the `contact` line as it does for Resend.
AUTH over an unencrypted connection is refused unless `allowInsecureAuth` says
otherwise, and a refusal throws `SinkError` with the server's reply code and
line. Still zero dependencies, still server-only, and still nothing in the
shared server path: the validator-only bundle did not move a byte.

**Unreleased** — `fileStore({ dir, maxReports?, screenshots? })` in
`bugbottle/server` (#82): the storage `examples/inbox` had grown for itself,
lifted into the library. A JSON file per report with the PNG beside it, plus
`list`, `read` and `remove` for whoever builds a page over the directory. It is
what most small deployments want before they want a database, and the three
parts nobody wants to get wrong twice are in it: the write is a rename, so a
crash leaves a `.tmp` rather than half a report; an id is matched against the
UUID shape before a path is built, so a traversal is answered with `null`; and
the picture is signature-checked in its bytes before it is written. Node-only,
and tree-shaken out of every bundle that does not name it — the validator-only
bundle is unchanged at 583 bytes. The example now routes, authorises and
renders, and does no filesystem work of its own; its fourteen tests did not
move.

**Unreleased** — `onDecision`, one hook per request (#94). `handleReport` now
says what it decided and why: `{ id?, status, reason, address, fingerprint?,
at }` once per request, with the reason one of eleven closed words, so an
operator can write an audit line or count a metric without parsing responses.
Every answer goes through one function, which is what stops a status added
later from skipping the hook. It carries the identity of a report and nothing
out of it — no message, no contact line, no picture — because a log is a second
place data ends up. `examples/inbox` prints one JSON line per decision behind
`AUDIT_LOG=1`.

**Unreleased** — `/metrics` on `examples/inbox` (#95). The same `onDecision`
hook, counted rather than printed, served as OpenMetrics text behind the
inbox's password: one counter per reason word with all eleven present from the
first scrape, how many reports are on disk, and when the newest arrived — the
last of which is the age alert an endpoint that has quietly stopped receiving
needs. In memory, reset by a restart, no dependency; no bytes gauge, because
the index carries no sizes and a scrape should not `stat` two thousand files.

**Unreleased** — retention on `fileStore` (#89). `maxAgeDays` says how long a
report is kept and `prune()` applies it: everything older goes, then everything
over `maxReports`, JSON and picture together, and the count comes back. Off by
default, and scheduled by nobody — a library owning a timer is a library that
keeps a process alive — so `examples/inbox` runs it at start and hourly behind
`RETENTION_DAYS`, which is what empties an inbox nobody is posting to. It is
safe beside a concurrent `store`, it walks the directory on its first call so
an earlier run's reports are pruned too, it leaves an unparseable arrival time
for the cap rather than guessing at its age, and it never touches a file this
store did not name. Storing personal data needs a way to stop storing it; this
is that way, with the day named by whoever made the promise.

**Unreleased** — the offline queue survives a full `localStorage` (#85). A
refused write used to leave the report in memory alone, which is a report lost
on the next reload — and a reload is how an outage usually ends. It now costs
the picture: the queue writes the reports again without their screenshots and
leaves a line in the report's new `notes` field saying one existed, validated
by `normaliseNotes` and printed by `toMarkdown`. The storage became a seam with
`localStorage` as its default, and `bugbottle/queue-idb` is the other
implementation — IndexedDB has room for a 2 MB report with its picture, and its
transactions are ordered across tabs, so the multi-tab claim is a lock there
rather than a lease. The 1 MB guess that used to strip the picture off a large
report before it was ever stored is gone: what fits is kept.

**Unreleased** — the offline queue signs what it delivers (#98).
`createQueue({ endpoint, headers, sign })` takes the same signer `sendReport`
takes and signs the serialised body at delivery time, so every attempt — the
first and every retry after a backoff — carries a timestamp made at that
moment rather than one minted while the network was down and long outside the
server's skew window. The script tag wires it from `data-sign-key` beside
`data-queue`; `mountBugbottle` is handed a queue that is already built, so
there the caller passes `sign` to both. The README used to call the gap a
design decision — "signing and queueing do not go together" — and it was not
one: a signed endpoint with `require` on refused exactly the reports the queue
existed to save, and the WordPress plugin worked around it with a `fetch`
wrapper it can now drop. `bugbottle/queue` 1544 → 1570 bytes gzipped against a
1600 budget.

**Unreleased** — `examples/inbox` is told about a new report rather than
polled for one (#84): `NOTIFY_WEBHOOK` posts through the Slack, Discord, Teams
or plain-JSON sink — the URL's own host chooses, `NOTIFY_KIND` overrides — and
`NOTIFY_SMTP_HOST` and its four companions mail through `smtpSink`. Nothing new
was written to deliver anything; the example only supplies the detail page and
the picture as addresses under `PUBLIC_URL`, both behind the password. Nothing
is sent when neither variable is set, a failed delivery is a line on stderr and
still a 201, and the example's tests went from fourteen to eighteen.

**Unreleased** — the panel is legible in Windows High Contrast (#91). Under
`forced-colors: active` the browser substitutes the reporter's own palette for
every colour, so `--bb-*` stops being read and anything that was only a colour
went missing: the trigger and the send action lost the background that was
their whole shape, and the selected report type, the active drawing tool and
the armed picker lost the accent that said which one they were. The stylesheet
now ends with a `@media (forced-colors: active)` block saying those things in
system colours — and `forced-color-adjust: none` in the three places a colour
is content rather than chrome: the attached picture, the annotator canvas, and
the selected label, where Chrome's text backplate turned `HighlightText` on
`Highlight` into white on white. `scripts/a11y-audit.mjs` audits nine states
rather than seven and reads pixels out of the forced one, because that last
failure is invisible to axe.

**Unreleased** — one canonical host for the site (#46). `bugbottle.dev` now
resolves to the Dokploy application, so `bugbottle.mahoje.dk` — the address the
site had first, still attached to the same application — answers every request
with a `301` to the same path on the canonical host. A second `server` block in
`site/nginx.conf` does it, keeping `/health` at 200 on both so Dokploy's check
does not flap, and carrying the same security headers as the block that serves.
The canonical links, the Open Graph URLs and the sitemap already named
bugbottle.dev; this is the last address that did not.

**Unreleased (1.1)** — a screenshot of an area or an element rather than the
whole page: `bugbottle/region` with `captureArea`, `captureElement`,
`captureRegion` and `selectArea`, a dimmed overlay for the drag (pointer and
touch, Enter for the visible page, Escape to cancel) and a high-contrast
outline for the pick, the crop taken at the device's pixel ratio and read back
off the rendered picture, or the rectangle outlined on the whole page with
`annotate: true`. The report gains an optional `screenshotRegion`, validated,
dropped with its picture and printed by `toMarkdown`; the panel takes
`region: captureRegion` and offers Whole page / Select area / Pick element; the
form state takes the result through `attachScreenshot`. `buildSelector` now
prefers an `aria-label` after an id and a test id, and stops at 200 characters.

## 0.5 — evidence and delivery

- `fetch(..., { keepalive })` with `sendBeacon` fallback; offline queue in
  `localStorage`, flushed on `online`.
- Rate limit by fingerprint. (Dedup by fingerprint shipped, client and server.)
- `report.schema.json` generated from the types, so a receiver can be built
  without the library.

**0.6** — `sentrySink` in `bugbottle/server`: one envelope per report on the
DSN's ingest endpoint, so a team already running Sentry — or GlitchTip, or
Bugsink — can make bugbottle the feedback layer over it. The event carries a
`contexts.feedback`, the console buffer, the breadcrumbs and the recorded
requests as one sorted breadcrumb timeline, the pointed-at elements as `extra`,
and the screenshot as an attachment item in the same envelope, which no other
sink can do. A hundred breadcrumbs, 8 kB of message and a megabyte of envelope,
all of them clips rather than failures and each named on the event when it
bites. No SDK dependency.

## 0.6 — adapters and triggers

- Solid adapter. (Shipped as `bugbottle/solid`, beside Vue and Svelte; see
  "Already shipped".)
- Shake-to-report in its own entry. (Shipped as `bugbottle/shake`; the keyboard
  shortcut, the auto-open and the React error boundary shipped before it. See
  "Already shipped".)
- Performance snapshot from buffered `PerformanceObserver` entries; storage
  snapshot (keys and lengths only). (Shipped as `bugbottle/perf`; see "Already
  shipped".)
- Optional HMAC signature (WebCrypto) verified by the server helper. Documented
  honestly as spam deterrence, not authentication. (Shipped as `bugbottle/sign`;
  see "Already shipped".)
- More sinks: Jira, GitLab. (All of them shipped — Slack, Discord, the Sentry
  envelope, `jiraSink`, `gitlabSink`, `teamsSink` and now `smtpSink`; see "Already
  shipped". Attachments on the two issue trackers are noted there as a later
  job.)

## 1.0 — adoptable

- Annotation shipped early, in 0.6; see "Already shipped".
- `create-bugbottle` scaffold for a receiving endpoint.
- StackBlitz demo. (The theme playground shipped early, on the documentation
  page for branding — a real panel restyled by labelled controls, printing the
  call and the CSS to copy (#76). The rrweb adapter shipped early too, in 0.8,
  as `bugbottle/rrweb`; both are under "Already shipped".)
- Freeze the report schema and the `beforeSend` contract.
- ~~**The API audit and the freeze** (#62, #97).~~ Done, unreleased. The whole
  public surface is read and written up in `docs/api-audit-1.0.md` — the export
  table half of it now generated from the build by `node scripts/api-table.mjs`
  — and the naming rules it settled are in AGENTS.md's Conventions, where they
  are the API contract rather than a style preference from 1.0 on. 0.9 added
  the settled names beside the old ones; 1.0 removed the old ones:
  - #63 `SendOptions.onFailure`, #64 `QueueOptions.maxItems`, #65 the thirteen
    vendor-first Slack and Discord limits, #66 `rateLimitStore`/`dedupeStore`/
    `replayStore`, #67 `SendReportWebhookOptions.url`.
  - #68 the server validators and `toMarkdown` off the `.` entry.
  - #69 one shape for `screenshotUrl`/`screenshotUrlFrom` across all eleven
    sinks.
  - ~~#70 `network` and `perf` as mount options, the last `data-*` attributes
    with no option of the same name.~~ Shipped in 0.14: `MountOptions` takes
    both on the hand-it-in seam, started on mount and stopped in `destroy()`,
    and `src/global.ts` passes them through.

## Explicitly not planned

A hosted backend, a dashboard, or a full session-replay engine in the core.
`examples/inbox` is as far as the second one goes, and it is an example you
copy and own rather than anything this project runs for you.
