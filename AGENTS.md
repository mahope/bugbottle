# bugbottle

Headless in-app bug reporting for the browser, published to npm as `bugbottle`.
Public, MIT, zero runtime dependencies. Extracted from the feedback bubble in
two client apps; those are the first consumers to migrate.

## What it is, in one breath

A console ring buffer + page context + optional DOM screenshot, assembled into
a JSON report and POSTed to an endpoint the user owns. React, Vue, Svelte and
Solid adapters wrap it; server-side validators check what arrives. No UI, no backend, no hosted service.

## Layout

| Path | Role | May import |
|---|---|---|
| `src/report-core.ts` | Types, limits, server validators. Pure. | nothing |
| `src/console-buffer.ts` | `console.error/warn` + `window` error patching, ring buffer, stack frames on the uncaught ones; stop restores only the console wrappers that are still its own and silences the others | report-core, stack |
| `src/stack.ts` | `parseStack(stack)` — one expression turning `error.stack` into at most ten `{ file, line, col, fn? }` frames, V8 and Firefox/Safari alike. Imported only by console-buffer, which keeps the parsing out of report-core; it does not make the core bundle smaller, since console-buffer is in it | report-core (types and limits) |
| `src/capture.ts` | `captureScreenshot(renderer)`, `collectContext()`. Captures run one at a time through a module-level promise chain, so a second one masks the page only after the first has restored it; a render gets 30 s before it fails and the page is put back | mask, report-core |
| `src/mask.ts` | `applyMask(root, options)` — hides field values and marked regions for the length of one render, returns the restore. Never touches anything under `[data-bugbottle]`: it is never in a picture, and bulleting the panel's own text box lost what the reporter was typing | nothing |
| `src/sheet.ts` | `applySheet(root, css)` — the stylesheet of a shadow root as a constructed, adopted sheet, which `style-src 'self'` allows where it refuses a `<style>` element. The element is the fallback for a browser without constructable sheets and for a host mounted in another document. Called after the host is attached, because changing document empties `adoptedStyleSheets`. Imported by the panel and the region overlay; internal, not exported | nothing |
| `src/element-picker.ts` | `pickElement()`, `describeElement()`, `buildSelector()`. The selector steps are an id, a `data-testid`, an `aria-label` (which ends the walk only once unique), then `nth-of-type`; an anchor over 64 characters is skipped as generated, and the whole selector stops before 200 | report-core |
| `src/keyboard-picker.ts` | `pickElementWithKeyboard()` — `pickElement` for the pointer, plus Tab, arrows, Home and End over a `TreeWalker` of the visible elements, Enter or Space to attach on key release, Escape to stop. Own entry point, handed to the panel, the form state and `bugbottle/region` as `picker`: the panel is within a few bytes of its budget, so the keys, the instructions and their thirteen languages all live here, and the language is read off the panel's host (#197) | element-picker, report-core |
| `src/breadcrumbs.ts` | `initBreadcrumbs()` — clicks, navigation, submits, visibility. Own entry point | element-picker, registry, report-core |
| `src/network.ts` | `initNetwork()` — the failed and slow requests, `fetch` and `XMLHttpRequest` patched. Own entry point. Never bodies, never headers | registry, report-core, scrub |
| `src/perf.ts` | `initPerf()` — the Web Vitals from buffered `PerformanceObserver` entries (LCP last candidate, CLS without recent input, INP as the worst interaction), the navigation milestones, long tasks, the JS heap where it exists, plus the storage snapshot: key names and value lengths, cookie names, values only for an opt-in allow-list. Own entry point. Never a cookie value, on any setting | registry, report-core |
| `src/rrweb.ts` | `attachRrweb(record, options?)` — an adapter over the application's own rrweb `record`, typed structurally so nothing is imported and rrweb is not a dependency. A rolling buffer of whole checkout groups (`checkoutEveryNms` 10 s, because a replay can only be cut at a full snapshot), trimmed at the window and again at `maxBytes`, oldest group first; an oversized newest group is released and dependent events are discarded until a fresh full snapshot; `maskAllInputs: true` unless overridden, `data-bugbottle-mask` mapped to rrweb's `maskTextSelector` and `data-bugbottle-block`/`data-bugbottle` to its `blockSelector`. Own entry point. The report gains `replay: { events, seconds }` | registry, report-core (types) |
| `src/queue.ts` | `createQueue()` — a durable queue in front of the endpoint, flushed on init, `online` and visibility, with backoff. Own entry point. Imports `send.ts` nowhere: one `fetch` of its own. The storage is a seam (`QueueStorage`: one `update` that reads, changes and writes back as one step and throws when refused — there is no `read`, because anything read outside a read-modify-write is stale the moment another tab commits), `localStorage` its default, and it may answer with a promise — `later()` is the one bridge between the two, and commits are chained so two of them cannot read the same stale array. A refused write is answered rather than surrendered to: the reports are written again without their screenshots, each carrying `SCREENSHOT_NOTE` in `notes`. `sign` is the same seam `sendReport` has, called once per delivery attempt rather than once per report (#98): a signature carries the timestamp it was made at, so one minted while the network was down is outside the server's skew window by the time it leaves. Each report is stored with the resolved `endpoint` it is for, and a queue only touches its own; a report without one is from 1.2.0 or earlier and nobody knows whose it is, so it is kept, warned about once and sent only with `adoptUnaddressed` (#183). The signer is not imported here either — `src/global-shared.ts` builds it from `data-sign-key` and hands it in, and `mountBugbottle` cannot, because it is given a queue that is already built | report-core (types) |
| `src/queue-idb.ts` | `createIdbStorage()` — the queue's reports in IndexedDB, handed to `createQueue` as `storage`. Own entry point, imported by nothing: a share of the disk rather than five megabytes for the origin, so a 2 MB report keeps its picture, and one `readwrite` transaction per `update`, which the browser orders across tabs — the multi-tab claim is a lock there rather than a lease. No library; a browser without IndexedDB makes the queue memory-only and the reports are still sent. A missing `storeName` is added by opening the database at its next version (#206). `onversionchange` closes the connection and the next write opens a fresh one, so another tab's upgrade is neither blocked nor fatal | queue (types only) |
| `src/triggers.ts` | `onShortcut(combo, handler)` and `onUncaughtError(handler, options)` — the two ways into the panel that need no button. Own entry point. Listeners only: never renders, never sends | fingerprint |
| `src/shake.ts` | `onShake(handler, options?)` — a `devicemotion` listener with gravity filtered out, three alternating threshold crossings in a second, a cool-down, and nothing measured while the page is hidden. Plus `requestShakePermission()`, the only thing that prompts, and only when the application calls it from a gesture. Own entry point. Listener only: never renders, never sends | triggers (the `ListenerHost` type alone, so nothing at run time) |
| `src/fingerprint.ts` | `fingerprint(report)` + `stableHash(text)` — one identity for a report, computed the same way in the browser and on the server. Imported by nothing in the core entry, so it is tree-shaken when unused | nothing |
| `src/react/boundary.ts` | `BugReportBoundary` (catches a render error, renders your fallback with a `report()`) and `createRootErrorHandlers` for React 19. No JSX — `tsc` alone builds this package | send, fingerprint |
| `src/registry.ts` | Five slots: `initBreadcrumbs`, `initNetwork`, `initPerf` (twice, for the timings and the storage snapshot) and `attachRrweb` register getters, `send.ts` reads them. Keeps the core free of the recorders | report-core (types) |
| `src/send.ts` | `buildReport`, `sendReport` — framework-agnostic; failure observers get a separate one-second completion budget before the original error is rethrown | capture, console-buffer, report-core |
| `src/html-to-image.ts` | The one file that imports `html-to-image`, with a dynamic `import()` so it is a chunk of its own, downloaded by the first capture. The import is also the renderer's `load`, which `captureScreenshot` awaits before it masks the page | capture (types only) |
| `src/locales.ts` | `Locale` type + en/da/sv/nb/de/nl/fr/es, `resolveLocale`, `sentLine` — the optional `messages.sentWithId` with its `{id}`, and the one place that knows what `{id}` means, which is how the panel and the four adapters say the same sentence without the panel importing the state machine. `enMessages` is separate so the hook does not drag every locale in. `resolveLocale` takes the map to look in as its third argument, so a merged map reaches the optional languages without the default one growing, and looks the tag up with `Object.hasOwn` because a `?lang=__proto__` off the URL would otherwise be answered with `Object.prototype` | nothing |
| `src/locales-extra.ts` | it/pl/pt/fi/uk and `localesExtra`, in the same `Locale` shape. Own entry point, imported by nothing — a locale is data and data is carried whole, so the five would otherwise be in every bundle that shows a panel. `pt` is European Portuguese and `pt-BR` resolves to it through the region-dropping `resolveLocale` already does. Neither script-tag build carries it | locales (the types alone, so nothing at run time) |
| `src/report-state.ts` | `createReportState(options)` — the form as a state machine with no framework in it: `getState`, `subscribe`, `actions`, `setOptions`, `destroy`, plus `statusText`. The four adapters are bindings over it. Overlapping `submit` calls for the same draft share one promise and delivery result (#132). Reset and destroy detach pending submissions without aborting original delivery or queueing; late results cannot update the replacement draft or call `onSent`. `attachScreenshot` takes a picture from `bugbottle/region` with its region and element, so the overlay is never imported here | capture, element-picker, send, queue (types), locales, report-core |
| `src/react/` | `useBugReport` hook — `useSyncExternalStore` over report-state | report-state, report-core |
| `src/vue/` | `useBugReport` composable — refs and computeds over report-state, `vue` an optional peer (>=3). Own entry point | report-state, report-core |
| `src/svelte/` | `createBugReport` — a readable store (the contract implemented here, not imported) plus the actions, `svelte` an optional peer (>=4) and only for its `Readable` type. Own entry point | report-state, report-core |
| `src/solid/` | `createBugReport` — one signal over the machine, everything else an accessor over it, plus the actions; `onCleanup` unsubscribes with the owner, `solid-js` an optional peer (>=1.8). Own entry point | report-state, report-core |
| `src/annotate.ts` | `createAnnotator(canvas, dataUrl, options)` — rectangle, arrow and blur over the attached picture, undo, pointer and keyboard input, `toDataUrl()`. A drag belongs to the pointer that began it, and only that pointer's `pointerup` keeps the shape: cancel, lost capture, Escape, `clear` and `destroy` go through `endDrag` and drop it (#223). Own entry point. The blur pixelates by reading the region back out of the canvas, so the original pixels leave with it. No strings: the panel supplies the labels | nothing |
| `src/region.ts` | `captureArea(render, options)`, `captureElement(render, options)`, `captureRegion(render, mode, options)` and `selectArea(options)` — a screenshot of an area the reporter drags or of the box around an element they click, plus the pure geometry (`normaliseDrag`, `computeCropBox`, `chooseRegionPixelRatio`). Own entry point, handed to the panel as `region` and to the form state through `attachScreenshot`, so neither imports it. The overlay is a host with a shadow root carrying `data-bugbottle` (never in a picture, never pickable): a named dialog that takes focus for the drag, a pass-through layer for the pick. The page is rendered through `captureScreenshot` at the device pixel ratio, lowered under `MAX_REGION_CANVAS_PIXELS` (Safari on iOS draws nothing on a canvas over 16 777 216 pixels), and **the crop scale is read off the rendered picture, never assumed** — a renderer that shrank its canvas still crops the right pixels. The root's box and that ratio are measured inside the capture queue, when the render starts, so a page that changed while the capture waited is cut out by its new size. The full render is not held to the size limit; the crop is, at 1, 0.5 and 0.25 before `ScreenshotTooLargeError` | capture, element-picker, report-core |
| `src/ui/` | `mountBugbottle` — optional shadow-DOM panel over the same core; themed via `--bb-*` vars. The corner offsets are `--bb-offset-x`/`--bb-offset-y` too, the trigger and the dialog are the shadow parts `trigger` and `panel`, `extra` may be a function read once per send, and `onSent` gets the report beside the id. `open({ message })` seeds the text box for a caller that already knows why it is opening (a framework's error hook), clipped to `MAX_MESSAGE_LENGTH` and never over a draft; `openOnError`'s own prefill goes through the same line, so the two cannot drift | everything above |
| `src/scrub.ts` | `scrubReport` + `BUILTIN_SCRUBBERS`. Imported by nothing in the core, so it is tree-shaken when unused | nothing |
| `src/sign.ts` | `createSigner({ key, header? })` — the `sign` function `sendReport` takes, HMAC-SHA-256 over `<timestamp>.<body>` through WebCrypto, sent as `t=<ms>,v1=<hex>`. Plus `computeSignature` and `hmacHex`, which `src/server/handle.ts` verifies with, so both sides compute the digest the same way. Own entry point; imported by nothing in the core | nothing |
| `src/global.ts` | Entry for the IIFE `dist/bugbottle.js`: `window.bugbottle` + `data-*` auto-mount. Built by `scripts/build-iife.mjs` (esbuild), excluded from the tsc emit | everything |
| `src/global-slim.ts` | Entry for the second IIFE `dist/bugbottle.slim.js`: the same panel and the same eight locales without the annotator, the timings snapshot, the shake gesture and the network log. Reads the same attributes; `data-annotate`, `data-perf`, `data-shake` and `data-network` are ignored and warned about once on the console, in English, because that is a message to whoever wrote the script tag. Same build script, same settings, same version define; excluded from the tsc emit | global-shared, everything but annotate/perf/shake/network |
| `src/global-shared.ts` | `readOptions(data, endpoint)` and `bootstrap(autoMount, preflight?)` — the `data-*` reading and the boot the two script-tag entries have in common, written once so the full build does not grow when the slim one changes. `preflight` runs before the console is patched, so a developer message stays out of the ring buffer. Excluded from the tsc emit | breadcrumbs, console-buffer, locales, queue, scrub, sign, ui (types) |
| `src/sinks/` | Server-only delivery: `sendReportEmail` (Resend), `sendReportWebhook` (json/slack/discord), `createGithubIssue`, `createLinearIssue` (GraphQL, so a rejected mutation arrives as a 200 with `errors` and still throws), `jiraSink`, `gitlabSink`, `sentrySink`, `teamsSink`, `smtpSink` (all below), the shared `SinkError`. One `fetch` each — except the SMTP one, which is a socket — keys and URLs are arguments, never `process.env` | markdown, locales, report-core |
| `src/sinks/chat.ts` | `readReport(raw)` — the handful of things a chat message shows (title, message, facts, five console entries, selector, timestamp), read once out of an untrusted body — plus `clip` (which counts characters rather than UTF-16 units, so a clip never leaves the lone surrogate that draws as U+FFFD), `resolveUrl` and the `ChatSink`/`ChatSinkContext`/`UrlFrom` types the three chat sinks share. A data URL is never a picture address: neither service will fetch one | report-core |
| `src/sinks/email.ts` | `renderReportEmail(report, options)` — subject, intro, Markdown and HTML for both mail sinks, internal and exported from no entry. Fixed-layout presentation tables with inline styles; the `<style>` block holds only dark mode and the phone padding, because a client may drop it. No remote image, so opening a report tells nobody. Every string is escaped, and only an http(s) `screenshotUrl` and the caller's own `facts` may be links. Lists stop at the newest ten and element and storage lines are clipped; the finished HTML is then measured in UTF-8 bytes and rendered again with 5, 2 and 1 entries while it is over 100 kB, because a report's limits are in characters and an escaped one can be six bytes. That keeps a report filled to its limits under the 102 kB Gmail cuts at, in any script; only the caller's own `facts` and `screenshotUrl` are unbounded. A code span is a bare `<code>` for the same reason. `tests/email.test.ts` holds the size with eight fill characters | chat, locales (types), markdown, report-core |
| `src/sinks/slack.ts` | `slackSink(options)` — a factory returning a `ReportSink` that posts one Block Kit message per report to an incoming webhook: header, escaped `mrkdwn` message, up to ten fields, fenced console, `image`, `context`, an "Open report" button. `buildSlackMessage` builds the body without sending it, and `escapeSlack` is the `&`/`<`/`>` escape. Every limit clips, none fails | chat, error |
| `src/sinks/discord.ts` | `discordSink(options)` — the same over one embed: title, description, colour by report type, fields, `image`, `url`, `timestamp`, footer. `buildDiscordMessage` builds the body. The 6000-character embed budget is spent on the description last, because the facts are what somebody triages from | chat, error, report-core (types) |
| `src/sinks/teams.ts` | `teamsSink(options)` — one Adaptive Card per report on a Microsoft Teams **Workflows** webhook; the Office 365 connector webhooks are retired, so the card travels inside a Bot Framework message (`{ type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content }] }`) rather than on its own. Schema 1.5: bold title, the message as a wrapping `TextBlock`, a `FactSet`, five console entries in a monospace `TextBlock`, `Image`, a subtle time-and-selector line, `Action.OpenUrl`. `escapeTeams` turns every string into plain text, *after* the clipping so a clip cannot leave a stray backslash. Workflows answers 202, so every 2xx is a success — except a 200 whose body opens with `Webhook message delivery failed`, which is how a retired connector webhook refuses, and which would otherwise be logged as a delivery. `webhookUrl` goes through `new URL` at construction, so a mistyped credential fails where it was configured rather than inside a `fetch` error that quotes it. The 28 kB a webhook accepts is a hard refusal rather than a clip, so `buildTeamsMessage` measures the JSON and, while it is over, drops the console, then facts from the back, then — only when the *floor*, the same card with nothing clippable left in it, is still over — the screenshot address and the button, and then clips the message; no validated report reaches it on its own, only a long stored-screenshot address can, and an address cannot be clipped, which is why it is measured against the floor rather than against the card as it stands. The comment at the top names the date the schema and the cap were checked | chat, error |
| `src/sinks/jira.ts` | `jiraSink(options)` — one Jira Cloud issue per report over REST v3, basic auth from `email:apiToken` encoded UTF-8 safe. The only sink that does not send Markdown: v3 takes the Atlassian Document Format, so `buildJiraDescription` builds the node tree — paragraph, bullet list of facts and the element, code block of the console — from the report rather than by parsing `toMarkdown` back. A newline in a paragraph is a `hardBreak` node, never a newline inside the `text` node, which is what ADF has no shape for. `messageFromJiraBody` joins `errorMessages` and the per-field `errors`, which is how a refused create names the field. No attachments: those are a second multipart request. The comment at the top names the doc date it was checked against | chat, error, report-core |
| `src/sinks/gitlab.ts` | `gitlabSink(options)` — one GitLab issue per report, the Markdown from `toMarkdown` verbatim, the token in `PRIVATE-TOKEN`. `host` defaults to gitlab.com so self-hosted is one option; a namespaced `projectId` is URL-encoded into the one segment and labels are comma-joined, which is the shape the API takes. `messageFromGitlabBody` reads the flat message, the object keyed by field and `error` alike, because GitLab answers 404 rather than 403 for a project a token cannot see | chat, error, markdown |
| `src/sinks/smtp.ts` | `smtpSink(options)` — one mail per report over one connection, spoken to a mail server directly on `node:net`/`node:tls`: EHLO, STARTTLS when it is offered, AUTH PLAIN or LOGIN, MAIL/RCPT/DATA, QUIT, with a deadline on every phase rather than on the conversation. Context cancellation closes the active transport, including a pending TLS upgrade, and rejects before opening a connection when already aborted. The only sink that is not an HTTP API and the only Node-only one; nothing else in `bugbottle/server` imports it, so the entry still bundles without `node:net`. `buildMessage` is RFC 5322 with `foldHeader` (fold at a space, never through a token, CR and LF stripped so a `Reply-To` read off the report cannot smuggle a `Bcc`; an address header has only its display name encoded, because an RFC 2047 word is a phrase and a `From` that is all phrase has no address in it, and an encoded word is split at the 75 characters RFC 2047 §2 allows), `dotStuff` (RFC 5321 §4.5.2, the first line included) and a `multipart/alternative` of the report as `text/plain`, as `text/markdown` and, last because the last is preferred, as `text/html`. A part is 7bit while it is ASCII and quoted-printable otherwise, never base64: the `×` in a viewport size must not make the whole body unreadable on the wire — and a base64 body would make dot-stuffing dead code. **AUTH over an unencrypted connection is refused** unless `allowInsecureAuth` is set, and no credential ever reaches an error message. `requireTls` refuses the *report* on the same terms — a stripped STARTTLS is a line missing from an unauthenticated EHLO reply, and an account with no credentials would otherwise notice nothing — defaulting to true on port 587 and wherever credentials are set. The deadline is on the writes as well as the reads: a server that stops reading says nothing at all. `SinkError` carries the server's reply code and line; `SMTP_NO_REPLY` (0) is the status when there was no reply at all | chat, email, error, locales, markdown, report-core |
| `src/sinks/sentry.ts` | `sentrySink(options)` — one envelope per report on a DSN's ingest endpoint, Sentry, GlitchTip and Bugsink alike. Takes the DSN apart, builds the event (message, level, tags, `contexts.feedback`, the three recorders as one sorted breadcrumb timeline, elements in `extra`) and the attachment item for the screenshot, then POSTs the bytes with `X-Sentry-Auth`. `buildSentryEvent` and `buildSentryEnvelope` are exported; `SentrySinkError` carries `retryAfter` and `X-Sentry-Rate-Limits`. The comment at the top names the doc version it was written against, and the three places it knowingly departs from it | chat, error, report-core |
| `README.md` | The quickstart npm and GitHub show: pitch, install, panel, script tag and links, all before line 50, and the whole file under 40 kB because it ships in the package. Anything longer belongs in the reference. `tests/readme-snippets.test.ts` holds both limits | nothing |
| `docs/reference.md` | The documentation: the one source of every `/docs/` page but the changelog. English, one `##` per page | nothing |
| `site/` | The landing page (EN + DA), static, served by nginx from `site/Dockerfile` on Dokploy. Not part of the npm package | dist (at image build) |
| `site/playground.js` | The theme playground on `/docs/languages-and-branding/` alone: labelled controls over a real panel mounted with `trigger: false` into an `inert` stage, printing the `mountBugbottle({ theme })` call and the CSS block. Vanilla JavaScript, loaded through the `PAGE_SCRIPTS` hook in `scripts/build-docs.mjs` (keyed on the slug). It has no list of `--bb-*` names of its own: the build reads them out of the reference's table and writes them onto the controls, and fails when a control names a `theme` key the table does not list. No inline style anywhere — `style.setProperty` on the host, `data-pos` and `data-scheme` beside it. It prints only the keys the reader moved, measured against the values it read off the panel at mount, so a copied block leaves `scheme: "auto"` alone; `scripts/a11y-site.mjs` asserts that, being the only place a browser runs this file | dist, docs.css (at run time) |
| `site/fonts/` | The four woff2 faces the site is set in — Newsreader 600, Source Sans 3 400/400i/600, latin only. Taken from Google Fonts and **served from this host**: the visit counter is the only other host a page may contact, so a `fonts.googleapis.com` link is not an option. `site/README.md` has the recipe | nothing |
| `site/docs/` | **Generated, never committed.** One page per `##` section of `docs/reference.md`, written by `scripts/build-docs.mjs` (marked, pinned) in the Dockerfile's `node:22-alpine` builder stage, plus `search.json`, the index the sidebar's search field fetches on first focus. `docs/reference.md` is the only copy of that text; a new `##` section must be placed in the script's `GROUPS` or the build fails, and so does a heading that slugifies to the same name as another one, which used to lose a whole section to `new Map` without a word, and so does a `PAGE_SCRIPTS` key naming a slug no section has, which used to drop the playground off a renamed page in silence | docs/reference.md (at image build) |
| `site/docs/changelog/` | **Generated, never committed**, by the same run: `CHANGELOG.md` as a page, one `<h2>` per release anchored at the version with hyphens for dots (`#0-9-0`), the list of releases above the first one, and the `<h3>` headings under a release deliberately without ids. Listed under About beside the comparison, through the same `extras` array, because it is not a reference section either. Both landing pages' version stamp links to the current release's anchor, and `scripts/release.mjs` moves that link with the version | CHANGELOG.md (at image build) |
| `site/compare/`, `site/da/sammenlign/`, `site/sitemap.xml`, `site/robots.txt`, `site/llms.txt` | **Generated, never committed**, by the same `scripts/build-docs.mjs` run. The comparison pages come from `site/compare.md` and `site/da/sammenlign.md` — every vendor claim links its source and the figures are dated; the sitemap lists every URL with `hreflang` alternates on the three bilingual pairs | site/compare.md, site/da/sammenlign.md (at image build) |
| `site/da/kom-i-gang/` | **Generated, never committed**, by the same run, from `site/da/kom-i-gang.md`: the one Danish way in — three routes to a first report (the pinned jsDelivr script tag, the WordPress plugin, a bundler with the React/Vue/Svelte/Solid hook), the privacy part in Danish, and links into the English reference. A `STANDALONE` entry with no `otherUrl`, so it claims no `hreflang`: `/docs/install/` is the nearest English page and is not the same page. `indexed: false` keeps it out of `site/docs/search.json`. `scripts/release.mjs` edits the Markdown so its script tag names the current version, and `scripts/a11y-site.mjs` audits it | site/da/kom-i-gang.md (at image build) |
| `site/da/privatliv/` | **Generated, never committed**, by the same run, from `site/da/privatliv.md`: the Danish half of the reference's `## A privacy checklist`. Unlike "Kom i gang" it *is* the same page as its English twin at `/docs/privacy-checklist/` — same fields, same order — so the `STANDALONE` entry names an `otherUrl` and `TRANSLATED` in the script gives the English page its half of the `hreflang` pair. `SLUG_OVERRIDES` shortens the reference's own `a-privacy-checklist` to that URL, keeping the GitHub anchor intact. `tests/privacy-checklist.test.ts` pins both tables to the properties of the generated report schema | site/da/privatliv.md (at image build) |
| `site/self-hosted/` | **Generated, never committed**, by the same run, from `site/self-hosted.md`: the answer to "sentry alternative", "self hosted error tracking" and "open source error tracking" — the three queries in this field with the most commercial intent, and the one category the twelve framework pages and `/compare/` did not cover as a page. It answers the question honestly in the direction nobody else does: there is **nothing to self-host**, because the server half is two exports and a route the reader already has. Three ways to receive a report (a route in the app they run, `examples/inbox` in a container, the WordPress plugin), the operational numbers taken from constants in the code rather than estimated, the same five receiver-side traps the framework pages found once each — collected here because they are properties of the reader's deployment and not of the framework — and an explicit list of what they do not get. English only, so the `STANDALONE` entry has no `otherUrl`; linked from the BugPin paragraph in `/compare/`, which is the row a "self hosted" query arrives on | site/self-hosted.md (at image build) |
| `site/support/` | **Generated, never committed**, by the same run, from `site/support.md`: what a donation goes to, what it does not buy, and how to help without money. English only, like the changelog, so the `STANDALONE` entry has no `otherUrl` and the sitemap entry carries no alternates; the Danish landing page's footer links to it with `hreflang="en"`, and the same Stripe payment link is in `.github/FUNDING.yml`. One link to the payment page, and the site says out loud that a donation unlocks nothing in the product, because the alternative to a support page in this field is a reader concluding there is a plan being kept secret. Linked from the README, the reference's "Who makes it", the footers of both landing pages and the About group in `scripts/build-docs.mjs` | site/support.md (at image build) |
| `site/privacy/`, `site/terms/`, `site/da/privatlivspolitik/`, `site/da/vilkaar/` | **Generated, never committed**, by the same run, from the Markdown of the same names: the site's own privacy policy and terms, as two `hreflang` pairs, linked from every footer. Not the privacy checklist, which is for somebody installing the library. They describe what `site/visit-counter.js`, the Umami tag and the donation link really do, so a change to any of those changes both languages in the same commit | site/privacy.md, site/terms.md, site/da/privatlivspolitik.md, site/da/vilkaar.md (at image build) |
| `site/404.html` | The page nginx answers a missing address with, still status 404. Written by hand in English with a link to the Danish front page; the header and footer are the landing page's | style.css (at run time) |
| `scripts/json-ld.mjs` | The structured data `scripts/build-docs.mjs` puts in every generated page's `<head>`: `breadcrumbList`, `softwareSourceCode` (the documentation index alone, read out of `package.json`) and `jsonLdScript`, which escapes `<`, `>` and `&` the JSON way because entities are not decoded inside a script element. A data block, so the CSP needs nothing for it. `tests/docs-links.test.ts` | nothing |
| `scripts/hash-assets.mjs` | Runs last in the `docroot` stage of `site/Dockerfile`: gives every stylesheet, script and font the pages load a content hash in its name and points the pages at it, so nginx can serve them `immutable` for a year. Fonts before the stylesheet that names them. A page that loads a local file it did not hash fails the build. The files in `site/` keep their plain names. `tests/hash-assets.test.ts` | nothing |
| `site/visit-counter.js` | The hooks around the Umami tracker: the query scrub, the link and download events, and the campaign source. The `utm_*` tags in the current page's address, never stored in the browser, go onto the donation link with a `client_reference_id`, and name the `kilde` of the `checkout-klik`, `github-klik` and `npm-klik` events. Site only, never in the package | nothing |
| `src/server/` | Re-exports of report-core, markdown and the sinks for `bugbottle/server` | report-core, markdown, sinks |
| `src/server/handle.ts` | `handleReport(request, options)` — `Request` in, `Response` out: 405 for anything but POST, authorise, body cap and body deadline, the optional HMAC `signature` check over the raw text, every validator, `extra`, scrub, screenshot policy, `store`, ordered sinks under a per-sink deadline. Plus `ValidatedReport` and the `toResend`/`toWebhook`/`toGithub`/`toLinear` sink helpers. The replay cache is bucketed by the *signed second* and bounded inside each one (128 digests, 640 seconds), because the signing key is public: a flood of valid signatures must not be able to evict an honest digest dated any other second. `signature.store` (`has`/`add(digest, expiresAt)`) replaces it with a shared one; `t=` is `/^\d{1,16}$/` and the digest is verified over the timestamp as it was sent. The same seam twice more, for the fleet that wants one answer: `rateLimit.store` (`hit(key, windowMs)` → the count) and `dedupe.store` (`get`/`set(key, entry, expiresAt)`, expiry the store's job). Both check what the store answered with before believing it — a finite number from `hit`, an entry shape from `get` — because a raw `"3"` or a bare string compared with `>` or read as an entry would switch the limit off, or make every report a duplicate, without a word. Both fail **open** through `onError` — an honest report is never refused because a shared store blinked — where the replay store fails closed. The rate limit keys on `clientAddress(request, remoteAddress, trustProxy)` and nothing else: the connection address the runtime handed in, unless `trustProxy` says a forwarding header may name the caller — `true` the last `X-Forwarded-For` entry, `{ hops: n }` n in from the right, `{ header }` a platform's own. It defaults to `false` because reading a header unconditionally is not a limit, and a chain shorter than `hops` falls back to the connection rather than reaching left towards the caller. `onDecision` is called once per request with `{ id?, status, reason, address, fingerprint?, at }` — every `respond` in the function goes through one `decide`, which is what stops a status added later from skipping the hook, and the CORS preflight is the one request it says nothing about; the eleven reason words are `stored`, `accepted`, `duplicate`, `not-post`, `rate-limited`, `unauthorised`, `too-large`, `timeout`, `bad-signature`, `invalid` and `error`, a custom `respond`'s status is read back off the response it built, the address is the `trustProxy` one, and the decision carries the fingerprint but nothing out of the report. A hook that throws reaches `onError` and changes no answer. Dedupe keys on the report's fingerprint and is not affected; without `dedupe.store`, equal reports that overlap in one process wait for the first one's answer (#164) | report-core, markdown, scrub, sinks |
| `src/server/file-store.ts` | `fileStore({ dir, maxReports?, maxTotalBytes?, maxAgeDays?, screenshots? })` — the `store` function `handleReport` takes, backed by a directory, plus `list()`, `read(id, { screenshot? })`, `remove(id)`, `prune()` and `refresh()`. `maxAgeDays` is retention and `prune()` is what applies it — age first, then the cap, answering with how many reports went; off by default and scheduled by nobody, so `examples/inbox` runs it at start and hourly behind `RETENTION_DAYS`. It is safe beside a concurrent `store` (the same in-place splice the cap uses), walks the directory on its first call so an earlier run's reports are pruned too, leaves an unparseable `receivedAt` for the cap rather than guessing at its age, and deletes nothing whose name is not `<time>-<id>.json` for its own id — a file the store did not write is never touched. One JSON file per report named `<receivedAt>-<id>.json` with the decoded PNG beside it as `<id>.png`, an index built by one walk on the first call that needs it — one walk, shared by every caller that arrives before it finishes, and never replaced afterwards, only added to and spliced from, because a write holds it across an `await` — and kept up to date by every write and delete, and `maxReports` and `maxTotalBytes` (500 MB by default, JSON and pictures; the newest report is always kept) deleting the oldest first. The built-in 500 MB is lifted, with one `console.warn`, when the first walk finds the directory already over it and `maxTotalBytes` was not given (#253): decided afresh at every start, no saved state. The sizes live in a map beside the index, never on the entries `list()` hands out. An entry `read` finds nothing behind is dropped from the index there and then, because a listing that lies is a link answering 404 for the rest of the run; `list()`, `read().entry` and `refresh()` return independent entry snapshots so callers cannot mutate the index; later writes and deletions leave earlier snapshots unchanged. `refresh()` is the deliberate re-walk, splicing the same array rather than replacing it, for a directory something else has written to; ids this process stored or removed during the walk keep their live entry and size (`writing`, `scans`). The only module under `src/server/` that reaches for Node, and nothing the validators reach imports it, so the validator-only bundle still mentions neither `node:fs` nor `readFile`. Every write is a tmp file renamed into place, so a crash leaves a `.tmp` nothing lists rather than half a report; an id is matched against the `randomUUID` shape **before** a path is built, and the `receivedAt` that is the other half of the name keeps only the characters a timestamp is made of, which together are the whole traversal defence; a picture is signature-checked in its bytes before it is written under a `.png` name, and a failed one is dropped while the report is stored | report-core, handle (types only) |
| `src/server/express.ts` | `expressHandler(options)` — builds a web `Request` from an Express `req` and writes the `Response` back, counting and streaming-decoding a raw body itself. Structural types, no `@types/express`. A signed route mounted behind `express.json()` cannot be verified at all, so it calls `onError` once per handler naming the parser and answers the same 401. It passes `req.socket.remoteAddress` (then `req.ip`) in as `remoteAddress`, so `trustProxy` is the one setting deciding what the rate limit counts — reading `req.ip` first would trust Express's own `trust proxy` behind our back | server/handle |
| `src/server/fastify.ts` | `fastifyHandler(options)` — the same translation for a Fastify `(request, reply)` route, and the reason a Fastify app needs an adapter at all where Hono (a fetch handler) does not. Structural types, no `fastify` dependency. Two Fastify traps make it more than the Express file with the names changed, both read out of `fastify@5.12.5`: **the default `bodyLimit` is 1 048 576, four times smaller than `DEFAULT_MAX_BODY_BYTES`, and the JSON parser refuses an over-limit body with `FST_ERR_CTP_BODY_TOO_LARGE` before the route runs** — so a report with a screenshot is a 413 in Fastify's own error shape and this adapter never sees it, which is why the page tells the reader to raise `bodyLimit`; and **a signed route cannot be mounted behind the default parser at all** (it is registered in the `ContentTypeParser` constructor, so unlike Express there is no not-mounting-it way out) — a `{ parseAs: "string" }` parser is the escape, and its string result is taken verbatim so the verified bytes are the signed ones. `request.ip` only exists on an instance that set `trustProxy`, so the socket goes first there for the same reason it does in `express.ts` | server/handle |
| `scripts/build-schema.ts` | Generates `dist/report.schema.json` from `BugReport` with ts-json-schema-generator, switches the dialect to 2020-12, applies the `MAX_*` limits, and serialises with sorted keys so the committed dist is stable. Run by `npm run build` after tsc; `tests/schema.test.ts` imports it rather than reading the built file | report-core |
| `scripts/build-openapi.ts` | Generates `dist/openapi.json`, an OpenAPI 3.1 description of the report endpoint, from the schema above (3.1 is a superset of 2020-12, so the `$defs` move into `components/schemas` and only the `$ref` targets are rewritten) and from `handleReport`'s answers. Sorted keys like the schema, and run by `npm run build` straight after it; `tests/openapi.test.ts` imports it and exercises the handler for every status it can answer, per operation rather than pooled across the path item. It must lint clean under the pinned Redocly (CI runs it after the build), which is why the identifier is `x-bugbottle-id` rather than a root `$id` — 3.1 closes the root object — and why `servers` is present with the one honest entry, `/` | build-schema, sign, server/handle |
| `scripts/chrome.mjs` | `findChrome()` and `loadPuppeteer()` — the one answer the five browser scripts share. `CHROME_BIN` then `CHROME_PATH`, then the runner's `/usr/bin/google-chrome`, a distribution Chromium, macOS and Windows, then the same names on PATH; `puppeteer-core` from this repository or from the global root. Nothing downloads a browser | nothing |
| `scripts/smoke-packed.mjs` | Packs and installs into a temporary Node 18 consumer with no peers or dev dependencies, then runs `scripts/fixtures/packed-consumer.mjs` over emitted public entries, JSON contracts and a server validation/store round trip. The reusable `min-node-smoke.yml` workflow runs it on the dist that CI's `build` job uploaded and gates both CI and publishing | npm-pack, installed package only (fixture) |
| `scripts/smoke-frameworks.mjs` | The packed `expressHandler` and `fastifyHandler` on real Express and Fastify servers on localhost: storage, signatures, parser limits, CORS. `npm run smoke:frameworks`, on Node 22 and 24 in CI's `frameworks` job. The frameworks are pinned dev dependencies | npm-pack, dist (at run time) |
| `examples/workers/`, `scripts/smoke-workers.mjs` | A receiver for Cloudflare Workers, bundled from the packed package and run in a pinned local `workerd` without Node compatibility. `npm run smoke:workers`, in CI's `workers-smoke` job. `workerd` has an install script, which is why CI installs with `--ignore-scripts` | npm-pack, dist (at run time), esbuild |
| `scripts/npm-pack.mjs` | `packedFilename(json)` — the tarball `npm pack --json` wrote, out of the array npm 11 and older print or the object keyed by package name npm 12 does. Read by both packed-consumer smokes and by `examples/forms/server.mjs` | nothing |
| `scripts/shard.mjs` | `shard(items, argv)` — the part of a list `--shard 2/3` asks for, every third item from the second. A part that cannot exist throws, because auditing nothing would be a green run. `tests/shard.test.ts` also holds that `ci.yml` names every part | nothing |
| `scripts/check-release-ref.mjs` | Requires tag and manual releases to select the package version tag, resolving to the exact release SHA and checkout. Publication also depends on the complete reusable CI workflow | package.json, git |
| `scripts/a11y-audit.mjs` | Serves `dist/` on a scratch page, mounts the panel and runs the pinned `axe-core` over eleven states through `puppeteer-core`, two of them with the forced-colours palette, one with `prefers-reduced-motion: reduce` and one on a phone, where it measures the fields and controls, then photographs the forced-colours one and reads pixels out of the picture, and reads the computed durations out of the reduced-motion one. The first half of `npm run a11y`; not part of `npm run check`, because it needs a browser, but CI's `browser` job runs it on every push and pull request | dist (at run time), chrome |
| `scripts/a11y-site.mjs` | The same audit aimed at the pages rather than the widget: both landing pages, the documentation index, one deep documentation page, the search field on results, the theme playground with four controls moved, the two comparison pages, the Danish getting-started page, the changelog, the support page, the policy and the terms in both languages, the 404 page, and the landing and deep documentation pages again under `prefers-reduced-motion: reduce`, in both colour schemes — forty-two runs — failing on a console message as well as on a violation. The second half of `npm run a11y`; needs `npm run build:docs` first, and runs in CI's `browser` job as three parts with `--shard` | shard, site, dist (at run time), chrome |
| `scripts/motionless.mjs` | `movingElements(tab)` + `reportMotion(label, moving)` — the reduced-motion check both audits make, in one place because both ask the same question. Walks the document and every open shadow root and returns a line per element whose `transition-duration`, or a running `animation-duration`, is above zero, plus one for a document that still scrolls smoothly. axe has no rule for motion, so this is the only thing that would notice | nothing (runs inside the page) |
| `scripts/capture-panel.mjs` | The hero pictures: the real panel, opened on the real page, clipped whole at 2x with the page behind it hidden, from `/` and again from `/da/` (where the panel speaks Danish), each as WebP and as an indexed PNG under a 50 kB budget. `npm run shot:panel` | site, dist (at run time), chrome |
| `scripts/landing-check.mjs` | The first screen of both landing pages at 390x844 and 1440x900: the install command and a copy button that copies, the star, plugin and Marketplace links, and nothing under the demo's corner button, on arrival and back at the top. The hero's button opens the panel, and recovers from a dropped network, also in a browser that will not import a failed module twice. Then every target at 390 px at 44x44 or more with no two overlapping, offenders listed. The third part of `npm run a11y`, on a runner of its own in CI's `browser` job; `--origin` aims it at a running container | site, dist (at run time), chrome |
| `scripts/render-og.mjs` | `site/og.png` from `site/og.svg` at 1200x630, with the two faces loaded as data URLs and `document.fonts.ready` awaited before the shutter. `npm run shot:og` | site (at run time), chrome |
| `scripts/annotate-smoke.mjs` | The pixel proof of the blur in a real Chrome: paints a noisy picture, drags a blur and a rectangle over it, decodes the export and checks that every block in the region is flat, none of them is the original, and nothing outside changed. `npm run smoke:annotate`, and the last step of CI's `browser` job | dist (at run time), chrome |
| `scripts/csp-smoke.mjs` | The panel and the area overlay under `default-src 'self'; style-src 'self'; script-src 'self'` in a real Chrome: computed styles, a delivered report and no violation; then with a renderer, where only `img-src` may be refused and the report still goes out, and with `img-src data:`, where the picture is in the report; and with the screenshot library's download refused, where the report goes without one and a reload brings pictures back. `npm run smoke:csp`, in CI's `browser` job | dist (at run time), chrome |
| `scripts/queue-idb-smoke.mjs` | Real IndexedDB queue persistence with a PNG across closing/reopening a page, concurrent two-page enqueues and successful flushes without duplicate delivery. Unique database, cleanup on failure, phase and browser diagnostics, 60-second deadline. `npm run smoke:queue-idb`, in CI's `browser` job with a two-minute step timeout | dist (at run time), chrome |
| `scripts/region-smoke.mjs`, `scripts/mask-pixels.mjs` | Area and element PNG pixels at DPR 1 and 2, then masking: one synthetic secret changes at a time, the masked pictures must be identical and the unmasked ones must differ. Looked at in html-to-image's PNG **and** in what Chrome paints while masked, because html-to-image draws a scrolled box from the top and another renderer may not. `npm run smoke:region`, in CI's `browser` job | dist (at run time), esbuild, chrome |
| `scripts/keyboard-picker-smoke.mjs` | Picking with real key events in Chrome: a heading and an image from the panel, order, skipped elements, no activation of the page, focus afterwards, axe on the instructions, and the element mode of `bugbottle/region`. `npm run smoke:keyboard-picker` | dist, chrome |
| `scripts/engines-smoke.mjs` | The packed panel in Playwright's Firefox and WebKit: focus, sending, and an offline report delivered once after a reload, from `localStorage` and from IndexedDB. Engine coverage, not proof about Safari or a physical iPhone. `npm run smoke:engines [-- firefox\|webkit]`, and one CI job per engine. `playwright-core` is a pinned dev dependency, and the browsers are installed separately | npm-pack, dist (at run time), esbuild |
| `scripts/sizes.mjs` | Every size the README and the documentation publish, as a list of claims (file, the words around the number, the bundle), checked against bundles of `dist/` within 0.1 kB; `-- --write` puts the measured numbers in. `npm run check:sizes`, part of `npm run check`. A size written into a document is added to `CLAIMS` in the same change. Not the landing pages. `tests/sizes.test.ts` holds the check itself | dist, esbuild, gzip |
| `scripts/measure-sinks.mjs` | The "Server bundle" column of the reference's sinks table: packs the package, installs the tarball in a scratch project with the pinned esbuild, bundles one entry per sink with the recipe from `ci.yml` (`--bundle --minify --format=esm --platform=node`) and gzips each. Prints the rows and the date. Dev-only and deliberately outside `npm run check` — it wants the network and about a minute; run it after `npm run build` when a sink changes | dist (packed at run time) |
| `scripts/api-table.mjs` | The "Every export" half of `docs/api-audit-1.0.md`, generated from the build: `package.json#exports` names the entry points, the TypeScript checker names what each exports, and the declaration each name resolves to says which `src/` file it came from. `node scripts/api-table.mjs` after a build; it rewrites everything under that heading and leaves the prose above it alone. From 1.0 that table is the API contract, so regenerate it in the same change that moves an export | dist (at run time) |
| `scripts/measure-competitors.mjs` | The "Size in your bundle" cell for a competitor on `site/compare.md`: the one figure there that is not bugbottle's own, so it is measured rather than quoted from a bundle-size site. Installs the package in a scratch project with the pinned esbuild, bundles two entries with `ci.yml`'s recipe (`--bundle --minify --format=esm --platform=browser`), gzips each and prints the rows with the date and the installed version. Two entries on purpose, because one number would hide the decision: the bare `init` is what an application pays the day it adds the SDK, and the second adds `replayIntegration()` and `captureFeedback` — the bundle a user-feedback widget actually sits on. Pasted into the table, with the date moved in the same edit. Dev-only and outside `npm run check` like `measure-sinks.mjs`: it installs a megabyte of somebody else's package from the network, and the figure only moves when a major lands | npm (at run time) |
| `tests/` | `node:test`, run on the TypeScript source directly. `tests/report-fixtures.ts` holds the payloads shared by `handle.test.ts` and `schema.test.ts`. `tests/fuzz.test.ts` is "the server trusts nothing" as a test: a seeded, hand-rolled generator (no dependency) pushes hostile reports through every `normalise*`, `validateReport`, `collectExtra`, `scrubReport`, `toMarkdown` and `handleReport`, asserting that nothing throws, every output is inside its `MAX_*`, no output carries a null byte or a prototype the sender chose, and `handleReport` answers 400/413 rather than 500. `tests/docs-links.test.ts` builds the site in a scratch copy and follows every link that stays on it, the README's included. `FUZZ_ITERATIONS` (200, and 2000 in CI) and `FUZZ_SEED` are the two knobs; a failure prints both, and the case it found is written up beside it as a named regression test | |
| `action/` | GitHub Action (`mahope/bugbottle/action@main`) validating exported JSON reports. Zero deps, rules inlined from report-core; `tests/action.test.ts` pins them together | nothing |
| `examples/vanilla-js/` | No-build round trip: Node server + plain HTML form, serves `../../dist` | |
| `examples/inbox/` | Where reports land: `handleReport` → `fileStore` → `reports/<time>-<id>.json` + `<id>.png`, then a read-only list and detail behind one basic-auth password from `INBOX_PASSWORD`, refusing to start without it. The detail page renders `toMarkdown` through a tiny subset — structure read from the Markdown, every piece of text escaped first, so report text is never injected. Since #82 the storage is `fileStore` in the library rather than a copy here, so this file is routing, the password and the HTML; `MAX_REPORTS` (2000) is passed to it as `maxReports`, `MAX_TOTAL_BYTES` (unset, so `fileStore`'s own 500 MB) as `maxTotalBytes` and `RETENTION_DAYS` (unset, so off) as `maxAgeDays`, with `prune()` run at start and on an hourly `unref`'d interval; the three are read by `readLimit`, which refuses to start on anything but a plain number — #89, since the cap runs on a write and only a schedule empties an inbox nobody posts to. No `package.json` on purpose: `import "bugbottle/server"` self-references the root package, so `node examples/inbox/server.mjs` runs with nothing installed. `PORT`, `HOST` (loopback unless told otherwise) and `REPORTS_DIR` are read from the environment, and `GET /health` is public — `ok` and nothing else, because the platform's check runs before anybody has the password. Since #84 it also notifies through the library's own sinks from the environment alone: `NOTIFY_WEBHOOK` (`slackSink`/`discordSink`/`teamsSink`/`sendReportWebhook`, chosen by the URL's host or by `NOTIFY_KIND`) and `NOTIFY_SMTP_HOST`/`_PORT`/`_USER`/`_PASS`/`_FROM`/`_TO` (`smtpSink`). The example writes no delivery code, only the two addresses a sink cannot work out — `/r/<id>` and `/r/<id>.png` under `PUBLIC_URL`, since a sink runs with no request to ask — and a `WeakMap` from the report object to the id `store` answered with, which is the only place the id and the report meet | dist (at run time)  `TRUST_PROXY` picks the address the rate limit keys on behind a proxy (#90). `AUDIT_LOG=1` prints one JSON line per `onDecision` decision to stdout, and nothing out of the report (#94). |
| `examples/inbox/Dockerfile`, `compose.yml`, `.env.example`, `Caddyfile` | The example on a VPS: `node:22-alpine`, non-root, reports on a named volume at `/data`, the password from an env file and compose refusing to start without it, the published port on loopback because basic auth over plain HTTP sends the password every time. The build context is the repository **root** and the image is `package.json` + `dist/` + the two files of the example — the layout the self-reference resolves against — so nothing is installed at image build time; `npm pack` would carry the same `dist/` twice. Its README's "Deploy it" walks through Dokploy | package.json, dist, examples/inbox (at image build) |
| `scripts/check-dist.mjs` | The last step of `npm run check`: the committed `dist/` is both current **and complete**. The diff half is what `git diff --quiet -- dist` always answered; the untracked half is the one a diff cannot see, because `dist/` is in `.gitignore`, so a file the build produced lands untracked and only `git add -f` ever adds it. It came from `fastifyHandler`: `dist/server/fastify.js` was emitted and never added while the tracked `index.js` beside it has imported `./fastify.js` since, so a GitHub or jsDelivr install of `bugbottle/server` threw `ERR_MODULE_NOT_FOUND` on import — build green, tests green, diff clean, and `npm pack` packing a file that was on disk and not in the repository. The script runs `git ls-files` against a walk of `dist/` and prints the missing names with `git add -f` in the message, and prints one line and exits 0 outside a checkout, since a tarball has no committed dist to be out of step with | dist, git |
| `dist/` | **Committed** (force-added; `.gitignore` still lists it) so `npm install github:…#vX.Y.Z` and jsDelivr work without npm. Rebuild and `git add -f dist` in **every push to main** — CI fails when the build differs from the committed dist (a mixed dist once shipped a link-time SyntaxError) **or when the build produced a file nothing added**, which is `scripts/check-dist.mjs` and the reason a `git diff` guard is not enough on its own | |

Twenty-two entry points in `package.json#exports`: `.`, `./react`, `./vue`,
`./svelte`, `./solid`, `./server`,
`./html-to-image`, `./locales`, `./locales-extra`, `./ui`, `./breadcrumbs`,
`./network`,
`./perf`, `./annotate`, `./region`, `./keyboard-picker`, `./queue`, `./queue-idb`, `./triggers`, `./shake`,
`./sign`,
`./rrweb` — plus `./report.schema.json` and `./openapi.json`, which are data
rather than code.
`tests/exports.test.ts` pins that count: an entry added here without the
reference's API section and this paragraph following it fails the suite. Keep them separate:
a server bundle must never pull in DOM code, and a client bundle must never
pay for a module it did not import. CI enforces the first half: it bundles
`bugbottle/server` down to one validator and fails if that bundle passes 1024
bytes gzipped or if its minified text mentions `document`, `window.`,
`navigator` or `localStorage`. Every reporter-facing string goes through a `Locale`;
never hard-code English in `src/ui/` or the hook.

## Definition of done

A change is done when the code, its tests, **and its documentation** land
together: the section and API list in `docs/reference.md`, the README when the
quickstart or a number in it changes, `CHANGELOG.md` under Unreleased,
`docs/roadmap.md` ("Already shipped" moves when something ships), this file's
layout table and sizes, and CONTRIBUTING's budgets. Mads' standing rule
(2026-09-07): "Husk altid at opdatere readme.md og docs også". An issue is
not closed and a branch is not merged with the docs lagging.

## Rules that are not obvious from the code

- **Never import `html-to-image` outside `src/html-to-image.ts`.** Bundlers
  resolve every import they see, so an import anywhere else makes it a hard
  dependency for everyone. Verified empirically with esbuild; see CHANGELOG.
- **Masking mutates the live DOM, so it must always be undone.** A renderer
  clones the page inside itself, where we cannot reach the clone, so
  `applyMask` swaps values in the real document and `captureScreenshot`
  restores them in a `finally` that covers both render attempts. Anything added
  there must be restorable and must not throw on a root that is not an element:
  `tests/capture.test.ts` passes a bare object as the root.
- **Console recording fails open.** Reading an argument can throw, even through
  `instanceof`. Such an argument becomes `[Unserialisable]`, and the original
  console function is called whatever happens in the recorder (#194).
- **Screenshots fail open.** A failed or oversized picture turns the attachment
  off and explains why. It never blocks the report. The message is the
  valuable part.
- **The server trusts nothing.** Every field from the browser is
  attacker-controlled input about to hit storage. Validators clip lengths,
  strip null bytes (Postgres refuses them), and check the PNG signature in the
  decoded bytes, not the declared type. **A validator that reads a string
  through its own `if` and stores it is a field the other two rules never
  reached**, and `ts` was one: `Date.parse` looks like validation and is only a
  *shape* check, so it accepted a trailing null byte and a two-megabyte value,
  while the 500-character clip beside it on `message` never applied. Every
  string in `report-core` goes through `stripNullBytes(...).slice(0, max)` or
  through `normaliseTimestamp`, which is the one place a timestamp is read —
  three copies of "parse, then strip, then clip" is how the third one was
  forgotten. A fifth string needs the same question: *which of the three rules
  does this field skip, and does the check that replaced them actually bound
  anything?*
- **An assertion that cannot fail is worse than none, because it is reported
  as coverage.** `tests/fuzz.test.ts` asserted "no validator may leak a null
  byte" on `JSON.stringify(output)` — and `JSON.stringify` writes a null byte
  as the six characters `\u0000`, so the guard was green on every field on
  every iteration while a report carrying one reached storage. `assertNoNulDeep`
  walks the values instead. When a guard is added, prove it is **red** against
  the bug it describes before believing it: here, two mutations of
  `normaliseTimestamp` (the old body, and the old body without the strip) make
  it fail with the field named.
- **`log` and `debug` are not recorded**, and this is a feature. They are where
  stray user data ends up.
- **`maxEntries` is resolved, never used raw.** `slice(-0)` is the whole array
  and `slice(-NaN)` is too, so an unchecked `0` *removes* a ring buffer's bound
  rather than enforcing it — and in `bugbottle/queue` that means a storage key
  that only grows until the quota is refused and every report loses its
  screenshot. All four ring buffers (`console-buffer`, `queue`, `breadcrumbs`,
  `network`) therefore resolve it the same way through a local
  `resolveMaxEntries`: an explicit `0` keeps nothing, anything that is not a
  finite positive number falls back to the default. The helper is written out
  in each module **on purpose** — each is its own entry point and none may grow
  another's bundle — so a fifth buffer must copy it, not import it. The three
  *validators* that cap the same way on the server
  (`normaliseConsole`, `normaliseBreadcrumbs`, `normaliseNetwork`) had kept
  `slice(-maxEntries)` with the option resolved by `??`, which is the same
  defect one layer down: `toMarkdown(report, { maxConsoleEntries: 0 })` gave all
  fifty entries. They share one `resolveMaxEntries` and a `keepNewest` that
  trims from a start index, both in `report-core` — one module, so one copy is
  what they share rather than five to keep in step.
- **`collectContext` sends path + query only** — no origin, no fragment. The
  optional facts around it (language, timezone, screen, colorScheme, online,
  connection) are the whole list: no canvas, no fonts, no device enumeration,
  nothing that identifies a person beyond what the user agent already does.
- **A stack frame is a position, never source text.** `parseStack` keeps
  `file`, `line`, `col` and `fn` and nothing else, and no code anywhere reads
  the line it points at. Resolving a frame is the reader's job, with their own
  source maps; a report that carried source would carry whatever was on screen
  in that file.
- **Privacy text is load-bearing.** The "Please read this part" section, whole
  in `docs/reference.md` and opening the same way in the README, exists because
  a public media bucket once nearly exposed screenshots.
  Do not soften or shorten it.
- **No new control in `src/ui/` without a label and a locale string.** Every
  control the reporter can reach carries an accessible name, and that name
  comes from `UiTexts` in all eight languages — never a hard-coded English
  word, and never an icon on its own. The same goes for anything the panel
  announces: it is a locale string or it is not said. The panel is a dialog
  with a focus trap, so a control added outside `panel` is unreachable while
  it is open; check `tests/ui-a11y.test.ts` and re-run
  `node scripts/a11y-audit.mjs` (zero axe violations, eleven states).
- **Nothing in the panel may move under `prefers-reduced-motion: reduce`.**
  The state changes stay — the panel opens, the picture attaches, the status is
  announced — they just happen at once. A transition or animation added to
  `src/ui/` is therefore also added to the media block at the top of `CSS`, and
  a scroll a script asks for reads the media query itself, because no
  stylesheet can reach one. `scripts/a11y-audit.mjs` and
  `scripts/a11y-site.mjs` read the computed durations back out in that state
  through `scripts/motionless.mjs`; a duration above zero fails the run.
- **A byte cap is counted with `utf8Length`, never with `.length`.** A
  JavaScript string measures in UTF-16 code units and the network measures in
  UTF-8 bytes, so `.length` under-counts by up to three times for a report
  written in Chinese, Japanese or emoji, and over-counts nothing at all. Every
  `MAX_*_BYTES` in this library is about what goes over the wire: the replay cap
  in `report-core`, and `KEEPALIVE_MAX_BYTES` in `send.ts`, which compared
  `serialised.length` until 1.0.1 and so set `keepalive` on a 75 kB body — a
  request `fetch` refuses outright rather than send without the flag, losing the
  one report that path exists for. A fifth `maxBytes` must call the helper
  rather than reach for `.length`.
- **The contact field is off by default, everywhere.** `contact` on a report is
  personal data the application asked for, so nothing switches it on for
  anybody: not the panel, not the script tag, not an adapter. It is free text
  and no code validates it — only the Resend reply-to and Sentry's
  `contact_email` ask whether it looks like an address, and a line that does
  not is still delivered as a fact. `scrubReport` redacts it only when asked,
  and then whole.
- **Source files must not contain literal null bytes.** Use `\u0000` in code
  and `String.fromCharCode(0)` in tests. A literal NUL breaks tooling.

- **A requested picture is never dropped in silence.** Send in the panel waits up
  to `SHOT_WAIT_MS` for a render still under way, and `shotLost` puts the
  locale's `withoutScreenshot` under the confirmation when it had to go without.
  Everything that outranks a render goes through `dropRender`, which also ends
  that wait; a bare `shotRequest++` would leave Send hanging until the timeout.

## Commands

```bash
npm run check       # typecheck → test → build → check:sizes → docs → check:dist, in that order; run before "done"
npm test            # node --test on tests/*.test.ts (needs Node 22+)
npm run build       # tsc → dist/ (ESM + .d.ts + source maps) → report.schema.json → openapi.json → both IIFEs
npm run build:docs  # site/docs/ (the changelog included), /compare/, /da/sammenlign/, sitemap.xml, robots.txt, llms.txt; fails on an ungrouped, a ghost or a duplicated `##` section
npm run check:dist  # the committed dist/ is current *and* complete; the last step of check, and the answer to "is a file the build produced still untracked?"
npm run check:sizes # the published sizes agree with the build; `-- --write` corrects them
npm run a11y        # axe-core over the panel and the site pages, then the landing pages' first screen, in a real Chrome; needs a build and build:docs first
                    # CI's `browser` job runs this in five parts, and smoke:annotate, on every push and pull request
npx --yes @redocly/cli@2.51.2 lint dist/openapi.json  # zero errors, zero warnings; needs a build first
                    # pinned, and run by CI's `bundle` job
npm run shot:panel  # re-capture the hero pictures from the current panel
npm run shot:og     # re-render site/og.png from site/og.svg
npm run smoke:annotate  # the blur really pixelates, in a real Chrome; needs a build first
npm run smoke:csp   # panel and overlay styled under a CSP without 'unsafe-inline'; needs a build first
npm run smoke:frameworks # Express and Fastify adapters on real servers; needs a build first
npm run smoke:workers # the receiver in a local workerd; needs a build first
npm run smoke:queue-idb # IndexedDB persistence and cross-tab delivery, in real Chrome; needs a build first
npm run smoke:region # region and masking pixels, in real Chrome; needs a build first
npm run smoke:keyboard-picker # picking from the keyboard, in real Chrome; needs a build first
npm run smoke:engines # the packed panel in Firefox and WebKit; needs a build and `npx playwright-core install firefox webkit`
node scripts/measure-sinks.mjs  # the reference's sink sizes; needs a build and the network
node scripts/measure-competitors.mjs  # the /compare/ row for a competitor; needs the network
node scripts/api-table.mjs      # the frozen export table in docs/api-audit-1.0.md; needs a build
npm pack --dry-run  # confirm only dist/, README, LICENSE, package.json ship
```

Bundle-size check when touching the client: pack, install the tarball in a
scratch project **without** `html-to-image`, and bundle `bugbottle` and
`bugbottle/react` with esbuild. Both must succeed; `bugbottle/react` must
stay under 6400 bytes gzipped and `bugbottle/ui` under 13440 bytes (CI enforces
both; about 6.1 kB and 13.0 kB with masking, the queued state, the triggers,
the accessibility pass, the 0.6 evidence, the contact field and the two recorder
seams), and the bare core
under 1632 bytes
(about 1.6 kB). The core budget was 1 kB and 0.8 kB measured until 0.6: the
stack parser costs about 250 bytes gzipped and the six optional context facts
about 190, and both are on by default, so the core, the hook, the panel and the
script tag all carry them. The react budget is measured on the hook
alone; `BugReportBoundary` costs about 370 bytes more for the applications that
import it. `bugbottle/ui` moved from 8 kB to 9 kB when the panel started
importing `bugbottle/triggers`, so a keyboard shortcut works with no wiring,
and to 9.25 kB when those triggers learnt about shadow roots.
`bugbottle/triggers` is budgeted at 1300 bytes (measures 1281): a
standalone 2.7 kB minified module has no compression dictionary to share, and
the shadow-DOM fix — the composed path plus the focus chain through
`shadowRoot.activeElement` — added about 130 bytes to the 1133 it used to be.
`bugbottle/breadcrumbs` is budgeted at 1.5 kB rather than 1 kB: about 0.5 kB
of its bundle is `buildSelector`, which an app that also points at elements
already pays for — the marginal cost there is around 0.55 kB.
`bugbottle/network` is budgeted at 1330 bytes and measured 1174 when it landed;
the review fixes (one `loadend` listener per instance, an era guard on
in-flight requests, and a reset that only unpatches what is still ours) cost
about 100 bytes more. It imports `scrubUrl` alone, so the rest of `scrub.ts` is
tree-shaken away. `bugbottle/perf` is budgeted at 1536 bytes (1280 until the replay fixes moved
the UTF-8 length and the null-byte walk into report-core) and measures
1236: five observers, the navigation entry, two store walks and a cookie parse,
importing nothing but four constants. The core moved 1272 → 1310 bytes for it,
and that 38 bytes is the whole cost to a consumer who never imports it — two
registry reads in `buildReport`. `bugbottle/rrweb` is budgeted at 1024 bytes (768 until the cap counted UTF-8
bytes, which took it to 767) and measured 711 when it landed: the rolling
buffer, the checkout trim and the byte cap, importing two types and nothing at
run time, since rrweb's `record` is handed in by the application. It cost the
core 19 bytes (1316 → 1335 measured locally) for one registry read, and the
script tag nothing at all — the IIFE does not export it, because a page with no
bundler has no `record` to hand in. After #116, `bugbottle/queue` is budgeted at
2112 bytes: bounded `Retry-After` parsing (including RFC 850 and asctime dates)
and the 429 exemption measure 2052 bytes with CI's esbuild 0.24.0 and gzip
including the filename, leaving 2.9% headroom. Both submission
paths retain 429 reports; other 4xx responses remain permanent rejections.
The script-tag budgets rise to 26880 and 23296 bytes for the same handling.
Signing shares the delivery deadline with fetching (#115); the deadline
promise and late-signing guard add about 50 bytes to the slim build, whose
budget is now 23360. The queue entry stays within 2112 bytes.
Before that change, the queue measured
1645 (1565 until 1.0 removed the `maxItems` alias and #98 gave it the
`sign` seam — 26 bytes for one serialisation hoisted out of the request and one
`await` — and 1645 after a deadline on each delivery attempt, an
`AbortController` and a `clearTimeout` on top of the one `fetch`, 1565 → 1645
and the budget 1600 → 1728, the same trade #85 made one layer down, and 54 more
(1637 → 1691) once `maxEntries` was resolved the way `breadcrumbs` and `network`
already resolved theirs, so a `0` is a bound instead of `slice(-0)`'s the whole
array): it imports
only a type, so
that number is the module itself. The two ring-buffer numbers are **deltas
measured with this repository's own esbuild 0.28.2, which reads a little higher
than the 0.24.0 CI pins** — the same 1637 against a recorded 1645 is the other way
round on the core (1407 against a recorded 1384), so treat them as the size of the
change rather than as a replacement for the recorded one. The budget did not
move, and neither did the panel: `bugbottle/ui` and `bugbottle/react` came out
one byte *smaller* on the same run, which is the compressor, not the code. It was
986 against a 1024 budget until the multi-tab fix — every write re-reads
storage and merges by report id, and a report is claimed before it is
delivered — which is a read-modify-write, a claim and a release where there
used to be one `setItem` — and 1313 until #85 made the storage a seam and gave
a refused write an answer. That last 240 bytes is what the issue hoped would be
a hundred: `later()` bridging a synchronous storage and an asynchronous one in
one code path, the commit chain that keeps two of them off the same stale
array, the second write with the pictures dropped, and the note that says so.
`bugbottle/queue-idb` is budgeted at 1024 bytes and measures 729: one open, one
transaction helper and two methods, importing two types and nothing at run
time. It is a second entry rather than an option on the first because the
default must not carry a storage it will never use. `bugbottle/vue`, `bugbottle/svelte` and
`bugbottle/solid` are budgeted
at 1536 bytes each, but *marginally*: a bundle of any of them weighs about
5.4 kB,
nearly all of it the capture, the picker and the send that any form pays for,
so CI subtracts a bundle of `buildReport`/`sendReport`/`captureScreenshot`/
`pickElement` and checks the difference — 1321, 1192 and 1270 bytes when Solid
landed. `bugbottle/sign` is budgeted at 512
bytes and measures about 370: two WebCrypto calls and a hex loop, importing
nothing. `bugbottle/shake` is budgeted at 768 bytes and measures 685: one
listener, a high-pass filter over three axes and the iOS permission call,
importing nothing but a type. It is its own entry rather than a third function
in `bugbottle/triggers`, which has nineteen bytes of room left, and because a
phone gesture is not something a desktop application should be made to carry.
The panel takes it as a function handed in, like the annotator, so
`bugbottle/ui` moved 10 997 → 11 091 (the wiring, not the module) and the IIFE
22 501 → 23 073 with its budget at 23552 — that build carries every module and
has to expose `requestShakePermission`, since a page with no bundler has no
other way to ask iOS. The IIFE budget was 19456 bytes gzipped
before the annotator (about 18 kB with the queue, the triggers, the
accessibility pass and the 0.6 evidence); masking, the queue and the triggers
each cost it roughly half a kilobyte to a kilobyte. The panel budget went from 9 kB to 10 kB for #35. `bugbottle/annotate` is budgeted at
2048 bytes and measures 1441: a canvas, three tools and an undo stack, with
nothing imported. #36 then took the panel budget from 10 kB to 12 kB and the
IIFE from 18432 to 20992 bytes, because the panel imported the annotator
whether or not anybody marked a picture. #39 undid that half: `annotate` is a
function the application hands in, like `screenshot`, `scrub` and `sign`, so
those 1441 bytes are in a bundle only when `createAnnotator` is passed to
`mountBugbottle`, and the panel budget came back to 11 kB (measures 10 997
against the 10 229 it weighed before the annotator existed; #48 added about
fifty bytes for Escape leaving the editor and the longer sentence the canvas
reads out). #42 then added `bugbottle/perf` to the script tag behind `data-perf`, which
cost about 1.08 kB — the module is carried whether or not the attribute is
present — so the IIFE measured 22501, and 23073 once #43 added
`bugbottle/shake` and `requestShakePermission` to the namespace, which is why
its budget was 23552 then (24576 now, see #51 below); the eight
languages leave little room, so measure before lengthening a locale string. The 720 bytes in
between are the panel's own half — the toolbar, its CSS, the open/close wiring
and eight English strings — and they cannot be tree-shaken out of a static
import, so 10 kB is not reachable again with the feature in the panel; a
dynamic import would only move the cost onto a network round trip in the middle
of a report. The IIFE is the build that carries
everything, so it imports the annotator itself, hands it to the panel through
`mount`, and pays for the eight locale strings in eight languages on top, one
of them a sentence because it is where the annotator says its keys to a screen
reader. Measure before you write a budget down: #36 recorded 11971 and 20450
for files that measured 12126 and 21042 with the pinned esbuild, and CI was red
on main until the review after it corrected the number. #51 then took the panel
from 11 086 to 11 342 bytes and the IIFE from 23 072 to 23 839, and set those
two budgets to 11776 and 24576: the optional contact field is an input, its
label, its hint and the required check (about 256 bytes) plus three locale
strings, which the script tag carries in eight languages. It is off by default
and its markup is static, so every panel pays those bytes; a second entry point
for one
input would cost more than it saved.

**A gzipped size measured on a Mac is not the number CI enforces, and on a big
bundle the two differ enough to turn a green gate red.** This has now cost two
red runs (#36, and 29/9 when the keepalive fix took the panel from 11 756 to
11 785 against a budget of 11 776 that a local run had measured as 11 749). The
cause is the compressor, not the code: the same bytes in CI's `ubuntu-latest`
gzip and macOS's do not come to the same number, and the gap **grows with the
file and changes sign**. `core` (3 238 bytes minified) agrees to the byte;
`out-ui.js` (31 699) is 11 759 here and 11 785 in CI — 26 bytes *smaller*
locally; `dist/bugbottle.js` (67 825) is 24 997 here and 24 931 in CI — 66
bytes *larger*. **The rule that follows:** a bundle over about 10 kB minified is
measured in CI, a local number is a guess in either direction, and a budget
written from one carries the headroom that hid the difference the first time.
Compare the *minified* byte count, which is exact everywhere, to tell a real
change from the compressor.

#85 then cost the two script-tag builds 186 and 236 bytes — 24 238 → 24 424
and 20 650 → 20 886 — for the queue's storage seam and its quota fallback,
which both builds carry like every other module, and took their budgets to
25088 and 21504. The slim build pays slightly more for the same code, because
it has less around it to share a dictionary with.

#88, the review after 0.13, moved nothing out of a budget: `bugbottle/queue`
1553 → 1545 (a method left the seam), `bugbottle/queue-idb` 654 → 661
(`versionchange`), `bugbottle/ui` 11 485 → 11 486, `dist/bugbottle.js`
24 424 → 24 441 and `dist/bugbottle.slim.js` 20 886 → 20 896. The
validator-only server bundle stayed at 584 bytes, which is what says the
sink fixes reached no shared path. #90 left it there too — 584 gzipped over
the same 1025 minified bytes — because `trustProxy` and `clientAddress` live
on the `handleReport` path a validator-only consumer never reaches. #89 left it there as well: retention lives in
`file-store.ts`, which no validator reaches.

#58 then added the second IIFE. `dist/bugbottle.slim.js` leaves out the
annotator, `bugbottle/perf`, `bugbottle/shake` and `bugbottle/network` and
measures 20477 gzipped against the full build's 23989, so its budget is 20992.
The issue aimed at 18432 and that was never reachable with the eight locales
kept: of 55 kB minified, `src/locales.ts` is 16.5 kB and `src/ui/index.ts`
15.9 kB, and neither shrinks by dropping a recorder. The 3512 bytes that did
come off are less than the four modules weigh separately, because in one bundle
they share gzip's dictionary, and two of their costs stay behind on purpose —
the annotator's eight locale strings in eight languages, which are data, and
the panel's own annotator toolbar, which is a static import. Moving the shared
`data-*` reading into `src/global-shared.ts` cost the full build 52 bytes
(23 937 → 23 989) and left its budget at 24576.

#62 then cost both files a little over a hundred bytes — 23 989 → 24 128 and
20 460 → 20 576 — and the client entries a few dozen each: the core 1335 →
1384, `bugbottle/breadcrumbs` 1321, `bugbottle/network` 1250,
`bugbottle/queue` 1296, `bugbottle/react` 5657, `bugbottle/ui` 11 433. The
whole rise is one rule: `initConsoleBuffer`, `initBreadcrumbs` and
`initNetwork` return their `reset*`, so the stop is reachable from the start
and a bundler can no longer drop it from a page that never calls it.

#70 then gave the panel `network` and `perf` on the same hand-it-in seam as
`annotate` and `shake`, so that `data-network` and `data-perf` have mount
options of the same name. Types only: `src/ui/` imports neither recorder, and
the wiring is two ternaries and two calls — `bugbottle/ui` 11 431 → 11 485,
the full IIFE 24 128 → 24 174, the slim one 20 575 → 20 638. The slim build
pays too, because it carries the same panel; no budget moves.

#74 added `bugbottle/locales-extra`, which CI prints and never budgets: it is
data, and its weight is the five languages in it — 4721 bytes gzipped for all
five, 1138 for one of them on its own, since a bundler drops the rest. The
number that mattered is what it cost everything else, and that is three bytes
of minified JavaScript: `resolveLocale` gained the map to look in as a third
argument, so `dist/bugbottle.js` went 65 292 → 65 295 and
`dist/bugbottle.slim.js` 56 251 → 56 254. Nothing imports the entry, which is
the whole point — eight languages in every panel is already generous.

`bugbottle/server` is budgeted at 1024 bytes gzipped, and CI greps the same
minified bundle for `document`, `window.`, `navigator` and `localStorage`,
failing on any of them. Everything else in the entry is tree-shaken away from a
consumer that imports only the validators: that bundle is 654 bytes gzipped
with the Sentry, Jira, GitLab, Teams and SMTP sinks and `fileStore` exported,
which is the proof that no sink leaked into the shared path — and for the SMTP
one also the proof that `node:net` and `node:tls` stayed out. #82 added `fileStore`
and with it the first `node:fs`, `node:path` and `node:crypto` imports under
`src/server/`; the bundle went 584 → 583 bytes and its minified text mentions
none of the three, nor `readFile` — worth greping for those four alongside the
DOM names when anything under `src/server/` gains an import. The grep is the sharper of the two — one
`document` is a rule broken and far too few bytes for a size budget to notice.
Read the size with one caveat: the *emitted* bundle is byte-for-byte
the same 1025 minified bytes whether or not the new sinks are exported, but
esbuild picks its short identifier letters from the whole module graph, so a
new module can move the gzipped figure a byte or two without a line of code
reaching the bundle. Diff the minified output before believing a rise. A bundle
that does import `sentrySink` weighs 4224 bytes gzipped — the sink, the
report-core validators it reads the body with, and nothing else; `jiraSink`
alone weighs 2798, `gitlabSink` alone 4528 (`toMarkdown` is most of it), and
both together 5613. `smtpSink` alone weighs 12549 with `node:net` and `node:tls`
external: the client itself is a small part of that, and the rest is
`toMarkdown`, the HTML layout in `email.ts` (about 3 kB, #246) and the locale it
reads the subject and the intro out of.

1.0 (#97) moved every number by single digits and no budget with them: the
seven aliases and the fourteen names #68 took off the core entry were all
either tree-shaken already or a line of `??`. Against 0.15.0:
`bugbottle/react` −4, `bugbottle/vue` −5, `bugbottle/svelte` −6,
`bugbottle/solid` −5, `bugbottle/ui` −6, `bugbottle/queue` −6,
`bugbottle/server` −2, `dist/bugbottle.js` −14, `dist/bugbottle.slim.js` −12,
and the core +3, which is the compressor rather than the code. #98 then cost
the queue 26 bytes (1539 → 1565) and the two script-tag builds about fifty
each (24 545 → 24 596 and 20 992 → 21 042) for the signer the auto-mount now
hands the queue; the budgets stay at 1600, 25088 and 21504. Measure the core
and `bugbottle/network` on Linux before writing either down: Git Bash's `gzip`
reads both about 130 bytes higher than CI's on files this small, while every
larger bundle agrees to the byte.

1.1's area and element modes moved the panel and both script tags and no
other budget. `bugbottle/ui` 11 765 → 12 325 (budget 12288 → 12800),
`dist/bugbottle.js` 24 931 → 25 923 (25088 → 26624) and
`dist/bugbottle.slim.js` 21 398 → 22 426 (21504 → 23040), measured with Git
Bash's gzip, which reproduced CI's 24 931 for the full build to the byte: three
buttons and their wiring, five strings in eight languages. `bugbottle/region`
itself is handed in, so it is in neither script tag nor the panel, and is
budgeted at 6144 (5 603 standalone, nearly all of it `captureScreenshot`, the
mask and the picker). The form state took `attachScreenshot` rather than a
`region` seam with its own status, because the seam cost each marginal adapter
about 240 bytes and took all three over their 1536; the action and its race guard cost about 100.

#241's constructed stylesheet cost the panel 63 bytes (12 825 → 12 888), the
region entry 50, `dist/bugbottle.js` 58 and `dist/bugbottle.slim.js` 56, for
`src/sheet.ts` and its fallback; the budgets went to 12928, 27008 and 23488,
and the region entry's stayed at 6144.

#242 cost the panel 466 bytes (12 888 → 13 354), `dist/bugbottle.js` 883
(26 949 → 27 832) and `dist/bugbottle.slim.js` 932 (23 449 → 24 381): Send
waiting for the picture, the `pointer:coarse` block, the derived accent and
three strings, which the script tags carry in eight languages. The strings are
in `UiTexts` rather than `Messages`, so the framework adapters, which carry
`enMessages`, pay nothing. The budgets went to 13440, 27904 and 24448.

#244 made the screenshot library a dynamic import and gave three numbers a
budget they never had: `buildReport` with `sendReport` 2560 bytes (2359), the
renderer under 300 before its first capture (147), and room in the two script
tags, 27904 → 28160 and 24448 → 24704. The files themselves grew 5 and 4 bytes,
for `load`; the rise is headroom, because 67 and 63 bytes of it made every panel
change a budget change.

The bug fixes collected after 1.2.0 raised seven budgets: the three marginal
adapters 1792 → 1856 (Vue 1788), the core 1498 → 1565
(budget 1536 → 1632), `bugbottle/react` 6228 → 6323 (6272 → 6400),
`bugbottle/network` 1269 → 1362 (1330 → 1408), `bugbottle/queue` 2100 → 2222
(2112 → 2304), `dist/bugbottle.js` 27 840 → 28 283 (28160 → 28608) and
`dist/bugbottle.slim.js` 24 387 → 24 725 (24704 → 25024). Where an older
paragraph above names another budget for these, this one is current. #223's
pointer ownership took `bugbottle/annotate` to 1612 bytes (budget 2048) and the
two script tags to 28 403 and 24 756 with the panel's check that the picture has
decoded, so the full one has about 200 bytes left. That is `gzip -c`, which CI
enforces; the build script prints a figure about 140 and 90 higher. A scratch
project made by npm 12 measures up to 130 bytes too much for the small entries:
its `npm init` writes `"type": "commonjs"`, and esbuild then wraps the entry.

UI changes need a headless smoke test as well as unit tests: there is no DOM
in `node:test`. Serve `dist/` from a scratch page, drive it with the global
`puppeteer-core` and Chrome, and check the posted body.
`scripts/a11y-audit.mjs` is that procedure written down: it serves `dist/`,
mounts the panel with everything showing and runs the pinned `axe-core` over
eleven states (closed, open light, open dark, annotator light, annotator dark,
contact light, contact dark, the panel and the annotator again under
`forced-colors: active`, the panel under
`prefers-reduced-motion: reduce`, and the panel on a phone),
exiting non-zero on a violation. The forced-colours state also ends in a
screenshot it reads pixels out of, because axe reads a stylesheet the browser
has already overridden: it checks that the trigger has an edge, that the
selected type differs from the two beside it, that its label still crosses
several colour edges rather than reading as one blank block, and that the
focus ring differs from the panel behind it. The reduced-motion state ends the
same way, for the same reason: a transition is not in the accessibility tree,
so the run reads every computed `transition-duration` and
`animation-duration` out of the shadow root and fails on any above zero.
`scripts/a11y-site.mjs` is the same procedure
aimed at `site/`: twenty-one pages and states in two colour schemes, the last two
of them the reduced-motion check over the landing and documentation pages, and
a console message counts
as a failure there too. Site changes also carry a performance floor —
Lighthouse mobile on `/` must stay at or above 95, and it measured 97 with no
layout shift — but measure it against a server that gzips text, because nginx
does and an ungzipped measurement is about six points lower for reasons that
have nothing to do with the page. `scripts/annotate-smoke.mjs` is the same
procedure aimed at pixels rather than at the accessibility tree: only a real
canvas can say whether the blur destroyed what it covered.

`scripts/queue-idb-smoke.mjs` checks persistence and cross-tab queue coordination
against real IndexedDB rather than the fast unit tests' fake. Its PNG fixture
uses `BugReport.screenshotDataUrl`, checked in storage and delivered reports.

None of these is part of `npm run check`, because each needs a browser and
`npm run check` must run anywhere. They are not optional for that reason: the
`browser` job in `.github/workflows/ci.yml` takes the build and the generated site
from the `build` job and runs all three scripts of `npm run a11y`, the site one split
over three runners with `--shard` and `scripts/landing-check.mjs` on a runner of its own, and `npm run smoke:annotate`, `npm run smoke:csp` and `npm run smoke:queue-idb` on the Chrome the `ubuntu-latest`
image ships, on every push and every pull request, uploading the axe reports as
an artifact when it fails. `scripts/chrome.mjs` is what makes the same command
work in both places: `CHROME_BIN`, `CHROME_PATH`, then the usual Linux, macOS
and Windows paths. So run them by hand while working — the failure is easier to
read locally — and know that forgetting is caught.

## TypeScript is pinned at 5.9.3, and that is a decision (28/9)

`typescript` stays on **5.9.3** while 7.0.2 is the current major. This is not an
oversight and Dependabot should not open it as one: the upgrade was carried out
in full on a branch, and rolled back on purpose. Read this before starting it
again — it costs an hour to rediscover.

The reason is that we use the compiler **API**, not only the command. Three
places read a program through JavaScript, and `typescript@7` has no JavaScript
compiler API at all: `require("typescript")` answers
`{ version, versionMajorMinor }`, `package.json#exports` has no `main`, and the
only entries are `./package.json`, `.` (→ `lib/version.cjs`) and eight
`unstable/*` ones. `tsc` itself works fine — it is the Go build — so the port
gets a green gate and then fails in three different places:

1. **`tsc -p tsconfig.build.json`** wants an explicit `"rootDir": "src"`
   (TS5011). Without it the emit lands in `dist/src/…` instead of `dist/…`,
   which `scripts/check-dist.mjs` correctly refuses to accept as tracked — a
   build that passes every other gate and packs the wrong tree.
2. **`ts-json-schema-generator` 2.9.0** is a peer on `typescript: ^5.9.3` and
   calls `ts.createProgram`. It is what generates `dist/report.schema.json` from
   `BugReport`, so that the schema cannot drift from the types. The drop-in
   built for TS 7, `ts-json-schema-generator@3.0.0-native.5`, **drops a real
   ceiling from a published artefact**: `maxLength: 200` under
   `ElementRef.properties.attributes` disappears, and the ceiling is true —
   `normaliseElement` clips every attribute value with `slice(0, 200)`. It also
   writes `properties` alphabetically rather than in declaration order, which
   flips *which* rule ajv reports first, and
   `tests/schema.test.ts` asks that question.
3. **`scripts/api-table.mjs:29`** calls `ts.createProgram` and then
   `ts.ScriptTarget`, `ts.ModuleKind`, `ts.isTypeAliasDeclaration` and
   `checker.getSymbolAtLocation` — the whole typechecker surface that makes
   `docs/api-audit-1.0.md`'s table a *frozen* API contract. There is no
   `unstable/*` replacement I would defend without reading that API's
   documentation, and **a wrong export table is worse than an old one**, because
   the table is citable.

The cost of staying is a Go binary for six platforms pulled in as
`optionalDependencies` on the other side, against zero today. If the
Go compiler's speed is wanted anyway, the work is `scripts/api-table.mjs`
rewritten against `typescript@7`'s `unstable/ast` — as its own branch, without
the upgrade, and **diffed against a copy of the current table**, never against
the frozen 1.0 one, or a mistake reads as a huge diff.

## Conventions

- TypeScript strict with `noUncheckedIndexedAccess` and `verbatimModuleSyntax`.
  Relative imports use the `.ts` extension; the build rewrites them.
- No linter or formatter is configured. Match the existing style: two spaces,
  double quotes, trailing commas, ~100-column lines.
- British spelling in identifiers and prose (`normalise`, `licence`).
- Comments explain *why*, in full sentences. The existing tone is calm and
  specific; keep it.
- Tests describe behaviour in plain language: `test("a very long message is clipped")`.
- Every exported function that touches browser input gets a test for the
  malformed case, not just the happy path.
- **Naming, settled by the pre-1.0 audit** (`docs/api-audit-1.0.md`, #62).
  **From 1.0 these seven rules are the API contract, not a style preference.**
  A name that breaks one of them cannot be fixed in a minor version any more,
  so it is cheaper to argue about the name than to ship it: removing or
  renaming an export, an option or a `data-*` attribute needs a **major**
  version, adding an entry point needs a **minor** one, and the export table in
  `docs/api-audit-1.0.md` is regenerated (`node scripts/api-table.mjs`) in the
  same change so the diff shows what moved.
  - A function is a verb (`captureScreenshot`, `buildReport`, `resolveLocale`);
    a value is a noun (`locales`, `DISCORD_COLOURS`).
  - Every `init*` returns its `stop()` — the matching `reset*` — and so does
    every `on*` and `attach*`.
  - An optional capability is handed in, never imported by the module that uses
    it: `screenshot`, `annotate`, `shake`, `scrub`, `sign`, `queue`.
  - One name per idea in an option object: `endpoint` for the address we POST
    to, `headers`, `credentials`, `fetch`, `signal`, `timeoutMs` for the
    request, `onError` for a failure handed back, `maxEntries` for a ring
    buffer's length, `maxBytes` for a payload's size, `store` for a pluggable
    backing store, `before*` for a last look. A third party's address and
    credentials keep the vendor's own words (`webhookUrl`, `host`, `site`,
    `dsn`, `token`, `apiKey`, `apiToken`).
  - A ceiling is `MAX_<what>`, a default is `DEFAULT_<what>`, and the vendor
    goes after the prefix: `MAX_SLACK_TEXT`, never `SLACK_MAX_TEXT`.
  - Every `data-*` attribute is a mount option of the same name.
  - Nothing is exported without being named in the reference's API section; a
    group line ("the `MAX_*` limits") covers a family.
  - A rename never removes inside a major version: add the new name, keep the
    old one working with an `@deprecated` JSDoc naming the version and the
    removal issue, test both, and let the new name win where both are given.
    The alias goes at the next major and nowhere else — 1.0 removed the seven
    that 0.9 added, and that is the whole shape of a rename now.
  - One shape for one idea across the sinks: `screenshotUrl` is the address you
    have and `screenshotUrlFrom` reads one out of the report, in all eleven of
    them, and `reportUrl`/`reportUrlFrom` is the same pair for the link to the
    full report on the three chat sinks. A key that means a string in one sink
    and a function in the next is the mistake #69 existed to undo.

## Releasing

Version bump in `package.json` and `CHANGELOG.md`, update the `#vX.Y.Z`
refs in the README and in `docs/reference.md`, `npm run build` and `git add -f dist`,
commit, then `npm run release -- patch|minor|major` (npm version + push
--follow-tags). `.github/workflows/release.yml` runs `npm run check`, creates the
GitHub release with generated notes and publishes with provenance through npm Trusted Publishing (OIDC, no token;
configured on npmjs.com under the package Settings → Trusted Publisher for
this repository and `release.yml`). 0.3.0 was published by hand with 2FA.

Never publish from a dirty tree, and never publish without `npm run check`
green — `prepublishOnly` enforces the second.

## Roadmap and research

`docs/roadmap.md` is the short version. `docs/research-alternatives.md` and
`docs/research-features.md` are the September 2026 landscape and feature
research this roadmap came from. Read them before proposing a feature.
`docs/api-audit-1.0.md` is the whole public surface read once before the API
freezes, with a verdict per export and the naming rules above; read it before
adding an export or an option, and before renaming one.
