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
import { describeElement, pickElement } from "./element-picker.js";
import { MAX_ELEMENT_TEXT_LENGTH } from "./report-core.js";
/** In the languages of `bugbottle/locales` and `bugbottle/locales-extra`. */
const INSTRUCTIONS = new Map([
    ["en", "Click an element, or move with Tab and the arrow keys and press Enter to attach it. Escape cancels."],
    ["da", "Klik på et element, eller flyt med Tab og piletasterne og tryk Enter for at vedhæfte det. Escape annullerer."],
    ["sv", "Klicka på ett element, eller flytta med Tabb och piltangenterna och tryck på Enter för att bifoga det. Esc avbryter."],
    ["nb", "Klikk på et element, eller flytt med Tab og piltastene og trykk Enter for å legge det ved. Esc avbryter."],
    ["de", "Klicken Sie auf ein Element, oder bewegen Sie sich mit Tab und den Pfeiltasten und drücken Sie Enter, um es anzuhängen. Esc bricht ab."],
    ["nl", "Klik op een element, of ga met Tab en de pijltoetsen naar een element en druk op Enter om het bij te voegen. Esc annuleert."],
    ["fr", "Cliquez sur un élément, ou déplacez-vous avec Tab et les touches fléchées et appuyez sur Entrée pour le joindre. Échap annule."],
    ["es", "Haz clic en un elemento, o muévete con Tab y las flechas y pulsa Intro para adjuntarlo. Esc cancela."],
    ["it", "Fai clic su un elemento, oppure spostati con Tab e i tasti freccia e premi Invio per allegarlo. Esc annulla."],
    ["pl", "Kliknij element albo poruszaj się klawiszem Tab i strzałkami, a potem naciśnij Enter, aby go dołączyć. Esc anuluje."],
    ["pt", "Clique num elemento, ou mova-se com Tab e as setas e prima Enter para o anexar. Esc cancela."],
    ["fi", "Napsauta elementtiä tai siirry sarkaimella ja nuolinäppäimillä ja liitä se painamalla Enter. Esc peruuttaa."],
    ["uk", "Клацніть елемент або переходьте клавішею Tab і стрілками та натисніть Enter, щоб долучити його. Esc скасовує."],
]);
/** The language to speak: the panel's when there is one, otherwise the page's. */
function language() {
    const panel = document.querySelector('[data-bugbottle="ui"]');
    const tag = (panel?.lang || document.documentElement.lang).toLowerCase().split("-")[0];
    const code = tag === "no" || tag === "nn" ? "nb" : tag;
    return INSTRUCTIONS.has(code) ? code : "en";
}
/** Where each key goes; `Enter`, Space and `Escape` are handled by name. */
const MOVES = {
    Tab: "next",
    ArrowDown: "next",
    ArrowRight: "next",
    ArrowUp: "previous",
    ArrowLeft: "previous",
    Home: "first",
    End: "last",
};
const isPickerKey = (key) => Object.hasOwn(MOVES, key) || key === "Enter" || key === " " || key === "Escape";
/**
 * Walks the elements a reporter can see. A subtree that is hidden, inert, hidden
 * from assistive technology, fully transparent or the library's own is left out
 * whole, and so are the shapes inside an `<svg>`: the picture is the target, not
 * its paths.
 */
function createWalker(ignore) {
    return document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, (node) => {
        const el = node;
        if (el === document.body)
            return NodeFilter.FILTER_SKIP;
        if (el.matches('[data-bugbottle],[inert],[aria-hidden="true"]') || el.ownerSVGElement) {
            return NodeFilter.FILTER_REJECT;
        }
        const style = getComputedStyle(el);
        if (style.display === "none" || style.opacity === "0")
            return NodeFilter.FILTER_REJECT;
        // `display: contents` has no box of its own, but its children do.
        if (style.display === "contents")
            return NodeFilter.FILTER_SKIP;
        // Closed <details> and other skipped content still have a size.
        if (el.checkVisibility?.() === false)
            return NodeFilter.FILTER_REJECT;
        const rect = el.getBoundingClientRect();
        // One pixel square is how text is hidden from everyone but a screen reader.
        return style.visibility === "visible" && rect.width * rect.height > 1 && !ignore?.(el)
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP;
    });
}
/** Scrolls no more than it has to, but never leaves the outline on the edge of the window. */
function reveal(el) {
    const scroll = (block) => el.scrollIntoView({ block, inline: "nearest", behavior: "instant" });
    scroll("nearest");
    const { top, bottom, height } = el.getBoundingClientRect();
    if (height < window.innerHeight - 16 && (top < 8 || bottom > window.innerHeight - 8))
        scroll("center");
}
/** What the live region says about an element: its tag, then its name or text. */
function announce(el) {
    const name = el.getAttribute("aria-label") || el.getAttribute("alt") ||
        (el.innerText ?? el.textContent ?? "").trim().replace(/\s+/g, " ");
    return `${el.tagName.toLowerCase()}${name ? `: ${name.slice(0, MAX_ELEMENT_TEXT_LENGTH)}` : ""}`;
}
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
export async function pickElementWithKeyboard(options = {}) {
    // The plain picker already answers both of these.
    if (typeof document === "undefined" || options.signal?.aborted)
        return pickElement(options);
    const pointer = new AbortController();
    const stop = () => pointer.abort();
    let selected = null;
    let chosen = null;
    // Enter, Space and Escape act on release: pressed, they would go on to click
    // the button focus returns to, or close the dialog it is in.
    let pressed = null;
    const box = document.createElement("div");
    box.dataset.bugbottle = "highlight";
    box.setAttribute("aria-hidden", "true");
    box.style.cssText =
        "position:fixed;pointer-events:none;z-index:2147483647;display:none;" +
            "outline:3px solid #e11d48;outline-offset:1px;box-shadow:0 0 0 6px #fff;background:rgba(225,29,72,.08);border-radius:2px";
    const code = language();
    const surface = document.createElement("div");
    surface.dataset.bugbottle = "picker";
    surface.tabIndex = -1;
    // A screen reader keeps the arrow keys for itself anywhere else.
    surface.setAttribute("role", "application");
    surface.style.cssText =
        "position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483647;pointer-events:none;box-sizing:border-box;" +
            "padding:12px;background:Canvas;color:CanvasText;border:2px solid;border-radius:8px;outline:none;" +
            "font:16px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;overflow-wrap:anywhere";
    const hint = document.createElement("div");
    hint.textContent = options.instructions ?? INSTRUCTIONS.get(code);
    if (options.instructions === undefined)
        hint.lang = surface.lang = code;
    surface.setAttribute("aria-label", hint.textContent);
    const status = document.createElement("div");
    status.setAttribute("role", "status");
    surface.append(hint, status);
    /** Two images without a name read the same, and a line that does not change is not read out. */
    const say = (line) => {
        status.textContent = line && line === status.textContent ? `${line}\u00a0` : line;
    };
    const observe = (el) => {
        try {
            options.onHover?.(el);
        }
        catch {
            // The same promise as `pickElement`: an observer cannot stop the pick.
        }
    };
    const show = (el) => {
        selected = el;
        observe(el);
        if (!el) {
            box.style.display = "none";
            return;
        }
        const r = el.getBoundingClientRect();
        box.style.display = options.highlight === false ? "none" : "block";
        box.style.left = `${r.left}px`;
        box.style.top = `${r.top}px`;
        box.style.width = `${r.width}px`;
        box.style.height = `${r.height}px`;
        // Out of the way of what it is about.
        const low = r.top + r.height / 2 > window.innerHeight / 2;
        surface.style.top = low ? "8px" : "auto";
        surface.style.bottom = low ? "auto" : "8px";
    };
    const redraw = () => {
        if (selected)
            show(selected.isConnected ? selected : null);
    };
    const walker = createWalker(options.ignore);
    const first = () => {
        walker.currentNode = document.body;
        return walker.nextNode();
    };
    const last = () => {
        walker.currentNode = document.body;
        while (walker.lastChild())
            ;
        return walker.currentNode === document.body ? null : walker.currentNode;
    };
    const move = (to) => {
        const from = selected?.isConnected ? selected : null;
        if (from)
            walker.currentNode = from;
        const el = (to === "last" || (to === "previous" && !from) ? last()
            : to === "first" || !from ? first()
                : to === "next" ? walker.nextNode() ?? first()
                    : walker.previousNode() ?? last());
        if (el)
            reveal(el);
        show(el);
        say(el ? announce(el) : "");
    };
    const swallow = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
    };
    // A shortcut such as Control+Tab or Alt+ArrowLeft belongs to the browser.
    const isOurs = (e) => isPickerKey(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing;
    const onKeyDown = (e) => {
        if (!isOurs(e))
            return;
        swallow(e);
        if (!Object.hasOwn(MOVES, e.key)) {
            if (!e.repeat)
                pressed = e.key;
            return;
        }
        pressed = null;
        move(e.key === "Tab" && e.shiftKey ? "previous" : MOVES[e.key]);
    };
    const onKeyUp = (e) => {
        if (!isOurs(e))
            return;
        swallow(e);
        if (pressed !== e.key)
            return;
        pressed = null;
        if (e.key === "Escape")
            return stop();
        if (!selected?.isConnected)
            return;
        chosen = describeElement(selected);
        stop();
    };
    // Safari reports a pointer that has not moved after the page scrolled under
    // it, and that would take the outline back from the keyboard. Where it was
    // before the first report is unknown, so the keyboard keeps what it has.
    let at = "";
    let still = false;
    const onPointer = (e) => {
        const now = `${e.screenX},${e.screenY}`;
        still = at ? now === at : selected !== null;
        at = now;
    };
    let focused = document.activeElement;
    while (focused?.shadowRoot?.activeElement)
        focused = focused.shadowRoot.activeElement;
    document.body.append(box, surface);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointermove", onPointer, true);
    window.addEventListener("scroll", redraw, true);
    window.addEventListener("resize", redraw);
    options.signal?.addEventListener("abort", stop);
    surface.focus({ preventScroll: true });
    try {
        const clicked = await pickElement({
            signal: pointer.signal,
            ignore: options.ignore,
            highlight: false,
            onHover(el) {
                // The last call is the picker saying it is done, and is passed on below.
                if (pointer.signal.aborted || still)
                    return;
                show(el);
                say("");
            },
        });
        return chosen ?? clicked;
    }
    finally {
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("keyup", onKeyUp, true);
        window.removeEventListener("pointermove", onPointer, true);
        window.removeEventListener("scroll", redraw, true);
        window.removeEventListener("resize", redraw);
        options.signal?.removeEventListener("abort", stop);
        // A click has already moved focus to what was clicked.
        const returns = document.activeElement === surface;
        box.remove();
        surface.remove();
        if (returns)
            focused?.focus?.({ preventScroll: true });
        if (pointer.signal.aborted || selected)
            observe(null);
    }
}
//# sourceMappingURL=keyboard-picker.js.map