/**
 * A screenshot renderer backed by `html-to-image`.
 *
 * This is its own entry point (`bugbottle/html-to-image`) so the dependency is
 * only pulled into a bundle that imports it. Install it alongside:
 *
 *     npm install html-to-image
 *
 * The library itself is a dynamic import, so a bundler that splits puts it in
 * a chunk of its own and a page downloads it when the first picture is taken.
 * `captureScreenshot` calls `load` before it masks anything, so a slow download
 * never leaves the reporter looking at a form full of bullets.
 *
 * Any function matching `ScreenshotRenderer` works in its place — another
 * DOM-to-image library, or your own.
 */
import type { ScreenshotRenderer } from "./capture.ts";
export declare const htmlToImage: ScreenshotRenderer;
//# sourceMappingURL=html-to-image.d.ts.map