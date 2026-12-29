/* What a night's picture (lib/picture.ts) works out before it's drawn, from
   numbers alone: nothing here draws, so it can be tested without a canvas. */

/** What it's on: the app's own page, light or dark. Here so Settings can fill
 *  the example's frame with it before it's drawn. */
export const PAPER = { light: 'oklch(100% 0 0)', dark: 'oklch(20.5% 0.006 90)' };
/** What a structure is drawn in: the site's own line for drawings
 *  (oyama-tokens.css, `--illustration-line`), as on every other page. */
export const DRAWING = { light: 'oklch(65.8% 0.1131 39.15)', dark: 'oklch(72.5% 0.105 39)' };

/** Spans of time in order, those that meet or are no more than `near` apart
 *  run into one. */
export function joinSpans(spans: [number, number][], near: number): [number, number][] {
    const out: [number, number][] = [];
    for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
        const last = out[out.length - 1];
        if (last && from <= last[1] + near) last[1] = Math.max(last[1], to);
        else out.push([from, to]);
    }
    return out;
}

/** Pills set one after another, as many to a row as fit: which of them are in
 *  each, in the order given. Where they'd take more than `most` rows, the last
 *  of those is kept for a line saying how many there was no room for (`more`),
 *  so none is left out unsaid, and never one that could have stood there. */
export function pillRows(widths: number[], across: number, gap: number, most: number): { rows: number[][]; more: number } {
    const rows: number[][] = [];
    let used = 0;
    widths.forEach((w, k) => {
        if (rows.length && used + gap + w <= across) {
            rows[rows.length - 1].push(k);
            used += gap + w;
        } else {
            rows.push([k]);
            used = w;
        }
    });
    if (rows.length <= most) return { rows, more: 0 };
    const kept = rows.slice(0, most - 1);
    return { rows: kept, more: widths.length - kept.flat().length };
}
