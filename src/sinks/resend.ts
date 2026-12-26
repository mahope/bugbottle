/**
 * Sending a report on by email through Resend.
 *
 * This is one `fetch` and a formatter, which is why it is here rather than in
 * a dependency. The API key is an argument, never read from the environment:
 * a sink that reaches for `process.env` on its own is a sink that quietly
 * works in one runtime and not another, and it hides where the secret came
 * from at the call site.
 *
 * Server-only, like everything under `bugbottle/server` — a key that reaches
 * the browser is a key that has been given away.
 */

import { looksLikeEmail, normaliseContact } from "../report-core.ts";
import type { MarkdownOptions } from "../markdown.ts";
import { en, type Locale } from "../locales.ts";
import { renderReportEmail } from "./email.ts";
import { messageFromBody, readBody, SinkError, type FetchLike } from "./error.ts";
import { resolveUrl, type UrlFrom } from "./chat.ts";

const RESEND_ENDPOINT = "https://api.resend.com/emails";

/** Names the attached picture, so the HTML can show it with `cid:`. */
const SCREENSHOT_CID = "bugbottle-screenshot";

export type SendReportEmailOptions = {
  /** A Resend API key. Read it from your own configuration and pass it in. */
  apiKey: string;
  /** Sender, on a domain verified with Resend. */
  from: string;
  /** One recipient or several. */
  to: string | string[];
  /** Overrides the subject built from the locale and the report title. */
  subject?: string;
  /**
   * Overrides the reply address. Without it, the report's own `contact` field
   * is used when it looks like an email — so hitting reply answers the person
   * who wrote the report. Pass `false` to send no `reply_to` at all.
   */
  replyTo?: string | string[] | false;
  /** Injected `fetch`, for tests or a runtime with its own client. */
  fetch?: FetchLike;
  /** Cancels the request and response-body read. */
  signal?: AbortSignal;
  /** Decoded PNG bytes from `decodeScreenshotDataUrl`, attached and shown in the mail. */
  screenshot?: Uint8Array;
  /**
   * Where you stored the screenshot, linked from the mail. A separate thing
   * from `screenshot`, which is the picture itself travelling as a file.
   */
  screenshotUrl?: string;
  /** Picks the screenshot address out of the report, when it travels there. */
  screenshotUrlFrom?: UrlFrom;
  /** Wording of subject and intro. Default English. */
  locale?: Locale;
  /** Passed through to `toMarkdown` — extra facts, a screenshot URL. */
  markdown?: MarkdownOptions;
};

export type SendReportEmailResult = {
  /** The Resend message id, when it answered with one. */
  id: string | undefined;
};

/** Base64 without a dependency: `btoa` exists in Node 18+, workers and Deno. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  // In chunks, because spreading a megabyte of bytes into one call blows the
  // argument limit.
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Renders the report as Markdown and emails it through Resend. Resolves with
 * the message id, throws `SinkError` carrying the status and the response body
 * on anything but a 2xx, and lets network failures from `fetch` propagate as
 * they are.
 *
 * The text body is the Markdown itself; the HTML beside it is the layout in
 * `email.ts`, which the SMTP sink sends too. A `screenshot` is attached and
 * shown inside the mail.
 */
export async function sendReportEmail(
  report: unknown,
  options: SendReportEmailOptions,
): Promise<SendReportEmailResult> {
  // The same two keys as every other sink: the address you already have, or
  // the function that reads it out of the report. Either one wins over a
  // `screenshotUrl` sitting in the Markdown options, because it is the call
  // site nearest the storage decision.
  const screenshotUrl = resolveUrl(options.screenshotUrlFrom, report, options.screenshotUrl);
  const markdownOptions: MarkdownOptions = {
    ...options.markdown,
    ...(screenshotUrl ? { screenshotUrl } : {}),
  };
  const screenshot =
    options.screenshot && options.screenshot.length > 0 ? options.screenshot : undefined;
  const mail = renderReportEmail(report, {
    locale: options.locale ?? en,
    markdown: markdownOptions,
    subject: options.subject,
    inlineImage: screenshot && { cid: SCREENSHOT_CID, bytes: screenshot },
  });

  const payload: Record<string, unknown> = {
    from: options.from,
    to: options.to,
    subject: mail.subject,
    text: `${mail.intro}\n\n${mail.markdown}`,
    html: mail.html,
  };
  // A contact line that is an address is what somebody replies to; one that
  // says "call me on 12345678" is not, and Resend would refuse the whole send
  // rather than ignore it. Either way the line is in the body, as a fact row.
  const contact = normaliseContact((report as { contact?: unknown } | null)?.contact);
  const replyTo =
    options.replyTo === false
      ? undefined
      : (options.replyTo ?? (looksLikeEmail(contact) ? contact : undefined));
  if (replyTo) payload.reply_to = replyTo;
  if (screenshot) {
    payload.attachments = [
      {
        filename: "screenshot.png",
        content: bytesToBase64(screenshot),
        content_id: SCREENSHOT_CID,
      },
    ];
  }

  options.signal?.throwIfAborted();
  const doFetch = options.fetch ?? globalThis.fetch;
  const response = await doFetch(RESEND_ENDPOINT, {
    method: "POST",
    ...(options.signal ? { signal: options.signal } : {}),
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const body = await readBody(response);
  options.signal?.throwIfAborted();
  if (!response.ok) {
    const fallback = `Resend refused the report with status ${response.status}`;
    throw new SinkError(messageFromBody(body, fallback), response.status, body);
  }

  const id = (body as { id?: unknown } | null)?.id;
  return { id: typeof id === "string" ? id : undefined };
}
