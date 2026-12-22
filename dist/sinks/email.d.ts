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
import { type MarkdownOptions } from "../markdown.ts";
import type { Locale } from "../locales.ts";
export type ReportEmailOptions = {
    /** Wording of subject and intro. */
    locale: Locale;
    /** The caller's Markdown options, `screenshotUrl` included when there is one. */
    markdown: MarkdownOptions;
    /** Overrides the subject built from the locale and the report title. */
    subject?: string | undefined;
    /** The picture when it travels in the same mail, to be shown where it is read. */
    inlineImage?: {
        cid: string;
        bytes: Uint8Array;
    } | undefined;
};
export type ReportEmail = {
    subject: string;
    /** The locale's line above the report. */
    intro: string;
    markdown: string;
    html: string;
};
/** Everything the two mail sinks say, rendered once from an untrusted report. */
export declare function renderReportEmail(report: unknown, options: ReportEmailOptions): ReportEmail;
//# sourceMappingURL=email.d.ts.map