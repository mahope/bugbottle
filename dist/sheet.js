/**
 * Puts a stylesheet on a shadow root in the one way a strict
 * Content-Security-Policy allows.
 *
 * `style-src 'self'` refuses an inline `<style>` element, inside a shadow root
 * as much as outside it, but not a sheet constructed from script. So the sheet
 * is constructed, and the element is only the fallback: for a browser without
 * constructable stylesheets (Safari before 16.4, Firefox before 101), and for
 * a host mounted in another document, such as a same-origin iframe, which
 * refuses a sheet constructed in this one. In both, a strict policy still
 * needs `'unsafe-inline'`.
 *
 * Call it once the host is in its document: moving a shadow root to another
 * document empties `adoptedStyleSheets` without a word.
 */
export function applySheet(root, css) {
    try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        root.adoptedStyleSheets = [sheet];
    }
    catch {
        const style = document.createElement("style");
        style.textContent = css;
        root.append(style);
    }
}
//# sourceMappingURL=sheet.js.map