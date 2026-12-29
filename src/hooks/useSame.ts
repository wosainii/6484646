import { useRef } from 'react';

/* A page hands its parts new lists each time it's drawn, mostly with nothing
   new in them. By these a part has the same one as long as it says the same,
   and with it whatever was worked out from it. */

export interface Kept<T> {
    it: T;
    says: string;
}

/** What was kept, if `next` says the same as it. */
export function keep<T>(kept: Kept<T> | undefined, next: T): Kept<T> {
    if (kept?.it === next) return kept;
    const says = JSON.stringify(next);
    return kept?.says === says ? kept : { it: next, says };
}

/** The same thing until what it says changes. */
export function useSame<T>(next: T): T {
    const kept = useRef<Kept<T>>();
    kept.current = keep(kept.current, next);
    return kept.current.it;
}

/** The same for each of a list, by its id, whatever comes or goes beside it. */
export function useSameEach<T extends { id: string }>(next: readonly T[]): ReadonlyMap<string, T> {
    const kept = useRef<ReadonlyMap<string, Kept<T>>>(new Map());
    kept.current = new Map(next.map(it => [it.id, keep(kept.current.get(it.id), it)]));
    return new Map([...kept.current].map(([id, { it }]) => [id, it]));
}
