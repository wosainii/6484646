import { RollText } from './RollText';
import React from 'react';
import { useElementSize } from '../hooks/useElementSize';

interface LevelRailProps {
    /** Null where nothing is read on it yet (the log form, before an amount):
     *  the scale stands at rest, with no mark, every tick in its full colour
     *  and the zones' names over them. */
    value: number | null;
    /** The reference band, in the reading's own unit. Same band the chart shades. */
    band: { low: number; high: number };
    /** Ends of the scale. Spaced logarithmically, so both must be above zero. */
    domain: [number, number];
    /** Status text flown from the top of the current tick. */
    label?: string;
    /** Text colour class for the current tick and its label, from currentStatus. */
    tone?: string;
    /** What to write under the band's two ends, when not the band's own values
     *  (the intro draws each substance's scale on one shared rail). */
    marks?: [React.ReactNode, React.ReactNode];
    /** Runs of ticks in colours of their own, each from a value up to the
     *  next one's (the dose ruler's levels). Without it, only the band is
     *  tinted. A name is only written on a scale at rest. */
    zones?: { from: number; color: string; name?: string }[];
    /** Written after the band's upper end, where nothing else says what the
     *  scale is in. */
    unit?: string;
    /** From this value on the scale is drawn broken: no level is charted there. */
    breakFrom?: number;
    /** Evenly spaced, from a domain that may start at zero (a percentage). */
    linear?: boolean;
}

/* The broken stretch, tick by tick: how tall, how far off the baseline, how
   far sideways, or missing (0). Written out, not random, so it is the same
   scale on every visit; square-ended, like pixels knocked out of line. */
const SHARDS: [h: number, up: number, dx: number][] = [
    [9, 0, 0],
    [5, 7, 1],
    [13, -3, 0],
    [0, 0, 0],
    [4, 11, -1],
    [11, 2, 1],
    [6, -4, 0],
    [15, 4, 0],
    [3, 1, 2],
    [0, 0, 0],
    [8, 9, -1],
    [12, -2, 0],
    [4, 5, 1],
    [10, 0, -1],
];

// Roughly one tick per this many pixels, so the scale keeps the same grain on
// a phone and across a wide desktop column.
const TICK_PITCH = 7;
// Delay between neighbouring ticks as the scale rises in, left to right — the
// same direction the chart below draws its line on.
const WAVE_MS = 7;

/** Where names stand on a line `room` px long, as their left edges: each is
 *  centred on its own `mid`, and where two would touch, or one run off an end,
 *  they're moved no further than that takes. Null for one there's no room for
 *  at all: the first gives way. */
export function apart(names: { mid: number; width: number }[], room: number, gap = 6): (number | null)[] {
    let first = 0;
    let all = names.reduce((w, n) => w + n.width + gap, -gap);
    while (all > room && first < names.length) all -= names[first++].width + gap;
    // Names that would touch stand as one block, on the whole as near as they
    // can be to where each of them wants to be.
    const blocks: { widths: number[]; width: number; want: number }[] = [];
    const left = (b: (typeof blocks)[number]) => Math.max(0, Math.min(room - b.width, b.want));
    for (const n of names.slice(first)) {
        let b = { widths: [n.width], width: n.width, want: n.mid - n.width / 2 };
        for (let p = blocks.at(-1); p && left(p) + p.width + gap > left(b); p = blocks.at(-1)) {
            blocks.pop();
            const [k, m] = [p.widths.length, b.widths.length];
            b = { widths: [...p.widths, ...b.widths], width: p.width + gap + b.width, want: (k * p.want + m * (b.want - p.width - gap)) / (k + m) };
        }
        blocks.push(b);
    }
    const out: (number | null)[] = names.map(() => null);
    let i = first;
    for (const b of blocks) {
        let x = left(b);
        for (const w of b.widths) {
            out[i++] = x;
            x += w + gap;
        }
    }
    return out;
}

/* The zones' names, each over the middle of its own ticks and in their colour,
   which is what ties it to them. How wide a name is in the reader's own type is
   only known once it's set, so they're put in place then, before the paint. */
const ZoneNames: React.FC<{ names: { name: string; color: string; mid: number; wait: number }[]; width: number }> = ({ names, width }) => {
    const line = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => {
        const each = [...line.current!.children] as HTMLElement[];
        apart(names.map((n, i) => ({ mid: n.mid, width: each[i].offsetWidth })), width).forEach((x, i) => {
            each[i].style.left = `${x ?? 0}px`;
            each[i].style.visibility = x === null ? 'hidden' : '';
        });
    });
    return (
        <div ref={line} className="absolute inset-x-0 top-0 text-xs font-medium leading-none">
            {names.map(n => (
                <span key={n.name} className="rail-label absolute whitespace-nowrap" style={{ color: n.color, animationDelay: `${n.wait}ms` }}>
                    {n.name}
                </span>
            ))}
        </div>
    );
};

// "You are here" on a fine tick scale, read like an instrument rather than a
// progress bar: the target band is the run of ticks tinted terracotta, the
// ticks up to the current reading are inked in, and the reading itself is the
// one tall tick in the status colour with the status flown from its top. The
// status used to sit on its own in the header's corner, disconnected from the
// number it described and hidden on phones.
//
// Log-spaced because hormone levels are read in ratios: 50 → 100 is as big a
// move as 400 → 800, and a linear scale let a single high reading squash the
// whole target band against the left edge.
// The ticks rise once per visit to the app, like the chart under them, not
// every time the Overview is come back to.
let entrancePlayed = false;

const LevelRail: React.FC<LevelRailProps> = ({ value, band, domain, label, tone = '', marks, zones, unit, breakFrom, linear }) => {
    const rest = value === null;
    // Still from the start where the entrance has been seen, and still once
    // it is over: a tick that then changes what it is (a shard that stops
    // twitching as the amount leaves the broken stretch) must not rise in
    // again, gone for the wave's delay first.
    const [still, setStill] = React.useState(() => entrancePlayed);
    React.useEffect(() => {
        entrancePlayed = true;
        if (still) return;
        const t = window.setTimeout(() => setStill(true), 1400);
        return () => window.clearTimeout(t);
    }, [still]);
    const [row, setRow] = React.useState<HTMLDivElement | null>(null);
    const { width } = useElementSize(row);
    const count = width ? Math.min(96, Math.max(24, Math.round(width / TICK_PITCH))) : 48;
    const last = count - 1;

    const [lo, hi] = linear ? domain : [Math.log10(domain[0]), Math.log10(domain[1])];
    const at = (v: number) => Math.min(1, Math.max(0, ((linear ? v : Math.log10(Math.max(v, domain[0]))) - lo) / (hi - lo)));
    // Where the reading is, between ticks as much as on them: the marker and
    // its label glide with the value rather than hopping tick to tick.
    const pos = rest ? -1 : at(value) * last;
    const cur = Math.round(pos);
    const bandL = Math.ceil(at(band.low) * last);
    const bandR = Math.floor(at(band.high) * last);

    // The first tick of the broken stretch, and each tick's zone colour.
    const breakAt = breakFrom != null ? Math.ceil(at(breakFrom) * last) : Infinity;
    // The amount is in the broken stretch: its shards won't keep still.
    const live = breakFrom != null && !rest && value >= breakFrom;
    // The entrance is over the moment the shards are set twitching, or an
    // amount comes to a scale at rest: its mark is under the finger at once,
    // not when the wave has got that far.
    const [rested] = React.useState(rest);
    const over = live || (rested && !rest);
    React.useLayoutEffect(() => {
        if (over) setStill(true);
    }, [over]);
    const zoneStarts = zones?.map(z => Math.ceil(at(z.from) * last));
    const zoneOf = (i: number) => {
        if (!zones || !zoneStarts) return null;
        let z: { color: string } | null = null;
        for (let n = 0; n < zones.length; n++) if (i >= zoneStarts[n]) z = zones[n];
        return z;
    };

    // Centre of tick i. Each tick sits in a 2px slot spread edge to edge.
    const x = (i: number) => `calc(1px + ${(i / last).toFixed(4)} * (100% - 2px))`;

    // At rest, the zones that say their name, where they have a tick to show.
    const names = (rest && width && zones ? zones : []).flatMap((z, n) => {
        const from = zoneStarts![n];
        const to = (zoneStarts![n + 1] ?? count) - 1;
        return z.name && to >= from ? [{ name: z.name, color: z.color, mid: 1 + ((from + to) / 2 / last) * (width - 2), wait: from * WAVE_MS + 120 }] : [];
    });

    return (
        // A scale reads left to right whatever the page direction.
        <div
            dir="ltr"
            className={`relative select-none pt-5 pb-[18px] ${still ? 'rail-still' : ''}`}
            aria-hidden="true"
        >
            {names.length > 0 && <ZoneNames names={names} width={width} />}
            {/* The label's own anchor slides from its left edge to its right edge
                along the scale, so it always sits over the current tick and never
                runs off either end. It moves with the tick, frame for frame
                (.rail-flag), and lands once the wave has reached its tick. */}
            {label && !rest && (
                <span
                    className={`rail-label rail-flag absolute top-0 whitespace-nowrap text-xs font-semibold leading-none ${tone}`}
                    style={{
                        left: x(pos),
                        transform: `translateX(-${((pos / last) * 100).toFixed(2)}%)`,
                        animationDelay: `${cur * WAVE_MS + 180}ms`,
                    }}
                >
                    <RollText text={label} />
                </span>
            )}

            <div ref={setRow} className="flex h-[18px] items-end justify-between">
                {Array.from({ length: count }, (_, i) => {
                    const reached = rest || i <= pos;
                    const zone = zoneOf(i);
                    if (i >= breakAt) {
                        // Two shards to a slot, the second between this tick and
                        // the next: broken, but as close-set as the ticks before it.
                        const k = i - breakAt;
                        const pair = [SHARDS[k % SHARDS.length], SHARDS[(k * 3 + 5) % SHARDS.length]];
                        return (
                            <span key={i} className="relative flex w-0.5 justify-center">
                                {pair.map(([h, up, dx], n) =>
                                    h > 0 && (n === 1 || i !== cur) ? (
                                        <span
                                            key={n}
                                            className={`rail-shard w-0.5 shrink-0 ${live ? 'rail-shard-live' : ''} ${n === 1 ? 'absolute bottom-0' : ''}`}
                                            style={{
                                                height: n === 1 ? Math.max(3, h - 3) : h,
                                                left: n === 1 ? 'calc(50% + 2.5px)' : undefined,
                                                translate: `${dx}px ${-up}px`,
                                                backgroundColor: zone?.color ?? 'currentColor',
                                                opacity: reached ? 1 : 0.55,
                                                animationDelay: live ? `${-((k * 7 + n * 4) % 11) * 110}ms` : undefined,
                                            }}
                                        />
                                    ) : null,
                                )}
                            </span>
                        );
                    }
                    if (zone && i !== cur) {
                        return (
                            <span key={i} className="flex w-0.5 justify-center">
                                <span
                                    className={`rail-tick rounded-full w-[1.5px] ${i >= bandL && i <= bandR ? 'h-[11px]' : 'h-2'}`}
                                    style={{ animationDelay: `${i * WAVE_MS}ms`, backgroundColor: zone.color, opacity: reached ? 1 : 0.4 }}
                                />
                            </span>
                        );
                    }
                    // Where the scale has levels, the ticks before the first of
                    // them stay faint, reached or not: the first level's own run
                    // may be grey (the dose ruler's Threshold), and has to begin
                    // somewhere the eye can find. At rest its name says where it
                    // is, and nothing on the scale is faint.
                    const look =
                        i === cur
                            ? 'h-2 w-[1.5px] bg-transparent'
                            : i >= bandL && i <= bandR
                              ? `h-[11px] w-[1.5px] ${reached ? 'bg-[var(--accent-ink)]' : 'bg-[var(--accent-ink)]/40'}`
                              : `h-2 w-[1.5px] ${rest ? 'bg-[var(--border-strong)]' : reached && !zones?.length ? 'bg-[var(--text-muted)]' : 'bg-[var(--border)]'}`;
                    return (
                        <span key={i} className="flex w-0.5 justify-center">
                            <span
                                className={`rail-tick rounded-full ${look}`}
                                style={{ animationDelay: `${i * WAVE_MS}ms` }}
                            />
                        </span>
                    );
                })}
            </div>

            {/* The reading: one tall tick in the status colour, wherever the value is. */}
            {!rest && (
                <span
                    className={`rail-tick pointer-events-none absolute bottom-[18px] w-[3px] -translate-x-1/2 bg-current ${live ? 'h-[24px]' : 'h-[18px] rounded-full'} ${tone}`}
                    style={{ left: x(pos), animationDelay: `${cur * WAVE_MS}ms` }}
                />
            )}

            {(
                // A band of one amount (a 4 mg spray) is marked once.
                (band.low === band.high && !marks
                    ? [[bandL, band.low]]
                    : [
                          [bandL, marks ? marks[0] : band.low],
                          [bandR, marks ? marks[1] : band.high],
                      ]) as [number, React.ReactNode][]
            ).map(([i, v], n, all) => (
                <span
                    key={n}
                    // Two ends too near for both numbers to sit centred: each
                    // stands to its own side of its tick.
                    className={`rail-label absolute bottom-0 ${all.length > 1 && bandR - bandL < 7 ? (n === 0 ? '-translate-x-full pe-0.5' : 'ps-0.5') : '-translate-x-1/2'} text-xs font-medium leading-none tabular-nums text-[var(--text-muted)]`}
                    style={{ left: x(i), animationDelay: `${i * WAVE_MS + 120}ms` }}
                >
                    {v}
                    {/* Hung from the number, which stays centred on its own tick. */}
                    {unit && n === all.length - 1 && <span className="absolute left-full whitespace-nowrap ps-1">{unit}</span>}
                </span>
            ))}
        </div>
    );
};

export default LevelRail;
