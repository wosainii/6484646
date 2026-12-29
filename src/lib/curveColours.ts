/* The colours a journal's curves are drawn in, one to a substance.

   Ten, in the order they're handed out, and any two of them easy to tell
   apart: they differ in how light they are as well as in hue, so no pair is
   closer than 15 (OKLab distance, x100), and with red-green colour blindness
   none than 6 (tests/colors.test.ts measures them). The ten before these
   were all about as light as each other, and eleven degrees of hue was all
   that kept an amber curve from a terracotta one.

   A journal keeps the light page's (`light`), whatever theme it's read in;
   the dark page draws the same ten in steps of their own, chosen for it. On
   a page each is a token, --curve-1 to --curve-10 (oyama-tokens.css), so it
   follows the theme by itself; a canvas, which has no tokens, asks
   `curveIn`. */

const CURVES: { light: string; dark: string }[] = [
    { light: 'oklch(60.5% 0.186 36)', dark: 'oklch(62.3% 0.214 36)' }, // terracotta
    { light: 'oklch(57% 0.163 256)', dark: 'oklch(60.7% 0.214 258)' }, // blue
    { light: 'oklch(69% 0.158 155)', dark: 'oklch(69.5% 0.175 150)' }, // green
    { light: 'oklch(72% 0.165 346)', dark: 'oklch(69.6% 0.163 348)' }, // pink
    { light: 'oklch(45% 0.167 318)', dark: 'oklch(58.8% 0.213 312)' }, // purple
    { light: 'oklch(53.5% 0.1 176)', dark: 'oklch(56.9% 0.102 182)' }, // teal
    { light: 'oklch(45% 0.16 15)', dark: 'oklch(52.3% 0.103 21)' }, // crimson
    { light: 'oklch(70% 0.124 227)', dark: 'oklch(69.6% 0.13 226)' }, // sky
    { light: 'oklch(43.2% 0.206 271)', dark: 'oklch(51.7% 0.102 280)' }, // indigo
    { light: 'oklch(71.2% 0.152 72)', dark: 'oklch(69.6% 0.143 82)' }, // gold
];

/** The same ten as words are written in. A name wears its curve's colour, and
 *  that alone says which curve is its: no dot stands before a name anywhere.
 *  Letters are thinner than a line and need more against the page (4.5 to 1,
 *  on a row that's pointed at too), so a light colour is a darker step of
 *  itself here, and on the dark page a dark one is a lighter. */
const INKS: { light: string; dark: string }[] = [
    { light: 'oklch(54.7% 0.186 36)', dark: 'oklch(68.1% 0.21 36)' },
    { light: 'oklch(53% 0.163 256)', dark: 'oklch(66.1% 0.18 258)' },
    { light: 'oklch(51.2% 0.125 155)', dark: 'oklch(69.5% 0.175 150)' },
    { light: 'oklch(54.8% 0.165 346)', dark: 'oklch(69.6% 0.163 348)' },
    { light: 'oklch(45% 0.167 318)', dark: 'oklch(68.3% 0.213 312)' },
    { light: 'oklch(42.5% 0.078 182)', dark: 'oklch(64.5% 0.102 182)' },
    { light: 'oklch(45% 0.16 15)', dark: 'oklch(67% 0.103 21)' },
    { light: 'oklch(52% 0.099 227)', dark: 'oklch(69.6% 0.13 226)' },
    { light: 'oklch(43.2% 0.206 271)', dark: 'oklch(66.3% 0.102 280)' },
    { light: 'oklch(53.2% 0.113 72)', dark: 'oklch(69.6% 0.143 82)' },
];

/** As a journal keeps them, in the order they're handed out. */
export const PALETTE = CURVES.map(c => c.light);

/** Which of the ten a colour is, however it's written: as kept, or as the
 *  token `onPage` gives it. */
function numberOf(css: string): number {
    const token = css.match(/--curve-(\d+)/);
    return token ? Number(token[1]) - 1 : PALETTE.indexOf(css);
}

/** A kept colour as a page draws it: its token, which the dark theme steps
 *  up. One that isn't of the ten is drawn as it is. */
export function onPage(css: string): string {
    const n = PALETTE.indexOf(css);
    return n < 0 ? css : `var(--curve-${n + 1}, ${css})`;
}

/** The shade of a colour, kept or as a page draws it, that words are written
 *  in on a page. One that isn't of the ten is drawn towards the page's ink. */
export function inkOf(css: string): string {
    const n = numberOf(css);
    return n < 0 ? `color-mix(in oklab, ${css} 60%, var(--text))` : `var(--curve-${n + 1}-ink, ${css})`;
}

/** The same for a canvas, on a light or a dark ground. */
export function inkIn(css: string, dark: boolean): string {
    const c = INKS[numberOf(css)];
    return c ? (dark ? c.dark : c.light) : css;
}

/** A colour, kept or as a page draws it, for a canvas on a light or a dark ground. */
export function curveIn(css: string, dark: boolean): string {
    const c = CURVES[numberOf(css)];
    return c ? (dark ? c.dark : c.light) : css;
}
