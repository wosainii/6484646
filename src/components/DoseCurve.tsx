import { curvePieces } from '../lib/curve';
import { yOnPieces, type Piece } from './scrub';
import type { ChartDose } from './SessionChart';

/* One dose's own curve, small, under its amount in a session's log: the
   same shape the chart draws it with, but by itself, and always as wide
   and as tall, so what it says is one thing: how far along this dose is. The
   whole of it is drawn, in one colour, and the dot on it is now. Three doses
   of one thing are one curve on the chart; here the first is nearly down
   while the last is still at its height.

   Once it's over there's no dot, as on a night that's long done. With
   nothing to say how long it lasts it's a dot on the ground, as on the
   chart. */

const W = 34;
const H = 20;
const EDGE = 3;
const MIN = 60_000;

const pathOf = (ps: Piece[]) =>
    ps
        .map((p, k) => {
            const pts = 'line' in p ? p.line : p.cubic;
            return `${k ? '' : `M${pts[0].join(' ')} `}${'line' in p ? 'L' : 'C'}${pts.slice(1).map(q => q.join(' ')).join(' ')}`;
        })
        .join(' ');

export function DoseCurve({ dose, color, now, className = '' }: { dose?: ChartDose; color: string; now?: number; className?: string }) {
    const course = dose?.course;
    const line = { fill: 'none', stroke: color, strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
    const ground = H - EDGE;
    let drawn;
    if (!dose || !course) {
        drawn = (
            <>
                <line x1={EDGE} x2={W - EDGE} y1={ground} y2={ground} stroke="var(--border)" strokeWidth={1.5} strokeLinecap="round" />
                <circle cx={EDGE} cy={ground} r={2.5} fill={color} />
            </>
        );
    } else {
        const x = (t: number) => EDGE + ((t - dose.time) / (course.over * MIN)) * (W - 2 * EDGE);
        const pieces = curvePieces({ ...dose, strength: 2 }, x, l => ground - l * (ground - EDGE));
        const over = now != null && now >= dose.time + (course.latest ?? course.over) * MIN;
        // Down, but not over yet by the longest it can last: the dot waits where it landed.
        const at = now == null || over ? null : Math.min(W - EDGE, Math.max(EDGE, x(now)));
        drawn = (
            <>
                <path d={pathOf(pieces)} {...line} />
                {at !== null && <circle cx={at} cy={yOnPieces(pieces, at) ?? ground} r={3} fill={color} />}
            </>
        );
    }
    return (
        <svg width={W} height={H} className={`shrink-0 overflow-visible ${className}`} aria-hidden="true">
            {drawn}
        </svg>
    );
}
