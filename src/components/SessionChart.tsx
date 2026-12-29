import { Roll } from './RollText';
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { headerAction } from './PageHeader';
import { ChevronLeft, ChevronRight, Close, Expand } from './icons';
import { useElementSize } from '../hooks/useElementSize';
import { useSame } from '../hooks/useSame';
import { DRAW_MS, DrawnCurve } from './DrawnCurve';
import { clockBy, formatMinutes, type Course } from '../lib/time';
import type { Wording } from '../lib/wording';
import { chartTop, doseMarks, hoursUnder, loads, nightSpan, stackEnd, stackLatest, stackPieces, stackShade, stackStage, stacks, stageOf, turns, type LoadKind, type Stage, type Turn } from '../lib/curve';
import { useScrub, yOnPieces, type Piece } from './scrub';
import { dateLocale, isZh, phraseList, spaced, tight, tr } from '../lib/i18n';
import { useFeature } from '../lib/features';
import { inkOf } from '../lib/curveColours';

/* A session on one clock: each dose's curve from the time it was taken, in
   its substance's colour, on one line for the ground and no other: no height
   here has a number to it. "Now" is a dotted upright. A dose whose timing
   isn't documented is a dot on the ground, not a guessed curve. Each name is
   written in its curve's colour, with no dot or mark before it.
   A dose's curve is as tall as its amount is against the common dose (a
   light one lower, a strong one taller), within reason. It comes down at the
   middle of the range its source gives; with Shaded range turned on
   (Settings, Features), a paler shade of its colour reaches on from there to
   the longest of it, for as long as it may still be going on.

   Each dose's dot is on its own substance's curve at the time it was taken:
   on the baseline for a first dose, up on the curve for one taken before the
   last wore off. One line to a substance and no other: how it would have
   gone without a later dose isn't drawn, as nobody could tell what it was.

   After a later dose the curve can go on down for a while: what was there
   before is wearing off, and the new one hasn't begun. Where it turns up
   again there's a small chevron under it, and a line under the chart says why
   (TurnNote). One to a chart, and none where no curve does that.

   A name over the chart, tapped, picks its curve out: the others go faint
   and out of focus until it's tapped again, and the first line over the
   chart is about it.

   Press and slide along it (or point at it) to read any moment: a cursor
   with a point on each curve, and where each thing is then. Under the curves
   is what it's slid by: the hours, where a new day begins, and a handle that
   rests on now (on a night that's over, where it began), so a finger on it
   covers no curve. The arrow keys move it too. On a session's own page the
   reading is over the chart (ChartHead), in the place of what's said there
   at rest; elsewhere it's in a small box beside the cursor.

   It runs the column's width exactly, its baseline ending where the text
   above it does. The width is measured before the first paint and nothing
   is drawn until it is known: drawn at a guessed width first, the baseline
   ran off the screen for a frame and the clock times were worked out for the
   wrong width, then jumped.

   Each time it appears it draws itself, at the right width from its first
   frame: a first dose's dot pops onto the baseline, its curve is drawn on
   from there left to right (DrawnCurve: eased, with a blurred streak at the
   pen while it's fast), substances one after another in the order taken, a
   later dose's dot as the pen gets to it, and "now" comes in last, once the
   curves have landed. */

/** Between one thing's curve starting and the next one's, ms. Not one dose's
 *  and the next: after many drinks "now" would be seconds in coming. */
const STAGGER = 80;

export interface ChartDose {
    id: string;
    time: number;
    color: string;
    course: Course | null;
    /** The amount against the common dose's middle; 1 when unknown. */
    strength: number;
    /** What it was, for the reading under the cursor. */
    label?: string;
    /** What it is (a substance's id): doses of one thing are one curve. */
    group?: string;
    /** Its kind, where different drugs of it add up (lib/curve.ts, loads). */
    load?: LoadKind;
    /** Its kind as the catalogue has it ("Psychedelic"). */
    category?: string;
    /** How its time is spoken of (lib/wording.ts): water is absorbed, not felt. */
    wording?: Wording;
}

/** What a load's dashed line is called. */
export const loadName = (kind: LoadKind) => (kind === 'depressant' ? tr('Depressants together') : tr('Stimulants together'));

/** How a load's line is broken: depressants' in dashes, stimulants' in dots.
 *  Both are in ink, as no colour on the chart is anything but a substance's. */
const LOAD_DASH: Record<LoadKind, string> = { depressant: '5 4', stimulant: '0.1 4.5' };
const loadLine = (kind: LoadKind) => ({ stroke: 'var(--text)', strokeWidth: kind === 'depressant' ? 1.75 : 2.5, strokeDasharray: LOAD_DASH[kind], strokeLinecap: kind === 'depressant' ? ('butt' as const) : ('round' as const) });

/** A load by name, with its own line under it, broken as it is on the chart. */
export function LoadName({ kind, className = '', children }: { kind: LoadKind; className?: string; children?: ReactNode }) {
    return (
        <span className={`load-name ${className}`} data-kind={kind}>
            {children ?? loadName(kind)}
        </span>
    );
}

/** How tall it is by default; the hours sit under its baseline. */
const H0 = 184;
const TOP = 6;
/** The room under the baseline: the hours, and the handle among them. */
const FOOT = 36;
/** The least the handle is wide, and about how wide a figure of the hours is. */
const HANDLE = 62;
const LETTER = 7;
/** On a session's own page: a little taller where it's wide, and never a wall. */
const largeHeight = (w: number) => Math.round(Math.min(228, Math.max(180, 104 + w * 0.22)));
const LEFT = 0;
const RIGHT = 0;
const MIN = 60_000;

function clock(t: number) {
    const d = new Date(t);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** A stage of water's time in the body, in the words of absorption. */
function absorbWord(stage: Stage): string {
    if (stage === 'starting') return tr('starting to be absorbed');
    if (stage === 'coming up') return tr('being absorbed');
    if (stage === 'peak') return tr('most absorbed');
    if (stage === 'wearing off') return tr('being passed');
    if (stage === 'may still be active') return tr('may still be passing');
    return tr('mostly passed');
}

/** A stage of glucose's time in the body, as blood sugar. */
function sugarWord(stage: Stage): string {
    if (stage === 'starting') return tr('blood sugar starting to rise');
    if (stage === 'coming up') return tr('blood sugar rising');
    if (stage === 'peak') return tr('blood sugar at its highest');
    if (stage === 'wearing off') return tr('blood sugar falling');
    if (stage === 'may still be active') return tr('blood sugar may still be falling');
    return tr('blood sugar mostly back down');
}

/** What a stage of this dose is called, for what's felt and in the words of what isn't. */
function stageWord(stage: Stage, { wording, course }: ChartDose): string {
    if (wording === 'absorb') return absorbWord(stage);
    if (wording === 'sugar') return sugarWord(stage);
    if (stage === 'starting') return tr('starting');
    if (stage === 'coming up') return tr('coming up');
    if (stage === 'peak') return tr('at its peak');
    if (stage === 'wearing off') return tr('wearing off');
    // A half-life says what's left in the body, not what it still does.
    if (stage === 'may still be active') return course?.fromHalfLife ? tr('may still be in the body') : tr('may still be active');
    return tr('over');
}

/** Where a dose is at time T. */
export function phaseAt(d: ChartDose, T: number): string {
    if (T < d.time) return tr('not taken yet');
    if (!d.course) return tr('taken at {0}', { 0: clock(d.time) });
    return stageWord(stageOf(d.course, (T - d.time) / MIN), d);
}

/** Where several doses of one thing are at time T, as one: at its peak
 *  if any of them is (lib/curve.ts, stackStage). */
export function stackPhaseAt(ds: ChartDose[], T: number): string {
    if (ds.length === 1) return phaseAt(ds[0], T);
    const stage = stackStage(ds, T);
    if (stage === 'none') return T < ds[0].time ? tr('not taken yet') : tr('taken at {0}', { 0: clock(ds[0].time) });
    return stageWord(stage, ds.find(d => d.course) ?? ds[0]);
}

/** Each thing taken, its doses together: where it is now, about when it will
 *  be over (`end`, where its curve lands) and the latest it can still be
 *  going on, for the lines under a chart. Only things with a timing. Past its
 *  end it's `late`, and only past its latest is it `over`. Of one with only a
 *  half-life (`inBody`) that's when the body is rid of it, days on for a
 *  medicine taken daily, and not when it stops working: its lines give no time. */
export function whereEach(doses: ChartDose[], now: number) {
    return stacks(doses)
        .map(ds => ({ d: ds[ds.length - 1], ds, end: stackEnd(ds), latest: stackLatest(ds) }))
        .filter((s): s is typeof s & { end: number; latest: number } => s.end != null)
        .map(s => ({ ...s, late: now >= s.end, over: now >= s.latest, inBody: s.ds.every(d => !d.course || d.course.fromHalfLife), phase: stackPhaseAt(s.ds, justTaken(s.ds, now)) }));
}
type Where = ReturnType<typeof whereEach>[number];

/** Those nothing says the length of: there's nothing to say they're over by. */
export const untimed = (doses: ChartDose[]) => stacks(doses).filter(ds => stackEnd(ds) == null).map(ds => ds[ds.length - 1]);

/** All of them in a line: how many may still be going, and the latest any of
 *  them can. From the start it's the time that decides when to take more, or
 *  to stop watching over someone, and it doesn't move as the night goes on. */
export function whereSummary(doses: ChartDose[], now: number): string {
    const left = whereEach(doses, now).filter(w => !w.over);
    const going = left.filter(w => !w.inBody);
    if (going.length) return tight(tr('{0} still going, until {1} at the latest', { 0: going.length, 1: clockBy(Math.max(...going.map(w => w.latest)), now) }));
    if (left.length) return tr('{0} probably still in the body', { 0: left.length });
    const unknown = untimed(doses);
    return unknown.length ? tr('{0}: no data on duration', { 0: phraseList(unknown.map(d => d.label ?? '')) }) : tr('All of it is over');
}

/** Where one of them is, after its name: "wearing off, until about 22:20". */
export function whereNote({ end, latest, late, over, inBody, phase }: Where, now: number): string {
    if (over) return tr('over');
    if (inBody) return phase;
    if (late) return tight(tr('{0} until {1}', { 0: phase, 1: clockBy(latest, now) }));
    return tight(tr('{0}, until about {1}', { 0: phase, 1: clockBy(end, now) }));
}

/** One dose by itself: where it is and about when it will be over. Not its
 *  substance's, whose doses are one curve on the chart: of three of the same
 *  thing, the last can be at its peak while the first two are wearing off,
 *  and each row of the log says its own. Undefined with nothing to say how
 *  long it lasts. */
export function doseNote(d: ChartDose, now: number): { note: string; over: boolean } | undefined {
    const [w] = whereEach([d], now);
    return w && { note: whereNote(w, now), over: w.over };
}

/** A dose logged a moment ago can carry a time a little ahead of the page's
 *  "now", which ticks once a minute, or of this device's clock when it came
 *  from another one. Within two minutes it counts as taken, not as planned. */
const SOON = 2 * MIN;
function justTaken(ds: ChartDose[], now: number) {
    return ds.reduce((t, d) => (d.time > t && d.time <= now + SOON ? d.time : t), now);
}

/** How it felt at a moment, to mark on the chart there (lib/journal.ts, Feeling). */
export interface ChartMark {
    id: string;
    time: number;
    rating?: string;
    note?: string;
}

/** Where a time and a level fall, on a plot this wide with its baseline here
 *  and its top line this high. */
function scalesOf(start: number, end: number, plotW: number, base: number, top: number) {
    const y = (lvl: number) => base - lvl * (base - TOP - 8);
    return { x: (t: number) => LEFT + ((t - start) / (end - start)) * plotW, y, yc: (lvl: number) => y(lvl / top) };
}

const pathOf = (ps: Piece[]) =>
    ps
        .map((p, k) => {
            if ('line' in p) return `${k ? 'L' : 'M'}${p.line[0][0]} ${p.line[0][1]} L${p.line[1][0]} ${p.line[1][1]}`;
            const [s, c1, c2, e] = p.cubic;
            return `${k ? '' : `M${s[0]} ${s[1]} `}C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${e[0]} ${e[1]}`;
        })
        .join(' ');

/** One thing's curve (`ps`, its pieces) with its wash and its shade. They're
 *  worked out when the doses or the chart's size change, not again with every
 *  move along it: after many drinks in a night, the reading would lag behind
 *  the finger. */
const StackCurve = memo(function StackCurve({ ds, ps, start, end, plotW, base, top, withShade, fillOpacity, delay, height }: { ds: ChartDose[]; ps: Piece[]; start: number; end: number; plotW: number; base: number; top: number; withShade: boolean; fillOpacity: number; delay: number; height: number }) {
    const drawn = useMemo(() => {
        const { x, yc } = scalesOf(start, end, plotW, base, top);
        if (!ps.length) return null;
        const d = pathOf(ps);
        // The area under the curve down to the baseline, even when it's cut off mid-curve at the right edge.
        const firstPt = 'line' in ps[0] ? ps[0].line[0] : ps[0].cubic[0];
        const last = ps[ps.length - 1];
        const lastPt = 'line' in last ? last.line[1] : last.cubic[3];
        const shade = withShade ? stackShade(ds, x, yc, end) : [];
        return {
            d,
            fillD: `${d} L${lastPt[0]} ${base} L${firstPt[0]} ${base} Z`,
            shadeD: shade.length ? `${pathOf(shade)} Z` : undefined,
        };
    }, [ds, ps, start, end, plotW, base, top, withShade]);
    return drawn && <DrawnCurve {...drawn} color={ds[0].color} fillOpacity={fillOpacity} delay={delay} height={height} />;
});

/** How far out of focus the rest goes while one of them is picked out, px, and how long it takes to, ms. */
const FAR = 2.4;
const FAR_MS = 220;
const still = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A part of the chart that's about one thing. While another is picked out by
 *  its name it goes faint (app.css) and out of focus, both at one pace, and
 *  comes back the same way. The blur is a filter of the drawing's own: the
 *  CSS one can't be counted on inside an SVG in Safari. It's there only while
 *  it's needed, so a chart at rest is as crisp as it can be. */
function Part({ lit, dim, dots, children }: { lit: boolean; dim: boolean; dots?: boolean; children: ReactNode }) {
    const id = `far-${useId().replace(/:/g, '')}`;
    const lens = useRef<SVGFEGaussianBlurElement>(null);
    const far = useRef(0);
    const [soft, setSoft] = useState(dim);
    if (dim && !soft) setSoft(true);
    useLayoutEffect(() => {
        const from = far.current;
        const to = dim ? FAR : 0;
        if (from === to) return;
        const at = (v: number) => {
            far.current = v;
            lens.current?.setAttribute('stdDeviation', Math.max(0.01, v).toFixed(2));
        };
        const land = () => {
            at(to);
            if (!to) setSoft(false);
        };
        if (still()) {
            land();
            return;
        }
        let frame = 0;
        let began = 0;
        const step = (now: number) => {
            began ||= now;
            const t = (now - began) / FAR_MS;
            if (t >= 1) {
                land();
                return;
            }
            at(from + (to - from) * (1 - (1 - t) ** 3));
            frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
    }, [dim]);
    // Room round it for the blur, by its own size: a dot is hardly bigger than its blur.
    const room = dots ? { x: '-100%', y: '-100%', width: '300%', height: '300%' } : { x: '-25%', y: '-25%', width: '150%', height: '150%' };
    return (
        <g className="curve-part" data-lit={lit || undefined} data-dim={dim || undefined} filter={soft ? `url(#${id})` : undefined}>
            {soft && (
                <filter id={id} {...room}>
                    <feGaussianBlur ref={lens} stdDeviation={Math.max(0.01, far.current)} />
                </filter>
            )}
            {children}
        </g>
    );
}

/** One thing's doses, each a dot on its curve (`ps`) when it was taken. */
const StackDots = memo(function StackDots({ ds, ps, start, end, plotW, base, top, delay }: { ds: ChartDose[]; ps: Piece[]; start: number; end: number; plotW: number; base: number; top: number; delay: number }) {
    const dots = useMemo(() => {
        const { x, yc } = scalesOf(start, end, plotW, base, top);
        const from = ds[0].time;
        const land = Math.min(end, stackEnd(ds) ?? end);
        return doseMarks(ds, x, yc, end, ps)
            .filter(m => m.dose.time >= start && m.dose.time <= end)
            .map(m => ({
                id: m.dose.id,
                color: m.dose.color,
                cx: x(m.dose.time),
                cy: m.y,
                // About when the pen gets there.
                after: m.dose.time > from && land > from ? 60 + DRAW_MS * Math.min(1, (m.dose.time - from) / (land - from)) : 0,
            }));
    }, [ds, ps, start, end, plotW, base, top]);
    return (
        <>
            {dots.map(d => (
                <circle key={d.id} cx={d.cx} cy={d.cy} r={4} fill="var(--bg)" stroke={d.color} strokeWidth={2} className="chart-mark" style={{ animationDelay: `${Math.round(delay + d.after)}ms` }} />
            ))}
        </>
    );
});

/** The turn a chart speaks of: the one that's happening now, else the deepest. */
function turnOf(groups: ChartDose[][], now: number, end: number): Turn<ChartDose> | null {
    const all = groups.flatMap(ds => turns(ds, end));
    return all.find(t => t.dose.time <= now && now < t.at) ?? all.reduce<Turn<ChartDose> | null>((best, t) => (best && best.fell >= t.fell ? best : t), null);
}

/** Why a curve goes on down after a dose, and from when it goes up. */
function TurnNote({ turn: { dose, at } }: { turn: Turn<ChartDose> }) {
    const name = dose.label ?? '';
    const vars = { 0: name, 1: clock(dose.time), 2: clock(at) };
    // What's absorbed, or only known by its half-life, isn't said to work or not.
    const felt = dose.wording !== 'absorb' && dose.wording !== 'sugar' && !dose.course?.fromHalfLife;
    const line = spaced(
        felt
            ? tr('The {0} taken at {1} needs a while to take effect, what was taken before it is losing its effect, and the curve adds the two together, so it falls at first, and rises again from around {2}.', vars)
            : tr('The body needs a while to absorb the {0} taken at {1}, it’s clearing what was taken before, and the curve adds the two together, so it falls at first, and rises again from around {2}.', vars),
    );
    const k = name ? line.indexOf(name) : -1;
    return (
        <p className="mt-2 text-xs leading-relaxed text-pretty text-[var(--text-muted)] tabular-nums">
            {k < 0 ? (
                line
            ) : (
                <>
                    {line.slice(0, k)}
                    <span className="font-medium" style={{ color: inkOf(dose.color) }}>
                        {name}
                    </span>
                    {line.slice(k + name.length)}
                </>
            )}
        </p>
    );
}

/** A day as the hours under a chart name it where it begins. */
function dayName(t: number, now: number): string {
    const midnight = (x: number) => new Date(x).setHours(0, 0, 0, 0);
    const days = Math.round((midnight(t) - midnight(now)) / (1440 * MIN));
    if (days === 0) return tr('Today');
    if (days === 1) return tr('Tomorrow');
    if (days === -1) return tr('Yesterday');
    return new Date(t).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
}

/** What one curve is called by, to be picked out by its name. */
const keyOf = (ds: ChartDose[]) => ds[0].group ?? ds[0].id;

/** A length that's only about right: past three hours, to the nearest half. */
const roughly = (m: number) => formatMinutes(m < 180 ? m : Math.round(m / 30) * 30);

/** What the chart says, over it: how many are still going and until when, and
 *  each thing by its colour with where it is. While a moment is read it's the
 *  same of that moment, in the same places; what's said at rest keeps its
 *  room, so nothing under it moves. A tap on one picks its curve out
 *  (`lit`), and another tap lets it go. */
function ChartHead({ groups, together, now, T, felt, waiting, width, corner, lit, onLit }: { groups: ChartDose[][]; together: LoadKind[]; now: number; T: number | null; felt: ChartMark | null; waiting?: boolean; width: number; corner?: ReactNode; lit: string | null; onLit: (key: string | null) => void }) {
    const doses = groups.flat();
    const each = whereEach(doses, now);
    const left = each.filter(w => !w.over);
    const going = left.filter(w => !w.inBody);
    const first = Math.min(...doses.map(d => d.time));
    const past = each.filter(w => !w.inBody);
    const over = Math.max(...past.map(w => w.end));
    const [says, until]: [string, string?] = waiting
        ? [tr('Loading…')]
        : going.length
          ? [tr('{0} still going', { 0: going.length }), tight(tr('until {0} at the latest', { 0: clockBy(Math.max(...going.map(w => w.latest)), now) }))]
          : left.length
            ? [tr('{0} probably still in the body', { 0: left.length })]
            : past.length
              ? [tr('About {0} in all', { 0: roughly((over - first) / MIN) }), tr('over around {0}', { 0: clock(over) })]
              : each.length
                ? [tr('All of it is over')]
                : [tr('{0}: no data on duration', { 0: phraseList(untimed(doses).map(d => d.label ?? '')) })];
    // From now while anything is still going, and from the first dose once nothing is.
    const m = T === null ? 0 : (T - now) / MIN;
    const when =
        T === null
            ? ''
            : Math.abs(m) < 1
              ? tr('now')
              : m > 0
                ? tr('{0} from now', { 0: formatMinutes(m) })
                : left.length || !each.length
                  ? tr('{0} ago', { 0: formatMinutes(-m) })
                  : T <= first
                    ? tr('not taken yet')
                    : tr('{0} after the start', { 0: formatMinutes((T - first) / MIN) });
    // The one picked out has the first line to itself: where it is.
    const one = T === null && !waiting ? groups.find(ds => keyOf(ds) === lit) : undefined;
    const its = one && each.find(w => w.ds.some(d => d.id === one[0].id));
    const about = one && (its ? (left.length ? whereNote(its, now) : tr('over around {0}', { 0: clock(its.end) })) : tr('no data on how long it lasts'));
    const line = '[grid-area:1/1] flex min-w-0 flex-wrap items-baseline gap-x-2.5 leading-6';
    const strong = 'text-[1.0625rem] font-medium tabular-nums text-[var(--text)]';
    const soft = 'min-w-0 text-[0.8125rem] tabular-nums text-[var(--text-muted)]';
    // As many to a row as there's room for, and no more than fills the rows evenly.
    const n = groups.length + together.length;
    const most = Math.max(1, Math.floor((width + 16) / ((isZh() ? 148 : 208) + 16)));
    const rows = Math.ceil(n / most);
    let across = most;
    while (across > 1 && Math.ceil(n / (across - 1)) === rows) across--;
    return (
        <div className="pt-2 pb-3">
            <div className="flex items-start justify-between gap-3">
                <div className="grid min-w-0 flex-1">
                    <p className={`${line} ${T === null ? '' : 'invisible'} ${waiting ? 'wait-quiet' : ''}`} aria-hidden={T !== null}>
                        <span className={strong} style={one && { color: inkOf(one[0].color) }}>
                            <Roll text={one?.[0].label ?? says} />
                        </span>
                        {(about ?? until) && (
                            <span className={soft}>
                                <Roll text={(about ?? until)!} />
                            </span>
                        )}
                    </p>
                    {T !== null && (
                        <p className={line}>
                            <span className={strong}>
                                <Roll follow text={clock(T)} />
                            </span>
                            {felt ? (
                                <span className={`${soft} flex-1 truncate !text-[var(--text)]`}>
                                    {felt.rating && <span className="font-medium">{felt.rating} </span>}
                                    {felt.note}
                                </span>
                            ) : (
                                <span className={soft}>{when}</span>
                            )}
                        </p>
                    )}
                </div>
                {corner}
            </div>
            <ul className="mt-1 grid gap-x-4" style={{ gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
                {groups.map(ds => {
                    const at = T ?? now;
                    // On a night that's over nothing is anywhere: only while it's read is there something to say.
                    const says = waiting || (T === null && !left.length && each.length > 0) ? '' : stackPhaseAt(ds, T ?? justTaken(ds, now));
                    const idle = T !== null && (at < ds[0].time || (stackLatest(ds) ?? Infinity) <= at);
                    const key = keyOf(ds);
                    return (
                        <li key={ds[0].id} className="min-w-0">
                            <button type="button" className="chart-name" aria-pressed={lit === key} data-dim={idle || (lit !== null && lit !== key) || undefined} onClick={() => onLit(lit === key ? null : key)}>
                                {/* In its curve's own colour: that says which one is its. Never a dot before it. */}
                                <span className="min-w-0 truncate font-medium" style={{ color: inkOf(ds[0].color) }}>
                                    {ds[0].label}
                                </span>
                                <span className="shrink-0 text-[var(--text-muted)]">{says}</span>
                            </button>
                        </li>
                    );
                })}
                {together.map(kind => (
                    <li key={kind} className="min-w-0">
                        <button type="button" className="chart-name" aria-pressed={lit === kind} data-dim={(lit !== null && lit !== kind) || undefined} onClick={() => onLit(lit === kind ? null : kind)}>
                            <LoadName kind={kind} />
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** `height`: the curves', or by the width; `fill`: of all of it, what's over
 *  the curves too. `head`: with what it says over it (ChartHead), and
 *  `corner` at the end of its first line. */
export function SessionChart({ doses: given, now, height = H0, fill, head = false, corner, marks, waiting }: { doses: ChartDose[]; now: number; height?: number | ((width: number) => number); fill?: number; head?: boolean; corner?: ReactNode; marks?: ChartMark[]; waiting?: boolean }) {
    const plotClip = useId().replace(/:/g, '');
    const [box, setBox] = useState<HTMLDivElement | null>(null);
    const [over, setOver] = useState<HTMLDivElement | null>(null);
    const { width } = useElementSize(box);
    const { height: overH } = useElementSize(over);
    const [under, setUnder] = useState<HTMLDivElement | null>(null);
    const { height: underH } = useElementSize(under);
    const W = Math.round(width);
    const H = Math.max(120, Math.round(fill != null ? fill - overH - underH : typeof height === 'function' ? height(W || 342) : height));
    const BASE = H - FOOT;
    const scrub = useScrub();
    // The dashed line for drugs of one kind is off until turned on in Settings.
    const together0 = useFeature('together');
    // So is the shade after a curve, which makes the chart longer.
    const withShade = useFeature('shade');
    // By what the doses say: the page hands over a new list each time it's
    // drawn, and it's drawn with every letter typed into the session's notes.
    const doses = useSame(given);
    const groups = useMemo(() => stacks(doses), [doses]);
    const together = useMemo(() => (together0 ? loads(doses) : []), [doses, together0]);
    // The span shown and each curve are lib/curve.ts's, as the night's
    // picture draws them.
    const { first, start, end } = nightSpan(doses, now, withShade);
    const plotW = W - LEFT - RIGHT;
    // Doses of one thing are one curve, their levels added; the curves are
    // scaled so the tallest stack fits under the top.
    const top = useMemo(() => chartTop(doses, together0, end), [doses, together0, end]);
    const turn = useMemo(() => turnOf(groups, now, end), [groups, now, end]);
    // Each stack's curve, and each sum's, as pieces, stopped at the chart's
    // right edge: a point on it is found by the pieces it's drawn with.
    const curves = useMemo(() => {
        const { x, yc } = scalesOf(start, end, plotW, BASE, top);
        const drawn = plotW > 0 ? [...groups, ...together.map(l => l.ds)] : [];
        return new Map(drawn.map(ds => [ds, stackPieces(ds, x, yc, end)]));
    }, [groups, together, start, end, plotW, BASE, top]);
    // The one picked out by its name, or the kind whose sum was: that line, and all that's added up in it.
    const [picked, setPicked] = useState<string | null>(null);
    // A moment has been read, so the handle has somewhere to go back from.
    const wasRead = useRef(false);
    if (scrub.x !== null) wasRead.current = true;
    if (!doses.length) return null;

    const lit = groups.some(ds => keyOf(ds) === picked) || together.some(l => l.kind === picked) ? picked : null;
    const isLit = (ds: ChartDose[]) => lit !== null && keyOf(ds) === lit;
    /** Added up in the sum that's picked out: it stays as it is, under it. */
    const inSum = (ds: ChartDose[]) => !!together.find(l => l.kind === lit)?.ds.some(d => ds.includes(d));
    /** How a part of the chart that's about `ds` is marked: picked out, or stepped back behind what is. */
    const part = (ds: ChartDose[]) => ({ lit: isLit(ds), dim: lit !== null && !isLit(ds) && !inSum(ds) });
    const { x, y } = scalesOf(start, end, plotW, BASE, top);
    const pieces = (ds: ChartDose[]): Piece[] => curves.get(ds) ?? [];

    const span = end - start;
    const showNow = now >= start && now <= end;
    // Each thing's curve in its turn, in the order first taken, as they're stacked.
    const landed = (groups.length - 1) * STAGGER + DRAW_MS * 0.7;

    // The moment under the cursor, and each dose there.
    const cx = scrub.x === null ? null : Math.min(LEFT + plotW, Math.max(LEFT, scrub.x));
    const T = cx === null ? null : Math.round((start + ((cx - LEFT) / plotW) * span) / MIN) * MIN;
    const reading =
        T === null
            ? []
            : groups.map(ds => ({
                  ds,
                  d: ds[0],
                  phase: stackPhaseAt(ds, T),
                  y: ds.some(d => d.course) ? yOnPieces(pieces(ds), cx!) : null,
              }));
    const loadReading =
        T === null ? [] : together.map(l => ({ kind: l.kind, y: yOnPieces(pieces(l.ds), cx!) })).filter(r => r.y !== null);
    // What was felt nearest the cursor, when one is within a finger's width of it.
    const felt = (marks ?? []).filter(m => m.time >= start && m.time <= end);
    const feltHere =
        cx === null
            ? null
            : felt.reduce<ChartMark | null>((best, m) => (Math.abs(x(m.time) - cx) <= 14 && (!best || Math.abs(x(m.time) - cx) < Math.abs(x(best.time) - cx)) ? m : best), null);
    // The reading sits beside the cursor, on whichever side has more room.
    const onRight = cx !== null && cx < W / 2;

    // The handle: on now, or on a night that's over where it began, and with
    // the cursor while a moment is read. It never hangs over the ends.
    const restAt = showNow ? now : first;
    const word = T !== null ? clock(T) : showNow ? tr('now') : clock(first);
    const grip = Math.min(W - HANDLE / 2, Math.max(HANDLE / 2, cx ?? x(restAt)));
    // The hours: when it began, under its first dot, then whole ones. Any too
    // near the first, or under the handle, make way.
    const hours = [
        { t: first, says: clock(first), day: false, at: Math.max(LETTER * 2.5, x(first)) },
        ...hoursUnder({ start, end }, plotW)
            .map(h => ({ t: h.t, says: h.day ? dayName(h.t, now) : clock(h.t), day: h.day, at: x(h.t) }))
            .filter(h => h.at > LEFT + 14 && h.at < LEFT + plotW - 14 && h.at - Math.max(LETTER * 2.5, x(first)) > 46),
    ].map(h => ({ ...h, under: Math.abs(h.at - grip) < HANDLE / 2 + LETTER * 2.5 + 3 }));

    /** The arrow keys, on the handle: a step at a time to even times, further with Shift or the page keys. */
    const onKey = (e: ReactKeyboardEvent) => {
        const step = (span > 12 * 60 * MIN ? 15 : 5) * MIN * (e.shiftKey ? 4 : 1);
        const from = T ?? restAt;
        const to =
            e.key === 'ArrowRight' || e.key === 'ArrowUp' ? Math.floor(from / step + 1) * step
            : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? Math.ceil(from / step - 1) * step
            : e.key === 'PageUp' ? from + 60 * MIN
            : e.key === 'PageDown' ? from - 60 * MIN
            : e.key === 'Home' ? start
            : e.key === 'End' ? end
            : null;
        if (to === null) {
            // Only the first Escape: a second one closes the full screen.
            if (e.key === 'Escape' && T !== null) {
                e.stopPropagation();
                scrub.to(null);
            }
            return;
        }
        e.preventDefault();
        scrub.to(x(Math.min(end, Math.max(start, to))));
    };

    return (
        <div>
            {head && W > 0 && (
                <div ref={setOver}>
                    <ChartHead groups={groups} together={together.map(l => l.kind)} now={now} T={T} felt={feltHere} waiting={waiting} width={W} corner={corner} lit={lit} onLit={setPicked} />
                </div>
            )}
            <div ref={setBox} className="relative cursor-crosshair" style={{ touchAction: 'pan-y', minHeight: H }} {...scrub.handlers}>
                {W > 0 && (
                <svg
                    width={W}
                    height={H}
                    className="block overflow-visible tabular-nums select-none"
                    role="img"
                    aria-label={tr('The session over time; press and slide along it to read any moment')}
                >
                    <defs>
                        <clipPath id={`plot-${plotClip}`}>
                            <rect x={LEFT - 2} y={-50} width={plotW + 2} height={H + 100} />
                        </clipPath>
                    </defs>
                    {/* The ground they stand on, and nothing else: no height here has a number to it. */}
                    <line x1={LEFT} x2={LEFT + plotW} y1={y(0)} y2={y(0)} className="tl-grid" />
                    {/* What's drawn on it, apart from it: the intro fades this
                        away and leaves the ground when it moves to the next night. */}
                    <g className="session-drawing">
                        {hours.map(h => (
                            <text key={h.t} x={h.at} y={BASE + 23} className={`tl-axis ${h.day ? 'tl-day' : ''}`} textAnchor="middle" visibility={h.under ? 'hidden' : undefined}>
                                {h.says}
                            </text>
                        ))}
                        <g clipPath={`url(#plot-${plotClip})`}>
                            {groups.map((ds, k) => (
                                <Part key={ds[0].id} {...part(ds)}>
                                    <StackCurve
                                        ds={ds}
                                        ps={pieces(ds)}
                                        start={start}
                                        end={end}
                                        plotW={plotW}
                                        base={BASE}
                                        top={top}
                                        withShade={withShade}
                                        fillOpacity={isLit(ds) ? 0.18 : cx === null ? 0.1 : 0.07}
                                        delay={k * STAGGER + 60}
                                        height={H}
                                    />
                                </Part>
                            ))}
                            {/* Different drugs of one kind at work together: their sum, dashed,
                                over their own curves. */}
                            {together.map(l => {
                                const ps = pieces(l.ds);
                                if (!ps.length) return null;
                                return (
                                    <Part key={l.kind} lit={lit === l.kind} dim={lit !== null && lit !== l.kind}>
                                        <path d={pathOf(ps)} fill="none" {...loadLine(l.kind)} className="curve-ink chart-appear" style={{ animationDelay: `${landed}ms` }} />
                                    </Part>
                                );
                            })}
                        </g>
                        {groups.map((ds, k) => (
                            <Part key={ds[0].id} {...part(ds)} dots>
                                <StackDots ds={ds} ps={pieces(ds)} start={start} end={end} plotW={plotW} base={BASE} top={top} delay={k * STAGGER} />
                            </Part>
                        ))}
                        {/* Where a curve that went on down after a dose turns up again: right under it, or under the ground where there's no room between the two, clear of the dots and of the handle. */}
                        {turn && groups.filter(ds => ds.includes(turn.dose)).map(ds => {
                            const on = yOnPieces(pieces(ds), x(turn.at));
                            if (on === null) return null;
                            const at = x(turn.at);
                            const low = BASE - on <= 22;
                            const peak = low ? BASE + 7 : on + 6;
                            if (low && Math.abs(at - grip) < HANDLE / 2 + 6) return null;
                            return (
                                <Part key={ds[0].id} {...part(ds)} dots>
                                    <path
                                        d={`M${at - 4.5} ${peak + 4.5} L${at} ${peak} L${at + 4.5} ${peak + 4.5}`}
                                        fill="none"
                                        stroke={turn.dose.color}
                                        strokeWidth={2}
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        className="chart-appear"
                                        style={{ animationDelay: `${landed}ms` }}
                                    />
                                </Part>
                            );
                        })}
                        {/* How it felt, where it was felt: a fine upright with its mark on Shulgin's scale above. */}
                        {felt.map(m => (
                            <g key={m.id} className="chart-appear" style={{ animationDelay: `${landed}ms` }}>
                                <line x1={x(m.time)} x2={x(m.time)} y1={TOP + 12} y2={BASE} stroke="var(--text-muted)" strokeWidth={1} strokeDasharray="1 3" opacity={0.7} />
                                {m.rating && (
                                    <text x={x(m.time)} y={TOP + 8} textAnchor={x(m.time) < 14 ? 'start' : x(m.time) > LEFT + plotW - 14 ? 'end' : 'middle'} className="tl-axis">
                                        {m.rating}
                                    </text>
                                )}
                            </g>
                        ))}
                        {/* Now, down to the handle that says so. It stays, fainter,
                            while another moment is read. */}
                        {showNow && (
                            <g className="chart-appear" style={{ animationDelay: `${landed}ms` }}>
                                <line x1={x(now)} x2={x(now)} y1={TOP} y2={cx === null ? BASE + 8 : BASE} className="tl-now" strokeOpacity={cx === null ? 1 : 0.5} />
                            </g>
                        )}
                    </g>
                    {cx !== null && (
                        <g>
                            <line x1={cx} x2={cx} y1={TOP} y2={BASE + 8} stroke="var(--text)" strokeWidth={1} opacity={0.5} />
                            {reading.map(r =>
                                r.y !== null ? (
                                    <Part key={r.d.id} {...part(r.ds)} dots>
                                        <circle cx={cx} cy={r.y} r={5} fill={r.d.color} stroke="var(--bg)" strokeWidth={2} />
                                    </Part>
                                ) : null,
                            )}
                            {loadReading.map(r => (
                                <circle key={r.kind} cx={cx} cy={r.y!} r={4} fill="var(--bg)" stroke="var(--text)" strokeWidth={1.5} />
                            ))}
                        </g>
                    )}
                </svg>
                )}
                {W > 0 && (
                    <div
                        role="slider"
                        tabIndex={0}
                        aria-label={tr('Moment to read')}
                        aria-valuemin={0}
                        aria-valuemax={Math.round(span / MIN)}
                        aria-valuenow={Math.round(((T ?? restAt) - start) / MIN)}
                        aria-valuetext={[clock(T ?? restAt), ...groups.map(ds => `${ds[0].label ?? ''} ${stackPhaseAt(ds, T ?? justTaken(ds, restAt))}`)].join(tr(', '))}
                        className="chart-handle"
                        data-moving={cx !== null || undefined}
                        data-back={(cx === null && wasRead.current) || undefined}
                        onTransitionEnd={() => {
                            wasRead.current = false;
                        }}
                        style={{ left: grip, top: BASE + 8, minWidth: HANDLE }}
                        onKeyDown={onKey}
                        onBlur={() => scrub.to(null)}
                    >
                        <ChevronLeft size={11} strokeWidth={2.25} />
                        <span>{word}</span>
                        <ChevronRight size={11} strokeWidth={2.25} />
                    </div>
                )}
                {!head && T !== null && W > 0 && (
                    <div
                        className="chart-readout pointer-events-none absolute top-1"
                        style={onRight ? { left: cx! + 10 } : { right: W - cx! + 10 }}
                    >
                        <p className="font-medium tabular-nums text-[var(--text)]"><Roll follow text={clock(T)} />
                        </p>
                        {reading.map(r => (
                            <p key={r.d.id} className="whitespace-nowrap text-[var(--text-muted)]">
                                {r.d.label && (
                                    <span className="font-medium" style={{ color: inkOf(r.d.color) }}>
                                        {r.d.label}{' '}
                                    </span>
                                )}
                                {r.phase}
                            </p>
                        ))}
                        {feltHere && (
                            <p className="max-w-[14rem] text-[var(--text)]">
                                {feltHere.rating && <span className="font-medium tabular-nums">{feltHere.rating} </span>}
                                {feltHere.note}
                            </p>
                        )}
                        {loadReading.map(r => (
                            <p key={r.kind} className="whitespace-nowrap font-medium text-[var(--text)]">
                                <LoadName kind={r.kind} />
                            </p>
                        ))}
                    </div>
                )}
            </div>
            {turn && W > 0 && (
                <div ref={setUnder} className="flow-root">
                    <TurnNote turn={turn} />
                </div>
            )}
        </div>
    );
}

/** The session's chart on its own page: what it says over it, and a way to
 *  see it over the whole screen. Over the screen it fills what room there is,
 *  upright or turned on its side, and closes from its own button, Escape, or
 *  leaving the browser's full screen. */
export function SessionChartLarge({ doses, now, title, children, marks, waiting }: { doses: ChartDose[]; now: number; title: string; children?: ReactNode; marks?: ChartMark[]; waiting?: boolean }) {
    const [full, setFull] = useState(false);
    if (!doses.length) return null;
    return (
        <div>
            <SessionChart
                head
                doses={doses}
                now={now}
                marks={marks}
                waiting={waiting}
                height={largeHeight}
                corner={
                    <button type="button" className="chart-corner-btn tap-target -me-2 shrink-0" onClick={() => setFull(true)}>
                        <Expand size={13} />
                        {tr('Full screen')}
                    </button>
                }
            />
            {children}
            {full && <ChartFullScreen doses={doses} now={now} title={title} marks={marks} waiting={waiting} onClose={() => setFull(false)} />}
        </div>
    );
}

function ChartFullScreen({ doses, now, title, marks, waiting, onClose }: { doses: ChartDose[]; now: number; title: string; marks?: ChartMark[]; waiting?: boolean; onClose: () => void }) {
    const [root, setRoot] = useState<HTMLDivElement | null>(null);
    const [area, setArea] = useState<HTMLDivElement | null>(null);
    const { height } = useElementSize(area);
    useEffect(() => {
        if (!root) return;
        const was = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', key);
        // The browser's own full screen where there is one (not on an iPhone):
        // without its bars, and leaving it closes this too.
        let entered = false;
        const left = () => {
            if (entered && !document.fullscreenElement) onClose();
        };
        document.addEventListener('fullscreenchange', left);
        root.requestFullscreen?.()
            .then(() => (entered = true))
            .catch(() => {});
        root.focus();
        return () => {
            document.body.style.overflow = was;
            window.removeEventListener('keydown', key);
            document.removeEventListener('fullscreenchange', left);
            if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        };
    }, [root]); // eslint-disable-line react-hooks/exhaustive-deps
    return createPortal(
        <div
            ref={setRoot}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="fixed inset-0 z-50 flex h-[100dvh] w-full flex-col bg-[var(--bg)] text-[var(--text)] outline-none"
            style={{ padding: 'max(env(safe-area-inset-top), 12px) max(env(safe-area-inset-right), 16px) max(env(safe-area-inset-bottom), 12px) max(env(safe-area-inset-left), 16px)' }}
        >
            <div className="flex items-center justify-between gap-3 pb-2">
                <p className="min-w-0 truncate font-medium">{title}</p>
                <button type="button" className={`${headerAction} tap-target -me-2.5`} onClick={onClose}>
                    <Close size={16} />
                    {tr('Close')}
                </button>
            </div>
            <div ref={setArea} className="min-h-0 flex-1">
                {height > 0 && <SessionChart head doses={doses} now={now} marks={marks} waiting={waiting} fill={height} />}
            </div>
        </div>,
        document.body,
    );
}
