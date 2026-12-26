# site/

The site at [bugbottle.dev](https://bugbottle.dev): a landing page in English
at `/` and Danish at `/da/`, the English documentation at `/docs/`, the
changelog at `/docs/changelog/`, a comparison page in both languages at
`/compare/` and `/da/sammenlign/`, a privacy checklist in both languages at
`/docs/privacy-checklist/` and `/da/privatliv/`, one Danish
getting-started page at `/da/kom-i-gang/`, and the site's own privacy policy
and terms at `/privacy/` and `/terms/`, in Danish at `/da/privatlivspolitik/`
and `/da/vilkaar/`. The
landing pages are static HTML written by hand; the documentation, the
changelog, the comparison, `sitemap.xml`, `robots.txt` and `llms.txt` are generated when
the image is built. No framework and no cookies, and one external host: the
self-hosted Umami visit counter on `stats.mahoje.dk`. The two typefaces are
served from this host and the favicon is an inline SVG.

| File | Role |
|---|---|
| `index.html` | English page |
| `404.html` | What nginx answers a missing address with, status 404. English, with a link to the Danish front page |
| `da/index.html` | Danish page — same structure, same sections, written for a Danish reader rather than translated |
| `style.css` | Shared by every page. Colour tokens on `:root`, redefined once for dark mode |
| `docs.css` | The documentation pages only, loaded after `style.css` and leaning on its tokens |
| `demo.js` | Mounts the real `bugbottle/ui` panel with a fake `fetch`, a picture it draws itself and the annotator over it, plus the scroll reveal and the copy buttons on the code slabs |
| `docs.js` | The documentation pages only: copy buttons, the search field, the topic list closing on a phone, and the current heading in "On this page" |
| `playground.js` | The theme playground on `/docs/languages-and-branding/` and nowhere else: labelled controls over a real panel, and the code to copy. See "The theme playground" below |
| `visit-counter.js` | The two hooks for the Umami visit counter every page loads from `stats.mahoje.dk`: the `umamiBeforeSend` scrub (path and `utm_*`/`ref` only, never other query parameters), the outbound-link and file-download events, and where a click on the donation, GitHub or npm link came from. A file because the CSP allows no inline script. See "The Content-Security-Policy" below |
| `fonts/` | The four woff2 faces the page is set in, latin only. See "The typefaces" below |
| `docs/` | **Generated, never committed.** Written by `scripts/build-docs.mjs`; see "The documentation" below |
| `docs/search.json` | **Generated, never committed.** The search index the field in the sidebar reads; see "The search" below |
| `compare.md` | The English "Compared with" page, as Markdown. The only prose on the site that is neither the landing page nor the reference |
| `da/sammenlign.md` | The same page in Danish, written for a Danish reader rather than translated |
| `da/kom-i-gang.md` | The Danish getting-started page, as Markdown: three routes to a first report and the privacy part in Danish. See "Kom i gang" below |
| `da/privatliv.md` | The Danish privacy checklist, as Markdown: the same page as the reference's `## A privacy checklist`, in Danish. See "Privatliv" below |
| `privacy.md`, `da/privatlivspolitik.md`, `terms.md`, `da/vilkaar.md` | The site's own privacy policy and terms, as Markdown, in both languages. See "The policy and the terms" below |
| `privacy/`, `terms/`, `da/privatlivspolitik/`, `da/vilkaar/` | **Generated, never committed.** The four pages above |
| `compare/`, `da/sammenlign/`, `da/kom-i-gang/`, `da/privatliv/` | **Generated, never committed.** The four pages above, rendered by `scripts/build-docs.mjs`; see "The comparison", "Kom i gang" and "Privatliv" below |
| `docs/changelog/` | **Generated, never committed.** `CHANGELOG.md` rendered by the same script; see "The changelog" below |
| `sitemap.xml`, `robots.txt`, `llms.txt` | **Generated, never committed.** Written by the same script; see "The sitemap, robots.txt and llms.txt" below |
| `panel-narrow.webp`, `panel-narrow.png` | A real capture of the panel, whole, in the hero, and the PNG fallback the README points at. See "The hero screenshot" below |
| `panel-da-narrow.webp`, `panel-da-narrow.png` | The same pair from `/da/`, where the panel is in Danish |
| `og.svg` | Source of the OpenGraph picture. Not served |
| `og.png` | 1200x630, rendered from `og.svg`; `og:image` on both pages |
| `nginx.conf` | Replaces `conf.d/default.conf`: `/health`, caching, gzip, the 404 page, and the `301` from the alias host; see "Caching" and "The two hosts" below |
| `security-headers.conf` | The security headers, in one file because nginx does not merge them. Copied to `/etc/nginx/snippets/` and included by every block in `nginx.conf`; see "The security headers" below |
| `Dockerfile` | A `node:22-alpine` stage that generates `docs/`, a second one that puts the docroot together with `dist/` and hashes the asset names, then `nginx:alpine` serving it |

## The sections of the landing pages

Seven sections, the same seven in both languages and in the same order, so a
reader who switches language mid-page lands on the argument they were reading
rather than on a page that is missing it:

| Section | What it is for | Ground |
|---|---|---|
| `hero` | The sentence, the install command, the star and the two other ways to get it, the panel screenshot, the release stamp | `--surface` |
| `specs` | Eight terms and what each one means: what the library does, and what it leaves to you | `--paper` |
| `start` | The three ways in, the inbox, and the size table | `--surface` |
| `demo` | The real panel and the payload it would have posted | `--paper` |
| `sinks` | The eleven places a report can land | `--surface` |
| `privacy` | The screenshot warning, printed on the slab | `--slab` |
| `colophon` | Who writes this | `--surface` |

The grounds alternate deliberately, and `main > section` draws the rule
between them; a new section has to be given a place in that alternation
(`#start, #sinks, #colophon` in `style.css`) or two paper sections end up
against each other with only a hairline between them.

`sinks` names all eleven rather than counting them, because the question a
reader arrives with is "does it reach the tracker we already use" and the
answer is a name they can see. The names are written by hand in both pages,
in the order of the reference's own table under "Sending it somewhere", and the
heading says how many there are: a twelfth sink means editing the reference
table, both headings and both lists. `.sinks` is the only style it needed —
a wrapping row of terms held to `--measure`, so it sits in the same column as
the prose around it.

## The typefaces

Two families, and no more: **Newsreader** at 600 for the headings, the hero
headline and the table captions, and **Source Sans 3** at 400, 400 italic and
600 for everything else, including the prose. Code stays in the system
monospace stack, which is a third family only in the sense that every machine
already has it.

The files came from Google Fonts and are **served from this host**, not linked
from `fonts.googleapis.com`. The only other host a page contacts is our own
visit counter, and a stylesheet fetched from a third party would hand that
party the address of every reader of a page whose whole argument is that
nothing sits in the middle. It is also faster: no second connection to open
before the first line of text can be drawn.

Only the latin cut of each face is kept. `æ`, `ø` and `å` and every mark the
two languages use live inside `U+0000-00FF`, the `unicode-range` on each
`@font-face` says so, and a word outside that range falls back to the system
stack for that word rather than costing 60 kB more font.

To refresh a face, ask the API for it with a browser's user agent, take the
`/* latin */` block, and save the file it names into `fonts/`:

```bash
ua='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
curl -sA "$ua" 'https://fonts.googleapis.com/css2?family=Newsreader:wght@600&display=swap'
curl -sA "$ua" 'https://fonts.googleapis.com/css2?family=Source+Sans+3:ital,wght@0,400;0,600;1,400&display=swap'
# then curl each latin URL into site/fonts/<family>-<weight>.woff2
```

Ask for `Newsreader:wght@600` rather than for an optical-size range: the range
is served as one variable font of 60 kB, the single weight as 24 kB.

`index.html`, `da/index.html` and the shell in `scripts/build-docs.mjs` preload
the two faces the first screen needs, so `font-display: swap` swaps before the
page paints and Lighthouse measures no layout shift.

## The demo

The panel on the page is not a screenshot: it is `bugbottle/ui` from the
committed `dist/`, imported over HTTP from `/dist/ui/index.js`. It is mounted
with a `fetch` of its own instead of an endpoint — the fake fetch keeps the
request body, answers `201 {"id":"demo"}`, and `onSent` renders `toMarkdown` of
that body into the `<pre>`. So a visitor can open the bubble, point at an
element, press send, and read the exact payload that would have been posted.
Nothing is sent anywhere, and no endpoint exists on the host.

`mountBugbottle` takes that `fetch` option for exactly this reason; it is
passed straight through to `sendReport`.

`demo.js` imports the panel when it is needed rather than with the page. On a
desktop that is at once, because the corner button is on the first screen; on a
phone it is when the hero's buttons leave the screen or one of the two "Open
the panel" buttons is pressed. The one in the hero is a link to `#demo`, so it
goes somewhere without JavaScript too; with it, the panel opens over the demo.
When the network drops one of the panel's files the reader still lands on the
demo, and the next press gets the panel. Chrome 159 fetches a failed module
again when it is asked to. A browser that remembers the failure for as long as
the document lives does not, and for that one `demo.js` reloads the page at
`#demo-open`, the hash that opens the panel as the page loads, once every file
can be reached. `scripts/landing-check.mjs` tests both.

### The picture the demo draws

`html-to-image` is not loaded here and never will be: a public page has nowhere
private to put a photograph of whatever a visitor has on screen. But a panel
with no picture cannot show the part 0.7.0 added, so `demo.js` gives
`mountBugbottle` a `screenshot` renderer of its own — `drawDemoPicture`, which
paints a simplified picture of the demo section onto a canvas (the header band,
a heading, a few text bars, the button and the code slab) and returns it as a
PNG data URL. It ignores the `root` and the `filter` a real renderer uses,
because it renders no DOM; it honours `pixelRatio`, so the half-scale retry
`captureScreenshot` makes really does produce a smaller picture. The colours are
read from the page's own tokens with `getComputedStyle`, so the drawing follows
the page into dark mode.

`annotate: createAnnotator` from `/dist/annotate.js` comes with it, so "Edit
picture" appears and the rectangle, the arrow and the blur can be tried. The
data URL is allowed by `img-src 'self' data:`, which the policy already had.

Both pages say the picture is drawn rather than captured, and the checkbox and
its note are the one place the demo overrides the locale: "Attach the drawn
picture" and "The page draws a simplified picture of itself. Nothing is
photographed." — the bundled wording, "the picture shows this page as you see
it now", is true of a capture and would not be true here.

## The hero screenshot

`panel-narrow.webp` is a real capture, not an illustration: the panel open on
the landing page, message filled in, an element pointed at, taken headless at 2x
with the global `puppeteer-core` and Chrome. `scripts/capture-panel.mjs` is
that procedure written down — it serves `site/` with `/dist/` mapped to the
repository's build, exactly as nginx does, drives the real panel, and clips it:

```bash
npm run build        # the demo runs the real dist/
npm run shot:panel
```

The panel is shown whole and alone. The page behind it is hidden for the
shutter, because a crop with the page in it cuts words in half, and half a word
beside the panel reads as a broken picture. It is set in the page's own face
rather than `system-ui`, so it looks the same whichever machine takes it.

One picture serves every width: the panel is a phone-sized thing, and the
frame shows it at its own proportions. It is written as WebP and as an indexed
PNG for a browser without WebP; the PNG is also the file the README and the
documentation point at, which is why it keeps the name `panel-narrow.png`. The
script fails if a file passes 50 kB, and `tests/landing-page.test.ts` holds the
committed files to the same limit and the `width`/`height` in the pages to the
file, so the hero does not shift while it loads.

The panel on `/da/` is in Danish. An English panel in the Danish hero would be a
picture of a different product, so the script shoots both pages and writes
`panel-da-narrow` beside the English pair.

Re-run the script whenever the panel's own look changes. Nothing keeps the
pictures in sync automatically, and a hero showing a panel the library no
longer draws is worse than no hero at all.

## The OpenGraph picture

`og.png` is `og.svg` screenshotted at 1200x630 with headless Chrome, so the
colours and the report card cannot drift from the page. It is drawn in the
light palette — the pale green ground, bottle green ink, seal red on the four
marks — because a link preview lands in a timeline that has already chosen a
background, and the light page is the one a first visit gets. The report card
is the only dark thing in it, exactly as on the page.

Edit the SVG and render it again:

```bash
npm run shot:og
```

`scripts/render-og.mjs` wraps the SVG in a document that declares the two
families from `site/fonts/` as data URLs and waits for `document.fonts.ready`
before the shutter. Without that the render would be a picture of the fallback
stack, which is not what the site looks like. Note that a family name with a
digit in it — `Source Sans 3` — has to be quoted inside the `font-family`
attribute, or the whole declaration is dropped and the text silently comes out
in Times.

## The documentation

`/docs/` is generated from `docs/reference.md` by `scripts/build-docs.mjs`, which runs
in the first stage of the Dockerfile. Nothing it writes is committed:
`site/docs/` is gitignored, so there is exactly one copy of that text and a
reference edit is live the next time the site is deployed, with no step for anyone
to forget. Build it on its own while working on the styles:

```bash
npm run build:docs   # writes site/docs/
```

The script slices the reference at its `##` headings and renders one page per
section with `marked`, pinned to an exact version. It tracks fenced code blocks
while it slices, because "Feeding reports to an agent" contains a Markdown
sample with `##` headings of its own. The prose above the first heading becomes
`/docs/install/`, without the H1. `README.md` is not a source of any page: it is
the quickstart npm and GitHub show, and it links here for the rest.

The one editorial decision lives in the script: `GROUPS` puts each section in
Get started, Evidence, Server, Privacy, Reference or About, and that order is
also the order of the sidebar and of the previous/next links. A reference section
that is not placed there **fails the build** rather than quietly becoming a page
nothing links to — so adding a `##` to the reference means adding a slug to
`GROUPS`.

Each page gets the same header and footer as the landing page, a sidebar
marking the current page, an anchor on every subheading, a copy button on every
code block, previous/next links, and an "Edit this page on GitHub" link to the
section it came from. Links written for GitHub are rewritten: `#anchor` becomes
the page that holds that anchor, an anchor no page holds **fails the build**,
and a relative path becomes a blob URL. `tests/docs-links.test.ts` builds the
site and follows every link on it, and every link from the README into it.
An image on another host becomes its alt text, so a documentation page never
loads a picture from anywhere but this site.

Every generated page also carries one block of JSON-LD in its `<head>`, written
by `scripts/json-ld.mjs`: a `BreadcrumbList` from the landing page in the page's
own language down to the page, and on `/docs/` a `SoftwareSourceCode` read out of
`package.json`. It is a data block the browser never runs, so it passes the
Content-Security-Policy as it is. The two landing pages carry a
`SoftwareApplication` written by hand, whose description is the page's own meta
description; `tests/docs-links.test.ts` fails when the two disagree. State
nothing there that the repository does not say: no ratings, no reviews, no user
counts.

The sidebar is a `<details>` written **open**, so a reader without JavaScript
gets the whole list at every width, which is what the page did before there
was one. On a phone `docs.js` closes it at load and renames its summary after
the page you are on: thirty-odd links standing between a reader and the
article they asked for are a wall, not a table of contents.

Four things happen in the browser, all in `docs.js`: the copy buttons, the
search field, that disclosure, and marking the current heading in "On this
page". Which page is
current, the anchors and the pager are written into the HTML, so a reader
without JavaScript still gets a finished page. The three words the copy button
says follow `document.documentElement.lang`, because the two comparison pages
load this same file and one of them is Danish.

To check the pages after a change, serve the image and drive it with the global
`puppeteer-core` and Chrome: every page should load with no console error, mark
exactly one page in the sidebar, and copy the first code block to the clipboard
when its button is pressed. Note that headless Chrome refuses
`navigator.clipboard.writeText` even with the permission granted — `docs.js`
falls back to a selection and `execCommand`, which is the path that check
actually exercises — and that Windows hands the text back with CRLF line
endings, so compare normalised.

## The theme playground

`/docs/languages-and-branding/#branding-and-theme` carries the one piece of the
documentation that is not reference prose: a block of labelled controls — primary
colour, ground, ink, corner radius, font, position, colour scheme — beside a
real `bugbottle/ui` panel that is restyled as they move, with the
`mountBugbottle({ theme: … })` call and the CSS-variable block printed below it
for copying. `site/playground.js` is all of it, in vanilla JavaScript, loaded
by that page alone.

Three decisions worth knowing before editing it:

- **The variable names are not in the playground.** `scripts/build-docs.mjs`
  reads them out of the reference's own "Branding and theme" table — the one the
  reader is looking at when they reach the controls — and writes them onto each
  control as `data-var`, so the CSS the playground prints is the CSS that table
  documents. What the script does hold is `PLAYGROUND_CONTROLS`, which says
  only *how* a value is edited, and it **fails the build** when a control names
  a `theme` key the table does not list. The two cannot drift apart quietly,
  and neither can be renamed on its own.
- **The panel is real and the stage is `inert`.** It is mounted with
  `trigger: false` and `shortcut: false` into a container the reader cannot
  focus, tab into or type in: it is a picture that happens to be the live
  component. Nothing is ever sent — there is no endpoint on this host — and
  because the stage is inert, the panel's dialog and focus trap do not fight
  the page around it. Two panels on one page is fine in any case: each mount
  gets its own shadow root, so the `bb-*` ids inside them do not clash.
- **No inline style, ever.** The stage and the controls are styled from
  `docs.css`; the theme reaches the panel through `style.setProperty` on the
  host and through its `data-pos` and `data-scheme` attributes, which is what
  the library itself does. No page on this site has ever had any.

The page-specific script hook is `PAGE_SCRIPTS` in `scripts/build-docs.mjs`,
keyed on the slug: one shell serves thirty pages, so a file only one of them
needs is named there rather than added to `docs.js`. They are ES modules, since
this one imports the panel from `/dist/`.

The whole block is written `hidden` and unhidden by `playground.js` once it has
mounted a panel. A reader without JavaScript, or with `/dist/` missing, sees
the table and the prose and no empty boxes with copy buttons on them.

## The search

The field at the top of the sidebar — under the header on a phone, where the
sidebar is a box above the article — searches `docs/search.json`, written by
the same `scripts/build-docs.mjs` run and gitignored like the pages. It is a
flat `[{ url, title, heading, text }]`: one entry per page, then one per
heading inside it, in the order of the sidebar. `url` carries the anchor, so a
result opens the page at the part it matched.

`text` is the whole prose of that slice with the code blocks and the markup
taken out, not an opening sentence. A reader searches for a word they
remember, and the word worth remembering is as often in the middle of a
section as at the top of it: "replay" is a paragraph deep inside "Signing
requests" and finds it. Table rows are part of that prose — the cells joined
by spaces, the alignment row dropped — because several options are documented
in a table and nowhere else, and `elementPicker` was unsearchable while the
rows were thrown away. Underscores survive the markup stripping for the same
reason: `DEFAULT_MASK_SELECTOR` is exactly the word somebody types, and taking
the underscores out with the backticks around them made every
`SCREAMING_CASE` name in the documentation impossible to find. The file is about 110 kB, which is why `docs.js`
fetches it **on the first focus of the field** and never with the page — a
reader who does not search pays nothing, and nginx gzips it to a fifth.

Matching is a case-insensitive substring over the three fields, ranked title
before heading before text; inside a rank the entry that says the word most
often wins, which is the difference between a page that mentions something and
the page that is about it; a tie after that keeps the order of the sidebar.
The top eight are listed as plain links with an `aria-live="polite"` count
above them; when there were more, the count says so — "8 of 40 results" —
because a reader who cannot see the field would otherwise be told that a
truncated list is everything there is. Three details of that count are
deliberate. It is in the page from the moment the field is, empty and clipped
to nothing rather than `display: none`, since a live region that enters the
accessibility tree together with its first content is one several screen
readers never announce. Its text is written 250 ms after the list, so a word
typed at speed queues one announcement rather than one per letter — the list
itself is drawn immediately. And an unchanged sentence is not rewritten, so
nothing is said twice. Escape empties the field, Enter opens the first result,
and the form's submit is cancelled so it never reloads the page.

The field is built by `docs.js` rather than written into the HTML: a page
whose JavaScript never ran must not offer a box that cannot answer, and what
that reader has instead is the full list of pages, which is what the page had
before there was a search at all. The build fails when a page it wrote is
missing from the index, the same way it fails on a reference section with no
group.

Nothing had to be added to `Dockerfile` for it: the image copies the generated
`site/docs/` tree as a directory, so a new file written into it ships with the
pages it belongs to.

## The accessibility audit

`scripts/a11y-site.mjs` is the check that a stylesheet cannot quietly break.
It serves `site/` and `dist/` the way nginx does — the security headers
included, parsed straight out of `site/security-headers.conf` — and runs the pinned
`axe-core` over both landing pages, the English landing page again with the
demo's panel open and the picture editor over it, the documentation index, one
deep documentation page, the documentation index again with the search field
holding results, the theme playground with a control moved, the two comparison pages, the Danish getting-started page, both halves of the privacy checklist, the changelog, the support page, the policy and the terms in both languages, the 404 page, and the landing page and the deep documentation page once more under `prefers-reduced-motion: reduce`,
in **both colour schemes** — forty-two runs. Five of those runs are states rather than pages. The
search state is a click, a word typed and a wait for the
list: the results are drawn from JavaScript and nothing else on the site would
notice a link with no accessible name in them. The annotator state opens the
panel, ticks the screenshot box, waits for the drawn picture and presses "Edit
picture": `scripts/a11y-audit.mjs` audits the same editor, but on a scratch page
with its own colours, and it is the site's colours and the site's renderer that
would break here. The playground state moves four of its controls first, because
the state worth auditing is the one the reader makes rather than the defaults.
The two reduced-motion states are audited by axe like the rest and then read
for movement, which axe has no rule for: `scripts/motionless.mjs` walks the
document and every open shadow root — the demo's panel included — and fails on
any `transition-duration` or running `animation-duration` above zero, or on a
document that still scrolls smoothly. It fails on a console message as well as on a violation, because
a page that logs one is a page that is half-working and nothing else here
would notice.

```bash
npm run build && npm run build:docs
npm run a11y     # the panel audit, this one, then landing-check.mjs
```

CI runs exactly that, split over five runners. The `browser` job in
`.github/workflows/ci.yml` takes the pages from the `build` job and runs the
panel audit with `npm run smoke:annotate`, this one in three parts with
`--shard 1/3` to `3/3`, and `scripts/landing-check.mjs`, in the Chrome the `ubuntu-latest` image ships, so a stylesheet or a header that breaks
a page is caught on the pull request rather than by whoever remembers. The axe
reports are uploaded as an artifact when the job fails. Chrome is found by
`scripts/chrome.mjs` — `CHROME_BIN`, `CHROME_PATH`, then the usual Linux, macOS
and Windows paths — which is why the same command works on the runner and on a
desktop. The checkout is deep (`fetch-depth: 0`) because `npm run build:docs`
dates each page from the last commit that touched its source, and the sitemap's
`<lastmod>` is built out of those dates.

It scrolls each page before it looks, because the landing page reveals its
sections as the reader arrives at them and axe does not audit what is not
visible.

The pages must also stay fast: performance on `/` measured 97 on Lighthouse
mobile with no layout shift, against a floor of 95. Measure it against a
server that gzips text, as nginx does in the image — against one that does
not, the same page scores 89 and the difference is entirely `dist/`.

## The comparison

`/compare/` and `/da/sammenlign/` place bugbottle next to Marker.io, Jam,
Sentry User Feedback, BugPin and rrweb. They are the one page a reader weighing
the library up is looking for, and the one page that talks about other people's
products, which is why they live on the site and not in the package README.

The text is `site/compare.md` and `site/da/sammenlign.md`, rendered by
`scripts/build-docs.mjs` through the same Markdown renderer the documentation
uses, with the landing page's header and footer and `docs.css`, but no sidebar
and no previous/next: it is one long read rather than a chapter. The Danish
page is written for a Danish reader, not translated sentence by sentence.

Two rules hold the page together, and both are the point of it:

- **Every claim about someone else's product links to their page**, in the
  table cell that makes the claim. The reader should be able to check any
  number without leaving the row it is in.
- **The figures carry a date.** They were taken on 7 September 2026 from the
  research in `docs/research-alternatives.md`, and the first paragraph says so.
  Prices move; a comparison that does not say when it was true is a
  comparison nobody can trust. Refresh both pages and the date together, or
  leave them alone.

The English page is also listed in the documentation sidebar under About,
which is the `extras` array on that group in the script rather than a slug,
because it is not a reference section.

## Kom i gang

`/da/kom-i-gang/` is the one Danish way in. The panel speaks Danish and the
landing page is Danish, but the documentation is English only, and most of the
people who will install this from the owner's network are Danish site owners
and WordPress users. The page walks three routes from nothing to a first
report — the script tag, the WordPress plugin, and a bundler with the React,
Vue, Svelte or Solid hook — says the privacy part in Danish, and links into the
English reference for everything deeper.

The text is `site/da/kom-i-gang.md`, rendered exactly like the comparison
pages: the same renderer, the landing page's header and footer, no sidebar. It
is linked from the Danish landing page's hero buttons and its footer, and from
nowhere in the English tree.

Two decisions worth writing down, because both look like omissions:

- **No `hreflang`, and no counterpart in the sitemap.** `/docs/install/` is the
  nearest English page and it is not this one: it is the reference's opening —
  what the package is and how to install it — while this page walks three
  routes to a first report, the WordPress plugin among them, and repeats the
  privacy section. `hreflang` is a promise that two URLs are the same page in
  two languages, and that promise would be false here. The `STANDALONE` entry
  simply carries no `otherUrl`, and the sitemap entry no alternates.
- **Not in `docs/search.json`.** The comparison pages are indexed because
  "compared with" is a question an English reader asks from the docs search
  too. This page is not: it is the Danish retelling of `/docs/install/` and the
  pages around it, so indexing it would put a Danish result above the English
  page a docs search is actually asking for. The entry carries
  `indexed: false`, which also excludes it from the check that every page the
  run wrote is in the index. The Danish pages have no search field of their
  own — `docs.js` builds one only in the documentation sidebar.

The jsDelivr script tag on the page pins the current version, so
`scripts/release.mjs` edits this file along with the README, the reference and the two landing
pages. Add any new file that names a version to that list, or the page will
hand out a stale tag one release later.

`site/Dockerfile` names its Markdown into the docs stage and its generated
directory out of it, the way it does for the comparison pages — the image
copies files by name rather than copying `site/da/`, so the Markdown source is
never served beside the page built from it. A new standalone page needs both
lines or it is simply missing from the image.

## Privatliv

`/da/privatliv/` is the Danish half of the reference's `## A privacy checklist`,
rendered from `site/da/privatliv.md` exactly the way the comparison pages are.
Unlike "Kom i gang", this one **is** the same page as its English counterpart:
the same thirteen fields in the same order, the same retention paragraph, the
same policy template. So the two carry `hreflang` alternates both ways — the
`STANDALONE` entry names `/docs/privacy-checklist/` as its `otherUrl`, and the
English page gets its half from `TRANSLATED` in the script, which is the one
place a documentation page is told it has a twin.

Two things keep the pair honest.

- **The URL is shortened on purpose.** The reference heading slugifies to
  `a-privacy-checklist`, and `SLUG_OVERRIDES` maps it to `privacy-checklist`,
  because this URL is the one quoted in an `hreflang`, in the Danish page and
  in the WordPress plugin's README. The reference's own anchor is untouched, and
  the anchor map carries both, so a link written for GitHub still lands on the
  page here.
- **The field table cannot drift.** `tests/privacy-checklist.test.ts` reads the
  first column of both tables and compares it with the properties of the
  generated report schema, in both languages and in the same order. A field
  added to `BugReport` and left out of either page fails the test rather than
  quietly telling a site owner it does not exist.

## The policy and the terms

`/privacy/` and `/terms/` describe this site and the project; the privacy
checklist describes the library, for somebody who puts it on their own site.
Keep the two apart. Each has a Danish twin with `hreflang` both ways, and the
Danish halves are not in the search index. All four are linked from every
footer, which also carries "Mahope, CVR 39413892".

The policy says what the code does, so a change to `visit-counter.js`, to the
tracker tag, to who delivers the site or to the donation link is a change to
both language versions in the same commit, with the date at the top moved.

## The changelog

`/docs/changelog/` is `CHANGELOG.md`, rendered by the same script through the
same Markdown renderer as the comparison: one long article, no sidebar, no
previous/next. It lives under `/docs/` rather than beside the comparison
because it is documentation — it is the answer to "what moved" — and it is
listed in the sidebar and on the documentation index under About, in the same
`extras` array, for the same reason: it is not a reference section.

Each `##` in the file is a release, and each becomes an `<h2>` whose id is the
version with hyphens for dots: `/docs/changelog/#0-9-0`, which is an anchor
anybody can guess and the two landing pages stamp into their "Version x.y.z,
released …" line. `scripts/release.mjs` moves that link with the version it
already moves. `Unreleased` keeps its own name and its own anchor. The
headings under a release — Added, Fixed, Changed — are `<h3>` with **no id at
all**, because a dozen elements answering to `#added` is eleven anchors that
go to the wrong place.

Above the first release is the list of every version, in the ruled column
"On this page" uses, so `docs.js` marks the release the reader is scrolling
through. A reader arrives at a changelog looking for one version, and without
the list that means scrolling past everything newer than it.

The page is in the search index by release: one entry for the file's
preamble, then one per version carrying the paragraph under its heading and
not the whole release. The changelog says of every feature what the
documentation says at greater length, and the ranking counts occurrences, so
indexing all of it would put thirteen release entries above the page that
actually documents whatever was searched for.

## The sitemap, robots.txt and llms.txt

`site/sitemap.xml` and `site/robots.txt` are written by the same script run and
gitignored like `site/docs/`, so a new documentation page cannot be added
without appearing in the sitemap. The sitemap lists absolute
`https://bugbottle.dev` URLs: the two landing pages, the documentation index
and every documentation page, the changelog, the two comparison pages,
`/da/privatliv/`, `/da/kom-i-gang/`, and the policy and the terms. The five
pairs that exist in both languages — the landing pages, the two comparison
pages, the privacy checklist, the policy and the terms — carry `xhtml:link` alternates for
`en`, `da` and `x-default` in both directions; the rest of the documentation
exists in English only and carries none, and neither does the Danish
getting-started page — see "Kom i gang" for why.

Every `<url>` carries a `<lastmod>`, and the date is the date of the commit
that last touched the file the page is generated from — `git log -1
--format=%cs -- <file>`, which prints exactly the `YYYY-MM-DD` the element
wants. The landing pages are dated by their own HTML, the comparison pages by
their own Markdown, the changelog by `CHANGELOG.md`, and the documentation index and every documentation
pages by `docs/reference.md`, since that is the only source they have. Never file
mtimes: a checkout resets every one of them, so mtimes would tell a crawler
that the whole site changed on the day it was last deployed.

That is why `.git` reaches the builder stage. It used to be excluded from the
context — it is about ten megabytes — but the docs stage now installs `git` and
copies the history in last, after the install and the sources, so a new commit
does not invalidate the layers above it. Neither the history nor `git` survives
into the `nginx:alpine` stage. The copy is written as
`COPY .dockerignore .git* ./gitdir/` with `ENV GIT_DIR=/build/gitdir`, because
a `COPY` whose sources match nothing is an error and this one has to be allowed
to match nothing: a wildcard needs one match to be legal, and `.dockerignore`
is the cheapest file that always exists to give it one. Where what arrives is
not a repository — a source export, a git worktree whose `.git` is a pointer
file to a directory outside the context — git fails, the script catches it, and
every page is dated today rather than losing the element, which is truthful for
a build that has just happened. A shallow clone is the one case that is neither:
it answers with its own tip commit for every file, so the whole site is dated
the day it was cloned.

The alternative was a JSON of precomputed dates, committed and read by the
build. It is the larger change and the worse one: a generated file in the tree
is a step someone has to remember, and the dates go stale the moment they
forget.

`robots.txt` allows everything and names the sitemap. nginx has a location for
each: the sitemap is served as `application/xml` (its `types { }` block empties
the MIME map so `default_type` wins over nginx's own `text/xml`), the robots
file as `text/plain` and unlogged.

`llms.txt` is the documentation index as plain text: one line per page with its
address and its description, in the order of the sidebar. It is written from
the same list as the index page, so a new page is in both.

## Caching

The HTML is served with `Cache-Control: no-cache`, and every stylesheet, script
and font it loads has a hash of its content in the file name, such as
`/style.d2775cdef9.css`, and is served with
`public, max-age=31536000, immutable`. A changed file therefore has a new
address, which the next page view asks for, and an unchanged one is never asked
about again. The CDN in front of the site raises a short cache time to four
hours, so a stylesheet under a plain name could be four hours older than the
page that loaded it; a year is longer than that, and the CDN leaves it alone.

`scripts/hash-assets.mjs` does it in the `docroot` stage of the Dockerfile, over
the finished docroot. The files here keep their plain names and so do the pages
that load them: write `href="/style.css"` as before. Fonts are hashed before the
stylesheet that names them, so a new font moves the stylesheet too, and a page
that loads a local file nobody hashed **fails the image build**, and so does one
that asks for it by a relative address or with a query. The hash is in
the name rather than in a `?v=` query because the old container would answer the
new query with the old file while a deploy is running, and a cache would then
keep that for a year. The old container answers a new name with a 404 instead,
sent as `Cache-Control: no-store`: the CDN raises `no-cache` to four hours on a
404 for a `.css` or `.js` address too. Whether it leaves `no-store` alone can
only be seen on the live site, so check it after a deploy:

```bash
curl -sI https://bugbottle.dev/nope.css | grep -i cache-control   # no-store
```

The plain names are still in the image, for a page somebody has had open since
an older deploy. The pictures and `/dist/` are not hashed. `demo.js` and
`playground.js` import the library from `/dist/` under its plain names, so
after a release the demo can run the previous build until that cache expires.

## The security headers

Five headers — `X-Content-Type-Options: nosniff`, `Referrer-Policy:
no-referrer`, `Strict-Transport-Security`, `Permissions-Policy` and a
`Content-Security-Policy` — and they live in
`site/security-headers.conf` rather than in
`nginx.conf`, because nginx does not merge `add_header` down the block chain.
A block inherits the enclosing set only for as long as it adds no header of its
own; the moment a `location` sets a `Cache-Control`, it replaces the
server-level set entirely. Every location on this site sets a cache header, so
until this file existed every location but `/health` served its files without
`Referrer-Policy` — `/robots.txt`, `/sitemap.xml`, `/dist/`, `/fonts/`,
`/style.css`, `/demo.js` and the pages themselves.

The Dockerfile copies the file to `/etc/nginx/snippets/security-headers.conf`
and every block in `nginx.conf` — the server block and each location inside it,
`/health` included — opens with `include snippets/security-headers.conf;`.
A header added to that file therefore reaches all of them. The one remaining
way to lose a header is to add a location that forgets the include, which is
why the include is the first line of every block rather than buried in one:
a missing first line is visible where a missing header is not. The check is in
"Building and running" below: `curl -sI` every kind of URL and compare.

`Strict-Transport-Security` is `max-age=31536000; includeSubDomains`, so every
subdomain of `bugbottle.dev` has to answer over https. `Permissions-Policy`
switches off the camera, the microphone, geolocation and the other browser
features this site never asks for. The clipboard is not on the list, because
the copy buttons write to it.

### The Content-Security-Policy

```
default-src 'self'; script-src 'self' https://stats.mahoje.dk;
connect-src 'self' https://stats.mahoje.dk; img-src 'self' data:;
style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
```

The pages speak to no other host than our own visit counter.
`default-src 'self'` is that rule written where a browser enforces it: the site
is static and self-hosts both typefaces and its copy of `dist/`, so the strict
default costs the site nothing and a third-party script that ever appeared in
one of these files would simply not run.

The one exception is the visit counter: the live policy also has
`script-src 'self' https://stats.mahoje.dk` and
`connect-src 'self' https://stats.mahoje.dk`. That host is the self-hosted,
cookieless Umami. Every page carries its tracker tag (`s.js` with the public
website id, `data-domains="bugbottle.dev"` and
`data-before-send="umamiBeforeSend"`), and `/visit-counter.js`, which the policy
allows because it is on `'self'`, defines that hook: only the path and the
`utm_*`/`ref` tags of a page URL are sent, never the rest of a query string, and
a referrer loses its query. The same file reports clicks on links to another
host (`Outbound Link: Click`) and on files (`File Download`), both with a `url`
prop. Beside the first, three destinations have an event of their own:
`checkout-klik` for the donation link (`produkt: "bugbottle-donation"` and
`kilde`), and `github-klik` and `npm-klik` (`url` and `kilde`). `kilde` is the
`utm_source` in the current page's address, or `ingen-utm`. The five `utm_*` tags
are read from that address at the moment of the click and are never stored in the
browser (no storage, no cookies). On a click the donation link
gets those tags and a `client_reference_id` of `bugbottle_<page>_<utm_source>`,
cut to the characters Stripe accepts, since it drops the rest in silence. There is no inline script because the policy allows none.

Two directives are wider than `'self'`, and neither is for the pages.
`img-src` allows `data:` because a screenshot arrives as a
`data:image/png;base64,` URL, is shown in an `<img>` before it is sent, and is
exported the same way by the annotator. `style-src` allows `'unsafe-inline'`
because the panel used to put its stylesheet in its shadow root as a `<style>`
element. Since #241 the sheet is constructed in script and the panel is styled
under `style-src 'self'`, which `npm run smoke:csp` checks, and nothing in
`site/*.html`, `demo.js`, `docs.js` or the generated documentation carries an
inline style or an inline script. Tightening the header is a change of its own.
`object-src 'none'` because there are no plugins,
`frame-ancestors 'none'` because nobody frames this site, `base-uri 'self'` so
an injected `<base>` cannot re-point every relative URL, and
`form-action 'self'` because the site posts nowhere.

`scripts/a11y-site.mjs` parses this file and answers with the same headers, so
the audited pages see the policy that will be served and a blocked resource
fails the audit — Chrome logs one as a console error, and the script also
listens for `securitypolicyviolation` so the report names the directive.

## The copy buttons

Every `.slab` on the page, the install command in the hero included, gets a copy button, built in `demo.js` rather than
written into the two HTML files: the label then follows
`document.documentElement.lang` in one place, and a browser without
`navigator.clipboard` — or a page served over plain HTTP — never gets a button
that cannot do anything. The button on the demo payload starts hidden and
appears when there is a report to copy.

## Motion

One piece, which degrades to a finished page when it cannot run: `demo.js`
reveals sections with one `IntersectionObserver` as the reader scrolls to
them. The class that hides a section before it is revealed is set from
JavaScript, so a browser without it — or one asking for reduced motion —
never hides anything. Every animation and transition is switched off under
`prefers-reduced-motion`, `scroll-behavior` goes back to `auto`, and the one
scroll a script asks for — `demo.js` bringing the rendered payload into view
after a send — jumps rather than glides, since no stylesheet can reach that
one. `scripts/a11y-site.mjs` audits the pages in that state and fails if
anything still moves. A headless full-page screenshot that never scrolls
the real viewport will not trigger this — scroll through the page first, or
the shot will show sections stuck invisible below the fold.

## The first screen

At 390x844 and 1440x900 the first screen holds the install command with a copy
button, the link to star the repository, and one line with the WordPress plugin
and the Marketplace action. On a phone the demo's corner button stays away while
the hero's own "Open the panel" is in view, because it would sit on top of the
text; `demo.js` sets the class and `style.css` does the hiding. Below 48rem
every link and button is at least 44x44 pixels. A link inside a sentence gets
there by padding, which leaves the leading alone.

`scripts/landing-check.mjs` measures all of that in Chrome, in both languages,
and names whatever is missing, covered, too small or overlapping. It is the
third part of `npm run a11y`; `--origin` aims it at a running container.

## Version, sizes and the release date

The version, the release date and the script tag's pin are written into both
pages rather than templated, since the page has no build step of its own.
`scripts/release.mjs` moves all three, and `tests/landing-page.test.ts` fails
when they disagree with `package.json` or `CHANGELOG.md`.

The sizes are measured by hand, and the caption says which code they were
measured on; the release script leaves both alone. To refresh them, pack this
checkout, install the tarball in a scratch project and bundle each entry with the
recipe in `ci.yml`, then change the figures and the caption together, in both
pages. The scratch `package.json` must not say `"type": "commonjs"`, which npm 11
writes: esbuild then wraps the entries that start a recorder and adds about 120
bytes to each. A kB is 1024 bytes. An entry `npm run check:sizes` measures gets
the number that script prints, and the `bugbottle` row is its `hello` bundle: the
console recorded and a report sent. The README, `docs/reference.md`,
`compare.md`, `da/sammenlign.md`, `self-hosted.md` and `support.md` repeat some
of the figures and move with them.

## Building and running

The build context must be the repository root so `dist/` can be copied in.
Build `dist/` first.

```bash
npm run build
docker build -f site/Dockerfile -t bugbottle-site .
docker run -d -p 8089:80 --name bugbottle-site bugbottle-site
```

Then check the things that must answer 200:

```bash
curl -si localhost:8089/ | head -1
curl -si localhost:8089/da/ | head -1
curl -si localhost:8089/health | head -1
curl -si localhost:8089/dist/ui/index.js | head -1
curl -si localhost:8089/docs/ | head -1
curl -si localhost:8089/docs/api/ | head -1
curl -si localhost:8089/docs/search.json | head -1
curl -si localhost:8089/compare/ | head -1
curl -si localhost:8089/da/sammenlign/ | head -1
curl -si localhost:8089/da/kom-i-gang/ | head -1
curl -si localhost:8089/docs/changelog/ | head -1
curl -si localhost:8089/sitemap.xml | head -3
curl -si localhost:8089/robots.txt | head -3
curl -si localhost:8089/llms.txt | head -3
curl -si localhost:8089/fonts/sourcesans3-400.woff2 | head -1
curl -si localhost:8089/panel-narrow.png | head -1
```

`/health` returns `ok` as `text/plain` and is not logged — it is what the
container platform polls.

And that the alias host redirects while the canonical one serves. nginx reads
the `Host` header, so both can be checked against the same container:

```bash
curl -sI -H "Host: bugbottle.mahoje.dk" localhost:8089/docs/ | head -2
curl -sI -H "Host: bugbottle.mahoje.dk" localhost:8089/health | head -1
curl -sI -H "Host: bugbottle.dev" localhost:8089/docs/ | head -1
```

`301` with `Location: https://bugbottle.dev/docs/`, then `200`, then `200`.

And that the files a page loads are kept for a year while the page is not:

```bash
curl -sI localhost:8089/ | grep -i cache-control
for p in $(curl -s localhost:8089/ | grep -oE '"/[^"]+\.(css|js|woff2)"' | tr -d '"'); do
  echo "$p $(curl -sI "localhost:8089$p" | grep -i cache-control)"
done
```

And that every one of them carries the same five security headers, which is
the thing an `add_header` in a `location` quietly takes away:

```bash
for p in / /robots.txt /sitemap.xml /dist/bugbottle.js /style.css /docs/          /fonts/sourcesans3-400.woff2 /schema/report.json /health /nope; do
  echo "== $p"
  curl -sI "localhost:8089$p" | grep -i -E 'x-content-type-options|referrer-policy|strict-transport|permissions-policy|content-security-policy'
done
```

Five lines under every path — the 404 included, which is why `/nope` is in the
list — or something in `nginx.conf` has stopped including the snippet.

## The two hosts

`bugbottle.dev` is the canonical host: it is what the `<link rel="canonical">`
and `og:url` on every page say, what `sitemap.xml` and `robots.txt` are written
with, and what the README and the npm `homepage` point at.

`bugbottle.mahoje.dk` is the alias, the address the site had first. It is
attached to the same Dokploy application, and the second `server` block in
`nginx.conf` answers every request for it with
`301 https://bugbottle.dev$request_uri` — the same path and query on the
canonical host — so bookmarks and whatever a crawler still remembers converge
on one origin. Nothing is served under the alias except `/health`, which
answers 200 there as it does on the canonical host, because Dokploy polls it
and a redirect would read as a failure.

Traefik terminates TLS for both and forwards the request with its original
`Host`, which is what lets an exact `server_name` catch the alias before the
catch-all block. `www.bugbottle.dev` never reaches nginx: a Cloudflare rule
redirects it to the apex.

## Deploying

Dokploy application, Dockerfile build, `site/Dockerfile` with the repository
root as the context, port 80, health check path `/health`, domains
`bugbottle.dev` and `bugbottle.mahoje.dk` with TLS from Traefik — both are
attached to the application, and the alias is redirected in nginx rather than
detached, so an old link answers rather than failing to resolve. Because
`dist/` is baked into the image, a release that rebuilds `dist/` needs a
redeploy for the demo to run the new version.

## What this must not do

`site/` is not part of the npm package: `files` in `package.json` is `dist`
only, and nothing under `src/` may import from here.
