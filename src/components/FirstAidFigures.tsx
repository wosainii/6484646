/* The first-aid drawings (pages/Emergency.tsx): someone rolled onto their
   side, a step at a time, and someone pressing on their chest. In the hand
   of the site's other drawings (Doodle.tsx): one clay line and a flat wash.
   What the step moves is a shade deeper, so it's seen before it's read.

   Each is worked out from a little skeleton in space, so the seven steps are
   one body in one place, seen from where whoever helps is kneeling: x runs
   along it from the head, y away from the helper, z up, in centimetres,
   about. The poses are the ones the words beside them say (St John
   Ambulance's recovery position and CPR), and change only with them. */

import type { ReactNode } from 'react';

type Space = [x: number, y: number, z: number];
type Flat = [x: number, y: number];
type Joint = 'head' | 'neck' | 'shN' | 'shF' | 'hipN' | 'hipF' | 'elN' | 'haN' | 'elF' | 'haF' | 'knN' | 'anN' | 'toN' | 'knF' | 'anF' | 'toF';
type Pose = Record<Joint, Space>;
type Part = 'armN' | 'armF' | 'legN' | 'legF' | 'body' | 'head';

/** Near (N) is the side the helper kneels on, far (F) the other. */
const onBack: Pose = {
    head: [10, 0, 11], neck: [25, 0, 9],
    shN: [33, -15, 9], shF: [33, 15, 9], hipN: [86, -10, 9], hipF: [86, 10, 9],
    elN: [60, -25, 7], haN: [85, -26, 6], elF: [60, 25, 7], haF: [85, 26, 6],
    knN: [127, -11, 8], anN: [164, -12, 7], toN: [169, -14, 18],
    knF: [127, 11, 8], anF: [164, 12, 7], toF: [169, 14, 18],
};
const armOut: Pose = { ...onBack, elN: [33, -45, 5], haN: [7, -47, 5] };
const handToCheek: Pose = { ...armOut, elF: [60, 3, 25], haF: [20, -14, 15] };
const kneeUp: Pose = { ...handToCheek, knF: [110, 12, 44], anF: [128, 13, 6], toF: [143, 12, 5] };
const rolled: Pose = {
    head: [10, -5, 17], neck: [25, -2, 18],
    shN: [34, -3, 8], shF: [34, 2, 32], hipN: [87, -1, 9], hipF: [87, 1, 28],
    elN: [33, -36, 5], haN: [7, -39, 5], elF: [47, -24, 22], haF: [21, -17, 8],
    knN: [128, 3, 8], anN: [165, 8, 7], toN: [174, -2, 7],
    knF: [92, -40, 13], anF: [131, -42, 7], toF: [136, -54, 6],
};
const headBack: Pose = { ...rolled, head: [6, 1, 18], neck: [24, 1, 19] };

/** Closed eyes and a mouth, from the middle of the head: looking up, at the helper, and with the chin lifted. */
const FACE = {
    up: 'M-4.6 -5.2q1.6 1.2 3 .2M3.4 -6.4q1.1 .5 1.9 -.2',
    near: 'M-3.2 2.6q-1.3 1.6 .2 3.1M-6.6 -2.4q-1.5 1.4 -.2 3M3.6 -.6q-1 1.2 -.2 2.5',
    lifted: 'M-6.4 1.4q-1.3 1.6 .2 3.1M-8.6 -3.2q-1.5 1.2 -.4 2.7M.4 -1.4q-1 1.2 -.2 2.5',
    helper: 'M-4.6 1.4q1.4 1.4 2.8 0M2 1.4q1.4 1.4 2.8 0M-1.6 6q1.6 .8 3.2 0',
};

/** What's drawn first is behind. */
const FLAT: Part[] = ['armF', 'legF', 'legN', 'body', 'head', 'armN'];
const CROSSED: Part[] = ['legF', 'legN', 'body', 'head', 'armF', 'armN'];
const SIDE: Part[] = ['legN', 'body', 'head', 'legF', 'armF', 'armN'];

/** `top` is how high the drawing reaches: what's over it isn't kept as room. */
const STEPS: { pose: Pose; moved: Part[]; order: Part[]; face: string; top: number; more?: string }[] = [
    { pose: onBack, moved: ['legN', 'legF'], order: FLAT, face: FACE.up, top: -36 },
    { pose: armOut, moved: ['armN'], order: FLAT, face: FACE.up, top: -36 },
    { pose: handToCheek, moved: ['armF'], order: CROSSED, face: FACE.up, top: -38 },
    { pose: kneeUp, moved: ['legF'], order: CROSSED, face: FACE.up, top: -60 },
    { pose: rolled, moved: ['body', 'legF', 'legN'], order: SIDE, face: FACE.near, top: -44 },
    // The way the head goes.
    { pose: headBack, moved: ['head'], order: SIDE, face: FACE.lifted, top: -44, more: 'M-12.5 -11.5A20 20 0 0 1 2.5 -38.5M-4.5 -41.5L3.5 -38.8L-1.5 -32.1' },
    // Breath.
    { pose: headBack, moved: ['body'], order: SIDE, face: FACE.lifted, top: -62, more: 'M50 -48q10 -5 20 -1M46 -57q14 -7 28 -1' },
];
const LEFT = -25;
const WIDE = 215;
const FOOT = 34;

const flat = ([x, y, z]: Space): Flat => [x + 0.46 * y, -(z + 0.52 * y)];
const n = (v: number) => Number(v.toFixed(1));
const at = (p: Flat) => `${n(p[0])} ${n(p[1])}`;
const between = (a: Flat, b: Flat, k: number): Flat => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const apart = (a: Flat, b: Flat) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** A line through the joints, each bent rather than broken. */
function limb(...pts: Flat[]) {
    let d = `M${at(pts[0])}`;
    for (let i = 1; i < pts.length - 1; i++) {
        const [a, j, b] = [pts[i - 1], pts[i], pts[i + 1]];
        d += `L${at(between(j, a, Math.min(0.5, 7 / apart(j, a))))}Q${at(j)} ${at(between(j, b, Math.min(0.5, 7 / apart(j, b))))}`;
    }
    return `${d}L${at(pts[pts.length - 1])}`;
}

/** Shoulders to hips, drawn in a little at the waist by `dip`. */
function trunk(shN: Flat, shF: Flat, hipF: Flat, hipN: Flat, dip = 0.2) {
    const waist = (a: Flat, b: Flat, c: Flat, d: Flat) => at(between(between(a, b, 0.55), between(c, d, 0.55), dip));
    return `M${at(shN)}Q${waist(shN, hipN, shF, hipF)} ${at(hipN)}L${at(hipF)}Q${waist(shF, hipF, shN, hipN)} ${at(shF)}Z`;
}

const PEN = 2.4;
const INK = 'var(--illustration-line)';
const WASH = 'var(--illustration-wash)';
const MOVED = 'var(--figure-moved)';

/** A part of a body: its outline, and its wash within. */
function Tube({ d, w, fill, solid }: { d: string; w: number; fill: string; solid?: boolean }) {
    return (
        <>
            <path d={d} stroke={INK} strokeWidth={w + 2 * PEN} fill={solid ? INK : 'none'} />
            <path d={d} stroke={fill} strokeWidth={w} fill={solid ? fill : 'none'} />
        </>
    );
}

function Head({ head, neck, face, fill }: { head: Flat; neck: Flat; face: string; fill: string }) {
    return (
        <>
            <Tube d={`M${at(neck)}L${at(between(neck, head, 0.5))}`} w={8} fill={fill} />
            <circle cx={n(head[0])} cy={n(head[1])} r={12} fill={fill} stroke={INK} strokeWidth={PEN} />
            <path transform={`translate(${at(head)})`} d={face} stroke={INK} strokeWidth={PEN * 0.75} />
        </>
    );
}

function Body({ pose, order, moved, face }: { pose: Pose; order: Part[]; moved: Part[]; face: string }) {
    const p = Object.fromEntries(Object.entries(pose).map(([k, v]) => [k, flat(v)])) as Record<Joint, Flat>;
    return (
        <>
            {order.map(part => {
                const fill = moved.includes(part) ? MOVED : WASH;
                switch (part) {
                    case 'armN':
                        return <Tube key={part} d={limb(p.shN, p.elN, p.haN)} w={8} fill={fill} />;
                    case 'armF':
                        return <Tube key={part} d={limb(p.shF, p.elF, p.haF)} w={8} fill={fill} />;
                    case 'legN':
                        return <Tube key={part} d={limb(p.hipN, p.knN, p.anN, p.toN)} w={11} fill={fill} />;
                    case 'legF':
                        return <Tube key={part} d={limb(p.hipF, p.knF, p.anF, p.toF)} w={11} fill={fill} />;
                    case 'body':
                        return <Tube key={part} d={trunk(p.shN, p.shF, p.hipF, p.hipN)} w={13} fill={fill} solid />;
                    default:
                        return <Head key={part} head={p.head} neck={p.neck} face={face} fill={fill} />;
                }
            })}
        </>
    );
}

function Frame({ top, className, children }: { top: number; className?: string; children: ReactNode }) {
    return (
        <svg viewBox={`${LEFT} ${top} ${WIDE} ${FOOT - top}`} className={`first-aid-figure ${className ?? ''}`} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            {children}
        </svg>
    );
}

/** A step of the recovery position, from 0 to 6. The words beside it say the same. */
export function RollFigure({ step, className }: { step: number; className?: string }) {
    const s = STEPS[step];
    if (!s) return null;
    return (
        <Frame top={s.top} className={className}>
            <Body pose={s.pose} order={s.order} moved={s.moved} face={s.face} />
            {s.more && <path d={s.more} stroke={INK} strokeWidth={PEN} />}
        </Frame>
    );
}

/* Whoever presses, kneeling at the far side so that nothing is behind them:
   shoulders over their hands, arms straight. */
const HELPER = {
    shL: flat([26, 22, 64]), shR: flat([54, 22, 64]), hiL: flat([33, 36, 34]), hiR: flat([49, 36, 34]),
    knL: flat([28, 28, 6]), knR: flat([54, 28, 6]), neck: flat([40, 20, 70]), head: flat([40, 13, 87]), hand: flat([50, 0, 21]),
};

/** Someone pressing on a chest. With a `beat` counted up, they press once each time it goes up. */
export function PressFigure({ beat = 0, className }: { beat?: number; className?: string }) {
    const h = HELPER;
    const press = beat ? 'press-beat' : undefined;
    return (
        <Frame top={-116} className={className}>
            <Tube d={limb(h.hiL, h.knL)} w={11} fill={WASH} />
            <Tube d={limb(h.hiR, h.knR)} w={11} fill={WASH} />
            <g key={`a${beat}`} className={press}>
                <Tube d={trunk(h.shL, h.shR, h.hiR, h.hiL, 0)} w={11} fill={WASH} solid />
                <Head head={h.head} neck={h.neck} face={FACE.helper} fill={WASH} />
            </g>
            <Body pose={onBack} order={FLAT} moved={[]} face={FACE.up} />
            <g key={`b${beat}`} className={press}>
                <Tube d={limb(h.shL, h.hand)} w={8} fill={MOVED} />
                <Tube d={limb(h.shR, h.hand)} w={8} fill={MOVED} />
                <ellipse cx={n(h.hand[0])} cy={n(h.hand[1] + 2)} rx={8} ry={5.5} fill={MOVED} stroke={INK} strokeWidth={PEN} />
            </g>
        </Frame>
    );
}
