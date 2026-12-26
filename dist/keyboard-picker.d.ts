/**
 * Pointing at an element without a pointer.
 *
 * `pickElement` waits for a click, so a heading, an image or a paragraph is out
 * of reach for somebody who works from the keyboard: Tab only stops at
 * controls. `pickElementWithKeyboard` is the same picker with a second way in.
 * Tab and the arrow keys walk the visible elements in document order, Enter or
 * Space attaches the one that is outlined, and a click still works.
 *
 * It is its own entry point (`bugbottle/keyboard-picker`) and is handed to the
 * panel, the form or `bugbottle/region` as `picker`, so an application that
 * does not ask for it does not carry it.
 */
import { type PickOptions } from "./element-picker.ts";
import { type ElementRef } from "./report-core.ts";
export type KeyboardPickOptions = PickOptions & {
    /**
     * The line on screen that says which keys to use, read out when picking
     * starts. Defaults to one in the panel's language, or the page's.
     */
    instructions?: string;
};
/**
 * `pickElement` with the keyboard as well as the pointer. It takes the same
 * options and resolves with the same description, or null when the reporter
 * pressed Escape or the signal was aborted.
 *
 * The keys never reach the page while it is active, so attaching a link or a
 * button does not activate it. Focus sits on the line of instructions and goes
 * back to where it was afterwards. Elements in another frame or inside a shadow
 * root cannot be reached; the element that hosts them can.
 */
export declare function pickElementWithKeyboard(options?: KeyboardPickOptions): Promise<ElementRef | null>;
//# sourceMappingURL=keyboard-picker.d.ts.map