/* The wait for the next check-in, for whoever watches over someone's night
   (pages/Watch.tsx), as one line: the last check-in at its left end, and at
   its right when the next is due. What has gone by of it is a hairline and
   what's left is drawn whole, so it burns down like a fuse, and a check-in
   that comes in fills it again. What's left as it was last heard, from a
   device that has gone quiet since, is only in dashes. Once the time has
   passed with no check-in, the whole of it is red.

   Its two ends say what they are, and the words over it how things stand:
   nothing here rests on the line, or on its colour, alone. */

export interface WaitEnd {
    time: string;
    /** What happened then, or should. */
    label: string;
    /** How long ago, or how long still. */
    span: string;
}

export function WaitLine({ left, state, from, to }: { left: number; state: 'on' | 'quiet' | 'missed'; from: WaitEnd; to: WaitEnd }) {
    const end = (e: WaitEnd, last: boolean) => (
        <div className={last ? 'text-end' : 'text-start'}>
            <p className="text-xl font-semibold leading-7 tabular-nums">{e.time}</p>
            <p className="text-[var(--text-muted)]">{e.label}</p>
            <p className={`tabular-nums ${last && state === 'missed' ? 'font-semibold text-[var(--danger)]' : last ? '' : 'text-[var(--text-muted)]'}`}>{e.span}</p>
        </div>
    );
    return (
        <div>
            <div className="wait-line" data-state={state} aria-hidden="true">
                <span style={{ width: state === 'missed' ? '100%' : `${Math.min(100, Math.max(0, left * 100))}%` }} />
            </div>
            <div className="mt-3 flex justify-between gap-6 text-[0.8125rem] leading-5">
                {end(from, false)}
                {end(to, true)}
            </div>
        </div>
    );
}
