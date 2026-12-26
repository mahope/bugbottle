/**
 * An optional, ready-made report panel: a floating button and a small dialog,
 * rendered in a shadow root so your styles and its styles never meet.
 *
 * The headless core stays headless. This is a separate entry point
 * (`bugbottle/ui`) for the applications that want something on the page in
 * five minutes and are happy to brand it with a handful of CSS variables and
 * a locale, rather than build a form.
 *
 * Everything the reporter reads comes from a `Locale`; everything they see
 * comes from `Theme` and `Brand`. Custom properties (`--bb-primary` and
 * friends) pierce the shadow root, so a stylesheet can also restyle it from
 * outside without touching JavaScript.
 */

import type { createAnnotator, AnnotateTool, Annotator } from "../annotate.ts";
import {
  captureScreenshot,
  ScreenshotTooLargeError,
  type CaptureOptions,
  type ScreenshotRenderer,
} from "../capture.ts";
import { pickElement } from "../element-picker.ts";
import { en, sentLine, type Locale, type Messages, type UiTexts } from "../locales.ts";
import type { initNetwork, NetworkOptions } from "../network.ts";
import type { initPerf, PerfOptions } from "../perf.ts";
import {
  MAX_ELEMENTS,
  MAX_MESSAGE_LENGTH,
  REPORT_TYPES,
  type BugReport,
  type ElementRef,
  type ReportType,
  type ScreenshotMode,
  type ScreenshotRegion,
} from "../report-core.ts";
import type { Queue } from "../queue.ts";
import {
  buildReport,
  sendReport,
  SendFailedError,
  type BuildReportInput,
  type SendOptions,
} from "../send.ts";
import type { captureRegion, RegionCaptureOptions } from "../region.ts";
import type { onShake, ShakeOptions } from "../shake.ts";
import { applySheet } from "../sheet.ts";
import { DEFAULT_SHORTCUT, onShortcut, onUncaughtError } from "../triggers.ts";

export type Theme = {
  /** Accent: trigger button, primary action, focus ring. */
  primary?: string;
  /** Text on the accent colour. */
  onPrimary?: string;
  background?: string;
  text?: string;
  /** Secondary text: intro, notes, status. */
  muted?: string;
  border?: string;
  /** Border radius of the panel and controls, e.g. `"12px"`. */
  radius?: string;
  /** Font stack. Defaults to the system UI font. */
  font?: string;
  shadow?: string;
  zIndex?: number;
  /**
   * Distance from the left or right edge of the viewport, as a CSS length.
   * Default `"16px"`. Like the colours it is a custom property on the host
   * (`--bb-offset-x`), so a media query in the application's own stylesheet
   * can move the button at a breakpoint.
   */
  offsetX?: string;
  /** Distance from the top or bottom edge, as a CSS length. Default `"16px"` (`--bb-offset-y`). */
  offsetY?: string;
  position?: "bottom-right" | "bottom-left" | "top-right" | "top-left";
  /** `"auto"` follows `prefers-color-scheme`. Default `"auto"`. */
  scheme?: "light" | "dark" | "auto";
};

export type Brand = {
  /** Shown in the panel header. Defaults to the locale's title. */
  name?: string;
  /** An image URL, or an inline `<svg>…</svg>` string. Shown before the title and on the trigger. */
  logo?: string;
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export type MountOptions = {
  /** Endpoint that receives the report. Required. */
  endpoint: string;
  /** How to take the picture. Without it the screenshot row is not rendered. */
  screenshot?: ScreenshotRenderer;
  /** A bundled locale from `bugbottle/locales`, or your own. Default English. */
  locale?: Locale;
  /** Override individual labels of the locale. */
  texts?: DeepPartial<UiTexts>;
  /** Override individual status messages of the locale. */
  messages?: Partial<Messages>;
  theme?: Theme;
  brand?: Brand;
  /** Which report types to offer. Default all three. */
  types?: readonly ReportType[];
  initialType?: ReportType;
  /** Attach the console buffer. Default: for bugs only. */
  consoleFor?: (type: ReportType) => boolean;
  /** Tick the screenshot box by default. Default: for bugs only. */
  screenshotFor?: (type: ReportType) => boolean;
  /**
   * What to hide in the screenshot. Field values, `contenteditable` text and
   * the `data-bugbottle-mask` / `data-bugbottle-block` regions are masked by
   * default; pass an object to narrow it, or `false` to photograph the page as
   * the reporter sees it. See `CaptureOptions["mask"]`.
   */
  mask?: CaptureOptions["mask"];
  /**
   * Ask the reporter how to reach them. Off by default, and deliberately: a
   * field that asks for an address is a promise to answer, and a promise is
   * the application's to make, not the library's.
   *
   * `true` renders an optional email field under the message; `"required"`
   * renders the same field and refuses to send without it, through the same
   * inline error the empty message uses. What the reporter types travels as
   * `contact` on the report — free text, so a phone number is a fine answer
   * whatever the input says.
   */
  contact?: false | true | "required";
  /**
   * Offer the element picker. Default true. With `region` the row's element
   * mode stands in for it, so the picker's own button is not rendered even
   * when this is true, and `false` leaves the element mode out of the row.
   */
  elementPicker?: boolean;
  /**
   * What the element picker's button starts. Default `pickElement`, which
   * waits for a click. Hand in `pickElementWithKeyboard` from
   * `bugbottle/keyboard-picker` and the reporter can also walk the page with
   * Tab and the arrow keys. With `region` the picker goes there instead:
   * `region: { on: captureRegion, picker: pickElementWithKeyboard }`.
   */
  picker?: typeof pickElement;
  /**
   * Offer "Edit picture" once a screenshot has been taken: a rectangle, an
   * arrow and a blur that pixelates what it covers. Hand in `createAnnotator`
   * from `bugbottle/annotate` to get the button; leave it out and the panel
   * never mentions the annotator and never carries it. The same seam as
   * `screenshot`, `scrub` and `sign`: an optional capability is a function you
   * pass in, so a bundler can drop what nobody asked for.
   */
  annotate?: typeof createAnnotator | false;
  /**
   * Replace the screenshot box with one row of four buttons — no picture,
   * whole page, select an area, pick an element — so the picture can show
   * only the part of the page the report is about. Picking an element here
   * also attaches it, so the separate "Point at the element" button is not
   * rendered, whatever `elementPicker` says; `elementPicker: false` leaves the
   * element mode out instead. Hand in `captureRegion` from `bugbottle/region`;
   * `{ on: captureRegion, annotate: true }` outlines the choice on the whole
   * page instead of cutting it out. Leave it out and the panel keeps the box
   * and never carries the overlay. Needs `screenshot`.
   */
  region?: typeof captureRegion | ({ on: typeof captureRegion } & RegionCaptureOptions) | false;
  /**
   * `false` renders no floating button — call `open()` from your own control.
   * An element or selector makes that element the trigger instead.
   */
  trigger?: false | HTMLElement | string;
  /**
   * Key combination that opens and closes the panel. Default `"mod+shift+b"`,
   * where `mod` is Command on a Mac and Control everywhere else. `false`
   * installs no listener. Never fires while the reporter is typing in a field.
   */
  shortcut?: string | false;
  /**
   * Open the panel when the reporter shakes the phone. Off by default, because
   * on iOS it needs a permission the application has to ask for from a button
   * of its own — see `requestShakePermission` and the documentation.
   *
   * The same seam as `annotate`: hand in the detector and only the pages that
   * want the gesture carry it. `shake: onShake` from `bugbottle/shake` takes
   * the defaults; `shake: { on: onShake, threshold: 12 }` tunes them.
   */
  shake?: typeof onShake | ({ on: typeof onShake } & ShakeOptions) | false;
  /**
   * Record the failed and slow requests, so a report carries what the network
   * was doing when it was written. The same seam again: `network: initNetwork`
   * from `bugbottle/network` takes the defaults — including this panel's
   * `endpoint`, so a report never describes its own delivery — and
   * `network: { on: initNetwork, all: true }` tunes them. The panel starts the
   * recorder on mount and stops it in `destroy()`.
   */
  network?: typeof initNetwork | ({ on: typeof initNetwork } & NetworkOptions) | false;
  /**
   * Record the Web Vitals, the load milestones and the storage snapshot.
   * `perf: initPerf` from `bugbottle/perf` takes the defaults;
   * `perf: { on: initPerf, storage: false }` tunes them. Started on mount and
   * stopped in `destroy()`, like `network`.
   */
  perf?: typeof initPerf | ({ on: typeof initPerf } & PerfOptions) | false;
  /**
   * Open the panel when the page throws an error nobody caught. Off by default:
   * a panel that appears uninvited is a decision about the product, not a
   * default. On, it opens once per distinct error, sets the type to bug and
   * shows the locale's `openedByError` line; `{ prefill: true }` also puts the
   * error message in the box. Nothing is sent until the reporter presses send.
   */
  openOnError?: boolean | { prefill?: boolean };
  /** Where to mount. Default `document.body`. */
  container?: HTMLElement;
  /**
   * Extra fields merged into every report — app version, tenant id. A function
   * is called once per report, when Send is pressed, for a value that changes
   * while the panel is mounted: the signed-in account, a running timer.
   */
  extra?: Record<string, unknown> | (() => Record<string, unknown> | undefined);
  headers?: SendOptions["headers"];
  credentials?: SendOptions["credentials"];
  timeoutMs?: SendOptions["timeoutMs"];
  /**
   * Replace the global `fetch`. Mostly for tests and for demonstrations that
   * have no endpoint to talk to.
   */
  fetch?: SendOptions["fetch"];
  parseError?: SendOptions["parseError"];
  /**
   * Redact the assembled report before it is sent. Pass the scrubber:
   * `import { scrubReport } from "bugbottle"; scrub: scrubReport`.
   */
  scrub?: BuildReportInput["scrub"];
  /**
   * Last look at the report. Return it, a changed copy, or `null` to drop it.
   * A dropped report still shows the reporter the ordinary thank-you panel.
   */
  beforeSend?: SendOptions["beforeSend"];
  /**
   * Signs the body before it is sent. Pass the signer:
   * `import { createSigner } from "bugbottle/sign"; sign: createSigner({ key })`.
   * A key in the browser is public, so this deters spam rather than
   * authenticating anybody. See the documentation.
   */
  sign?: SendOptions["sign"];
  /**
   * Where a report goes when the send fails. Pass a queue from
   * `bugbottle/queue` and the reporter is thanked with the `queued` message
   * rather than shown an error; the report is delivered when the browser is
   * online again. A 4xx is never queued — the server has already refused it.
   *
   * The queue arrives already built, so the panel cannot hand it anything:
   * a signed endpoint needs the same `sign` function given to
   * `createQueue({ endpoint, sign })` as well as here, or the queued reports
   * are delivered unsigned. The script tag does that wiring itself from
   * `data-sign-key`.
   */
  queue?: Queue;
  /**
   * Called after the server accepted a report, with the id it answered with
   * and the report exactly as it was sent — for a toast, or for handing the
   * same words to another tool.
   */
  onSent?: (id: string | undefined, report: BugReport & Record<string, unknown>) => void;
  /**
   * How the id the server answered with is written in the confirmation, e.g.
   * `(id) => id.slice(0, 8)` for a uuid that the application's own lists show
   * shortened. Default: the id as it came. `onSent` still gets the full id.
   */
  formatReportId?: (id: string) => string;
  onError?: (error: unknown) => void;
};

export type BugbottleWidget = {
  /**
   * Opens the panel, and `message` seeds the text box for a caller that
   * already knows why it is opening: a framework's error hook, a route change
   * that failed, a 500 page. A reporter looking at a broken page is the one
   * person who is least inclined to type, so the error text they were never
   * shown is put in front of them to write about.
   *
   * It is clipped to `MAX_MESSAGE_LENGTH`, which is the number the server
   * keeps anyway, and it never overwrites a draft: somebody who was already
   * typing keeps what they wrote.
   */
  open(options?: { message?: string }): void;
  close(): void;
  toggle(): void;
  /** Removes the widget and its listeners. */
  destroy(): void;
  /** The element carrying the shadow root. Set `--bb-*` custom properties here. */
  host: HTMLElement;
  /** Swap language at runtime. */
  setLocale(locale: Locale): void;
};

/** What the row of picture buttons can choose: no picture, or one of the modes. */
type ShotChoice = "none" | ScreenshotMode;

/** Longest Send waits for a picture that is still being taken. */
const SHOT_WAIT_MS = 5_000;

const POSITIONS: Record<NonNullable<Theme["position"]>, string> = {
  "bottom-right": "right:var(--bb-offset-x,16px);bottom:var(--bb-offset-y,16px);",
  "bottom-left": "left:var(--bb-offset-x,16px);bottom:var(--bb-offset-y,16px);",
  "top-right": "right:var(--bb-offset-x,16px);top:var(--bb-offset-y,16px);",
  "top-left": "left:var(--bb-offset-x,16px);top:var(--bb-offset-y,16px);",
};

/*
 * The stylesheet ships as bytes, so it carries no comments of its own. Two
 * things in it are not obvious. `--bb-error` and `--bb-accent-text` exist
 * because the default red and the default accent are readable on white and
 * not on #111827, and both are drawn as text; the dark scheme lightens them
 * and leaves `--bb-primary` alone, so the trigger keeps its brand colour. The
 * accent is lightened by mixing the host's own colour with white, so a red
 * brand gets a red focus ring; 45% is the most of it that still leaves pure
 * black readable on that ground. The fixed blue is only for a browser without
 * `color-mix`, where a variable holding one would take the focus ring with it.
 * `.close` and `.rm` carry a minimum size because 24x24 is the smallest
 * target WCAG 2.2 accepts and an icon button is otherwise smaller than that.
 * The `canvas` rule sets a width and leaves the height automatic so the box
 * keeps the picture's own shape: the annotator maps a pointer position onto a
 * pixel through that box, and a letterboxed canvas would map it wrongly.
 *
 * The `forced-colors` block is the third. Windows High Contrast replaces every
 * used colour with one from a system palette, so `--bb-*` stops being read and
 * anything that was only a colour disappears: the trigger and the send button
 * lose the background that was their whole shape, and the selected type, the
 * active annotator tool and the armed picker lose the accent that said which
 * one they were. System colour keywords are the exception — they resolve to
 * the forced palette rather than being overridden — so the block redraws those
 * states with `ButtonText`, `Highlight` and `HighlightText`, keeps the focus
 * ring on `Highlight`, and says "disabled" with `GrayText` rather than with the
 * opacity that forced colours do not dim.
 *
 * `forced-color-adjust:none` appears three times and nowhere else. Twice it is
 * because the colour is the content rather than the chrome: the attached
 * picture and the annotator canvas drawn over it, where a mark's colour is the
 * mark. Their borders are then named explicitly, because turning the
 * adjustment off would otherwise leave them the light grey of `--bb-border`.
 * The third time is the selected state, and it is there for a subtler reason:
 * Chrome paints a `Canvas`-coloured backplate behind text in forced colours,
 * so a `HighlightText` label on a `Highlight` fill comes out white on white and
 * the word vanishes. Turning the adjustment off suppresses the backplate, and
 * costs the reporter's palette nothing, because every colour in that rule is a
 * system colour and still resolves to their theme. `scripts/a11y-audit.mjs`
 * photographs this; it is not a thing axe can see.
 *
 * The panel's height is capped at the viewport, less both offsets and the
 * 64px the trigger and its gap take, and it scrolls inside itself past that:
 * on a phone the picture editor makes the panel taller than the screen, and a
 * fixed box that overflows upwards puts its own title and close button where
 * nobody can reach them. `100vh` comes first for a browser without `dvh`.
 *
 * Under a finger (`pointer:coarse`) the fields are 16px, because iOS zooms the
 * whole page in on a smaller one and never back out, and every control is 44px.
 *
 * The forced-colors block is last in the sheet on purpose: every rule in it has the same
 * weight as the one it replaces, so order is the only thing that makes it win.
 *
 * A reporter who asked for `prefers-reduced-motion: reduce` gets every state
 * change at once instead of over time: the panel opens, the picture attaches
 * and the toast appears exactly as before, they simply do not travel there.
 * `*` matches neither the host nor a pseudo-element, so both are named beside
 * it, and `scroll-behavior` is included because a smooth scroll is motion no
 * transition property describes. `scripts/a11y-audit.mjs` reads the computed
 * durations back out of the shadow root in that state.
 */
const CSS = `
:host{
  --bb-primary:#2563eb;--bb-on-primary:#fff;--bb-bg:#fff;--bb-text:#111827;--bb-muted:#6b7280;
  --bb-border:#e5e7eb;--bb-radius:12px;--bb-font:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  --bb-shadow:0 12px 40px rgba(0,0,0,.18);--bb-z:2147483000;
  --bb-error:#b91c1c;--bb-accent-text:var(--bb-primary);
  position:fixed;z-index:var(--bb-z);font:14px/1.45 var(--bb-font);color:var(--bb-text);
}
:host([data-scheme="dark"]){--bb-bg:#111827;--bb-text:#f3f4f6;--bb-muted:#9ca3af;--bb-border:#374151;
  --bb-error:#f87171;--bb-accent-text:#93c5fd}
@media (prefers-color-scheme:dark){
  :host([data-scheme="auto"]){--bb-bg:#111827;--bb-text:#f3f4f6;--bb-muted:#9ca3af;--bb-border:#374151;
    --bb-error:#f87171;--bb-accent-text:#93c5fd}
}
@supports (color:color-mix(in srgb,red,red)){
  :host([data-scheme="dark"]){--bb-accent-text:color-mix(in srgb,var(--bb-primary) 45%,#fff)}
  @media (prefers-color-scheme:dark){:host([data-scheme="auto"]){--bb-accent-text:color-mix(in srgb,var(--bb-primary) 45%,#fff)}}
}
@media (prefers-reduced-motion:reduce){:host,*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
*,*::before,*::after{box-sizing:border-box}
.sr{position:absolute;width:1px;height:1px;margin:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
button,textarea,input{font:inherit;color:inherit;accent-color:var(--bb-primary)}
.trigger{
  display:inline-flex;align-items:center;gap:8px;border:0;cursor:pointer;
  background:var(--bb-primary);color:var(--bb-on-primary);padding:10px 16px;
  border-radius:999px;box-shadow:0 4px 16px rgba(0,0,0,.2);font-weight:600;
}
.trigger:focus-visible,.send:focus-visible,.close:focus-visible,.type:focus-visible,.pick:focus-visible,
textarea:focus-visible,input:focus-visible,.rm:focus-visible,.edit:focus-visible,.tool:focus-visible,.mode:focus-visible,
.act:focus-visible,canvas:focus-visible{outline:2px solid var(--bb-accent-text);outline-offset:2px}
.logo{display:inline-flex;width:18px;height:18px}
.logo img,.logo svg{width:100%;height:100%;object-fit:contain}
.panel{
  width:min(360px,calc(100vw - 2 * var(--bb-offset-x,16px)));background:var(--bb-bg);color:var(--bb-text);
  border:1px solid var(--bb-border);border-radius:var(--bb-radius);box-shadow:var(--bb-shadow);
  padding:16px;margin-bottom:12px;
  max-height:calc(100vh - 2 * var(--bb-offset-y,16px) - 64px);
  max-height:calc(100dvh - 2 * var(--bb-offset-y,16px) - 64px);overflow-y:auto;overscroll-behavior:contain;
}
:host([data-pos^="top"]) .panel{margin-bottom:0;margin-top:12px}
:host([data-pos^="bottom"]) .wrap{display:flex;flex-direction:column;align-items:flex-end}
:host([data-pos="bottom-left"]) .wrap,:host([data-pos="top-left"]) .wrap{align-items:flex-start}
:host([data-pos^="top"]) .wrap{display:flex;flex-direction:column-reverse;align-items:flex-end}
:host([data-pos="top-left"]) .wrap{align-items:flex-start}
.hd{display:flex;align-items:center;gap:8px;margin-bottom:4px}
.hd .logo{width:22px;height:22px}
h2{font-size:16px;font-weight:600;margin:0;flex:1}
.close,.rm{display:inline-flex;align-items:center;justify-content:center;min-width:24px;min-height:24px}
.close{border:0;background:none;cursor:pointer;font-size:20px;line-height:1;color:var(--bb-muted);border-radius:6px}
.close:hover{color:var(--bb-text)}
.intro,.note,.status{color:var(--bb-muted);margin:0 0 10px;font-size:13px}
.note{margin:4px 0 10px 24px}
.types{display:flex;gap:6px;margin:10px 0}
.type{flex:1;padding:6px 8px;border:1px solid var(--bb-border);background:none;border-radius:calc(var(--bb-radius) - 4px);cursor:pointer;min-height:24px}
.type[aria-checked="true"]{border-color:var(--bb-accent-text);color:var(--bb-accent-text);font-weight:600}
label.field{display:block;font-weight:600;margin:8px 0 4px}
textarea,#bb-contact{width:100%;padding:8px 10px;border:1px solid var(--bb-border);border-radius:calc(var(--bb-radius) - 4px);background:transparent}
textarea{min-height:88px;resize:vertical}
.hint{margin-left:0}
.check{display:flex;align-items:center;gap:8px;margin-top:10px;cursor:pointer;min-height:24px}
.preview{display:block;max-width:100%;max-height:120px;border:1px solid var(--bb-border);border-radius:6px;margin:6px 0}
.edit,.act{border:1px solid var(--bb-border);background:none;border-radius:calc(var(--bb-radius) - 4px);cursor:pointer;min-height:24px;padding:6px 10px}
.edit{margin:0 0 6px}
.tools{display:flex;gap:6px;margin:0 0 6px}
.modes{display:flex;flex-wrap:wrap;gap:4px;margin:10px 0 6px}
.mode,.tool{flex:1;padding:6px 8px;border:1px solid var(--bb-border);background:none;border-radius:calc(var(--bb-radius) - 4px);cursor:pointer;min-height:24px;min-width:24px}
.mode{flex:1 1 auto;padding:6px 4px;font-size:13px;white-space:nowrap}
.mode[aria-pressed="true"],.tool[aria-checked="true"]{border-color:var(--bb-accent-text);color:var(--bb-accent-text);font-weight:600}
canvas{display:block;width:100%;height:auto;border:1px solid var(--bb-border);border-radius:6px;touch-action:none;cursor:crosshair}
.acts{display:flex;gap:6px;margin-top:6px}
.act{flex:1}
.act:disabled{opacity:.6;cursor:default}
.pick{margin-top:8px;padding:6px 10px;border:1px dashed var(--bb-border);background:none;border-radius:calc(var(--bb-radius) - 4px);cursor:pointer;width:100%;text-align:left}
.pick[aria-pressed="true"]{border-style:solid;border-color:var(--bb-primary)}
ul{list-style:none;margin:6px 0 0;padding:0;font-size:13px}
li{display:flex;gap:6px;align-items:baseline;padding:3px 0}
li code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--bb-muted);word-break:break-all}
li span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rm{border:0;background:none;cursor:pointer;color:var(--bb-muted);border-radius:4px;flex:none}
.status{margin:10px 0 0;min-height:1.2em}
.status[data-kind="error"]{color:var(--bb-error)}
.send{
  display:block;width:100%;margin-top:12px;border:0;cursor:pointer;
  background:var(--bb-primary);color:var(--bb-on-primary);padding:10px;border-radius:calc(var(--bb-radius) - 4px);font-weight:600;
}
.send:disabled{opacity:.6;cursor:default}
.thanks{text-align:center;padding:12px 0 4px}
.thanks p{margin:0 0 12px;white-space:pre-line}
[hidden]{display:none!important}
@media (pointer:coarse){
textarea,input{font-size:16px}
:host button,:host .check{min-height:44px}
.close,.rm,.tool{min-width:44px}
.close{margin:-10px -10px -10px 0}
}
@media (forced-colors:active){
.trigger,.send{border:1px solid ButtonText}
.type[aria-checked="true"],.mode[aria-pressed="true"],.tool[aria-checked="true"],.pick[aria-pressed="true"]{background:Highlight;color:HighlightText;border-color:Highlight;forced-color-adjust:none}
*:focus-visible{outline-color:Highlight!important}
.send:disabled,.act:disabled{color:GrayText;border-color:GrayText;opacity:1}
canvas,.preview{forced-color-adjust:none;border-color:CanvasText}
}
`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

function logoNode(logo: string): HTMLElement {
  const wrap = el("span", { class: "logo", "aria-hidden": "true" });
  if (logo.trim().startsWith("<svg")) {
    // Inline SVG from the integrator's own code, not from a reporter.
    wrap.innerHTML = logo;
  } else {
    wrap.append(el("img", { src: logo, alt: "" }));
  }
  return wrap;
}

function merge<T extends object>(base: T, over: DeepPartial<T> | undefined): T {
  if (!over) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) {
    const current = out[k];
    out[k] =
      typeof v === "object" && v !== null && typeof current === "object" && current !== null
        ? merge(current as object, v as object)
        : v;
  }
  return out as T;
}

const bugsOnly = (t: ReportType) => t === "bug";

const ARROWS: Record<string, number | undefined> = {
  ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1,
};

/**
 * Makes a row of buttons behave as a radio group: one stop in the tab order,
 * the arrow keys moving inside it and wrapping at both ends. The panel has two
 * of these — the report types and the drawing tools — and they behave the same
 * because they are the same code.
 */
function rovingGroup<T>(
  row: HTMLElement,
  buttons: Map<T, HTMLButtonElement>,
  current: () => T,
  select: (value: T) => void,
): void {
  row.addEventListener("keydown", (e) => {
    const step = ARROWS[e.key];
    if (!step) return;
    e.preventDefault();
    const order = [...buttons.keys()];
    const next = order[(order.indexOf(current()) + step + order.length) % order.length];
    if (next === undefined) return;
    select(next);
    buttons.get(next)?.focus();
  });
}

/** Marks one button of a group checked, and makes it the group's tab stop. */
function checkOne<T>(buttons: Map<T, HTMLButtonElement>, chosen: T): void {
  for (const [value, button] of buttons) {
    const on = value === chosen;
    button.setAttribute("aria-checked", String(on));
    // Roving tabindex: only the checked radio is in the tab order.
    button.setAttribute("tabindex", on ? "0" : "-1");
  }
}

/** Mounts the panel and returns a handle. Call once per page. */
export function mountBugbottle(options: MountOptions): BugbottleWidget {
  if (typeof document === "undefined") {
    throw new Error("mountBugbottle requires a browser environment");
  }
  const types = options.types ?? REPORT_TYPES;
  const consoleFor = options.consoleFor ?? bugsOnly;
  const screenshotFor = options.screenshotFor ?? bugsOnly;
  // The annotator is a function the application hands in, so leaving it out
  // keeps the canvas editor out of the bundle entirely.
  const makeAnnotator = typeof options.annotate === "function" ? options.annotate : null;
  // The same for the area and element modes: handed in, or not in the bundle.
  const regionTool =
    typeof options.region === "function" ? { on: options.region } : options.region || null;
  const theme = options.theme ?? {};
  const container = options.container ?? document.body;

  let locale = options.locale ?? en;
  let ui: UiTexts = merge(locale.ui, options.texts);
  let msg: Messages = { ...locale.messages, ...options.messages };

  // ---- state
  let type: ReportType = options.initialType ?? types[0] ?? "bug";
  let screenshot: string | null = null;
  // Which part of the page `screenshot` shows; null is the whole page.
  let shotRegion: ScreenshotRegion | null = null;
  // Live only while the editor is open; the marked picture is folded back into
  // `screenshot` when it closes, so the rest of the panel never knows about it.
  let annotator: Annotator | null = null;
  // Whether the open editor's picture is on its canvas, and so worth exporting.
  let decoded = false;
  let tool: AnnotateTool = "rect";
  let elements: ElementRef[] = [];
  let pickController: AbortController | null = null;
  // Counts the pictures asked for. A whole-page render keeps the number it
  // started with and may attach its picture, or report its failure, only while
  // that is still the latest: "None", a later area and a sent form all outrank
  // a render that is still in flight, and none of them has to wait for it.
  let shotRequest = 0;
  // True while the latest of them is still being rendered.
  let capturing = false;
  // Set while Send is waiting for that picture; calling it ends the wait.
  let shotSettled: (() => void) | null = null;
  // The reporter asked for a picture and it could not be had, so the
  // confirmation has to say that the report went without one.
  let shotLost = false;
  let sending = false;
  let isOpen = false;
  // Whatever had focus when the panel opened, so closing it puts the reporter
  // back where they were rather than at the top of the page.
  let returnFocus: HTMLElement | null = null;
  // True only while a panel that an uncaught error opened is still open, so the
  // intro can explain why it is there and go back to normal afterwards.
  let openedByError = false;

  // ---- host + shadow
  // A named landmark, so the floating button is not page content sitting
  // outside every region, and a screen reader can jump straight to it.
  const host = el("div", {
    "data-bugbottle": "ui", lang: locale.code, dir: locale.dir ?? "ltr", role: "complementary",
  });
  host.dataset.scheme = theme.scheme ?? "auto";
  host.dataset.pos = theme.position ?? "bottom-right";
  host.style.cssText = POSITIONS[theme.position ?? "bottom-right"];
  const vars: [keyof Theme, string][] = [
    ["primary", "--bb-primary"], ["onPrimary", "--bb-on-primary"], ["background", "--bb-bg"],
    ["text", "--bb-text"], ["muted", "--bb-muted"], ["border", "--bb-border"], ["radius", "--bb-radius"],
    ["font", "--bb-font"], ["shadow", "--bb-shadow"], ["zIndex", "--bb-z"],
    ["offsetX", "--bb-offset-x"], ["offsetY", "--bb-offset-y"],
  ];
  for (const [key, name] of vars) {
    const value = theme[key];
    if (value !== undefined) host.style.setProperty(name, String(value));
  }
  const root = host.attachShadow({ mode: "open" });

  // ---- elements
  // `part` lets the application's own stylesheet reach the two boxes it may
  // want to place or hide, e.g. `[data-bugbottle="ui"]::part(trigger)` under a
  // breakpoint where its own menu opens the panel instead.
  const trigger = el("button", {
    class: "trigger", type: "button", "aria-expanded": "false", "aria-haspopup": "dialog", part: "trigger",
  });
  const title = el("h2", { id: "bb-title" });
  const closeBtn = el("button", { class: "close", type: "button" }, "×");
  // A div rather than a <header>, which would be a banner landmark nested
  // inside the dialog.
  const header = el("div", { class: "hd" }, title, closeBtn);
  const intro = el("p", { class: "intro" });
  const typesRow = el("div", { class: "types", role: "radiogroup" });
  const messageLabel = el("label", { class: "field", for: "bb-message" });
  const textarea = el("textarea", { id: "bb-message", rows: "4" });
  const contactLabel = el("label", { class: "field", for: "bb-contact", hidden: "" });
  // `inputmode="email"` for the keyboard it brings up on a phone, but
  // `type="text"`, because `type="email"` and `required` together make a phone
  // number match `:invalid`, and assistive technology announces that as an
  // error — while "call me on 12345678" is an answer this panel accepts.
  // Nothing validates what is typed; it is sent exactly as typed.
  const contactInput = el("input", {
    id: "bb-contact", type: "text", inputmode: "email", autocomplete: "email",
    "aria-describedby": "bb-contact-note", hidden: "",
  });
  const contactNote = el("p", { class: "note hint", id: "bb-contact-note", hidden: "" });
  const shotBox = el("input", { type: "checkbox", "aria-describedby": "bb-shot-note" });
  const shotText = el("span");
  const shotRow = el("label", { class: "check" }, shotBox, shotText);
  const shotNote = el("p", { class: "note", id: "bb-shot-note" });
  // A group rather than a radiogroup: each button does something at once —
  // drops the picture, takes one, opens an overlay — and pressed says which
  // one the current picture came from, or that there is none.
  const modesRow = el("div", { class: "modes", role: "group", hidden: "" });
  const preview = el("img", { class: "preview", alt: "", hidden: "" });
  const editBtn = el("button", { class: "edit", type: "button", hidden: "" });
  const toolsRow = el("div", { class: "tools", role: "radiogroup" });
  // `role="img"` rather than no role at all: a canvas has no implicit role, so
  // an accessible name on it is a prohibited attribute, and the name is where
  // the annotator's two keys are written down. Drawing needs a pointer; undo
  // and done are buttons, so the keyboard is not left with nothing.
  const canvas = el("canvas", { role: "img", tabindex: "0" });
  const undoBtn = el("button", { class: "act", type: "button" });
  const doneBtn = el("button", { class: "act", type: "button" });
  const editor = el("div", { class: "editor", hidden: "" },
    toolsRow, canvas, el("div", { class: "acts" }, undoBtn, doneBtn));
  const pickBtn = el("button", { class: "pick", type: "button", "aria-pressed": "false" });
  const list = el("ul", { hidden: "" });
  const status = el("p", { class: "status", role: "status", "aria-live": "polite" });
  const sendBtn = el("button", { class: "send", type: "button" });
  const form = el("div", { class: "form" },
    intro, typesRow, messageLabel, textarea, contactLabel, contactInput, contactNote,
    shotRow, shotNote, modesRow, preview, editBtn, editor,
    pickBtn, list, status, sendBtn);
  // `role="status"` on the sentence rather than the container, because the
  // container also holds the close button and a live region that announces a
  // control is noise. It is its own live region because `status` lives inside
  // the form, which is hidden the moment the report is sent — so before this,
  // a confirmation was shown to sighted reporters and read to none.
  const thanksText = el("p", { role: "status", "aria-live": "polite" });
  const thanksClose = el("button", { class: "send", type: "button" });
  const thanks = el("div", { class: "thanks", hidden: "" }, thanksText, thanksClose);
  // `aria-modal` is true because focus really is trapped while the panel is
  // open: Tab cycles inside the shadow root and Escape is the way out.
  const panel = el("div", {
    class: "panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "bb-title", hidden: "", part: "panel",
  }, header, form, thanks);
  // Lives outside the panel because the panel is hidden while picking, and a
  // hidden live region announces nothing.
  const live = el("p", { class: "sr", role: "status", "aria-live": "polite" });
  const wrap = el("div", { class: "wrap" }, panel, trigger, live);
  root.append(wrap);

  if (!options.screenshot) {
    shotRow.hidden = true;
    shotNote.hidden = true;
  }
  if (options.elementPicker === false) pickBtn.hidden = true;
  // With the modes the row is the one place the picture is chosen: the box
  // would be a second way of saying "whole page", and the element mode is the
  // picker with a picture taken at the end, so neither is rendered beside it.
  // `elementPicker: false` is the switch that keeps elements off the report,
  // and the element mode attaches one, so it goes with the picker.
  const MODES: readonly ShotChoice[] =
    options.elementPicker === false ? ["none", "page", "area"] : ["none", "page", "area", "element"];
  const modeButtons = new Map<ShotChoice, HTMLButtonElement>();
  const hasModes = !!options.screenshot && !!regionTool;
  if (hasModes) {
    modesRow.hidden = false;
    shotRow.hidden = true;
    pickBtn.hidden = true;
    modesRow.setAttribute("aria-describedby", shotNote.id);
    // Under the row it describes, and not indented to line up with a box
    // that is not there.
    modesRow.after(shotNote);
    shotNote.classList.add("hint");
    for (const m of MODES) {
      const b = el("button", { class: "mode", type: "button", "aria-pressed": "false" });
      b.addEventListener("click", () => (m === "none" ? dropShot() : void shootRegion(m)));
      modeButtons.set(m, b);
      modesRow.append(b);
    }
  }
  // Nothing about the contact field is rendered unless it was asked for: no
  // label, no input, no note, and nothing in the focus order.
  const wantsContact = options.contact === true || options.contact === "required";
  if (wantsContact) {
    contactLabel.hidden = false;
    contactInput.hidden = false;
    contactNote.hidden = false;
    if (options.contact === "required") {
      contactInput.required = true;
      contactInput.setAttribute("aria-required", "true");
    }
  }

  const typeButtons = new Map<ReportType, HTMLButtonElement>();
  for (const t of types) {
    const b = el("button", {
      class: "type", type: "button", role: "radio", "aria-checked": "false", tabindex: "-1",
    });
    b.addEventListener("click", () => setType(t));
    typeButtons.set(t, b);
    typesRow.append(b);
  }

  rovingGroup(typesRow, typeButtons, () => type, setType);

  // The tools are the same shape of control as the report types: one stop in
  // the tab order, the arrows moving inside it.
  const TOOLS: readonly AnnotateTool[] = ["rect", "arrow", "blur"];
  const toolButtons = new Map<AnnotateTool, HTMLButtonElement>();
  for (const t of TOOLS) {
    const b = el("button", {
      class: "tool", type: "button", role: "radio", "aria-checked": "false", tabindex: "-1",
    });
    b.addEventListener("click", () => setTool(t));
    toolButtons.set(t, b);
    toolsRow.append(b);
  }
  rovingGroup(toolsRow, toolButtons, () => tool, setTool);

  if (options.brand?.logo) {
    trigger.prepend(logoNode(options.brand.logo));
    header.prepend(logoNode(options.brand.logo));
  }

  // ---- text
  function applyTexts() {
    host.lang = locale.code;
    host.dir = locale.dir ?? "ltr";
    const triggerLabel = trigger.querySelector("span:not(.logo)") ?? trigger.appendChild(el("span"));
    triggerLabel.textContent = ui.trigger;
    trigger.setAttribute("aria-label", ui.trigger);
    title.textContent = options.brand?.name ?? ui.title;
    host.setAttribute("aria-label", options.brand?.name ?? ui.title);
    closeBtn.setAttribute("aria-label", ui.closeDialog);
    closeBtn.title = ui.closeDialog;
    typesRow.setAttribute("aria-label", ui.typeLabel);
    list.setAttribute("aria-label", ui.attached);
    applyIntro();
    for (const [t, b] of typeButtons) b.textContent = ui.types[t];
    messageLabel.textContent = ui.messageLabel;
    textarea.placeholder = ui.messagePlaceholder;
    contactLabel.textContent = ui.contactLabel;
    contactNote.textContent = ui.contactHint;
    shotText.textContent = ui.screenshot;
    shotNote.textContent = ui.screenshotNote;
    showMode();
    editBtn.textContent = ui.annotate;
    toolsRow.setAttribute("aria-label", ui.toolLabel);
    canvas.setAttribute("aria-label", ui.annotateArea);
    const toolText: Record<AnnotateTool, string> = {
      rect: ui.toolRect, arrow: ui.toolArrow, blur: ui.toolBlur,
    };
    for (const [t, b] of toolButtons) b.textContent = toolText[t];
    modesRow.setAttribute("aria-label", text("shotModeLabel"));
    const modeText: Record<ShotChoice, string> = {
      none: text("shotNone"), page: text("shotPage"), area: text("shotArea"), element: text("shotElement"),
    };
    for (const [m, b] of modeButtons) b.textContent = modeText[m];
    undoBtn.textContent = ui.undo;
    doneBtn.textContent = ui.done;
    pickBtn.textContent = pickController ? ui.picking : ui.pickElement;
    showSend();
    thanksText.textContent = ui.thanks;
    thanksClose.textContent = ui.close;
    renderElements();
  }

  /** One of the optional strings, in English when the locale predates it. */
  function text(
    key:
      | "shotModeLabel" | "shotNone" | "shotPage" | "shotArea" | "shotElement" | "areaInstructions"
      | "capturing" | "withoutScreenshot" | "offline",
  ): string {
    return ui[key] ?? en.ui[key] ?? "";
  }

  function showSend() {
    sendBtn.disabled = sending;
    sendBtn.textContent = shotSettled ? text("capturing") : sending ? ui.sending : ui.send;
  }

  /**
   * Marks the button of the mode the current picture was taken in, or "no
   * picture". With the modes, the note about what the picture shows is only
   * there while there is a picture for it to describe.
   */
  function showMode() {
    const chosen: ShotChoice = shotBox.checked ? (shotRegion?.mode ?? "page") : "none";
    for (const [m, b] of modeButtons) b.setAttribute("aria-pressed", String(m === chosen));
    shotNote.hidden =
      !options.screenshot || !ui.screenshotNote || (hasModes && !shotBox.checked);
  }

  function applyIntro() {
    const text = openedByError ? ui.openedByError : ui.intro;
    intro.textContent = text;
    intro.hidden = !text;
  }

  function setStatus(text: string, kind: "info" | "busy" | "error" = "info") {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  function setType(next: ReportType) {
    type = next;
    checkOne(typeButtons, next);
    if (options.screenshot && screenshotFor(next) && !shotBox.checked) {
      shotBox.checked = true;
      showMode();
      void capture();
    }
  }

  function setTool(next: AnnotateTool) {
    tool = next;
    annotator?.setTool(next);
    checkOne(toolButtons, next);
  }

  /** Replaces the preview with the canvas and hands the picture to the annotator. */
  async function openEditor() {
    if (annotator || !screenshot || !makeAnnotator) return;
    editBtn.hidden = true;
    preview.hidden = true;
    editor.hidden = false;
    undoBtn.disabled = true;
    const open = makeAnnotator(canvas, screenshot, {
      tool,
      onChange: (marks) => {
        undoBtn.disabled = marks === 0;
      },
    });
    annotator = open;
    decoded = false;
    setTool(tool);
    toolButtons.get(tool)?.focus();
    try {
      await open.ready;
      if (annotator === open) decoded = true;
    } catch (err) {
      // An editor left before its picture had decoded rejects too, and that is
      // the reporter's own choice rather than a screenshot that failed.
      if (annotator !== open) return;
      // A picture the browser will not decode cannot be marked. Say so once
      // and put the preview back; the report still has the screenshot on it.
      closeEditor(false);
      setStatus(msg.screenshotFailed, "error");
      options.onError?.(err);
    }
  }

  /**
   * Closes the editor. `keep` exports the marked picture over the screenshot —
   * the blur has already destroyed the pixels it covered, so there is nothing
   * to keep on the other side of it. Before the picture has decoded there is
   * only an empty canvas to export, so the screenshot is left as it was.
   */
  function closeEditor(keep: boolean) {
    const open = annotator;
    annotator = null;
    try {
      if (open && keep && decoded) {
        screenshot = open.toDataUrl();
        preview.src = screenshot;
      }
    } finally {
      // Every exit path ends here, and it ends here whether or not there was a
      // live annotator: an editor left on screen with no annotator behind it
      // is the state where "Edit picture" does nothing at all (#48), so the
      // canvas is put away in a `finally` rather than after an early return.
      open?.destroy();
      editor.hidden = true;
      preview.hidden = !screenshot;
      editBtn.hidden = !screenshot || !makeAnnotator;
    }
  }

  /**
   * Says that a picture is being taken, and stops saying it. The line is only
   * cleared while it is still that one: an error shown meanwhile stays.
   */
  function setCapturing(on: boolean) {
    capturing = on;
    if (on) {
      shotLost = false;
      setStatus(text("capturing"), "busy");
    } else {
      if (status.dataset.kind === "busy") setStatus("");
      shotSettled?.();
    }
  }

  /** Lets a render still under way finish unseen, and nobody wait for it. */
  function dropRender() {
    shotRequest++;
    setCapturing(false);
  }

  /**
   * Holds Send until the picture the reporter asked for is there, has failed
   * or is no longer wanted. One that is still missing after `SHOT_WAIT_MS` is
   * given up on, exactly as if it had failed: the words matter more.
   */
  async function waitForShot() {
    if (!capturing) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = await new Promise<boolean>((resolve) => {
      shotSettled = () => resolve(false);
      timer = setTimeout(() => resolve(true), SHOT_WAIT_MS);
      setStatus(text("capturing"), "busy");
      showSend();
    });
    clearTimeout(timer);
    shotSettled = null;
    if (late) {
      dropRender();
      shotFailed(new Error("Screenshot timed out"));
    }
  }

  /** Resolves true when the render it started is still the picture asked for. */
  async function capture(): Promise<boolean> {
    const render = options.screenshot;
    // One already on its way is the picture asked for. Starting another would
    // throw it away, and Send would have to wait for both.
    if (!render || screenshot || capturing) return false;
    const request = ++shotRequest;
    setCapturing(true);
    try {
      const shot = await captureScreenshot(render, { mask: options.mask });
      // "No picture" pressed while it was being taken wins over the picture.
      if (request === shotRequest && shotBox.checked) showShot(shot, null);
    } catch (err) {
      // A picture nobody wants any more has not failed anybody.
      if (request === shotRequest) shotFailed(err);
    }
    if (request !== shotRequest) return false;
    setCapturing(false);
    return true;
  }

  function showShot(dataUrl: string, region: ScreenshotRegion | null) {
    screenshot = dataUrl;
    shotRegion = region;
    shotLost = false;
    preview.src = dataUrl;
    preview.hidden = false;
    editBtn.hidden = !makeAnnotator;
    showMode();
  }

  function shotFailed(err: unknown) {
    // Unticked only when there is no picture left; a failed re-shot leaves
    // the one on screen, and the box should say it is still going.
    shotBox.checked = !!screenshot;
    shotLost = !screenshot;
    showMode();
    setStatus(err instanceof ScreenshotTooLargeError ? msg.screenshotTooLarge : msg.screenshotFailed, "error");
    try {
      options.onError?.(err);
    } catch (hostErr) {
      // Send may be waiting for this picture, and the host's own exception
      // must not leave it waiting. The host still gets to see it.
      queueMicrotask(() => {
        throw hostErr;
      });
    }
  }

  /**
   * Takes the picture again in one of the three modes. The area and element
   * modes put the panel away while the reporter works on the page, exactly as
   * the element picker does, and the overlay itself says what to do; a cancel
   * leaves the picture that was there.
   */
  async function shootRegion(mode: ScreenshotMode) {
    const render = options.screenshot;
    if (!render || !regionTool || pickController || sending) return;
    // Marks already drawn are kept, as closing the panel keeps them: a
    // cancelled selection leaves the picture exactly as it was.
    closeEditor(true);
    setStatus("");
    if (mode === "page") {
      clearScreenshot();
      shotBox.checked = true;
      showMode();
      if (await capture()) modeButtons.get(mode)?.focus();
      return;
    }
    const controller = new AbortController();
    pickController = controller;
    // Picking an element for the picture is the picker the panel already has,
    // with a picture taken at the end, so it says the same two sentences.
    const instructions = mode === "area" ? text("areaInstructions") : ui.picking;
    live.textContent = mode === "area" ? instructions : ui.pickingAnnounce;
    panel.hidden = true;
    try {
      const shot = await regionTool.on(render, mode, {
        mask: options.mask,
        ...regionTool,
        instructions,
        signal: controller.signal,
      });
      if (shot) {
        // The newest picture now, so a whole-page render still under way
        // cannot land over it.
        dropRender();
        shotBox.checked = true;
        showShot(shot.dataUrl, shot.region ?? null);
        if (shot.element) {
          elements = [...elements, shot.element].slice(-MAX_ELEMENTS);
          renderElements();
        }
      }
    } catch (err) {
      shotFailed(err);
    } finally {
      pickController = null;
      live.textContent = "";
      if (isOpen) {
        panel.hidden = false;
        modeButtons.get(mode)?.focus();
      }
    }
  }

  /** "No picture": what the box's untick is when the modes replace it. */
  function dropShot() {
    if (pickController) return;
    shotBox.checked = false;
    clearScreenshot();
    setStatus("");
  }

  function clearScreenshot() {
    dropRender();
    shotLost = false;
    closeEditor(false);
    screenshot = null;
    shotRegion = null;
    showMode();
    preview.hidden = true;
    preview.removeAttribute("src");
    editBtn.hidden = true;
  }

  function renderElements() {
    list.replaceChildren();
    list.hidden = elements.length === 0;
    elements.forEach((e, i) => {
      // Named after what it removes: a list of buttons all called "Remove"
      // tells a screen reader user nothing about which one to press.
      const name = ui.removeElement.replace("{element}", e.text || e.selector);
      const rm = el("button", { class: "rm", type: "button", "aria-label": name, title: ui.remove }, "×");
      rm.addEventListener("click", () => {
        elements = elements.filter((_, j) => j !== i);
        renderElements();
      });
      list.append(el("li", {}, el("code", {}, e.selector), el("span", {}, e.text), rm));
    });
  }

  async function pick() {
    if (pickController) {
      pickController.abort();
      return;
    }
    // Picking puts the panel away, and the confirmation would arrive behind it.
    if (sending) return;
    pickController = new AbortController();
    pickBtn.setAttribute("aria-pressed", "true");
    pickBtn.textContent = ui.picking;
    // Nothing on screen says what just happened: the panel vanishes and the
    // pointer changes. Say it, and say how to get out again.
    live.textContent = ui.pickingAnnounce;
    // The panel is in the way of the page while picking.
    panel.hidden = true;
    try {
      const picked = await (options.picker ?? pickElement)({ signal: pickController.signal });
      if (picked) {
        elements = [...elements, picked].slice(-MAX_ELEMENTS);
        renderElements();
      }
    } finally {
      pickController = null;
      pickBtn.setAttribute("aria-pressed", "false");
      pickBtn.textContent = ui.pickElement;
      live.textContent = ui.pickingDone;
      if (isOpen) {
        panel.hidden = false;
        pickBtn.focus();
      }
    }
  }

  /** Whether the form can be sent; says what is missing when it cannot. */
  function complete(): boolean {
    if (!textarea.value.trim()) {
      setStatus(msg.empty, "error");
      textarea.focus();
      return false;
    }
    if (options.contact === "required" && !contactInput.value.trim()) {
      setStatus(ui.contactRequired, "error");
      contactInput.focus();
      return false;
    }
    return true;
  }

  /** The confirmation, and that the picture is missing from it when it is. */
  function thank(line: string, lost: boolean) {
    thanksText.textContent = lost ? `${line}\n${text("withoutScreenshot")}` : line;
    form.hidden = true;
    thanks.hidden = false;
    thanksClose.focus();
  }

  async function submit() {
    if (sending || !complete()) return;
    // Marks the reporter made but never confirmed with "Done" are still marks
    // they made. Send sits below the editor and nothing says the editor has to
    // be closed first, so committing them here is what keeps a blur from being
    // dropped on the way out — sending the captured picture instead would post
    // exactly the pixels somebody had just covered up.
    closeEditor(true);
    sending = true;
    await waitForShot();
    // The fields stay open during the wait, so they are read, and checked
    // again, after it.
    if (!complete()) {
      sending = false;
      showSend();
      return;
    }
    showSend();
    setStatus("");
    // Assembled outside the try so the failure path can queue this very body.
    let report: (BugReport & Record<string, unknown>) | null = null;
    // What the server received, which is `beforeSend`'s copy when it made one.
    let sent: (BugReport & Record<string, unknown>) | null = null;
    const { beforeSend } = options;
    // Read now, with the rest of the report: the box can be ticked again while
    // this one is leaving, and that says nothing about what it carried.
    const lost = shotLost;
    try {
      report = buildReport({
        type,
        message: textarea.value,
        // Empty unless the field is showing, and `buildReport` leaves an empty
        // one out of the body entirely.
        contact: wantsContact ? contactInput.value : "",
        screenshotDataUrl: shotBox.checked ? screenshot : null,
        screenshotRegion: shotRegion,
        includeConsole: consoleFor(type),
        elements,
        extra: typeof options.extra === "function" ? options.extra() : options.extra,
        scrub: options.scrub,
      });
      const { id } = await sendReport(options.endpoint, report, {
        headers: options.headers,
        credentials: options.credentials,
        timeoutMs: options.timeoutMs,
        fetch: options.fetch,
        parseError: options.parseError,
        beforeSend: beforeSend
          ? async (r) => {
              report = null;
              sent = await beforeSend(r);
              report = sent;
              return sent;
            }
          : undefined,
        sign: options.sign,
      });
      resetForm();
      // The reference the server answered with, in the reporter's own
      // language, so the confirmation is something they can quote. An
      // endpoint that answers no id gets the plain sentence.
      const shown = shortId(id);
      thank(shown ? sentLine(msg, shown) : ui.thanks, lost);
      try {
        options.onSent?.(id, sent ?? report);
      } catch (err) {
        // The report has arrived. A host callback that throws must not send
        // it down the failure path below, which would queue it a second time,
        // but the host still hears about its own exception.
        try {
          options.onError?.(err);
        } catch {
          // Nor may an onError that throws in turn.
        }
      }
    } catch (err) {
      const rejected = err instanceof SendFailedError && err.status >= 400 && err.status < 500;
      if (options.queue && report && !rejected) {
        options.queue.enqueue(report);
        resetForm();
        // The same panel as a successful send, with the one line that differs:
        // the report is safe, it is just not there yet.
        thank(msg.queued, lost);
      } else {
        setStatus(
          err instanceof SendFailedError && err.message
            ? err.message
            : navigator.onLine === false
              ? text("offline")
              : msg.sendFailed,
          "error",
        );
        options.onError?.(err);
      }
    } finally {
      sending = false;
      showSend();
    }
  }

  /**
   * The id as the confirmation writes it. Like `onSent`, a host formatter that
   * throws must not turn a delivered report into a failed one, so the full id
   * is shown instead.
   */
  function shortId(id: string | undefined): string | undefined {
    if (!id || !options.formatReportId) return id;
    try {
      const out = options.formatReportId(id);
      return typeof out === "string" ? out : id;
    } catch {
      return id;
    }
  }

  function resetForm() {
    textarea.value = "";
    contactInput.value = "";
    elements = [];
    renderElements();
    clearScreenshot();
    setStatus("");
    setType(options.initialType ?? types[0] ?? "bug");
    shotBox.checked = !!options.screenshot && screenshotFor(type);
    showMode();
  }

  /**
   * The controls inside the panel that can take focus, in document order.
   * `[tabindex="-1"]` drops the unchecked radios, which the arrow keys reach
   * instead; `[hidden]` drops the halves of the panel that are not showing.
   */
  function focusable(): HTMLElement[] {
    const nodes = panel.querySelectorAll<HTMLElement>(
      'button:not([disabled]):not([tabindex="-1"]),textarea:not([disabled]),input:not([disabled]),' +
        'canvas:not([tabindex="-1"])',
    );
    return [...nodes].filter((n) => !n.hidden && !n.closest("[hidden]"));
  }

  function open(opts?: { message?: string }) {
    if (isOpen) return;
    // Seeded here rather than in each caller, so `openOnError` and a
    // framework's own hook fill the box by the same two rules. The clip is
    // lossless: the server keeps `MAX_MESSAGE_LENGTH` characters either way.
    const message = opts?.message;
    if (typeof message === "string" && message && !textarea.value.trim()) {
      textarea.value =
        message.length > MAX_MESSAGE_LENGTH ? message.slice(0, MAX_MESSAGE_LENGTH) : message;
    }
    isOpen = true;
    const was = document.activeElement as HTMLElement | null;
    // The host is what `document.activeElement` reports when focus is already
    // inside the shadow root; returning focus to it would be no return at all.
    returnFocus = was && was !== host && was !== document.body ? was : null;
    form.hidden = false;
    thanks.hidden = true;
    panel.hidden = false;
    applyIntro();
    trigger.setAttribute("aria-expanded", "true");
    textarea.focus();
    if (shotBox.checked) void capture();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    openedByError = false;
    pickController?.abort();
    // Marks already drawn are part of the draft, like the text in the box, so
    // they survive the panel being closed and reopened.
    closeEditor(true);
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (!thanks.hidden) resetForm();
    const back = returnFocus ?? (trigger.hidden ? externalTrigger : trigger);
    returnFocus = null;
    back?.focus();
  }

  // ---- wiring
  trigger.addEventListener("click", () => (isOpen ? close() : open()));
  closeBtn.addEventListener("click", close);
  thanksClose.addEventListener("click", close);
  sendBtn.addEventListener("click", () => void submit());
  pickBtn.addEventListener("click", () => void pick());
  editBtn.addEventListener("click", () => void openEditor());
  undoBtn.addEventListener("click", () => annotator?.undo());
  doneBtn.addEventListener("click", () => {
    closeEditor(true);
    // Back to the control that opened the editor, not to the top of the panel.
    editBtn.focus();
  });
  shotBox.addEventListener("change", () => {
    if (shotBox.checked) void capture();
    else clearScreenshot();
  });
  const onKey = (e: KeyboardEvent) => {
    if (!isOpen || pickController) return;
    if (e.key === "Escape") {
      // With the editor open the key belongs to the editor: Escape there is
      // cancel — the marks nobody confirmed are dropped, the preview comes
      // back and focus returns to the button that opened it. The annotator
      // stops the key while a shape is being drawn, so what reaches this
      // handler is an editor with nothing in progress.
      if (annotator) {
        e.preventDefault();
        closeEditor(false);
        editBtn.focus();
        return;
      }
      close();
      return;
    }
    if (e.key !== "Tab") return;
    // The focus loop. A dialog that claims `aria-modal` has to keep focus, and
    // there is no `inert` to lean on inside a shadow root, so Tab wraps by hand.
    const items = focusable();
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const active = (root.activeElement ?? document.activeElement) as HTMLElement | null;
    const at = active ? items.indexOf(active) : -1;
    if (e.shiftKey ? at <= 0 : at === items.length - 1 || at === -1) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };
  root.addEventListener("keydown", onKey as EventListener);

  let externalTrigger: HTMLElement | null = null;
  if (options.trigger === false) {
    trigger.hidden = true;
  } else if (options.trigger) {
    trigger.hidden = true;
    externalTrigger =
      typeof options.trigger === "string" ? document.querySelector(options.trigger) : options.trigger;
    externalTrigger?.addEventListener("click", toggle);
    externalTrigger?.setAttribute("data-bugbottle", "trigger");
  }

  function toggle() {
    isOpen ? close() : open();
  }

  /** Opens the panel for an error the reporter has not asked us about yet. */
  function openForError(message: string, prefill: boolean) {
    if (isOpen) return;
    openedByError = true;
    if (types.includes("bug")) setType("bug");
    // `open` never overwrites what somebody has already written: they were
    // here first, and an error arriving afterwards is not a reason to lose it.
    open(prefill ? { message } : undefined);
  }

  const unsubscribes: (() => void)[] = [];
  if (options.shortcut !== false) {
    unsubscribes.push(onShortcut(options.shortcut ?? DEFAULT_SHORTCUT, toggle));
  }
  // A shake opens the panel rather than toggling it: the gesture that would
  // close it is the same one that shook it open, and a reporter mid-sentence
  // holding a phone moves it about.
  const shake = typeof options.shake === "function" ? { on: options.shake } : options.shake;
  if (shake) unsubscribes.push(shake.on(open, shake));
  // The two recorders are handed in the same way, and for the same reason: the
  // panel never imports them, so a page that records neither carries neither.
  // The network recorder is given this panel's endpoint unless the caller named
  // one, so the delivery of a report is never itself recorded.
  const network = typeof options.network === "function" ? { on: options.network } : options.network;
  if (network) unsubscribes.push(network.on({ endpoint: options.endpoint, ...network }));
  const perf = typeof options.perf === "function" ? { on: options.perf } : options.perf;
  if (perf) unsubscribes.push(perf.on(perf));
  if (options.openOnError) {
    const prefill = options.openOnError !== true && options.openOnError.prefill === true;
    unsubscribes.push(onUncaughtError((error) => openForError(error.message, prefill)));
  }

  resetForm();
  applyTexts();
  container.append(host);
  applySheet(root, CSS);

  return {
    open,
    close,
    toggle,
    host,
    setLocale(next: Locale) {
      locale = next;
      ui = merge(next.ui, options.texts);
      msg = { ...next.messages, ...options.messages };
      applyTexts();
    },
    destroy() {
      closeEditor(false);
      pickController?.abort();
      for (const off of unsubscribes) off();
      externalTrigger?.removeEventListener("click", toggle);
      host.remove();
    },
  };
}
