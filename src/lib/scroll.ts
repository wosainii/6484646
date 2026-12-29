import { currentInputMode } from '../utils/inputMode';
import { easeSpring, reducedMotion, springMs } from './spring';

/* Where a page is scrolled to. It scrolls in App's `.main-view`, not the
   window; a session beside the list of them scrolls in a pane of its own
   (pages/Journal.tsx, LogPanes). */

/** Back to the top of the page, gliding there unless the reader asks for
 *  less motion. */
export function toPageTop() {
    const page = document.querySelector<HTMLElement>('.main-view');
    page?.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
}

/** Leaves the page at its top for whoever comes Back to it: they were down in
 *  a form that has closed since. App keeps each page's place from its scroll
 *  events, and this page is gone before the browser would send one. */
export function leaveAtTop() {
    const page = document.querySelector<HTMLElement>('.main-view');
    if (!page) return;
    page.scrollTop = 0;
    page.dispatchEvent(new Event('scroll'));
}

/** How far down a page belongs for one of its rows to be seen: `at`, if the
 *  row is clear of what covers the page's edges there (`above`, `below`), else
 *  with the row in the middle between them, as far as the page goes (`end`). */
export function landing(row: { top: number; height: number }, view: { height: number; above: number; below: number; end: number }, at: number): number {
    const within = (y: number) => Math.max(0, Math.min(view.end, y));
    const top = row.top - within(at);
    if (top >= view.above && top + row.height <= view.height - view.below) return within(at);
    const middle = row.top + row.height / 2 - (view.above + view.height - view.below) / 2;
    // A row too tall for that is read from its top.
    return within(Math.min(middle, row.top - view.above));
}

/** What scrolls a row: the page, or its session's pane. */
function scrollerOf(row: HTMLElement): HTMLElement | null {
    for (let el = row.parentElement; el; el = el.parentElement) if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    return null;
}

/** How tall what's folding shut in `box` still is, all of it or only what
 *  stands before a row: the row comes up by that much yet. */
function folding(box: HTMLElement, row?: HTMLElement): number {
    let h = 0;
    for (const f of box.querySelectorAll<HTMLElement>('.disclosure[data-open="false"]'))
        if (!row || f.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) h += f.offsetHeight;
    return h;
}

/** How tall `box` is once the folds are shut. A pane stands under the
 *  journal's own form, and reaches from there to the foot of the window. */
function heightOf(box: HTMLElement): number {
    const page = box.parentElement?.closest<HTMLElement>('.main-view');
    if (!page) return box.clientHeight;
    const stands = box.parentElement!.getBoundingClientRect().top + page.scrollTop - folding(page, box);
    return page.getBoundingClientRect().bottom - stands;
}

/** Said to a screen reader and shown to nobody, once it has read what was
 *  given the focus. The words come into a region that's there already: one
 *  that turns up with its words in it often isn't read. */
function say(words: string) {
    const el = document.createElement('p');
    el.className = 'sr-only';
    el.setAttribute('role', 'status');
    document.body.append(el);
    window.setTimeout(() => (el.textContent = words), 200);
    window.setTimeout(() => el.remove(), 3000);
}

/** How long the row stays lit (app.css, `data-lit`), and how long it's
 *  waited for, in ms. */
const LIT = 2200;
const PATIENCE = 4000;
/** The room a toast takes at the foot of the page, in px. */
const TOAST = 72;
/** What tells that the reader has taken the page. A finger's pointer is
 *  cancelled once it scrolls, not when it only taps. */
const HANDS = ['wheel', 'pointercancel', 'pointerdown', 'keydown'] as const;

/** Lets go of the last dose gone to. */
let letGo = () => {};

/** To a dose just logged, or one a change to its time has moved. Its row
 *  (`data-dose`) is brought into view, lit for a moment for the eye to find
 *  it (`data-lit`) and given the focus, and `words` are said to a screen
 *  reader. `opened`: the row is on a page that's coming in, and comes in with
 *  it, in its place; on the page that was there, the page glides to it on the
 *  spring, while the form it was logged in folds.
 *
 *  It's the row's place on the screen that is led, not a number of pixels down
 *  the page: the form folding away, a curve or a warning that turns up late
 *  all shift what's under them, and the row arrives where it should all the
 *  same. It's kept there while it's lit, unless the reader scrolls: from then
 *  on the page is theirs. */
export function goToDose(id: string, opened = false, words = '') {
    letGo();
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-dose]')];
    const place = () => rows().findIndex(el => el.dataset.dose === id);
    // Read before the page draws the change: −1 for a dose that's new to it.
    const was = place();
    // The focus is shown to whoever is on a keyboard, not to whoever tapped.
    const ring = currentInputMode() === 'mouse' && !!document.activeElement?.matches(':focus-visible');
    const still = reducedMotion();
    const length = springMs();
    const called = performance.now();
    let raf = 0;
    let box: HTMLElement | null = null; // what scrolls the row
    let start = 0; // when the row was found
    let lit = 0; // and when it was lit
    let moved = false; // to another page, or another place in the list
    let y = 0; // where the row belongs, from the top of `box`
    let from = 0; // how far from there it was
    let set = 0; // where `box` was last scrolled to from here
    let landed = false;
    let theirs = false; // the page is the reader's

    const hands = (e: Event) => {
        // Not the Enter that logged it, held down, nor a second tap on the button on the way.
        if ((e as KeyboardEvent).repeat || (e.type === 'pointerdown' && !landed)) return;
        theirs = true;
    };
    const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const row = rows().find(el => el.dataset.dose === id);
        if (!row) {
            // Not drawn yet. Or it was, and the reader has gone on to another page.
            if (start || now - called > PATIENCE) letGo();
            return;
        }
        const first = !start;
        if (first) {
            start = now;
            moved = opened || place() !== was;
            box = scrollerOf(row);
            if (box) box.style.overflowAnchor = 'none';
            row.querySelector('button')?.focus({ preventScroll: true, focusVisible: ring } as FocusOptions);
            if (words) say(words);
        }
        if (!box) return letGo();
        const at = box.scrollTop;
        const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
        // A page coming in is still filling, and its row's place is found anew until it's there.
        const arriving = opened && now - start < length;
        if (first || arriving) {
            const height = heightOf(box);
            const settled = top + at - folding(box, row);
            const view = {
                height,
                above: box.querySelector<HTMLElement>('.glass-bar')?.offsetHeight ?? 0,
                below: (parseFloat(getComputedStyle(box).scrollPaddingBottom) || 0) + (was < 0 ? TOAST : 0),
                end: box.scrollHeight - folding(box) - height,
            };
            // A new dose is shown with the top of its page, if there's room for
            // both; one that was there stays where it is, if it can.
            y = settled - landing({ top: settled, height: row.offsetHeight - folding(row) }, view, opened || was < 0 ? 0 : at);
            if (first) from = top - y;
        }
        if (landed && Math.abs(at - set) > 1) theirs = true;
        const left = opened || still ? 0 : 1 - easeSpring((now - start) / length);
        if (!theirs) {
            const off = top - y - from * left;
            if (Math.abs(off) >= 0.5) box.scrollTop = at + off;
            set = box.scrollTop;
        }
        landed = !left && !arriving;
        // Its own form, if it was changed there, folds first.
        if (moved && !lit && !folding(row)) {
            lit = now;
            row.dataset.lit = '';
        }
        if (now - (lit || start) > LIT) letGo();
    };
    letGo = () => {
        letGo = () => {};
        cancelAnimationFrame(raf);
        for (const t of HANDS) window.removeEventListener(t, hands, true);
        for (const el of rows()) delete el.dataset.lit;
        if (box) box.style.overflowAnchor = '';
    };
    for (const t of HANDS) window.addEventListener(t, hands, { capture: true, passive: true });
    raf = requestAnimationFrame(frame);
}
