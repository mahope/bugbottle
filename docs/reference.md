# bugbottle reference

> **Actively maintained.** bugbottle is free open source under the MIT licence,
> with no paid tier. Fixes and features are still being added, and issues and
> pull requests are welcome.

Headless in-app bug reports that arrive with the evidence attached.
Your UI, your endpoint, a few kilobytes.

Error trackers catch what throws. They cannot catch what merely looks wrong,
and they never tell you what the person was doing when it did. *"The save
button does nothing"* is not a report anyone can act on.

bugbottle collects the context at the moment someone notices — the page, the
viewport, the recent console errors, the element they point at, optionally a
picture of what they were looking at — and POSTs it as JSON to a route you
already own.

![The bugbottle panel open over a page: a message about a save button that does nothing, the element the reporter pointed at, and a send button.](https://bugbottle.dev/panel-narrow.png)

```bash
npm install bugbottle
npm install html-to-image   # optional, only if you want screenshots
```

Without npm, install the tagged release straight from GitHub, or import the
built files from the jsDelivr CDN — `dist/` is committed for exactly that:

```bash
npm install github:mahope/bugbottle#v1.3.0
```

```js
import { initConsoleBuffer, buildReport, sendReport } from "https://cdn.jsdelivr.net/gh/mahope/bugbottle@v1.3.0/dist/index.js";
```

- **Headless, in your framework.** You render the form — with the React hook,
  the Vue composable, the Svelte store, the Solid accessors, or the three plain
  functions underneath them. The chrome around a feedback widget is exactly the part
  that differs between applications, so this owns the state, the capture and
  the submit — not your markup.
- **Bring your own backend.** There is no dashboard and no hosted service to
  sign up for. A report is a JSON body on a `fetch`; the receiving end is a
  route handler you write, with the validation helpers shipped alongside.
- **Nothing in your bundle you did not ask for.** Zero dependencies.
  Recording the console and sending a report is about 2.3 kB gzipped; with the
  element picker and the React, Vue, Svelte or Solid adapter, 6.1 kB; the
  optional ready-made panel, 13.0 kB; the picture annotator 1.6 kB on top of it,
  and only for the applications that ask for it;
  breadcrumbs 1.3 kB; the network log
  1.3 kB; the timings and storage snapshot 1.2 kB; the offline queue 2.2 kB;
  shake-to-report 0.7 kB;
  the everything script tag, 27.9 kB, and the slim one 24.3 kB. `html-to-image`
  is only pulled in by the module that imports it, and downloaded with the first
  picture; the annotator only by the panel you handed it to, and the scrubber
  only by the code that calls it.
- **Sends itself onward.** Email through Resend, a Slack, Discord or plain
  webhook, an issue in GitHub, GitLab, Jira or Linear, or an event in Sentry —
  eleven server-side sinks over one Markdown rendering, keys never in the
  browser.
- **Your language, your brand.** Eight bundled locales, every string
  overridable, and a panel themed with a handful of CSS variables.
- **Server helpers included.** Every field a browser sends is checked before it
  reaches your database, because that is where the sharp edges are.

### What it is not

Not a dashboard, not session replay, not a hosted service. If you want
annotated issues filed in Jira by a vendor, look at Marker.io or Jam. If you
want to record everything a user does, look at rrweb. bugbottle is the smallest
thing that turns *"it's broken"* into a reproducible payload, and stays out of
the way otherwise. The optional panel in `bugbottle/ui` is a convenience over
the same core, not the product.

### A first report, end to end

Everything above is a promise; this is the proof of it. Two files, and the
first of them is the button. `initConsoleBuffer()` runs once at start-up,
because a
report can only carry the console errors that were recorded *before* the
reporter pressed the button — that one call is the whole difference between a
report and a screenshot:

```ts
// app/report-button.ts
import { initConsoleBuffer, buildReport, sendReport } from "bugbottle";

initConsoleBuffer();

reportButton.addEventListener("click", async () => {
  const report = buildReport({ type: "bug", message: messageInput.value });
  const { id } = await sendReport("/api/bugbottle", report);
  console.log("stored as", id);
});
```

The receiving half is one route handler, and it needs no database — one JSON
file per report, with the picture beside it when there is one:

```ts
// app/api/bugbottle/route.ts
import { handleReport, fileStore } from "bugbottle/server";

const store = fileStore({ dir: "./reports" }).store;

export async function POST(request: Request) {
  return handleReport(request, { store, rateLimit: { limit: 20, windowMs: 60_000 } });
}
```

`handleReport` checks every field before it reaches your disk, so the file in
`./reports` is already a validated report and not a guess. The reply is
`201 { id }`, and that `id` is the one `sendReport` handed back above.

Two limits keep a script from filling that disk. Past 20 requests a minute the
answer is `429` and nothing is stored; the count is shared by every visitor
until you say how to tell them apart, with `remoteAddress` or `trustProxy` in
[Receiving a report](#receiving-a-report). Past 2000 reports or 500 MB,
`fileStore` deletes the oldest reports, pictures included, to make room for the
new one. A directory already over 500 MB at the start is not trimmed for its size
until you set `maxTotalBytes`.

`export async function POST` is a Next.js route handler, a Hono handler minus
the `app.post`, a Cloudflare Worker and a Bun route. The same file compiles
wherever you already speak the web `Request`; where you do not,
[`expressHandler`](#receiving-a-report) and
[`fastifyHandler`](#receiving-a-report) are the translation.

The report above carries no picture, on purpose: `captureScreenshot` needs
`html-to-image`, and a report is worth sending without one. Add the capture
when you want the screenshot, reach for
[`bugbottle/ui`](#the-ready-made-panel) when you would rather not write the
form, and read [Receiving a report](#receiving-a-report) when you want the
sinks that turn the file into a Slack message, a GitHub issue or an email.
[A working example](#a-working-example) is the same round trip you can run,
if you would rather read someone else's two files than write yours first.

## Recording console errors

Call this once, from client-side code, as early as your app can manage.
Anything that happens before it is not in the buffer.

```ts
import { initConsoleBuffer } from "bugbottle";

initConsoleBuffer();
```

Only `error` and `warn` are recorded, along with uncaught errors and unhandled
promise rejections. `log` and `debug` are deliberately left alone: they are
noisy, and in most applications they are where stray user data ends up. The
original console functions are always called through, so nothing disappears
from your devtools.

Arguments that cannot be inspected become `[Unserialisable]` in the captured
message; readable arguments and the message length limit are preserved.
Recording failures never prevent the original console call.

An uncaught error or a rejection also carries its stack, normalised to at most
ten frames of `{ file, line, col, fn? }` — V8, Firefox and Safari all write it
differently, and one small parser reads all three. A frame is a position and
nothing else: no line of source is ever read or sent, so resolving it stays
your side, with your own source maps. Entries from `console.error` carry no
frames; the browser gives none.

`getConsoleBuffer()` returns an independent snapshot, including stack arrays
and frames. Changing a returned snapshot cannot change later reports.

In a server-rendered app, make sure this runs in the browser only — it patches
whichever `console` it finds.

Every recorder in the package returns its own stop, so a hot-reloaded module or
a test can undo what it started without importing a second name:

```ts
const stop = initConsoleBuffer();
stop(); // owned console wrappers restored, the buffer empty
```

Stopping preserves wrappers installed later by the host application. Retained
bugbottle wrappers still forward each call, but stop recording permanently,
including after a new recording session starts.

## window.onerror and unhandledrejection

The browser has two events for an error nothing in your code caught, and they
split the work. `error` fires for a script error thrown synchronously — during
load, or inside an event handler. A promise that is rejected with no handler
attached fires `unhandledrejection` **instead of** `error`, never both. Both are
dispatched on `window`, and neither bubbles: they exist so that something
outside the stack can listen, which is exactly what a reporter is.

That is the mechanism the console buffer is built on, and this page is mostly
about what the two events do *not* tell you, because that is where a captured
error stops being useful.

### Two signatures, and one of them is a trap

```ts
window.addEventListener("error", (event) => {
  // one ErrorEvent: message, filename, lineno, colno, error
});

window.onerror = (message, source, lineno, colno, error) => {
  // five arguments, for historical reasons
  return true; // stop the browser printing it — the script still stops
};
```

The handler *property* is the only event handler on `window` that receives more
than one argument, and that asymmetry is thirty years old: `addEventListener`
gives you an `ErrorEvent`, `onerror` gives you the same five fields loose. The
other trap is the return value — `true` cancels the console output, where every
other handler property cancels by returning `false`.

`unhandledrejection` arrives as a `PromiseRejectionEvent` whose `reason` is
whatever was rejected, and it is cancelable too: `event.preventDefault()` keeps
the browser from printing it. Both pages are on MDN, read 28 September 2026:
[Window: error event](https://developer.mozilla.org/en-US/docs/Web/API/Window/error_event)
and
[Window: unhandledrejection event](https://developer.mozilla.org/en-US/docs/Web/API/Window/unhandledrejection_event).

### Five things that decide whether what you captured is any use

**1. `error` on an element is a different event.** A resource that fails to load
— an `<img>` that 404s, a `<script>` with a bad `src` — fires `error` on that
element, and it does not bubble, so a `window` listener without
`capture: true` never sees it. Nothing in it describes a script throwing, and
`event.error` is `undefined`, so a handler written for the window form reads
nothing at all.

**2. A cross-origin script tells you nothing, and a cross-origin rejection
tells you nothing at all.** For an error thrown in a script served from another
origin, the browser reports `Script error.` and withholds the message, the file
and the stack, because handing them to the page would leak that origin's
internals. The fix is on the serving side: `crossorigin="anonymous"` on the
`<script>` tag and a CORS header on the response. For rejections the browser
goes further — a rejection originating in a cross-origin script **does not fire
`unhandledrejection` at all**, because the event carries the reason. That one is
not fixable from the page, and it is the only place where an error is hidden on
purpose.

**3. A Worker is a different global scope.** A `window` listener sees nothing
from a web worker, a service worker or a worklet — they have their own global
with the same two events. `initConsoleBuffer` adds its two listeners only when
`window` is there, so a report carries no worker errors unless you pass them in
yourself; the same is true of `onUncaughtError` in
[bugbottle/triggers](#opening-it-without-a-button), which listens on whatever
host you hand it.

**4. `event.error` is whatever was thrown.** `throw "no seat"` and
`throw { code: 409 }` reach the listener as a string and as a plain object,
neither of which has a `.stack`. The console buffer reads `e.error?.stack` and
its parser answers "no frames" for anything that is not a stack string, so the
entry still lands — with the message and no frames, which is the correct answer
and not a bug.

**5. The console line may never have existed.** An error hook that *replaces*
`console.error` takes the entry the ring buffer would have recorded, so a report
built around a global handler can come out with nothing in the console section.
This is the sixth place we have had to write this down, and it is the first
thing to check when a report arrives with an empty console: Vue, Nuxt, React
Router and Hono all do it, and the
[React page](#react), the [Nuxt page](#nuxt) and the
[Hono page](#hono) each say so where it happens.

### What an uncaught error puts in a report

One line for the reader — `Uncaught: <message> (<file>:<line>)` — and up to ten
frames parsed out of `e.error.stack`, in the V8, Firefox and Safari shapes. A
frame is `file`, `line`, `col` and an optional function name: a position and
nothing else, because no line of source is ever read, and resolving a frame
against your own source maps is your side of the deal. An unhandled rejection
contributes the serialised reason the same way, from `reason.stack`.

Those entries sit in the same ring buffer as `console.error` and `console.warn`,
which is the point of a report: the ten lines before the crash are usually what
makes it reproducible.

### The short version

The whole browser API, if you are wiring it up yourself:

```ts
window.addEventListener("error", (event) => {
  console.warn(`Uncaught: ${event.message} (${event.filename}:${event.lineno})`, event.error);
});

window.addEventListener("unhandledrejection", (event) => {
  console.warn(`Unhandled rejection: ${event.reason}`);
});
```

Or the one line that also keeps the ring buffer, the frames and the position:

```ts
import { initConsoleBuffer } from "bugbottle";

initConsoleBuffer(); // returns the stop, as every recorder in the package does
```

Have the panel open by itself, and queue the report while the network is down,
with `openOnError` and [the queue](#when-the-network-is-down) — both are
described under [Opening it without a button](#opening-it-without-a-button).

## The form (React)

```tsx
import { useBugReport } from "bugbottle/react";
import { htmlToImage } from "bugbottle/html-to-image"; // optional

function ReportForm() {
  const report = useBugReport({
    endpoint: "/api/feedback",
    screenshot: htmlToImage, // leave out to disable screenshots
  });

  return (
    <form data-bugbottle onSubmit={(e) => { e.preventDefault(); void report.submit(); }}>
      {report.types.map((t) => (
        <button key={t} type="button" onClick={() => report.setType(t)}>
          {t}
        </button>
      ))}

      <textarea
        value={report.message}
        onChange={(e) => report.setMessage(e.target.value)}
      />

      {report.canScreenshot && (
        <label>
          <input
            type="checkbox"
            checked={report.includeScreenshot}
            onChange={(e) => report.toggleScreenshot(e.target.checked)}
          />
          Attach a picture of this page
        </label>
      )}

      {report.screenshot && <img src={report.screenshot} alt="" />}

      <button type="button" onClick={() => void report.pickElement()}>
        {report.isPicking ? "Click anything to attach it — Esc to stop" : "Point at the element"}
      </button>
      <ul>
        {report.elements.map((el, i) => (
          <li key={i}>
            <code>{el.selector}</code> {el.text}
            <button type="button" onClick={() => report.removeElement(i)}>×</button>
          </li>
        ))}
      </ul>

      <p role="status">{report.statusMessage}</p>
      <button disabled={report.isSending}>Send</button>
    </form>
  );
}
```

Call `report.open()` when the form appears, so the screenshot shows what they
were looking at rather than the form on top of it. Anything marked
`data-bugbottle` is left out of the picture and cannot be picked — put it on
your panel and your trigger button.

Overlapping `submit()` calls on the same form share one promise and one
delivery attempt, including `onSent` and queueing. They resolve to `true`
when sent or queued, or `false` on failure. After it settles, a later call
can submit another report. This applies to all four framework adapters.

Every adapter also carries `contact` and `setContact`, for a form that asks
how to reach the reporter — an ordinary input bound the way `message` is:

```tsx
<input
  type="email"
  value={report.contact}
  onChange={(e) => report.setContact(e.target.value)}
/>
```

Nothing validates it, and an empty one is left out of the body entirely, so a
form without such a field sends no `contact` key at all. In Vue it is a
writable ref (`v-model="contact"`), in Svelte `$form.contact` with
`form.setContact(…)`, in Solid the accessor `contact()`. It is personal data
once you ask for it: see [Please read this part](#please-read-this-part).

`reset()` starts a new draft. It detaches an active submission rather than
aborting it: the original approved payload still reaches the endpoint or,
on a retryable failure, the queue supplied when it was submitted. Its promise
still resolves with the delivery/queue result, but late completion cannot clear
the new message, contact or attachments, change its status, or call `onSent`.
`destroy()` also detaches pending submissions and aborts an active element pick.
This contract applies to all four form adapters, including Svelte's
`form.reset()` and `form.destroy()`. Neither action cancels delivery already
in progress.

Other options: `initialType`, `screenshotFor` and `consoleFor` (which report
types get a picture and the console; bugs only by default), `extra` (fields
merged into the body — an app version, a tenant id), `headers` and
`credentials` (for an authenticated or cross-origin endpoint), `timeoutMs`,
`onSent`, `parseError`, and `messages` for translated strings. The defaults are English.

For all four framework adapters, `onSent(id)` runs after delivery and form
cleanup. A synchronous exception from it is logged with `console.error(error)`;
the report stays `sent`, `submit()` resolves `true`, and no copy is queued.
The callback is not awaited; handle rejections inside an asynchronous callback.

## The form (Vue)

The same state machine, as refs. `type` and `message` are writable, so
`v-model` works on them directly.

Run the [compiled Vue example](https://github.com/mahope/bugbottle/blob/main/examples/vue/README.md) for a local form,
receiver and browser submission smoke test.

```vue
<script setup lang="ts">
import { useBugReport } from "bugbottle/vue";
import { htmlToImage } from "bugbottle/html-to-image"; // optional

const report = useBugReport({
  endpoint: "/api/feedback",
  screenshot: htmlToImage, // leave out to disable screenshots
});
// Top-level refs are unwrapped by Vue templates, including v-model.
const { message, isSending, statusMessage, canScreenshot, includeScreenshot,
  screenshot, isPicking, elements } = report;
</script>

<template>
  <form data-bugbottle @submit.prevent="report.submit()">
    <button v-for="t in report.types" :key="t" type="button" @click="report.setType(t)">
      {{ t }}
    </button>

    <textarea v-model="message" />

    <label v-if="canScreenshot">
      <input
        type="checkbox"
        :checked="includeScreenshot"
        @change="report.toggleScreenshot(($event.target as HTMLInputElement).checked)"
      />
      Attach a picture of this page
    </label>
    <img v-if="screenshot" :src="screenshot" alt="" />

    <button type="button" @click="report.pickElement()">
      {{ isPicking ? "Click anything to attach it — Esc to stop" : "Point at the element" }}
    </button>
    <ul>
      <li v-for="(el, i) in elements" :key="i">
        <code>{{ el.selector }}</code> {{ el.text }}
        <button type="button" @click="report.removeElement(i)">×</button>
      </li>
    </ul>

    <p role="status">{{ statusMessage }}</p>
    <button :disabled="isSending">Send</button>
  </form>
</template>
```

Call `report.open()` when the form appears. The subscription is torn down with
the effect scope the composable was called in — the component, normally; call
`report.destroy()` yourself if you called it outside one. `vue` is an optional
peer dependency, so nothing about it reaches a project that does not use it.

## The form (Svelte)

The same state machine, as a readable store: `$form` for the values, the
methods on `form` for everything the reporter does.

Run the [compiled Svelte example](https://github.com/mahope/bugbottle/blob/main/examples/svelte/README.md) for a local form,
receiver and browser submission smoke test.

```svelte
<script lang="ts">
  import { createBugReport } from "bugbottle/svelte";
  import { htmlToImage } from "bugbottle/html-to-image"; // optional
  import { onDestroy, onMount } from "svelte";

  const form = createBugReport({
    endpoint: "/api/feedback",
    screenshot: htmlToImage, // leave out to disable screenshots
  });

  onMount(() => form.open());
  onDestroy(() => form.destroy());
</script>

<form data-bugbottle on:submit|preventDefault={() => form.submit()}>
  {#each $form.types as t}
    <button type="button" on:click={() => form.setType(t)}>{t}</button>
  {/each}

  <textarea value={$form.message} on:input={(e) => form.setMessage(e.currentTarget.value)} />

  {#if $form.canScreenshot}
    <label>
      <input
        type="checkbox"
        checked={$form.includeScreenshot}
        on:change={(e) => form.toggleScreenshot(e.currentTarget.checked)}
      />
      Attach a picture of this page
    </label>
  {/if}
  {#if $form.screenshot}<img src={$form.screenshot} alt="" />{/if}

  <button type="button" on:click={() => form.pickElement()}>
    {$form.isPicking ? "Click anything to attach it — Esc to stop" : "Point at the element"}
  </button>
  <ul>
    {#each $form.elements as el, i}
      <li><code>{el.selector}</code> {el.text}
        <button type="button" on:click={() => form.removeElement(i)}>×</button>
      </li>
    {/each}
  </ul>

  <p role="status">{$form.statusMessage}</p>
  <button disabled={$form.isSending}>Send</button>
</form>
```

`svelte` is an optional peer dependency, and only its `Readable` type is used:
the store contract is one function, implemented here, so the adapter adds no
runtime dependency at all.

## The form (Solid)

The same state machine, as accessors: every value is a function, so the JSX
tracks exactly what it reads.

```tsx
import { createBugReport } from "bugbottle/solid";
import { htmlToImage } from "bugbottle/html-to-image"; // optional
import { For, Show, onMount } from "solid-js";

function FeedbackForm() {
  const form = createBugReport({
    endpoint: "/api/feedback",
    screenshot: htmlToImage, // leave out to disable screenshots
  });

  onMount(() => form.open());

  return (
    <form data-bugbottle onSubmit={(e) => (e.preventDefault(), form.submit())}>
      <For each={form.types}>
        {(t) => (
          <button type="button" onClick={() => form.setType(t)}>
            {t}
          </button>
        )}
      </For>

      <textarea value={form.message()} onInput={(e) => form.setMessage(e.currentTarget.value)} />

      <Show when={form.canScreenshot()}>
        <label>
          <input
            type="checkbox"
            checked={form.includeScreenshot()}
            onChange={(e) => form.toggleScreenshot(e.currentTarget.checked)}
          />
          Attach a picture of this page
        </label>
      </Show>
      <Show when={form.screenshot()}>{(src) => <img src={src()} alt="" />}</Show>

      <button type="button" onClick={() => form.pickElement()}>
        {form.isPicking() ? "Click anything to attach it — Esc to stop" : "Point at the element"}
      </button>
      <ul>
        <For each={form.elements()}>
          {(el, i) => (
            <li>
              <code>{el.selector}</code> {el.text}
              <button type="button" onClick={() => form.removeElement(i())}>
                ×
              </button>
            </li>
          )}
        </For>
      </ul>

      <p role="status">{form.statusMessage()}</p>
      <button disabled={form.isSending()}>Send</button>
    </form>
  );
}
```

The subscription is torn down with the owner the function was called in — the
component, normally; call `form.destroy()` yourself if you called it outside
one. `solid-js` is an optional peer dependency, so nothing about it reaches a
project that does not use it.

## Catching render errors (React)

When a component throws, there is no screen left to point at — but there is a
message, a stack and a component stack, which is the best evidence a bug report
ever carries. `BugReportBoundary` catches it and hands your fallback the error
and a `report()` function:

```tsx
import { BugReportBoundary } from "bugbottle/react";

<BugReportBoundary
  endpoint="/api/feedback"
  fallback={(error, report, sending) => (
    <div role="alert">
      <p>This part of the page stopped working.</p>
      <button onClick={report} disabled={sending}>
        {sending ? "Sending…" : "Tell us what happened"}
      </button>
    </div>
  )}
>
  <Orders />
</BugReportBoundary>;
```

`report()` sends a bug report whose message is the error, its stack and the
component stack, and resolves `true` when the endpoint accepted it — so the
button can say "sent". Nothing is sent until it is called: a report is a
message from a person, and sending one on their behalf without asking is
telemetry, which this library is not. `onReport(error, id)` and
`onError(error)` are there for the surrounding application.

Calling it twice files one report: a second call while the first is in flight
gets the same promise, and a call after a successful send does nothing, because
it is the same render error either way. A send that failed can be tried again.
The third argument, `sending`, is true while one is in flight, for a button
that should say so.

For the errors that reach the root, React 19 takes two handlers, and
`createRootErrorHandlers` builds both:

```ts
import { createRoot } from "react-dom/client";
import { createRootErrorHandlers } from "bugbottle/react";

createRoot(node, createRootErrorHandlers({ endpoint: "/api/feedback" })).render(<App />);
```

These do send by themselves, because there is nobody left to ask. Each distinct
error is sent once per `dedupeMs` (60 000 by default, by the same fingerprint
the client and the server share), so a component that throws on every render
sends one report rather than a thousand. Say so in your privacy notice, and
pass `scrub: scrubReport` if a message could carry anything personal.

## Every framework, one table

Twelve frameworks have a page here, and a reader who has just chosen one of them
wants the same four facts from all of them: which hook to wire, which file it
goes in, what it will catch, and what it will miss. That is this page. Everything
below was read out of each framework's own published build or its own source,
and every row links to the page that carries the code, the traps and the
verification throws — this is the map, not a second copy of the twelve.

Three of the four answers are not properties of the framework but of *your*
application, which is why the tables are split. The hook is fixed and the file
is fixed. What it catches depends on where you put the boundary, and what it
misses is the same four classes in every framework, in different words.

### The hook, and the file it goes in

| Framework | The hook | The file | Page |
|---|---|---|---|
| React 19 | `onCaughtError` / `onUncaughtError` | your `createRoot(...)` call | [React](#react) |
| Vue | `app.config.errorHandler` | `main.ts` | [Vue](#vue) |
| Svelte 5 | `<svelte:boundary onerror>` | the component that wraps the app | [Svelte](#svelte) |
| SvelteKit | `handleError` in `src/hooks.ts` | `src/hooks.ts` | [SvelteKit](#sveltekit) |
| Solid | `onError` in a component, **instead of** `<ErrorBoundary>` | the component that wraps the app | [Solid](#solid) |
| Next.js | `error.tsx`, `global-error.tsx` | `app/` | [Next.js](#nextjs) |
| Angular | `ErrorHandler` | `app.config.ts` | [Angular](#angular) |
| Nuxt | `vue:error`, `app:error`, `app:chunkError` | `plugins/bugbottle.client.ts` | [Nuxt](#nuxt) |
| Astro | `astro:hydration-error` | `src/layouts/Base.astro` | [Astro](#astro) |
| React Router | `onError` on `RouterProvider` or `HydratedRouter` | `entry.client.tsx` | [React Router](#react-router) |
| TanStack Router | `onCatch` **plus** `errorComponent` | `router.tsx` | [TanStack Router](#tanstack-router) |
| TanStack Query | `QueryCache`'s `onError` | `query-client.ts` | [TanStack Query](#tanstack-query) |

Two rows in that table are not frameworks with a hook, and both are in it on
purpose. **Astro has no error handler at all** — thirty guides and a hundred
reference pages, none of them about errors — so the one client event it does
emit is the whole integration, and an error inside an already-hydrated island
still has to come from `window.onerror`. **TanStack Query is a data layer, not a
router**: it has no boundary, it never throws by default, and a failed query is
a value you render rather than an exception, so the hook is the cache's
callback.

The count is the thing people get wrong. There is no number of hooks per
framework that predicts whether your reports arrive, because three of the twelve
have a hook that is a *prop on a boundary* rather than a callback you register:
Svelte's is an element in your markup, TanStack Router's is `onCatch` and does
nothing at all unless the same route also has an `errorComponent`, and Next.js's
`error.tsx` is a component the framework renders instead of the broken one.

### What it misses, in four classes

Every gap the twelve pages document is one of these four. They are worth
naming together, because the first one is a framework, the second is a
framework's silence about a *return value* instead of a throw, the third is
production, and the fourth is a page.

**1. A throw the framework never routes to a hook.** Most of it is your own
code: an event handler, a `setTimeout` callback, a `fetch` that rejects inside a
plain `async` function, a WebSocket, a third-party script. `window.onerror` and
`unhandledrejection` are the two that see all of it, and the console buffer
patches both from the first line of the script tag. Three frameworks have a
*named* version of this gap, and all three are quieter than a throw: Solid's
`delegateEvents` calls your handler directly, so an `onClick` throw reaches
`window.onerror` and neither `onError` nor `<ErrorBoundary>` ever hears of it; Angular's
`resource()` and `httpResource()` put the failure in `status()` and `error()`
instead of throwing, and Astro's `action()` returns `{ data, error }` and never
throws either. Nuxt's `useFetch` and `useAsyncData` are the same shape. A report
integration that only has a framework hook misses every one of them, and what
they have in common is that nobody calls them a failure.

**2. A hook that replaces the console line.** This console ring buffer records
`console.error` and `console.warn` and nothing else, so on several paths that
line *is* the report's console section — and installing a hook is what deletes
it. Vue's `errorHandler` returns before `logError`, which is where Vue's own
`console.error` lives. SvelteKit's `src/hooks.ts` is *your hook, or a function
that logs*: adding one replaces the generated `console.error` default. React
Router's `onError` replaces a line that the render path prints itself and that
the data path — `console.error` appears zero times in `router.js` — never
prints at all. Astro's is subtler and worse: `astro:hydration-error` is
`cancelable`, and a listener that calls `preventDefault()` switches off the one
`console.error` that carries both the component URL and the raw error text. Solid is the same
shape once more: both `onError` and `<ErrorBoundary>` **consume** the error
rather than logging it, so a caught error is a report with an empty console
section. The fix is the same in every case and it is one line:
`console.error(error)` before you send.

**3. A hook that does not work in production.** Vue rethrows in development and
only logs in a production build, and `console.warn` appears zero times in
`runtime-core.cjs.prod.js` — so "it crashes locally" is not a property of the
production path. Angular's `provideBrowserGlobalErrorListeners()` works, an
`ErrorHandler` in the wrong provider does not. TanStack Router's global
catch boundary logs a warning under `NODE_ENV !== "production"` and nothing
else, so **in the build you ship it is silent**: a loader error with no
`errorComponent` anywhere gives no page, no console line and no report. The
throw you verify against `npm run dev` is not the throw that ships.

**4. The error page, where the framework is gone.** An error page is a
*different page*: no layout, no providers, no plugin, no app instance. In
Next.js, `global-error.tsx` writes its own `<html>`; in Nuxt, `error.vue` is
rendered by a plugin like any other, so a plugin that threw is a page nobody can
report from; in Astro, `500.astro` is a fresh document with none of the layout
above it; in SvelteKit, `+error.svelte` renders without the layout and
`src/error.html` is served before any of your code runs. What survives is the
evidence — `console.error` ran before the page was swapped, and the console
buffer is not React — so the report you want from that page is one somebody
sends, and the integration there is a single button. That is a class, not a
detail, and it is the same answer in all four.

### The page where the panel is not mounted

| Framework | The page | What it takes |
|---|---|---|
| Next.js | `global-error.tsx` | the script tag inline, or a button |
| Nuxt | `error.vue` | a button; a plugin that threw never loads the panel |
| Astro | `src/pages/500.astro` | a button, and keep this file to the button |
| SvelteKit | `+error.svelte`, `src/error.html` | a button; `error.html` needs the tag inline |
| React Router | the root `ErrorBoundary` | `BugReportBoundary` with a fallback that sends |

The panel is mounted from your app's code, and on these five pages there is no
app code running. One button is the whole integration, and the four
framework pages carry the snippet for their own page.

### A framework page and a framework hook

The tag and the hook are not alternatives; they cover different halves. The
hook sees what the framework routes to it. The tag — and `openOnError` with it —
sees the throws that reach `window`, which is the class-1 gap above and the only
thing that works on a page with no app instance. [One script tag](#one-script-tag)
has the attributes and the two builds; the framework pages say where their own
copy goes. Vue is the one framework where the tag is *half* an integration, for
a structural reason rather than a bug: `app.config.errorHandler` lives on the app
instance, and no `<script>` tag can reach it.

### What to check before you ship it

Each framework page ends with its own list, because the throws are the
framework's. The shape is the same everywhere, and four of them are worth
knowing before you start:

- **Throw from a render, a click handler, and a `setTimeout`.** The first two
  should open the panel; the third is the gap, and the report exists only if
  somebody presses the trigger. That asymmetry is the integration working, not
  failing.
- **Build it, serve the build, and throw again.** Vue only logs in production,
  and TanStack Router's global boundary is silent in it. A verification run
  against `npm run dev` has verified nothing about the shipping path.
- **Delete the hook and watch the console line come back.** That is the
  baseline: the generated default, the framework's own printer, the line the
  ring buffer records.
- **Make your reporter throw on purpose.** A `console.error` shim that throws
  replaces the real error inside TanStack Query's `onError`, and a
  `widget.open()` that throws turns one failure into a different one.

## React

A plain React application — Vite, a build of your own, React Router with no
framework around it — has no error hook of its own to bind to, so most of the
work is in the two pages above: the form in
[The form (React)](#the-form-react) and the two error paths in
[Catching render errors (React)](#catching-render-errors-react). (If your React
Router is v7 or later there is one hook of its own, `onError`, and
[React Router](#react-router) is that page.) What is left
is three things neither of them says, and none of them is in React's own
documentation. Every claim below was read out of `react-dom@19.3.0`'s
**production** bundle, because the documentation is where the interesting part
is wrong.

### The root handlers are not development-only

It is widely repeated — in blog posts, and by people who have read the types —
that `onCaughtError` and `onUncaughtError` only run in development, and that
React 19 therefore cannot be a production error reporter. It does not. In
`react-dom@19.3.0`'s production bundle, `logCaughtError` and
`logUncaughtError` call the two handlers directly, with no `__DEV__` guard
around them and no second code path in the development build that the
production one lacks:

```js
function defaultOnCaughtError(error) {
  console.error(error);
}
function defaultOnUncaughtError(error) {
  reportGlobalError(error);
}
```

Those are the *defaults*, which is what React installs when you pass nothing:
a caught error is logged, an uncaught one is rethrown into the global error
handler. `createRootErrorHandlers` replaces both with a report, and it is the
only place in the library that sends without asking — so the privacy text that
goes with a report belongs in your notice (see
[Please read this part](#please-read-this-part)).

It puts the log back, though, and that is not politeness. Passing a function for
`onCaughtError` *replaces* `defaultOnCaughtError`, so without that the error
leaves no console entry at all — and the console entry is what the ring buffer
records, and what every other report on that page carries as its console
section. Each handler writes `console.error(error)` before it sends, exactly the
line React wrote, so adding the reporter does not cost you the evidence. The
dedupe window applies to the send only: a component that throws on every render
still logs every time, and still files one report.

`hydrateRoot` takes the same object, with the same two keys. It is the same
`RootOptions` the render path reads, so a server-rendered app that hydrates gets
the same reports as one that does not:

```ts
import { hydrateRoot } from "react-dom/client";
import { createRootErrorHandlers } from "bugbottle/react";

const handlers = createRootErrorHandlers({ endpoint: "/api/feedback" });
hydrateRoot(document.getElementById("root")!, <App />, handlers);
```

### An error boundary is still a class in React 19

There is still no function-component form, and the reconciler is where you can
see it: `initializeClassErrorUpdate` reads `fiber.type.getDerivedStateFromError`
and `inst.componentDidCatch`, and `logCaughtError` — the only path to
`onCaughtError` — is called from those two branches and nowhere else. React
looks for two *static-ish* members on a class, and there is nowhere else to
look. That is why `BugReportBoundary` is built from `createElement` and ships
without JSX: the package is built by `tsc` alone, and a component that renders
nothing of its own should not be the reason it needs a JSX pipeline.

The same function says something less obvious about timing. `logCaughtError`
runs from the boundary's update *callback*, which means the fallback is
already on screen when the root handler fires. A report sent from
`onCaughtError` describes a page state the person may never have seen.

### The two send the same error twice

This is the trap, and it costs one extra row per render error in the inbox.
`createRootErrorHandlers` returns the *same* function for both keys, and its
`dedupeMs` only remembers errors **it** has already sent. `BugReportBoundary`
sends on a click through a completely separate path. Mount both, let a component
throw, and the reporter's button and the root handler each file the same error —
one the moment it is caught, one when somebody presses the button.

React hands you the way out. `onCaughtError` receives `info.errorBoundary`, the
boundary instance that caught the error (and `null` when no class boundary
did), and the caught case is precisely the one `BugReportBoundary` already
offers to report. So pass one key and let the other through:

```ts
const root = createRootErrorHandlers({ endpoint: "/api/feedback" });

createRoot(node, {
  // A boundary caught it, and it already renders a button that asks.
  onCaughtError: () => {},
  onUncaughtError: root.onUncaughtError,
}).render(<App />);
```

What React passes in `errorBoundary` is not in `RootErrorHandlers`'s type, so
TypeScript will not hand it to you without a cast — which is why the version
above ignores the first argument instead. The missing field is a one-line
addition to an exported type; it is under **❓** below rather than shipped in
a patch, because we do not change an export's signature in a patch.

### What no boundary ever sees

Both root handlers are called from inside the reconciler, so only errors React
itself ran into can reach them: a throw during render, in a lifecycle, in an
effect, or in a commit. The other half of a React application's failures
happens where React is not — an event handler, a `setTimeout`, an `await` that
rejects, code the framework never called. None of those are boundary work and
React's documentation is the authority on exactly which is which; the point
here is what catches them instead. `window.onerror` and `unhandledrejection` do,
and the console buffer patches both from the first line of the script tag —
which is why the script tag is a complete answer on a page with no framework,
and why the boundary is an addition to it rather than a replacement.

## Vue

A plain Vue application — Vite, Vue Router, no Nuxt around it — has one hook
that sees nearly everything: `app.config.errorHandler`. What is left is four
things Vue's own error-handling page does not say, and two of them are the kind
of thing you only find by reading the published bundle, because the
documentation is where the interesting part is wrong. Every claim below was
read out of `@vue/runtime-core@3.5.43`'s **production** build and
`vue-router@5.3.1`'s, both fetched from their npm tarballs.

### One hook, and setting it deletes the console line

This is the whole integration for a Vue application that is not server-rendered:

```ts
// main.ts
import { createApp } from "vue";
import { mountBugbottle } from "bugbottle/ui";
import { htmlToImage } from "bugbottle/html-to-image"; // optional
import { da } from "bugbottle/locales";
import App from "./App.vue";

const widget = mountBugbottle({
  endpoint: "/api/feedback",
  screenshot: htmlToImage,
  locale: da,
  openOnError: { prefill: true },
});

const app = createApp(App);

// Everything Vue routes through its own funnel: setup, render, watchers,
// lifecycle hooks, event handlers, and any promise those return.
app.config.errorHandler = (error, instance, info) => {
  // The message goes in the box, so the reporter writes about the error they
  // are already looking at. See the panel's `open({ message })`.
  widget.open({ message: error instanceof Error ? error.message : String(error) });
  // Keep the console. See below: setting this handler *replaces* Vue's own
  // line, and this library is not a monitoring agent.
  console.error(`[vue:${info}]`, error, instance);
};

app.use(router).mount("#app");
```

`handleError` is a single function, and the order of its branches is the whole
subject of this page:

```js
function handleError(err, instance, type, throwInDev = true) {
  const { errorHandler, throwUnhandledErrorInProduction } =
    instance && instance.appContext.config || EMPTY_OBJ;
  if (instance) {
    let cur = instance.parent;
    while (cur) {
      const errorCapturedHooks = cur.ec;
      if (errorCapturedHooks) {
        for (let i = 0; i < errorCapturedHooks.length; i++) {
          if (errorCapturedHooks[i](err, exposedInstance, errorInfo) === false) {
            return;
          }
        }
      }
      cur = cur.parent;
    }
    if (errorHandler) {
      callWithErrorHandling(errorHandler, null, 10, [err, exposedInstance, errorInfo]);
      return;
    }
  }
  logError(err, type, contextVNode, throwInDev, throwUnhandledErrorInProduction);
}
```

Read the two `return`s. If any `onErrorCaptured` hook up the tree returns
`false`, the function returns there — so `app.config.errorHandler` is never
called. And if `errorHandler` is set at all, the function returns before
`logError`, which is where Vue's own `console.error(err)` lives. **Installing a
handler deletes the console line**, and this library's console ring buffer
records exactly that line. A reporter that sets the hook and does not log
produces a report with an empty console, and the reporter's own screenshot
showing a page that looks fine. Hence the second line in the snippet.

That is the same sentence the [Nuxt page](#nuxt) says about Nuxt's default
handler, and it is why this is not a monitoring agent you can leave switched
on: two lines of your code are what keeps the evidence.

One more thing about that branch, because it is the question everyone asks
first. Vue calls your handler through `callWithErrorHandling(errorHandler,
null, …)` — with `instance` as `null`. So a handler that throws cannot recurse
into itself: the throw goes back to `handleError` with no instance, skips the
whole block above, and lands in `logError`, which in production is a
`console.error` and in development rethrows. Your reporter cannot hang the
application by failing inside the error hook.

### The error that disappears without a trace

`onErrorCaptured` returning `false` is the documented way to stop propagation
to a parent, and it is also, quietly, a way to delete an error. Three
consequences, all in the loop above:

- The application handler is never called. No report.
- `logError` is never reached, so nothing is printed either. No console entry.
- Nothing is thrown in production, because nothing throws at all.

An error that a library decided to handle — a UI kit's own boundary, a
third-party component wrapping its children — is a bug in that application that
no reporter on the page will ever see. If you keep a capturing hook anywhere in
your own code, return nothing rather than `false`, and de-duplicate with a
`WeakSet` instead; the [Nuxt plugin](#nuxt) shows the set, and a thrown string
has no identity to remember, which is why it is reported every time.

The same loop explains why the app handler is the better place than a capturing
hook at all: `let cur = instance.parent` — the walk starts at the *parent*, so a
hook in the component that throws never sees its own error. The root component
has no parent to be captured by, so a hook on `App.vue` covers nothing. There
is no gap in `app.config.errorHandler` for this reason, and there are several in
`onErrorCaptured`.

### In production nothing throws

`logError` is the function that decides what an unhandled error costs you, and
it splits on the build:

```js
function logError(err, type, contextVNode, throwInDev = true, throwInProd = false) {
  if (__DEV__) {
    warn(`Unhandled error${info ? ` during execution of ${info}` : ``}`);
    if (throwInDev) { throw err; }
    else { console.error(err); }
  } else if (throwInProd) {
    throw err;
  } else {
    console.error(err);
  }
}
```

In development the error is rethrown, which is why local testing looks nothing
like production: a white screen locally, one `console.error` line in a
production build. **There is no crash to attach a report to.** The application
keeps running with a broken subtree, and the only place the error exists is
the console — which is the argument for a ring buffer over a screenshot alone,
and the reason `console.error` and `window.error` are recorded while `log` and
`debug` are not.

The `throwInProd` argument is `app.config.throwUnhandledErrorInProduction`, a
public option in the shipped `AppConfig` type. Set it and production behaves
like development, rethrowing instead of logging. That is a reasonable thing to
turn on behind a flag while you are chasing something, and it means the errors
you already have are still the ones that matter.

What else the production build drops: `console.warn` appears **zero** times in
`runtime-core.cjs.prod.js`, and `console.error` twice. Every Vue warning — a bad
prop type, a missing key, a component that is not a `ref` — is compiled out of
a production bundle. A console full of Vue warnings in development is a
production console with none of them, so the warnings are not a signal you can
ship a report against.

The third argument is worth reading twice, because it changes shape between the
two builds:

```js
const errorInfo = __DEV__ ? ErrorTypeStrings[type]
                         : `https://vuejs.org/error-reference/#runtime-${type}`;
```

In development it is a sentence, `"component event handler"`. In production it
is a **URL**, and the number is the index in the same array:

| Number | Development text | Where it comes from |
|---|---|---|
| 0 | setup function | `setup()` or `<script setup>` |
| 1 | render function | a throw in the render function or template |
| 2 / 3 | watcher getter / callback | a `watch` source or its callback |
| 5 / 6 | native event handler / component event handler | `@click` on a plain element, `emit`-based handlers |
| 13 | async component loader | a `() => import("./X.vue")` that failed |
| 14 | scheduler flush | a post-render callback that threw |
| 16 | app unmount cleanup function | `app.unmount()` and `onUnmounted` |

So a report that carries Vue's own `info` string carries a link in production
and a phrase in development. Print it either way — the number is the one that
survives, and `vuejs.org/error-reference/#runtime-6` is a two-second lookup for
whoever reads the report.

### A guard that throws is not a Vue error

This is the one that costs an afternoon. In a Vue Router application,
`app.config.errorHandler` never sees a failing navigation guard, because
`vue-router` does not route it through Vue. Its `triggerError` has exactly two
outcomes, and this is the whole function out of the production build:

```js
function triggerError(error, to, from) {
  markAsReady(error);
  const list = errorListeners.list();
  if (list.length) {
    list.forEach((handler) => handler(error, to, from));
  } else {
    console.error(error);
  }
  return Promise.reject(error);
}
```

Three things in five lines. The error goes to `router.onError` subscribers, or
to the console if there are none — so **registering `router.onError`, which is
what the documentation tells you to do so you can show a toast, removes the
console line**, the same trade `app.config.errorHandler` forces and the same
reason the toast handler should log. Then `Promise.reject`: for a
programmatic `router.push()` that nobody catches, that rejection is an
`unhandledrejection`, which the console buffer patches, so you are covered. For
a `push()` you `await` in a `try`, and for the back/forward button — where the
navigation promise chain ends in `.catch(noop)` — it is caught by your own
`catch` and goes nowhere at all.

Wire the router's half, then, and keep the same line in it:

```ts
// Registering a listener replaces router's own console.error, so log it back.
router.onError((error, to) => {
  const text = error instanceof Error ? error.message : String(error);
  widget.open({ message: `Route ${String(to?.fullPath)} failed: ${text}` });
  console.error(`[vue-router: ${String(to?.fullPath)}]`, error);
});
```

If your application is on Nuxt, this is the `vue:error` half of the
[Nuxt plugin](#nuxt) and it is already handled there.

### The one Vue bug that never reaches the hook

A hydration mismatch is the most common Vue-only defect there is, and it is
invisible to everything on this page. `logMismatchError` in the production
build is:

```js
let hasLoggedMismatchError = false;
const logMismatchError = () => {
  if (hasLoggedMismatchError) { return; }
  console.error("Hydration completed but contains mismatches.");
  ...
};
```

A bare string, **once per application**, with no error object and no stack —
and it never passes through `handleError`, so no handler, capturing or
otherwise, is called. The one line it writes *is* in your report's console
section, which makes the report for this bug a page context, a screenshot, and
a sentence with no position in it. There is nothing to point at and no frames
to resolve; if it matters to you, the only better evidence is the development
build's own diff output, so keep the log of the deploy you just shipped. A
report that says "this page hydrated wrong" and nothing else is still worth
more than an empty inbox.

### Errors that reach no hook at all

Vue's funnel is closed: everything the framework caught ends up in the handler
above. The other half of a Vue application's failures happens where Vue is not
— an `await` in a `setTimeout` callback, a `fetch` that rejects inside a plain
`async` function, a WebSocket error, a third-party script. Vue's
`callWithAsyncErrorHandling` only attaches to promises **its own** hooks and
event handlers returned, so none of that is component work. `window.onerror`
and `unhandledrejection` are, and the console buffer patches both from the
first line of the script tag. `openOnError: { prefill: true }` is what turns
those two into an open panel with the message filled in; the floating trigger
is the button for the failures nobody caught, which is the same answer the
[Nuxt page](#nuxt) gives its own version of this problem.

The form is the composable, and `The form (Vue)` above has the whole snippet;
`v-model` works on `message` and `type` because they are writable refs.

### One script tag is not enough here

`One script tag` is the whole integration for a page with no framework, and on
a Vue page it is **half** of one, for a structural reason rather than a
framework bug: `app.config.errorHandler` lives on the app instance, and a
script tag has no way to reach it. Everything the script tag covers — the
console buffer, the window events, the trigger — works, and a component that
throws in a production build leaves one `console.error` line and no crash, so
the report arrives with the panel's evidence and nobody has to install
anything. But the panel will not open by itself, and the report's console entry
is the framework's `console.error` rather than a message somebody chose to
send. For a Vue application, mounting from `main.ts` as above is the whole
answer, and the script tag is the fallback for a marketing page, a WordPress
theme, or the error page itself.

### What to check before you ship it

Four throws, and a report from the right ones. First, from a click handler:
the panel opens, and the report's console holds the `[vue:component event
handler]` line. Second, from `setup()` in a child component: same, and it also
proves the `onErrorCaptured` discussion — add a hook returning `false` in a
grandparent first, and confirm that this report *disappears*, with nothing in
the console to show for it. Third, from a `setTimeout` callback: the handler
sees nothing, and the report only exists if somebody presses the trigger —
which is the half the trigger is for. Fourth, build it and serve the build,
then throw the first one again: development rethrows and production only logs,
and if your verification ran against `npm run dev` you have verified nothing
about the shipping path. Throw from a `beforeEach` guard as well, since that
one is a different funnel with its own rules.

## Svelte

A Svelte 5 application has one thing React and Vue do not have: an element you
put in the markup. `<svelte:boundary>` is a wall around a piece of the tree,
it takes an `onerror`, and since 5.3.0 that is the whole per-component answer.
What is left is four things Svelte's own `<svelte:boundary>` page does not say,
and two of them decide whether your report arrives with a stack in it. Every
claim below was read out of `svelte@5.57.1` and `@sveltejs/kit@2.70.3`, both
fetched from their npm tarballs.

### The integration

```svelte
<!-- App.svelte, or the one component that wraps the app -->
<script>
  import { mountBugbottle } from "bugbottle/ui";
  import { htmlToImage } from "bugbottle/html-to-image"; // optional
  import { da } from "bugbottle/locales";

  const widget = mountBugbottle({
    endpoint: "/api/feedback",
    screenshot: htmlToImage,
    locale: da,
    openOnError: { prefill: true },
  });
</script>

<svelte:boundary
  onerror={(error) => {
    widget.open();
    // Keep the console. See below: a boundary is not a logger.
    console.error(error);
  }}
>
  <Router />
</svelte:boundary>
```

`<svelte:boundary>` is not an error *handler* in the sense the other pages
describe. It replaces the content it wraps, which is the point of it, and it
reports what happened on the way. Both at once is the whole integration for a
client-rendered Svelte app; the store from [`bugbottle/svelte`](#the-form-svelte)
is the alternative if you want your own markup instead of the panel.

### A boundary with only a `pending` snippet is invisible

This is the Svelte version of Vue's `onErrorCaptured` trap, and it has the
opposite shape. Vue's hook *swallows* the error; a Svelte boundary *passes it
on*. The runtime says so in the first three lines of its error method:

```js
// src/internal/client/dom/blocks/boundary.js
error(error) {
	// If we have nothing to capture the error, or if we hit an error while
	// rendering the fallback, re-throw for another boundary to handle
	if (!this.#props.onerror && !this.#props.failed) {
		throw error;
	}
```

So a boundary added for its loading state, with no `onerror` and no `failed`,
is not in the error path at all — the error goes straight past it to the
parent boundary, and if there is no parent it reaches the window, where the
console ring buffer still sees it but your handler never ran. The same comment
is the second half of the trap: **an error thrown while rendering the `failed`
snippet is re-thrown too**, so a fallback that reads a property of the error
that does not exist there throws again, and the second throw is not caught by
the boundary that just failed.

### The error your `onerror` receives on a server-rendered page is a copy

If the page was server-rendered and the server failed inside the boundary, the
client does not get the `Error`. It gets what the server serialised into a
hydration comment, and your handler is called with that:

```js
#hydrate_failed_content(error) {
	const failed = this.#props.failed;
	const { reset, invoke_onerror } = this.#create_reset(error);

	// `onerror` may mutate state, which is disallowed while hydrating
	queue_micro_task(invoke_onerror);
```

Svelte's own docs put it in one sentence: *"If the boundary has an onerror
handler, it will be called upon hydration with the deserialized error object."*
So on a server-rendered page the report carries whatever `transformError`
returned — usually a `{ message }`, no stack, no `name`, and an `Error`-shaped
object that is not an `Error`. Two consequences worth designing for: a
`console.error(error)` in the handler prints the copy rather than the original,
and code that does `error instanceof TypeError` is false on the client and true
on the server for the same failure.

### A boundary does nothing on the server, and `reset` is a no-op the second time

Two smaller facts from the same file, both read rather than documented.

**Nothing is caught server-side by default.** Svelte's docs: *"By default,
error boundaries have no effect on the server — if an error occurs during
rendering, the render as a whole will fail."* Since 5.51 `render()` takes a
`transformError`, and the docs are explicit that a framework has to wire it up:
*"SvelteKit will add support for this in the near future, via the handleError
hook."* As of `@sveltejs/kit@2.70.3` that is still in the future, so in a
SvelteKit app a render error is a 500 and your `onerror` is not involved.

**`reset` is idempotent.** `#create_reset` guards on `did_reset` and returns
after a dev-only `svelte_boundary_reset_noop()` warning, so a "try again"
button that fires twice re-renders once. That is worth knowing because the
second `onerror` call is a separate report: the server's `dedupe` on the report
fingerprint is the second half of the answer.

### SvelteKit's `handleError` skips a deliberate `error()`

`handleError` is the hook for a SvelteKit application — `handleError` in
`src/hooks.server.ts` for the server, the same name in `src/hooks.ts` for
client-side navigation. It is not called for every failure:

```js
// src/runtime/client/client.js
function handle_error(error, event) {
	if (error instanceof HttpError) {
		return error.body;
	}
	// …
	return (
		app.hooks.handleError({ error, event, status, message }) ??
			/** @type {any} */ ({ message })
	);
}
```

An `error(404, "Not found")` is an `HttpError`, so it returns at the first
line and your hook never sees it — which is correct, and the reason a SvelteKit
app must not treat `handleError` as a report-everything switch. What the hook
returns is also the shape `+error.svelte` renders, and when it returns nothing
that shape is `{ message }`: the status code and the original stack are not in
it. Send the report from inside the hook and return nothing, rather than
returning a value you also want reported.

The other half of the rule from the other framework pages holds here too: the
client runtime's two `console.error` calls in its error paths are both inside
`if (DEV)` — one for a failing `reroute` hook, one for *"An error occurred while
loading the page. This will cause a full page reload."* — and `handle_error`
itself has none. So a client-side navigation error is logged by your hook or
by nobody.

**A rejected promise is not a SvelteKit error.** `unhandledrejection` appears
zero times in `@sveltejs/kit@2.70.3`. A failed `fetch` in a `load` function
that nobody awaits reaches the window, and the ring buffer is already patched
for it.

### The page where the framework is gone

`+error.svelte` is a separate page load without the layout, so the panel is
not mounted on it, and `src/error.html` is a static file the framework serves
when the app cannot boot at all. Same answer as the other four frameworks: one
button, mounted in the error page itself.

```svelte
<!-- src/routes/+error.svelte -->
<script>
  import { mountBugbottle } from "bugbottle/ui";

  const widget = mountBugbottle({ endpoint: "/api/feedback" });
</script>

<h1>Something went wrong.</h1>
<button onclick={() => widget.open()}>Report it</button>
```

### What to check before you ship it

Five throws, and a report from the right ones. First, from a child component's
render: the panel opens and the report has a stack. Second, from a `setTimeout`
callback and third, from an `onclick` handler: **no boundary sees either of
them** — that is the documented rule, and the reports only exist if somebody
presses the trigger, which is the half the trigger is for. Fourth, add a
boundary with a `pending` snippet and no `onerror` around a component that
throws, and confirm the handler you wrote earlier does not run. Fifth, build
and serve the build, then throw inside a server-rendered page: the client
handler is called with a deserialised copy, and printing it is the only way to
see that. Throw from the `failed` snippet too, since the runtime re-throws that
one on purpose.

## SvelteKit

SvelteKit is not a rendering library with a router bolted on, and that is why it
has an error story the [page above](https://bugbottle.dev/docs/svelte/) cannot tell: **it owns the
error.** `sveltekit error handling` is seven suggestions on Google, more than
twice `svelte error handling`'s three, and the two the autocomplete adds that
the others do not have are `sveltekit global error handling` and `sveltekit
remote functions error handling`. That is a framework with hooks of its own, and
therefore a page of its own.

Everything below was read out of `@sveltejs/kit@2.70.3`, the published package,
not out of the documentation. The documentation is good, and it describes
`handleError` as the place to log an error. The first thing below is the
opposite of what adding one does, and it is not written down anywhere.

**The correction to the obvious plan, first, because it is the whole page:** the
hook that files a report is the one in `src/hooks.ts`, not the one in
`src/hooks.server.ts`. A server hook runs in Node, where there is no window, no
ring buffer and no panel to open — a report sent from it describes a machine
your user is not looking at. The universal hook runs in the browser, on
client-side navigation, which is where the panel is. You want both, for different
reasons, and the second half of this page is what each one is for.

### The hook that decides whether you have any reports at all

A SvelteKit application with no `src/hooks.ts` still logs its client-side
errors. The client runtime's hooks are generated into the manifest, and the
generated line is this — `src/core/sync/write_client_manifest.js` in the kit
package:

```js
export const hooks = {
	handleError: ${client_hooks_file ? 'client_hooks.handleError || ' : ''}(({ error }) => { console.error(error) }),
	${client_hooks_file ? 'init: client_hooks.init,' : ''}
	reroute: ${universal_hooks_file ? 'universal_hooks.reroute || ' : ''}(() => {}),
	transport: ${universal_hooks_file ? 'universal_hooks.transport || ' : ''}{}
};
```

Read the middle of that line twice. It is **your hook, or a function that logs.**
Adding a `handleError` to `src/hooks.ts` replaces the logging function with
yours — so if your hook posts a report and does not itself `console.error`, the
console line disappears at the exact moment you wire the integration up. A
developer testing the integration sees a working report; the person triaging
later finds an empty inbox for a bug the browser used to print for free.

The `??` on the far side of the call is the second half of it. In
`src/runtime/client/client.js`:

```js
function handle_error(error, event) {
	if (error instanceof HttpError) {
		return error.body;
	}
	// …
	return (
		app.hooks.handleError({ error, event, status, message }) ??
			/** @type {any} */ ({ message })
	);
}
```

What the hook returns is the object `+error.svelte` renders, and the `??` is
what makes returning nothing legal: the page then gets `{ message }` and nothing
else — not the status code, not the stack. So the hook's return value has two
consumers and they want different things, and the mistake is a hook that both
reports and returns. Send the report and return nothing, or return something and
do not report. The report is the reason the hook exists; the returned value is a
page.

```ts
// src/hooks.ts
import type { HandleClientError } from "@sveltejs/kit";
import { buildReport, sendReport } from "bugbottle";

export const handleError: HandleClientError = ({ error, message, event }) => {
	void sendReport(buildReport({ type: "error", message, url: event.url.pathname }));
	// Return nothing: the page renders its own message from the fallback above.
};
```

`src/hooks.ts` is a **universal** hook, and that distinction is the point of the
paragraph. It runs in the browser on client-side navigation and in Node on the
server, out of the same file, and a `console.error` in it reaches the ring buffer
in the first of those two only.

### The server hook logs where nobody is listening

The server's default is a different function, and it is different on purpose —
`src/runtime/server/index.js`:

```js
handleError:
	module.handleError ||
	(({ status, error, event }) => {
		const error_message = format_server_error(
			status,
			/** @type {Error} */ (error),
			event
		);
		console.error(error_message);
	}),
```

`format_server_error` is SvelteKit's own formatting, and that `console.error` is
Node's. An error thrown while server-rendering is printed in the server log and
nowhere else: no window, no ring buffer, no panel. Which is the correct place
for it — a server log is where an SSR failure belongs — and is why
`src/hooks.server.ts` is not where a bugbottle report comes from. Forward from
there to whatever you already run for server errors; report from
`src/hooks.ts`.

**And a server error is deliberately not reported twice.** When a `load` fails
on the server, the client gets the error as a `__data.json` response and turns
it into an `HttpError` on purpose — `src/runtime/client/client.js`, in
`load_data`:

```js
if (!res.ok) {
	// error message is a JSON-stringified string which devalue can't handle at the top level
	// turn it into a HttpError to not call handleError on the client again (was already handled on the server)
```

Read that comment as a specification: **the client hook does not fire for an
error that already happened on the server.** So neither hook covers the app on
its own:

| Where the error happened | `src/hooks.ts` | `src/hooks.server.ts` |
| --- | --- | --- |
| A component throws during client-side navigation | yes | no |
| A universal `load` throws on the client | yes | no |
| A server `load` or a `+page.server.js` action throws | **no, on purpose** | yes |
| A form action calls `fail()` | no | no |

The last row is not a gap in the table, it is the rule: **`fail()` is a result,
not an error.** It is a validation answer with a status code and a data object,
and SvelteKit never routes it through `handleError`. If your users report "the
form does nothing" and you have no reports, this row is why.

### `error()` is not yours, and a server error arrives as a copy

Two things from the [Svelte page](https://bugbottle.dev/docs/svelte/) carry over unchanged, so they
are linked rather than repeated. `error(404, "Not found")` is an `HttpError`, so
`handle_error` returns at its first line and your hook never sees it. And a
server-rendered error handed to the client hook is a **deserialised copy**: the
`Error` crossed the wire, so `instanceof` against your own error classes fails
and the stack is whatever the server chose to send. Print it once from inside
the hook to see what your own report will carry.

The line that is missing everywhere else, and is the reason a SvelteKit report
that goes missing usually has nothing to do with the hook: **a rejected promise
is not a SvelteKit error.** `unhandledrejection` appears zero times in
`@sveltejs/kit@2.70.3`. A `fetch` in a `load` that nobody awaits, or a remote
function call a component forgets to catch, reaches the window, and the ring
buffer is already patched for it. The hook will not see those, and does not need
to.

### Remote functions: the same trap on a second hook

`sveltekit remote functions error handling` is the second autocomplete
suggestion, and remote functions brought a second hook with the identical `||`
shape. The default, again from `src/runtime/server/index.js`:

```js
handleValidationError:
	module.handleValidationError ||
	(({ issues }) => {
		console.error('Remote function schema validation failed:', issues);
		return { message: 'Bad Request' };
	}),
```

A schema mismatch on a remote function's arguments is a **400 with a server-side
`console.error`**: not an exception, not an `HttpError` you threw, and not
something `handleError` ever sees. It is your own argument validation failing
somewhere between the browser and the function, and by default the only trace is
a line in a server log. Give it a `handleValidationError` in
`src/hooks.server.ts` if you want those visible. The shape is the same choice as
before: what the hook returns is the response body, so returning a different
`message` is how you change what the browser is told.

### The pages the panel is not on

`+error.svelte` is a separate page load without the layout, so the panel is not
mounted on it, and `src/error.html` is the static file SvelteKit serves when the
app cannot boot — the same two answers as the other framework pages, and the
[full snippet is on the Svelte page](https://bugbottle.dev/docs/svelte/#the-page-where-the-framework-is-gone).
One note is SvelteKit's alone: `src/error.html` is served before any of your
code runs, so it is the one page where the tag has to be inline in the markup,
and it is also the page a reader lands on when the whole application is down.
Mount the panel there the same way, knowing that nothing else in your app is
available to it.

### What to check before you ship it

Four throws, and the reports that exist afterwards. First, throw inside a
component during a client-side navigation with **no** `src/hooks.ts` at all and
watch the console line appear — that is the generated default, and it is the
baseline. Second, add the hook from the first section and throw again: the
report arrives and the console line is gone. That silence is the hook doing its
job, and it is worth knowing before somebody reports it as a regression. Third,
build, serve the build, and throw inside a server-rendered page: the client hook
does **not** fire and the server log is the only trace — the table's second half,
measured rather than believed. Fourth, call a remote function with arguments
that fail its schema, and confirm that no report appears anywhere: a 400 is not
an error until somebody says it is.

## Solid

Solid is the one framework on this list whose errors reach you through a
function you *call* rather than a callback you hand over, and that single
difference decides most of what follows: `onError` and `<ErrorBoundary>` are
**alternatives, not complements**, and neither of them sees an error thrown in
an event handler. Every claim below was read out of `solid-js@1.9.15` in this
repository's `node_modules` — the source, not the documentation, which is
silent on two of the four things that matter.

### The integration

```tsx
// App.tsx — the component that wraps the app
import { ErrorBoundary, onError } from "solid-js";
import { mountBugbottle } from "bugbottle/ui";
import { htmlToImage } from "bugbottle/html-to-image"; // optional
import { da } from "bugbottle/locales";

const widget = mountBugbottle({
  endpoint: "/api/feedback",
  screenshot: htmlToImage,
  locale: da,
  openOnError: { prefill: true },
});

export default function App(props: { children?: JSX.Element }) {
  // Registered in the component, never at module scope. See below.
  onError((error) => {
    widget.open();
    // Keep the console. A handler is not a logger; it swallows the error.
    console.error(error);
  });

  return <ErrorBoundary fallback={(error) => <Crash error={error} />}>{props.children}</ErrorBoundary>;
}
```

`onError` sits in the component and not in the module because of the first trap.
It catches render errors, and `handleError` reads the handler list off the owner
it is called with — so it covers the component it is called in and the
computations created under it, and nothing outside. A handler in the component
that *threw* is too late; one at the top of the tree is right.

### `ErrorBoundary` has no `onerror` prop, and it takes `onError`'s place

```js
// node_modules/solid-js/dist/solid.js
function ErrorBoundary(props) {
  let err;
  if (sharedConfig.context && sharedConfig.load) err = sharedConfig.load(sharedConfig.getContextId());
  const [errored, setErrored] = createSignal(err, undefined);
  ...
  return createMemo(() => {
    let e;
    if (e = errored()) {
      const f = props.fallback;
      return typeof f === "function" && f.length ? untrack(() => f(e, () => setErrored())) : f;
    }
    return catchError(() => props.children, setErrored);
  }, undefined, undefined);
}
```

The props are `fallback` and `children`. There is no `onerror` to pass, and the
handler the boundary installs for its own subtree is `setErrored` — it stores
the error and renders your fallback, which is the whole job. Two details worth
knowing: the fallback is called with `(error, reset)` **only if it declares
parameters** (`f.length` is the test), so `fallback={() => <p>Broken</p>}` is
rendered as a value rather than called; and `catchError` builds a *fresh*
context for the subtree,

```js
// node_modules/solid-js/dist/solid.js
function catchError(fn, handler) {
  ERROR || (ERROR = Symbol("error"));
  Owner = createComputation(undefined, undefined, true);
  Owner.context = { ...Owner.context, [ERROR]: [handler] };
```

so the boundary **replaces** the inherited `onError` list for everything inside
it. Put `onError` above an `ErrorBoundary` expecting to be told about errors
inside it and nothing happens: the boundary's `setErrored` is the only handler
in that context, and the error never leaves. Pick the one you want — a report
per caught error (`onError`, no boundary, the integration above) or a fallback
that renders (`ErrorBoundary`, and read the error out of the render prop).

### `onError` outside a component is discarded without a word

```js
// node_modules/solid-js/dist/solid.js
function onError(fn) {
  ERROR || (ERROR = Symbol("error"));
  if (Owner === null) ;else if (Owner.context === null || !Owner.context[ERROR]) {
```

The first branch is an **empty statement**. Call `onError` at module scope, in a
`createRoot` callback that has already returned, or in a helper invoked from
outside the component tree, and the handler is dropped: no warning, no error,
and the error goes to the window instead. This is the Solid version of
[Svelte's boundary with only a `pending` snippet](#a-boundary-with-only-a-pending-snippet-is-invisible),
and it is quieter — that one at least reaches the console.

### An error in an event handler reaches neither of them

```js
// node_modules/solid-js/web/dist/web.js
const handleNode = () => {
  const handler = node[key];
  if (handler && !node.disabled) {
    const data = node[`${key}Data`];
    data !== undefined ? handler.call(node, data, e) : handler.call(node, e);
```

`delegateEvents` registers one `eventHandler` per event name on the document,
and it calls your handler **directly**: no `runUpdates` wrapper, no owner set.
The non-delegated path is the same — `addEventListener` wraps the listener in
`e => handlerFn.call(node, handler[1], e)`. So a throw inside an `onClick`
leaves the DOM listener through the browser's own error path, which means
`ErrorBoundary` never sees it and `onError` never runs. The only thing that
catches it is the `window.onerror` patch
[`initConsoleBuffer`](https://bugbottle.dev/docs/recording-console-errors/) already does, which is
why that call is not optional in a Solid application: it is the one part of the
error path a boundary does not cover. `onUncaughtError` is not a Solid hook, so
there is nothing to wire in its place.

### What arrives is not what you threw

```js
// node_modules/solid-js/dist/solid.js
function castError(err) {
  if (err instanceof Error) return err;
  return new Error(typeof err === "string" ? err : "Unknown error", { cause: err });
}
```

An `Error` arrives as itself. **Anything else is replaced** by a new `Error`
carrying the original as `cause` — and that new error's `stack` is created
inside `solid-js`, so a report built from a thrown object or a thrown string
carries Solid's frames rather than yours. Three consequences: `console.error`
in the handler prints a copy whose stack points into the runtime,
`error instanceof TypeError` is false for anything that was not a `TypeError`
to begin with, and `error.cause` is where the value you actually threw is. Throw
`Error` objects; a `throw { code: 500 }` costs you the stack.

### The adapter

[`createBugReport`](https://bugbottle.dev/docs/the-form-solid/) is the same state machine as the
React hook, exposed as accessors — `message()`, `elements()`, `statusMessage()`
— over a single signal, so `state()` in JSX tracks everything and nothing has
to subscribe by hand. Two things are specific to it. It calls `onCleanup(destroy)`
itself, so **call it inside a component**: outside an owner it returns a `destroy`
you are expected to call, and the `createSignal` warns about the missing owner.
And nothing browser-only runs when you create it — the machine builds its state
without touching `window`, `document` or `navigator` — so a SolidStart or
`renderToString` pass that constructs it will not fail. The panel and the
screenshot do need the browser, which is what `mountBugbottle` and
`onMount` are for.

## Next.js

Next.js owns the error boundary in an App Router application, so
`createRootErrorHandlers` is not the way in here — Next.js calls `createRoot`
itself, and the handlers it installs are the ones that decide what a person
sees. What bugbottle adds is the other half: Next.js tells you *that* a segment
broke, and only your endpoint can turn that into a report somebody can act on.

Three places, in the order an error reaches them.

**1. `error.tsx`, for a route segment.** This is the fallback the person is
looking at when it throws, which makes it the one place in a Next.js
application where a "tell us what happened" button is guaranteed to be in front
of somebody who has just seen something go wrong:

```tsx
// app/checkout/error.tsx
"use client";

import { useState } from "react";
import { buildReport, sendReport } from "bugbottle";

export default function CheckoutError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const [sending, setSending] = useState(false);

  return (
    <div role="alert">
      <h2>Checkout stopped working.</h2>
      <p>{error.message}</p>
      <button onClick={retry}>Try again</button>
      <button
        disabled={sending}
        onClick={async () => {
          setSending(true);
          try {
            // `buildReport` collects on the machine it runs on, so this has to
            // be a client component — which error.tsx already is.
            const { id } = await sendReport(
              "/api/feedback",
              buildReport({ type: "error", message: error.message }),
            );
            console.info("bugbottle filed", id);
          } finally {
            setSending(false);
          }
        }}
      >
        {sending ? "Sending…" : "Report this"}
      </button>
    </div>
  );
}
```

Two things about that snippet are worth reading twice. It sends **nothing**
until the button is pressed: a report is a message from a person, and sending
one on their behalf is telemetry, which this library is not. And `error.digest`
belongs in the message when there is one — in production a Server Component
error reaches the browser with its `message` replaced by a generic one, and
`digest` is the only thing that ties the report to the line in your server log
that still has the real message. Pass it on:

```tsx
buildReport({
  type: "error",
  message: error.digest ? `${error.message} (digest ${error.digest})` : error.message,
});
```

**2. `global-error.tsx`, for the root layout.** Same two props, but it replaces
the whole document, so it has to render its own `<html>` and `<body>` and it
does not get your global styles. Keep it short — a form with a screenshot
uploader is more than this page has room for, and the panel is a better answer
there:

```tsx
// app/global-error.tsx
"use client";

import { buildReport, sendReport } from "bugbottle";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html>
      <body>
        <h1>Something went wrong.</h1>
        <button
          onClick={() =>
            sendReport("/api/feedback", buildReport({ type: "error", message: error.message }))
          }
        >
          Report this
        </button>
      </body>
    </html>
  );
}
```

**3. The report form, where the rest of the bugs come from.** Most reports are
not render errors — they are the save button that did nothing. That path is the
React hook, and it wants a client component like any other:

```tsx
// app/components/ReportButton.tsx
"use client";

import { useBugReport } from "bugbottle/react";

export function ReportButton() {
  const report = useBugReport({ endpoint: "/api/feedback" });
  return <button onClick={report.open}>Report a problem</button>;
}
```

For an application that does not bundle, "One script tag" is the whole
integration, and the placement is the same as any other page: the tag goes in
the root layout's body, and it needs no `"use client"` because a plain
`<script>` is not a component. That also makes it the only answer on
`global-error.tsx`, which is a separate page load without the layout.

**Receiving it.** A route handler is a `Request` in and a `Response` out, and
`handleReport` is the one that answers:

```ts
// app/api/feedback/route.ts
import { handleReport, fileStore, slackSink } from "bugbottle/server";

const store = fileStore({ dir: "./reports" }).store;
const notify = slackSink({ webhookUrl: process.env.SLACK_WEBHOOK_URL! });

export async function POST(request: Request) {
  return handleReport(request, {
    store,
    sinks: [notify],
    rateLimit: { limit: 20, windowMs: 60_000 },
  });
}
```

`"Recipes"` has the same route in Hono, Cloudflare Workers, Bun and
Deno; nothing about `handleReport` is Next-specific.

**What to check before you ship it.** Throw on purpose — `throw new Error("boom")`
in a Server Component, and something that throws on click — and open a report
from the fallback. Three things should be true: the report arrives with the
route, the viewport and the recent console errors on it; a Server Component
error arrives carrying the `digest`; and pressing "Try again" after the throw
site is fixed clears the boundary. A boundary that never reports is worse than
no boundary, because it looks like it works.

### Pages Router: "Abort fetching component for route"

`Abort fetching component for route: "/orders"` is not a broken page. The Pages
Router throws it when one navigation is overtaken by another: somebody clicked a
second link while the code for the first was still loading. The error carries
`cancelled: true`, and so do its three siblings, `Route Cancelled`,
`Loading initial props cancelled` and `Cancel rendering route`. Which one you see
depends on how far the first navigation had come.

The router catches the abort itself, and `router.push()` resolves to `false`.
What it hands to a `routeChangeError` listener for the overtaken navigation is
usually `Route Cancelled`. So a cancelled navigation ends up in a report when a
listener logs or reports every `routeChangeError` it gets. Check
`error.cancelled` first:

```tsx
// pages/_app.tsx
import { useEffect } from "react";
import type { AppProps } from "next/app";
import Router from "next/router";
import { initConsoleBuffer, type SendOptions } from "bugbottle";
import { mountBugbottle } from "bugbottle/ui";

// The router's own sentence and nothing else, with what the console recorder puts before it.
const CANCELLED =
  /^(?:Unhandled rejection: )?(?:Error: )?(?:Abort fetching component for route: "[^"]*"|Route Cancelled|Loading initial props cancelled|Cancel rendering route)$/;

const withoutCancelled: SendOptions["beforeSend"] = (report) => {
  // Nothing but the router's own sentence: drop the report.
  if (CANCELLED.test(report.message.trim())) return null;
  // Somebody wrote this one. Keep it, and leave the noise out of its console.
  return { ...report, console: report.console?.filter((entry) => !CANCELLED.test(entry.message)) };
};

export default function App({ Component, pageProps }: AppProps) {
  useEffect(() => {
    const stopConsole = initConsoleBuffer();
    const panel = mountBugbottle({ endpoint: "/api/feedback", beforeSend: withoutCancelled });
    const onRouteError = (error: Error & { cancelled?: boolean }) => {
      if (error.cancelled) return;
      panel.open({ message: error.message });
    };
    Router.events.on("routeChangeError", onRouteError);
    return () => {
      Router.events.off("routeChangeError", onRouteError);
      panel.destroy();
      stopConsole();
    };
  }, []);

  return <Component {...pageProps} />;
}
```

`beforeSend` is the second line of defence, for a cancellation that something
else logged. It is given the report and not the error, so there is no
`cancelled` to read and the message has to do. The pattern matches the whole
message, so an error of your own that mentions one of the sentences, such as
`Route Cancelled: recovery failed`, stays in the report. Returning `null` drops
the report: it is neither sent nor put in the
[queue](#when-the-network-is-down).

The listener opens the panel with the message filled in, and nothing is sent
until the person presses Send. One failure never gets that far: when the page's
JavaScript cannot be loaded, Next.js emits `routeChangeError` and then does a
full page load of the new address, which takes the panel with it.

## Angular

Angular closes the error path more completely than any other framework in this
reference, and that is an advantage rather than an obstacle. Every error the
framework catches ends in one injectable, `ErrorHandler`, and
`provideBrowserGlobalErrorListeners()` feeds the browser's own `error` and
`unhandledrejection` events into the same place — the JSDoc calls it "an
environment initializer which forwards unhandled errors to the ErrorHandler".
One class sees both halves, so that is where a report belongs. Angular's own
guide fills it with an analytics `trackEvent` call and a `console.error`, which
is exactly right for a developer and is not a report.

**The service.** It holds the panel, mounts it in the browser and takes it down
again with the injector. It has to exist because `handleError` is synchronous
and happens long before anybody clicks anything:

```ts
// feedback.ts
import {
  DestroyRef,
  Injectable,
  afterNextRender,
  inject,
  makeEnvironmentProviders,
  type EnvironmentProviders,
} from "@angular/core";
import { mountBugbottle, type BugbottleWidget } from "bugbottle/ui";
import { htmlToImage } from "bugbottle/html-to-image";
import { da } from "bugbottle/locales";

export type FeedbackConfig = {
  endpoint: string;
  extra?: Record<string, unknown>;
  /** Defaults to English. */
  locale?: typeof da;
};

@Injectable()
export class Feedback {
  private widget: BugbottleWidget | null = null;
  private wanted = false;
  private readonly destroyRef = inject(DestroyRef);

  constructor(private readonly config: FeedbackConfig) {
    // Only ever in the browser. `mountBugbottle` throws where there is no
    // `document`, which is every SSR render and every prerender, and
    // `afterNextRender` is the one hook that simply never runs there.
    afterNextRender(() => {
      this.widget = mountBugbottle({
        endpoint: config.endpoint,
        screenshot: htmlToImage,
        locale: config.locale,
        extra: config.extra,
        // The window-level half, with the message already in the box. Read
        // "Errors with no window event" below for why this alone is not the
        // whole answer.
        openOnError: { prefill: true },
      });
      // An error that asked for the panel before it existed still wants it.
      // Without this the first crash of a cold page is the one crash nobody
      // hears about, because the panel is mounted a render later.
      if (this.wanted) this.widget.open();
      this.destroyRef.onDestroy(() => this.widget?.destroy());
    });
  }

  /** Open the form. Safe before the panel is mounted, and a no-op on the server. */
  open(): void {
    this.wanted = true;
    this.widget?.open();
  }

  close(): void {
    this.widget?.close();
  }
}

export function provideBugbottle(config: FeedbackConfig): EnvironmentProviders {
  return makeEnvironmentProviders([{ provide: Feedback, useFactory: () => new Feedback(config) }]);
}
```

**The error handler.** Two lines of substance: keep the console, and offer the
form. It deliberately does not POST. A report is a message from a person, and
one sent on their behalf is telemetry, which this library is not — the person
who just watched a page break presses the button or nobody does.

```ts
// bugbottle-error-handler.ts
import { ErrorHandler, Injectable, inject } from "@angular/core";
import { Feedback } from "./feedback";

@Injectable()
export class BugbottleErrorHandler implements ErrorHandler {
  private readonly feedback = inject(Feedback);

  handleError(error: unknown): void {
    // `implements`, not `extends`: the default handler is `console.error`, and
    // an application that replaces it silently loses the console too.
    console.error(error);
    // The message goes in the box, so the reporter writes about the error they
    // are already looking at instead of starting from an empty field. The
    // console line above is what carries it into the report as well.
    this.feedback.open({ message: error instanceof Error ? error.message : String(error) });
  }

  /**
   * Optional, and called for errors thrown while a component's own view is
   * being rendered. Angular's type is `onViewError?(error, details)`. It
   * arrives *instead of* nothing and *before* the panel exists, so route it
   * through the same service rather than dropping it.
   */
  onViewError?(error: Error): void;
}
```

Wire both in `app.config.ts`. The listener provider is what makes the browser's
own errors arrive at the same handler, and newer CLI applications generate it
for you — keep it, and let `ErrorHandler` be the one place errors are handled:

```ts
// app.config.ts
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from "@angular/core";
import { provideRouter } from "@angular/router";
import { provideBugbottle } from "./feedback";
import { BugbottleErrorHandler } from "./bugbottle-error-handler";
import { ErrorHandler } from "@angular/core";

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideBugbottle({ endpoint: "/api/feedback", extra: { appVersion: "1.4.2" } }),
    { provide: ErrorHandler, useClass: BugbottleErrorHandler },
  ],
};
```

If you install your own `window.onerror` listener instead, Angular says you
may drop `provideBrowserGlobalErrorListeners()` — but keep one of the two, or
the errors Angular never catches are nobody's.

### Errors with no window event

The gap that decides whether this integration works is not a detail. Angular's
guide is explicit about what never reaches `ErrorHandler`:

- **Errors in an API you called yourself.** A service method that throws is
  caught by nothing — not the framework, not the zone, not `window.onerror`. The
  `try`/`catch` or the `catchError` operator is the only thing that sees it.
- **`resource()` and `httpResource()`.** They do not throw; the error sits in
  `status()` and `error()` until somebody reads it.
- **Async work Angular was not waiting for.** A promise it has no contract for
  is an unhandled rejection, which is the one group that does reach `window`.

So a page whose only wiring is the handler above reports the crashes and stays
quiet about the save button that did nothing — which is the larger half of what
people write in. That half is a button, and the panel's floating trigger is
already one. The plain three functions are for a button in your own chrome:

```ts
// report-button.component.ts
import { Component, inject, signal } from "@angular/core";
import { buildReport, captureScreenshot, sendReport } from "bugbottle";
import { htmlToImage } from "bugbottle/html-to-image";

@Component({
  selector: "app-report-button",
  template: `<button type="button" (click)="report()">Report a problem</button>`,
})
export class ReportButton {
  private readonly busy = signal(false);

  async report(): Promise<void> {
    this.busy.set(true);
    try {
      // Screenshots fail open. A render that throws costs the picture, not
      // the report — which is why this is a `catch` and not a branch.
      const screenshot = await captureScreenshot(htmlToImage).catch(() => null);
      await sendReport(
        "/api/feedback",
        buildReport({ type: "bug", message: "The save button did nothing", screenshotDataUrl: screenshot }),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
```

**One script tag.** For an application that does not bundle, `One script tag`
is the whole integration, and an Angular app has the shortest version of that
sentence in this row: `index.html` has no plugin system, no provider and no
injector to wire anything into, so the tag goes beside the other assets and the
work above is unnecessary:

```html
<script
  src="https://cdn.jsdelivr.net/npm/bugbottle@1.3.0/dist/bugbottle.js"
  data-endpoint="/api/feedback"
  data-open-on-error="prefill"
  data-locale="da"
></script>
```

What it cannot reach is `ErrorHandler`, which is why the work above is not
optional in a real application — see `One script tag` on what the tag does and
does not cover.

**Receiving it.** The Angular CLI dev server has no API routes, so the
endpoint is not a route handler — it is a small server beside it, or the
Express one an SSR application already has. `expressHandler` builds the
`Request` and writes the `Response` back:

```ts
import express from "express";
import { expressHandler, fileStore, toWebhook } from "bugbottle/server";

const store = fileStore({ dir: "./reports" }).store;

app.post(
  "/api/feedback",
  express.json({ limit: "5mb" }),
  expressHandler({
    store,
    sinks: [toWebhook({ endpoint: process.env.SLACK_WEBHOOK_URL!, format: "slack" })],
    rateLimit: { limit: 20, windowMs: 60_000 },
  }),
);
```

`Recipes` has the same endpoint in Hono, Cloudflare Workers, Bun and Deno, and
`Receiving a report` is the framework-free half. Point `ng serve` at it with a
`proxy.conf.json` while you develop, and it is the same URL in production.

**What to check before you ship it.** Three throws, and a report from each. A
component whose template throws, and a click handler that throws, should both
open the panel — that is the framework path, and it is the one that is easy to
get wrong because it works in dev and silently does nothing behind a production
build. Then throw from a service method called by a component, which is the
path no error handler sees, and confirm the button is what catches it. Finally
reload a fresh page and throw from a constructor, before the first render: the
panel does not exist yet, and the service's `wanted` flag is the only reason
that report arrives at all.

## Nuxt

Nuxt splits the error path in two halves that most integrations wire up
backwards. The first is `vueApp.config.errorHandler`, and it is the bigger of
the two: Nuxt's own words are that it "will receive all Vue errors, even if they
are handled", where the `vue:error` hook that most guides reach for is built on
`onErrorCaptured` and therefore only fires for errors that reached the top. The
second half is `app:error`, which covers the window before Vue exists at all —
plugins, `app:created`, `app:beforeMount`, the mount itself, `app:mounted`. A
plugin that reports through `vue:error` alone reports every crash and none of
the failures, and the failures are the ones that cost a session.

**One plugin, both halves.** It must be a `.client.ts` plugin, and it must be
`enforce: 'pre'` — both halves of that sentence are load-bearing, and the second
is explained under "The plugin that never runs" below.

```ts
// plugins/bugbottle.client.ts
import { mountBugbottle, type BugbottleWidget } from "bugbottle/ui";
import { htmlToImage } from "bugbottle/html-to-image";
import { da } from "bugbottle/locales";

export default defineNuxtPlugin({
  name: "bugbottle",
  // Without this a plugin that throws stops the ones after it, and this is one
  // of the ones after it. Read "The plugin that never runs" before removing it.
  enforce: "pre",
  setup(nuxtApp) {
    const config = useRuntimeConfig();
    let widget: BugbottleWidget | undefined;
    let wanted = false;

    // The window-level half: the message is already known, so the box is not empty.
    const open = (message?: string) => {
      if (widget) {
        widget.open({ message });
      } else {
        // An error before this plugin's own `setup` finished still wants a panel.
        wanted = true;
      }
    };

    // Report each error once. `vue:error` and `config.errorHandler` are handed
    // the same object for the same incident; this is what keeps that to one
    // report. A thrown string has no identity to remember, so it is reported
    // every time — which is the honest answer for a value nobody can compare.
    const reported = new WeakSet<object>();
    const report = (error: unknown, where: string): void => {
      if (typeof error === "object" && error !== null) {
        if (reported.has(error)) return;
        reported.add(error);
      }
      // The text goes in the box as well as the console: a reporter watching a
      // broken page writes about the error they can see, not one they retype.
      open(error instanceof Error ? error.message : String(error));
      console.error(`[bugbottle:${where}]`, error);
    };

    // Everything Vue knows about, including errors a component caught itself.
    // Nuxt unsets *its own* default handler once the app hydrates, and only
    // that one — a handler set here is still installed afterwards.
    nuxtApp.vueApp.config.errorHandler = (error, instance, info) => {
      report(error, `vue:${info}`);
      // Keep the console. Replacing Vue's handler silently drops it otherwise,
      // and this library is not a monitoring agent.
      console.error(`[vue:${info}]`, error, instance);
    };

    // `vue:error` is not redundant with the handler above. Nuxt calls it for
    // every error that reaches the root, and `<NuxtErrorBoundary>` calls it
    // itself and then swallows the error — so an error inside a boundary never
    // reaches `config.errorHandler` at all. Wire both, report each once.
    nuxtApp.hook("vue:error", (error) => report(error, "vue:error"));

    // Everything that happens before Vue exists: a plugin that throws, the
    // mount, `app:mounted`. This half arrives in production and in dev alike.
    nuxtApp.hook("app:error", (error) => report(error, "app:error"));

    // The one error Nuxt handles on purpose and never shows anybody: a hashed
    // chunk 404s because a deploy replaced it, and Nuxt's answer is a hard
    // reload. Read "The error that reloads itself away" below.
    nuxtApp.hook("app:chunkError", ({ error }) => report(error, "chunkError"));

    // `onNuxtReady` is the client-only, post-hydration hook. `.client.ts` already
    // keeps the panel off the server, and this keeps it off the first paint.
    onNuxtReady(() => {
      widget = mountBugbottle({
        endpoint: config.public.feedbackEndpoint as string,
        screenshot: htmlToImage,
        locale: da,
        extra: { appVersion: config.public.appVersion },
        openOnError: { prefill: true },
      });
      if (wanted) widget.open();
    });
  },
});
```

The two Vue hooks overlap — Nuxt's root `onErrorCaptured` hands the *same* error
to `vue:error` and then returns `undefined`, so Vue calls `config.errorHandler`
with it too — which is what `report` is for. `app:error` is the one that can
still open the panel twice for a single incident, because `showError` wraps the
error in a fresh `NuxtError` before it calls the hook; `open()` is idempotent, so
the cost is a duplicated console line rather than two panels.

There is no teardown, and that is not an oversight: a `.client.ts` plugin runs
once per page load, and every listener `mountBugbottle` installs dies with the
document. An application that tears its Nuxt app down without leaving the page
is a test or `experimental.componentIslands`, and both are better served by
mounting inside the component that owns the lifetime.

`isNuxtError` is the import worth keeping when a `createError` should become a
report rather than a string. Nuxt's `NuxtError` is not a class you can
`instanceof` — it is an interface extending `H3Error` with `status` and
`statusText` (and the deprecated `statusCode` and `statusMessage`) on top — so
the guard is a function, and the type is what tells TypeScript
`error.statusCode` is a number rather than an `Error`.

```ts
// A throw like this is a report with a status on it, not an unhandled Error.
throw createError({
  status: 402,
  statusText: "Payment Required",
  message: `Plan ${planId} is not active`,
  data: { planId },
});
```

Note the split: `statusText` for the short HTTP phrase, `message` for anything a
person reads. Nuxt's `statusText` is restricted to tabs, spaces and visible
ASCII, and a `message` is what reaches your `error.vue`.

### The plugin that never runs

This is the part that decides whether the integration works, and it is one line
of Nuxt's source. In `applyPlugins`, a plugin that throws is rethrown straight
away unless `payload.error` is already set:

```js
try {
  await applyPlugin(nuxtApp, plugin);
} catch (e) {
  // short circuit if we are not rendering `error.vue`
  if (!nuxtApp.payload.error) { throw e }
  error ||= e as Error;
}
```

The loop stops. Every plugin after the one that threw never runs — including
yours, if it is registered later than a plugin that fails. And when that happens
you get `error.vue`, which is the failure mode that hides everything: a full
page with a status number on it and no console line, on a page nobody can report
from, because the panel is one of the plugins that did not load.

`enforce: "pre"` sorts yours to the front, ahead of every `default` plugin. Two
things do not help: `enforce: "post"` is worse, and a `dependsOn` name is only
honoured between two plugins that both exist. The other half of the answer is
that an error thrown *inside* `error.vue` reaches nothing at all, so keep that
file to the one button it needs.

The related trap is the one Nuxt's own docs warn about, and it is why a
throwing plugin is worth reporting rather than reloading: `$route` and
`useRouter` are not ready until plugins have run, so a plugin that threw "won't
be re-run until you clear the error", and a report gathered from the error page
has no route in it.

### The error that reloads itself away

Nuxt has a third hook that its error-handling page never mentions:
`app:chunkError`, typed `({ error }: { error: any }) => HookResult`. Three
built-in plugins subscribe to it — `nuxt:chunk-reload`,
`nuxt:chunk-reload-immediate` and `nuxt:chunk-reload-crawler` — and all they do
is call `reloadNuxtApp`, so the page hard-reloads and the evidence is gone. That
is a good default for a visitor and a silent one for you: the trigger is a hashed
chunk URL that no longer exists because a deploy went out, which is precisely
the class of bug a person reports and you cannot see.

Set `experimental.emitRouteChunkError: "manual"` to take it over, and report
from the hook. The type in `@nuxt/schema` is
`false | "manual" | "automatic" | "automatic-immediate"` — four values, where
the documentation names two. With `"manual"` the built-in plugins still run
because the event is still emitted, so the reload is a safety net under your
report rather than instead of it.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  experimental: { emitRouteChunkError: "manual" },
});
```

### On the error page itself

`error.vue` is a separate page load, which means route middleware runs again
and `useError()` is the way to ask "am I looking at an error page?" from a
middleware. It is also the one place a report can be *about* the failure rather
than of it, because the panel is not mounted there. One button is the whole
integration:

```vue
<!-- error.vue -->
<script setup lang="ts">
import type { NuxtError } from "#app";

const props = defineProps({ error: Object as () => NuxtError });
</script>

<template>
  <main>
    <h1>{{ props.error.statusCode }}</h1>
    <p>{{ props.error.message }}</p>
    <NuxtLink to="/">Back to safety</NuxtLink>
    <ReportProblem :message="`${props.error.statusCode} on the error page`" />
  </main>
</template>
```

`statusCode` and `statusMessage` are the deprecated spellings on `NuxtError`;
`status` and `statusText` are the current ones, and a `NuxtError` built by hand
only has the latter. The panel is not mounted on this page — it is a fresh
document after a fatal error, and the plugin that mounts it is a plugin like any
other — so a report from here is `<ReportProblem>`, defined below.

For a *local* boundary instead of the whole page, `<NuxtErrorBoundary>` renders
its `#error` slot in place and returns `false` from its own `onErrorCaptured`, so
the error stops there: it never reaches the error page, and it never reaches
`config.errorHandler`. It calls `vue:error` itself on the way past, which is why
the plugin wires both hooks — and why a page that only wired the handler misses
everything inside a boundary.

```vue
<NuxtErrorBoundary @error="onError">
  <SomePanel />
  <template #error="{ error, clearError }">
    <p>{{ error.message }}</p>
    <button type="button" @click="clearError()">Try again</button>
  </template>
</NuxtErrorBoundary>
```

### The form in your own markup

The composable, for an application that wants a form rather than a panel. It is
the same state machine as `The form (Vue)`, and inside a plugin it needs an
effect scope, so call it from a component:

```vue
<!-- components/ReportProblem.vue -->
<script setup lang="ts">
import { buildReport, captureScreenshot, sendReport } from "bugbottle";
import { htmlToImage } from "bugbottle/html-to-image";

const props = defineProps<{ message?: string }>();
const busy = ref(false);

async function report(): Promise<void> {
  busy.value = true;
  try {
    const config = useRuntimeConfig();
    // Screenshots fail open: a render that throws costs the picture, not the report.
    const screenshot = await captureScreenshot(htmlToImage).catch(() => null);
    await sendReport(
      config.public.feedbackEndpoint as string,
      buildReport({ type: "bug", message: props.message ?? "Something broke", screenshotDataUrl: screenshot }),
    );
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <button type="button" :disabled="busy" @click="report">
    {{ busy ? "Sending…" : "Report a problem" }}
  </button>
</template>
```

**Errors that reach no hook at all.** Nuxt's data composables do not throw.
`useFetch` and `useAsyncData` put a failed request in `error.value` and carry on
rendering, so a page whose only wiring is the plugin above reports every crash
and stays quiet about a list that came back empty — which is most of what people
write in. That half is a button, and the panel's floating trigger is already
one.

```vue
<script setup lang="ts">
const { data, error } = await useFetch("/api/orders");
if (error.value) {
  // Nobody is going to read this, and the panel will never open on its own.
  throw createError({ status: 502, message: "Orders could not be loaded" });
}
</script>
```

Throwing it yourself puts it on the framework path, where the plugin sees it. Or
render a message and put a `ReportProblem` button under it, which is the
version that reaches a person who is not an engineer.

**One script tag.** For an application that does not bundle, `One script tag` is
the whole integration, and a Nuxt app has two places to put it and no ordering
to get wrong: `app.vue` behind `ClientOnly`, or `nuxt.config.ts`'s
`app.head.script` with `tagPosition: "bodyClose"`, so it lands after the app's
own markup:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  app: {
    head: {
      script: [
        {
          src: "https://cdn.jsdelivr.net/npm/bugbottle@1.3.0/dist/bugbottle.js",
          "data-endpoint": "/api/feedback",
          "data-open-on-error": "prefill",
          tagPosition: "bodyClose",
        },
      ],
    },
  },
});
```

**Receiving it.** `server/api/feedback.post.ts` is the endpoint, and `Recipes`
has the whole snippet — the line that matters there is `toWebRequest(event)`,
because Nitro hands you an `H3Event` and not a `Request`. Two Nuxt-specific notes
the snippet does not need to repeat: `maxBodyBytes` is a cap you have to raise
yourself, since Nitro's own body limit is applied before your handler sees
anything, and the client address is `event.node.req.socket.remoteAddress` on the
Node preset, or nothing at all on an edge preset, where `trustProxy: true` is the
answer.

**What to check before you ship it.** Four throws, and a report from each. A
template that throws, and a click handler that throws, should both open the
panel — that is `config.errorHandler`, and it is the path that works in dev and
silently does nothing behind a production build if you got the name wrong. Then
throw from a `setup()` in a plugin registered *after* the one above: nothing
should happen, because `enforce: "pre"` is why the report is still there, and
this is the throw that proves it. Third, `createError({ fatal: true })` from a
click handler: the page is replaced, so confirm the report went out before it
went. Fourth, deploy over a running tab and navigate — a chunk 404 is invisible
unless `emitRouteChunkError: "manual"` is set, and that is the one to check on a
  phone, on a real network, with an old tab open.

## Astro

Astro has no error handler. That is the whole difference from the three
frameworks above, and it is worth saying plainly: there is no `ErrorHandler` to
provide, no `vue:error` to hook, no `error.tsx` to export, and Astro's English
documentation — thirty guides, a hundred reference pages — has no
error-handling page among them. There is nothing to wire up, because there is
nothing to wire up *to*.

What Astro does ship is one client event, and it is in neither the docs nor the
types. It lives in `packages/astro/src/runtime/server/astro-island.ts`, in a
private method called `handleHydrationError`, and it is the only signal Astro
emits about a failure in the browser:

```js
private handleHydrationError(error: unknown) {
  const componentUrl = this.getAttribute('component-url');
  const event = new CustomEvent('astro:hydration-error', {
    cancelable: true,
    bubbles: true,
    composed: true,
    detail: { error, componentUrl },
  });
  const shouldLogError = this.dispatchEvent(event);
  if (shouldLogError) {
    console.error(`[astro-island] Error hydrating ${componentUrl}`, error);
  }
}
```

`astro:hydration-error` is the right event to report from in an Astro app, and
it is worth more here than anywhere else, because of the failure it covers: **an
island that never becomes interactive.** A `client:load` component whose import
fails renders its server HTML and then stops. The markup is there, the button
looks pressed-in, the counter does not move, and nothing is on the console beyond
that one line. That is the bug a person describes as "the filter doesn't work"
and you cannot reproduce, and it is the one failure mode an Astro site has that a
React or Vue site cannot have.

**Do not call `preventDefault()` on it.** The event is `cancelable`, and
`dispatchEvent` returns `false` when a listener cancelled it — which is exactly
when Astro skips its own `console.error`. That single line is most of what a
report has in it: `console.error` and `console.warn` are what the ring buffer
records, and it is the only place the component URL and the raw error text meet.
Listen, report, and let Astro print its line.

**One listener, in the layout.** Astro runs a `.astro` file's frontmatter on the
server too, so the whole integration goes in a `<script>` in a layout rather
than in the frontmatter:

```astro
---
// src/layouts/Base.astro
import "bugbottle/ui/style.css";
---

<html lang="da">
  <head><slot name="head" /></head>
  <body>
    <slot />

    <script>
      import { mountBugbottle } from "bugbottle/ui";
      import { htmlToImage } from "bugbottle/html-to-image";
      import { da } from "bugbottle/locales";

      const widget = mountBugbottle({
        endpoint: "/api/feedback",
        screenshot: htmlToImage,
        locale: da,
        openOnError: { prefill: true },
      });

      // `bubbles` and `composed` are both set on the event, so one listener on
      // the document sees every island on the page, including islands inside
      // other islands and inside a shadow root. No `preventDefault()`: that
      // would switch off Astro's own console.error, and the console is most of
      // the report.
      document.addEventListener("astro:hydration-error", (event) => {
        const { error, componentUrl } = (event as CustomEvent).detail as {
          error: unknown;
          componentUrl: string;
        };
        // The message goes in the box, so the reporter writes about the error
        // they are already looking at instead of starting from nothing. The
        // console line below is what carries it into the report as well.
        const text = error instanceof Error ? error.message : String(error);
        widget.open({ message: `${componentUrl} never hydrated: ${text}` });
        console.error(`[bugbottle] ${componentUrl} never hydrated`, error);
      });
    </script>
  </body>
</html>
```

The second half is `openOnError: { prefill: true }`, and it is not redundant with
the listener above. `astro:hydration-error` fires when an island *fails to
hydrate* — a failed import, a client directive that throws. An error *inside* an
already-hydrated component is an ordinary framework error, and in an Astro app
it has nowhere to go but `window.onerror`, which is what `openOnError` listens
to. The two cover opposite halves of the same page: the islands that never
started, and the ones that started and then broke. Leave both in.

There is no teardown to write. An Astro page is a document, and every listener
`mountBugbottle` installs dies with it; with `<ClientRouter />` the document
survives a navigation, which is the one case where the widget must survive too —
and it does, because `mountBugbottle` re-runs from the layout's `<script>` on
each swap only if you let it, so in a view-transitions site mount the widget in
`astro:page-load` rather than at module scope:

```astro
<script>
  import { mountBugbottle } from "bugbottle/ui";

  let widget: ReturnType<typeof mountBugbottle> | undefined;
  // `astro:page-load` fires on the first load too, so this needs no "is it the
  // first time" branch.
  document.addEventListener("astro:page-load", () => {
    widget ??= mountBugbottle({ endpoint: "/api/feedback" });
  });
</script>
```

With `<ClientRouter />` the same `astro:page-load` event is where you attach the
hydration listener, because a listener added at module scope is attached to the
document that `<ClientRouter />` replaced and stops firing after the first
navigation.

### The 500 page

`src/pages/500.astro` is a real page with a documented prop, and the prop is the
one thing Astro hands you about a server-side failure:

```astro
---
// src/pages/500.astro
// The panel is not mounted here, and cannot be: this is a fresh document
// rendered after the error, with none of the layout above it. The one button
// below is the whole integration.
import ReportProblem from "../components/ReportProblem.astro";

const { error } = Astro.props;
const message = error instanceof Error ? error.message : "Unknown error";
---

<main>
  <h1>Something broke</h1>
  <!-- Astro's own words: the prop's type "can be anything", so narrow it. -->
  <p>{message}</p>
  <ReportProblem message={message} />
</main>
```

Two things about it that the docs do not say. First, `error` is `unknown`, and
Astro's guide types it that way on purpose — it is whatever was thrown, so a
`throw "404"` arrives as a string. Second, **your middleware runs while this
page renders.** In `renderDefaultError` the error render gets its own
`FetchState` with `skipMiddleware` copied from the caller, middleware runs, and
if the middleware *throws*, Astro catches it and re-renders `500.astro` with
`skipMiddleware: true`. So a middleware that reads `Astro.locals.user` without
a guard takes the 500 page down with it, and the page your visitor sees is the
platform's bare 500 rather than yours. That is the one Astro failure that hides
its own evidence, and it is a good reason to keep `500.astro` down to the button
and the sentence above it.

### Actions fail by returning

An Astro Action is the one place in the framework where an error is a *value*.
`action()` returns `{ data, error }` and does not throw, so a failed action
reaches no error event at all — not `astro:hydration-error`, not `window.onerror`,
and no panel. Astro's guide is explicit that this is the design ("all errors are
passed to the `error` object on an action result"), and it is right for the case
it was built for: a form that must show "that email is already registered" to the
person who typed it.

`.orThrow()` is the bridge, and Astro names the use it is for:

```ts
import { actions } from "astro:actions";

const { error, data } = await actions.likePost.orThrow({ postId });
```

The docs describe `.orThrow()` as being for "prototyping or using a library that
will catch errors for you" — that library is this one. The action's failure
becomes a rejection at the call site, and `openOnError: { prefill: true }` is
already listening for exactly that, with the message filled in. Where a form
genuinely needs to handle the failure itself, keep the return and hand the
message to `ReportProblem` instead of throwing — the outcome is a report either
way, and only one of them is a crash you would have been told about.

`ActionError` carries a `code` from a fixed set (`"BAD_REQUEST"`,
`"UNAUTHORIZED"`, `"NOT_FOUND"`, …), a `status` derived from that code by
`ActionError.codeToStatus`, and for a validation failure a `fields` object.
`isInputError(error)` narrows to the validation case, and it is the one worth
reporting: a `BAD_REQUEST` a person can fix by typing something else is not the
same as an `INTERNAL_SERVER_ERROR`, and `extra: { actionCode: error.code }` keeps
the two apart in the report.

### One script tag

`One script tag` is the whole integration for a site that does not bundle, and
in Astro the tag belongs in the layout's body, after the `<slot />`, so it lands
after the markup it attaches to:

```astro
<!-- src/layouts/Base.astro -->
<html lang="en">
  <body>
    <slot />
    <script
      is:inline
      src="https://cdn.jsdelivr.net/npm/bugbottle@1.3.0/dist/bugbottle.js"
      data-endpoint="/api/feedback"
      data-open-on-error="prefill"
    ></script>
  </body>
</html>
```

`is:inline` is the part that trips people up. Astro bundles and hoists a `<script>`
without it, which moves it into a module that runs before the body exists, so
the panel mounts against a `document.body` that is not there yet. The script
tag's own `data-*` attributes are the same eight as everywhere else.

**Receiving it.** `Recipes` has the whole snippet, under `Astro`: an
`APIRoute` in `src/pages/api/feedback.ts` with `export const prerender = false`
— without it a static build runs the endpoint once at build time and leaves
nothing to POST to — and `context.request` arriving as the web `Request`, so
signing works. Pass `context.clientAddress` as `remoteAddress` and leave
`trustProxy` alone, because the adapter already decided what the address means.

**What to check before you ship it.** Four failures, and a report from each.
First, break an island's import — a typo in a `client:load` component's path —
and confirm the panel opens *and* that the console line is in the report; that
is the one path where cancelling the event would have cost you the evidence.
Second, throw inside a hydrated component, which reaches the other half of the
setup and nothing else. Third, call an action that fails with `.orThrow()` and
confirm the panel opens with the message already in the box — if it opens empty,
the failure took a return path instead. Fourth, throw from a page's frontmatter
in a site with middleware that reads `Astro.locals`: the visitor should get
*your* 500 page and a report should exist, and if they get the platform's bare
500 instead, the middleware threw and Astro re-rendered without it.

## React Router

React Router is the framework with the most careful error handling of the ones
above, and the only one that has already answered the question this page asks —
`docs/how-to/error-reporting.md` in the published package is a whole guide to it.
It ends like this:

```tsx
const onError: ClientOnErrorFunction = (error, { location, params, pattern, errorInfo }) => {
  myReportError(error, location, errorInfo);
  // make sure to still log the error so you can see it
  console.error(error, errorInfo);
};
```

`myReportError` is a hole in the page, and it is the hole this library is
written for. What follows is the same guide with the hole filled in, plus eight
things it does not say, all read out of `react-router@8.4.0`'s **production**
build (with `react-router@7.18.4` for the v7 line, where the API is identical,
and `@remix-run/react@2.17.5` for Remix itself, where it is not).

One thing to know before the rest: **React Router 8 is out.** `npm view
react-router versions` ends `7.18.4, 8.0.0, 8.1.0, 8.2.0, 8.3.0, 8.3.1, 8.4.0`.
Everything below was read out of 8.4.0 and the parts that matter —
`ClientOnErrorFunction`, `onError`, `useRouteError`, `isRouteErrorResponse` —
were checked in 7.18.4 as well, so the snippet works on either.

### Three modes, three different answers

This is the first thing to get right, because it decides where the code goes and
it is not in the guide. React Router has three modes and **only two of them have
a hook**:

| Mode | You wrote | Hook |
|---|---|---|
| Framework | `@react-router/dev` config, `app/root.tsx` | `onError` on `HydratedRouter`, in `entry.client.tsx` |
| Data | `createBrowserRouter` | `onError` on `RouterProvider` |
| Declarative | `<Routes>` / `useRoutes` | **none** |

The declarative row is not a gap in the documentation, it is the code.
`useRoutes` is two lines:

```js
function useRoutes(routes, locationArg) {
	return useRoutesImpl(routes, locationArg);
}
```

No `dataRouterOpts`, and the boundary is mounted under a condition that starts
with it:

```js
return dataRouterState && (match.route.ErrorBoundary || match.route.errorElement || index === 0)
	? /* @__PURE__ */ React.createElement(RenderErrorBoundary, { … })
	: getChildren();
```

So in declarative mode **React Router catches nothing**. No `onError`, no
boundary, no `console.error` of its own — the error goes to the nearest React
error boundary, which is `Catching render errors (React)` above, or your own. The
console buffer still has it, because React 19 logs every error a boundary
catches, so a declarative-mode application needs *half* this page: the panel,
and nothing else. A data-mode application needs the other half, below.

### The one handler, in both of the modes that have one

Same function, two places. This is the whole integration for a data-mode
application:

```ts
// report.ts
import { isRouteErrorResponse, type ClientOnErrorFunction } from "react-router";
import { mountBugbottle } from "bugbottle/ui";
import { htmlToImage } from "bugbottle/html-to-image"; // optional
import { da } from "bugbottle/locales";

const widget = mountBugbottle({
  endpoint: "/api/feedback",
  screenshot: htmlToImage,
  locale: da,
  openOnError: { prefill: true },
});

export const onRouteError: ClientOnErrorFunction = (error, { location, pattern }) => {
  // A Response thrown on purpose is a 404 somebody wrote, not a crash. Sending
  // it fills the inbox with the application's own routing.
  if (isRouteErrorResponse(error)) {
    console.error(`[bugbottle] ${pattern} returned ${error.status}`, error);
    return;
  }

  // The message goes in the box, so the reporter writes about the crash they
  // are already looking at instead of starting from nothing. The console line
  // below carries it into the report as well — see the next section.
  const text = error instanceof Error ? error.message : String(error);
  widget.open({ message: `${pattern} at ${location.pathname}: ${text}` });
  console.error(`[bugbottle] ${pattern} at ${location.pathname}`, error);
};
```

```tsx
// main.tsx — data mode
import { createBrowserRouter, RouterProvider } from "react-router";
import { onRouteError } from "./report";

const router = createBrowserRouter(routes);
createRoot(document.getElementById("root")!).render(
  <RouterProvider router={router} onError={onRouteError} />,
);
```

```tsx
// entry.client.tsx — framework mode. The same function, the other prop.
import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";
import { onRouteError } from "./report";

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter onError={onRouteError} />
    </StrictMode>,
  );
});
```

`onError` is the right hook and the documentation says why, in the prop's own
doc comment: it "will be called for any middleware, loader, action, or render
errors that are encountered in your application… useful for logging or reporting
errors instead of in the `ErrorBoundary` because it's not subject to re-rendering
and will only run one time per error." It is the only place in the library that
sees a middleware or loader error outside the component tree, and in v8
`middleware` is a first-class route property rather than an `unstable_` export,
so there is one more error class to catch than there was two majors ago.

### The console line: an addition on one path, a swap on the other

Their guide says "make sure to still log the error so you can see it", which is
right and does not say what is at stake. This library's console ring buffer
records `console.error` and `console.warn` and nothing else, so that line *is*
the report's console section.

On the render path, React Router logs the line itself and `onError` replaces it:

```js
componentDidCatch(error, errorInfo) {
	if (this.props.onError) this.props.onError(error, errorInfo);
	else console.error("React Router caught the following error during render", error);
}
```

Read the `else`. With no `onError`, a render error leaves
`"React Router caught the following error during render"` in the console. With
`onError`, it does not — but React 19 puts it back, because its own default for
`onCaughtError` is a log. In `react-dom@19.3.0`'s **production** bundle:

```js
function defaultOnCaughtError(error) {
  console.error(error);
}
```

So a render error reaches the ring buffer either way. That is React's doing, not
React Router's, and it is worth knowing which of the two you are relying on.

On the data path there is nothing behind you. `console.error` appears **zero
times** in `router.js` — a loader, action or middleware error is not a render, so
no boundary caught it, so React never heard of it, and the single line of the
snippet above is the only log it will ever have. An application that wires
`onError` and forgets that line produces a report with a URL, a pattern, a
screenshot and an empty console.

The framework-mode default makes the same point from the other side. Without a
root `ErrorBoundary`, this is what catches a render error — and note both lines:

```js
function RemixRootDefaultErrorBoundary({ error, isOutsideRemixApp }) {
  console.error(error);
  let heyDeveloper = React.createElement("script", {
    dangerouslySetInnerHTML: { __html: `
        console.log(
          "💿 Hey developer 👋. You can provide a way better UX than this when your app throws errors. Check out https://reactrouter.com/how-to/error-boundary for more information."
        );
      ` }
  });
  …
```

A string with a disk emoji, printed to every visitor's console, from a boundary
whose purpose is to catch the error you never saw. You should not ship that, and
its own source is the argument for exporting your own `ErrorBoundary` — see
"the error page where the panel is not mounted" below.

### A 404 you threw on purpose arrives as a crash

`throw new Response("Not found", { status: 404 })` in a loader is a documented,
ordinary thing to write, and React Router hands it to your `ErrorBoundary` and
to `onError` through the same door as a `TypeError`. Nothing in the error says
which it was: both are `unknown` with a stack.

`isRouteErrorResponse` is the discriminator, it is still exported in v8, and it
is the first line of the handler above. A `Response` becomes an `ErrorResponse`
with `status`, `statusText`, `data` and `internal`, and the check is a plain
property test:

```js
function isRouteErrorResponse(error) {
	return error != null && typeof error.status === "number" && typeof error.statusText === "string" && typeof error.internal === "boolean" && "data" in error;
}
```

What to do with one is your choice, and logging it is not the interesting part —
a 404 that a *person* hit is worth knowing about. It is the only thing that
reaches the boundary with no stack, so the report has nothing to point at; the
route pattern and the request URL are the whole of it. If your application throws
Responses for things that are genuinely wrong, send them with a different
`type` from the handler so they do not read as crashes in the inbox.

A `redirect()` is not one of these: `isRedirectResult` is checked before the
result becomes an error, so a redirect never reaches `onError`. A promise you
`await` in a `useEffect` is a third thing again, and reaches neither — that is
"errors no hook sees" below.

### `info.params` is the root match's params, and it is usually `{}`

The handler's second argument is worth reading closely, because two of its four
fields are good and one is a trap:

```js
Object.values(newErrors).forEach((error) => onError(error, {
  location: newState.location,
  params: newState.matches[0]?.params ?? {},
  pattern: getRoutePattern(newState.matches)
}));
```

`location` is the one you want — the URL at the time of the error, so a report
says which page broke rather than which page the report was sent from. `pattern`
is the route's path pattern, which is the most useful field of the three: it is
the same for every visit to `/orders/:orderId`, so a hundred failures on one
route are one thing rather than a hundred URLs.

`params` is `matches[0]`, the **root** match. A root route has no dynamic
segment unless you gave it one, so `info.params` is `{}` in almost every
application, including one with `/orders/:orderId` all over it. Use `pattern` for
the route and `useParams()` inside the `ErrorBoundary` for the values.

The fourth field, `errorInfo`, is React's own `{ componentStack }` and is only
present for render errors. It is the component stack from
`componentDidCatch`, so it is worth storing — but note what
`Catching render errors (React)` says about timing: the root handler fires from
the boundary's update *callback*, which means the fallback is already on screen
when it runs. `errorInfo.componentStack` describes the tree that threw, not the
one the person is looking at.

### A route with no boundary of its own is caught by the root one

The condition from the first section has two consequences worth knowing before
you test anything.

First, a route without an `ErrorBoundary` or `errorElement` has no boundary:
the error walks up to the nearest ancestor that has one, and in framework mode
that is `root.tsx`. A layout route's boundary covers its children, so the usual
shape is one boundary per section rather than one per page — and a report from
`onError` says which route failed in `pattern` either way, so the *reporting* is
unaffected by where the boundary sits.

Second, a boundary holds its error. `getDerivedStateFromProps` is the whole of
it:

```js
static getDerivedStateFromProps(props, state) {
  if (state.location !== props.location || state.revalidation !== "idle" && props.revalidation === "idle") return {
    error: props.error,
    location: props.location,
    revalidation: props.revalidation
  };
  return {
    error: props.error !== void 0 ? props.error : state.error,
    location: state.location,
    revalidation: props.revalidation || state.revalidation
  };
}
```

Two ways out: a location change, or a revalidation that goes back to `idle`. A
"try again" button that only calls `setState` re-renders the same error page
forever. `useRevalidator().revalidate()` is what clears it — and if the route
throws again, that is another `onError`, another report. A route that fails on
every visit and a person who keeps pressing the button is a report flood, and
the answer is the server's own: `dedupe` keys on the report's fingerprint, so
the same error is stored once. Nothing to configure.

### The error page where the panel is not mounted

`Next.js`, `Angular`, `Nuxt` and `Astro` all have the same problem, and the same
one-line answer: an error page is a *different page*, without your layout, so the
widget you mounted in the layout is gone. React Router's version of that page is
in its own source, and the reason is visible in the `BoundaryShell` helper
beside it — when there is no root layout to render into, it writes a whole
document itself:

```js
return React.createElement("html", { lang: "en" },
  React.createElement("head", null, …),
  React.createElement("body", null, React.createElement("main", { style: { fontFamily: "system-ui, sans-serif", padding: "2rem" } }, children)));
```

Note what survives that: `console.error(error)` ran before it, and the console
buffer is not React. **The evidence outlives the panel.** So the report you want
from this page is one somebody sends, not one that opens by itself, and the
integration is a button in the boundary:

```tsx
// app/root.tsx
import { isRouteErrorResponse, useRouteError, useRevalidator } from "react-router";
import { BugReportBoundary } from "bugbottle/react";

export function ErrorBoundary() {
  const error = useRouteError();
  const { revalidate } = useRevalidator();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error);

  return (
    <BugReportBoundary
      endpoint="/api/feedback"
      fallback={(err, report, sending) => (
        <main>
          <h1>Something went wrong</h1>
          <pre>{message}</pre>
          <button onClick={report} disabled={sending}>
            {sending ? "sending…" : "tell us what happened"}
          </button>
          <button onClick={() => revalidate()}>try again</button>
        </main>
      )}
    >
      <p>we kept your place</p>
    </BugReportBoundary>
  );
}
```

`BugReportBoundary` catches what the *button's own* subtree throws, so the
`children` is a placeholder and the real job is the fallback: it sends nothing
until somebody presses the button, which is the rule for every report a person
chose to send. `try again` is `revalidate()`, and the paragraph above is why that
is not `setState`. The typed fallback is a `BugReportBoundary` prop
(`fallback: (error, report, sending) => ReactNode`) and the string is yours,
which is the one thing on a page like this that should be in your own words.

### Server errors, and why Remix is not the same page

The guide's server half is right and short. Export `handleError` from
`entry.server.tsx` and skip the requests you interrupted:

```tsx
// entry.server.tsx
import { type HandleErrorFunction } from "react-router";

export const handleError: HandleErrorFunction = (error, { request }) => {
  // React Router may abort some interrupted requests, don't log those
  if (request.signal.aborted) return;
  console.error(error);
  // There is no browser here, so there is no panel. See below.
  void fetch(process.env.FEEDBACK_URL!, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "error",
      message: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    }),
  });
};
```

That `fetch` is a report in the shape `handleReport` accepts, and the shape is
smaller than it looks: `validateReport` returns `null` for a payload with no
`message` and nothing else is required, and every **unknown top-level key**
becomes an entry in `extra` — so the stack above arrives as `extra.stack`
without a field being invented for it. The client sends more; the server cannot
send a screenshot it does not have, and the report says so in the same way a
failed capture does. `Receiving a report` has the receiver, and the privacy text
for a server-side send is the same one as for the browser.

`request.signal.aborted` is not optional and the reason is the same on the
client: an interrupted navigation is not a bug. On the client it is handled
before it can become an error — the loader's result is `{ type: "aborted" }` and
`onError` is never called — which is why a fast user clicking through a list
does not fill your inbox.

**Remix v2 is the same framework with one API missing.** `@remix-run/react`'s
`RemixBrowser` is the framework-mode client entry, and its props are empty:

```ts
export interface RemixBrowserProps {
}
```

No `onError`, in the last Remix release. `onError` arrived with React Router
v7, which is Remix merged into it, so an application on `@remix-run/react@2`
cannot use the handler above. It has two options that both work: the route's own
`ErrorBoundary` with the button from the previous section — which is where a
Remix application should have had it all along — or React's root handlers from
`Catching render errors (React)`, which catch render errors anywhere in the tree
and know nothing about loaders. Everything else on this page applies unchanged:
`RemixRootDefaultErrorBoundary` is the same `console.error` and the same
💿-script as v8's, `useRouteError` and `isRouteErrorResponse` are the same, and
`handleError` in `entry.server.tsx` is spelled the same.

### Errors that reach no hook at all

React Router's funnel covers what it routes: loaders, actions, middleware,
render errors under a boundary. It does not cover a `fetch` in a `useEffect`, a
`setTimeout` callback, an event handler in your own component, a WebSocket, or a
third-party script. None of those are React Router's business, and none of them
will ever reach `onError`.

Two things catch them, and the second is why they are not a hole. React 19's
`onUncaughtError` is called for an error that reached the root, and this
library's `createRootErrorHandlers` is the implementation of it. And
`openOnError: { prefill: true }` in the snippet above listens to `window.onerror`
and `unhandledrejection` directly, so a rejected promise in an effect opens the
panel **with the message already in the box** — which is the one path where the
reporter is a better answer than a hook, because there is no hook to write.

A declarative-mode application needs exactly this and nothing else: no
`onError`, no `ErrorBoundary` export, just the panel and the two window events.
A framework-mode application needs all of it, and the four files are `root.tsx`
(the boundary), `entry.client.tsx` (`onError`), `entry.server.tsx`
(`handleError`) and the widget.

### What to check before you ship it

Five throws, and a report from the right four. First, from a loader:
`throw new Error("orders failed")` in the route's `loader` and confirm the panel
opens, and that the report's console holds the `[bugbottle]` line — **if the
console is empty, you forgot the `console.error`**, and that is the failure this
section exists for. Second, add `throw new Response("Not found", { status: 404 })`
to the same loader and confirm **no** report arrives and one console line does.
Third, throw from a component's render: the panel opens, the console line is
yours, and the same error thrown twice inside `dedupeMs` files one report while
logging twice. Fourth, break the root `ErrorBoundary` itself — throw inside the
`ErrorBoundary` component — and confirm the visitor gets *your* page and not
the 💿 one; that is the test for the boundary actually being exported. Fifth,
throw in a `useEffect` callback, where no hook exists: the panel opens from
`openOnError` with the message filled in, which is the one case where the box is
prefilled and worth saying so out loud in the code you keep.

Then build it and serve the build. A React Router application in development
takes a different path through all five — React's `defaultOnCaughtError` there
is a sentence ("The above error occurred in the `<Orders>` component. React will
try to recreate this component tree…"), where the production build logs the
error object alone, so a report that carries React's own line looks different
depending on how it was built. If your verification ran against `npm run dev`
you have verified nothing about the shipping path.

## TanStack Router

TanStack Router is the one framework on this list with **no page of its own for
four releases running**, and it is the largest unclaimed search demand we have
measured. Google Suggest, fetched 28/9:

| Search | Suggestions |
|---|---|
| `tanstack error boundary` | **9** |
| `tanstack router error boundary` | 7 of them |
| `tanstack query error boundary` | |
| `tanstack start error boundary` | |
| `tanstack start error handling` | **5** |

Nine, against `sveltekit error handling`'s seven and everything else in the
range — and zero pages here, zero mentions of the word in this reference before
this section. Its documentation is also the thinnest of the frameworks above:
the error-handling page ends at `errorComponent: ({ error }) => <div>{error.message}</div>`
and `onCatch` gets a paragraph, and **neither of them is where a report goes**.
Everything below was read out of `@tanstack/react-router@1.170.40` and
`@tanstack/router-core@1.170.40` — the **published** `dist/esm` build, not the
prose — because the two are not the same document and the build is the one that
runs. Two things in it contradict the documentation, and both are quiet.

One thing to know before the rest: **`onCatch` is not a global handler.** It is
`componentDidCatch` on a boundary that is only mounted if you gave that route an
`errorComponent`. Set `onCatch` and forget the component and it does not fire
once, on any error, and nothing tells you. That is the whole reason this page
exists, so it is the first section.

### `onCatch` without an `errorComponent` never runs

This is the trap, and it is in the compiled boundary mount. `Match.js`:

```js
const routeErrorComponent = route.options.errorComponent ?? router.options.defaultErrorComponent;
const routeOnCatch = route.options.onCatch ?? router.options.defaultOnCatch;
const ResolvedCatchBoundary = routeErrorComponent ? CatchBoundary : SafeFragment;
```

`onCatch` is passed **as a prop of `CatchBoundary`**, and `CatchBoundary` is the
thing the conditional threw away. `SafeFragment` is a render-passthrough with no
`props.onCatch` to read, so the callback the router just resolved is never
reached. The whole of the mechanism is one line inside the component:

```js
componentDidCatch(error, errorInfo) {
  this.props.onCatch?.(error, errorInfo);
}
```

`componentDidCatch` — so it is a **render** handler, and it only exists on a
boundary that is mounted. The documentation reads "The default `onCatch` handler
for errors caught by the Router ErrorBoundary" and that is exactly right, taken
literally: no error component, no ErrorBoundary, no `onCatch`. Write the
snippet below as `onCatch` alone and it will pass every test that throws
something you can see the effect of, because the effect of a loader error with
no boundary is *nothing*.

The fix is one property, and it is the same property the error page needs
anyway:

```ts
const rootRoute = createRootRoute({
  // Without this line onCatch is never called — see above.
  errorComponent: RouteError,
  onCatch: reportRouteError,
});
```

`defaultErrorComponent` on the `createRouter` options does the same job for
every route at once, and is what the snippet below uses, so that a route added
next month cannot be the one that silently stops reporting. Note that
`defaultOnCatch` has the identical trap and the identical fix: it is read as
`route.options.onCatch ?? router.options.defaultOnCatch`, and both halves are
only ever handed to a boundary that exists.

### The report, in a boundary that receives a real error

With an `errorComponent` present, the client path hands your component the
error and a `reset`, and **that is all**:

```js
const element = React$1.createElement(this.props.errorComponent ?? ErrorComponent, {
  error: error[0],
  reset: this.reset
});
```

So `ErrorComponentProps` declares an `info` and, on the client, nothing ever
fills it in. The type is real — `ErrorComponentProps` in `router-core` has
`error`, `info?` and `reset` — and the only place the build passes an `info` is
the *server* branch, where it passes the empty string:

```js
const errorElement = jsx((route.options.errorComponent ?? router.options.defaultErrorComponent) || ErrorComponent, {
  error: match.error,
  reset: void 0,
  info: { componentStack: "" }
});
```

Three facts in five lines. `reset` is **`undefined` during SSR**, so a reset
button rendered on the server is dead until hydration replaces it. `info` is an
empty `componentStack`, never React's real one, so an error component that
renders `info?.componentStack` renders nothing and looks like a bug in your
code. And it is `void 0` rather than a function, so a component that calls
`reset()` unguarded throws *inside the error page*, which is the one place
where a throw is invisible. This library's report does not need any of the
three — which is the argument for the one below.

```tsx
// report.tsx
import { useEffect, useRef } from "react";
import { isNotFound, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { mountBugbottle } from "bugbottle/ui";
import { htmlToImage } from "bugbottle/html-to-image"; // optional
import { da } from "bugbottle/locales";

const widget = mountBugbottle({
  endpoint: "/api/feedback",
  screenshot: htmlToImage,
  locale: da,
  openOnError: { prefill: true },
});

// Takes the error and the route it happened on. The `onCatch` on the root route
// below is the same call with React's errorInfo in hand.
export function reportRouteError(error: unknown, routeId: string) {
  // `notFound()` is a decision, not a crash. Sending it fills the inbox with
  // the application's own routing — see the section below.
  if (isNotFound(error)) return;

  const text = error instanceof Error ? error.message : String(error);
  widget.open({ message: `${routeId} failed: ${text}` });
  // The console ring buffer records console.error and console.warn and nothing
  // else, so this line *is* the report's console section. Without it the report
  // has a URL and an empty console.
  console.error(`[bugbottle] ${routeId}`, error);
}

export function RouteError({ error, reset }: ErrorComponentProps) {
  const sent = useRef(false);
  const routeId = useRouterState({ select: (s) => s.matches.at(-1)?.routeId ?? "" });

  useEffect(() => {
    // StrictMode runs effects twice in development and a loader error can
    // re-render the boundary. One report per error, not one per attempt.
    if (sent.current) return;
    sent.current = true;
    reportRouteError(error, routeId);
  }, [error, routeId]);

  return (
    <div>
      <h1>Something went wrong</h1>
      <button onClick={() => reset?.()}>Try again</button>
    </div>
  );
}
```

The `useRef` guard is not decoration. `CatchBoundary` is a class with error in
state, and it re-renders on every navigation, so without the guard a report can
be filed per re-render rather than per error. `reset?.()` is optional chaining
for the SSR `void 0` above — in a page that renders on the server it is the
difference between a button that works and a button that throws.

Register the boundary on the root, where it covers every route beneath it:

```ts
// router.tsx
import { createRouter, createRootRoute } from "@tanstack/react-router";
import { RouteError, reportRouteError } from "./report";

const rootRoute = createRootRoute({
  errorComponent: RouteError,     // this line is what makes onCatch work
  onCatch: (error) => reportRouteError(error, "/"),
  notFoundComponent: RouteNotFound,
});

const routeTree = rootRoute.addChildren([...]);
export const router = createRouter({ routeTree });
declare module "@tanstack/react-router" { interface Register { router: typeof router } }
```

### A loader error arrives at the boundary as a `throw`, not a prop

The `match.status === "error"` branch of `Match.js` is the one that decides
where a loader's failure actually surfaces, and it is worth reading, because the
client and the server disagree:

```js
if (match.status === "notFound") return renderRouteNotFound(router, route, match.error);
if (match.status === "error") {
  if (isServer ?? router.isServer) {
    const errorElement = jsx((route.options.errorComponent ?? router.options.defaultErrorComponent) || ErrorComponent, { … });
    return …;
  }
  throw match.error;
}
```

On the client the router **throws** the loader's error rather than rendering the
error component directly, and the `CatchBoundary` above it catches the throw and
renders your component. So the loader error, the `beforeLoad` error, the search
validator error and the render error all arrive by the same road, through one
boundary, and the one you write is the one that sees them. That is a better
design than most of the frameworks above, and it is the reason the integration
is this short.

It also means **a route with no `errorComponent` and no `defaultErrorComponent`
catches nothing of its own.** The throw walks up to the root's boundary, and if
there is no root boundary either it reaches the catch boundary in `Matches.js` —
which exists, and logs, and does nothing else:

```js
children: router.options.disableGlobalCatchBoundary ? matchComponent : jsx(CatchBoundary, {
  onCatch: process.env.NODE_ENV !== "production" ? (error) => {
    console.warn(`Warning: The following error wasn't caught by any route! At the very least, consider setting an 'errorComponent' in your RootRoute!`);
  } : undefined,
  …
```

Read the condition. That warning is `NODE_ENV !== "production"` and nothing
else, so **in the build you ship, the global boundary is silent** — it swallows
the error and prints nothing. A loader error in production with no
`errorComponent` anywhere is invisible: no page, no console, no report. The
console buffer cannot save you either, because there is no `console.error` on
that path at all. Setting one `errorComponent` on the root is the entire fix,
and the reason it is the first thing in this page.

### `notFound()` is a routing answer, and it is a different door

`notFound()` from `router-core` is the documented way to answer "no such thing"
from a loader, and it is marked with one property:

```js
function notFound(options = {}) {
  options.isNotFound = true;
  if (options.throw) throw options;
  return options;
}
function isNotFound(obj) { return obj?.isNotFound === true; }
```

The router sorts it out **before** your error component is consulted, on the
same line that handles a real error:

```js
if (match.status === "notFound") return renderRouteNotFound(router, route, match.error);
```

and the boundary's own `onCatch` re-throws it rather than treating it as a
crash:

```js
onCatch: (error, errorInfo) => {
  if (isNotFound(error)) {
    error.routeId ??= match.routeId;
    throw error;          // goes to notFoundComponent, not errorComponent
  }
  …
```

So a `notFound()` never reaches your `errorComponent` and never reaches the
`isNotFound(error)` line in `reportRouteError` above — the guard is for the
case where you call `reportRouteError` yourself from a `loader` catch, not for
this. The practical consequence is the one that matters for a bug inbox: a
`notFound()` is a 404 somebody designed, so it is not a report. Wire
`notFoundComponent` to your own page and leave the report path out of it.

### `reset` clears the error, and the boundary clears itself on navigation

`reset` is one line, and it is worth knowing it is not the only way the error
goes away:

```js
this.reset = () => { this.setState({ error: 0 }); };
```

`error: 0` is falsy, so the next render takes the `children` path. But there is
a second door, and it is the one that surprises people — a **new match** clears
it without `reset` being called at all:

```js
static getDerivedStateFromProps(props, state) {
  const resetKey = props.getResetKey();
  if (state.error && state.resetKey !== resetKey) return { resetKey, error: 0 };
  return { resetKey };
}
```

`getResetKey` is `() => match`, the match object, and it is a fresh object per
navigation. So navigating away from a broken route clears the boundary with no
cooperation from your code — which is correct, and which is also why a
`useRef` guard in the component is the only reliable once-per-error gate there
is. There is a second trap in the same three lines: **the error is held in
state**, so a report fired from render rather than from an effect can be filed
before `reset` clears it, and a report fired from `onCatch` fires before the
fallback is even on screen. `onCatch` runs from `componentDidCatch`, which is
the commit *callback*, so the visitor is looking at your error page while the
`widget.open()` from the handler is still queued.

### Errors that reach no hook

Three of the usual suspects, and TanStack is honest about all of them — none of
them throws inside a component, so no boundary and no `onCatch` sees them:

- **A rejected promise nobody awaits** in a `useEffect`. No throw, no boundary.
  The window `unhandledrejection` listener is the only thing that sees it, which
  is what `openOnError` in `mountBugbottle` is for, above.
- **An event handler**: `onClick={() => { throw … }}`. Same story — the throw
  happens in a task, not in a render, and React's boundary never hears it.
- **`onCatch` itself throwing**, which is a real risk in the snippet above on
  the SSR path where `reset` is `void 0`. The one place a throw is invisible is
  inside the thing that was reporting the throw.

### What to check before you ship it

Four throws, and a report from the right four. First, from a `loader`: `throw
new Error("orders failed")` in the route's `loader`, and confirm the panel
opens and the report's console holds the `[bugbottle]` line — **if the console
is empty, you forgot the `console.error`.** Second, and this is the one this
page is for: delete the `errorComponent` line from the root and throw the same
error again. You should get **no report, no console line, and in production no
visible error at all** — that silence is the bug, reproduced deliberately, and
it is the test that tells you the `errorComponent` is load-bearing. Third,
`notFound({ throw: true })` in a loader: your `notFoundComponent` renders, and
no report is filed. Fourth, throw in a component's render and press the retry
button, confirming `reset` clears the error and that a second report is not
filed by the re-render.

Then build it and serve the build. Every warning on this page that mentions
`NODE_ENV` disappears in production, including the global boundary's, so a
development run cannot tell you whether an uncaught loader error is loud or
silent. Verify the production path.

### Shake to report

The detector is the same one every other page on this site describes, and it is
described once, in full, under
[`Shake to report` on the opening-without-a-button page](https://bugbottle.dev/docs/opening-it-without-a-button/#shake-to-report)
— `onShake` is one function and its rules (three alternating crossings of
15 m/s² in a second, a three-second cool-down, nothing measured while the page
is hidden, and `requestShakePermission()` called by your button and never by the
library) do not change per framework. What is worth adding here is one line that
is TanStack's own:

```ts
import { onShake } from "bugbottle/shake";

mountBugbottle({ endpoint: "/api/feedback", shake: onShake });
```

A TanStack Start application can fail **before the panel is mounted** — a
server-function rejection, or a `beforeLoad` that throws on the server, where no
client bundle has run at all. So put the script-tag form in the root document
as well, the way `Next` above does it, and you have a button before the module
that renders the button has loaded. `data-shake` is off by default; the iOS
permission gate and the secure-context rule are as they are everywhere else.

## TanStack Query

Three of the nine suggestions under `tanstack error boundary` are
`tanstack query error boundary`, and this is the half of TanStack the
[page above](https://bugbottle.dev/docs/tanstack-router/) does not cover. The difference is not
cosmetic: **TanStack Query is a data layer, not a router.** It has no boundary of
its own, it never throws by default, and the place a query failure surfaces is
your own render — which means a render error boundary catches it *nowhere*.

Everything below was read out of `@tanstack/query-core@5.104.0` and
`@tanstack/react-query@5.104.0`, the **published** `build/modern`, not the
prose. The documentation for this library is good and it is written around
`isError`; four things below are not in it, and three of them are the difference
between a working bug inbox and one that either stays empty or takes the site down
with it.

One thing to know before the rest: **`QueryCache`'s `onError` fires once, after
the last retry, with the query's state already updated.** That is the hook you
want, and the reason it is the hook you want is in the next section.

### The one hook, and where it is called from

`QueryCacheConfig` has three callbacks and one of them is the whole integration:

```ts
interface QueryCacheConfig {
  /** Called when any query in the cache encounters an error. */
  onError?: (error: DefaultError, query: Query) => void;
  onSuccess?: (data: unknown, query: Query) => void;
  onSettled?: (data: unknown | undefined, error: DefaultError | null, query: Query) => void;
}
```

It is called from `query.fetch`, in the `catch`, and the order inside that block
is the whole design of this page:

```js
} catch (error) {
  if (error instanceof CancelledError) { … }
  this.#dispatch({ type: "error", error });
  this.#cache.config.onError?.(error, this);
  this.#cache.config.onSettled?.(this.state.data, error, this);
  throw error;
}
```

Three facts in four lines, and all three matter:

- **It is after `await retryer.start()`**, which resolves only when the retryer
  gives up. So one report per failed fetch, not one per attempt — a query that
  retries three times files **one** report, at the end, with the final error.
- **It is after the state dispatch.** `query.state.error` is already the real
  error and `errorUpdateCount` has gone up, so you can read the query key, the
  `meta` you attached to it and the failure count without waiting for a
  re-render. Nothing here needs a component mounted.
- **It is not awaited and not wrapped in a `try`** — which is the sharp edge, and
  it has its own section below.

So the wiring is a `QueryClient` with a cache that has an `onError`:

```tsx
// query-client.ts
import { QueryCache, QueryClient } from "@tanstack/react-query";
import { reportQueryError } from "./report";

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => reportQueryError(error, query.queryKey),
  }),
  defaultOptions: {
    queries: {
      // 404 is not a crash and 401 is not a bug. Without this, every missing
      // record is retried three times and then filed — see "Retries" below.
      retry: (failureCount, error) =>
        !isHttpError(error, [404, 401, 403]) && failureCount < 3,
    },
  },
});
```

`QueryClientConfig` takes `queryCache` and `mutationCache` directly, and builds
one of each if you do not pass them, so this is the only place a cache is
constructed. If you already have a `QueryClient` in a file, you have found the
one place this hook goes.

```ts
// report.ts
import type { QueryKey } from "@tanstack/react-query";
import { widget } from "./widget";

export function reportQueryError(error: unknown, key: QueryKey) {
  const text = error instanceof Error ? error.message : String(error);
  widget.open({ message: `query ${JSON.stringify(key)} failed: ${text}` });
  // The ring buffer records console.error and console.warn and nothing else, so
  // this line *is* the report's console section. Without it a report arrives
  // with a URL and an empty console, which is the report nobody reads.
  console.error("[bugbottle] query failed", error);
}
```

Mutations have the same hook with a different signature, and one difference that
is not cosmetic — see "A throw in your reporter" below:

```ts
import { MutationCache } from "@tanstack/react-query";

new QueryClient({
  mutationCache: new MutationCache({
    onError: (error, variables, _onMutateResult, mutation) =>
      reportMutationError(error, mutation.options.mutationKey, variables),
  }),
});
```

### `isError` is true while `data` is still the last good value

This is the first of the four things the documentation does not say, and it is
the reason `throwOnError` is the wrong tool for a bug report. The reducer clears
the error on a new fetch **only when there is no data**:

```js
function fetchState(data, options) {
  return {
    fetchFailureCount: 0,
    fetchFailureReason: null,
    fetchStatus: canFetch(options.networkMode) ? "fetching" : "paused",
    ...data === void 0 && { error: null, status: "pending" },
  };
}
```

Read the spread condition. A query that has fetched once and then fails a
background refetch keeps its `error`, and `status` stays `"error"`, because
`data` is not `undefined`. The result object has a flag for exactly this, and the
build computes it from the same two fields:

```js
const isError = status === "error";
…
isLoadingError: isError && !hasData,
isRefetchError: isError && hasData,
```

So after a refetch that fails over good data, `isError` **and** `data` are both
true, `isRefetchError` is true and `isLoadingError` is false. Branch on those two,
not on `isError`:

```tsx
const orders = useQuery({ queryKey: ["orders"], queryFn: fetchOrders });

// A first load that failed: there is nothing to show but the reason.
if (orders.isLoadingError) return <p>{String(orders.error)}</p>;
// A refetch that failed: the list on screen is real and one edit old.
// A full-page error here is the bug this section is about.
if (orders.isRefetchError) return <p className="stale">Showing the last saved list.</p>;
return <Orders rows={orders.data} />;
```

### `throwOnError` takes a working screen down with it

The tempting wiring is one line in `defaultOptions`, and it is wrong:

```ts
defaultOptions: { queries: { throwOnError: true } }   // do not
```

Here is what that does. `useBaseQuery` ends with two `throw`s, and the second one
is the error boundary's share:

```js
if (shouldSuspend(defaultedOptions, result)) throw fetchOptimistic(…);
if (getHasError({ result, errorResetBoundary, throwOnError: defaultedOptions.throwOnError, query, suspense: … }))
  throw result.error;
```

and `getHasError` is one line:

```js
return result.isError && !errorResetBoundary.isReset() && !result.isFetching && query &&
  (suspense && result.data === void 0 || shouldThrowError(throwOnError, [result.error, query]));
```

The condition is `isError`, not `isLoadingError`. So the failed background
refetch from the section above — the one where `data` is a perfectly good list
from a minute ago — **throws out of render**, React unmounts the subtree into
whatever boundary is above, and the page the visitor was reading is replaced by
an error screen. The refetch failed; nothing is wrong with the data. `isRefetchError`
was right there in the result and the throw does not consult it.

Two things about that throw that are *not* problems, because both are asked about
constantly:

- **It fires once, not once per retry.** `!result.isFetching` is in the
  condition, and the retries are what keep `fetchStatus` at `"fetching"`. The
  error is thrown when fetching stops, which is when the retryer has given up.
- **A reset does not re-throw forever.** `ensurePreventErrorBoundaryRetry` sets
  `retryOnMount = false` when `suspense` or `throwOnError` is on, so the retry
  button on your error page does not start a fetch that lands straight back in
  the same boundary.

So the correct shape is the opposite of the tempting one: **leave `throwOnError`
off, report from the cache's `onError`, and let the component's own
`isLoadingError` branch render.** The boundary stays what it is for — the things
that genuinely throw during render — and a flaky endpoint costs a stale badge
instead of a lost page.

### A throw in your reporter replaces the real error

The sharpest of the four, and the one that costs an afternoon. The query callback
is a bare call in a `catch` block with nothing around it:

```js
this.#dispatch({ type: "error", error });
this.#cache.config.onError?.(error, this);   // ← if this throws
this.#cache.config.onSettled?.(this.state.data, error, this);
throw error;                                 // ← this line never runs
```

So if `onError` throws — a `console.error` shim that throws, a `widget.open()`
that throws, anything in your own code — **the app never sees the query's error.**
It sees yours. `await queryClient.fetchQuery(…)` rejects with the reporter's
failure, `error.status === 404` is not there, and the state says `"error"` while
the rejection says something else entirely. The UI looks right, because the
dispatch already happened, and the code that inspects the error is wrong.

The mutation side is guarded, differently:

```js
} catch (error) {
  try { await this.#mutationCache.config.onError?.(error, variables, …); }
  catch (e) { Promise.reject(e); }
  …
  this.#dispatch({ type: "error", error });
  throw error;
}
```

Two consequences, and the second is the one to design around. First, a throw from
your mutation reporter does **not** reach the app — it is converted into an
unhandled rejection, which is the same channel `openOnError` listens on, so a
broken reporter can open the panel a second time from its own error. Second,
and this is the design fact: **the mutation callback is awaited**, so the
reporter sits in the application's `mutate()` path. A slow report — a screenshot
to upload, a slow endpoint — delays `onSettled` and delays the promise your
`mutateAsync` caller is awaiting, by the report's whole round trip. Do not
`await` the send inside `onError`; open the panel and let `openOnError`'s own
delivery take its time.

```ts
mutationCache: new MutationCache({
  onError: (error, variables, _r, mutation) => {
    // Fire and forget on purpose: this callback is awaited by mutate().
    void reportMutationError(error, mutation.options.mutationKey, variables);
  },
}),
```

### Retries: three on the client, none on the server, and no 4xx exemption

`retry` defaults to **3 on the client and 0 on the server** — that is the
documented default and the delay function is in the build:

```js
function defaultRetryDelay(failureCount) {
  return Math.min(1e3 * 2 ** failureCount, 3e4);
}
```

So a failing query takes **1 s + 2 s + 4 s = 7 seconds** before your `onError`
runs and the report exists. That is the honest answer to "why did the report
arrive so late", and it is worth knowing before you go looking for a queue bug.

The retry predicate inspects the error and nothing else:

```js
const shouldRetry = retry === true ||
  typeof retry === "number" && failureCount < retry ||
  typeof retry === "function" && retry(failureCount, error);
```

There is **no built-in exemption for a 4xx.** A record that does not exist, an
unauthenticated request, a validation error — all three are retried three times
with backoff, and then filed. A bug inbox that receives a report for every
missed record is an inbox people mute, and the `retry` predicate at the top of
this page is the fix. Keep the `failureCount < 3` tail: without it a genuine
flaky network is reported on the first attempt instead of the last.

The server/client split has a consequence for the panel. On the server the retry
count is 0, and the `QueryClient` is built per request, so a query that fails
during SSR fails **on the server** — where there is no `widget`, no ring buffer
and no visitor. Those failures cannot be reported by the cache hook, because the
cache hook runs in the same process that has no panel. Put the script tag in the
root document as well, the way the router page above does it, so an error thrown
while the client bundle is still loading has a button. Where the tag goes and
what it covers is written once, under
[One script tag](https://bugbottle.dev/docs/one-script-tag/#in-a-framework-application); what is
different here is only that a data-layer failure can happen before any of your
JavaScript has run.

### Failures that reach the panel with nobody watching

Three, and they are the ones a `useQuery`-only integration misses:

- **A failed prefetch.** `prefetchQuery` goes through the same
  `query.fetch`, so `onError` fires — and `prefetchQuery` swallows the rejection
  at the client (`this.fetchQuery(options).then(noop).catch(noop)`), so nothing in
  your code ever sees it. Prefetching is how an application warms a cache for a
  route the visitor has not asked for yet, which means **reports with a query key
  nobody is on the page for.** That is not a bug in your wiring; it is the hook
  telling you the truth, and the report's `url` field is how you tell them apart.
- **A query removed mid-flight does not report.** `Query#destroy` cancels with
  `{ silent: true }`, and the `catch` above returns the pending promise for a
  silent cancellation, so a query evicted by `gcTime` or by `queryClient.clear()`
  reports nothing. Good — that is the noise you would otherwise have. But a
  `query.cancel()` you call yourself passes no options, so the error is neither
  `silent` nor `revert` and **falls through to the dispatch and to `onError`.** If
  you cancel by hand, you get a report for the cancellation.
- **A query with no observer at all.** `onError` is on the `Query`, not on the
  observer, so a fetch started by `queryClient.fetchQuery`, `ensureQueryData` or
  an `invalidateQueries` cascade reports whether or not anything is rendering the
  result. This is the feature: an error in a background refresh is exactly the
  one nobody sees.

### What to check before you ship it

Four failures, and a report from each. First, return a 500 from the endpoint for
one `queryKey` and load the page: the panel opens, and **the report arrives
about seven seconds later**, not immediately — that is the retry default, and if
you want it faster, lower `retry` in the same place. Second, and this is the one
this page is for: make the endpoint return 500 **once** and then succeed, with
good data cached and `staleTime: 0`, and trigger a refetch. You should get a
report, **no error boundary, and the list still on screen.** If you get an error
page instead, you have `throwOnError` on. Third, put a 404 on a different
`queryKey`: with the `retry` predicate at the top there is no report and no
retries; without it you get three retries and a report. Fourth, break the reporter
on purpose — make `reportQueryError` throw — then `await queryClient.fetchQuery(…)`
and confirm the rejection is *your* error and not the endpoint's. That is the trap
in "A throw in your reporter", reproduced on purpose, and it is the test that
tells you the `try` is load-bearing.

Then build it and serve the build. Every warning on this page that mentions
`NODE_ENV` disappears in production, including the one about a query function
returning `undefined`, which throws a different error in production than the
`console.error` in development suggests. Verify the production path.

## Opening it without a button

A form nobody can find is a form nobody uses, and a floating button is not
always wanted. `bugbottle/triggers` is two listeners, about 1.2 kB gzipped
together and importing nothing but the fingerprint hash:

```ts
import { onShortcut, onUncaughtError } from "bugbottle/triggers";

const offKeys = onShortcut("mod+shift+b", () => widget.open());
const offErrors = onUncaughtError((error) => {
  console.warn("uncaught", error.fingerprint);
  widget.open();
});
```

`mod` is Command on a Mac and Control everywhere else, so one string covers
both. The shortcut never fires while the reporter is typing in a field or a
`contenteditable` region, and a match is `preventDefault`ed so the browser does
not also act on it. "Typing" includes typing inside a shadow root: a keystroke
that crosses a shadow boundary is retargeted to the host on the way out, so the
check reads `event.composedPath()[0]` as well as `target`, and follows
`document.activeElement` down through every `shadowRoot.activeElement`. That
covers the panel this package ships, which lives in one. `onUncaughtError`
listens for `error` and
`unhandledrejection`, describes each one the same way, and calls you at most
once per fingerprint (message plus the first stack frame) per `dedupeMs` —
60 000 by default — which is what makes it safe to open a panel from. Pass
`ignore` to drop the ones you already know about. Both return the unsubscribe.

The ready-made panel wires both for you. The shortcut is on by default:

```ts
const widget = mountBugbottle({
  endpoint: "/api/feedback",
  shortcut: "mod+shift+b", // the default; `false` installs no listener
  openOnError: { prefill: true },
});
```

The shortcut opens the panel and closes it again — except while the caret is in
the panel's own box, where the keystroke belongs to the reporter and Escape or
the close button is the way out.

`openOnError` is off unless you ask for it: a panel that appears uninvited is a
decision about your product, not a default. Switched on, an uncaught error
opens the panel with the type set to bug and the locale's `openedByError` line
where the intro usually is — "Something went wrong on this page. Want to tell
us what you were doing?" — and `{ prefill: true }` also puts the error message
in the box, without overwriting anything the reporter has already written. They
still have to press send. Closing the panel puts the ordinary intro back.

From the script tag it is `data-shortcut` (`data-shortcut="off"` for none) and
`data-open-on-error` (any value, or `"prefill"`).

### Shake to report

On a phone there is no keyboard, and shaking the device is what people already
expect from a bug reporter. `bugbottle/shake` is that gesture in 0.7 kB
gzipped, importing nothing:

```ts
import { onShake, requestShakePermission } from "bugbottle/shake";

const off = onShake(() => widget.open());
```

A shake is three crossings of 15 m/s² with alternating direction inside one
second, measured on whichever axis moves most once gravity has been filtered
out. Alternation is what separates a shake from a drop — falling onto a desk is
one large reading in one direction — and after a shake the detector is quiet for
three seconds, so one gesture opens one panel however long the reporter keeps
shaking. `threshold` and `cooldownMs` change both; `windowMs` changes the
second. Nothing is measured while the page is hidden: the listener comes off on
`visibilitychange` and goes back on when the page returns. On a laptop it simply
never fires, which is why no media query switches it off.

**iOS needs a gesture, and only Safari has the gate.** Since iOS 13, Safari
delivers no motion events at all until `DeviceMotionEvent.requestPermission()`
has been called from inside a user gesture — a real click or tap — and granted.
`onShake` never calls it: a permission prompt nobody asked for is worse than a
feature nobody found, and the browser would refuse it outside a gesture anyway.
Put it on a button of your own:

```ts
button.addEventListener("click", async () => {
  const state = await requestShakePermission();
  // "unsupported" is every browser but Safari, where motion simply arrives.
  if (state === "denied") showTheButtonInstead();
});
```

`requestShakePermission()` resolves to `"granted"`, `"denied"` or
`"unsupported"`, and a call Safari rejects because it did not come from a
gesture is reported as `"denied"` rather than thrown. Two more facts worth
knowing: motion is a secure-context feature, so a page served over plain HTTP
gets no events whatever the permission says; and until permission is granted
`onShake` is installed and silent, which is exactly what it looks like on a
desktop.

The panel takes the detector the way it takes the annotator — a function you
hand in, so nobody pays for a gesture they never use:

```ts
import { onShake } from "bugbottle/shake";

mountBugbottle({
  endpoint: "/api/feedback",
  shake: onShake, // or { on: onShake, threshold: 12, cooldownMs: 5000 }
});
```

It is off by default, because of the permission dance above. A shake opens the
panel; it never closes it, since the gesture that would close it is the one that
shook it open. From the script tag it is `data-shake` — presence enables it,
and a number tunes the threshold (`data-shake="12"` is a lighter flick). That
build also exposes `window.bugbottle.requestShakePermission()`, which is the
only way a page with no bundler can ask iOS.

## The form (anything else)

Every adapter is a thin layer over three functions that work anywhere:

```ts
import { captureScreenshot, pickElement, buildReport, sendReport } from "bugbottle";
import { htmlToImage } from "bugbottle/html-to-image";

const screenshot = await captureScreenshot(htmlToImage); // PNG data URL
const element = await pickElement();                     // null if they pressed Escape
const report = buildReport({
  type: "bug",
  message,
  screenshotDataUrl: screenshot,
  elements: element ? [element] : [],
});
const { id } = await sendReport("/api/feedback", report);
```

`sendReport` resolves on a 2xx, throws `SendFailedError` (with `status` and
the parsed body) on anything else, gives up with `SendTimeoutError` after
15 seconds (`timeoutMs`), and lets network errors through untouched.
The deadline and caller cancellation also apply while reading the response body.
Empty and non-JSON successful responses return `body: null`. A client timeout
cannot tell you whether the receiver already stored the report; retrying may
create a duplicate.
`captureScreenshot` estimates from the capture area whether a full-scale render
would be larger than a server would accept, and starts at half scale when it
would — rendering is expensive, so a page that was never going to fit should
not be rendered twice. It still retries at half scale if the estimate was
wrong, and throws `ScreenshotTooLargeError` if that is too big as well. Treat
either as "send without the picture". Captures never overlap: a second call
waits until the first has put the page back, then masks the page as it is by
then, and a render that has not answered in 30 seconds fails with the page
restored. Pass `pixelRatio` to skip the estimate
and force a scale, `bytesPerPixelEstimate` to tune it for pages that compress
unusually well or badly, and `onCapture` to see what each capture cost:

```ts
await captureScreenshot(htmlToImage, {
  onCapture: ({ pixelRatio, length, attempts, ms }) => {
    console.info(`screenshot: ${length} chars at ${pixelRatio}x, ${attempts} render(s), ${ms}ms`);
  },
});
```

## When the network is down

The report that matters most is the one written while the application was
broken — and that is exactly the one a failed `fetch` throws away.
`bugbottle/queue` keeps it instead:

```ts
import { createQueue } from "bugbottle/queue";
import { useBugReport } from "bugbottle/react";

const queue = createQueue({ endpoint: "/api/feedback" });
const form = useBugReport({ endpoint: "/api/feedback", queue });
```

A send that fails is written to `localStorage`, and the reporter is told the
truth in their own language: "Saved — it will be sent when you are back
online". `form.status.kind` is `"queued"` rather than `"error"`, and
`statusMessage` is the `queued` string of the locale. `mountBugbottle` takes
the same `queue` option and shows its ordinary thank-you panel with that line.

When `beforeSend` returns a changed report, that final payload is what the
framework adapters and panel queue and persist. Retries send the stored payload
without running `beforeSend` again. A cancelled report is neither sent nor queued;
if the hook throws or times out, the form shows an error and queues nothing.

The queue drains when it is created, when the browser fires `online`, and when
the tab becomes visible again. A failed attempt backs off exponentially, from
one second to five minutes. HTTP 429, 5xx and network errors keep the report;
an initial submission receiving 429 is also queued when a queue is configured.
Other 4xx responses, including 400, 401 and 403, are permanent rejections:
initial submissions show an error without queueing, and queued reports are dropped.
On failed queued deliveries, `Retry-After` accepts non-negative integer seconds
or an HTTP date (IMF-fixdate, RFC 850 or asctime), bounded to one second through
five minutes. Missing or malformed values use the exponential backoff instead.
`timeoutMs` (30 seconds by default) bounds signing and fetching together in one
delivery attempt. A signer that never settles also expires; its late completion
is ignored and cannot send a request. Set `timeoutMs: 0` to disable the deadline.
For example, a request that is written and then never answered is the dropped mobile
connection, and it is the report the queue exists to save, so the attempt is
given up on, released and retried on the backoff rather than waited for.

```ts
const queue = createQueue({
  endpoint: "/api/feedback",
  storageKey: "bugbottle:queue", // where in localStorage
  maxEntries: 5,                 // the oldest is evicted first
  maxAgeMs: 7 * 24 * 60 * 60 * 1000,
  timeoutMs: 30_000,            // one attempt, then it is released and retried
  adoptUnaddressed: false,      // reports from 1.2.0 and earlier, see below
  headers: { Authorization: `Bearer ${token}` },
  sign: createSigner({ key: SIGN_KEY }), // for a signed endpoint; see below
});

queue.size();          // how many are waiting
await queue.flush();   // resolves with how many are still waiting
queue.clear();         // throw them away
queue.destroy();       // remove the listeners; the reports stay in storage
```

Each stored report carries the `endpoint` it was queued for, so queues that share
a `storageKey` or a `storage` only deliver their own. `size()`, `clear()`,
`maxEntries`, `maxAgeMs` and the picture dropped when the quota runs out apply to
that endpoint alone. The address is resolved against `document.baseURI` when the
queue is made, and the whole of it counts, query included. If you move the
endpoint, a report still queued for the old address waits for a queue with that
address and is dropped after `maxAgeMs` or seven days, whichever is longer. Keep
a second `createQueue` on the old address for a week if you need those reports.

A report queued by 1.2.0 or earlier has no `endpoint`, and nothing in it says which
receiver it was meant for. The queue does not guess: it leaves the report in
storage, sends it to nobody and writes one warning to the console. `size()`,
`clear()` and `maxEntries` leave it alone as well, and it is dropped at the same age
as a report for another address: `maxAgeMs` or seven days, whichever is longer. A
page that has to empty the browser before then, on sign-out say, removes the
storage key itself. If everything that has used this
storage sent to one endpoint, the reports can only be for that one, and you can
have them delivered:

```ts
const queue = createQueue({ endpoint: "/api/feedback", adoptUnaddressed: true });
```

Set it on one queue only, and take it out again a week or so after your last
visitors have moved on from 1.2.0. With the script tag it is `data-queue="adopt"`.
In 1.2.1, whichever queue opened the storage first delivered these reports.

### When the quota runs out

`localStorage` is a few megabytes for the whole origin, shared with whatever
else the application keeps there, and a screenshot as a data URL is a megabyte
or two on its own. A write is refused sooner than anyone expects — and until
0.13 a refused write meant the report reached storage nowhere and was gone on
the next reload, which is exactly what an outage ends in.

It costs the picture instead. When the storage refuses a write, the queue
writes the same reports again without their screenshots or screenshot regions
and leaves a line on each one it took a picture from:

```jsonc
"notes": ["Screenshot dropped: it did not fit in the offline queue."]
```

`notes` is part of the payload. The server validates it like every other field
— at most five notes, 200 characters each, `normaliseNotes` — and `toMarkdown`
prints them above the evidence, so whoever reads the report can tell "no
screenshot was taken" from "a screenshot was taken and would not fit". It is
written by the library about the report, never by the reporter.

Reports for another address, or without one, keep their pictures, so they can take
up the room until they are delivered or too old.

Nothing is dropped on a guess: a picture that fits is kept whole. Only when the
second write is refused as well does the queue go memory-only for the life of
the page. If `localStorage` is unavailable from the start, as in Safari's
private mode, it starts there rather than refusing to work — and either way,
what is already stored is still read and still delivered.

### Somewhere else to keep them

`storage` replaces `localStorage` with anything that can read the queue and
change it. One other implementation ships, in its own entry point:

```ts
import { createQueue } from "bugbottle/queue";
import { createIdbStorage } from "bugbottle/queue-idb";

const queue = createQueue({
  endpoint: "/api/feedback",
  storage: createIdbStorage(), // databaseName, storeName, storageKey
});
```

IndexedDB has room for the pictures — a share of the free disk rather than five
megabytes for everything on the origin — so a 2 MB report is queued whole. Its
read-write transactions are ordered per database and across tabs, so the claim
below is decided by the database rather than by whichever tab wrote last. What
it costs is timing: every step is asynchronous, so a report queued in the last
milliseconds before the tab is closed may not reach the disk, where
`localStorage` always does. Which of the two matters more depends on whether
your reports carry pictures.

Different `storeName` values can share one `databaseName`: each store keeps its
own queue, even with the same `storageKey`. A missing store is added by upgrading
the current database version, preserving existing stores and reports. Connections
managed by `createIdbStorage` close for that upgrade and reopen on their next write.
Other code sharing the database must also close its connections on `versionchange`;
a blocked upgrade rejects the storage operation.

When another tab loads a page that wants a newer version of the database, the
browser asks this connection to stand aside. It does: the connection is closed
and the next write opens a fresh one. A page that holds on instead blocks the
other tab's upgrade for as long as it stays open, and a page that closes
without reopening throws on every transaction afterwards and is memory-only for
good.

It is a separate entry point because the default must not pay for it:
`bugbottle/queue` is about 2.2 kB and this is another 0.6 kB, only for those
who ask for it. A browser with no IndexedDB at all makes the queue memory-only,
and the reports are still sent.

Your own storage is one function:

```ts
import type { QueueStorage } from "bugbottle/queue";

const storage: QueueStorage = {
  update: (change) => writeBack(change(readTheArray())), // throws when refused
};
```

`update` reads, applies `change` and writes the result back as one step, so a
storage that can be atomic gets to be, and it answers with what is now stored.
It may return a promise. A refused write throws, or rejects, and that is what
starts the fallback above.

There is deliberately no plain `read` beside it: anything read outside a
read-modify-write is stale the moment another tab commits, so every path
through the queue — the flush on load included — goes through `update`, even
the ones that only want to look.

### Two tabs, one queue

`localStorage` belongs to the origin, not the tab, and it cannot be changed
atomically. The queue takes that seriously: each report is given a random id
when it is queued, and every write re-reads the stored array and merges by id
rather than replacing it. Before a report is delivered it is claimed — a
timestamp written into storage that asks the other tabs to leave it alone for
30 seconds — and a successful delivery removes it by id from a freshly read
array. So a second tab does not lose your reports, deliver them again, or put
back one you have just sent.

The honest limit: this is a lease, not a lock. Two tabs that read, decide and
write within the same few milliseconds can both claim one report and post it
twice. The window is the length of one read-modify-write, the failure is a
duplicate rather than a loss, and `fingerprint(report)` is there if duplicates
matter to your storage. A tab closed mid-delivery leaves its claim behind, and
an open queue schedules a wake-up for the earliest remaining claim expiry
(30 seconds after it was claimed), without needing an online, visibility or
manual flush event. Unclaimed reports continue sending while it waits;
`clear()` and `destroy()` cancel the wake-up. Browser timer throttling can
delay recovery. This does not strengthen the lease into exactly-once delivery.
`createIdbStorage()` closes
that window: reading the queue and writing the claim happen inside one
IndexedDB transaction, and the browser orders those across tabs.

`npm run build && npm run smoke:queue-idb` exercises this in real Chrome on
localhost using the existing `puppeteer-core` harness. It checks that a report
and its PNG survive closing and reopening a page, that two pages enqueue
without losing reports, and that concurrent successful flushes deliver each
report once. Each run uses a unique database and cleans up its pages, database
and server even on failure. CI runs it in the browser job with a two-minute
step timeout; failures print the phase, delivered messages and browser errors.

Without a queue, a send can still survive the page closing under it:

```ts
await sendReport("/api/feedback", report, { keepalive: true });
```

`keepalive` is passed to `fetch` only when the serialised body is under 60 kB,
counted in the bytes it goes out in rather than in characters — a report written
in Chinese or full of emoji is three times longer on the wire than its `length`
says. The browser caps every keepalive body a page has in flight at 64 KiB
together, and a larger one makes `fetch` reject rather than send — so this is for
a report going out during unload, not for one with a screenshot attached. For
anything larger, the queue is the answer.

Below the two integrations, `SendOptions` has the seam they are built on:
`onError(report, error)` runs after a failed send, before the error reaches
you, and is awaited for up to **1 second from the failure**. This cleanup
budget is separate from `timeoutMs` and still applies after a delivery timeout
or caller cancellation. Return an asynchronous persistence promise to wait for
that write within the budget. Slow work is not cancelled and may finish later;
once the budget expires, persistence is not guaranteed when the caller receives
the original delivery error. Observer throws and rejections, including late
rejections, are swallowed and never replace that error.

`createQueue().enqueue()` returns immediately, so the example below schedules
its write without waiting for asynchronous storage. An observer can only be
awaited for persistence when it returns a promise for that operation.

```ts
await sendReport("/api/feedback", report, {
  onError: (failed) => queue.enqueue(failed),
});
```

## The ready-made panel

If you would rather not build a form, `bugbottle/ui` mounts a floating button
and a small dialog in a shadow root, so your CSS and its CSS never meet:

```ts
import { initConsoleBuffer } from "bugbottle";
import { mountBugbottle } from "bugbottle/ui";
import { htmlToImage } from "bugbottle/html-to-image"; // optional
import { da } from "bugbottle/locales";

initConsoleBuffer();

const widget = mountBugbottle({
  endpoint: "/api/feedback",
  screenshot: htmlToImage,
  locale: da,
  brand: { name: "Mahope", logo: "/logo.svg" },
  theme: { primary: "#e11d48", radius: "8px", position: "bottom-left" },
  extra: { appVersion: "1.4.2" },
});

// widget.open(), widget.close(), widget.setLocale(en), widget.destroy()
// widget.open({ message }) seeds the text box, for a hook that caught the error
```

It offers the three report types, a message, the screenshot checkbox (only
when a renderer is given), the element picker, and a thank-you state. Pass
`trigger: "#my-feedback-button"` to use your own button instead of the
floating one, or `trigger: false` and call `open()` yourself. About 13.0 kB
gzipped, no framework.

`open({ message })` is for the caller that already knows why it is opening: a
framework's error hook, a failed route change, a 500 page. It fills the box
with that text — clipped to `MAX_MESSAGE_LENGTH`, which is what the server
keeps anyway, and never over a draft somebody is already writing — so the
reporter is answering the error in front of them rather than being asked to
retype it. It is a plain method, not a mount option, so the script tag reaches
it too: `window.bugbottle.open({ message })`.

`contact: true` adds one more field, under the message: how to reach the
reporter. It is off by default, because asking for an address is a promise to
answer and that promise is yours to make. `contact: "required"` refuses to
send without it, through the same inline error an empty message gets. The
field is an ordinary text input with `inputmode="email"`, for the keyboard it
brings up on a phone; the type is deliberately not `email`, because that plus
`required` would mark a phone number invalid and a screen reader would announce
it as an error. Nothing validates what is typed — "call me on 12345678" is a
perfectly good answer, and it arrives as `contact` on the report either way. It is
personal data once it is on: see [Please read this part](#please-read-this-part).

While a picture is being taken the panel says "Taking the picture…". Pressing
Send in the middle of it does not leave the picture behind: the button says the
same, and the report goes as soon as the picture is there. After five seconds
it goes without it. Whenever a picture that was asked for could not be had, the
confirmation says that the report went without one, and `onError` is called
with the reason. The text box stays open during the wait, and what it holds
when the report leaves is what is sent.

A send that fails on a device that is offline, with no
[queue](#when-the-network-is-down) to keep the report, says that the reporter is
offline and that the text is still there, and the draft, picture included, stays
in the panel. The three lines are `capturing`, `withoutScreenshot` and
`offline` in the locale's `ui`, so `texts` overrides them. They are optional in
a locale of your own, which falls back to English for any it lacks.

"Edit picture" over the attached screenshot is the one thing the panel does
not carry by itself: hand in `createAnnotator` and you get the button, leave
it out and the canvas editor is not in your bundle at all. See
[Marking the picture](#marking-the-picture).

| Option | Effect |
|---|---|
| `endpoint` | Where the report is POSTed. **Required**. |
| `screenshot` | A `ScreenshotRenderer`. Without it the screenshot row is not rendered. |
| `annotate` | `createAnnotator` from `bugbottle/annotate` renders "Edit picture"; omitted or `false`, nothing leads to an editor and none of it is bundled. |
| `contact` | `true` adds an optional field asking how to reach the reporter; `"required"` refuses to send without it. Off by default. What they type travels as `contact` on the report. |
| `elementPicker` | `false` leaves the picker out. Default true. With `region` the row's Element mode stands in for the picker, so its own button is not rendered even when this is true, and `false` leaves the Element mode out of the row. |
| `picker` | What the picker's button starts. Default `pickElement`; `pickElementWithKeyboard` from `bugbottle/keyboard-picker` also works from the keyboard. With `region`, set it there instead: `{ on: captureRegion, picker }`. See [From the keyboard](#from-the-keyboard). |
| `region` | `captureRegion` from `bugbottle/region` replaces the screenshot box with one row, None / Whole page / Area / Element, and the separate element picker with its Element mode; `{ on: captureRegion, annotate: true }` outlines the choice on the whole page instead of cutting it out. Omitted or `false`, none of it is rendered or bundled. Needs `screenshot`. See [Choosing what the picture shows](#choosing-what-the-picture-shows). |
| `locale`, `texts`, `messages` | The language, and per-string overrides of it. |
| `theme`, `brand` | Colours, radius, position; the name and logo in the header. |
| `types`, `initialType` | Which report types to offer, and which starts selected. |
| `consoleFor`, `screenshotFor` | Per type: attach the console, tick the screenshot box. Both default to bugs only. |
| `mask` | What to hide in the screenshot; `false` photographs the page as it is. See [Masking](#masking). |
| `trigger` | `false` for no floating button, or an element or selector to use your own. |
| `shortcut` | The combination that opens the panel. Default `mod+shift+b`; `false` installs no listener. |
| `shake` | Open the panel when the phone is shaken. Off by default; hand in `onShake` from `bugbottle/shake`, or `{ on: onShake, threshold, cooldownMs }`. See [Shake to report](https://bugbottle.dev/docs/opening-it-without-a-button/#shake-to-report). |
| `network` | Record the failed and slow requests while the panel is mounted. Off by default; hand in `initNetwork` from `bugbottle/network`, or `{ on: initNetwork, all, slowMs, maxEntries, ignore, beforeRequest }`. The panel's `endpoint` is passed on unless you name one. The same switch as `data-network`. See [What the network did](#what-the-network-did). |
| `perf` | Record the Web Vitals and the storage snapshot while the panel is mounted. Off by default; hand in `initPerf` from `bugbottle/perf`, or `{ on: initPerf, vitals, storage, allowValues, maxKeys }`. The same switch as `data-perf`. See [Performance and storage](#performance-and-storage). |
| `openOnError` | Open the panel on an uncaught error; `{ prefill: true }` also fills the box. |
| `queue`, `scrub`, `sign`, `beforeSend` | The same seams the plain functions take. |
| `extra`, `headers`, `credentials`, `timeoutMs`, `fetch`, `parseError` | Passed through to `buildReport` and `sendReport`. `extra` may also be a function, called once per report when Send is pressed, for a value that changes while the panel is mounted. |
| `container`, `onSent`, `onError` | Where to mount, and what to do afterwards. `onSent(id, report)` receives the id the server answered with and the report as it was sent. |
| `formatReportId` | How the confirmation writes the id the server answered with, e.g. `(id) => id.slice(0, 8)` when your own lists show a uuid shortened. Default: the id as it came. `onSent` still receives the full id, and a formatter that throws shows the full id rather than failing the send. |

**Accessibility.** The panel is meant to be switched on without an
accessibility regression, so it behaves like a dialog rather than a floating
div. While it is open, focus is trapped inside the shadow root — Tab wraps at
both ends — and Escape closes it; closing puts focus back on whatever opened
it, the floating trigger or your own control. The report types are a
`radiogroup` the arrow keys walk through, one stop in the tab order, and so
are the drawing tools. Every
control has a name: the trigger, the close button, the group of types, the
screenshot note (as `aria-describedby` on the checkbox), each remove
button, which is named after the element it removes rather than being one of
several buttons called "Remove", and every control of the picture editor —
whose canvas carries a name that also says which keys work on it, since
nothing on screen mentions them. Closing the editor puts focus back on the
button that opened it. A polite live region announces status
messages, and announces the element picker starting and stopping, with the way
out — that mode hides the panel and changes the pointer, neither of which a
screen reader reports. Targets are at least 24x24, and 44 pixels high on a touch
device, where the fields are also set in 16px so that iOS does not zoom the page
in when one gets focus. Focus rings are visible in
both colour schemes, the dark scheme lightens the accent and the error red so
they hold their contrast. A reporter who asks for
`prefers-reduced-motion: reduce` gets every state change at once rather than
over time: the panel still opens, the picture still attaches and the status is
still announced, none of it travels there, and a smooth scroll is switched off
along with the transitions. axe-core
reports no violations on the panel open in either scheme, closed, with the
picture editor open in either scheme, with the contact field on in either
scheme, with reduced motion asked for, or on a phone, where the size of the
fields and controls is measured as well. The reduced-motion state is read for movement
as well, because axe has no rule for it: no element in the shadow root may have
a transition or a running animation longer than zero seconds. Windows High Contrast is audited too — the panel and the picture editor
again under `forced-colors: active`, and then photographed, because axe reads a
stylesheet the browser has already overridden: the picture proves the trigger
still has an edge, the selected type still differs from the two beside it, its
label still reads as a word and the focus ring still shows. Run the
audit yourself with `npm run build && npm run a11y` (Chrome and
  `puppeteer-core` required). All of the announced text comes from the locale,
  so it is announced in the reporter's language.

### Under a Content-Security-Policy

The panel and the area overlay work under `style-src 'self'`, with no
`'unsafe-inline'`, no hash and no nonce: their stylesheets are constructed in
script and adopted by the shadow root, which a policy does not count as inline
style. What your policy has to allow is this:

| Directive | Needs | When |
|---|---|---|
| `connect-src` | The origin of your `endpoint` | Always. `'self'` covers a route on the same site |
| `img-src` | `data:` | With screenshots. The picture is rendered through, and previewed as, a `data:` URL. `blob:` is not needed |
| `img-src` | The origin of your `brand.logo` | When the logo is an image on another host |
| `script-src` | `https://cdn.jsdelivr.net` | Only for the script tag loaded from there; a copy on your own host is `'self'` |

```
Content-Security-Policy: default-src 'self'; script-src 'self';
  style-src 'self'; connect-src 'self'; img-src 'self' data:
```

Without `data:` in `img-src` a screenshot fails the way any other failed
picture does: the panel says so and the report is sent without it.
`html-to-image` also fetches the images and web fonts on the page to put them
in the picture, so one served from another host needs that host in
`connect-src` too, or it is missing from the picture.

Two cases fall back to a `<style>` element, which a strict policy refuses and
which leaves the panel unstyled there unless `style-src` has
`'unsafe-inline'`: a browser without constructable stylesheets (Safari before
16.4, Firefox before 101), and a `container` that lives in another document,
such as a same-origin iframe. An inline SVG given as `brand.logo` is your own
markup, so a `style` attribute in it is refused like any other; use
presentation attributes such as `fill`.

## WordPress

A WordPress site gets both halves from one activation. The plugin
[github.com/mahope/bugbottle-wordpress](https://github.com/mahope/bugbottle-wordpress)
mounts this panel, adds the route that receives it, and stores what arrives as a
private `bugbottle_report` post type with an admin list, a detail screen and an
optional email through whatever SMTP plugin the site already has. There is no
route to write, no script tag to add, and no build step: the plugin is PHP and
two JavaScript files. It is the only route in this documentation where the
receiving end is not yours to write.

It requires WordPress 6.4 or later and PHP 8.1, and is tested to WordPress 7.1.
The bundled panel is this package's `dist/bugbottle.js`, unmodified, from the
library version the plugin was released with. Plugin 1.0.0 carries bugbottle
1.0.0, whose build is 66 500 bytes, 24.6 kB gzipped; the current one, under "Two
builds", is larger. The screenshot renderer is a second file of about 15 kB (6 kB over
the wire) and is loaded only while the Screenshots setting is on, because the
panel build deliberately carries no renderer.

### Installing it

**It is not in the WordPress plugin directory yet**, so "Add New → search for
Bugbottle" finds nothing. Checked 27 September 2026:
`api.wordpress.org/plugins/info/1.0/bugbottle.json` answers
`{"error":"Plugin not found."}`, and `wordpress.org/plugins/bugbottle/` redirects
to the search page. The plugin's own readme still leads with the directory, so
this section is where the correction lives. Download the zip from
[the latest release](https://github.com/mahope/bugbottle-wordpress/releases/latest)
(v1.0.0, which bundles the library at 1.0.0) and install it with **Plugins → Add
New → Upload Plugin**. Updating replaces the plugin directory; reports and
settings live in the database and survive it.

Then open **Bug reports → Settings**. At a minimum set a recipient under **Email
recipient**, or the reports only ever exist in wp-admin.

### The settings are the mount options

Every setting on that screen is one option from "The panel", and the defaults
are the ones in this table. It is the shortest mapping in this documentation,
because there is nothing between the two: the plugin builds one JSON object from
the settings and calls `window.bugbottle.mount(options)` with it.

| Setting | What it becomes | Default |
|---|---|---|
| Enabled | Whether the panel is printed at all. Nothing in the settings is read on a site that has it off. | on |
| Language | `locale`. `auto` is the site's own language, `da_DK` rewritten to the `da-DK` the library resolves. | `auto` |
| Primary colour, Position | `theme.primary` and `theme.position`. | `#2563eb`, `bottom-right` |
| Brand name, Logo URL | `brand.name` and `brand.logo`. Empty keys are left out of the object rather than sent as empty strings. | empty |
| Trigger selector | `trigger` — a CSS selector for your own button. Empty keeps the floating one. | none |
| Keyboard shortcut | `shortcut`. An empty field is *no shortcut*, not the default, and `false` is how the library is told so. | `mod+shift+b` |
| Open the panel on an uncaught error | `openOnError`. | off |
| Contact field | `contact`, in three states: off, optional, and required — `false`, `true` and `"required"`. Personal data you asked for, so it is off. | off |
| Scrub | `scrub`, handed in as this library's own `scrubReport`. | on |
| Offline queue | `queue`, handed in as `createQueue` with the endpoint and headers, and the signer when you have a key. | on |
| Network log | `network`, handed in as `initNetwork`. Your own endpoint is passed to it so the panel does not log its own POST. | on |
| Breadcrumbs | `breadcrumbs`, handed in as `initBreadcrumbs`. | on |
| Timings and storage snapshot | `perf`, handed in as `initPerf`. Both halves are simplifications and the library says which. | off |
| Shake to report | `shake`, handed in as `onShake`. On iOS nothing arrives until your own button calls `requestShakePermission()`, and the plugin never puts that prompt up for you. | off |
| Screenshots | `screenshot`, handed in from the second script, and what puts the picture editor under the preview. | off |
| Signing key(s) | `signKey` → `createSigner`. Only the first key is sent to the browser. | empty |
| Only for logged-in users, Accept reports from visitors who are not logged in | Whether the panel is printed for a visitor with no session. Both false is the default, and it is the safe one: a visitor who gets no panel cannot send an anonymous screenshot nobody can be asked about later. | both off |
| Email recipient, Email on submit | `wp_mail` with the report as Markdown and a link into wp-admin. | off |

**No `data-*` attributes are read.** If you have read "One script tag", this is
the part that differs: the plugin assembles one config object and calls
`mount()` explicitly, because the settings carry nested theme and brand shapes
that would have to be squeezed through attributes and parsed straight back out
again. The `data-*` attributes appear in one place only, and they are the ones
you put on your own markup — see the screenshots below.

### The route

`POST /wp-json/bugbottle/v1/report` takes the ordinary JSON body, so your own
form can post to it with the panel switched off. Anonymous reports are rate
limited to ten an hour per IP address. With a signing key set, the route
requires the library's `X-Bugbottle-Signature` header, verified over the raw body
within five minutes of the server clock in either direction, in constant time,
and refused if that digest has already been accepted inside the window — missing,
malformed, wrong, expired and replayed all answer `401` alike. One key per line
is how a key is rotated: add the new one, wait for cached pages carrying the old
one to expire, then remove the old one.

A key that is sent to a browser is public. Signing raises the cost of posting
junk from a script that never read your page; it is spam deterrence beside the
rate limit, not authentication.

### Screenshots

Off until you turn it on, and with it off the renderer is not loaded at all, so
no report can carry a picture — that is a complete answer rather than a
half-measure. When it is on:

- Files are written under `wp-content/uploads/bugbottle/` with a random name,
  never registered as attachments, and the directory ships with an `.htaccess`
  deny rule. **That rule only works on Apache.** On nginx, add it yourself:
  `location ~* /wp-content/uploads/bugbottle/ { deny all; }`
- They are served back only through `GET /wp-json/bugbottle/v1/screenshot/<id>`,
  which requires `manage_options`. The `<id>` is the report, and the file name
  is looked up from that row rather than taken from the request, so an id cannot
  be used to walk the directory.
- What was typed into a field, textarea or `contenteditable` region is replaced
  with bullets for the length of one render and put straight back. Anything else
  that must stay out of the picture is marked in your own templates:

  ```php
  <?php // A template with something in it that must not be photographed. ?>
  <div data-bugbottle-mask><?php echo $customer_name; ?></div>
  <div data-bugbottle-block><?php echo $order_summary; ?></div>
  ```

  `data-bugbottle-mask` bullets the text, `data-bugbottle-block` covers the
  region outright. Nothing else is hidden.
- The reporter can mark the picture before sending it — a rectangle, an arrow,
  and a blur that reads the region back out of the canvas, so the original
  pixels leave with it.

Deleting a report deletes the row and deliberately leaves the file on disk: an
accidental delete is recoverable, and a directory nobody can reach over HTTP is
a smaller problem than an unrecoverable one. Clear the directory yourself when
you mean it.

Before you turn it on, read [A privacy checklist](https://bugbottle.dev/docs/privacy-checklist/) —
the four questions to answer first, and the two places a screenshot is most
likely to carry somebody else's name, an order or a half-written message.

### What arrives, and what is deliberately dropped

A session replay — the rrweb recording of the seconds before the report — is
stored without it and never refused for carrying one. Post meta is the wrong
place for a megabyte of nested JSON, and nothing in wp-admin can play a replay
back, so keeping it would be storage nobody can use.

The `notes` lines the library writes about a report itself are kept and shown
above the evidence, so a reader who sees no picture is told why before they go
looking for one. Today there is one: a report the browser had to keep while it
was offline, and could not keep in full, is stored without its picture and says
so.

### Hooks

Two filters and one action, which is the whole extension surface:

```php
// Hide the panel on the front end of a page type nobody reports from.
add_filter( 'bugbottle_show_panel', function ( bool $show ): bool {
  return $show && ! is_checkout();
} );

// Add to the configuration handed to mount().
add_filter( 'bugbottle_panel_config', function ( array $config ): array {
  $config['extra'] = [ 'plan' => current_user_can( 'manage_options' ) ? 'admin' : 'free' ];
  return $config;
} );

// Fires after a report is stored, with the post id and the report.
add_action( 'bugbottle_report_stored', function ( int $id, array $report ): void {
  error_log( sprintf( 'bugbottle report %d: %s', $id, $report['type'] ) );
}, 10, 2 );
```

`bugbottle_panel_config` is filtered after the plugin has built the object and
before it is JSON-encoded, so anything you add there reaches the browser without
a line of escaping.

## Hono

Every other page on this list is about a browser. A Hono app is not, and that
is what makes it the one framework where both halves of bugbottle meet in the
same process: a Worker can **receive** a report with `handleReport` and file
**its own** crash with `buildReport` and `sendReport` — no DOM, no panel, no SDK.

The second half is possible because the core is not browser-only underneath:
`collectContext()` answers `{ url: "", viewport: "", userAgent: "" }` when there
is no `window`, and `initConsoleBuffer` patches `console.error` and
`console.warn` unconditionally, skipping only the `window` listeners
(`src/capture.ts`, `src/console-buffer.ts`). A report from a Worker is a real
report with an empty `context` and a real console ring buffer behind it.

Every claim below was read out of `hono@4.13.9`'s published build, not out of
hono.dev.

### Receiving a report

`handleReport` takes a `Request` and answers a `Response`, and `c.req.raw` is
the `Request` Hono already read, so the route is one line:

```ts
import { Hono } from "hono";
import { handleReport } from "bugbottle/server";
import { fileStore } from "bugbottle/server";
import { slackSink } from "bugbottle/server";

const app = new Hono();
const store = fileStore({ dir: "./reports", maxReports: 2000 }).store;

app.post("/api/feedback", (c) =>
  handleReport(c.req.raw, {
    // Header or signature — the first thing a public endpoint needs.
    authorize: (req) => req.headers.get("x-bugbottle-key") === REPORT_KEY,
    store,
    sinks: [slackSink({ webhookUrl: SLACK_WEBHOOK })],
    rateLimit: { limit: 20, windowMs: 60_000 },
  }),
);

export default app;
```

`fileStore` is the one option here that does not travel: it is the only module
under `src/server/` that reaches for `node:fs`. On Workers, Bun and Deno,
replace it with a function — `store` is `(report, screenshot) => ({ id })`, so
a KV write or a row in D1 is three lines. Everything else in the options
(`rateLimit`, `dedupe`, `signature`, `scrub`, `screenshot`, `onDecision`) is
plain JavaScript against the `Request`, and a Worker has all of it.

### Filing its own crash

```ts
import { buildReport, sendReport, initConsoleBuffer } from "bugbottle";

initConsoleBuffer();

app.onError(async (err, c) => {
  // Keep the console. See below: onError replaces the only console.error(err).
  console.error(err);

  const report = buildReport({
    type: "bug",
    message: `${err.name}: ${err.message}`,
    extra: { path: c.req.path, method: c.req.method, stack: err.stack },
  });
  await sendReport(env.FEEDBACK_URL, report, { timeoutMs: 2000 }).catch(() => {});

  return c.text("Internal Server Error", 500);
});

export default app;
```

There is no `"error"` report type — `REPORT_TYPES` is `bug`, `idea`, `other` —
so a server-side crash is a `bug` with the stack in `extra`, and `type` is what
the triage column and the sink colour are built from. `sendReport` is one
`fetch` with a timeout, and the `.catch` matters: a reporter that can take the
app down with it is worse than no reporter, so the report is the last thing
that happens and it is allowed to fail silently.

**Do not point `FEEDBACK_URL` at a route on the same app.** The reporter runs
inside `onError`; a failure *there* is another error, and the second report
fails the same way. A separate host, or a route that cannot throw.

### A route that forgets to return is a 404, not a 500

This is the finding on this page, and it is not in Hono's documentation. Look
at what a single matched handler does with its return value:

```js
// src/hono-base.ts
return res instanceof Promise ? res.then(
  (resolved) => resolved || (c.finalized ? c.res : this.#notFoundHandler(c))
).catch((err) => this.#handleError(err, c)) : res ?? this.#notFoundHandler(c);
```

A handler that returns `undefined`, and did not finalise the context, gets
`#notFoundHandler` — a `c.text("404 Not Found", 404)`. So this:

```ts
app.get("/api/orders", async (c) => {
  const orders = await db.orders(c.req.query("id")); // no `return`
});
```

answers **404 with an empty body** in production. No throw, no `console.error`,
no `onError`, no report. It is the one failure mode on this page that leaves
nothing to report *and* nothing to notice: the route is registered, the router
matched it, and Hono's own answer is a 404, which looks exactly like a wrong
URL. A reporter cannot help here, so the check that catches it is a test, and
it belongs in the list at the bottom of this page.

### "Context is not finalized" is Hono's own error, and it is worth a report

The same `catch` covers the composed path, and there Hono manufactures the
error itself:

```js
const context = await composed(c);
if (!context.finalized) {
  throw new Error(
    "Context is not finalized. Did you forget to return a Response object or `await next()`?"
  );
}
```

Middleware that forgets `await next()`, or a handler that returns nothing after
`next()` has already finalised the response, produces an `Error` — so it *does*
reach `onError` and it *does* deserve a report. The string exists only in the
build; searching Hono's docs for it finds nothing, which is why it shows up in
production as a 500 nobody can place.

### `throw "not an Error"` skips `onError` entirely

```js
#handleError(err, c) {
  if (err instanceof Error) {
    return this.errorHandler(err, c);
  }
  throw err;
}
```

Everything that is not an `Error` instance is **re-thrown out of the app**. A
`throw "database down"` from a route, a rejected promise carrying a string, a
library rejecting with `{ code: 500 }` — none of them reach `app.onError`, so a
reporter wired there sees nothing, and what the platform reports is an
unhandled rejection instead of your 500. There is no option that changes this;
the fix is a `try`/`catch` at the throw site, or a process-level handler
(`unhandledRejection` on Node and Bun) for the ones you cannot reach.

### A thrown `HTTPException` never reaches the console

The default handler checks the error before it logs it:

```js
var errorHandler = (err, c) => {
  if ("getResponse" in err) {
    const res = err.getResponse();
    return c.newResponse(res.body, res);
  }
  console.error(err);
  return c.text("Internal Server Error", 500);
};
```

`HTTPException` — the class Hono gives you for a deliberate 401, 403 or 404 —
carries `getResponse()`, so it is returned verbatim and `console.error` never
runs. That is correct behaviour, and it has one consequence for a reporter: if
your `onError` reports everything it is handed, **every 404 you throw becomes a
filed bug**. Skip the exception:

```ts
import { HTTPException } from "hono/http-exception";

app.onError(async (err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  // …report
});
```

### `onError` replaces the console line

`onError` assigns over the module-level default, and the default is the only
place in the framework that logs:

```js
onError = (handler) => {
  this.errorHandler = handler;
  return this;
};
```

So an `onError` without a `console.error(err)` of its own leaves a Worker with
no error output anywhere — not in `wrangler tail`, not in the platform log.
This is the fourth framework in a row where the documented handler *replaces*
the console line rather than adding to it (Vue's `errorHandler`, Nuxt's
`app:error`, React's `onCaughtError`, now Hono's `onError`), and the snippet
above keeps the line for the same reason each of the other pages does.

### Which export each runtime needs

`Hono` is a `fetch` handler itself — `fetch = (request, ...rest) => …` is a
property on the class — so on every Fetch-API platform the app *is* the
export. This is where people get stuck, because the adapter packages are named
after runtimes and most of them do not contain a server:

| Runtime | What to export | From |
|---|---|---|
| Cloudflare Workers, Deno, any Fetch API | `export default app` | — |
| Cloudflare Pages | `export default app` | — |
| Bun | `serve({ fetch: app.fetch, ...getBunServer(c) })` | `hono/bun` |
| Vercel, AWS Lambda | `export const GET = handle(app)` | `hono/vercel`, `hono/aws-lambda` |
| Node | `serve(app)` | `@hono/node-server` |

`hono/cloudflare-workers` and `hono/deno` export `getConnInfo`, `serveStatic`,
`upgradeWebSocket` and `toSSG` — and **no HTTP handler at all**, because
`export default app` is the whole story on those two. The three that do export
one are tiny wrappers: `handle` is `(app) => (req) => app.fetch(req)`, and
`getBunServer` is `(c) => "server" in c.env ? c.env.server : c.env`.

For a reporter, one more thing follows from the same column: a Worker has no
durable filesystem, so a report filed from one is only as durable as whatever
you send it to. Point `FEEDBACK_URL` at a host that stores, and let
[`fileStore`](#receiving-a-report) be the thing on the receiving end.

### What to check before you ship

- A test that asserts a `404` for a URL that *should* work. The forgotten
  `return` is the only failure here that leaves nothing to report.
- A route that `throw`s a string or an object, so you know it is not reaching
  `onError`.
- `console.error(err)` still in your `onError` — check `wrangler tail`, not
  the source.
- `HTTPException` filtered out, or your inbox is full of 404s.
- `sendReport` given a `timeoutMs`, and its promise caught.
- The endpoint pointed somewhere that cannot itself fail.

## Fastify

The packed localhost consumer tests this recipe with **Fastify 5.12.6** on
Node 22 and 24: `npm ci --ignore-scripts`, `npm run build`, then
`npm run smoke:frameworks`. See [the fixture guide](https://github.com/mahope/bugbottle/blob/main/CONTRIBUTING.md#packed-express-and-fastify-consumer)
for parser ownership, boundaries and cleanup. Fastify owns errors raised by its
content-type parser; bugbottle cannot add CORS headers to those errors. Mount
an OPTIONS route with the same handler for preflight requests when using `cors`.

Fastify is the framework with the most server-side search behind it that this
package does not yet have a page for, and it is a different job from the
[Hono page](#hono) in one specific way: Hono *is* a `fetch` handler, so
`handleReport` mounts with no adapter at all, while Fastify predates the web
`Request` and needs one. That is what `fastifyHandler` is.

Every claim below was read out of `fastify@5.12.5`'s published build, not out
of fastify.dev.

### Receiving a report

```ts
import Fastify from "fastify";
import { fastifyHandler, fileStore, toWebhook } from "bugbottle/server";

const app = Fastify({ bodyLimit: 5 * 1024 * 1024 });

app.post(
  "/api/bug-report",
  fastifyHandler({
    store: fileStore({ dir: "./reports", maxReports: 2000 }).store,
    sinks: [toWebhook({ endpoint: process.env.SLACK_WEBHOOK_URL!, format: "slack" })],
    rateLimit: { limit: 20, windowMs: 60_000 },
  }),
);
```

`fastifyHandler` takes Fastify's own `(request, reply)` and hands back nothing:
it is a route handler, so the reply is the one Fastify already made, and the
status and headers `handleReport` chose are written through it. It reads a
`request.body` the content-type parser already produced, and the raw stream
when nothing parsed one, exactly as the Express adapter does. A raw stream is
counted against `maxBodyBytes` as it arrives; over the ceiling the adapter
answers `413` and destroys the request rather than buffering the rest of a body
it has already refused.

### The default body limit is smaller than a report with a screenshot

This is the finding on this page, and it is the one that decides whether the
snippet above works. `bodyLimit` defaults to **1 048 576 bytes** — it is in
`defaultInitOptions`, and again as a schema default in `config-validator.js` —
and the JSON parser refuses anything larger with `FST_ERR_CTP_BODY_TOO_LARGE`
*before the route handler is entered at all*:

```js
// lib/content-type-parser.js
const contentLength = Number(request.headers['content-length'])
if (contentLength > limit) {
  done(new FST_ERR_CTP_BODY_TOO_LARGE(), undefined)
  return
}
```

So a 2 MB report — a screenshot plus a console ring buffer, which is ordinary —
is a 413 with **Fastify's** error shape, `fastifyHandler` never runs, and the
message the reporter sees is not one of bugbottle's. Meanwhile `handleReport`
would have accepted the same body: its own ceiling is `DEFAULT_MAX_BODY_BYTES`,
4 MiB, four times as large. The default is not wrong for a JSON API, and the
mismatch is silent — every report under a megabyte arrives, so a route looks
healthy until the first person attaches a picture.

`bodyLimit: 5 * 1024 * 1024` in the snippet is the fix, and it is worth reading
as what it is: an adapter that silently serves a subset of the reports the
client is willing to send. The same applies to `maxBodyBytes` on the handler,
which is the ceiling the adapter enforces itself once the body is in hand.

### A signed route cannot work behind the default parser

The signature covers the exact text the browser sent. Fastify registers
`application/json` in the `ContentTypeParser` constructor, so by the time the
handler runs, `request.body` is an object, and re-serialising it gives
different bytes and a different HMAC — every signed report is answered `401`,
forever, for a reason that has nothing to do with the sender.

Unlike Express, there is no way to route around it by *not* mounting a parser,
because this one is the framework's own and always runs. The way out is a
parser that keeps the text, and `fastifyHandler` takes that result unchanged:

```ts
app.addContentTypeParser("application/json", { parseAs: "string" },
  (_req, body, done) => done(null, body));
```

A string is not re-serialised, so the bytes that are verified are the bytes
that were signed. As with the Express adapter, a mounting mistake and a forged
signature look identical on the wire, so the adapter answers the same `401` and
says so once through `onError` — once per handler, because it is a mounting
mistake and not an event.

### `setErrorHandler` replaces the logger, and the logger is not the console

`setErrorHandler` is how Fastify reports a server-side crash, and what it
replaces is the whole of the framework's own error output:

```js
function defaultErrorHandler (error, request, reply) {
  setErrorHeaders(error, reply)
  setErrorStatusCode(reply, error)
  request.server[kLogController].defaultErrorLog(error, request, reply)
  reply.send(error)
}
```

Two things follow, and the first is the one nobody expects.

**There is no `console.error` to lose.** `console.error`, `console.warn` and
`console.log` appear **zero times** across `fastify@5.12.5`'s `lib/` and
`fastify.js`. Everything goes through `defaultErrorLog`, which writes to
`reply.log` — pino, with pino's own formatting and pino's own destination. A
handler that replaces the default does not silence the terminal, it moves the
output somewhere else, and where depends on your logger configuration rather
than on Fastify. A pino transport writing to `pino-pretty` in development and
to stdout in production is the usual answer, and "usual" is the problem: a
Fastify app that nobody configured logs somewhere the other half of the tooling
cannot see.

**A handler that returns something sends it.** `handleError` does
`if (result !== undefined) { … reply.send(result) }`, so returning a value from
`setErrorHandler` is how you answer with something other than the error, and
returning a *promise* routes it through `wrapThenable` — which means an async
handler that rejects is handled by Fastify like any other async failure. This
is the fifth framework in a row where the documented handler *replaces* the
error output rather than adding to it (Vue's `errorHandler`, Nuxt's
`app:error`, React's `onCaughtError`, Hono's `onError`, now this), and the
pattern is worth a line of its own in whichever handler you write.

```ts
app.setErrorHandler((err, request, reply) => {
  // Keep the framework's own log line. This is what it logged.
  request.log.error({ err }, err.message);

  // …then report it, with a timeout and a caught promise.
});
```

### An error thrown inside `setErrorHandler` is caught, not crashed

`handleError` wraps the call in `try`/`catch` and sends the *new* error, and
before it does it walks the handler up one prototype:

```js
reply[kReplyNextErrorHandler] = Object.getPrototypeOf(errorHandler)
```

`buildErrorHandler` builds each scope's handler with `Object.create(parent)`, so
a handler that throws falls to its **parent scope's** handler — the enclosing
plugin, then the instance's. In an application built from encapsulated plugins
that is a genuinely useful property: a reporter registered on the root catches
a bug in a route registered in a plugin, because the walk ends at the root.
The same line is why a throwing handler in the *root* scope does not loop: the
parent there is `rootErrorHandler`, whose `func` is undefined, which is the
`fallbackErrorHandler` branch.

The sharp edge is the same as everywhere else: an async handler that rejects
reports the rejection, not the error it was given. Await inside, and catch.

### Which address the rate limit counts

The adapter passes `request.raw.socket.remoteAddress` — the connection — and
only falls back to `request.ip`. That order is the same as the Express
adapter's, and for a sharper reason here: **Fastify only defines `request.ip`
at all when the instance set `trustProxy`.** `buildRequest` returns a plain
`buildRegularRequest` otherwise, and the `ip`, `ips`, `host` and `protocol`
getters are added by `buildRequestWithTrustProxy`. So on a default instance
`request.ip` is `undefined` — which is the honest answer, and the reason the
socket has to be first rather than a preference.

If you do set `trustProxy`, `request.ip` is already a forwarded address, so
reading it would trust a setting `trustProxy` was never asked about. Pass
`remoteAddress` explicitly when you want to decide, and `trustProxy` in
`handleReport` when you want the package to read forwarding headers for you.

The URL this adapter builds for `handleReport` follows the same rule:
`x-forwarded-proto` decides the scheme only when `trustProxy` says a proxy may
speak for this deployment, and only `https` is believed out of it. The
[Express page](#express) says why in full, and the two answer alike — they are
two translations of one request, and the URL is what a log reads as fact.

### What to check before you ship

- `bodyLimit` raised above `DEFAULT_MAX_BODY_BYTES`, or send a report **with a
  screenshot** and look at what comes back. This is the one that fails in
  production only.
- A signed route, if you have one, sending one report and getting a `201` back
  rather than a `401`.
- `request.log.error` still in your `setErrorHandler` — and checked where your
  pino output actually goes, not in the source.
- An async `setErrorHandler` that catches its own failure.
- The rate limit counting a real address: two reports from one browser should
  be one allowed and one `429`.

## NestJS

NestJS is the sixth framework in this row and the first one where the honest
answer is that **the framework is on the wrong side of both jobs**. A
`BaseExceptionFilter` runs on the server: it holds a `Request`, and it has
never seen the console ring buffer, the DOM, the screenshot or the sentence a
person typed. So a Nest filter is not where you collect a report. It is where
you *forward* a server crash, and a report forwarded from there is a report
about the server. The browser side is whichever framework serves your HTML, or
the [one script tag](#one-script-tag) — this page is about the receiving end,
which is the half that is actually Nest.

Every claim below was read out of `@nestjs/core@11.2.6` and
`@nestjs/platform-express@11.2.6`'s published builds, not out of
docs.nestjs.com.

### Receiving a report

Nest's default platform **is** Express, so `@Req()` and `@Res()` hand this
package's own Express adapter the two objects it already knows how to read.
There is no `nestHandler`, and there does not need to be one:

```ts
import { Controller, Post, Req, Res } from "@nestjs/common";
import { expressHandler, fileStore, toWebhook } from "bugbottle/server";
import type { ExpressRequestLike, ExpressResponseLike } from "bugbottle/server";

const receive = expressHandler({
  store: fileStore({ dir: "./reports", maxReports: 2000 }).store,
  sinks: [toWebhook({ endpoint: process.env.SLACK_WEBHOOK_URL!, format: "slack" })],
  rateLimit: { limit: 20, windowMs: 60_000 },
});

@Controller("api/bug-report")
export class ReportController {
  @Post()
  async store(@Req() req: ExpressRequestLike, @Res() res: ExpressResponseLike) {
    receive(req, res);
  }
}
```

Two details are load-bearing. Injecting `@Res()` tells Nest you are answering
the request yourself, so Nest does not write a response of its own — which is
what lets the adapter's status, headers and body stand. And `receive` returns
`void`: it starts the work and returns, so `await`ing it would only be waiting
for a function that has already handed off.

### The default body limit is 100 kB, forty times too small

This is the finding on this page, and it is the same shape as Fastify's, only
smaller. Nest does not choose a limit, so it inherits body-parser's:

```js
// @nestjs/platform-express/adapters/utils/get-body-parser-options.util.js
function getBodyParserOptions(rawBody, options) {
  let parserOptions = (options || {});
  if (rawBody === true) parserOptions = { ...parserOptions, verify: rawBodyParser };
  return parserOptions;
}
```

No `limit` is set anywhere on that path, so `express.json()` is registered with
body-parser's own default — `102400 // 100kb default` in `lib/utils.js`. A
report with a screenshot is a base64 PNG inside a JSON body and is routinely
**two megabytes**, so it is refused by the parser before your controller is
entered, with body-parser's `entity.too.large` error. `http-errors` sets both
`err.status` and `err.statusCode`, so `BaseExceptionFilter`'s `isHttpError`
recognises it and Nest answers `413` with `{ statusCode: 413, message: "request
entity too large" }` — a real and correct 413, and one that never reaches
`handleReport`, whose own ceiling is `DEFAULT_MAX_BODY_BYTES`, 4 MiB, forty
times as large.

Every report under 100 kB arrives, so the route looks healthy until the first
person attaches a picture. The fix is Nest's own re-registration, called before
`listen()`:

```ts
app.useBodyParser("json", { limit: "5mb" });
```

`useBodyParser` is the same `use` call with the same options
`registerParserMiddleware` would have made, so it replaces the parser rather
than adding a second one. With `@nestjs/platform-fastify` there is no such
method — the adapter logs "Your HTTP adapter does not support
`.useBodyParser`" and moves on — which is why the [Fastify
page](#fastify) is its own page and this one is not.

### A signed route needs `rawBody`, and `rawBody` is not enough

The signature covers the exact text the browser sent, and Nest's parser has
already turned it into an object by the time your controller runs — so
`expressHandler` re-serialises it, the bytes differ, and every signed report is
answered `401` for a reason that has nothing to do with the sender. A mounting
mistake and a forged signature look identical on the wire.

Nest's answer is `rawBody: true`, which is better than Fastify's because there
is nothing to register:

```ts
const app = await NestFactory.create(AppModule, { rawBody: true });
```

`getBodyParserOptions` adds a `verify` that keeps the bytes on `req.rawBody`,
and `useBodyParser` threads the same flag through, so the limit and the raw
body can be set together. The route then has to hand *those* bytes to
`handleReport` itself, which is six lines, because the adapter reads `req.body`
and a parsed object is not what a signature covers:

```ts
@Post()
async store(@Req() req: RawBodyRequest<Request>, @Res() res: Response) {
  const web = new Request(`http://${req.headers.host}${req.url}`, {
    method: "POST",
    headers: req.headers as HeadersInit,
    body: req.rawBody,
  });
  const answer = await handleReport(web, {
    signature: { key: process.env.SIGN_KEY! },
  });
  res.status(answer.status);
  answer.headers.forEach((value, name) => res.setHeader(name, value));
  res.send(await answer.text());
}
```

`new Request(url, { body: buffer })` takes a `Buffer` as `BodyInit`, so there
is no stream to bridge, and this is the one route in this package where
building the `Request` by hand is the right answer rather than the last resort.

### A filter with no `@Catch()` argument catches everything, and wins

Reading a filter as "the one that handles my error type" gets it backwards
twice, and both halves are in one line:

```js
// @nestjs/common/utils/select-exception-filter-metadata.util.js
filters.find(({ exceptionMetatypes }) =>
  !exceptionMetatypes.length || exceptionMetatypes.some((M) => exception instanceof M));
```

A filter with **no** `@Catch()` argument has an empty `exceptionMetatypes`, so
`!exceptionMetatypes.length` is true and it matches every exception. `find`
returns the **first** match, so a bare `@Catch()` filter makes every specific
filter declared before it dead code — silently, with no warning. And the array
it searches is `filters.reverse()` in `RouterExceptionFilters.create`, with
global filters ahead of scoped ones, so **the last filter registered wins**.
The rule that follows is the opposite of the one people carry over from
middleware: the specific filter first, the catch-all last.

```ts
app.useGlobalFilters(new HttpExceptionFilter(), new EverythingFilter());
```

### `getArgByIndex(1)` is a parameter, not the response

`BaseExceptionFilter` is not handed a response; it goes looking for one:

```js
const response = host.getArgByIndex(1);
if (!applicationRef.isHeadersSent(response)) {
  applicationRef.reply(response, message, exception.getStatus());
}
```

For the framework's own filters, index 1 is the response, because Nest hands
those `[req, res, next]`. For a filter attached to **one route method**, index
1 is that method's *second parameter* — so extending `BaseExceptionFilter` on a
handler taking `(id: string)` reaches for a string, and `isHeadersSent("123")`
is the truthy answer that then goes into `reply`. If you extend the base
filter, the handler has to declare `@Res()`.

Two more things about the base class, both worth knowing before extending it.
`BaseExceptionFilter.logger` is a **`static`** —
`BaseExceptionFilter.logger = new Logger("ExceptionsHandler")` — so the line
that logs a crash, `if (!(exception instanceof IntrinsicException))
BaseExceptionFilter.logger.error(exception)`, always logs under the name
`ExceptionsHandler` whatever your class is called, and you cannot point it at
your own logger; a subclass that wants its own output overrides `catch` and
logs for itself. And `ExternalExceptionFilter`, the one used outside the HTTP
context, logs and then **rethrows** — so a reporting filter that sends no
answer of its own leaves the exception travelling on, and the reporter's own
status never arrives. Send it, or let it through; never neither.

### Which address the rate limit counts

Pass `req.socket.remoteAddress` in as `remoteAddress`, exactly as the
[Express page](#express) says. Nest's `@Req()` is that same Express request,
and Nest has its own `trust proxy` setting on the adapter, which is a
*different* one from `handleReport`'s. Decide with one of them, not with both.

## Express

The packed localhost consumer tests this recipe with **Express 5.2.1** on
Node 22 and 24: `npm ci --ignore-scripts`, `npm run build`, then
`npm run smoke:frameworks`. See [the fixture guide](https://github.com/mahope/bugbottle/blob/main/CONTRIBUTING.md#packed-express-and-fastify-consumer)
for parser ownership, boundaries and cleanup. Body-parser owns errors raised
before the adapter; bugbottle cannot add CORS headers to those errors. Mount
an OPTIONS route with the same handler for preflight requests when using `cors`.

`expressHandler` is the most-used export in `bugbottle/server`, and until now it
had no page. Express is also the odd one out in this row in a way worth saying
first: it is the only framework here where an `async` handler that rejects is
*already* routed to the error handler, so the six lines that catch a crash on
the other five are a promise you can leave in place rather than a trap to avoid.

Every claim below was read out of `express@5.2.1`'s published build and the two
packages it pulls in for the interesting parts — `body-parser@2.3.0`,
`router@2.2.0`, `finalhandler@2.1.1` — not out of expressjs.com.

### Receiving a report

```ts
import express from "express";
import { expressHandler, fileStore, toWebhook } from "bugbottle/server";

const app = express();

// `limit` first. See the next section: the default is 100 kB.
app.post(
  "/api/bug-report",
  express.json({ limit: "5mb" }),
  expressHandler({
    store: fileStore({ dir: "./reports", maxReports: 2000 }).store,
    sinks: [toWebhook({ endpoint: process.env.SLACK_WEBHOOK_URL!, format: "slack" })],
    rateLimit: { limit: 20, windowMs: 60_000 },
  }),
);
```

`expressHandler` is a route handler, so it returns `void` and writes through the
`res` Express already made: the status and headers `handleReport` chose are set
on it and the body goes out with `res.send`. It reads `req.body` when a parser
produced one, and the raw stream when none did, exactly as the Fastify adapter
does. A stream is counted against `maxBodyBytes` as it arrives, and over the
ceiling the adapter answers `413` and destroys the request rather than buffering
the rest of a body it has already refused.

### `express.json()` stops at 100 kB, and it stops before the route

This is the finding that decides whether the snippet works, and it is the same
one the [NestJS page](#nestjs) found one layer up. The default is not Express's;
it is body-parser's, and it is in the normalised options rather than in a
documented default:

```js
// body-parser/lib/utils.js
const limit = typeof options?.limit === 'undefined' || options?.limit === null
  ? 102400 // 100kb default
  : bytes.parse(options.limit)
```

`express.json` *is* `bodyParser.json` — `lib/express.js` line 77 is
`exports.json = bodyParser.json` — so a report with a screenshot is refused with
`entity.too.large` and a **413 in body-parser's shape** before `expressHandler`
is entered, while `handleReport` would have accepted the same body: its own
ceiling is `DEFAULT_MAX_BODY_BYTES`, 4 MiB. Fastify's default is 1 MiB, so
Express is four times tighter than the framework we just wrote a page about, and
forty times tighter than the handler behind it.

It fails in production only, and it fails quietly. A report without a screenshot
is a few kilobytes, so every test passes; the first person who attaches a
picture gets a 413 whose body is body-parser's `{"errors":{"body":"too large"}}`
and a reporter who concludes the widget is broken. Read the mount as what it
is: an adapter that silently serves a subset of the reports the client is
willing to send.

### A signed route cannot be mounted behind `express.json()`

The signature covers the exact text the browser sent. Behind a JSON parser,
`req.body` is an object, the adapter re-serialises it, and the re-serialised
bytes hash to something else — so every signed report is answered `401`, forever,
for a reason that has nothing to do with the sender. The adapter refuses the
route up front rather than verifying a body it cannot recover, and says so once
through `onError`, once per handler, because a mounting mistake is not an event.

**`verify` does not save you, and the reason is the interesting part.** It is the
obvious answer, and body-parser does hand `verify` the raw buffer — but only by
disabling its own decoding:

```js
// body-parser/lib/read.js
opts.encoding = verify   // a verify function turns off the charset handling
```

`opts.encoding` is a boolean that says whether to decode the stream into a
string. Setting it to the function makes the body arrive as a `Buffer`, which is
what you wanted — and `parse` still runs afterwards, so `req.body` is still an
object. The bytes were available; they were simply not kept where the adapter
looks. The escape is a parser that *keeps* them:

```ts
app.post("/api/bug-report", express.raw({ type: "application/json", limit: "5mb" }),
  expressHandler({ signature: { key: process.env.SIGNING_KEY! } }));
```

A `Buffer` is not a parsed object, so the adapter decodes it as text and the
bytes it verifies are the bytes that were signed. As with the Fastify adapter, a
mounting mistake and a forged signature look identical on the wire, so the answer
is the same `401` either way and the explanation goes to the log.

**The trap inside the trap:** `express.raw()` with no options matches
`application/octet-stream`, not JSON — `normalizeOptions(options,
'application/octet-stream')` in `lib/types/raw.js`. A report sent as JSON is not
parsed at all, the middleware passes through without reading the stream, and the
adapter's own reader takes over. It works, and it works by accident, because the
accident happens to be the safe one. Write the `type`.

### Express 5 forwards a rejected promise, and that changes what a handler catches

Every other framework in this row needs an explicit hook for an `async` failure.
Express 5 does not, and it is worth knowing exactly what it does instead:

```js
// router/lib/layer.js, handle_request
if (isPromise(ret)) {
  if (!(ret instanceof Promise)) {
    deprecate('handlers that are Promise-like are deprecated, use a native Promise instead')
  }
  ret.then(null, function (error) { next(error) })
}
```

A route that throws, a route that rejects, and a middleware that rejects all
arrive at the same four-argument error handler, in registration order. Two
consequences, the first wanted and the second not.

**Wanted:** a route that forgets `next(err)` no longer hangs the request. In
Express 4 that was a socket left open until the client timed out; here it is a
500. `BugReportBoundary`-shaped thinking — a single `app.use` at the root that
reports — now also sees rejections from every route in the app, which is what
makes the one-reporter-in-the-middle pattern work here and nowhere else in this
row.

**Not wanted:** the same line runs in `handle_error`, so an `async` error handler
that rejects does *not* catch its own failure — it forwards it, and the next
error handler in the chain sees a rejection rather than the error it was given.
Same sharp edge as Fastify's `setErrorHandler`, arriving by a different road:
await inside, catch inside.

A `Promise`-like thenable is deprecated rather than supported, so a handler
returning a third party's thenable warns once per call. Return an `async`
function's own promise.

### The default error handler destroys the socket, and pastes a stack into the body

`app.handle` ends in `finalhandler`, and both of its surprises are in the
published build rather than in its documentation.

**Headers already sent, and then an error.** `finalhandler` cannot answer a
request that has started, so it does the only thing left:

```js
if (res.headersSent) {
  debug('cannot %d after headers sent', status)
  req.socket.destroy()
  return
}
```

The reporter sees a network failure, not a status — no `500`, nothing to retry
against, and no clue that a server-side error happened. This is the one place
`handleReport`'s own error handling cannot help, because the failure is after the
bytes left. Keep the error handler to work that happens before you write.

**`NODE_ENV` unset means a 500 answers with a stack trace.**

```js
function getErrorMessage (err, status, env) {
  if (env !== 'production') {
    msg = err.stack
    …
```

`env` is `process.env.NODE_ENV || 'development'` (`lib/application.js`), and
`development` is not `production` — so an app that never sets it, or a dev
container that sets it to something else, returns the full stack, with file paths
and line numbers, in the body of every unhandled error. On a bug-report endpoint
that is your own source layout, handed to whoever posted a form. `NODE_ENV=production`
in the deployment is the fix, not an Express setting.

Two smaller things come with it. `console.error` appears **once** in
`express@5.2.1`'s `lib/` — in `logerror`, which `app.handle` passes to
finalhandler as `onerror`, and which is skipped when `env === 'test'`, so a test
run is silent about a 500 your suite produced. And `onerror` is scheduled with
`setImmediate`, so the log line lands *after* the response, not before it.

### `X-Powered-By` is on, and `trust proxy` is off

`app.enable('x-powered-by')` is in the constructor, and `app.handle` sets the
header for every request:

```js
if (this.enabled('x-powered-by')) {
  res.setHeader('X-Powered-By', 'Express');
}
```

It says "Express" and not the version, so it is a fingerprint rather than a
disclosure — but it is on by default on every response from the route above,
including the `401` and the `413`. `app.disable("x-powered-by")` is one line and
is on most Express hardening checklists.

`trust proxy` is `false` by default (`lib/application.js`), so `req.ip` is the
socket address. The adapter passes `req.socket.remoteAddress` in and only falls
back to `req.ip`, and in Express the order is the one you want: on a default app
they are the same value, and on an app that set `trust proxy` the socket is the
one `handleReport` was not asked to trust. If you set `trust proxy`, pass
`remoteAddress` explicitly and set `trustProxy` on `handleReport` too, so one
decision is in charge.

One thing worth knowing, because it is a decision this adapter makes for you:
the URL it builds for `handleReport` takes its scheme from
`x-forwarded-proto` **only when `trustProxy` says a proxy may speak for this
deployment**, which is the same setting the rate limit reads. Without it the
header is a claim by the caller and the scheme is `http` — the one scheme the
adapter can actually see, since it has no way to read the connection's own TLS
state. So behind a TLS-terminating proxy set `trustProxy` and the report is
recorded as `https://`; without it, the same deployment logs `http://` and you
know why. A chain is read at its leftmost entry, which is the scheme the
outermost proxy saw the client use, and only `https` is believed out of the
header — it is interpolated into a URL that `new Request` parses, so a header is
not something to pass through. The [Fastify page](#fastify) builds its URL the
same way, and the two are meant to answer alike.

Express 5 also changed the default `query parser` to `'simple'`, so `?a[b]=1` is
no longer a nested object unless you set `'extended'`. It does not touch a
report, which is a POST body, but it does touch every other route in an app
upgraded from 4.

### What to check before you ship

- A report **with a screenshot**, sent to the route, and the status it comes
  back with. This is the one that only fails in production.
- A signed route, if you have one, answering `201` rather than `401` — and
  `express.raw({ type: "application/json" })` on it rather than `express.json()`.
- `NODE_ENV=production` in the deployment. Without it a 500 answers with a
  stack trace, and this page is the reason to know that.
- An error handler that does its work before writing, because after the first
  `res.send` an error destroys the socket instead of answering.
- `app.disable("x-powered-by")`.
- The rate limit counting a real address: two reports from one browser should be
  one allowed and one `429`.

## One script tag

For a site with no build step — a WordPress theme, a static page, a client
site somebody else deploys — `dist/bugbottle.js` is a self-contained bundle
that mounts the panel from the tag itself, the annotator included. About
27.9 kB gzipped:

```html
<script
  src="https://cdn.jsdelivr.net/npm/bugbottle@1.3.0/dist/bugbottle.js"
  data-endpoint="/api/feedback"
  data-locale="da"
  data-primary="#e11d48"
  data-brand="Mahope"
></script>
```

`dist/` is committed, so the same file is on jsDelivr from the git tag as well:
`https://cdn.jsdelivr.net/gh/mahope/bugbottle@v1.3.0/dist/bugbottle.js`. Pin a
version in either form; `@latest` is a way to have a stranger's next release
run on your page.

### In a framework application

This is the whole integration for a page with no build step, and on a page that
*does* have one it is a complete fallback rather than a second way to do the
same job. The tag reads the same `data-*` attributes, carries the panel and the
annotator, and starts the console buffer and the two window events itself — so
nothing above it is needed to catch a throw that reached `window.onerror`, and
there is no form to write, no provider, no plugin, no injector and no
hydration.

What the tag cannot do is reach a framework's own error hook, because those
live on the app instance where no `<script>` tag can get at them. So a
framework page usually wants both: the framework integration for the errors the
framework routes to it, and the tag for everything else. `Next.js`, `Angular`,
`Nuxt` and `Astro` each say where their own version of the tag goes, and
`Vue` says the same thing as a warning rather than a recipe. The framework
error page is the case where the tag is genuinely the *only* answer, because a
separate page load has no layout and no mount.

### Two builds

There are two files, and they are the same panel:

| File | Gzipped | What is in it |
|---|---|---|
| `dist/bugbottle.js` | 27.9 kB | Everything: the annotator, the timings and storage snapshot, shake-to-report and the network log, all switchable from an attribute. |
| `dist/bugbottle.slim.js` | 24.3 kB | The same panel, the console, breadcrumbs, the element picker, the offline queue, the scrubber, the signer and all eight locales — without those four. |

```html
<script
  src="https://cdn.jsdelivr.net/npm/bugbottle@1.3.0/dist/bugbottle.slim.js"
  data-endpoint="/api/feedback"
></script>
```

From the git tag it is
`https://cdn.jsdelivr.net/gh/mahope/bugbottle@v1.3.0/dist/bugbottle.slim.js`.

The slim build reads every attribute in the table below except four, which it
ignores because the code behind them is not in it: **`data-annotate`**,
**`data-perf`**, **`data-shake`** and **`data-network`**. Write one and it says
so on the console once, in English — that is a message to whoever wrote the
script tag, not to the reporter, so it is not translated. `window.bugbottle`
is the same namespace without `createAnnotator`, `initPerf`, `onShake`,
`requestShakePermission` and `initNetwork`.

The saving is smaller than the four modules weigh on their own, because inside
one bundle they share gzip's dictionary, and two of their costs stay behind on
purpose: the annotator's labels are in all eight locales, which are data, and
the panel's own annotator toolbar is a static import. Every language still
works in the slim build; that is the trade it makes.

| Attribute | Effect |
|---|---|
| `data-endpoint` | Where the report is POSTed. **Required** — without it nothing mounts. |
| `data-locale` | Language tag through `resolveLocale`. Defaults to `<html lang>`, then English. |
| `data-position` | `bottom-right` (default), `bottom-left`, `top-right`, `top-left`. |
| `data-primary` | Accent colour of the button and the primary action. |
| `data-brand` | Name in the panel header. |
| `data-logo` | Image URL shown before the title and on the trigger. |
| `data-trigger` | Selector for your own button. Without it, the floating one is rendered. |
| `data-contact` | Present, with any value, asks the reporter how to reach them; `required` also refuses to send without it. Off without the attribute. |
| `data-scrub` | Present, with any value, redacts the report with `scrubReport` before it is sent. |
| `data-network` | Present, with any value, records the failed and slow requests. The same switch as the panel's `network` option. See "What the network did". |
| `data-perf` | Present, with any value, records the Web Vitals and lists what is in the browser's stores — names and lengths, never values. The same switch as the panel's `perf` option. See "Performance and storage". |
| `data-sign-key` | Signs the body with this key. A key in the page source is public, so this deters spam rather than authenticating anybody; see [Signing requests](#signing-requests). |
| `data-queue` | Present, with any value, keeps a failed report in `localStorage` and sends it when the browser is online again. `adopt` also sends the reports 1.2.0 and earlier stored without an address. With `data-sign-key` the queued reports are signed at delivery too. See "When the network is down". |
| `data-extra` | JSON object merged into every report, e.g. `data-extra='{"appVersion":"1.4.2"}'`. |
| `data-mask="off"` | Stops masking the screenshot. Only matters once you give `mount` a renderer; see [Masking](#masking). |
| `data-annotate="off"` | Leaves out "Edit picture" and its rectangle, arrow and blur. This build carries the annotator, so the attribute only switches it off; it does not make the file smaller. Only matters once you give `mount` a renderer; see [Marking the picture](#marking-the-picture). |
| `data-shortcut` | The combination that opens the panel. `mod+shift+b` unless you say otherwise; `off` installs no listener. |
| `data-shake` | Present, with any value, opens the panel when the phone is shaken; a number is the threshold in m/s² (`data-shake="12"` is a lighter flick). On iOS nothing arrives until the page calls `window.bugbottle.requestShakePermission()` from a button of its own. See "Shake to report". |
| `data-open-on-error` | Present, with any value, opens the panel on an uncaught error. `prefill` also fills the message in. |

The tag also patches the console immediately and starts breadcrumbs, so an
error thrown before the page finishes loading is still in the report.

There is no screenshot in this build. A renderer means `html-to-image`, which
is far larger than everything else here put together, and forcing it on every
page that only wants the panel is the wrong trade. The bundle exposes the
building blocks on `window.bugbottle` — `mount` (`mountBugbottle`),
`initConsoleBuffer`, `initBreadcrumbs`, `initNetwork`, `initPerf`,
`createQueue`,
`locales`, `resolveLocale`, `scrubReport`, `buildReport`, `sendReport`,
`pickElement`, `createAnnotator`, `onShortcut`, `onUncaughtError`,
`onShake`, `requestShakePermission` and
`version` — so a
page that wants pictures can load `html-to-image` itself and call
`window.bugbottle.mount({ endpoint, screenshot })`. Leave `data-endpoint` off
the tag and nothing mounts on its own:

```html
<script src="https://cdn.jsdelivr.net/npm/bugbottle@1.3.0/dist/bugbottle.js"></script>
<script>
  window.bugbottle.initConsoleBuffer();
  window.bugbottle.mount({
    endpoint: "/api/feedback",
    locale: window.bugbottle.locales.da,
    scrub: window.bugbottle.scrubReport,
  });
</script>
```

**Subresource integrity.** A CDN is a third party executing code on your
site. Pin the file with its hash so a swapped file cannot run:

```html
<script
  src="https://cdn.jsdelivr.net/npm/bugbottle@1.3.0/dist/bugbottle.js"
  integrity="sha384-…"
  crossorigin="anonymous"
  data-endpoint="/api/feedback"
></script>
```

jsDelivr shows the hash on the file's page, or compute it yourself:
`curl -s <url> | openssl dgst -sha384 -binary | openssl base64 -A`. The hash
changes with every version, so it has to be updated with the version.

## Languages and branding

Every string a reporter sees lives in a `Locale`: seven status `messages` —
the last of them optional, for the report's reference — and the widget's `ui`
labels. `bugbottle/locales` ships English, Danish, Swedish,
Norwegian, German, Dutch, French and Spanish, and `resolveLocale(navigator.language)`
picks one. Override any label, or write a locale of your own — the type tells
you what is required:

```ts
import { da, resolveLocale } from "bugbottle/locales";

useBugReport({ endpoint, messages: da.messages });

mountBugbottle({
  endpoint,
  locale: resolveLocale(navigator.language),
  texts: { title: "Hjælp os med at gøre det bedre", trigger: "Fejl?" },
  messages: { sent: "Tak — vi kigger på det i morgen tidlig" },
});
```

### The report's reference

`handleReport` answers with the id it stored the report under, and both the
panel and `useBugReport` put it in the confirmation:

> Thank you — the report is on its way. Reference: B-4711

A reporter who is only told the report is on its way has nothing to quote to
the person who will look for it. The sentence is the locale's
`messages.sentWithId`, with `{id}` where the reference goes, and the key is
**optional**: a locale without one is thanked with `sent` instead, so a
hand-written `Messages` keeps working. So is an endpoint that answers no `id` —
and an id longer than a reference could be, which is left out rather than shown
clipped, because half a reference finds nothing and still reads as though the
real one is in hand.

`sentLine(messages, id)` builds that sentence. It is the one place that knows
what `{id}` means, and the panel and the four framework bindings all share it,
so the hook and the panel say the same thing in the same language.

```ts
import { sentLine } from "bugbottle/locales";

sentLine(da.messages, "B-4711");
// → "Tak. Rapporten er sendt. Dit nummer: B-4711"
```

### Five more languages, imported on purpose

A locale is data, and data is carried whole: everything that imports
`bugbottle/locales` pays for all eight languages in it. Italian, Polish,
Portuguese, Finnish and Ukrainian are in a second entry so that a site in one of
them can have its own language without every other site growing. Import the
whole map, or the single language the site is in:

```ts
import { en, locales, resolveLocale } from "bugbottle/locales";
import { localesExtra } from "bugbottle/locales-extra";

const all = { ...locales, ...localesExtra };
mountBugbottle({ endpoint, locale: resolveLocale(navigator.language, en, all) });
```

`resolveLocale` takes the map to look in as its third argument, so nothing about
this reaches a bundle that does not ask for it — not the core, and not either
script-tag build, which still carry the eight. `pt` is European Portuguese and
`pt-BR` resolves to it, the way `da-DK` resolves to `da`.

### Branding and theme

The panel's look comes from `theme` and from `brand` (`name`, `logo` as an
image URL or inline SVG). Every value in `theme` is also a CSS custom property
on the host element, so a stylesheet can restyle the panel without touching
JavaScript:

```css
[data-bugbottle="ui"] { --bb-primary: #0f766e; --bb-font: "Inter", sans-serif; }
```

The whole list, and nothing else:

| CSS variable | `theme` key | What it is |
| --- | --- | --- |
| `--bb-primary` | `primary` | The brand colour: the button, the send action, the ticked box, the marks the annotator draws, and the selected type and focus ring, which the dark scheme lightens |
| `--bb-on-primary` | `onPrimary` | The text and icons that sit on the brand colour |
| `--bb-bg` | `background` | The panel's ground |
| `--bb-text` | `text` | The ink |
| `--bb-muted` | `muted` | Hints, notes and the status line |
| `--bb-border` | `border` | The rules around the panel and its fields |
| `--bb-radius` | `radius` | The corner radius, as a CSS length |
| `--bb-font` | `font` | The font stack the panel is set in |
| `--bb-shadow` | `shadow` | The shadow under the panel |
| `--bb-z` | `zIndex` | Where the panel sits against the application |
| `--bb-offset-x` | `offsetX` | Distance from the left or right edge, as a CSS length; `16px` when unset |
| `--bb-offset-y` | `offsetY` | Distance from the top or bottom edge, as a CSS length; `16px` when unset |
| — | `position` | Which corner it lives in: `"bottom-right"` (the default), `"bottom-left"`, `"top-right"` or `"top-left"` |
| — | `scheme` | `"light"`, `"dark"` or `"auto"` — `"auto"` follows the reader's system setting |

The colours may be custom properties of your own. With
`primary: "var(--accent)"` the panel follows the page when the page changes
`--accent` in its dark scheme.

The last two are not custom properties: they are the `data-pos` and
`data-scheme` attributes on the host, which the panel's own stylesheet reads.

Both offsets must be lengths (`28px`, `6rem`, a `calc()`), not `auto`: the
panel's maximum height is worked out from them.

The floating button and the dialog are also exposed as the shadow parts
`trigger` and `panel`, for the one thing a custom property cannot do. An
application whose own menu opens the panel on a phone hides the button there
and moves it above its own floating action on a desktop, with `open()` working
at every width:

```css
[data-bugbottle="ui"] { --bb-offset-x: 28px; --bb-offset-y: 96px; }
@media (max-width: 1023.98px) {
  [data-bugbottle="ui"] { --bb-offset-y: 16px; }
  [data-bugbottle="ui"]::part(trigger) { display: none; }
}
```

None of these survive Windows High Contrast, and they are not meant to. Under
`forced-colors: active` the browser throws every colour away and substitutes
one from the reporter's own palette, so the panel stops asking for its brand
colour and says the same things in system colours instead: `ButtonText` for the
edge of the trigger and the send button, whose background was their whole
shape; `Highlight` and `HighlightText` for the selected report type, the active
drawing tool and the armed element picker; `Highlight` for the focus ring; and
`GrayText` for a disabled action, since forced colours do not dim an opacity.
The attached picture and the annotator canvas keep their own pixels — a mark's
colour is the mark — and so does anything a mark was drawn in. There is nothing
to configure: it happens when the reporter's system asks for it.

The [theme playground](https://bugbottle.dev/docs/languages-and-branding/#branding-and-theme)
on the documentation site restyles a real panel as you move these controls and
prints the `mountBugbottle` call and the CSS block to copy. It prints only the
keys you moved, so the block you copy leaves `scheme` alone and your panel goes
on following the reader's system setting.

## Pointing at the element

Most reports are about one thing on the page. `pickElement()` turns the cursor
into a crosshair, highlights whatever is under it, and resolves with a
description of the element the reporter clicks: a short CSS selector, the tag,
the visible text, the position on the page, and the useful attributes (`id`,
`name`, `role`, `aria-label`, `href`, every `data-*`). Escape cancels. The click
is swallowed, so picking a button does not also press it.

An optional `onHover` observer receives the hovered element and `null` when
picking ends. Errors thrown by the observer are ignored, so highlighting,
cleanup and the selected element or `null` result still complete.

```jsonc
{
  "selector": "form#checkout > button:nth-of-type(2)",
  "tag": "button",
  "text": "Save order",
  "rect": { "x": 912, "y": 640, "width": 118, "height": 36 },
  "attributes": { "type": "submit", "data-testid": "save-order" }
}
```

The selector prefers an `id` or a `data-testid` on the element or an ancestor,
then an `aria-label` (which ends the walk only once it is unique, since every
row's "Delete" button shares one), then falls back to `tag:nth-of-type` steps,
at most five deep and never past 200 characters. An id, test id or label longer
than 64 characters is skipped as generated. It is meant to be read by a person
or an agent, and to land on the right file — not to be a stable locator for a
test suite.

To attach a *picture* of the element as well, see
[Choosing what the picture shows](#choosing-what-the-picture-shows).

### From the keyboard

`pickElement` waits for a click. From the keyboard it can only reach what Tab
stops at, so a heading, an image or a paragraph is out of reach.
`bugbottle/keyboard-picker` is the same picker with a second way in. It is an
entry of its own, so an application that does not import it does not carry it:

```ts
import { mountBugbottle } from "bugbottle/ui";
import { pickElementWithKeyboard } from "bugbottle/keyboard-picker";

mountBugbottle({ endpoint, picker: pickElementWithKeyboard });
```

The form adapters take the same `picker` option, and with `region` it goes on
the region: `region: { on: captureRegion, picker: pickElementWithKeyboard }`. You
can also call `pickElementWithKeyboard()` yourself. It takes `pickElement`'s
options and resolves with the same description.

| Key | What it does |
|---|---|
| Tab, ↓, → | The next visible element, in document order |
| Shift+Tab, ↑, ← | The previous one |
| Home, End | The first and the last |
| Enter, Space | Attaches the outlined element |
| Escape | Stops without attaching anything |

The page scrolls to the element, and its tag and name are read out by a screen
reader. The keys do not reach the page, so attaching a link or a button does not
activate it, and focus goes back to where it was. Clicking still works.

Elements that are hidden, `inert`, `aria-hidden` or fully transparent are
skipped, and so is anything your `ignore` refuses. An `<svg>` is one element. The
content of a frame or a shadow root cannot be reached, but the element that hosts
it can.

A line on the screen says which keys to use, in the language of the panel or, with
no panel on the page, of `<html lang>`. The thirteen languages of
`bugbottle/locales` and `bugbottle/locales-extra` are built in, and English is used
for any other. `instructions` replaces the line.

The script-tag builds do not carry it. A page that calls `bugbottle.mount` from its
own code can import it from jsDelivr
(`https://cdn.jsdelivr.net/npm/bugbottle@1/dist/keyboard-picker.js` is plain ESM)
and pass it as `picker`.

## What happened before

`bugbottle/breadcrumbs` records the last few things the reporter did, so the
report says what was happening when it broke — not only what broke. It is a
separate entry point: an application that does not import it does not carry it.

```ts
import { initBreadcrumbs } from "bugbottle/breadcrumbs";

initBreadcrumbs();
```

Four things are recorded and nothing else: clicks (a short selector and the
element's visible text), navigation (path and query, including `pushState` and
`replaceState`, which fire no event of their own), form submits (the selector
only) and visibility changes. The last 30 are kept.

```jsonc
[
  { "ts": "2026-09-07T08:12:29.100Z", "kind": "click", "target": "button#save-order", "text": "Save order" },
  { "ts": "2026-09-07T08:12:30.400Z", "kind": "navigation", "from": "/orders/1", "to": "/orders/2?tab=notes" },
  { "ts": "2026-09-07T08:12:31.000Z", "kind": "submit", "target": "form#checkout" },
  { "ts": "2026-09-07T08:12:34.700Z", "kind": "visibility", "to": "hidden" }
]
```

`buildReport` attaches them on its own while the buffer is recording, as
`breadcrumbs`; pass `includeBreadcrumbs: false` to leave them out of one
report. `toMarkdown` renders them as a "What happened before" list.

Deliberately absent: input values, keystrokes, and anything read out of a
field. A breadcrumb says *where* someone clicked, never *what they typed*. On
top of that, three controls are yours:

```ts
initBreadcrumbs({
  maxEntries: 30,
  beforeBreadcrumb: (crumb) =>
    crumb.to?.startsWith("/admin") ? null : { ...crumb, to: crumb.to?.replace(/\/\d+/, "/:id") },
});
```

- `beforeBreadcrumb` sees every breadcrumb before it is stored. Return null to
  drop it, or a changed one to redact it.
- Anything inside `[data-bugbottle]` is skipped entirely — that is the
  library's own furniture, including the panel from `bugbottle/ui`.
- Anything inside `[data-bugbottle-mask]` records its selector and no text, so
  a name, an address or an amount on a card never travels with the click.

`getBreadcrumbs()` returns a copy of the timeline, and `resetBreadcrumbs()`
empties it, removes the listeners and restores the History methods only if
they are still the recorder's own wrappers. Wrappers installed later by a
router or observer stay in place. Old recorder wrappers retained in that
chain still call through, but cannot record into a stopped or later session.
`initBreadcrumbs` returns that same function as its `stop()`, so a caller that
started the recorder can undo it without importing a second name.

## What the network did

Breadcrumbs say what the reporter did; `bugbottle/network` says what the
browser did about it. "The save button does nothing" is a different report
when it arrives with the 500 from `POST /api/orders` that caused it. It is a
separate entry point too, and opt-in: it patches `fetch` and
`XMLHttpRequest`, which is a bigger promise than adding a listener.

```ts
import { initNetwork } from "bugbottle/network";

initNetwork({ endpoint: "/api/feedback" });
```

Only the interesting requests are kept: a status of 400 or more, a request
that failed before it got a status (`status: 0`, `error: true`), and anything
slower than `slowMs` — 2000 ms by default. A fast 200 is the request that
worked, and there are hundreds of those in a session; recorded, they would
evict the one that explains the report. The last 30 are kept.

```jsonc
[
  { "ts": "2026-09-07T08:12:31.004Z", "method": "POST", "url": "/api/orders", "status": 500, "ms": 812 },
  { "ts": "2026-09-07T08:12:33.900Z", "method": "GET", "url": "/api/orders/42", "status": 0, "ms": 30, "error": true },
  { "ts": "2026-09-07T08:12:36.100Z", "method": "GET", "url": "https://api.stripe.com/v1/charges", "status": 200, "ms": 3400 }
]
```

`buildReport` attaches them on its own while the recorder is active, as
`network`; pass `includeNetwork: false` to leave them out of one report.
`toMarkdown` renders them as a "Requests" table.

**Never recorded: request or response bodies, and never headers.** That is
where tokens, cookies and personal data live, and a bug report is not the
place for any of them. What is left is the method, the URL, the status and the
duration. The URL keeps its path and query with sensitive query values
redacted (`?token=…` becomes `?token=[redacted]`); a cross-origin URL keeps
its origin, because which host failed is half the answer.

```ts
initNetwork({
  endpoint: "/api/feedback",
  slowMs: 2000,
  all: false,
  maxEntries: 30,
  ignore: (url) => url.startsWith("/api/analytics"),
  beforeRequest: (entry) =>
    entry.url.startsWith("/admin") ? null : { ...entry, url: entry.url.replace(/\/\d+/, "/:id") },
});
```

- `all: true` records every request, not only the failed and the slow ones.
- `beforeRequest` sees every entry before it is stored. Return null to drop
  it, or a changed one to redact it. A hook that throws drops the entry and
  never reaches your application.
- Requests to `endpoint` are skipped, so a report never describes its own
  delivery. `ignore` replaces that check when you need a different rule.

The patched `fetch` calls the original exactly once with the original arguments
and leaves request validation to it. Responses and rejection reasons are returned
unchanged even when diagnostic metadata getters, URL conversion or recording
throw; evidence that cannot be collected safely is dropped.
`XMLHttpRequest` is timed with `loadend`,
which fires for load, error, abort and timeout alike. A second `open` that throws
leaves the request in flight recorded under its own method and URL, and a retry
from an `error` or `load` handler does not hide the request that failed.
`getNetwork()` returns a copy of what
has been recorded, and `resetNetwork()` empties it and puts both globals back
as it found them. `initNetwork` returns that same function as its `stop()`.

The ready-made panel can start it for you: `network: initNetwork` on
`mountBugbottle` records for as long as the panel is mounted and stops on
`destroy()`, and the panel's own `endpoint` is passed on so a report never
describes its own delivery. `{ on: initNetwork, all: true }` tunes it. The
panel never imports the module — you hand it in — so a page that records
nothing carries nothing. From the script tag it is `data-network`, which is
the same switch.

## Performance and storage

Two questions a report almost never answers and almost always needs to: was it
slow, and what state was the browser in? `bugbottle/perf` answers both without
bundling `web-vitals`. It is a separate entry point and opt-in, and it should
be called as early as your app can manage — ideally in the same module that
mounts the panel.

```ts
import { initPerf } from "bugbottle/perf";

const stop = initPerf();
```

The observers are created with `buffered: true`, so the LCP that was painted
while your application was still booting is delivered anyway; the browser's
buffer is finite, which is why "as early as you can" is not a formality.

`report.perf` carries the Web Vitals the browser has already measured, the
milestones from the navigation entry, the long tasks and — on Chromium only —
the JS heap. Every field is optional, because every field is a measurement
that may not have happened, and a figure that was never measured is left out
rather than sent as a zero.

```jsonc
{
  "lcp": 3412,          // milliseconds, the last candidate the browser reported
  "cls": 0.081,         // cumulative layout shift, three decimals
  "inp": 210,           // the worst interaction, in milliseconds
  "ttfb": 128,
  "domContentLoaded": 641,
  "load": 1200,
  "longTasks": { "count": 3, "totalMs": 480 },
  "memory": { "usedMB": 32, "limitMB": 2048 }
}
```

Two simplifications, said plainly because a number in a bug report is only
worth what its definition is. **CLS** here is the sum of every shift that did
not follow a recent input, where the Web Vitals definition takes the worst
session window instead: on a page that shifts repeatedly this reads high
rather than low, which is the safe direction for evidence. **INP** here is the
worst interaction, where the real metric is roughly the 98th percentile: on
the handful of interactions a session usually has these are the same number,
and on a long session this over-reports rather than hides. `first-input` is
observed too: when no usable `event` duration has arrived, `inp` falls back to
its input delay (`processingStart - startTime`), not its duration through
presentation. Usable event timing always takes precedence, regardless of
observer callback order. Missing, non-finite or negative interaction timings
are ignored. This fallback is FID, not a full INP measurement.

`report.storage` says what was in the browser's stores at the moment the
report was written — not when `initPerf` ran, because what matters is the
state the reporter was actually in.

```jsonc
{
  "local": [{ "key": "theme", "length": 4 }, { "key": "authToken", "length": 132 }],
  "session": [{ "key": "cart", "length": 7 }],
  "cookies": ["session", "consent"],
  "values": { "tenant": "acme" }
}
```

**Key names and value lengths, never values, and cookie names without cookie
values.** That a key called `authToken` is present and 132 characters long is
usually the whole answer to "why was I logged out"; its contents are the
session itself, and a bug report is not a place to put one. The one exception
is `values`, and it is opt-in per key:

```ts
initPerf({
  allowValues: ["tenant", "featureFlags"],  // nothing travels unless it is named here
  maxKeys: 50,                              // keys listed per store; 50 is also the ceiling
  storage: false,                           // measure the timings only
  vitals: false,                            // snapshot the storage only
});
```

`allowValues` looks each name up in `localStorage` first and then
`sessionStorage`, and clips what it finds to 200 characters. A cookie value is
never included, whatever the allow-list says. Run `scrubReport` over the report
as well if the allow-listed keys can hold anything written by a person: the
scrubber redacts `storage.values` and the cookie names, and leaves the key
names and lengths alone, since those are the shape of the store and the point
of the snapshot.

`buildReport` attaches both blocks on its own while `initPerf` is measuring, as
`perf` and `storage`; pass `includePerf: false` to leave them out of one
report. `toMarkdown` renders a "Performance" table and a collapsed "Storage"
block. `initPerf` returns the `stop()` that disconnects the observers and
unregisters both — the same thing `resetPerf()` does. The ready-made panel
takes it the same way the network log is taken: `perf: initPerf` on
`mountBugbottle` starts it on mount and stops it on `destroy()`, and
`{ on: initPerf, storage: false }` tunes it. In the one-script-tag build it is
`data-perf` on the script tag, which is the same switch.

## Replay with rrweb

If your application already records with [rrweb](https://github.com/rrweb-io/rrweb),
the half-minute before the reporter opened the panel can travel with the
report. `bugbottle/rrweb` is an adapter and not a recorder: rrweb is not a
dependency and is never imported here, so you hand your own `record` in, the
same way you hand the screenshot renderer in.

```ts
import { record } from "rrweb";
import { attachRrweb } from "bugbottle/rrweb";

const stop = attachRrweb(record);                       // 30 s, 512 KiB
// or
attachRrweb(record, { seconds: 15, maxBytes: 256 * 1024 });
```

### Please read this part too

A replay is a recording of a person using your software: what they typed, what
they had on screen, in what order and how long it took them. Everything the
["Please read this part"](#please-read-this-part) section says about
screenshots applies here, and applies twice — a screenshot is one moment and a
replay is all of them. Turn this on for your own staff, on your own staging
environment, or on an application whose users have been told; do not turn it on
quietly on a page that shows one person's data to another.

Two specifics worth knowing before you do.

`scrubReport` does not look inside a replay. The scrubber works field by field
over a report it understands, and rrweb's event payload is somebody else's
format — walking it and rewriting strings would corrupt the recording as often
as it redacted anything. **rrweb's own masking is the whole control here.**
This adapter therefore sets `maskAllInputs: true` unless you override it, and
maps the markers you already use for screenshots onto rrweb's selectors:
`data-bugbottle-mask` becomes `maskTextSelector`, and `data-bugbottle-block`
becomes `blockSelector` alongside `data-bugbottle`, so the panel never films
itself. Everything else rrweb offers — `maskTextClass`, `maskInputFn`,
`ignoreClass` — goes through `recordOptions`:

```ts
attachRrweb(record, { recordOptions: { maskTextClass: "sensitive" } });
```

And the receiver has the last word. `handleReport` takes `replay: "drop"`,
which throws the recording away before anything is scrubbed, deduplicated,
stored or rendered — the setting for a deployment whose client has rrweb wired
up before its storage policy is decided.

### How the buffer holds thirty seconds

rrweb emits events for as long as it runs, and a report wants the recent past
only. The adapter asks rrweb for a fresh full snapshot every ten seconds
(`checkoutEveryNms`), and a full snapshot is the only place a recording can be
cut: everything after one is a diff against it, so dropping events out of the
middle leaves something that will not play. The buffer therefore keeps whole
checkout groups and drops the oldest — first when it is entirely outside the
window, then again while the serialised buffer is over `maxBytes`. Time trimming
keeps the newest group, so when the byte cap permits, `seconds` is a floor and
not a promise: you get at least what you asked for, up to ten seconds more,
and less than that only in the first seconds after the page loaded.

If the newest checkout group exceeds the cap, whether from one large snapshot
or its accumulated incremental events, the adapter releases the whole group.
Its dependent events are discarded until a fresh full snapshot fits the cap.
The next checkout's viewport metadata is kept with that snapshot and counts
toward the same cap; metadata alone is never attached as a replay.
An oversized checkout is omitted rather than retained indefinitely, and no
truncated or orphaned incremental replay is attached.

`buildReport` attaches the buffer on its own while `attachRrweb` is recording,
as `replay: { events, seconds }`; pass `includeReplay: false` to leave it out
of one report. `attachRrweb` returns the `stop()` that stops the recorder,
empties the buffer and unregisters it — the same thing `resetRrweb()` does.

On the server, `normaliseReplay` keeps the events that are objects with a
numeric `type` and `timestamp`, strips null bytes, recomputes `seconds` from
what survived, and drops the whole replay when it serialises to more than
`MAX_REPLAY_BYTES` (1 MB). That cap and `maxBytes` are both UTF-8 bytes, not
characters: a recording of a page written in Chinese weighs up to three times
its length. `toMarkdown` prints one line — `Replay: 240 events
over 32 s (attached)` — because the events are for a player and not for a
reader. `store` writes them with the rest of the report; no sink uploads them
anywhere.

The one-script-tag build does not carry this. Without a bundler there is no
`record` to hand in, and the adapter is three lines for anybody who has one.

## Feeding reports to an agent

A report with a selector, the element's text, the page path and the last few
console errors is usually enough context for a coding agent to find the code
and propose a fix without a conversation. A pattern that works well: store
reports as they arrive, and have a scheduled agent session each morning pull
yesterday's, group them by application, and present them for a yes / no / how
decision — then let it carry on from the ones approved. The reporter never
had to describe where the button was; the payload already says.

`toMarkdown` from `bugbottle/server` renders a report for exactly that — or
for a GitHub issue, a Slack message, an email:

```ts
import { toMarkdown } from "bugbottle/server";

const body = toMarkdown(payload, {
  facts: { App: "checkout 1.4.2", User: user.id },
  screenshotUrl: await storeScreenshot(screenshot), // your private route
});
```

~~~markdown
## Bug: The save button does nothing

The save button does nothing

| | |
|---|---|
| Type | Bug |
| Contact | anna@example.com |
| Page | `/orders/42?tab=notes` |
| Viewport | 1440x900 |
| Browser | Mozilla/5.0 … |
| Last console entry | 2026-09-07T08:12:31.004Z |
| App | checkout 1.4.2 |

### Element pointed at

- `form#checkout > button:nth-of-type(2)` — "Save order" (type="submit") at 912,640 118×36

<details><summary>Console (1 entry)</summary>

```text
2026-09-07T08:12:31.004Z [error] TypeError: x is not a function
```

</details>
~~~

## Screenshots

`captureScreenshot` takes a *renderer* rather than importing one. A bundler
resolves every import it can see, optional or not, so a built-in import of
`html-to-image` would make it a hard dependency for every application —
including the ones that never take a picture.

`bugbottle/html-to-image` is the ready-made renderer. It loads the library with
a dynamic `import()`, so a bundler that splits code keeps it out of your page:
the import costs a few hundred bytes at most, and the library itself, about
5.3 kB gzipped, is downloaded when the first picture is taken. A form of your own
decides when that is; the ready-made panel takes one as it mounts, whenever the
report type it starts on asks for a picture. If the download fails, the report
goes without a picture, and so may every later one until the page is reloaded:
Chrome remembers a failed `import()` and does not ask the network again. A
bundler that writes a single file (esbuild without `--splitting`, for one) puts
the library in it, as before, and then there is no download to fail.

Any function with the same shape works in its place:

```ts
type ScreenshotRenderer = {
  (
    root: HTMLElement,
    options: { filter: (node: Node) => boolean; pixelRatio: number },
  ): Promise<string>; // PNG data URL
  load?: () => Promise<unknown>;
};
```

If yours has something to download first, put that on the function as `load`.
`captureScreenshot` awaits `load()` before it masks the page, so the fields are
not shown as bullets while the network is slow.

The capture renders from the DOM, not from the screen, so it can only ever
show the page the reporter is on — never another tab, another window, or the
desktop behind it. That is a deliberate limit rather than a missing feature.

What the reporter typed is hidden before the picture is taken; see
[Masking](#masking).

### Choosing what the picture shows

"The total is wrong" is quicker to triage with a picture of the total than with
a picture of the whole checkout — and a picture of the total is also a picture
of less of everything else on the screen. `bugbottle/region` lets the reporter
choose:

- **Whole page** — `captureScreenshot`, as always.
- **Select area** — a dimmed overlay covers the page and the reporter drags a
  rectangle with a mouse, a pen or a finger. Enter takes the visible part of the
  page, which is the keyboard's way through; Escape cancels. A drag smaller than
  8 CSS pixels a side is a stray click and is ignored.
- **Pick element** — the element under the pointer is outlined, and a click (or
  Enter on a focused control) takes a picture of its box with 8 pixels of the
  page around it. `picker` makes [every element reachable from the
  keyboard](#from-the-keyboard). The element's description — selector, tag, text, rectangle —
  comes with it, the same `ElementRef` [`pickElement`](#pointing-at-the-element)
  resolves with.

```ts
import { htmlToImage } from "bugbottle/html-to-image";
import { captureArea, captureElement } from "bugbottle/region";
import { buildReport, sendReport } from "bugbottle";

const shot = await captureArea(htmlToImage); // null when the reporter pressed Escape
if (shot) {
  await sendReport(endpoint, buildReport({
    type: "bug",
    message,
    screenshotDataUrl: shot.dataUrl,
    screenshotRegion: shot.region,
  }));
}
```

The page is rendered the usual way — from the DOM, masked — and the rectangle
is cut out of it on a canvas. The render is at the device's pixel ratio, so a
crop on a 2x screen is as sharp as what the reporter saw, lowered when the
whole page at that ratio would pass the 16 megapixels Safari on iOS allows a
canvas. A very long page can need less than a tenth of the scale to fit. The scale is read back off the rendered picture rather than assumed, so
a renderer that had to settle for less still crops the right pixels. A crop
that is still over the size limit is halved, then quartered, before it gives up
with `ScreenshotTooLargeError`, exactly as a whole page does.

`annotate: true` draws the rectangle on a picture of the whole page instead of
cutting it out — the reader sees where on the page it was, at the cost of the
page being in the picture:

```ts
const shot = await captureElement(htmlToImage, { annotate: true });
```

Every function takes a `signal`, and resolves with null when it is aborted, as
it does on Escape. The overlay carries `data-bugbottle`, so it is never in a
picture; it is a dialog named by its instruction, it takes focus while it is up
and gives it back afterwards, its outline is a white line on a dark one so it
shows on any page, forced colours redraw it with the system palette, and
nothing on it moves, so there is nothing for `prefers-reduced-motion` to turn
off. `instructions` replaces the English line on it — the panel passes the
reporter's language.

What arrives on the report is a `screenshotRegion` beside the picture:

```jsonc
"screenshotRegion": {
  "mode": "element",                                      // or "area"
  "rect": { "x": 912, "y": 1640, "width": 134, "height": 52 },  // page CSS pixels
  "viewport": { "x": 912, "y": 240, "width": 134, "height": 52 },
  "selector": "form#checkout > button:nth-of-type(2)",   // element mode only
  "annotated": true                                       // only with annotate
}
```

It is only ever sent beside a picture, and the server drops it whenever the
picture is dropped (`screenshot: "drop"`, or a picture that fails its PNG
check). A whole-page picture has none, so a report from before 1.1 looks
exactly as it did.

**The panel** takes the function as `region`, the same seam as `annotate`:
one row of four buttons — None, Whole page, Area, Element — takes the place of
the screenshot box, so there is one way to choose the picture rather than two.
None is pressed until something else is (or until the report type is one
`screenshotFor` attaches a picture to), and the line about what the picture
shows appears only once there is one. Area and Element step the panel aside
while the reporter works on the page, the pressed button says which one the
attached picture came from, and Element also attaches the element, so the
separate "Point at the element" button is not rendered beside the row. Without
`region` the panel keeps the box and the button exactly as in 1.0.

```ts
import { mountBugbottle } from "bugbottle/ui";
import { htmlToImage } from "bugbottle/html-to-image";
import { captureRegion } from "bugbottle/region";

mountBugbottle({ endpoint, screenshot: htmlToImage, region: captureRegion });
// or outline the choice on the whole page:
mountBugbottle({ endpoint, screenshot: htmlToImage, region: { on: captureRegion, annotate: true } });
```

**The form adapters** stay headless: call `captureArea` or `captureElement`
from your own button, hide your form while it runs, and hand the result to
`attachScreenshot`, which puts the picture, the region and a picked element on
the form state (`screenshotRegion` is on it beside `screenshot`). A cancelled
selection is `null` and changes nothing.

Resetting the form, opting out of screenshots, attaching another picture or
destroying the store invalidates pending whole-page captures. Their late success
or failure cannot change the current attachment or submission status. A fresh
capture can start after reset.

`submit()` does not wait for a picture. Called while the status is `capturing`, it
sends the report without that picture, so disable your send button until the
capture is done if the picture matters. Once the report is sent or queued, the
pending capture is dropped. When the message was empty or the delivery failed, the
draft stays and so does the capture: the picture lands on the form without
changing the status and is in the next attempt. A render that fails during a
delivery turns `includeScreenshot` off and leaves the status to the delivery.

```tsx
const form = useBugReport({ endpoint, screenshot: htmlToImage });
<button onClick={async () => form.attachScreenshot(await captureArea(htmlToImage))}>
  Select area
</button>
```

The script-tag builds do not carry `bugbottle/region`: they ship no renderer,
so a page using them is already passing one to `mount` from its own code, and
can import the module from jsDelivr the same way
(`https://cdn.jsdelivr.net/npm/bugbottle@1/dist/region.js` is plain ESM).

Two browser limits are worth knowing. Safari renders `html-to-image`'s SVG
pictures less faithfully than Chromium and Firefox — web fonts and images can
be missing from the first render — and a crop inherits whatever the render
got wrong. And `position: fixed` content is drawn where it sits relative to the
top of the page rather than where it was on screen after a scroll — that is how
`html-to-image` lays it out — so an area selected over a sticky header further
down the page may not show the header, and a fixed or sticky element picked
after a scroll may be cut from the wrong place. `annotate: true` has the same
limit; on such pages, the whole page is the safer mode.

### Marking the picture

A screenshot of the whole page rarely says which part of it is wrong. The
reporter can mark it before sending: a rectangle to point at something, an
arrow to point from somewhere, and a blur.

The blur is the privacy tool as much as the marking one. It does not put a
frosted rectangle over the region — it reads those pixels back out of the
canvas, averages them in 12-pixel blocks and paints the averages on top, so
the original pixels are gone from the exported PNG. Whoever receives the
report cannot recover what was under it. That is the tool to reach for when a
picture caught a customer name the masking rules did not know about. The
region is rounded outwards to whole pixels before it is averaged, so a drag
covers a fraction of a pixel too much rather than a fraction too little.

In the ready-made panel it is a button, "Edit picture", that appears once a
picture is attached; it opens a toolbar and the canvas in place of the
preview. The panel does not import the annotator — you hand it in, the way you
hand in a screenshot renderer, a scrubber or a signer, so that a panel nobody
marks a picture in does not ship a canvas editor:

```ts
import { mountBugbottle } from "bugbottle/ui";
import { createAnnotator } from "bugbottle/annotate";

mountBugbottle({ endpoint: "/api/feedback", screenshot: htmlToImage, annotate: createAnnotator });
```

Leave `annotate` out (or pass `false`) and nothing on screen leads to an
editor. The script tag is the build that carries everything, so it wires the
annotator up for you and `data-annotate="off"` is how you switch it off there.
Sending with the editor still open keeps the marks: the picture is folded back
into the report either way, so a blur cannot be lost by skipping "Done".
Escape in the editor leaves the editor rather than the panel — it is the way
out that drops the marks nobody confirmed, puts the preview back and returns
focus to "Edit picture"; while a mark is being drawn it still abandons that
mark, and with the editor closed it still closes the panel.

With your own form, use the annotator directly. It is its own entry point,
about 1.6 kB gzipped, and it draws on a canvas you supply:

```ts
import { createAnnotator } from "bugbottle/annotate";
import { buildReport, sendReport, captureScreenshot } from "bugbottle";
import { htmlToImage } from "bugbottle/html-to-image";

const picture = await captureScreenshot(htmlToImage);
const annotator = createAnnotator(canvas, picture);
await annotator.ready; // the canvas is now the size of the picture

toolbar.onclick = (e) => annotator.setTool(e.target.value); // "rect" | "arrow" | "blur"
undoButton.onclick = () => annotator.undo();

// When the reporter is finished, the marked picture is the attachment.
const report = buildReport({
  type: "bug",
  message: message.value,
  screenshotDataUrl: annotator.toDataUrl(),
});
await sendReport("/api/feedback", report);
```

`createAnnotator(canvas, dataUrl, options)` takes `tool`, `colour` (defaults
to the computed `--bb-primary`), `lineWidth`, `blockSize` and an `onChange`
called with the number of marks. It returns `ready`, `setTool`, `getTool`,
`undo`, `clear`, `count`, `toDataUrl` and `destroy`. `ready` always settles:
it resolves once the picture is drawn, rejects if the data URL will not load,
and rejects if `destroy()` runs before the picture has decoded — a destroyed
editor never draws the late picture, and that rejection is not reported as
unhandled if nothing awaits it. Drawing is by pointer, so
a mouse, a pen and a finger all work. A mark belongs to the pointer that began
it: a second finger neither changes nor finishes it, and the right and middle
buttons start nothing. A drag the browser takes away (`pointercancel` or
`lostpointercapture`) drops the unfinished mark and keeps the finished ones, and
so does `destroy()` in the middle of one. Backspace or Delete undoes and Escape
abandons the mark being drawn — with nothing being drawn the key is left to
travel, so the form around the canvas can decide what it means. Nothing in it is a string the reporter reads,
so it needs no locale of its own — the panel supplies the labels around it.

## Receiving a report

`handleReport` is the whole endpoint. It validates every field with the helpers
below, optionally scrubs, decides what happens to the screenshot, stores the
report and runs the sinks you configured — and answers with a `Response`:

```ts
import { handleReport, toResend } from "bugbottle/server";

export const POST = (req: Request) =>
  handleReport(req, { sinks: [toResend({ apiKey, from: "bugs@acme.com", to: "team@acme.com" })] });
```

That works unchanged in a Next.js route handler, Hono, Cloudflare Workers, Bun
and Deno: they all speak the web `Request`. The [local Workers example](https://github.com/mahope/bugbottle/tree/main/examples/workers)
tests the packed public export in `workerd` without `nodejs_compat`, including
storage and native WebCrypto signature verification. Import named portable
helpers so your bundler can discard Node-only exports: `fileStore` requires
Node filesystem APIs, SMTP requires Node sockets/TLS, and Express/Fastify
adapters target Node request streams. The receiver, validators, Markdown,
fingerprinting and HTTP sinks use Web APIs; your store must fit your runtime.
Nothing about it is magic, and everything is an option:

```ts
export const POST = (req: Request) =>
  handleReport(req, {
    authorize: async (r) => Boolean(await getUser(r)),     // false → 401
    maxBodyBytes: 4 * 1024 * 1024,                         // over it → 413
    bodyTimeoutMs: 15_000,                                 // slower than that → 408
    scrub: true,                                           // redact on the way in
    screenshot: async (bytes) => await putPrivate(bytes),  // returns a URL
    store: async (report, screenshot) => await db.reports.insert(report),
    sinks: [toGithub({ token, owner: "acme", repo: "app", labels: ["bug"] })],
    sinkTimeoutMs: 10_000,                                 // a hung sink is a failed sink
    onSinkError: (err) => logger.warn({ err }, "sink failed"),
    cors: "https://app.acme.com",                          // answers OPTIONS too
    rateLimit: { limit: 20, windowMs: 60_000 },
    dedupe: { windowMs: 60_000 },                          // the same report twice → 200
  });
```

Only a `POST` carries a report: anything else is answered with `405`, and an
`OPTIONS` preflight is answered before that when `cors` is set — reflecting the
`Access-Control-Request-Headers` the browser asked for, so your own header
(a CSRF token, a tracing id) needs no configuration here. Every answer that
carries `Access-Control-Allow-Origin` carries `Vary: Origin` beside it, so a
shared cache in front of the endpoint cannot hand one origin's answer to
another; a `respond` of your own that already varies on something keeps it.

The body is bounded in two directions. `maxBodyBytes` is counted on the stream
as well as read from `content-length`, which is a claim rather than a fact, and
`bodyTimeoutMs` (15 s by default) bounds the whole read, so a sender that
dribbles one byte at a time is answered with `408` instead of holding the
connection open. `sinkTimeoutMs` (10 s by default) does the same for a
delivery: a sink that has not answered by then is abandoned and counted in
`sinkErrors` and `onSinkError` exactly like one that threw, and the sink is
handed an `AbortSignal` in its context that it can pass to `fetch`.
`toResend`, `toWebhook`, `toGithub` and `toLinear` forward that exact signal
to their HTTP request, including response-body consumption. Webhooks also read
successful response bodies before completing delivery. A timeout still
allows later sinks to run. The direct helpers `sendReportEmail`,
`sendReportWebhook`, `createGithubIssue` and `createLinearIssue` also accept
an optional `signal: AbortSignal`; an already-aborted signal rejects before
calling `fetch`. Omitting it preserves delivery without cancellation.
An injected `fetch` must honor the signal for both the request and its body.

`store` receives a `ValidatedReport` — `{ type, message, context, console,
elements, breadcrumbs, network, extra, receivedAt }`, plus `contact` when the
form asked for one and the reporter answered — and the decoded PNG when
there was one. `extra` is every top-level key the client sent that bugbottle
does not know about, so a tenant id or a build number arrives without a schema
change; strings are clipped to 500 characters, numbers and booleans pass, and
nested objects are dropped, as are `__proto__`, `constructor` and `prototype`,
which mean something to the language rather than to you. The reply is
`201 { id }` when `store` returned an
id and `202 {}` when it did not; `respond` replaces it.

`screenshot` decides what happens to the picture: `"keep"` (the default) hands
the bytes to `store` and to the sinks, `"drop"` never decodes it, and a
function stores it and returns a URL that reaches `toMarkdown` and the sinks as
`screenshotUrl`. Only `"keep"` hands bytes on — with a function, `store` and
the sinks see the URL and no bytes, so the same picture is never both uploaded
and attached. A rejected picture never fails the report, and neither does a
storage bucket that is down: a `screenshot` function that throws reaches
`onError` and the report is stored and delivered without a `screenshotUrl`.

`rateLimit` counts in memory by default, so it is per instance: fine per
serverless isolate against one looping browser, and not a shared limit across a
fleet — see *Running more than one instance* below when it has to be.

The key is the caller's address, and which address that is is a decision you
have to make. A web `Request` carries no peer address, so hand in the one your
runtime knows as `remoteAddress` — `expressHandler` reads
`req.socket.remoteAddress` for you, and the inbox example passes the same
socket — and then say with `trustProxy` whether a forwarding header may name
somebody else instead:

```ts
handleReport(request, {
  remoteAddress: req.socket.remoteAddress,
  // false (the default) — the connection address alone
  // true               — the last entry of X-Forwarded-For
  // { hops: 2 }        — two entries in from the right
  // { header: "CF-Connecting-IP" } — a header the platform writes itself
  trustProxy: true,
  rateLimit: { limit: 20, windowMs: 60_000 },
});
```

`true` reads the **last** entry of `X-Forwarded-For`, because that is the hop
the nearest proxy appended and so the only one it wrote itself; everything to
the left of it was written further out, up to and including the caller. Count
the proxies you actually control and set `hops` to that number — a CDN in front
of your own load balancer is `{ hops: 2 }`. A chain shorter than `hops` falls
back to the connection address rather than reaching further left.

**Be honest with yourself about which way you would rather be wrong.** Too
little trust puts every visitor behind the proxy in one bucket, so the limit is
20 a minute for the whole site instead of per client; too much trust lets any
caller pick their own key with one header and never meet the limit at all. The
default is the first of those, because a shared bucket is a limit that is too
strict and a trusted header nobody sets is no limit whatsoever.

The key is clipped to 64 characters and the bucket map is capped at 10 000
entries (expired buckets evicted first, then the oldest) so that a forged
header cannot grow the map. Better still, count something you issued — your own
`key` is handed the resolved address as its second argument:

```ts
rateLimit: {
  limit: 20,
  windowMs: 60_000,
  key: (req, address) => sessionIdFrom(req.headers.get("cookie")) ?? address,
}
```

`dedupe` does not use the address at all: it keys on the report, not on who
sent it. `trustProxy` changes the rate limit and nothing else.

`dedupe` answers a repeat of the same report with `200 { id, duplicate: true }`
— the id of the first one — without running `store` or the sinks again. What
counts as the same report is `fingerprint(report)` from `bugbottle`: the type,
the message and the first console error, hashed. The client computes it the
same way from the same function, so a fingerprint written down by a sink means
the same thing on both sides. It is compared after scrubbing, so two reports
that differ only in what was redacted are one report. Pass `key` to decide for
yourself. Like the rate limit it is in memory by default, so it is per
instance: it stops one browser sending the same crash forty times, not two
instances behind a load balancer storing it twice. *Running more than one
instance* is how you make it the second thing.

With the built-in in-memory dedupe, overlapping requests with the same effective
key wait for one storage and sink attempt. The first request keeps its normal
201 (or 202 without an id, or custom `respond`) response; waiters receive
200 `{ id, duplicate: true }`, omitting `id` when none was stored. If that
attempt fails before storage completes, waiters receive 500 too, and a later
retry can try again. Sink failures retain the normal stored-report behavior.
The expiry window starts when storage succeeds; in-flight entries are released
when the attempt finishes or fails. Different keys run independently.
This coordination is process-local and applies only without `dedupe.store`.
The shared-store interface is unchanged: its separate `get` and `set` calls do
not provide atomic cross-process deduplication.

For Express, `expressHandler` builds the `Request` and writes the `Response`
back:

```ts
import express from "express";
import { expressHandler, toWebhook } from "bugbottle/server";

app.post(
  "/api/bug-report",
  express.json({ limit: "5mb" }),
  expressHandler({ sinks: [toWebhook({ endpoint: process.env.SLACK_WEBHOOK_URL!, format: "slack" })] }),
);
```

It reads an already-parsed `req.body` when a parser ran and the raw stream when
none did, so `express.json()` is convenient rather than required. A raw stream
is counted against `maxBodyBytes` as it arrives: over the ceiling the adapter
answers `413` and calls `req.destroy()` rather than buffering the rest of a
body it has already refused. Both adapters also apply `bodyTimeoutMs` (15 s
by default) to the entire unparsed stream read, including pauses between
chunks. A deadline produces `408` with `{ "error": "Report took too long to
arrive" }` while the response is writable, then closes the stream after the
response finishes. Timers and iterators are released on completion or failure.
When Express middleware or Fastify's content-type parser reads the body before
the adapter runs, that read's deadline remains the host framework/server's
responsibility; configure its request/body-parser timeouts separately.

Fastify gets [`fastifyHandler`](#fastify), the same translation for a Fastify
route. Its two traps are sharper than these two, because its body parser cannot
be left out — read the page before signing a route or shipping screenshots.

A [NestJS](#nestjs) app needs no adapter of its own: its default platform is
this one, so `@Req()` and `@Res()` are the pair above. Its parser is the trap —
100 kB by default, and 413-ing a screenshot before the route is entered.

### Knowing what it decided

An endpoint that refuses a report says so to the browser and to nobody else.
`onDecision` is the other half: one call per request, with what was decided and
why, so an audit line or a metric costs no response parsing.

```ts
handleReport(request, {
  store,
  onDecision: (decision) => {
    console.log(JSON.stringify({ event: "bugbottle.decision", ...decision }));
  },
});
```

```json
{"event":"bugbottle.decision","id":"9d1c…","status":201,"reason":"stored",
 "address":"203.0.113.7","fingerprint":"a41f…","at":1757260800000}
```

The `reason` is one closed set of words, and it is what the handler actually
answers rather than a catalogue of HTTP:

| `reason` | Status | What happened |
|---|---|---|
| `stored` | 201 | The report went through and `store` gave it an id. |
| `accepted` | 202 | It went through with no `store` to name it. |
| `duplicate` | 200 | The same fingerprint, inside the `dedupe` window. |
| `not-post` | 405 | Something that was never a report. |
| `rate-limited` | 429 | The caller over its `rateLimit`. |
| `unauthorised` | 401 | `authorize` said no. |
| `too-large` | 413 | A body over `maxBodyBytes`. |
| `timeout` | 408 | A body that stopped arriving inside `bodyTimeoutMs`. |
| `bad-signature` | 401 | The `signature` check did not verify. |
| `invalid` | 400 | Malformed JSON, or a report with nothing written in it. |
| `error` | 500 | Something unexpected. `onError` has already seen it. |

Every answer goes through it, a `respond` of your own included — the `status`
is read back off the response that went out, so a custom `204` is logged as
`204` and not as the `201` it replaced. The one request it says nothing about
is the CORS preflight, which decides nothing about a report.

`address` is the caller as `trustProxy` resolves it, which is the same address
the rate limit counted against: the connection by default, the trusted
forwarding header when you have said one may name the caller, and `"unknown"`
when nothing could establish either. `fingerprint` is there once there is a
valid report to fingerprint — the same `fingerprint(report)` the client and
`dedupe` compute — so two lines about the same report tie together.

**A decision carries no report.** No message, no contact line, no picture, no
console. That is deliberate: an audit line is written where logs are kept and
copied where logs are shipped, and a bug report is somebody's data. If you want
the report in a second place, that is what `store` and the sinks are for.

A hook that throws is caught, passed to `onError` and forgotten. The answer is
already decided by then, and an audit sink being down is not the reporter
losing their report.

Receiver `onError` and `onSinkError` callbacks are diagnostic observers.
Synchronous exceptions they throw are ignored, including in Express/Fastify
adapter diagnostics and fail-open shared-store paths. They cannot replace the
original error, change the response, or stop later sinks. If `onDecision`
throws, `onError` receives that error once; even if it throws too, the original
decision and response stand. These callbacks are synchronous; returned promises
are not awaited. Functional hooks such as `store`, `authorize` and `respond`
retain their normal failure handling.

### A directory of files

`store` is a function you write, and for a great many deployments the function
you write first is "put it on the disk". `fileStore` is that written once:

```ts
import { fileStore, handleReport } from "bugbottle/server";

const reports = fileStore({ dir: "./reports", maxReports: 2000 });

export const POST = (req: Request) =>
  handleReport(req, { store: reports.store, rateLimit: { limit: 20, windowMs: 60_000 } });
```

One JSON file per report, named `<arrival time>-<id>.json` so the directory
sorts by age, with the decoded PNG beside it as `<id>.png`. The split keeps the
JSON readable — a megabyte of base64 in the middle of a file makes it
unopenable — and deleting a report is deleting two files nobody has to parse.
`maxReports` (2000 by default) deletes the oldest once the directory is over
it, because an inbox with no ceiling is a disk that fills; `0` switches that
limit off, which is a decision about a disk rather than a default.
`maxTotalBytes` (500 MB by default) is the same rule for what the reports weigh,
JSON and pictures together, because two thousand reports with a screenshot each
can be several gigabytes. Both are applied after every write, and whichever is
hit first deletes the oldest reports until the directory is inside it again. The
newest report is always kept, even when it is over `maxTotalBytes` on its own;
`0` switches this one off too.

The built-in 500 MB never costs you reports you already have. If the directory
holds more than that when the store first reads it and you have not set
`maxTotalBytes`, nothing is deleted for its size. The store prints one
`console.warn` per start with the size, the limit and what to set, and the
directory can keep growing until you do; `maxReports` still applies. The store
keeps no record of this: each start looks at the directory again, so once it is
back under 500 MB the next start applies the limit. It also means that a process
stopped between a write and the deletion that follows can leave a directory just
over the limit, and the next start then lifts it. A `maxTotalBytes` you set
always applies, on the first write or `prune()`.

`screenshots: false` keeps the JSON and never writes a picture at all.

Five more calls are there for whoever builds a page over the directory:

```ts
const listed = await reports.list();          // newest first, one small entry each
const found = await reports.read(id, { screenshot: true });
await reports.remove(id);                     // the JSON and the picture
const deleted = await reports.prune();        // retention, and how much it took
await reports.refresh();                      // walk the directory again
```

`list()` answers `{ id, file, title, type, url, receivedAt, screenshot }` per
report — the strings a list shows, without reading every file for them. The
directory is walked once, on the first call that needs it, and kept up to date
by every write and delete after that; `read(id)` then reads exactly the one
file that was asked for, and only fetches the picture when you ask for it.

Entries returned by `list()`, `refresh()` and `read().entry` are independent
snapshots. Editing them cannot change the index, file lookup or retention;
later writes, deletions and refreshes do not update earlier snapshots.

Listings and count retention use `receivedAt`, newest first, regardless of
write completion order (including slower screenshot writes). Equal timestamps
use descending UUID order, consistently after refresh or restart. Unparseable
timestamps sort after dated reports, with the same UUID tie-breaker.

An entry `read` finds nothing behind is dropped from the listing then and
there, so a report deleted by something outside this process stops being a link
that answers 404 for the rest of the run. `refresh()` is the deliberate version
of the same thing: it walks the directory again and answers with what is there
now, which is what to call after a backup is restored underneath the inbox or
when something else has been writing to the directory. It is safe beside a
`store` or a `remove`: what this process wrote or deleted during the walk is
kept as it is. Nothing calls it on its
own — a walk on every request is the cost this index exists to avoid.

A missing directory is an empty inbox. Other directory access errors reject;
a failed `refresh()` leaves the previous index intact. Deletion removes the
PNG first, then the JSON, and only then the index entry. If PNG deletion fails,
the report stays unchanged. If JSON deletion fails after the PNG was removed,
the report stays listed and readable without its picture. `remove()` or
retention can retry the deletion; filesystem errors are returned to the caller.

**Retention.** "Store it like personal data" needs a way to stop storing it.
`maxAgeDays` is how long a report is kept, and `prune()` is what applies it:
everything that arrived longer ago than that goes first, then everything over
`maxReports` or `maxTotalBytes`, JSON and picture together, and the number it
answers with is how many reports went. It is off by default, because how long
you may keep somebody's screenshot is a question about the promise you made them
and the law where they live, not one a library can answer.

```ts
const reports = fileStore({ dir: "./reports", maxReports: 2000, maxAgeDays: 90 });

await reports.prune();                                       // at start
setInterval(() => void reports.prune(), 60 * 60 * 1000).unref();  // and hourly
```

Nothing schedules it for you — a library owning a timer is a library that keeps
a process alive — and the two caps are the only rules a write applies on its
own, so an inbox nobody is posting to only empties if something calls `prune()`
with no request behind it. It is safe to call at any time, including beside a `store`
halfway through a write, and the first call walks the directory, so what an
earlier run left behind is pruned too. A report whose arrival time cannot be
parsed is left alone rather than deleted on a guess, and a file this store did
not name is never touched at all: a directory that also holds a note, a backup
or somebody's export keeps all three. `examples/inbox` is this wired up, with
the interval and a `RETENTION_DAYS` to set.

A queue of unsent reports in the browser has a lifetime of its own and this is
not it: a report `bugbottle/queue` is holding because the endpoint was
unreachable sits in that browser's storage until it is delivered or the queue's
own limits drop it. Retention here is about what has arrived.

Two of its properties are worth saying out loud, because they are the reasons
not to write this yourself:

- **Every write is a rename.** The bytes go to a temporary name and are renamed
  into place, which is atomic within a directory. A process killed halfway
  through four megabytes leaves a `.tmp` file that no listing looks at, never a
  truncated report or half a screenshot.
- **An id is a UUID or it is nothing.** `read` and `remove` take an id that
  came out of a URL, which makes it attacker-controlled text on its way to a
  path. It is matched against the shape `crypto.randomUUID()` writes *before*
  any path is built, so `../../etc/passwd` is answered with `null` rather than
  normalised and hoped about. The picture is checked the same way: what gets
  written under a `.png` name has a PNG signature in its bytes, whatever the
  caller called it, and one that does not is dropped while the report is
  stored — screenshots fail open here as everywhere else.

The JSON write decides whether a report is stored. If it fails, `store` rejects
and adds no index entry. Once the JSON is persisted, a screenshot write or
rename failure is tolerated: `store` returns the report's id, the message stays
readable and listed, and its entry has `screenshot: false`. Failed writes attempt
to remove their temporary file; a cleanup failure can leave a `.tmp` file that
listings ignore. Retrying a successfully stored message is unnecessary even
when its picture could not be saved.

It is a directory, not a database: one process is assumed to be the only thing
writing to it, because the index is held in memory. Two instances over one
volume want the real thing. `examples/inbox` is `fileStore` plus a password, a
list and a detail page, and is the shortest way to see it working.

### Signing requests

An endpoint that anybody can POST to will eventually be found by somebody with
a loop. `bugbottle/sign` puts an HMAC-SHA-256 on the body and `handleReport`
checks it, so the obvious rubbish is refused before a row is written.

Read this paragraph before you turn it on. **A key that ships to a browser is
public.** It is in the bundle, and anyone who opens the network tab or the
JavaScript can copy it. Signing is spam deterrence, not authentication: it
raises the price of posting to your endpoint from "curl in a loop" to "read
their bundle and implement HMAC", and it makes a captured body unusable a
second time. It is worth having beside `rateLimit` and `authorize`. It is not a
reason to skip either of them, and it is no protection at all against somebody
who wants in.

In the browser, pass the signer as `sign` wherever the endpoint is configured
— the hook, the composable, the store, the panel, `sendReport` directly:

```ts
import { createSigner } from "bugbottle/sign";

useBugReport({
  endpoint: "/api/bug-report",
  sign: createSigner({ key: import.meta.env.VITE_BUGBOTTLE_SIGN_KEY }),
});
```

With the script tag, it is one attribute:

```html
<script src="https://cdn.jsdelivr.net/npm/bugbottle@1.3.0/dist/bugbottle.js"
        data-endpoint="/api/bug-report"
        data-sign-key="the-key-your-server-knows"></script>
```

On the server:

```ts
export const POST = (req: Request) =>
  handleReport(req, {
    signature: { key: process.env.BUGBOTTLE_SIGN_KEY! },
    rateLimit: { limit: 20, windowMs: 60_000 },
    store: async (report) => await db.reports.insert(report),
  });
```

The header is `X-Bugbottle-Signature: t=<unix ms>,v1=<hex>`, where the hex is
the HMAC-SHA-256 of `<t>.<body>` — the timestamp, a full stop, and the exact
JSON that was sent. The timestamp is inside the signed message rather than
merely beside it, so moving it to slip past the window breaks the signature.
Any language can verify it: it is a plain HMAC.

Everything about the check is an option:

```ts
signature: {
  key: [newKey, oldKey],   // any key in the list is accepted, which is how you rotate one
  header: "X-Sig",         // default X-Bugbottle-Signature
  maxSkewMs: 5 * 60_000,   // default; the clock may be wrong in either direction
  require: true,           // default whenever `signature` is set
  store,                   // optional; the default is in memory, per instance
}
```

`t` is digits and nothing else — `t=0x1`, `t= 1` and `t=1e12` are bad
signatures, not clever spellings of a timestamp — and the digest is checked
over the characters that arrived rather than over our idea of the same number.

Missing when required, wrong, outside the skew window, or already seen: all
four answer `401 { error: "Bad signature" }`, and they answer it identically,
because telling a caller *which* part they got wrong is telling them how to get
it right.

**What the replay cache actually promises.** Every accepted signature is
remembered until the timestamp it signed ages out of the skew window — which is
later than its arrival, because the window runs in both directions. By default
that memory is a `Map` in the process, bounded at 128 digests per *signed
second* and 640 seconds at a time. The per-second bound is the part worth
understanding: the key is public, so anybody can mint valid signatures as fast
as they can compute HMACs, and against one global ceiling that was a way to
push your reporter's digest out of the cache and post their captured body
again. Making room inside one second means a flood can only displace digests
dated the same second it floods. So the guarantee is: a body captured from an
honest report cannot be replayed at the instance that accepted it, unless the
attacker also floods the exact second that report was signed in — and even then
only within the window, and only at that one instance. Two instances behind a
load balancer do not share the cache, and a serverless isolate that has just
started has an empty one.

Hand in a `signature.store` when that is not enough — several instances, or a
window wider than 640 seconds. It is one of the three seams in *Running more
than one instance* below, and the only one that fails **closed**: a store that
throws answers 500 rather than accept a signature nobody managed to check.
Only a signature that already verified is ever written, so nobody can fill your
store with digests of their own choosing.

Two things will surprise you if nobody says them:

- **A browser without `crypto.subtle` sends the report unsigned.** WebCrypto is
  missing on very old browsers and on any page served over plain HTTP. Nothing
  throws and nothing is queued; the report goes out without the header, and a
  server with `require` on refuses it. Set `require: false` while you find out
  whether that is anybody, and note that a signature which *is* present is
  verified whatever `require` says — a wrong one is a claim, not an omission.
- **The offline queue signs at delivery, not at enqueue.** `bugbottle/queue`
  re-POSTs a finished body with a `fetch` of its own, so it needs the signer
  too: `createQueue({ endpoint, sign })`, the same function you give the form.
  Every attempt — the first one and every retry after a backoff — signs the
  bytes it is about to send with a timestamp made at that moment, so a report
  written during an hour-long outage arrives inside the skew window rather
  than an hour outside it. A queue built without `sign` still posts unsigned,
  and a server with `require` on refuses exactly the reports the queue existed
  to save; that was the shape before 1.0.0 and it is why this is now wired.
  The script tag does the wiring itself: `data-sign-key` beside `data-queue`
  signs the queued reports as well. `mountBugbottle` cannot, because it is
  handed a queue that is already built — pass `sign` to `createQueue` and to
  `mountBugbottle` both.

With Express, mount the signed route **without** a body parser:

```ts
app.post("/api/bug-report", expressHandler({ signature: { key: signKey } }));
```

The signature covers the exact text the browser sent. `express.json()` hands
the adapter an object, which it has to re-serialise, and
`JSON.stringify(JSON.parse(x))` is not `x` — key order, spacing and number
formatting all move, and the HMAC moves with them. Without a parser the adapter
reads the raw stream itself and verifies what actually arrived.

Mount it the other way and every signed report is a 401 that looks exactly like
a forged one. So the adapter says so: the first such request calls `onError`
with a line naming `express.json()`, once per handler, and still answers the
same 401. Give `expressHandler` an `onError` — it is where the explanation
goes.

### Running more than one instance

Three things `handleReport` remembers between requests are a `Map` in the
process: the rate-limit buckets, the dedupe fingerprints and the replay cache.
That is honest and it is per instance. Two containers behind a load balancer
each hand out the whole allowance, store the same crash twice and keep separate
replay caches, and a serverless isolate that has just started remembers
nothing at all.

Each of them is a seam, and nothing is bundled: the store is your client, and
its methods may be synchronous or return promises.

```ts
// Redis-shaped, but any key-value store with a TTL does. `redis` here is
// whatever client you already have; bugbottle does not depend on one.
handleReport(req, {
  rateLimit: {
    limit: 20,
    windowMs: 60_000,
    store: {
      // Count this request and answer with the total inside the window.
      hit: async (key, windowMs) => {
        const count = await redis.incr(`bb:rl:${key}`);
        if (count === 1) await redis.pexpire(`bb:rl:${key}`, windowMs);
        return count;
      },
    },
  },
  dedupe: {
    windowMs: 60_000,
    store: {
      // Anything `get` answers with is a duplicate; expiry is the store's job.
      get: async (key) => {
        const value = await redis.get(`bb:dup:${key}`);
        return value === null ? undefined : (JSON.parse(value) as { id?: string });
      },
      set: async (key, entry, expiresAt) =>
        void (await redis.set(`bb:dup:${key}`, JSON.stringify(entry), "PXAT", expiresAt)),
    },
  },
  signature: {
    key: process.env.BUGBOTTLE_SIGN_KEY!,
    store: {
      has: async (digest) => (await redis.exists(`bb:sig:${digest}`)) === 1,
      // `expiresAt` is the epoch millisecond the signature stops being
      // acceptable anyway, so it is exactly how long the row needs to live.
      add: async (digest, expiresAt) =>
        void (await redis.set(`bb:sig:${digest}`, "1", "PXAT", expiresAt)),
    },
  },
});
```

All three are called `store`, inside `rateLimit`, `dedupe` and `signature`.
`HandleReportOptions.store`, the top-level one that persists a report, is a
different option.

**Two of them fail open and one fails closed, and that is deliberate.** A
rate-limit store that throws lets the report through: refusing an honest
reporter with a `429` because Redis blinked loses the one report that was worth
having, and the error reaches `onError` so you find out. So does one whose
`hit` answers with anything but a finite number — `"3"`, `null`, nothing at
all — because `"3" > 30` is false and so is `NaN > 30`, and a limit switched
off in silence is worse than one that says so. A dedupe store that
throws lets it through as well, on both halves — a duplicate costs a row and an
email, a refusal costs the report — and so does one whose `get` answers with
something that is not an entry, since a raw unparsed value taken at face value
would make every report a duplicate. A signature store that throws answers `500`,
because the alternative is accepting a signature nobody managed to check
against what has already been seen, which is exactly the replay the cache
exists to stop.

Nothing else in `handleReport` keeps state between requests, so with all three
handed in, a fleet answers as one endpoint. Give each of them a key prefix of
its own, as above, and let the store expire the rows: every write says when it
stops mattering.

### The manual path

If you want to see and control every step — or you already have a handler —
call the validators yourself. This is the same sequence `handleReport` runs:

```ts
import {
  decodeScreenshotDataUrl,
  InvalidScreenshotError,
  isReportType,
  normaliseConsole,
  normaliseContext,
  normaliseElements,
  normaliseMessage,
} from "bugbottle/server";

export async function POST(req: Request) {
  const user = await getUser();           // your auth
  if (!user) return new Response(null, { status: 401 });

  const payload = await req.json();
  const message = normaliseMessage(payload.message);
  if (!message) return Response.json({ error: "Write a message first" }, { status: 400 });

  const type = isReportType(payload.type) ? payload.type : "other";
  const context = normaliseContext(payload.context);
  const console = normaliseConsole(payload.console);
  const elements = normaliseElements(payload.elements);

  let screenshot: Uint8Array | null = null;
  try {
    if (payload.screenshotDataUrl) {
      screenshot = decodeScreenshotDataUrl(payload.screenshotDataUrl);
    }
  } catch (err) {
    // A rejected picture must not fail the report — the message is the
    // valuable part.
    if (!(err instanceof InvalidScreenshotError)) throw err;
  }

  const { id } = await save({ userId: user.id, type, message, context, console, elements, screenshot });
  return Response.json({ id }, { status: 201 });
}
```

This too works unchanged in a Next.js route handler, Hono, Cloudflare Workers,
Bun, Deno, or anything else built on the web `Request`. For Express, read
`req.body` instead.

The helpers never trust the browser. `normaliseMessage` and `normaliseContext`
trim, clip and strip null bytes (which Postgres refuses). `normaliseConsole`
drops anything that is not a well-formed entry and keeps the most recent 50;
`normaliseElements` does the same for pointed-at elements, keeping at most 10,
and `normaliseScreenshotRegion` keeps a region only with a known mode and a
rectangle of finite, positive size, rounded and held inside
`MAX_REGION_COORDINATE`.
`decodeScreenshotDataUrl` checks the declared type, the real PNG signature in
the decoded bytes, and a size ceiling — so a JPEG wearing a PNG label, a login
page returned as HTML, or a 40 MB payload never reaches your storage.

If your response has an `id` field, the client hands it to `onSent`. If a
failed response has an `error` or `message` field, it is shown to the reporter.

### An OpenAPI document

If your APIs are gated on an OpenAPI description, you do not have to write this
one. `bugbottle/openapi.json` is an OpenAPI 3.1 document generated at build
time from the same two sources as everything else on this page: the report
schema is its request body, ceilings and all, and its responses are the ones
`handleReport` gives — `201 { id }`, `202 {}` without a store, `200` for a
duplicate, and the `400`, `401`, `405`, `408`, `413`, `429` and `500` answers
with the `{ error }` they carry. The preflight is an operation of its own, with
the `204` it answers when `cors` is set and the `405 { error }` it answers when
it is not, and every answer that allows an origin documents the
`Access-Control-Allow-Origin` and `Vary` headers that come with it. The
`X-Bugbottle-Signature` header is a security scheme described for what it is:
spam deterrence, not authentication. The document lints clean under
[Redocly](https://redocly.com/docs/cli/) — no errors and no warnings — and CI
runs that linter on every push, so it stays that way.

```bash
curl -s https://bugbottle.dev/schema/openapi.json | jq .paths
```

```ts
import openapi from "bugbottle/openapi.json" with { type: "json" };
```

The path in it is `/api/bug-report`, the one this page's examples use. Yours is
wherever you mounted the route, so rename it after importing; nothing in the
library reads it. The only server listed is `/`, your own origin, because there
is no bugbottle server to list — the endpoint is yours. The address the
document is served from travels as `x-bugbottle-id` rather than `$id`, which
OpenAPI 3.1 does not allow at the root.

## Recipes

The endpoint is the same everywhere; only the sentence that produces a
`Request` differs. Here is that sentence, once per framework, with the file
path the framework expects. Checked in September 2026 by installing each
framework beside a packed `bugbottle` and running `tsc --noEmit` over the
snippet: Next 16.3.4, SvelteKit 2.70.3, Nuxt 4.5.2 (h3 1.15.11), Astro 7.3.1,
React Router 7.18.3 and 8.3.1, and Hono 4.13.7, all on TypeScript 5.9.

Deno, Bun and Cloudflare Workers are not on the list because they need no
recipe: they hand you a web `Request` and take a `Response`, so the first
example in [Receiving a report](#receiving-a-report) is already the whole
handler.

One option differs per framework, and it is the one under each recipe below:
where the caller's address comes from. A web `Request` has none, so if you use
`rateLimit` you either hand in `remoteAddress` from whatever the runtime knows
or set `trustProxy` and let a forwarding header name the caller — and the
sentence about being wrong in *Receiving a report* is worth reading before you
pick.

### Next.js (App Router)

`app/api/feedback/route.ts`:

```ts
import { handleReport, toResend } from "bugbottle/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return handleReport(request, {
    maxBodyBytes: 4 * 1024 * 1024,
    sinks: [
      toResend({
        apiKey: process.env.RESEND_API_KEY!,
        from: "bugs@acme.com",
        to: "team@acme.com",
      }),
    ],
  });
}
```

The line that matters is `runtime`. `"nodejs"` is the default and the one to
keep when `store` talks to a database; `"edge"` runs this handler unchanged,
since nothing in `bugbottle/server` needs a Node built-in. A route handler is
handed the body unparsed, so the Pages Router's `api.bodyParser.sizeLimit` has
nothing to do with it and `maxBodyBytes` is the only ceiling — and the bytes
reach `handleReport` exactly as they were sent, so `signature` verifies.
There is no peer address to hand in — Next removed `request.ip` in 15 — so
behind Vercel or your own proxy the address is `trustProxy: true` or nothing.
The client goes in a `"use client"` component rendered from the root layout.

### SvelteKit

`src/routes/api/feedback/+server.ts`:

```ts
import type { RequestHandler } from "@sveltejs/kit";
import { handleReport, toWebhook } from "bugbottle/server";

export const POST: RequestHandler = ({ request }) =>
  handleReport(request, {
    maxBodyBytes: 4 * 1024 * 1024,
    sinks: [toWebhook({ endpoint: process.env.SLACK_WEBHOOK_URL!, format: "slack" })],
  });
```

The export is named after the method and typed `RequestHandler`; `./$types`
gives the same type once `svelte-kit sync` has run, and `$env/dynamic/private`
is the SvelteKit way to read the same variable as `process.env`. `event.request`
is the untouched web `Request`, so signing works. `event.getClientAddress()`
is the address, so pass it as `remoteAddress` and leave `trustProxy` alone —
the adapter's own proxy configuration has already been applied to it.
The client goes in `+layout.svelte`, inside `onMount`.

### Nuxt

`server/api/feedback.post.ts`:

```ts
import { defineEventHandler, toWebRequest } from "h3";
import { handleReport, toGithub } from "bugbottle/server";

export default defineEventHandler((event) =>
  handleReport(toWebRequest(event), {
    maxBodyBytes: 4 * 1024 * 1024,
    sinks: [
      toGithub({
        token: process.env.GITHUB_TOKEN!,
        owner: "acme",
        repo: "app",
        labels: ["bug"],
      }),
    ],
  }),
);
```

The line that matters is `toWebRequest(event)`: Nitro hands you an `H3Event`
rather than a `Request`, and that turns one into the other. `.post.ts` in the
filename is the method, so there is no `if` to write. Nuxt auto-imports both
functions — the import line is for the type-checker and for whoever reads the
file. The raw body survives as long as nothing called `readBody(event)` first,
which consumes the stream signing needs. On the Node preset
`event.node.req.socket.remoteAddress` is the connection, which is what
`remoteAddress` wants; on an edge preset there is none, so use `trustProxy`.
The client goes in a `.client.ts` plugin under `plugins/`.

### Astro

`src/pages/api/feedback.ts`:

```ts
import type { APIRoute } from "astro";
import { handleReport, toLinear } from "bugbottle/server";

export const prerender = false;

export const POST: APIRoute = ({ request }) =>
  handleReport(request, {
    maxBodyBytes: 4 * 1024 * 1024,
    sinks: [
      toLinear({ apiKey: process.env.LINEAR_API_KEY!, teamId: process.env.LINEAR_TEAM_ID! }),
    ],
  });
```

`export const prerender = false` is the line to remember: in a static build an
endpoint without it is run once at build time and there is nothing left to POST
to. It needs an adapter, so the route runs on a server. `context.request` is
the web `Request` as it arrived, so signing works, and `context.clientAddress`
is the address to pass as `remoteAddress` — the adapter decides what it means,
so do not also set `trustProxy`.
The client goes in a `<script>` in the layout — one island, no framework.

### React Router 7 (and Remix)

`app/routes/api.feedback.ts`:

```ts
import type { ActionFunctionArgs } from "react-router";
import { handleReport, toResend } from "bugbottle/server";

export async function action({ request }: ActionFunctionArgs) {
  return handleReport(request, {
    maxBodyBytes: 4 * 1024 * 1024,
    sinks: [
      toResend({
        apiKey: process.env.RESEND_API_KEY!,
        from: "bugs@acme.com",
        to: "team@acme.com",
      }),
    ],
  });
}
```

It is an `action`, not a `loader`: a loader only ever sees a GET. Remix v2 is
the same file with the import from `@remix-run/node`, and React Router's
framework mode generates the same shape as `Route.ActionArgs` in
`./+types/api.feedback` if you prefer the typed route. Nothing has read the
body when `action` runs, so signing works — leave `request.formData()` and
`request.json()` alone here. There is no address on `ActionFunctionArgs`: on
`@react-router/express` reach for `req.socket.remoteAddress` in the server
file, and otherwise set `trustProxy`.
The client goes in the root route's component, or in `entry.client.tsx`.

### Hono

Anywhere in the app:

```ts
import { Hono } from "hono";
import { handleReport, toWebhook } from "bugbottle/server";

const app = new Hono<{ Bindings: { SLACK_WEBHOOK_URL: string } }>();

app.post("/api/feedback", (c) =>
  handleReport(c.req.raw, {
    maxBodyBytes: 4 * 1024 * 1024,
    sinks: [toWebhook({ endpoint: c.env.SLACK_WEBHOOK_URL, format: "slack" })],
  }),
);

export default app;
```

`c.req` is Hono's own wrapper; `c.req.raw` is the web `Request` underneath it,
which is what `handleReport` wants. `Bindings` types `c.env` — on Workers those
are the bindings, on Node and Bun read `process.env` instead. The raw body is
untouched, so signing works, provided no middleware in front of this route has
already read it. `getConnInfo` — imported from the adapter for your runtime —
gives `remote.address` for `remoteAddress`; on Workers there is no socket, so
`{ header: "CF-Connecting-IP" }` is the setting instead.
The client mounts wherever your HTML is served from; Hono only serves it.

### WordPress

No recipe: the plugin at
[github.com/mahope/bugbottle-wordpress](https://github.com/mahope/bugbottle-wordpress)
is the endpoint, the panel and an admin list of what arrived. One activation.
See [WordPress](#wordpress) for the settings, the route and the screenshots.

## Sending it somewhere

Storing the report is one thing; seeing it is another. Eleven sinks live in
`bugbottle/server`, ten of them a formatter over one `fetch` call and the
eleventh a small SMTP client, none with a dependency of its own. None of them reads your environment: the key, the URL
and the token are arguments, so it is visible at the call site where the secret
came from — and so nothing can drift into a browser bundle.

The eleven at a glance, before the prose walks through them one by one:

| Sink | Export | What you need | The picture | Self-hosted | One report becomes | Server bundle |
|---|---|---|---|---|---|---|
| Resend | `sendReportEmail` | An API key and a verified sender | Shown in the mail and attached as `screenshot.png`, from the bytes you pass | No | An email | 9.4 kB |
| SMTP | `smtpSink`, `sendReportSmtp` | A host, a port and an account | A link, from `screenshotUrl` | Yes — any mail server you can reach | An email | 12.3 kB |
| Webhook | `sendReportWebhook` | A URL, and headers if it wants them | Whatever the report carried: `json` passes it through untouched | Yes — the endpoint is yours | A POST of the report plus its Markdown | 4.9 kB |
| Slack | `slackSink` | An incoming-webhook URL | A link, in an `image` block | No | A Block Kit message | 2.5 kB |
| Discord | `discordSink` | A webhook URL | A link, as the embed's image | No | One embed, coloured by report type | 2.5 kB |
| Teams | `teamsSink` | A Workflows webhook URL | A link, in an `Image` element | No | An Adaptive Card | 3.0 kB |
| GitHub | `createGithubIssue` | A fine-grained token with issues write | A link from the body | No — github.com only | An issue | 5.2 kB |
| GitLab | `gitlabSink` | A token with `api` scope and a project id | A link from the facts table | Yes — pass `host` | An issue | 5.3 kB |
| Jira | `jiraSink` | A site, the account email, an API token and a project key | A link, as a fact | No — Jira Cloud's v3 API | An issue | 2.9 kB |
| Linear | `createLinearIssue` | An API key and the team's UUID | A link from the description | No | An issue | 5.3 kB |
| Sentry | `sentrySink` | A DSN | Attached, in the same envelope | Yes — GlitchTip and Bugsink speak the same protocol | An event, or a feedback item | 4.3 kB |

The sizes are a server bundle that imports that one export and nothing else,
minified and gzipped. `npm run check:sizes` compares them with the build on
every change. The four small
ones build their own structure — blocks, an embed, a card, a node tree — while
the rest render the report with `toMarkdown`, which is most of the difference,
and the two mail sinks carry the HTML layout on top.
None of the numbers is a budget CI enforces; they are here so the cost of a
sink is known before it is imported, and every one of them is dwarfed by the
framework already in a server bundle.

**The picture, once for all eleven.** Only Resend and Sentry can carry the
bytes; every other sink links to an address you stored the picture at. That
address reaches a sink in one of two ways, spelled the same in all of them
since 1.0:

- `screenshotUrl?: string` — the address you already have.
- `screenshotUrlFrom?: (report) => string | undefined` — read it out of the
  report, for a signed URL built per report.

`screenshotUrlFrom` wins where both are given, because it is the one that saw
the report; and where neither is, a sink run by `handleReport` falls back to
the address the `screenshot` function stored. A `data:` URL is never used: the
services fetch the address themselves, so a data URL is silently dropped rather
than sent. Read "Please read this part" before that address becomes a public
one.

`sendReportEmail` posts to Resend. It renders the report as an HTML mail with a
text version, shows the decoded screenshot in the mail and attaches it as
`screenshot.png` when you pass the bytes, and returns the message id:

```ts
import { decodeScreenshotDataUrl, sendReportEmail } from "bugbottle/server";
import { da } from "bugbottle/locales";

export async function POST(req: Request) {
  const payload = await req.json();
  // …validate as above, then store what you keep…

  await sendReportEmail(payload, {
    apiKey: process.env.RESEND_API_KEY!,   // your configuration, not the library's
    from: "bugs@example.com",
    to: "team@example.com",
    screenshot: screenshot ?? undefined,   // from decodeScreenshotDataUrl
    locale: da,                            // subject and intro in Danish
  });

  return Response.json({ id }, { status: 201 });
}
```

The subject comes from the report's title and the locale, unless you pass
`subject` yourself.

The mail is the same from both mail sinks. The HTML opens with the message,
then the screenshot, the page and the environment, the element pointed at, the
console, and whatever else the report recorded. It fits a 360 px phone without
scrolling sideways, follows the reader's dark mode, and shows the message as
the preview line in the inbox. The console, the steps and the requests are cut
to the last ten, and very long element and storage lines are clipped. Gmail
cuts a mail off at about 102 kB, so when the finished HTML passes 100 kB the
lists get shorter still, down to the newest entry of each. The message is never
shortened, and neither are the `facts` you add, so very long ones can still
take the mail past the limit. The text version is the Markdown from
`toMarkdown`, with every entry in it; the one difference is that a screenshot
the mail does not carry is described as not being in it.

A `screenshotUrl` becomes a "View screenshot" button when it is an `http` or
`https` address. The mail loads nothing from the network, so opening it tells
nobody anything. Everything a reporter wrote is escaped, and only the `facts`
you pass in `markdown` can become links. The headings are English in every
locale, as they are in the Markdown.

When the report carries a `contact` line that looks like an email address, it
becomes the mail's `reply_to`, so answering the report answers the person who
wrote it. A line that is not an address — "call me on 12345678" — is left in
the body as a fact row and no `reply_to` is sent, because Resend refuses the
whole send rather than ignoring one. Pass `replyTo` to override the address,
or `replyTo: false` to send none at all.

`sendReportWebhook` posts to anything with a URL. `json` sends the report as it
arrived plus a `markdown` field, which is what Make, n8n and your own intake
endpoint want; `slack` sends `{ text }` and `discord` sends `{ content }`,
clipped to the 2000 characters Discord accepts:

```ts
import { sendReportWebhook } from "bugbottle/server";

await sendReportWebhook(payload, {
  endpoint: process.env.SLACK_WEBHOOK_URL!,
  format: "slack",
});
await sendReportWebhook(payload, {
  endpoint: process.env.DISCORD_WEBHOOK_URL!,
  format: "discord",
});
await sendReportWebhook(payload, {
  endpoint: process.env.INTAKE_URL!,
  headers: { "X-Token": process.env.INTAKE_TOKEN! },
});
```

The address is `endpoint`, the word everything else in the package uses for
somewhere you POST a report. A vendor's own address keeps the vendor's own
word — `webhookUrl` for the Slack, Discord and Teams sinks below, `host` for
GitLab, `site` for Jira, `dsn` for Sentry.

### Your own SMTP server

`smtpSink` is the same email without Resend. Most people running their own
endpoint already have an SMTP account — their host's, Postmark's, Mailgun's, a
Postfix or Stalwart box on the same machine — and no reason to sign up for
anything to send one message a day. It speaks the protocol itself over
`node:net` and `node:tls`: EHLO, STARTTLS when the server offers it, AUTH,
one message, QUIT. Zero dependencies, like everything else here, and Node-only
— it is the one sink that needs those two modules, and nothing else in
`bugbottle/server` imports it, so a worker runtime is unaffected until you ask
for it by name.

```ts
import { handleReport, smtpSink } from "bugbottle/server";

export async function POST(req: Request) {
  return handleReport(req, {
    sinks: [
      smtpSink({
        host: "smtp.example.com",          // your account, your configuration
        port: 587,                         // 465 for implicit TLS, 587 for STARTTLS
        user: process.env.SMTP_USER!,
        pass: process.env.SMTP_PASS!,
        from: "bugs@example.com",
        to: ["team@example.com", "ops@example.com"],
        timeoutMs: 10_000,                 // per phase, not for the whole conversation
      }),
    ],
  });
}
```

The subject, the intro and the `Reply-To` work exactly as they do for Resend:
the subject comes from the report's title and the locale unless you pass
`subject`, and a `contact` line that looks like an address becomes the
`Reply-To` so answering the mail answers the person who wrote the report.
`replyTo` overrides it and `replyTo: false` sends none. The body is a
`multipart/alternative` of the report as plain text, the same report labelled
`text/markdown`, and the HTML described above, so a mail client shows the
layout and a script that fetches the mailbox back out gets the Markdown with
its tables intact. There are no attachments: store the screenshot yourself and
pass `screenshotUrl`, which becomes the button. `buildMessage` takes the HTML as
an optional `html`, and leaves that part out without it.

`port` decides the rest. Left unset it is 587, and `secure` follows it: true
for 465, where TLS starts with the first byte, and false otherwise, where the
connection upgrades itself as soon as the server advertises STARTTLS. `tls`
is handed to `tls.connect`, for a self-signed certificate on a box you run
(`tls: { rejectUnauthorized: false }`) or a pinned CA. A refusal throws
`SinkError` with the server's own reply code and line — `550 5.1.1 …
Recipient address rejected` reaches your log as it was said — and a failure
that never got a reply, such as a hang or a refused connection, throws one with
a status of `0`.

`sendReportSmtp(report, options, { signal })` honours cancellation during
connection, greeting, TLS negotiation, commands and message writes. The SMTP
sink uses the receiver's context signal, so `sinkTimeoutMs` closes the active
transport and stops further commands. An already-aborted signal opens no
connection. Cancellation rejects with `SinkError` status `0`; without a signal,
the per-phase `timeoutMs` deadlines still apply.

Cancellation cannot recall mail. Once the server accepts DATA, it may deliver
the message even if cancellation interrupts the acceptance reply or QUIT.
A failed or cancelled call therefore does not prove non-delivery; retrying can
send a duplicate.

**AUTH is refused over a connection that is not encrypted.** If the server
offers no STARTTLS and you did not connect on an implicit-TLS port, the
password would go to the wire in base64, which is not encryption: every hop
between you and the mail server could read it, and one of those hops is
whatever else runs on the network. So the sink throws before sending anything
rather than authenticating in the clear. `allowInsecureAuth: true` switches
that off, and it is meant for exactly one case — a mail server on the same
host, reached over the loopback interface, that wants a password anyway. If you
find yourself setting it for a server somewhere else, the answer is a port that
does TLS, not the flag.

**The report itself is refused in the clear too, on the ports that carry mail
across a network.** STARTTLS is advertised in an EHLO reply nothing has
authenticated yet, so anything on the path can strip it out of the list and the
conversation carries on unencrypted — with the whole report in it. Where no
credentials are set, the AUTH refusal above never fires and nothing else would
notice. So `requireTls` gives up before MAIL FROM when the connection never
became encrypted. Left unset it is true on the submission port (587) and
whenever `user` and `pass` are set, and false otherwise, which leaves the relay
on `localhost:25` working as it did; `allowInsecureAuth` lowers the default
with it, because it already names a server you decided to trust. Set
`requireTls: true` on any other port that leaves the machine, and
`requireTls: false` only for a server you can see from where you are standing.

Credentials never reach a log or an error message: an AUTH failure is reported
with the server's reply, never with what was sent, because the base64 of an
AUTH LOGIN step is the password in a thin disguise.

`timeoutMs` is a deadline on every phase, and that includes the writes: a
server that stops reading closes its TCP window rather than saying anything,
and without a deadline there the message body would stall for ever. Nothing in
the conversation can now block longer than one phase's worth.

### Slack and Discord

A report that lands in the team's chat within a second is a report that gets
read. `slackSink` and `discordSink` are the richer version of the two webhook
formats above: instead of a wall of Markdown they post one structured message
per report — the title, the message, the facts in columns, the last five
console entries, the picture when there is a URL for it, and a button to the
full report. Both are factories, so they go straight into `sinks`:

```ts
import { handleReport, slackSink, discordSink } from "bugbottle/server";

export const POST = (req: Request) =>
  handleReport(req, {
    screenshot: async (bytes) => await putPrivate(bytes),   // returns a URL
    store: async (report) => await db.reports.insert(report),
    sinks: [
      slackSink({
        webhookUrl: process.env.SLACK_WEBHOOK_URL!,   // the URL is the credential
        username: "bugbottle",
        iconEmoji: ":beetle:",
        // All optional, and the link to the full report takes the same pair of
        // shapes as the picture: `screenshotUrlFrom` and `reportUrlFrom` are
        // functions of the report, so the address can be built from whatever
        // you stored; pass the plain `screenshotUrl` or `reportUrl` string
        // instead when you already have it.
        screenshotUrlFrom: (r) => signedUrlFor(r),
        reportUrlFrom: (r) => `https://app.acme.com/reports/${idOf(r)}`,
      }),
      discordSink({
        webhookUrl: process.env.DISCORD_WEBHOOK_URL!,
        reportUrlFrom: (r) => `https://app.acme.com/reports/${idOf(r)}`,
      }),
    ],
  });
```

Slack gets a Block Kit message: a header, the message as `mrkdwn` with `&`,
`<` and `>` escaped, a section of up to ten fields, the console in a fenced
block, an `image` block, a `context` line with the time and the selector the
reporter pointed at, and an `actions` button. Discord gets one embed, coloured
by report type — red for a bug, green for an idea, grey for anything else —
with the same facts as fields, the screenshot as `image`, the report link as
the embed's `url`, and the selector in the footer.

Both services cap everything they are given: 50 blocks and 3000 characters per
text object on Slack, 6000 characters across an embed on Discord. Every one of
those is a clip rather than a failure — a report that arrives truncated is
still read, and a report that 400s because a stack trace was one character too
long is not. On Discord the description is what gives way first, because the
facts are what somebody triages from.

Neither service will fetch a data URL, so a screenshot only appears when you
have stored the picture and can hand back an address. Read "Please read this
part" before that address becomes a public one: a link in a channel is only as
private as what it points at, and a chat workspace is a wider audience than an
issue tracker.

Both take an injected `fetch`, so a test asserts the payload without a network,
and both use the `AbortSignal` `handleReport` hands them, so `sinkTimeoutMs`
really does end the request. If you would rather post the message yourself —
through a bot token, into a thread — `buildSlackMessage(report, options)` and
`buildDiscordMessage(report, options)` return the body without sending it.

### Microsoft Teams

`teamsSink` is the same idea for a Teams channel, with one wrinkle: the Office
365 connector webhooks that used to take a card are retired. The way in now is
a **Workflows** webhook — in the channel menu, *Workflows* → "Post to a channel
when a webhook request is received" — which gives you a URL that expects a Bot
Framework message with an Adaptive Card attached. The sink builds both:

```ts
import { handleReport, teamsSink } from "bugbottle/server";

export const POST = (req: Request) =>
  handleReport(req, {
    screenshot: async (bytes) => await putPrivate(bytes),   // returns a URL
    store: async (report) => await db.reports.insert(report),
    sinks: [
      teamsSink({
        webhookUrl: process.env.TEAMS_WEBHOOK_URL!,   // the URL is the credential
        // All optional, and the link to the full report takes the same pair of
        // shapes as the picture: `screenshotUrlFrom` and `reportUrlFrom` are
        // functions of the report, so the address can be built from whatever
        // you stored; pass the plain `screenshotUrl` or `reportUrl` string
        // instead when you already have it.
        screenshotUrlFrom: (r) => signedUrlFor(r),
        reportUrlFrom: (r) => `https://app.acme.com/reports/${idOf(r)}`,
        buttonText: "Open report",                    // the default
      }),
    ],
    respond: ({ id }) => Response.json({ id }, { status: 201 }),
  });
```

The card is schema 1.5: a bold title, the message as a wrapping `TextBlock`,
the facts as a `FactSet`, the last five console entries in a monospace block,
an `Image` when there is a URL to fetch, a subtle line with the time and the
selector, and an `Action.OpenUrl` when you give a `reportUrl` or a
`reportUrlFrom`. A `TextBlock`
renders a subset of Markdown, so every string is escaped into plain text first
— `*.tsx` stays `*.tsx` rather than turning half the card italic. There are no
inputs and no `Action.Submit`: a webhook has nowhere to send an answer.

Workflows replies `202 Accepted` with an empty body, so the sink treats every
2xx as success. That 202 means the flow was queued and not that the card
rendered — if nothing appears in the channel, look at the flow's run history in
Power Automate rather than at the status code. The one exception is the retired
connector webhooks, which are still out there and answer `200` for a refusal
with the reason in the body: a body that opens with `Webhook message delivery
failed` is a `SinkError` carrying that line, whatever the status said, because
a lost report must not be logged as a delivered one.

`webhookUrl` is checked with `new URL` when you build the sink, so a mistyped
address fails where it was configured rather than half an hour later inside a
`fetch` error that would have quoted your URL — which is the credential — into
a log.

A Workflows message is capped at **28 kB**, and Teams refuses a larger one
outright rather than clipping it for you. No report can reach that on its own —
report-core has already clipped the message to 4000 characters, the page and
the user agent to 500, and five console entries to 500 each — but a screenshot
address is whatever your storage hands back, and a long enough one leaves no
room. So the card is measured before it is sent and, while it is over,
the console goes first, then the facts from the back, then the reporter's own
words: the console is in the stored report in full, and a truncated sentence
still says what went wrong.

Teams fetches the picture itself, so a data URL is ignored here too, and "Please
read this part" applies with more force than anywhere else in this section: a
channel is the widest audience a report gets. `buildTeamsMessage(report,
options)` returns the message without sending it, if you would rather post it
through a bot.

### Sentry, GlitchTip and Bugsink

If your team already runs Sentry, bugbottle can be the feedback layer over it
rather than a second place to look. `sentrySink` posts one envelope per report
to the DSN's ingest endpoint — the same protocol GlitchTip and Bugsink speak,
so a self-hosted install works with nothing changed but the DSN. There is no
Sentry SDK behind it: one `fetch` and a formatter, like every other sink.

```ts
import { handleReport, sentrySink } from "bugbottle/server";

export const POST = (req: Request) =>
  handleReport(req, {
    // The bytes are handed to the sink, so the picture travels in the envelope
    // rather than as a link to storage you had to arrange first.
    screenshot: "keep",
    store: async (report) => await db.reports.insert(report),
    sinks: [
      sentrySink({
        dsn: process.env.SENTRY_DSN!,
        release: process.env.BUILD_SHA,
        environment: "production",
        // Optional, and functions of the report, so they come from whatever
        // your application knew about the person who reported.
        contactEmail: (r) => emailOf(r),
        contactName: (r) => nameOf(r),
      }),
    ],
  });
```

What arrives is an event with the report's message, `level` `error` for a bug
and `info` for an idea or anything else, `tags` for the type, the page and the
viewport, and a `contexts.feedback` carrying the message, the page and the
contact details — which is what Sentry ≥ 24.x shows as User Feedback. The
evidence travels as breadcrumbs, in one timeline sorted oldest first: the
console buffer as `console` breadcrumbs with `warn` respelt as Sentry's
`warning`, the recorded clicks, submits, navigations and visibility changes as
`ui.*` and `navigation`, and the failed and slow requests as `http` breadcrumbs
with `url`, `method`, `status_code` and `duration`. The pointed-at elements and
the optional context facts go in `extra`. The screenshot is an attachment item
in the same envelope, `screenshot.png`, which is the one delivery in this
library that carries the picture itself.

Everything is capped, and every cap is a clip rather than a failure: a hundred
breadcrumbs, 8 kB of message (4096 characters in the feedback context, which is
that spec's own limit) and a megabyte of envelope. When the envelope is over,
the attachment goes first and the breadcrumbs second, and what went is written
on the event as a `bugbottle_truncated` tag so the reader knows the event is
not the whole report.

Two things are worth knowing before you wire it up. The first is that the sink
sends an `event` item by default rather than the `feedback` item Sentry's
feedback specification describes: the feedback item is what puts a report in
Sentry's own User Feedback list, but GlitchTip and Bugsink do not know the type
and drop what they cannot parse. Pass `itemType: "feedback"` on a real Sentry
to opt into it — where it is also a separate rate-limit category from your
errors. The second is that a 429 is answered honestly: `SentrySinkError`
carries `retryAfter` in seconds (sixty when the server sent no usable header,
which is what Sentry's transport specification says to assume) and the raw
`X-Sentry-Rate-Limits`, so a caller can back off with a number rather than a
guess. It is still a `SinkError`, so a handler that catches those catches this.

A DSN with a typo in it throws when the sink is built rather than on the first
report, so a mistake fails where it was written down. And if you would rather
send the envelope yourself — through a proxy, or with a Sentry SDK already on
the server — `buildSentryEvent(report, options)` returns the event for
`captureEvent` and `buildSentryEnvelope(report, options)` returns the bytes.

`createGithubIssue` files the report as an issue, which for a small team is
the whole backend: the report lands in the same list as everything else that is
broken, with the same labels and the same search. A fine-grained token with
issues write on the one repository is enough:

```ts
import { createGithubIssue } from "bugbottle/server";

const { number, url } = await createGithubIssue(payload, {
  token: process.env.GITHUB_TOKEN!,
  owner: "acme",
  repo: "app",
  labels: ["bug", "from-bugbottle"],
  screenshotUrl,                         // where you stored the picture
});
```

The title is the report's type and its first line — `Bug: The save button does
nothing` — unless you pass `title` yourself, and the body is the Markdown.

The GitHub API cannot take an attachment: pictures in an issue body are
uploads made by the web editor, and there is no public endpoint for that. So
the screenshot has to be stored by you first, and `screenshotUrl` links to it
from the body. Anyone who can read the issue then follows that link, which
means the storage decision below is the one that matters — a link out of an
issue is only as private as the address it points at.

`createLinearIssue` does the same for Linear, which is where a lot of small
teams already track what is broken. Linear takes ids rather than names, so the
team, the project and the labels are UUIDs from your workspace, and the API key
goes in the header as it is — no `Bearer` prefix:

```ts
import { createLinearIssue } from "bugbottle/server";

const { identifier, url } = await createLinearIssue(payload, {
  apiKey: process.env.LINEAR_API_KEY!,
  teamId: "6f0a…",                       // required
  projectId: "b21c…",                    // optional
  labelIds: ["9d4e…"],                   // optional
  screenshotUrl,                         // where you stored the picture
});
```

The title and the body follow the same rules as the GitHub sink, and Linear
cannot take an attachment either, so `screenshotUrl` is again a link to storage
you control.

Linear answers over GraphQL, which fails differently from the rest: a rejected
mutation still comes back with a `200` and puts the reason in an `errors`
array. The sink reads it and throws `SinkError` anyway, so a mistyped team id
is a failure you can see rather than an issue that was never created.

### Jira Cloud

`jiraSink` files the report in a Jira project. It is a factory like the chat
sinks, so it goes straight into `sinks`, and it is the one sink here that does
not send Markdown: Jira Cloud's REST v3 takes the Atlassian Document Format in
`description`, a JSON node tree rather than text. The conversion is built from
the report and kept to three shapes — a paragraph for the reporter's own words,
a bullet list for the facts and the element, and a code block for the last
twenty console entries. Where the reporter pressed return, the paragraph gets a
`hardBreak` node, because ADF has no newline inside a text node and a message
that carried one would be collapsed onto a single line or refused outright:

```ts
import { handleReport, jiraSink } from "bugbottle/server";

export const POST = (req: Request) =>
  handleReport(req, {
    screenshot: async (bytes) => await putPrivate(bytes),   // returns a URL
    store: async (report) => await db.reports.insert(report),
    sinks: [
      jiraSink({
        site: "acme",                          // or acme.atlassian.net, or the full URL
        email: process.env.JIRA_EMAIL!,        // the account the token belongs to
        apiToken: process.env.JIRA_API_TOKEN!,
        projectKey: "SUP",
        issueType: "Bug",                      // default; must exist in the project
      }),
    ],
    respond: ({ id }) => Response.json({ id }, { status: 201 }),
  });
```

The two credentials are the basic auth pair Jira wants, base64-encoded here and
UTF-8 safe, so a token with an accent in it does not throw on the way out. The
summary is the report's type and its first line — `Bug: The save button does
nothing` — clipped to the 255 characters Jira keeps, unless you pass `title`.
`facts` adds bullets of your own, and `maxConsoleEntries` shortens the code
block, which Jira renders in full with no way to collapse it. A `contact` line
on the report is the bullet directly under the type, where the Markdown sinks
put it too.

A refused create names the field: Jira answers with an `errorMessages` list and
an `errors` object keyed by field, and both are joined into the `SinkError`
message, so "issuetype: Specify an issue type" is what you read rather than
"status 400". `buildJiraDescription(report)` returns the document on its own if
you would rather send it yourself.

Jira cannot take the picture in the create request either — attachments are a
second, multipart request against the new issue — so the screenshot is stored
by you first and `screenshotUrl` becomes one of the facts. `handleReport`
passes the URL its `screenshot` function returned, so the option is only needed
when you send the report yourself.

### GitLab

`gitlabSink` is the simplest of the issue sinks, because a GitLab description
is Markdown and `toMarkdown` already produces it: the body goes over verbatim,
facts table and collapsed console block and all. Self-hosted GitLab is the same
API on another host, so `host` is an option and defaults to gitlab.com:

```ts
import { handleReport, gitlabSink } from "bugbottle/server";

export const POST = (req: Request) =>
  handleReport(req, {
    screenshot: async (bytes) => await putPrivate(bytes),   // returns a URL
    store: async (report) => await db.reports.insert(report),
    sinks: [
      gitlabSink({
        host: "https://gitlab.example.com",    // omit for gitlab.com
        projectId: "acme/app",                 // or the numeric id
        token: process.env.GITLAB_TOKEN!,      // personal, group or project, `api` scope
        labels: ["bug", "from-bugbottle"],
      }),
    ],
    respond: ({ id }) => Response.json({ id }, { status: 201 }),
  });
```

The token travels in GitLab's own `PRIVATE-TOKEN` header rather than in
`Authorization`. A namespaced `projectId` is URL-encoded into the one path
segment, so `acme/app` reaches the API as `acme%2Fapp` instead of being read as
two segments. Labels are joined with commas, which is the shape the API takes,
and GitLab creates the ones that do not exist yet.

One thing to know when a report does not arrive: GitLab answers `404` rather
than `403` for a project the token cannot see, so a wrong project and a
too-narrow scope look alike from the outside. The `SinkError` message is
GitLab's own — `404 Project Not Found`, or `title: can't be blank` for a
validation failure, which arrives as an object keyed by field.

GitLab cannot take the picture in the create request either: an upload is a
separate request whose answer you then reference from the Markdown. So the
screenshot is stored by you first and `screenshotUrl` is linked from the facts
table, the same as for GitHub and Linear.

All eleven throw `SinkError`, carrying the HTTP status and the response body —
or, for SMTP, the reply code and the server's own line — when the service
answers with anything but success. Catch it around the sink
rather than around the whole handler: a report you have already stored should
not be lost to a chat webhook that was revoked last week.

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

Requiring people to be signed in is worth considering too. An anonymous
screenshot is one nobody can be asked about later, and nobody can be told has
been deleted.

The optional contact field is personal data you asked for: store it like one —
keep it where the rest of the report is kept, delete it when the report goes,
and pass `scrubReport(report, { contact: true })` if reports end up anywhere
more public than the inbox.

The context is the mild part of a report by comparison. It is the page path and
query, the viewport, the user agent, and — when the browser offers them — the
language, the time zone, the screen size and pixel ratio, the colour scheme,
whether the browser thought it was online, and the effective connection type.
Together they say which environment the bug happened in; none of them says more
about the person than the user agent already does, and nothing is collected
beyond that list: no canvas, no fonts, no device enumeration, no identifier of
any kind. The origin and the fragment of the URL are still left out.

[A privacy checklist](#a-privacy-checklist) is the field-by-field version of
this section: what each field of a report can carry, what turns it off, how long
it is kept, and a paragraph to adapt for your privacy policy. It is on the site
in Danish too, as [Privatliv i bugbottle](https://bugbottle.dev/da/privatliv/).

### Masking

Screenshots are masked before they are taken. Every `input` and `textarea`
value becomes bullets of the same length, placeholders are cleared, and
`contenteditable` text is bulleted too — so a picture of a checkout or an
intake form shows a filled-in form of the right shape without carrying the card
number or the diagnosis. Two attributes, borrowed from rrweb so a team that
already annotated its templates does not annotate them twice:

```html
<p data-bugbottle-mask>Ada Lovelace, born 1815</p>   <!-- text -> bullets -->
<div data-bugbottle-block><canvas id="revenue"></canvas></div>  <!-- covered -->
```

`data-bugbottle-mask` bullets the text of the element and everything inside it.
`data-bugbottle-block` covers the element with a solid rectangle of its exact
size, for a region whose shape says as much as its text: a chart, a photograph,
an avatar. The colour is the element's `--bb-mask` custom property, or `#999`.

The element stays where it is either way, so the layout of the screenshot is
unchanged. That is the difference from `exclude`, which removes the node and
takes the layout with it.

It is on by default and cleaned up when the renderer succeeds, rejects or times
out. Each field value, placeholder and text node is restored only if it still
equals the value masking wrote. Host edits made during rendering are kept;
untouched properties regain their originals. An edit identical to the masked
value cannot be distinguished from an untouched property. Overlays are removed
on every outcome, and the next queued capture masks the current contents.
Renderers should clone the masked DOM synchronously: later host edits are not
continuously masked while an asynchronous renderer waits.
Narrow it or switch it off per capture:

```ts
captureScreenshot(htmlToImage, {
  mask: { inputs: true, selector: "[data-private]", block: false },
});
captureScreenshot(htmlToImage, { mask: false });   // the page as it is
```

`useBugReport({ mask })` and `mountBugbottle({ mask })` pass the same option
through, and the script tag switches it off with `data-mask="off"`.

Masking is not encryption and it is not a substitute for the three points
above: it hides the fields it knows about, and a value your application paints
into a `div` is only hidden if you mark it. Buttons, checkboxes and the other
inputs that hold no typed text are left readable on purpose, because a
screenshot of a form with every label blacked out helps nobody.

Three limits worth knowing before you rely on it:

- **A closed shadow root cannot be masked.** Masking walks open shadow roots,
  so an input inside an ordinary web component is covered. A component that
  attached its root with `{ mode: "closed" }` exposes no `shadowRoot` to walk,
  and nothing inside it can be reached — by us or by anything else. Use
  `exclude` on the host element instead.
- **A focused textarea loses its caret position during the capture.** Swapping
  the value for bullets and back moves the selection to the end of the field.
  The text is unchanged; the cursor is not where it was.
- **A blocked replaced element is hidden rather than overlaid.** An `img`,
  `canvas`, `video`, `iframe`, `input`, `embed`, `object` or `svg` renders no
  children, so `data-bugbottle-block` hides the element for the length of the
  render and draws the rectangle over the box it occupied. The layout still
  holds, but the covered area is a flat rectangle rather than the element with
  a rectangle on top of it.

### Scrubbing

The text of a report is written in a hurry, and it arrives carrying whatever was
on the clipboard: the failing request, the token somebody was debugging with, a
customer's email address. The page URL brings its own `?token=`. `scrubReport`
walks a report and replaces those with `[redacted]`.

```ts
import { buildReport, sendReport, scrubReport } from "bugbottle";

const report = buildReport({ type: "bug", message, scrub: scrubReport });
await sendReport("/api/feedback", report);
```

The same function works in the route handler, which is the safer place to put it
— it also covers reports from an older client:

```ts
import { scrubReport } from "bugbottle/server";

const clean = scrubReport(await request.json());
```

`scrubReport` runs only where you pass it, or where the script tag has `data-scrub`.
Without it the message, the console lines and the page URL are sent as they are. The
one thing redacted either way is sensitive query values in the URLs of the
[network log](#what-the-network-did).

What it redacts unless you say otherwise: email addresses, `Bearer <token>`, JWTs (`eyJ…`), 13 to 19 digit
card numbers that pass the Luhn check, IBANs, and query values whose key matches
`/token|key|secret|password|auth/i` after one percent-decoding pass. Encoded
names such as `%74oken` are matched without rewriting keys, ordinary values
or fragments; malformed escapes and invalid UTF-8 do not prevent valid encoded
letters elsewhere in the key from matching. They are applied to `message`,
`console[].message`, `console[].stack[].file` and `fn`, `context.url`,
`elements[].text` and `selector`, element attributes other than `id`, `role`
and `type`, breadcrumb strings and their direct string properties,
`screenshotRegion.selector`, `storage.values` strings and cookie names.
The query pattern runs only on `context.url`, `elements[].attributes.href`,
`breadcrumbs[].from` and `to`, and `console[].stack[].file`, including nested
URL query parameters matched by the pattern. Ordinary parameters and stack
frame `line`/`col` coordinates are kept. `keep: ['query']` disables query
redaction in all these fields. The input report is never modified.
Screenshot pixels and replay events are not scrubbed; use screenshot masking
and the replay recorder's privacy options for those.

An order number of 16 digits is kept, because it fails Luhn. Prose that happens
to say `key=value` is kept, because the query pattern only runs on URLs.

`scrubReport(report, options)` takes `patterns` (extra global regexes, redacted
whole), `keep` (built-ins to switch off by name), `replacement`, and `contact`:

```ts
scrubReport(report, {
  patterns: [/\bACME-\d+\b/g],
  keep: ["email"],          // "email" | "bearer" | "jwt" | "card" | "iban" | "query"
  replacement: "[redacted]",
  contact: true,            // redact the contact line, whole. Off by default.
});
```

`contact` is the one scrubber that is off unless you ask, and the only one that
replaces a whole field rather than what matched: an address the reporter typed
into a field asking for one is not a leak, and redacting it by default would
break the feature it belongs to — but a phone number or a handle is not caught
by any pattern, so when reports go somewhere more public than the inbox, the
line goes whole or not at all.

The scrubber is its own module and nothing else imports it, so a bundle that
does not use it does not carry it. Pattern matching is not a guarantee: it
catches the shapes it knows, and the reporter can still type something no regex
recognises. Treat it as one layer, not as the reason it is safe to store the
report anywhere.

### `beforeSend`

The last look at a report before it leaves the browser. Return it, return a
changed copy, or return `null` to drop it — nothing is requested, and
`sendReport` resolves `{ dropped: true, body: null, response: null }`. The name
and the contract are Sentry's.

The hook may be asynchronous. It runs once per submission, within the send
timeout, before the request and any offline storage. Queue retries do not run
it again, so a transformation does not need to be idempotent.

```ts
useBugReport({
  endpoint: "/api/feedback",
  scrub: scrubReport,
  beforeSend: (report) => {
    if (report.message.includes("password")) return null;   // dropped silently
    return { ...report, tenant: currentTenant };
  },
});
```

The reporter sees the ordinary thank-you either way. They wrote the report in
good faith, and a message telling them it was discarded helps nobody. If you
want to know, count it yourself inside the hook.

## A privacy checklist

Installing bugbottle raises three questions before a lawyer asks them: what does
it collect, where does it go, and how long is it kept. This section answers them
field by field, against the code rather than against a promise, so that the
inventory you hand to whoever writes your policy is one you can check. It is not
legal advice; it is the list of facts a piece of legal advice would need.

The second question has the shortest answer, so it goes first: **a report goes
to the endpoint you wrote, and nowhere else.** There is no bugbottle server, no
account and no key to register. The library is one `fetch` to a URL you own, and
from there the report ends up wherever your `store` and your sinks put it — your
database, your directory, your Slack, your issue tracker. Nothing in this
package speaks to a host you did not name.

### What a report can carry

Every row below is a top-level field of [the payload](#the-payload). "On by
default" means: with the panel or the hook mounted and no further option set.
The switches are the ones that keep a field out of the report in the first
place; [scrubbing](#scrubbing), [`beforeSend`](#beforesend) and the receiver's
own settings come after it, and are listed here only where they are the main
control.

| Field | On by default | Can hold personal data | The switch that turns it off | Where it ends up |
|---|---|---|---|---|
| `type` | Always | No — one of `bug`, `idea`, `other` | None; it is the reporter's choice between three words | Your endpoint, and the title line of every sink |
| `message` | Always | **Yes** — the reporter writes freely, and pastes | None: it is the report. `scrubReport` redacts the shapes it knows, and `beforeSend` can drop the report whole | Your endpoint, then your `store` and your sinks |
| `contact` | No — off in the hook, the panel and the script tag until you ask for it | **Yes**, by definition: you asked how to reach a person | Leave `contact` unset, and `data-contact` off the tag. `scrubReport(report, { contact: true })` redacts the line whole | Your endpoint; the Resend sink uses it as the reply-to when it looks like an address |
| `context` | Always | Sometimes — the path and query of the page, so it is personal exactly when your own URLs are (`/patients/1234`) | None for the object. The `query` scrubber redacts values under `token`, `key`, `secret`, `password` and `auth`, and the origin and the fragment are never collected at all | Your endpoint, then your `store` and your sinks |
| `console` | Only while `initConsoleBuffer()` is recording — the script tag starts it for you | **Yes** — an error message carries whatever was interpolated into it. `console.log` and `console.debug` are never recorded, which is where stray values usually end up | Do not call `initConsoleBuffer()`; `includeConsole: false` leaves it out of one report | Your endpoint, then your `store` and your sinks |
| `elements` | No — until the reporter points at one | **Yes** — the selector, the element's visible text and its `data-*` attributes | `elementPicker: false` on the panel; nothing attaches an element on its own | Your endpoint, then your `store` and your sinks |
| `screenshotDataUrl` | No — until you hand in a renderer. With one it is armed for bug reports, and the reporter can clear the checkbox | **Yes**, more than anything else here except a replay: it is whatever was on screen. Field values are [masked](#masking) first | No renderer; `screenshotFor`; the reporter's own checkbox; `handleReport({ screenshot: "drop" })` on the server | Your endpoint; `fileStore` decodes it beside the JSON as `<id>.png`. Read ["Please read this part"](#please-read-this-part) before you store it anywhere |
| `screenshotRegion` | No — only when the reporter chose an area or an element rather than the whole page, which needs `region` handed in | No — a mode, two rectangles in pixels and, for an element, its selector. The picture it describes is the personal part, and a cropped one shows less of the page than a whole one | Leave `region` out; it never travels without a picture, and `handleReport` drops it when the picture is dropped | Your endpoint, then your `store`; `toMarkdown` prints it as one fact |
| `breadcrumbs` | Only while `initBreadcrumbs()` is recording — the script tag starts it | **Yes** — a click carries the element's text, a navigation carries the path | Do not call `initBreadcrumbs()`; `includeBreadcrumbs: false` for one report | Your endpoint, then your `store` and your sinks |
| `network` | No — `initNetwork()`, or `data-network` on the script tag | **Yes** — method, URL, status and duration. Never a request body and never a header, but a URL can carry an id or a token; `scrubUrl` runs over it | Leave it off; `includeNetwork: false` for one report | Your endpoint, then your `store` and your sinks |
| `perf` | No — `initPerf()`, or `data-perf` | No — LCP, INP, CLS, TTFB and two load timings, all of them numbers | Leave it off; `includePerf: false` for one report | Your endpoint, then your `store` and your sinks |
| `storage` | No — the same switch as `perf` | Only if you ask for it: key names and value lengths, and cookie *names*. A value travels only for a key you listed in `allowValues`, and a cookie value never travels on any setting | Leave `initPerf` off, or leave `allowValues` empty; `includePerf: false` covers both | Your endpoint, then your `store` and your sinks |
| `replay` | No — `attachRrweb(record)` with your own copy of rrweb | **Yes**, and more than anything else: it is a film of a person using your software | Do not call `attachRrweb`; rrweb's own masking, which the adapter sets to `maskAllInputs: true`; `includeReplay: false`; `handleReport({ replay: "drop" })` on the server | Your endpoint and your `store`. No sink uploads a replay anywhere |
| `notes` | When there is one | No — the library's own note about the report, such as a screenshot the offline queue could not store | None | Your endpoint, then your `store` and your sinks |

Whatever you add yourself with `extra` is not in this table, because only you
know what is in it. It is merged into the top level of the same JSON and travels
the same way.

### How long it is kept

bugbottle keeps nothing. In the browser a report lives in memory until it is
sent; the [offline queue](#when-the-network-is-down) holds a failed one in
`localStorage` until it goes out, and deletes it when it does. After the POST,
retention is the receiver's job, and the receiver is you. There is no maximum
age anywhere in this package and no cleanup that runs on its own.

`fileStore` has two ceilings and an age: `maxReports` (2000 by default) and
`maxTotalBytes` (500 MB by default, except in a directory that already held more
when the store first read it) delete the oldest files once the directory
is over either, `maxAgeDays` (off by default) deletes what is older than that,
and `reports.prune()` applies all three —
the inbox example runs it at start and once an hour, from `RETENTION_DAYS`. If
your answer is "delete after 90 days", that is `maxAgeDays: 90` and a call to
`prune()` on a schedule; `reports.list()` gives you `receivedAt` and
`reports.remove(id)` deletes the JSON and the picture together when the rule
is something else. A database `store` is the same job with a `DELETE`.

Two decisions belong in the same sitting. How long a screenshot lives is worth
answering separately from how long the text lives: the picture is the part that
ages badly, and deleting it early costs little. And a report that has already
gone to Slack or to an issue tracker has been copied — deleting your row does
not delete the copy, and from the moment a sink posts it, it lives by that
system's retention rather than by yours.

### When somebody asks for the data you already have

The question above is answered by a setting. This one arrives as a person, and
it has three parts: which reports are theirs, what you delete, and what you
cannot reach. None of it is a feature, because no call in this package finds a
person's reports for you — the package never knew who sent one. What there is,
is an honest account of where the copies are and what each one takes.

**Finding them.** The only handle a report carries on a person is `contact`, and
it is off by default in the panel, the hook and the script tag, because it is
personal data the moment it is on. That is the right default and it has a
consequence: a reporter who never filled it in can only be found by what they
wrote, which means reading. So the decision is not "may we ask for an address" —
it is "when somebody writes to us in eight months, can we find their reports at
all". If the answer is no, do not promise them a deletion you cannot carry out.

`fileStore` does not help here, and the reason is in the type. `list()` answers
`id`, `file`, `title`, `type`, `url`, `receivedAt` and `screenshot` — everything
a listing page needs, and nothing that identifies a person. `contact` is not in
it, so finding one person's reports in a directory means `read()`ing them one
at a time. A database `store` with an index on `contact` is the same job done
once, and that is the whole of it: the library stores the field, and the index
is yours.

The id is the better handle, and it works today. `handleReport` answers `201`
with `{"id": …}` when your `store` gave back one, `sendReport` reads it, and the
hook and the panel hand it to you as `onSent(id)` and as `status.id` on the state
machine. The panel does not print it, so a reporter cannot quote a report
number unless you put it in your own confirmation — which is the whole of
"B-4711" as a reference in your inbox.

**Deleting the copy you hold.** `reports.remove(id)` deletes the JSON and the
picture together and answers whether there was one; a database `store` is a
`DELETE`. The inbox example wires it to a `POST /r/<id>/delete` behind the same
password as the rest of it, so the last twenty lines are copyable.

**The copies you made without deciding to.** This is the part that decides how
honest an answer you can give. A sink is a copy, and it outlives your row:

| Where the copy is | Who can delete it | What it takes |
|---|---|---|
| Your `store` — a database, or the `fileStore` directory | You | `DELETE`, or `reports.remove(id)`. The picture goes with the JSON; a directory nothing prunes keeps the older ones |
| Slack, Discord | The platform, with a bot token | A `chat.delete` or a `DELETE` on the message. **Not** the webhook URL a sink is given: an incoming webhook can post and cannot delete, and it does not learn the message's id |
| Microsoft Teams | The workflow, not the sink | A Workflows run keeps the card. Whether it can be removed is a permission question in the workflow, not a call this package can make |
| Mail — Resend, or your own SMTP server | Nobody | A sent mail is in your provider's log, in the recipient's inbox and in every backup either side keeps. There is no recall; the honest answer is a retraction |
| Sentry, GlitchTip, Bugsink | The provider | Its own retention, and its own organisation's setting. `sentrySink` uploads the screenshot as an attachment, so the picture is there too |
| GitHub, GitLab, Jira, Linear | The platform, and only partly | Close the issue, comment on it, delete the attachment. The body is a copy of your report and the tracker keeps its own history of what was edited |
| The reporter's own browser | The reporter | The queue deletes a report as soon as it is delivered. One that never went out sits in `localStorage` until it does, and `createQueue().clear()` is a button in *your* page, not something a server can call. It clears the reports for its own `endpoint`; one from 1.2.0 or earlier has none and stays for up to seven days, or `maxAgeMs` if that is longer, unless the queue has `adoptUnaddressed` |
| Your backups | Nobody, until they age out | A row deleted today is in yesterday's dump. Whatever you promise has to name the backup retention as well as the live one |

Four decisions follow, and they are cheaper now than after the first request.
Decide **before** you have reports whether a sink may carry anything personal, or
its retention is now part of your answer. Prefer a sink you can delete from. Give
the screenshot its own, shorter life than the text — it is the part that ages
badly, and deleting it early costs little. And write down the backup retention,
because it is the one that is always forgotten.

Log the erasure as carefully as you logged the intake. `onDecision` prints one
line per accepted report, carrying the fingerprint and nothing out of the report
itself, and a deletion is not a report — so the line you keep for "who asked,
which ids, when, what we answered" is one you write.

### No cookies, no fingerprinting, no third party

- **No cookies.** The library sets none and reads none. The one place a cookie
  is touched at all is `initPerf`, which lists cookie *names* so you can see
  what the page was carrying; a cookie value is never included, on any setting.
- **No fingerprinting.** The context is the page path and query, the viewport,
  the user agent, and — when the browser offers them — the language, the time
  zone, the screen size and pixel ratio, the colour scheme, whether the browser
  thought it was online, and the effective connection type. That is the whole
  list. No canvas, no fonts, no device enumeration, no identifier of any kind,
  and nothing stored anywhere to recognise the same browser twice.
- **No third party.** The package has no runtime dependency, and the client
  makes one request: the POST to your endpoint. `html-to-image` and `rrweb` are
  optional, are handed in by you, and run inside your page. The sinks run on
  your server and speak to the services you configured, with the keys you passed
  as arguments — never read from the environment behind your back.

The site at [bugbottle.dev](https://bugbottle.dev) keeps close to the same
promise, and there it is enforced rather than asserted. It sets no cookies, and
the one other host it talks to is our own visit counter.
`site/security-headers.conf` puts this on every response:

```
Content-Security-Policy: default-src 'self';
  script-src 'self' https://stats.mahoje.dk;
  connect-src 'self' https://stats.mahoje.dk; img-src 'self' data:;
  style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none';
  base-uri 'self'; form-action 'self'
```

`default-src 'self'` means no style, font or image may come from anywhere but
that host, and the two typefaces are served from it. Scripts and connections may
also reach `stats.mahoje.dk`, the cookieless Umami we host ourselves in the EU,
and a browser refuses a request to any other host. What the counter receives is in
the [privacy policy](https://bugbottle.dev/privacy/). Images may also be `data:`
URLs, because a screenshot in the demo panel is one. Inline style is allowed
because the panel used to need it; it no longer does. This is the site's policy
and not the library's: your own application writes its own. What bugbottle needs
in it is a `connect-src` that allows your endpoint and, with screenshots,
`data:` in `img-src`; the whole list is
[Under a Content-Security-Policy](#under-a-content-security-policy).

### What to write in your privacy policy

Adapt this, then walk the table above and strike the sentences about the fields
you left off:

> **Problem reports.** When you report a problem in [Application], we receive
> the message you write and, if you fill it in, the way to reach you that you
> give us. With it we receive technical details about the page you were on: its
> address within [Application], the size of your window, your browser's user
> agent, and the error messages the page had already logged. If you attach a
> screenshot, we receive a picture of the page as you saw it, with the contents
> of form fields hidden. We use this only to find and fix the problem you
> reported. It is stored on our own systems, [is shared with [issue tracker],
> which we use to track fixes,] and is deleted after [90] days. You can ask us
> at any time for a copy of the reports you have sent us, or for them to be
> deleted, by writing to [address]; we answer within [30] days.

Three habits are worth more than the paragraph itself. Say it where the reporter
is, next to the button, rather than only in a policy nobody opens. Describe what
you turned on rather than what the library can do. And when the answer
changes — turning screenshots or a replay on is a change of answer — change the
paragraph in the same release.

The last sentence is the one people leave out, and it is the only one the
library can help you keep. It promises an answer, and an answer needs the
[section above](#when-somebody-asks-for-the-data-you-already-have) behind it:
without a `contact` to search on you may not be able to say which reports were
theirs. Write the promise only where the index behind it exists.

## The payload

What arrives at your endpoint, with `extra` fields merged in at the top level:

```jsonc
{
  "type": "bug",                       // "bug" | "idea" | "other"
  "message": "The save button does nothing",
  "contact": "anna@example.com",       // only when the form asked and they answered
  "context": {
    "url": "/orders/42?tab=notes",     // path and query; no origin, no fragment
    "viewport": "1440x900",
    "userAgent": "Mozilla/5.0 …",
    "language": "en-GB",               // everything below is best-effort and
    "timezone": "Europe/Copenhagen",   // left out when the browser has no answer
    "screen": "2560x1440@2",
    "colorScheme": "dark",             // "dark" | "light"
    "online": true,
    "connection": "4g"
  },
  "console": [                         // bugs only by default, newest last
    { "ts": "2026-09-07T08:12:31.004Z", "level": "error", "message": "TypeError: …",
      "stack": [                       // uncaught errors and rejections only, max 10
        { "file": "https://app.test/assets/main.js", "line": 12, "col": 9, "fn": "saveOrder" }
      ] }
  ],
  "elements": [                        // only when the reporter pointed at something
    { "selector": "form#checkout > button:nth-of-type(2)", "tag": "button", "text": "Save order",
      "rect": { "x": 912, "y": 640, "width": 118, "height": 36 }, "attributes": { "type": "submit" } }
  ],
  "breadcrumbs": [                     // only while bugbottle/breadcrumbs is recording
    { "ts": "2026-09-07T08:12:30.400Z", "kind": "navigation", "from": "/orders/1", "to": "/orders/2" }
  ],
  "network": [                         // only while bugbottle/network is recording
    { "ts": "2026-09-07T08:12:31.004Z", "method": "POST", "url": "/api/orders", "status": 500, "ms": 812 }
  ],
  "replay": {                          // only while bugbottle/rrweb is recording
    "events": [{ "type": 2, "timestamp": 1757232751004, "data": {} }], "seconds": 31
  },
  "notes": [                           // the library's own words about the report,
    "Screenshot dropped: it did not fit in the offline queue."   // max 5, 200 chars
  ],
  "screenshotDataUrl": "data:image/png;base64,…",  // only when attached
  "screenshotRegion": {                // only for an area or an element, beside a picture
    "mode": "area", "rect": { "x": 0, "y": 1640, "width": 640, "height": 220 },
    "viewport": { "x": 0, "y": 240, "width": 640, "height": 220 }
  }
}
```

The same shape as a JSON Schema (2020-12), generated from the TypeScript types
at build time so it cannot drift from what the library sends:
[bugbottle.dev/schema/report.json](https://bugbottle.dev/schema/report.json),
shipped in the package as `bugbottle/report.schema.json`. It carries the JSDoc
as `description`s and the `MAX_*` ceilings as `maxLength`/`maxItems`, so a
receiver written in another language can enforce the same limits the validators
do. Extra top-level fields are allowed, exactly as `handleReport` allows them.

```ts
import Ajv from "ajv/dist/2020.js";
import schema from "bugbottle/report.schema.json" with { type: "json" };

const valid = new Ajv().compile(schema)(payload);
```

## API

### 1.0 — what it promises

From 1.0 this list is a contract rather than a description. Semantic versioning
applies to every name in it: **removing or renaming an export, an option or a
`data-*` attribute needs a major version**, **adding an entry point needs a
minor one**, and a patch changes behaviour only where the behaviour was a bug.
The seven naming rules in `AGENTS.md` are what the next name will be chosen by,
and `docs/api-audit-1.0.md` holds the whole surface — every export of every
entry point, generated from the build — so a rename is visible as a diff rather
than as a surprise. `tests/exports.test.ts` fails if the exports map, this
section or `AGENTS.md` stop agreeing.

What is *not* frozen: the wire format grows fields rather than changing them (a
report is validated field by field, so an older server ignores a newer one's
additions), the bundle sizes are budgets rather than promises, and anything
under `site/`, `examples/` or `scripts/` is not published at all.

**`bugbottle`** — `initConsoleBuffer`, `getConsoleBuffer`, `resetConsoleBuffer`,
`captureScreenshot` (with `CaptureInfo`, `DEFAULT_BYTES_PER_PIXEL_ESTIMATE` and
the `MaskOptions` of its `mask` option, whose defaults are
`DEFAULT_MASK_SELECTOR`, `DEFAULT_BLOCK_SELECTOR` and `DEFAULT_MASK_COLOUR`),
`collectContext`, `pickElement`, `describeElement`, `buildSelector`,
`buildReport`, `sendReport`, `scrubReport`, `scrubUrl`, `BUILTIN_SCRUBBERS`,
`fingerprint`, `stableHash`,
`ScreenshotTooLargeError`, `SendFailedError`, `SendTimeoutError`,
`REPORT_TYPES`, `isReportType`, and the shared types and limits — including the
`StackFrame` type, `MAX_STACK_FRAMES`, `MAX_STACK_STRING_LENGTH`,
`MAX_CONTACT_LENGTH`, `MAX_TIMESTAMP_LENGTH`, `MAX_CONTEXT_LENGTHS`, and
(1.1) `SCREENSHOT_MODES` and `MAX_REGION_COORDINATE`.

The validators and `toMarkdown` are **not** here: they are what a receiving
server does with a report that has arrived, so since 1.0 they live on
`bugbottle/server` alone. `REPORT_TYPES` and `isReportType` stay, because the
panel and the adapters build the type radiogroup out of them and `ReportType`
would otherwise be a type with no values behind it.

The option and payload types come with them: `BugReport`, `ReportContext`,
`ReportType`, `ConsoleEntry`, `ConsoleLevel`, `ElementRef`, `Breadcrumb`,
`BreadcrumbKind`, `NetworkEntry`, `PerfSnapshot`, `StorageSnapshot`,
`StorageKeyRef`, `ReplayCapture`, `ReplayEvent`, `ScreenshotRegion`,
`ScreenshotMode`, `RegionRect`, `BuildReportInput`,
`SendOptions`, `SendResult`, `CaptureOptions`, `ConsoleBufferOptions`,
`PickOptions`, `ScrubOptions`, `Scrubber`, `ScrubberName`, `FingerprintInput`,
and the two defaults `DEFAULT_SEND_TIMEOUT_MS` (15 s) and `DEFAULT_REPLACEMENT`
(what a scrubber writes in place of what it found).

**`dist/bugbottle.js`** — the everything script-tag build: `window.bugbottle` with
`mount`, `initConsoleBuffer`, `initBreadcrumbs`, `initNetwork`, `initPerf`,
`createQueue`,
`locales`,
`resolveLocale`, `scrubReport`, `createSigner`, `buildReport`, `sendReport`,
`pickElement`,
`onShortcut`, `onUncaughtError`, `onShake`, `requestShakePermission`,
`version`, and
`data-*` auto-mount. See "One script tag".

**`dist/bugbottle.slim.js`** — the same build without `createAnnotator`,
`initPerf`, `onShake`, `requestShakePermission` and `initNetwork`, and so
without `data-annotate`, `data-perf`, `data-shake` and `data-network`, which it
warns about once on the console. See "Two builds".

**WordPress** — the plugin at
[github.com/mahope/bugbottle-wordpress](https://github.com/mahope/bugbottle-wordpress)
bundles this build, adds the receiving endpoint, stores reports as a private
post type with an admin list, and emails them if you want. One activation. See
[WordPress](#wordpress).

**`bugbottle/annotate`** — `createAnnotator`, and the `Annotator`,
`AnnotatorOptions` and `AnnotateTool` types. See "Marking the picture".

**`bugbottle/region`** (1.1) — `captureArea`, `captureElement`,
`captureRegion` (the three modes behind one function, the shape the panel takes
it in), `selectArea` (the overlay alone, resolving with the rectangle), the
geometry under them — `normaliseDrag`, `computeCropBox`,
`chooseRegionPixelRatio` — with `DEFAULT_MIN_AREA_SIZE`,
`DEFAULT_ELEMENT_PADDING` and `MAX_REGION_CANVAS_PIXELS`, and the
`RegionCaptureOptions`, `RegionCapture`, `SelectAreaOptions`, `AreaSelection`,
`PictureGeometry` and `Point` types. See "Choosing what the picture shows".

**`bugbottle/keyboard-picker`** (1.3) — `pickElementWithKeyboard`, and the
`KeyboardPickOptions` type. See "Pointing at the element".

**`bugbottle/breadcrumbs`** — `initBreadcrumbs`, `getBreadcrumbs`,
`resetBreadcrumbs`, `isBreadcrumbsActive`, and the `BreadcrumbsOptions` type.

**`bugbottle/network`** — `initNetwork`, `getNetwork`, `resetNetwork`,
`isNetworkActive`, and the `NetworkOptions` and `NetworkEntry` types.

**`bugbottle/perf`** — `initPerf`, `getPerf`, `getStorageSnapshot`,
`resetPerf`, `isPerfActive`, and the `PerfOptions`, `PerfSnapshot`,
`StorageSnapshot` and `StorageKeyRef` types. See "Performance and storage".

**`bugbottle/queue`** — `createQueue`, `SCREENSHOT_NOTE`, and the `Queue`,
`QueueOptions`, `QueueStorage`, `QueuedReport` and `MaybePromise` types. See
"When the network is down".

**`bugbottle/queue-idb`** — `createIdbStorage` and the `IdbStorageOptions`
type: the queue's reports in IndexedDB rather than `localStorage`, where a
screenshot fits. See "When the network is down".

**`bugbottle/rrweb`** — `attachRrweb`, `getReplay`, `resetRrweb`,
`isRrwebAttached`, `DEFAULT_REPLAY_SECONDS`, `DEFAULT_REPLAY_MAX_BYTES`,
`REPLAY_CHECKOUT_MS`, `REPLAY_MASK_SELECTOR`, `REPLAY_BLOCK_SELECTOR`, and the
`RrwebOptions`, `RrwebRecord`, `RrwebRecordOptions`, `RrwebEvent`,
`ReplayCapture` and `ReplayEvent` types. See "Replay with rrweb".

**`bugbottle/sign`** — `createSigner`, `computeSignature`, `hmacHex`,
`DEFAULT_SIGNATURE_HEADER`, and the `SignerOptions` type. See "Signing
requests".

**`bugbottle/triggers`** — `onShortcut`, `onUncaughtError`, `parseShortcut`,
`matchesShortcut`, `isEditableTarget`, `eventSource`, `deepActiveElement`,
`isApplePlatform`, `describeUncaught`,
`DEFAULT_SHORTCUT`, `DEFAULT_DEDUPE_MS`, and the `Shortcut`, `ShortcutEvent`,
`ShortcutOptions`, `UncaughtError`, `UncaughtErrorOptions` and `ListenerHost`
types.

**`bugbottle/shake`** — `onShake`, `requestShakePermission`,
`DEFAULT_SHAKE_THRESHOLD`, `DEFAULT_SHAKE_COOLDOWN_MS`,
`DEFAULT_SHAKE_WINDOW_MS`, and the `ShakeOptions` and `ShakeEvent` types. See
"Shake to report".

**`bugbottle/react`** — `useBugReport`, `BugReportBoundary`,
`createRootErrorHandlers`, `describeRenderError`, and the
`BugReportBoundaryProps`, `ReportErrorOptions`, `RootErrorHandlerOptions` and
`RootErrorHandlers` types.

**`bugbottle/vue`** — `useBugReport`, a composable over refs, and the
`UseBugReportOptions` and `BugReportStatus` types. Optional peer `vue` >= 3.

**`bugbottle/svelte`** — `createBugReport`, a readable store plus the actions,
and the `BugReportView`, `UseBugReportOptions` and `BugReportStatus` types.
Optional peer `svelte` >= 4.

**`bugbottle/solid`** — `createBugReport`, accessors over the same machine plus
the actions, and the `UseBugReportOptions` and `BugReportStatus` types.
Optional peer `solid-js` >= 1.8.

**`bugbottle/html-to-image`** — `htmlToImage`, a `ScreenshotRenderer`.
Requires `html-to-image`, which it loads on the first capture.

**`bugbottle/ui`** — `mountBugbottle`, and the `MountOptions` (whose
`annotate` takes `createAnnotator` itself, whose `region` takes
`captureRegion`, whose `shake` takes `onShake`, and whose `network` and `perf`
take `initNetwork` and `initPerf`),
`Theme`, `Brand` and `BugbottleWidget` types.

**`bugbottle/locales`** — `en`, `da`, `sv`, `nb`, `de`, `nl`, `fr`, `es`,
`locales`, `resolveLocale`, `enMessages` (the English `messages` on their own,
so the hook can default without dragging eight languages in), and the `Locale`,
`Messages`, `UiTexts`, `EmailTexts` types.

**`bugbottle/locales-extra`** — `it`, `pl`, `pt`, `fi`, `uk` and
`localesExtra`, the five optional languages in the same `Locale` shape. Nothing
imports this entry, so a site that does not ask for it never carries it.

**`bugbottle/server`** — `handleReport` (with `clientAddress`, the
`TrustProxyOptions` type, and the `ReportDecision` and `DecisionReason`
types `onDecision` is handed), `expressHandler`, `fastifyHandler`, `fileStore`
(whose store answers `store`, `list`, `read`, `remove`, `prune` and `refresh`,
with `DEFAULT_MAX_REPORTS` and the `FileStore`, `FileStoreOptions`,
`StoredReport` and `StoredReportFile` types), `toResend`,
`toWebhook`, `toGithub`, `toLinear`, `validateReport`, `collectExtra`, `resetRateLimits`,
`resetDedupe`, `resetSignatures`, `fingerprint`, `stableHash`,
`decodeScreenshotDataUrl`, `normaliseMessage`, `normaliseContact`,
`looksLikeEmail`,
`normaliseContext`, `normaliseConsole`, `normaliseElements`,
`normaliseBreadcrumbs`, `normaliseNetwork`, `normalisePerf`,
`normaliseStorage`, `normaliseReplay`, `normaliseNotes`, `normaliseScreenshotRegion`
(1.1), `isReportType`, `toMarkdown`,
`scrubReport`, `scrubUrl`,
`sendReportEmail`, `sendReportWebhook`, `createGithubIssue`,
`createLinearIssue`, `smtpSink`, `sendReportSmtp`, `buildMessage`,
`foldHeader`, `dotStuff`, `DEFAULT_SMTP_PORT`, `DEFAULT_SMTP_TIMEOUT_MS`,
`SMTP_TLS_PORT`, `SMTP_NO_REPLY`, the `SmtpSink`, `SmtpSinkOptions` and
`SendReportSmtpResult` types, `jiraSink`, `buildJiraDescription`, `jiraBaseUrl`,
`jiraAuthHeader`, `messageFromJiraBody`, `DEFAULT_JIRA_ISSUE_TYPE`,
`MAX_JIRA_CONSOLE_ENTRIES`, `MAX_JIRA_SUMMARY`, the `JiraSink`,
`JiraSinkOptions`, `CreateJiraIssueResult`, `AdfDoc` and `AdfNode` types,
`gitlabSink`, `messageFromGitlabBody`, `DEFAULT_GITLAB_HOST`,
`MAX_GITLAB_DESCRIPTION`, `MAX_GITLAB_TITLE`, the `GitlabSink`,
`GitlabSinkOptions` and `CreateGitlabIssueResult` types,
`slackSink`, `discordSink`, `teamsSink`, `buildSlackMessage`,
`buildDiscordMessage`, `buildTeamsMessage`, `escapeSlack`, `escapeTeams`,
`DISCORD_COLOURS`, `TEAMS_CARD_SCHEMA`, `TEAMS_CARD_VERSION`,
`TEAMS_CARD_CONTENT_TYPE`, the `MAX_SLACK_*`,
`MAX_DISCORD_*` and `MAX_TEAMS_*` limits, `MAX_CHAT_CONSOLE_ENTRIES`, the `SlackSinkOptions`,
`DiscordSinkOptions`, `TeamsSinkOptions`, `ChatSink`, `ChatSinkContext` and
`UrlFrom` types,
`sentrySink`, `buildSentryEvent`, `buildSentryEnvelope`, `parseSentryDsn`,
`sentryAuthHeader`, `clipBytes`, `SentrySinkError`, `SENTRY_CLIENT`,
`SENTRY_CLIENT_NAME`, `SENTRY_CLIENT_VERSION`, `SENTRY_VERSION`,
`DEFAULT_SENTRY_RETRY_AFTER`, the `MAX_SENTRY_*` limits, and the
`SentrySinkOptions`, `SentrySinkContext`, `SentryDsn`, `SentryEnvelope`,
`SentryItemType` and `SentryTruncation` types,
`InvalidScreenshotError`, `SinkError`, `SinkTimeoutError`, `REPORT_TYPES`,
the `DEFAULT_MAX_BODY_BYTES`, `DEFAULT_BODY_TIMEOUT_MS` and
`DEFAULT_SINK_TIMEOUT_MS` defaults, the `ValidatedReport`,
`HandleReportOptions`, `HandleReportResult`, `RateLimitOptions`,
`RateLimitStore`, `DedupeOptions`, `DedupeStore`, `DedupeEntry`,
`SignatureOptions`, `ReportSink` and
`SinkContext` and `ReplayStore` types, `DEFAULT_SIGNATURE_SKEW_MS`,
`MAX_SIGNATURE_ENTRIES`, `MAX_SIGNATURE_ENTRIES_PER_SECOND`,
`MAX_SIGNATURE_SECONDS`,
`BAD_SIGNATURE_ERROR`, the two refusal messages `EMPTY_MESSAGE_ERROR` and
`TOO_LARGE_ERROR`, the `StackFrame` type, and the `MAX_*` limits, including
`MAX_STACK_FRAMES`, `MAX_STACK_STRING_LENGTH`, `MAX_TIMESTAMP_LENGTH`,
`MAX_CONTEXT_LENGTHS`,
`MAX_EXTRA_KEYS`, `MAX_EXTRA_STRING_LENGTH`, `MAX_DEDUPE_ENTRIES`,
`MAX_RATE_LIMIT_BUCKETS` and `MAX_RATE_LIMIT_KEY_LENGTH`.

Each sink's options and result travel with it: `SendReportEmailOptions` and
`SendReportEmailResult`, `SendReportWebhookOptions` (and its
`SendReportWebhookTarget` and `WebhookFormat`) with `SendReportWebhookResult`,
`CreateGithubIssueOptions` with `CreateGithubIssueResult`,
`CreateLinearIssueOptions` with `CreateLinearIssueResult`, and the `FetchLike`
every one of them takes as `fetch`. `expressHandler` brings the two structural
types it reads an Express request and response through, `ExpressRequestLike`
and `ExpressResponseLike`; `fastifyHandler` the same pair for a Fastify route,
`FastifyRequestLike` and `FastifyReplyLike`.

**`bugbottle/report.schema.json`** — the JSON Schema for the payload, also
served at [bugbottle.dev/schema/report.json](https://bugbottle.dev/schema/report.json).

**`bugbottle/openapi.json`** — the OpenAPI 3.1 description of the report
endpoint, generated from that schema and from `handleReport`'s answers, also
served at [bugbottle.dev/schema/openapi.json](https://bugbottle.dev/schema/openapi.json).

Ships as ESM with TypeScript declarations. Node 18+ on the server; any
evergreen browser on the client.

## Releasing

`npm run release -- patch` (or `minor`/`major`/`x.y.z`) checks that the version
exceeds `package.json`, the local release tags and npm before it changes any file,
and stops when npm cannot be asked. It then bumps the version, commits, and
pushes `main` and the tag atomically. A rejected push leaves the local commit and
tag in place; see
[release recovery](https://github.com/mahope/bugbottle/blob/main/CONTRIBUTING.md#release-gate-and-recovery)
before retrying.
CI publishes to npm and creates the GitHub release.

## Licence

MIT

## A working example

Both examples live in the repository, not in the tarball: `npm pack` ships
`dist/` and nothing else, so a reader who came here from npmjs.com does not
have them. The round trip they show is the two files in
[A first report, end to end](#a-first-report-end-to-end), which is in this
page and needs nothing but the package you just installed. Clone the
repository to run the example itself.

`examples/vanilla-js` is a complete round trip with no build step: a Node
http server that receives and validates a report using `bugbottle/server`,
and a plain HTML form that captures a screenshot and posts it.

```bash
cd examples/vanilla-js
npm install
node server.mjs
```

Open http://localhost:8787, write a message, send, and watch the server print
the validated report.

`examples/inbox` is the next step: the same round trip, but the reports stay.
A dependency-free Node server that receives them with `handleReport`, writes
each one to disk as JSON beside its PNG, and serves a read-only inbox — a
list, a detail page with the rendered Markdown and the picture, copy as
Markdown, delete — behind one password from `INBOX_PASSWORD`, which it refuses
to start without. Small enough to run one per client site on a €4 VPS behind
Caddy, and honest about being an example rather than a product: no accounts,
no search, no assignment.

```bash
npm run build
INBOX_PASSWORD=$(openssl rand -base64 24) node examples/inbox/server.mjs
```

It ships with a `Dockerfile`, a `compose.yml` and a `Caddyfile`, so putting one
on a VPS is `docker compose up` and a domain; its README walks through Dokploy
in eight lines. Reports land on a named volume, the image runs as a non-root
user and installs nothing, and `GET /health` is public for the platform's
check. `GET /metrics` is behind the password with everything else and answers
in OpenMetrics text — one counter per `onDecision` reason, how many reports are
on disk, and when the newest arrived — so Prometheus can alert on an endpoint
that has quietly stopped receiving.

Read `examples/inbox/README.md` before you put one on the internet — the
screenshots are on disk, so the disk is the bucket the privacy section above
is about.

## GitHub Action

Validate bug reports collected by the widget inside CI — useful when your
endpoint exports reports as JSON files (e.g. into a repository or artifact)
and you want malformed ones caught before they reach your issue tracker.

```yaml
- uses: mahope/bugbottle/action@main
  id: reports
  with:
    reports-glob: "reports/*.json"     # required
    require-screenshot: false          # fail reports without a screenshot
    max-report-size-kb: 4096           # reject oversized report files
```

Outputs `valid-count` and `invalid-count`. The job fails if any report is
malformed or no files match. Read the counts with
`${{ steps.reports.outputs['valid-count'] }}` and
`${{ steps.reports.outputs['invalid-count'] }}`. Counts are appended to the
runner-provided `GITHUB_OUTPUT` file after validation, even when reports fail.
Zero runtime dependencies.

After checkout, this repository can invoke the action with `uses: ./action`.
For standalone use, pass the same environment names the runner supplies
(hyphens are preserved):

```bash
env 'INPUT_REPORTS-GLOB=reports/*.json' \
  'INPUT_REQUIRE-SCREENSHOT=false' 'INPUT_MAX-REPORT-SIZE-KB=4096' \
  node action/index.cjs
```

Without `GITHUB_OUTPUT`, standalone validation still prints its summary and
returns the validation exit status, but exports no step outputs. Set
`GITHUB_OUTPUT` to a writable file path to append `valid-count=<number>` and
`invalid-count=<number>` lines; no legacy stdout output commands are emitted.

`reports-glob` matches the whole path relative to the workspace, using `/`
as the directory separator. Matching is case-sensitive:

| Pattern | Meaning |
| --- | --- |
| `*` | Zero or more characters within one path segment |
| `?` | Exactly one character within one path segment |
| `**` | Zero or more characters, including directory separators |
| `**/` | Zero or more complete directory segments |

For example, `reports/**/*.json` includes `reports/a.json`,
`reports/nested/a.json` and deeper reports. `reports/*.json` includes only
direct children. Neither matches `.txt` files or `reports-other/a.json`.
Single `*` and `?` never cross `/` or `\`. Other characters, including regex
punctuation, are literal; character classes, brace expansion, negation,
escape syntax and multiple patterns are not supported. Dotfiles are included,
but `.git` and `node_modules` directories are always skipped.

`max-report-size-kb` defaults to `4096`, with 1 KB = 1024 bytes. Set it to a
positive safe integer (at most `9007199254740991`), using decimal digits only.
Fractional KB values are not supported: whole KB keeps the limit unambiguous
and avoids silently rounding fractions. Text, numeric suffixes, zero, negatives,
non-finite values and other number formats fail with a configuration error
before any reports are scanned or read; report counts are not emitted.
With a valid limit, files above it fail as `unreadable or oversized` and count
toward `invalid-count`; files at or below it proceed to report validation.

## Who makes it

Mads Holst Jensen, a freelance web and AI developer in Denmark. bugbottle came
out of client projects where "the save button does nothing" arrived by email
with nothing attached. [mahoje.dk](https://mahoje.dk) · mads@mahope.dk

There is no paid tier and none is implied by the licence: the library, this
documentation, the panel and the server half are the same for everybody. What
a donation would go to, and what it would not buy, is written down on
[bugbottle.dev/support](https://bugbottle.dev/support/). The site has a
[privacy policy](https://bugbottle.dev/privacy/) and
[terms](https://bugbottle.dev/terms/); bugbottle is published by Mahope,
CVR 39413892.
