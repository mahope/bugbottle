/**
 * Every string a reporter can see, in one shape, in several languages.
 *
 * `messages` are the status lines the hook and `bugbottle/ui` show after
 * something happens. `ui` are the labels the optional widget renders. Both are
 * plain objects: spread one and override what you like, or write your own
 * from scratch — the types tell you what is required.
 *
 *     import { da } from "bugbottle/locales";
 *     useBugReport({ endpoint, messages: da.messages });
 *     mountBugbottle({ endpoint, locale: { ...da, ui: { ...da.ui, title: "Hjælp os" } } });
 */
export type Messages = {
    empty: string;
    screenshotTooLarge: string;
    screenshotFailed: string;
    sendFailed: string;
    sent: string;
    /**
     * The same line as `sent`, carrying the reference the server gave the
     * report. `{id}` is where the id goes.
     *
     * Optional so that a hand-written `Messages` — a consumer's own three
     * strings — keeps compiling after 1.0 froze the shape, and because an
     * endpoint that answers no `id` has no reference to show. Every bundled
     * locale defines it, and `statusText` falls back to `sent` when one does
     * not.
     */
    sentWithId?: string;
    /** After a failed send that an offline queue caught. See `bugbottle/queue`. */
    queued: string;
};
export type UiTexts = {
    /** Text on the floating trigger button, and its accessible name. */
    trigger: string;
    /** Heading of the panel. */
    title: string;
    /** Short line under the heading. Empty string hides it. */
    intro: string;
    /** Accessible name of the report-type radio group. Never shown. */
    typeLabel: string;
    types: {
        bug: string;
        idea: string;
        other: string;
    };
    messageLabel: string;
    messagePlaceholder: string;
    /** Label of the optional contact field. Rendered only when it is asked for. */
    contactLabel: string;
    /**
     * The line under that field. It says what the address is used for, because
     * asking somebody for one without saying why is how a form loses trust.
     */
    contactHint: string;
    /** Shown in the status line when `contact: "required"` and the field is empty. */
    contactRequired: string;
    screenshot: string;
    /** Shown next to the screenshot checkbox; say what the picture may contain. */
    screenshotNote: string;
    /** Button that opens the annotator over the attached picture. */
    annotate: string;
    /**
     * Accessible name of the drawing canvas. It is the only place the keyboard
     * shortcuts of the annotator are said, so it says them: nothing on screen
     * mentions Backspace or Escape.
     */
    annotateArea: string;
    /** Accessible name of the tool radio group. Never shown. */
    toolLabel: string;
    toolRect: string;
    toolArrow: string;
    toolBlur: string;
    /** Removes the last mark drawn on the picture. */
    undo: string;
    /** Closes the annotator and keeps the marked picture. */
    done: string;
    pickElement: string;
    picking: string;
    /**
     * Announced when pick mode starts. The panel disappears and the pointer
     * changes, neither of which a screen reader reports, so this line says what
     * happened and how to get out of it again.
     */
    pickingAnnounce: string;
    /** Announced when pick mode ends, whether an element was picked or not. */
    pickingDone: string;
    /** Accessible name of the row of four buttons. Never shown. */
    shotModeLabel?: string;
    /** The first of them: no picture. Pressed until one is chosen. */
    shotNone?: string;
    shotPage?: string;
    shotArea?: string;
    shotElement?: string;
    /** Shown on the overlay while the reporter drags an area, and read out. */
    areaInstructions?: string;
    /** While the picture is being taken; on the send button too when Send waits for it. */
    capturing?: string;
    /** Added to the confirmation when the picture that was asked for is missing. */
    withoutScreenshot?: string;
    /** Instead of `sendFailed` when the device is offline and there is no queue. */
    offline?: string;
    attached: string;
    remove: string;
    /** Accessible name of one remove button. `{element}` is the element itself. */
    removeElement: string;
    send: string;
    sending: string;
    close: string;
    /** Accessible name of the panel's close button, distinct from `close`. */
    closeDialog: string;
    /** Shown after a successful send, with a button to close. */
    thanks: string;
    /**
     * Replaces `intro` when the panel was opened by an uncaught error rather
     * than by the reporter. It has to explain itself: nobody asked for a panel.
     */
    openedByError: string;
};
/**
 * The wording of a report sent on by email — read by whoever receives it, not
 * by the reporter, but written in the same language so a Danish team is not
 * handed an English subject line.
 */
export type EmailTexts = {
    /** Subject line. `{title}` is replaced with the report's title. */
    subject: string;
    /** One line above the rendered report. */
    intro: string;
};
export type Locale = {
    /** BCP 47 tag, set on the panel's `lang` attribute. */
    code: string;
    /** `rtl` for Arabic, Hebrew and the like. Default `ltr`. */
    dir?: "ltr" | "rtl";
    messages: Messages;
    ui: UiTexts;
    email: EmailTexts;
};
/**
 * The English status messages on their own, so the React hook can fall back
 * to them without carrying the widget labels of every locale in its bundle.
 */
export declare const enMessages: Messages;
/**
 * The line a sent report is confirmed with, carrying the reference the server
 * gave it where the locale has a `{id}` to put.
 *
 * It lives beside the strings rather than in the state machine, because this
 * is the one place that knows what `{id}` means — and because the panel, which
 * keeps its own state, has to say the same sentence as the hook without
 * importing a state machine to get it.
 *
 * The id is the response body of somebody's endpoint, so it is whatever that
 * endpoint chose to send. A null byte is dropped rather than read out, and an
 * id too long to be a reference is left out rather than shown clipped: half a
 * reference finds nothing and still reads as though the real one is in hand.
 * So does a locale with no `sentWithId`, which is why that key is optional.
 */
export declare function sentLine(messages: Messages, id?: string): string;
export declare const en: Locale;
export declare const da: Locale;
export declare const sv: Locale;
export declare const nb: Locale;
export declare const de: Locale;
export declare const nl: Locale;
export declare const fr: Locale;
export declare const es: Locale;
/** Every bundled locale, keyed by code. */
export declare const locales: Record<string, Locale>;
/**
 * Picks a locale for a language tag — `"da-DK"` gives Danish, an unknown tag
 * gives the fallback. Pass `navigator.language` to follow the browser.
 *
 * `from` is the map to look in, the eight bundled ones by default. Merge
 * `bugbottle/locales-extra` into it to reach the five optional languages
 * without every site paying for them:
 *
 *     resolveLocale(navigator.language, en, { ...locales, ...localesExtra });
 *
 * A region is dropped when the full tag is not in the map, so `"pt-BR"` finds
 * `pt` there and English here.
 */
export declare function resolveLocale(tag: string | undefined | null, fallback?: Locale, from?: Record<string, Locale>): Locale;
//# sourceMappingURL=locales.d.ts.map