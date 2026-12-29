import { loadStructure } from '../components/Molecule';
import type { Piece } from '../components/scrub';
import { chartTop, doseMarks, hoursUnder, loads, nightSpan, SHADE, stackEnd, stackPieces, stacks, stackShade, type CurveDose, type LoadKind } from './curve';
import { canvasColour as colour } from './canvasColour';
import { curveIn, inkIn } from './curveColours';
import { currentLang, dateLocale, phraseList, tr } from './i18n';
import { featureOn } from './features';
import { VERDICT } from './mix';
import { molToSvg } from './molsvg';
import { DRAWING, joinSpans, PAPER, pillRows } from './pictureLayout';
import { SITE } from './preview';

/* A night in the journal kept as a picture, 1080 wide and as tall as
   what's on it, drawn on this device on a canvas: the night never leaves it.

   Laid out as the app lays out a page, at twice its size, light or dark:

   - At the top, the day of the month, large and light, and beside it the
     night's name over the month, the weekday and the times.
   - Its curves in a card, drawn as the session's page draws them
     (components/SessionChart.tsx): "now" over a dotted upright, the hours
     under them, and a new day's date under its first hour.
   - What was taken in a second card, a row each: the structure on a tile,
     the name in its curve's colour, which is what ties the two together,
     how it was taken in a chip, what it came to, each dose, and when it
     peaked and was mostly over.
   - What didn't mix, a pill for each two, and the rating.
   - At the foot, the logo, the site's name and its address.

   Any of it but the date and the names can be turned off (Settings,
   Features), and the rest closes up over it. Whatever is too long for its
   line goes on to the next: nothing is left off without saying so.

   It was tried flat for a while, bare lines without the cards, and wasn't as
   good.

   What it says of the night comes from the page already in the reader's
   language. Loaded only when a picture is first drawn. */

/** Its width; its height is what's on it. */
export const SIZE = { w: 1080 };

/** The page's own tokens (oyama-tokens.css), as a canvas reads them. A card
 *  is `surface-muted`, and in the dark `surface`; a structure's tile is the
 *  paper again, set into it. */
const LIGHT = {
    paper: colour(PAPER.light),
    card: colour('oklch(97.3% 0.004 90)'),
    text: colour('oklch(20.5% 0.006 90)'),
    muted: colour('oklch(51.7% 0.013 90)'),
    border: colour('oklch(91% 0.007 89)'),
    drawing: colour(DRAWING.light),
    warning: colour('oklch(53% 0.13 55)'),
    danger: colour('oklch(53% 0.19 27)'),
    positive: colour('oklch(52% 0.11 162)'),
    info: colour('oklch(52% 0.17 255)'),
};

const DARK: typeof LIGHT = {
    paper: colour(PAPER.dark),
    card: colour('oklch(25% 0.007 88)'),
    text: colour('oklch(98.7% 0.002 89)'),
    muted: colour('oklch(72% 0.01 88)'),
    border: colour('oklch(33% 0.009 88)'),
    drawing: colour(DRAWING.dark),
    warning: colour('oklch(82% 0.13 75)'),
    danger: colour('oklch(74% 0.15 22)'),
    positive: colour('oklch(80% 0.13 162)'),
    info: colour('oklch(78% 0.11 250)'),
};

/** The colours of the picture being drawn. Set once everything it waits for
 *  is there, so two asked for at once can't mix theirs. */
let C = LIGHT;

export type Status = 'danger' | 'warning' | 'info' | 'positive' | 'muted';

/** A dose, as the session's chart has it, and how much it was ("330 mL"). */
export interface ChartDose extends CurveDose {
    color: string;
    /** Its kind, where different drugs of it add up. */
    load?: LoadKind;
    /** With how it was taken after it, where its substance's weren't all taken one way. */
    amount?: string;
}

export interface NightPicture {
    /** The night's own name, if it was given one. */
    title?: string;
    /** Each substance of the night, in the order first taken, and what it came to. */
    substances: {
        id: string;
        name: string;
        color: string;
        total?: string;
        /** How it was taken, in the reader's words ("Oral"), where that was one way. */
        route?: string;
        /** Its own words for the times, where the night's don't fit it:
         *  water is absorbed most and passed, not at a peak and over. */
        words?: { peak: string; over: string };
    }[];
    doses: ChartDose[];
    now?: { at: number; label: string };
    /** What didn't mix, two by two and by name, the worst first. */
    pairs?: { a: string; b: string; word: string; status: Status }[];
    /** The rating, in words. */
    rating?: string;
    /** Drawn in the theme the app is in. */
    theme?: 'light' | 'dark';
    /** Whether the night's chart is drawn (it is unless false). */
    chart?: boolean;
    /** Whether each substance has its structure beside it (it does unless false). */
    structures?: boolean;
    /** Whether each dose's time and amount are written (they are unless false). */
    amounts?: boolean;
    /** The words beside each substance's times, already in the reader's
     *  language. None: its times aren't written. */
    words?: { peak: string; over: string };
    /** What the file is called, without .png. */
    file: string;
}

type Ctx = CanvasRenderingContext2D;

/* ── type ─────────────────────────────────────────────────────────────── */

/** How large, how heavy, and how much closer than usual its letters stand, in em. */
interface Type {
    size: number;
    weight: 300 | 400 | 500 | 600;
    closer?: number;
}
const DAY: Type = { size: 136, weight: 300, closer: 0.035 };
const TITLE: Type = { size: 44, weight: 600, closer: 0.02 };
const DATE: Type = { size: 28, weight: 400 };
const HOUR: Type = { size: 24, weight: 400 };
const NAME: Type = { size: 32, weight: 600, closer: 0.015 };
const TOTAL: Type = { size: 32, weight: 500 };
const ROUTE: Type = { size: 22, weight: 500 };
const TEXT: Type = { size: 26, weight: 400 };
const TIME: Type = { size: 26, weight: 500 };
const RISK: Type = { size: 26, weight: 600 };
const INITIAL: Type = { size: 48, weight: 500 };
const SITE_NAME: Type = { size: 30, weight: 600, closer: 0.02 };

/** The tokens' families (oyama-tokens.css `--font-sans`, `--font-display`),
 *  with the PingFang the page language picks. */
function set(ctx: Ctx, { size, weight, closer = 0 }: Type) {
    const cjk = currentLang() === 'zh-Hant' ? '"PingFang TC", "Noto Sans CJK TC", "Microsoft JhengHei"' : '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei"';
    const rest = `ui-sans-serif, system-ui, ${cjk}, "Hiragino Sans", "Apple SD Gothic Neo", "Segoe UI", Helvetica, Arial, sans-serif`;
    ctx.font = `${weight} ${size}px ${size > 44 ? `"SF Pro Display", -apple-system, BlinkMacSystemFont, ${rest}` : `-apple-system, BlinkMacSystemFont, "SF Pro Text", ${rest}`}`;
    if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${-closer * size}px`;
}
const widthOf = (ctx: Ctx, text: string, type: Type) => (set(ctx, type), ctx.measureText(text).width);

/** One line of text, its capitals' middle at `mid`. */
function say(ctx: Ctx, text: string, x: number, mid: number, type: Type, ink: string, align: CanvasTextAlign = 'left') {
    set(ctx, type);
    ctx.fillStyle = ink;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, x, mid + 0.36 * type.size);
}

/** One character of Chinese or Japanese, or a word, or a space. */
const TOKEN = /[⺀-鿿豈-﫿＀-￯　-〿]|[^\s⺀-鿿豈-﫿＀-￯　-〿]+|\s+/g;
/** What may not start a line: it hangs off the end of the one before. */
const NO_START = /^[，。、；：！？）」』》〉,.;:!?)\]%％]/;

/** A paragraph broken into lines no wider than `width`; of more than `max`,
 *  the last one kept ends in an ellipsis. */
function wrap(ctx: Ctx, text: string, type: Type, width: number, max = Infinity): string[] {
    set(ctx, type);
    const out: string[] = [];
    const fits = (s: string) => ctx.measureText(s.trimEnd()).width <= width;
    let cur = '';
    for (const tok of text.match(TOKEN) ?? []) {
        if (/^\s+$/.test(tok)) {
            if (cur) cur += ' ';
            continue;
        }
        if (fits(cur + tok) || NO_START.test(tok)) {
            cur += tok;
            continue;
        }
        if (cur.trim()) out.push(cur.trimEnd());
        let word = tok;
        while (word.length > 1 && !fits(word)) {
            let k = word.length - 1;
            while (k > 1 && !fits(word.slice(0, k))) k--;
            // A long chemical name breaks after a hyphen, a comma or a bracket where there's one near.
            const joint = Math.max(...['-', ',', ')', '/'].map(c => word.lastIndexOf(c, k - 1) + 1));
            if (joint > k / 2) k = joint;
            out.push(word.slice(0, k));
            word = word.slice(k);
        }
        cur = word;
    }
    if (cur.trim()) out.push(cur.trimEnd());
    if (out.length > max) {
        const kept = out.slice(0, max);
        let last = kept[max - 1];
        while (last && !fits(`${last}…`)) last = last.slice(0, -1);
        kept[max - 1] = `${last.trimEnd()}…`;
        return kept;
    }
    return out;
}

/** Words in one type and ink; and a few of those that belong together ("高峰" and "21:10–23:00"). */
interface Run {
    text: string;
    type: Type;
    ink: string;
}
type Fact = Run[];
interface Line {
    w: number;
    runs: (Run & { x: number })[];
}

/** Facts set one after another on as many lines as they take, `apart` between
 *  two and `space` between a fact's own words. Each goes on a line whole.
 *  Where it's longer than a line, its words do, and only what is longer than
 *  a line by itself is broken; the next fact then starts on a new one. */
function flow(ctx: Ctx, facts: Fact[], width: number, apart = 32, space = 10): Line[] {
    const out: Line[] = [];
    // What's left of the last line: none, and what comes next starts another.
    let room = 0;
    const put = (run: Run, w: number, gap: number) => {
        const line = out[out.length - 1];
        if (gap + w <= room) {
            line.runs.push({ ...run, x: line.w + gap });
            line.w += gap + w;
        } else out.push({ w, runs: [{ ...run, x: 0 }] });
        room = width - out[out.length - 1].w;
    };
    for (const fact of facts) {
        const widths = fact.map(r => widthOf(ctx, r.text, r.type));
        const whole = widths.reduce((sum, w) => sum + space + w, -space);
        if (apart + whole > room) room = 0;
        fact.forEach((run, k) => {
            if (widths[k] <= width) return put(run, widths[k], k ? space : apart);
            for (const text of wrap(ctx, run.text, run.type, width)) {
                room = 0;
                put({ ...run, text }, widthOf(ctx, text, run.type), 0);
            }
        });
        if (whole > width) room = 0;
    }
    return out;
}

/** The same, but in columns where they take more than a line, so that a long
 *  list can be read down as well as along. */
function columns(ctx: Ctx, facts: Fact[], width: number, apart = 32): Line[] {
    const lines = flow(ctx, facts, width, apart);
    const w = Math.max(...lines.flatMap(l => l.runs.map(r => widthOf(ctx, r.text, r.type))));
    const across = Math.floor((width + apart) / (w + apart));
    if (lines.length < 2 || across < 2) return lines;
    return Array.from({ length: Math.ceil(facts.length / across) }, (_, k) => ({
        w: width,
        runs: facts.slice(k * across, (k + 1) * across).map(([run], i) => ({ ...run, x: i * (w + apart) })),
    }));
}

const sayLines = (ctx: Ctx, lines: Line[], x: number, y: number, leading: number) =>
    lines.forEach((l, k) => l.runs.forEach(r => say(ctx, r.text, x + r.x, y + (k + 0.5) * leading, r.type, r.ink)));

/* ── pictures ─────────────────────────────────────────────────────────── */

function loadImage(src: string): Promise<HTMLImageElement | null> {
    return new Promise(res => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = () => res(null);
        img.src = src;
    });
}

/** A structure's tile, in its row. */
const TILE = 124;

/** A substance's structure as a line drawing in `ink`: as large as its tile
 *  lets it be, and no larger than a small one drawn at half size. */
async function structure(id: string, ink: string): Promise<HTMLImageElement | null> {
    const s = await loadStructure(id);
    if (!s) return null;
    const markup = molToSvg(s);
    // One atom by itself (lithium) is a letter and not a drawing: its name's own is larger.
    if (!/<line|<polygon/.test(markup)) return null;
    const view = markup.match(/viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/)?.slice(1).map(Number);
    if (!view) return null;
    // The renderer frames what it drew with a margin of its own (0.3 of a bond).
    const pad = 9;
    const [x, y, w0, h0] = [view[0] + pad, view[1] + pad, view[2] - 2 * pad, view[3] - 2 * pad];
    const scale = Math.min(0.5, (TILE - 28) / Math.max(w0, h0));
    const w = Math.ceil(w0 * scale) + 8,
        h = Math.ceil(h0 * scale) + 8;
    const inner = markup
        .replace(/^<svg[^>]*>/, '')
        .replace(/<\/svg>\s*$/, '')
        // A large molecule is drawn small, and finer with it, or its rings would close up.
        .replace(/stroke-width="[\d.]+"/, `stroke-width="${(Math.max(1.2, Math.min(2.5, 8 * scale)) / scale).toFixed(2)}"`);
    const m = 4 / scale;
    return loadImage(
        `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" color="${ink}" viewBox="${(x - m).toFixed(2)} ${(y - m).toFixed(2)} ${(w / scale).toFixed(2)} ${(h / scale).toFixed(2)}">${inner}</svg>`,
        )}`,
    );
}

/* ── times ────────────────────────────────────────────────────────────── */

const MIN = 60_000;
const hhmm = (t: number) => `${String(new Date(t).getHours()).padStart(2, '0')}:${String(new Date(t).getMinutes()).padStart(2, '0')}`;
/** A day as short as it is written: "26 Dec", "12月26日". */
const shortDay = (t: number) => new Date(t).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
const daysOn = (t: number, first: number) => Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date(first).setHours(0, 0, 0, 0)) / (24 * 60 * MIN));
/** A time, or from one `to` another, with its day where that isn't the day
 *  last `said` before it (the first dose's, to begin with): "taken next day
 *  07:02, peak 08:02", as a second "next day" would be the day after. */
function when(t: number, first: number, said = first, to = t): string {
    const oneDay = daysOn(to, t) === 0;
    const at = to > t && oneDay ? `${hhmm(t)}–${hhmm(to)}` : hhmm(t);
    const from = daysOn(t, said) === 0 ? at : daysOn(t, first) === 1 ? tr('{0} next day', { 0: at }) : `${shortDay(t)} ${at}`;
    return oneDay ? from : `${from}–${when(to, first, t)}`;
}

/* ── the page ─────────────────────────────────────────────────────────── */

/* As the app lays one out, at twice its size: a 32px gutter (space-8), cards
   with the large radius, 24px between them (space-6), and as tall as what's
   on it: nothing is spread to fill a frame. */
const LEFT = 64;
const ACROSS = SIZE.w - 2 * LEFT;
const TOP = 72;
const BOTTOM = 64;
const RADIUS = 32;
/** A card's inner padding at its sides. */
const PAD = 36;
const LOGO = 64;

/** Something on it: how tall it is, and how it's drawn from `y` down. */
interface Part {
    h: number;
    draw: (y: number) => void;
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, radius: number, ground: string) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = ground;
    ctx.fill();
}

/** A colour let down with the ground it's on, as the app washes a chip in its ink. */
function wash(css: string, alpha: number, ground: string) {
    const [a, b] = [css, ground].map(c => parseInt(colour(c).slice(1), 16));
    return `rgb(${[16, 8, 0].map(k => Math.round(((a >> k) & 255) * alpha + ((b >> k) & 255) * (1 - alpha))).join(', ')})`;
}

/** The day as a reading, and beside it the night's name (if it has one) over
 *  the month and weekday, and the times. A long name is set smaller, on two
 *  lines, before it takes a third. */
function headOf(ctx: Ctx, p: NightPicture): Part {
    const times = p.doses.map(d => d.time);
    const first = Math.min(...times),
        last = Math.max(...times);
    const said = (how: Intl.DateTimeFormatOptions) => new Date(first).toLocaleDateString(dateLocale(), how);
    const day = String(new Date(first).getDate());
    // By its ink and not the room it's given, or a 1 would stand further in than a 2 does.
    set(ctx, DAY);
    const ink = ctx.measureText(day);
    const side = LEFT + ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight + 36;

    let type = TITLE;
    let title: string[] = [];
    for (let size = TITLE.size; p.title && size >= 34; size -= 2) {
        type = { ...TITLE, size };
        title = wrap(ctx, p.title, type, SIZE.w - LEFT - side, size > 34 ? Infinity : 5);
        if (title.length <= 2) break;
    }
    const month = said({ year: 'numeric', month: 'long' }),
        weekday = said({ weekday: 'long' });
    const under = [currentLang() === 'en' ? `${weekday}, ${month}` : `${month} ${weekday}`, last - first > MIN ? `${hhmm(first)}–${when(last, first)}` : hhmm(first)];
    const titleH = title.length ? title.length * type.size * 1.2 + 10 : 0,
        sideH = titleH + under.length * DATE.size * 1.4,
        dayH = DAY.size * 0.96,
        h = Math.max(dayH, sideH);
    return {
        h,
        draw: y => {
            say(ctx, day, LEFT + ink.actualBoundingBoxLeft, y + h / 2, DAY, C.text);
            const top = y + (h - sideH) / 2;
            title.forEach((t, k) => say(ctx, t, side, top + (k + 0.5) * type.size * 1.2, type, C.text));
            under.forEach((t, k) => say(ctx, t, side, top + titleH + (k + 0.5) * DATE.size * 1.4, DATE, C.muted));
        },
    };
}

/* ── the chart ────────────────────────────────────────────────────────── */

/** A curve's pieces as the path being drawn. */
function trace(ctx: Ctx, ps: Piece[]) {
    ctx.beginPath();
    ps.forEach((q, k) => {
        const [x, y] = 'line' in q ? q.line[0] : q.cubic[0];
        if (!k) ctx.moveTo(x, y);
        if ('line' in q) ctx.lineTo(q.line[1][0], q.line[1][1]);
        else ctx.bezierCurveTo(q.cubic[1][0], q.cubic[1][1], q.cubic[2][0], q.cubic[2][1], q.cubic[3][0], q.cubic[3][1]);
    });
}

/** The path being drawn as a kind's sum: in ink, as no colour on the chart is
 *  anything but a substance's; dashed for depressants, dotted for stimulants. */
function broken(ctx: Ctx, kind: LoadKind) {
    ctx.save();
    ctx.strokeStyle = C.text;
    ctx.lineJoin = 'round';
    ctx.lineWidth = kind === 'depressant' ? 3.5 : 5;
    ctx.lineCap = kind === 'depressant' ? 'butt' : 'round';
    ctx.setLineDash(kind === 'depressant' ? [10, 8] : [0.1, 10]);
    ctx.stroke();
    ctx.restore();
}

/** The night on one clock, as its page has it: three gridlines, each
 *  substance's curve over a faint fill of its colour, a ring on it for each
 *  dose, the hours under, and "now" over a dotted upright. With Shaded range
 *  turned on, a fainter fill after each curve too, for as long as it may still
 *  be going on. With drugs of one kind added up, their sum's broken line, and
 *  under the hours its name, wearing that line. */
function chartOf(ctx: Ctx, p: NightPicture): Part {
    const shaded = featureOn('shade'),
        together = featureOn('together');
    const span = nightSpan(p.doses, p.now?.at ?? null, shaded);
    const now = p.now && p.now.at >= span.start && p.now.at <= span.end ? p.now : null;
    const left = LEFT + PAD,
        across = ACROSS - 2 * PAD,
        right = left + across;
    const x = (t: number) => left + ((t - span.start) / (span.end - span.start)) * across;
    const groups = stacks(p.doses);
    const sums = together ? loads(p.doses) : [];
    const top = chartTop(p.doses, together, span.end);

    // When it began, and whole hours, as many as there's room for; the first of a new day has its date.
    const whole = hoursUnder(span, across, 140).map(h => h.t);
    const hours = [span.first, ...whole.filter(t => Math.abs(x(t) - x(span.first)) > 120 && x(t) > left + 36 && x(t) < right - 36)]
        .sort((a, b) => a - b)
        .map((t, k, all) => ({ t, date: k && daysOn(t, all[k - 1]) ? shortDay(t) : null }));
    /** Words with their middle at `at`, or as near it as the chart's edges let them be. */
    const under = (text: string, at: number, mid: number, ink: string) => {
        const w = widthOf(ctx, text, HOUR);
        say(ctx, text, Math.max(left, Math.min(right - w, at - w / 2)), mid, HOUR, ink);
    };

    // The session chart's proportion on a phone, and 40 clear over it and under it, with "now" and without.
    const plot = Math.round(across * 0.4),
        over = now ? 84 : 40;
    const dated = hours.some(h => h.date) ? 32 : 0;
    const h = over + plot + 84 + dated + (sums.length ? 60 : 0);
    const draw = (y0: number) => {
        const base = y0 + over + plot;
        const y = (level: number) => base - (level / top) * plot;
        box(ctx, LEFT, y0, ACROSS, h, RADIUS, C.card);
        ctx.fillStyle = C.border;
        for (const l of [0, 0.5, 1]) ctx.fillRect(left, Math.round(base - l * plot) - 1, across, 2);

        ctx.save();
        ctx.beginPath();
        ctx.rect(left - 2, y0, across + 2, base - y0 + 4);
        ctx.clip();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        const curves = groups.map(ds => ({ ds, ink: colour(curveIn(ds[0].color, C === DARK)), ps: stackPieces(ds, x, y, span.end) })).filter(g => g.ps.length);
        for (const { ds, ink, ps } of curves) {
            const [from, to] = [ps[0], ps[ps.length - 1]].map((q, k) => ('line' in q ? q.line[k] : q.cubic[k * 3])[0]);
            ctx.fillStyle = ink;
            ctx.globalAlpha = 0.1;
            trace(ctx, ps);
            ctx.lineTo(to, base);
            ctx.lineTo(from, base);
            ctx.closePath();
            ctx.fill();
            const shade = shaded ? stackShade(ds, x, y, span.end) : [];
            if (shade.length) {
                ctx.globalAlpha = 0.1 * SHADE;
                trace(ctx, shade);
                ctx.closePath();
                ctx.fill();
            }
        }
        ctx.globalAlpha = 1;
        ctx.lineWidth = 4;
        for (const { ink, ps } of curves) {
            ctx.strokeStyle = ink;
            trace(ctx, ps);
            ctx.stroke();
        }
        for (const l of sums) {
            trace(ctx, stackPieces(l.ds, x, y, span.end));
            broken(ctx, l.kind);
        }
        ctx.restore();

        if (now) {
            ctx.save();
            ctx.strokeStyle = C.muted;
            ctx.lineWidth = 2;
            ctx.setLineDash([2, 6]);
            ctx.beginPath();
            ctx.moveTo(x(now.at), y0 + over - 16);
            ctx.lineTo(x(now.at), base);
            ctx.stroke();
            ctx.restore();
            under(now.label, x(now.at), y0 + over - 33, C.muted);
        }
        for (const m of groups.flatMap(ds => doseMarks(ds, x, y, span.end))) {
            if (m.dose.time > span.end) continue;
            ctx.beginPath();
            ctx.arc(x(m.dose.time), m.y, 8, 0, Math.PI * 2);
            ctx.fillStyle = C.card;
            ctx.fill();
            ctx.lineWidth = 4;
            ctx.strokeStyle = colour(curveIn(m.dose.color, C === DARK));
            ctx.stroke();
        }
        for (const { t, date } of hours) {
            under(hhmm(t), x(t), base + 36, C.muted);
            if (date) under(date, x(t), base + 68, C.text);
        }
        let at = left;
        for (const l of sums) {
            const name = l.kind === 'depressant' ? tr('Depressants together') : tr('Stimulants together'),
                w = widthOf(ctx, name, HOUR),
                mid = base + 36 + dated + 46;
            say(ctx, name, at, mid, HOUR, C.text);
            ctx.beginPath();
            ctx.moveTo(at, mid + 20);
            ctx.lineTo(at + w, mid + 20);
            broken(ctx, l.kind);
            at += w + 32;
        }
    };
    return { h, draw };
}

/* ── what was taken ───────────────────────────────────────────────────── */

const NAME_LINE = NAME.size * 1.3;
const TEXT_LINE = TEXT.size * 1.55;
/** Round a chip's or a pill's words, as shares of their size. */
const chipH = (type: Type) => type.size * 1.75;
const chipPad = (type: Type) => type.size * 0.75;

/** When it peaked and was mostly over, or that nobody knows. */
function timesOf(p: NightPicture, s: NightPicture['substances'][number], ds: ChartDose[], first: number): Fact[] {
    const words = p.words && (s.words ?? p.words);
    if (!words) return [];
    const end = stackEnd(ds);
    if (end === null) return [[{ text: tr('No data on how long it lasts.').replace(/[.。]$/, ''), type: TEXT, ink: C.muted }]];
    const fact = (word: string, time: string): Fact => [
        { text: word, type: TEXT, ink: C.muted },
        { text: time, type: TIME, ink: C.text },
    ];
    // One dose's day is said just over this, and known from there on.
    const from = ds.length === 1 && p.amounts !== false ? ds[0].time : first;
    let said = from;
    // Doses hours apart each have a peak of their own; past three, the shape says it
    // better. One worked out from a total is a shape to draw, not a time to state.
    const peaks = joinSpans(
        ds.filter(d => d.course && (!d.course.guessed || d.course.fromHalfLife)).map(d => [d.time + d.course!.peakStart * MIN, d.time + d.course!.peakEnd * MIN]),
        30 * MIN,
    ).map(([a, b]) => {
        const text = when(a, first, said, b);
        said = b;
        return text;
    });
    return [...(peaks.length && peaks.length <= 3 ? [fact(words.peak, phraseList(peaks))] : []), fact(words.over, when(end, first, from))];
}

/** A substance's row, its words from `x` on: its name with how it was taken
 *  beside it and what it came to at the right, then each dose, then its times. */
function rowOf(ctx: Ctx, p: NightPicture, k: number, img: HTMLImageElement | null, tiled: boolean, first: number): Part {
    const s = p.substances[k];
    const ds = p.doses.filter(d => d.group === s.id).sort((a, b) => a.time - b.time);
    const ink = colour(inkIn(s.color, C === DARK));
    const [initial = ''] = s.name;
    const tile = LEFT + PAD - 8,
        x = tiled ? tile + TILE + 28 : LEFT + PAD,
        right = LEFT + ACROSS - PAD;

    // What it came to has its room first, up to half the row, and the name what that leaves.
    let type = TOTAL;
    while (s.total && type.size > 20 && widthOf(ctx, s.total, type) > (right - x) / 2) type = { ...type, size: type.size - 1 };
    const total = s.total && wrap(ctx, s.total, type, (right - x) / 2, 1)[0];
    const room = right - x - (total ? widthOf(ctx, total, type) + 24 : 0);
    const names = wrap(ctx, s.name, NAME, room, 4);
    const end = widthOf(ctx, names[names.length - 1] ?? '', NAME) + 14;
    const chip = s.route ? { text: s.route, w: widthOf(ctx, s.route, ROUTE) + 2 * chipPad(ROUTE) } : null;
    // Beside the name's last line, or under it where that has no room for it.
    const beside = chip && end + chip.w <= room;

    let said = first;
    const doses =
        p.amounts === false
            ? []
            : ds.map((d): Fact => {
                  const at = when(d.time, first, said);
                  said = d.time;
                  return [{ text: [at, d.amount].filter(Boolean).join(' '), type: TEXT, ink: C.muted }];
              });
    const facts = [...columns(ctx, doses, right - x), ...flow(ctx, timesOf(p, s, ds, first), right - x)];
    const lines = names.length + (chip && !beside ? 1 : 0);
    const words = lines * NAME_LINE + facts.length * TEXT_LINE;
    const h = Math.max(words, tiled ? TILE : 0);
    return {
        h,
        draw: y => {
            if (tiled) {
                box(ctx, tile, y, TILE, TILE, 24, C.paper);
                if (img) ctx.drawImage(img, tile + (TILE - img.width) / 2, y + (TILE - img.height) / 2);
                else say(ctx, initial, tile + TILE / 2, y + TILE / 2, INITIAL, ink, 'center');
            }
            let top = y + (h - words) / 2;
            const mid = (line: number) => top + (line + 0.5) * NAME_LINE;
            names.forEach((n, i) => say(ctx, n, x, mid(i), NAME, ink));
            if (chip) {
                const at = beside ? x + end : x,
                    on = mid(lines - 1);
                box(ctx, at, on - chipH(ROUTE) / 2, chip.w, chipH(ROUTE), chipH(ROUTE) / 2, wash(curveIn(s.color, C === DARK), 0.14, C.card));
                // On its own colour a word needs a little more than its name does on the card.
                say(ctx, chip.text, at + chipPad(ROUTE), on, ROUTE, wash(C.text, 0.1, ink));
            }
            if (total) say(ctx, total, right, mid(0), type, C.text, 'right');
            top += lines * NAME_LINE;
            sayLines(ctx, facts, x, top, TEXT_LINE);
        },
    };
}

/** What was taken, in a card, a hairline between one and the next. */
function listOf(ctx: Ctx, p: NightPicture, imgs: (HTMLImageElement | null)[]): Part {
    const first = Math.min(...p.doses.map(d => d.time));
    // Where none of them has a structure there's no column of tiles either.
    const tiled = imgs.some(Boolean);
    const rows = p.substances.map((_, k) => rowOf(ctx, p, k, imgs[k], tiled, first));
    const h = rows.reduce((sum, r) => sum + r.h, 0) + (rows.length - 1) * 48 + 2 * 28;
    return {
        h,
        draw: y => {
            box(ctx, LEFT, y, ACROSS, h, RADIUS, C.card);
            y += 28;
            const x = LEFT + PAD + (tiled ? TILE + 20 : 0);
            rows.forEach((r, k) => {
                if (k) {
                    ctx.fillStyle = C.border;
                    ctx.fillRect(x, Math.round(y + 24) - 1, LEFT + ACROSS - PAD - x, 2);
                    y += 48;
                }
                r.draw(y);
                y += r.h;
            });
        },
    };
}

/* ── what didn't mix, and the rating ──────────────────────────────────── */

/** The most rows of pills there are. */
const PILL_ROWS = 6;
const PILL_GAP = 12;

/** A verdict beside two names, where one word is enough: the page says it of
 *  the whole night ("Dangerous together"). */
function verdictOf(word: string) {
    const v = Object.values(VERDICT).find(v => v.together && tr(v.together) === word);
    return v ? tr(v.label) : word;
}

/** What didn't mix, a pill for each two, then the rating, as many to a row as
 *  fit. Null where there's neither. */
function pillsOf(ctx: Ctx, p: NightPicture): Part | null {
    const pad = chipPad(TEXT),
        leading = TEXT.size * 1.4;
    const pill = (ground: string | null, ...words: Run[]) => {
        const lines = flow(ctx, [words], ACROSS - 2 * pad, 0, 13);
        return { ground, lines, w: Math.max(...lines.map(l => l.w)) + 2 * pad, h: chipH(TEXT) + (lines.length - 1) * leading };
    };
    const pairs = (p.pairs ?? []).map(r =>
        pill(wash(C[r.status], C === DARK ? 0.16 : 0.1, C.paper), { text: `${r.a} + ${r.b}`, type: TEXT, ink: C.text }, { text: verdictOf(r.word), type: RISK, ink: C[r.status] }),
    );
    const { rows: kept, more } = pillRows(pairs.map(q => q.w), ACROSS, PILL_GAP, PILL_ROWS);
    const rows = kept.map(r => r.map(k => pairs[k]));
    // Its words line up with those of the pills over it.
    if (more) rows.push([pill(null, { text: tr('And {0} more', { 0: more }), type: TEXT, ink: C.muted })]);
    if (p.rating) {
        const rating = pill(C.card, { text: p.rating, type: TEXT, ink: C.muted });
        const last = more ? undefined : rows[rows.length - 1];
        if (last && last.reduce((w, q) => w + q.w + PILL_GAP, rating.w) <= ACROSS) last.push(rating);
        else rows.push([rating]);
    }
    if (!rows.length) return null;
    const heights = rows.map(r => Math.max(...r.map(q => q.h)));
    return {
        h: heights.reduce((sum, h) => sum + h + PILL_GAP, -PILL_GAP),
        draw: y =>
            rows.forEach((row, k) => {
                let x = LEFT;
                for (const q of row) {
                    if (q.ground) box(ctx, x, y, q.w, q.h, chipH(TEXT) / 2, q.ground);
                    sayLines(ctx, q.lines, x + pad, y + (chipH(TEXT) - leading) / 2, leading);
                    x += q.w + PILL_GAP;
                }
                y += heights[k] + PILL_GAP;
            }),
    };
}

/* ── all of it ────────────────────────────────────────────────────────── */

/** The logo and the site's name, and its address at the right. */
const footOf = (ctx: Ctx, logo: HTMLImageElement | null): Part => ({
    h: LOGO,
    draw: y => {
        if (logo) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(LEFT + LOGO / 2, y + LOGO / 2, LOGO / 2, 0, Math.PI * 2);
            ctx.clip();
            ctx.drawImage(logo, LEFT, y, LOGO, LOGO);
            ctx.restore();
        }
        say(ctx, tr('Oyama Journal'), LEFT + (logo ? LOGO + 20 : 0), y + LOGO / 2, SITE_NAME, C.text);
        say(ctx, SITE.host, LEFT + ACROSS, y + LOGO / 2, TEXT, C.muted, 'right');
    },
});

export async function draw(p: NightPicture): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE.w;
    canvas.height = 10;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas');
    const tokens = p.theme === 'dark' ? DARK : LIGHT;
    const [logo, imgs] = await Promise.all([loadImage('/logo.png'), Promise.all(p.substances.map(s => (p.structures === false ? null : structure(s.id, tokens.drawing))))]);
    // Everything it waits for is here: from now on it's drawn in one go.
    C = tokens;

    // A night with no curve at all has nothing to chart: when it was taken is said in the list.
    const charted = p.chart !== false && p.doses.some(d => d.course);
    /* From top to bottom, and what's left over each. */
    const parts: [number, Part | null][] = [
        [TOP, headOf(ctx, p)],
        [40, charted ? chartOf(ctx, p) : null],
        [charted ? 24 : 40, listOf(ctx, p, imgs)],
        [24, pillsOf(ctx, p)],
        [48, footOf(ctx, logo)],
    ];
    canvas.height = Math.ceil(parts.reduce((h, [over, q]) => h + (q ? over + q.h : 0), BOTTOM));
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let y = 0;
    for (const [over, q] of parts) {
        if (!q) continue;
        q.draw(y + over);
        y += over + q.h;
    }
    return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('No picture'))), 'image/png'));
}
