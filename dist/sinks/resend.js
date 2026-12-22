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
import { looksLikeEmail, normaliseContact } from "../report-core.js";
import { en } from "../locales.js";
import { renderReportEmail } from "./email.js";
import { messageFromBody, readBody, SinkError } from "./error.js";
import { resolveUrl } from "./chat.js";
const RESEND_ENDPOINT = "https://api.resend.com/emails";
/** Names the attached picture, so the HTML can show it with `cid:`. */
const SCREENSHOT_CID = "bugbottle-screenshot";
/** Base64 without a dependency: `btoa` exists in Node 18+, workers and Deno. */
function bytesToBase64(bytes) {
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
export async function sendReportEmail(report, options) {
    // The same two keys as every other sink: the address you already have, or
    // the function that reads it out of the report. Either one wins over a
    // `screenshotUrl` sitting in the Markdown options, because it is the call
    // site nearest the storage decision.
    const screenshotUrl = resolveUrl(options.screenshotUrlFrom, report, options.screenshotUrl);
    const markdownOptions = {
        ...options.markdown,
        ...(screenshotUrl ? { screenshotUrl } : {}),
    };
    const screenshot = options.screenshot && options.screenshot.length > 0 ? options.screenshot : undefined;
    const mail = renderReportEmail(report, {
        locale: options.locale ?? en,
        markdown: markdownOptions,
        subject: options.subject,
        inlineImage: screenshot && { cid: SCREENSHOT_CID, bytes: screenshot },
    });
    const payload = {
        from: options.from,
        to: options.to,
        subject: mail.subject,
        text: `${mail.intro}\n\n${mail.markdown}`,
        html: mail.html,
    };
    // A contact line that is an address is what somebody replies to; one that
    // says "call me on 12345678" is not, and Resend would refuse the whole send
    // rather than ignore it. Either way the line is in the body, as a fact row.
    const contact = normaliseContact(report?.contact);
    const replyTo = options.replyTo === false
        ? undefined
        : (options.replyTo ?? (looksLikeEmail(contact) ? contact : undefined));
    if (replyTo)
        payload.reply_to = replyTo;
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
    const id = body?.id;
    return { id: typeof id === "string" ? id : undefined };
}
//# sourceMappingURL=resend.js.map