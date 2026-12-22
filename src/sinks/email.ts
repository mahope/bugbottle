/**
 * The report as an email, shared by the Resend and the SMTP sink.
 *
 * A mail client is not a browser: classic Outlook lays out with Word, Gmail
 * drops what it does not like, and several of them recolour a message for dark
 * mode without asking. So this is tables with inline styles, and the one
 * `<style>` block holds only what a client may ignore without the mail falling
 * apart. Every table is `table-layout: fixed` and every value may break
 * anywhere, because a selector or a console line with no space in it would
 * otherwise push the whole mail wider than a phone.
 *
 * Nothing is loaded from anywhere. A logo fetched from a server of ours would
 * tell us each time somebody opened a report, so the name is set as text.
 *
 * Everything in a report was written by a stranger. All of it goes through the
 * `normalise*` functions and then `escapeHtml`, and an address only becomes a
 * link when it is http or https.
 */

import {
  normaliseBreadcrumbs,
  normaliseConsole,
  normaliseElements,
  normaliseMessage,
  normaliseNetwork,
  normaliseNotes,
  normalisePerf,
  normaliseStorage,
  utf8Length,
  type ConsoleEntry,
} from "../report-core.ts";
import {
  breadcrumbLine,
  elementLine,
  perfRows,
  reportFacts,
  storageLines,
  toMarkdown,
  type MarkdownOptions,
} from "../markdown.ts";
import type { Locale } from "../locales.ts";
import { clip } from "./chat.ts";

/**
 * How many entries each list in the HTML shows, newest kept. A mail that is
 * still over `MAX_EMAIL_BYTES` is rendered again with fewer; the text part has
 * them all either way.
 */
const MAX_EMAIL_LINES = 10;

/**
 * Gmail cuts a message off at about 102 kB. Counted on the finished HTML,
 * because the limits on a report are in characters and one character can be
 * six bytes here: a quote is `&quot;`.
 */
const MAX_EMAIL_BYTES = 100_000;

/**
 * A line of key names, or an element with every attribute set, can be thousands
 * of characters on its own. Those lines are clipped at this many for each list
 * entry allowed, so they shrink along with the lists.
 */
const CHARS_PER_LINE = 100;

/** The width of the content column at full size, in pixels. */
const CONTENT_WIDTH = 536;

/** What an inbox shows after the subject, before it runs out of room. */
const MAX_PREHEADER = 140;

const SANS = "'Source Sans 3','Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "Newsreader,Georgia,'Times New Roman',serif";
const MONO = "Menlo,Consolas,'Courier New',monospace";

/** Lets a token with no space in it break; Outlook only knows the first. */
const WRAP = "word-break:break-word;overflow-wrap:anywhere";

const TABLE = 'role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"';

/** The colours are the ones bugbottle.dev uses, light and dark. */
const HEAD_STYLE = `
code{font-family:${MONO};font-size:13px}
@media (max-width:620px){.bb-pad{padding-left:20px!important;padding-right:20px!important}}
@media (prefers-color-scheme:dark){
.bb-page{background-color:#071a16!important}
.bb-card{background-color:#0c2620!important;border-color:#c22a44 #1e3b34 #1e3b34!important}
.bb-ink{color:#e3ece8!important}
.bb-muted{color:#a2bab2!important}
.bb-link{color:#ff8898!important}
.bb-rule{border-color:#1e3b34!important}
.bb-button{background-color:#c22a44!important}
.bb-slab{background-color:#041310!important}
}
[data-ogsb] .bb-page{background-color:#071a16!important}
[data-ogsb] .bb-card{background-color:#0c2620!important}
[data-ogsb] .bb-button{background-color:#c22a44!important}
[data-ogsb] .bb-slab{background-color:#041310!important}
[data-ogsc] .bb-ink{color:#e3ece8!important}
[data-ogsc] .bb-muted{color:#a2bab2!important}
[data-ogsc] .bb-link{color:#ff8898!important}
`;

export type ReportEmailOptions = {
  /** Wording of subject and intro. */
  locale: Locale;
  /** The caller's Markdown options, `screenshotUrl` included when there is one. */
  markdown: MarkdownOptions;
  /** Overrides the subject built from the locale and the report title. */
  subject?: string | undefined;
  /** The picture when it travels in the same mail, to be shown where it is read. */
  inlineImage?: { cid: string; bytes: Uint8Array } | undefined;
};

export type ReportEmail = {
  subject: string;
  /** The locale's line above the report. */
  intro: string;
  markdown: string;
  html: string;
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The address, when it is one a mail may link to. Never `javascript:`. */
function webUrl(value: string | undefined): string | undefined {
  if (!value || !/^https?:\/\//i.test(value)) return undefined;
  try {
    return new URL(value).href;
  } catch {
    return undefined;
  }
}

/**
 * One line from the Markdown renderer: escaped, with its code spans kept.
 * Escaping comes first, so the only tags in the result are the ones added here.
 * The tag is bare because a report can hold hundreds of short code spans, and
 * a style on each would weigh far more than the text. A client that drops the
 * `<style>` block still draws `<code>` in a monospace face.
 */
function inline(line: string): string {
  return escapeHtml(line).replace(/`([^`]+)`/g, "<code>$1</code>");
}

/** The first heading of the rendered report, without the type prefix. */
function titleOf(report: unknown, options: MarkdownOptions): string {
  // The caller's options shape the body, not the subject: with headingLevel 0
  // the first line would be the message or the facts table, so the heading is
  // forced here.
  const heading =
    toMarkdown(report, { ...options, typeInTitle: false, headingLevel: 2, screenshotUrl: undefined })
      .split(/\r?\n/)[0] ?? "";
  return heading.replace(/^#{1,6}\s*/, "").trim();
}

/** A section: its heading and whatever goes under it, as one table row. */
function section(heading: string, body: string): string {
  return `<tr><td class="bb-pad" style="padding:0 32px 28px">
<h2 class="bb-ink" style="margin:0 0 10px;font-family:${SANS};font-size:16px;line-height:22px;font-weight:bold;color:#0d2a24">${escapeHtml(heading)}</h2>
${body}
</td></tr>`;
}

/** Label and value rows. The values arrive as finished HTML. */
function rows(entries: [string, string][]): string {
  const cell = `padding:8px 0;border-top:1px solid #d3dcd6;font-family:${SANS};font-size:14px;line-height:20px;vertical-align:top;${WRAP}`;
  const body = entries
    .map(
      ([label, value]) =>
        `<tr><td class="bb-muted bb-rule" width="34%" style="${cell};padding-right:12px;color:#4a635d">${escapeHtml(label)}</td>` +
        `<td class="bb-ink bb-rule" style="${cell};color:#0d2a24">${value}</td></tr>`,
    )
    .join("\n");
  return `<table ${TABLE} style="table-layout:fixed">\n${body}\n</table>`;
}

/** One paragraph per line, for the evidence that is a list. */
function lines(items: string[]): string {
  return items
    .map(
      (item) =>
        `<p class="bb-ink" style="margin:0 0 8px;font-family:${SANS};font-size:14px;line-height:20px;color:#0d2a24;${WRAP}">${item}</p>`,
    )
    .join("\n");
}

/** The newest entries, and a heading that says when that is not all of them. */
function newest<T>(heading: string, all: T[], max: number): { heading: string; kept: T[] } {
  if (all.length <= max) return { heading, kept: all };
  return { heading: `${heading} (last ${max} of ${all.length})`, kept: all.slice(-max) };
}

function consoleBlock(entries: ConsoleEntry[]): string {
  const body = entries
    .map((entry) => {
      const colour = entry.level === "error" ? "#ff8898" : "#8fd0bc";
      const stack = (entry.stack ?? [])
        .slice(0, 3)
        .map((f) => `<br>at ${escapeHtml(`${f.fn ? `${f.fn} ` : ""}${f.file}:${f.line}:${f.col}`)}`)
        .join("");
      return (
        `<p style="margin:0 0 12px;font-family:${MONO};font-size:12px;line-height:18px;color:#d7e5df;white-space:pre-wrap;${WRAP}">` +
        `<span style="color:${colour}">${escapeHtml(`${entry.level}${entry.ts ? ` ${entry.ts}` : ""}`)}</span><br>` +
        `${escapeHtml(entry.message)}${stack}</p>`
      );
    })
    .join("\n");
  return `<table ${TABLE} style="table-layout:fixed"><tr><td class="bb-slab" bgcolor="#0d2a24" style="padding:16px 16px 4px;background-color:#0d2a24;border-radius:4px">
${body}
</td></tr></table>`;
}

/** Outlook draws the VML shape and everything else draws the padded link. */
function button(label: string, url: string): string {
  const href = escapeHtml(url);
  const text = escapeHtml(label);
  return `<!--[if mso]><v:roundrect xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:44px;v-text-anchor:middle;width:180px" arcsize="10%" stroke="f" fillcolor="#a8102b"><w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold">${text}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><table role="presentation" border="0" cellpadding="0" cellspacing="0"><tr><td class="bb-button" bgcolor="#a8102b" style="background-color:#a8102b;border-radius:4px"><a href="${href}" style="display:block;padding:12px 22px;font-family:${SANS};font-size:16px;line-height:20px;font-weight:bold;color:#ffffff;text-decoration:none">${text}</a></td></tr></table><!--<![endif]-->`;
}

/**
 * The width to show a PNG at: its own, up to the column. Outlook ignores
 * `max-width` and would draw a retina screenshot at full size without it.
 */
function imageWidth(png: Uint8Array): number {
  // IHDR is always the first chunk, so the width is the four bytes at 16.
  const width = png.length >= 20 ? new DataView(png.buffer, png.byteOffset).getUint32(16) : 0;
  return width > 0 ? Math.min(width, CONTENT_WIDTH) : CONTENT_WIDTH;
}

/** The picture, the button to it, or a line saying it did not come along. */
function screenshotSection(report: Record<string, unknown>, options: ReportEmailOptions): string {
  const url = webUrl(options.markdown.screenshotUrl);
  const image = options.inlineImage;
  const parts: string[] = [];
  if (image) {
    parts.push(
      `<img src="cid:${escapeHtml(image.cid)}" width="${imageWidth(image.bytes)}" alt="The page as the reporter saw it" style="display:block;max-width:100%;height:auto;border:0;border-radius:4px">`,
    );
  }
  if (url) {
    if (image) parts.push('<div style="height:16px;line-height:16px;font-size:16px">&nbsp;</div>');
    parts.push(button("View screenshot", url));
  } else if (options.markdown.screenshotUrl) {
    // An address a mail cannot link to is still an address worth reading.
    parts.push(lines([escapeHtml(options.markdown.screenshotUrl)]));
  } else if (!image && typeof report.screenshotDataUrl === "string" && report.screenshotDataUrl) {
    parts.push(lines(["The report has a screenshot, but it is not in this mail."]));
  }
  return parts.length > 0 ? section("Screenshot", parts.join("\n")) : "";
}

function renderHtml(
  raw: unknown,
  title: string,
  subject: string,
  options: ReportEmailOptions,
  maxLines: number,
): string {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const message = normaliseMessage(r.message) ?? "";
  const intro = options.locale.email.intro;
  const sections: string[] = [];

  sections.push(screenshotSection(r, options));

  // The screenshot has a section of its own, and the caller's extra facts are
  // the only ones that may be links: they come from the code that sends the
  // mail, where everything else comes from whoever wrote the report.
  const { facts: extra, screenshotUrl: _url, ...rest } = options.markdown;
  const facts = reportFacts(raw, rest)
    .filter(([label]) => label !== "Screenshot")
    .map(([label, value]): [string, string] => [label, inline(value)]);
  for (const [label, value] of Object.entries(extra ?? {})) {
    if (value === undefined || value === "") continue;
    const url = webUrl(String(value));
    const text = escapeHtml(String(value));
    facts.push([
      label,
      url
        ? `<a class="bb-link" href="${escapeHtml(url)}" style="color:#a8102b;text-decoration:underline">${text}</a>`
        : text,
    ]);
  }
  sections.push(section("Environment", rows(facts)));

  const notes = normaliseNotes(r.notes);
  if (notes.length > 0) sections.push(section("Notes", lines(notes.map(escapeHtml))));

  // The Markdown lines are list items; a paragraph each needs no bullet.
  const plain = (line: string) => inline(line.replace(/^- /, ""));
  const maxChars = maxLines * CHARS_PER_LINE;

  const elements = normaliseElements(r.elements);
  if (elements.length > 0) {
    const label = `Element${elements.length > 1 ? "s" : ""} pointed at`;
    const { heading, kept } = newest(label, elements, maxLines);
    sections.push(section(heading, lines(kept.map((el) => plain(clip(elementLine(el), maxChars))))));
  }

  const consoleEntries = normaliseConsole(r.console, {
    maxEntries: options.markdown.maxConsoleEntries,
  });
  if (consoleEntries.length > 0) {
    const { heading, kept } = newest("Console", consoleEntries, maxLines);
    sections.push(section(heading, consoleBlock(kept)));
  }

  const breadcrumbs = normaliseBreadcrumbs(r.breadcrumbs);
  if (breadcrumbs.length > 0) {
    const { heading, kept } = newest("What happened before", breadcrumbs, maxLines);
    sections.push(section(heading, lines(kept.map((crumb) => plain(breadcrumbLine(crumb))))));
  }

  const network = normaliseNetwork(r.network);
  if (network.length > 0) {
    const { heading, kept } = newest("Requests", network, maxLines);
    const items = kept.map((entry): [string, string] => {
      const status = entry.status > 0 ? String(entry.status) : entry.error ? "failed" : "";
      return [`${entry.method} ${status}`.trim(), `${inline(`\`${entry.url}\``)} ${entry.ms} ms`];
    });
    sections.push(section(heading, rows(items)));
  }

  const perf = normalisePerf(r.perf);
  const figures = perf ? perfRows(perf) : [];
  if (figures.length > 0) {
    const items = figures.map(([k, v]): [string, string] => [k, escapeHtml(v)]);
    sections.push(section("Performance", rows(items)));
  }

  const storage = normaliseStorage(r.storage);
  const stored = storage ? storageLines(storage) : [];
  if (stored.length > 0) {
    sections.push(section("Storage", lines(stored.map((line) => inline(clip(line, maxChars))))));
  }

  // The heading is the message's first line, so it is not said twice. A line
  // too long for a heading was clipped there and is printed whole here.
  const [firstLine = "", ...others] = message.split(/\r\n|\r|\n/);
  const text = firstLine.trim() === title ? others.join("\n").trim() : message;
  const body = text
    ? `<p class="bb-ink" style="margin:0;font-family:${SANS};font-size:16px;line-height:25px;color:#0d2a24;${WRAP}">${escapeHtml(text).replace(/\r\n|\r|\n/g, "<br>")}</p>`
    : "";
  const preheader = clip((message || intro).replace(/\s+/g, " ").trim(), MAX_PREHEADER);

  return `<!DOCTYPE html>
<html lang="${escapeHtml(options.locale.code)}" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(subject)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>:root{color-scheme:light dark;supported-color-schemes:light dark}${HEAD_STYLE}</style>
</head>
<body class="bb-page" bgcolor="#edf0ec" style="margin:0;padding:0;background-color:#edf0ec">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preheader)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>
<table ${TABLE} class="bb-page" bgcolor="#edf0ec" style="table-layout:fixed;background-color:#edf0ec"><tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" border="0" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<div style="max-width:600px;margin:0 auto;text-align:left">
<table ${TABLE} class="bb-card" bgcolor="#ffffff" style="table-layout:fixed;background-color:#ffffff;border:1px solid #d3dcd6;border-top:4px solid #a8102b;border-radius:4px">
<tr><td class="bb-pad" style="padding:24px 32px 20px">
<p class="bb-link" style="margin:0 0 6px;font-family:${SERIF};font-size:20px;line-height:26px;font-weight:bold;color:#a8102b">bugbottle</p>
<p class="bb-muted" style="margin:0;font-family:${SANS};font-size:14px;line-height:20px;color:#4a635d">${escapeHtml(intro)}</p>
</td></tr>
<tr><td class="bb-pad" style="padding:0 32px 28px">
<h1 class="bb-ink" style="margin:0${body ? " 0 12px" : ""};font-family:${SERIF};font-size:26px;line-height:32px;font-weight:bold;color:#0d2a24;${WRAP}">${escapeHtml(title)}</h1>
${body}
</td></tr>
${sections.filter(Boolean).join("\n")}
</table>
</div>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>
`;
}

/**
 * The text part. A picture that stayed behind is said to have done so, where
 * `toMarkdown` on its own would call it attached.
 */
function renderText(report: unknown, options: ReportEmailOptions): string {
  const { markdown, inlineImage } = options;
  const picture = (report as { screenshotDataUrl?: unknown } | null)?.screenshotDataUrl;
  if (typeof picture !== "string" || !picture || inlineImage || markdown.screenshotUrl) {
    return toMarkdown(report, markdown);
  }
  return toMarkdown(
    { ...(report as object), screenshotDataUrl: undefined },
    { ...markdown, facts: { Screenshot: "in the report, but not in this mail", ...markdown.facts } },
  );
}

/** Everything the two mail sinks say, rendered from an untrusted report. */
export function renderReportEmail(report: unknown, options: ReportEmailOptions): ReportEmail {
  const title = titleOf(report, options.markdown);
  const subject = options.subject ?? options.locale.email.subject.replace("{title}", () => title);
  let maxLines = MAX_EMAIL_LINES;
  let html = renderHtml(report, title, subject, options, maxLines);
  // The message and the facts are never cut, so this ends at one line of each
  // list rather than at a promise about how much the caller's own facts hold.
  while (maxLines > 1 && utf8Length(html) > MAX_EMAIL_BYTES) {
    maxLines = Math.floor(maxLines / 2);
    html = renderHtml(report, title, subject, options, maxLines);
  }
  return {
    subject,
    intro: options.locale.email.intro,
    markdown: renderText(report, options),
    html,
  };
}
