# bugbottle

[![npm](https://img.shields.io/npm/v/bugbottle)](https://www.npmjs.com/package/bugbottle) [![CI](https://github.com/mahope/bugbottle/actions/workflows/ci.yml/badge.svg)](https://github.com/mahope/bugbottle/actions/workflows/ci.yml) [![MIT](https://img.shields.io/badge/licence-MIT-blue)](https://github.com/mahope/bugbottle/blob/main/LICENSE)

In-app bug reports that arrive with the console errors, the page and an optional screenshot attached, sent to an endpoint you own.

```bash
npm i bugbottle
```

Mount the ready-made panel:

```ts
import { initConsoleBuffer } from "bugbottle";
import { mountBugbottle } from "bugbottle/ui";

initConsoleBuffer();
mountBugbottle({ endpoint: "/api/feedback" });
```

Or, with no build step, one script tag:

```html
<script
  src="https://cdn.jsdelivr.net/npm/bugbottle@1.2.1/dist/bugbottle.js"
  data-endpoint="/api/feedback"
></script>
```

- **Documentation:** [bugbottle.dev/docs](https://bugbottle.dev/docs/), with a live demo on [bugbottle.dev](https://bugbottle.dev/) ([på dansk](https://bugbottle.dev/da/))
- **WordPress:** [the plugin](https://github.com/mahope/bugbottle-wordpress) brings both the panel and the receiving end ([guide](https://bugbottle.dev/docs/wordpress/))
- **GitHub Action:** [validate exported reports in CI](https://github.com/marketplace/actions/bugbottle-report-validator)

## Receive the report

The endpoint is one route handler in the application you already run. This one
needs no database: it writes one JSON file per report, with the picture beside
it when there is one.

```ts
// app/api/feedback/route.ts
import { handleReport, fileStore } from "bugbottle/server";

const store = fileStore({ dir: "./reports" }).store;

export async function POST(request: Request) {
  return handleReport(request, { store, rateLimit: { limit: 20, windowMs: 60_000 } });
}
```

`handleReport` checks every field before it reaches your disk and answers
`201 { id }`. Two limits keep a script from filling that disk. Past 20 requests
a minute the answer is `429` and nothing is stored; the count is shared by every
visitor until you
[say how to tell them apart](https://bugbottle.dev/docs/receiving-a-report/).
Past 2000 reports or 500 MB, `fileStore` deletes the oldest reports, pictures
included, to make room for the new one. A directory already over 500 MB at the
start is not trimmed for its size until you set `maxTotalBytes`.

The same function works wherever you speak the web `Request`:
Next.js, Hono, Cloudflare Workers, Bun. For
[Express](https://bugbottle.dev/docs/express/) and
[Fastify](https://bugbottle.dev/docs/fastify/) there is an adapter, and
[NestJS](https://bugbottle.dev/docs/nestjs/) uses one of the two. Signatures,
retention and custom stores are in
[Receiving a report](https://bugbottle.dev/docs/receiving-a-report/).

![The bugbottle panel open over a page: a message about a save button that does nothing, the element the reporter pointed at, and a send button.](https://bugbottle.dev/panel-narrow.png)

## Why

Error trackers catch what throws. They cannot catch what merely looks wrong,
and they never tell you what the person was doing when it did. *"The save
button does nothing"* is not a report anyone can act on.

bugbottle collects the context at the moment someone notices: the page, the
viewport, the recent console errors, the element they point at, and optionally
a picture of what they were looking at. It POSTs that as JSON to a route you
already own.

- **Headless when you want it.** The panel is optional. Build your own form
  with [React](https://bugbottle.dev/docs/the-form-react/),
  [Vue](https://bugbottle.dev/docs/the-form-vue/),
  [Svelte](https://bugbottle.dev/docs/the-form-svelte/),
  [Solid](https://bugbottle.dev/docs/the-form-solid/) or
  [plain functions](https://bugbottle.dev/docs/the-form-anything-else/).
- **Your backend.** There is no dashboard and no hosted service to sign up for.
- **Small.** Zero dependencies. Recording the console and sending a report is
  about 2.3 kB gzipped, a framework adapter with the element picker 6.1 kB and
  the panel 13.0 kB. The script tag, which carries everything, is 27.9 kB, and
  the slim one 24.3 kB.
- **Your language, your brand.** Eight bundled locales, every string
  overridable, and a panel
  [themed with a handful of CSS variables](https://bugbottle.dev/docs/languages-and-branding/).

It is not a dashboard, not session replay and not a hosted service.
[Compared with the alternatives](https://bugbottle.dev/compare/) says when
something else is the better choice.

## Add a screenshot

Pictures need a renderer, so they cost nothing until you ask for them:

```bash
npm i html-to-image
```

```ts
import { mountBugbottle } from "bugbottle/ui";
import { htmlToImage } from "bugbottle/html-to-image";

mountBugbottle({ endpoint: "/api/feedback", screenshot: htmlToImage });
```

The renderer, about 5.3 kB gzipped, is downloaded when the first picture is
taken, as long as your bundler splits code. The panel takes its first one when
it mounts.

Form fields are masked before the picture is taken. With one more import each,
the reporter can [mark the picture up](https://bugbottle.dev/docs/screenshots/#marking-the-picture)
or [choose what it shows](https://bugbottle.dev/docs/screenshots/#choosing-what-the-picture-shows).
A mark follows the finger that began it, and an interrupted one is dropped.

## Please read this part

A screenshot of your application contains whatever the reporter could see. In a
clinical system that can mean a patient photograph; in a payroll tool, a salary;
in yours, perhaps somebody's inbox or a half-written message they had not sent
yet.

Three things follow, and the library cannot do them for you:

1. **Put screenshots somewhere private.** If your object storage bucket has a
   public read policy — many media buckets do — anything you write to it can be
   fetched by anyone holding the URL. Use a separate bucket with no public
   policy.
2. **Serve them back through an authenticated route.** Never give a screenshot
   a public URL. Look the storage key up from the row rather than taking it from
   the request, so an id cannot be used to walk your bucket.
3. **Say so before the picture is taken.** Put it in the form, next to the
   checkbox — not in a policy nobody opens.

[The full section](https://bugbottle.dev/docs/please-read-this-part/) covers
masking, scrubbing and the contact field. Field values in a picture are masked
unless you switch it off; the text and the page URL of a report are redacted only
when you pass `scrub: scrubReport`.
[The privacy checklist](https://bugbottle.dev/docs/privacy-checklist/) goes
through a report field by field.

## Where to go next

| You want to | Read |
|---|---|
| Catch your framework's own errors | [Every framework, one table](https://bugbottle.dev/docs/every-framework-one-table/): React, Vue, Svelte, SvelteKit, Solid, Next.js, Angular, Nuxt, Astro, React Router, TanStack Router and TanStack Query |
| Send reports to email, Slack, Discord, Teams, GitHub, GitLab, Jira, Linear, Sentry or a webhook | [Sending it somewhere](https://bugbottle.dev/docs/sending-it-somewhere/) |
| Configure the panel | [The ready-made panel](https://bugbottle.dev/docs/the-ready-made-panel/) |
| Configure the script tag, or pin it with a hash | [One script tag](https://bugbottle.dev/docs/one-script-tag/) |
| Record clicks, failed requests, timings or a replay | [What happened before](https://bugbottle.dev/docs/what-happened-before/), [What the network did](https://bugbottle.dev/docs/what-the-network-did/), [Performance and storage](https://bugbottle.dev/docs/performance-and-storage/), [Replay with rrweb](https://bugbottle.dev/docs/replay-with-rrweb/) |
| Keep reports while the network is down | [When the network is down](https://bugbottle.dev/docs/when-the-network-is-down/) |
| See every export and the payload | [API](https://bugbottle.dev/docs/api/), [The payload](https://bugbottle.dev/docs/the-payload/) |
| Run something complete | [A working example](https://bugbottle.dev/docs/a-working-example/), and [an inbox in one container](https://github.com/mahope/bugbottle/tree/main/examples/inbox) |
| See what changed | [Changelog](https://bugbottle.dev/docs/changelog/) |

The documentation is written in
[docs/reference.md](https://github.com/mahope/bugbottle/blob/main/docs/reference.md)
and published from there.

## Contributing and licence

bugbottle is actively maintained free open source under the
[MIT licence](https://github.com/mahope/bugbottle/blob/main/LICENSE), with no
paid tier. Issues and pull requests are welcome:
[CONTRIBUTING.md](https://github.com/mahope/bugbottle/blob/main/CONTRIBUTING.md)
has the conventions, and
[SECURITY.md](https://github.com/mahope/bugbottle/blob/main/SECURITY.md) says
how to report a vulnerability. If it saves you time, you can
[support it](https://bugbottle.dev/support/).

Written by Mads Holst Jensen and published by [Mahope](https://mahoje.dk),
Denmark. The site has a [privacy policy](https://bugbottle.dev/privacy/) and
[terms](https://bugbottle.dev/terms/).
