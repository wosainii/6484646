import { DoseCurve } from './DoseCurve';
import { Roll } from './RollText';
import { doseNote, type ChartDose } from './SessionChart';

/* What a dose's row says, in two lines: what it was and how much, and under
   that when, how, and where this dose is on its own course, with its small
   curve under the amount. The log's rows open to be edited (pages/
   Journal.tsx); for whoever watches over the night (pages/Watch.tsx) they
   lead to the substance. */

const muted = 'text-[var(--text-muted)]';
const on = 'text-[var(--text)]';

export function DoseFace({
    name,
    when,
    route,
    note,
    amount,
    known = true,
    dose,
    color,
    now,
    inProduct = false,
}: {
    name: string;
    when: string;
    route: string;
    note?: string;
    amount: string;
    /** Whether the amount was written down. */
    known?: boolean;
    /** This dose by itself, with how long it lasts: what its small curve is drawn from. */
    dose?: ChartDose;
    color: string;
    /** Now, in a session still going: where this dose is on its course is said and marked. */
    now?: number;
    /** One ingredient of a product: the product's header says how, when and what. */
    inProduct?: boolean;
}) {
    // Of this dose alone: an earlier one wears off while a later one of the same thing is at its peak.
    const status = dose && now != null ? doseNote(dose, now) : undefined;
    return (
        <>
            <span className={`flex-1 min-w-0 ${inProduct ? 'ps-3' : ''}`}>
                <span className={`block text-sm ${inProduct ? '' : 'font-medium'} ${on} [overflow-wrap:anywhere]`}>{name}</span>
                {(!inProduct || status) && (
                    <span className={`mt-1 flex flex-wrap items-baseline gap-x-2.5 text-xs tabular-nums ${muted}`}>
                        {!inProduct && (
                            <>
                                <span>{when}</span>
                                <span>{route}</span>
                            </>
                        )}
                        {status && (
                            <span className={status.over ? '' : on}>
                                <Roll text={status.note} />
                            </span>
                        )}
                        {!inProduct && note && <span className="truncate max-w-[14rem]">{note}</span>}
                    </span>
                )}
            </span>
            <span className="shrink-0 text-end">
                <span className={`block text-sm tabular-nums ${known ? `${on} font-medium` : muted}`}>{amount}</span>
                {/* Its own curve, in its substance's colour, and where it is on it. */}
                <DoseCurve dose={dose} color={color} now={now} className="ms-auto mt-1" />
            </span>
        </>
    );
}
