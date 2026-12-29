import { useSyncExternalStore } from 'react';
import { pref, setPref, setPrefs, subscribePrefs } from './prefs';

/* The site's Christmas clothes: the cats' hats and the few pixel things laid
   over the pages. They come out by themselves from 1 December to 6 January
   (Twelfth Night, when the decorations come down) and go away again without
   anyone having to remember them. Someone who would rather not see them turns
   them off in Settings; that choice only lasts the season, so next December
   they come back once.

   Under that switch each piece can be chosen on its own: which hat the cats
   wear (or none), the lights, the snow, the tree. Those choices are kept from year to
   year, since a hat someone picked is still the hat they want next time. All
   of it is kept with the other settings (lib/prefs.ts). */

export type HatStyle = 'small' | 'slouch' | 'holly';

export interface ChristmasParts {
    hat: HatStyle | 'none';
    lights: boolean;
    snow: boolean;
    tree: boolean;
}

/** 1 December to 6 January, by the device's own calendar. */
export function isChristmasSeason(d: Date = new Date()): boolean {
    const m = d.getMonth();
    return m === 11 || (m === 0 && d.getDate() <= 6);
}

/** The season a date belongs to, named by the December it starts in. */
const seasonOf = (d: Date) => (d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear());

// Kept as the season it was turned off in, so the choice lapses.
const snapshot = () => isChristmasSeason() && pref('christmas.off') !== seasonOf(new Date());

// The same object until one of them changes, as useSyncExternalStore needs.
let parts: ChristmasParts | null = null;
function readParts(): ChristmasParts {
    const now: ChristmasParts = { hat: pref('christmas.hat'), lights: pref('christmas.lights'), snow: pref('christmas.snow'), tree: pref('christmas.tree') };
    if (!parts || parts.hat !== now.hat || parts.lights !== now.lights || parts.snow !== now.snow || parts.tree !== now.tree) parts = now;
    return parts;
}

export const setChristmasParts = (change: Partial<ChristmasParts>) =>
    setPrefs({ 'christmas.hat': change.hat, 'christmas.lights': change.lights, 'christmas.snow': change.snow, 'christmas.tree': change.tree });

export const setChristmas = (on: boolean) => setPref('christmas.off', on ? 0 : seasonOf(new Date()));

/**
 * Whether the Christmas things are showing, whether it is the season at all,
 * and which pieces are chosen. `hat`, `lights` and `snow` are what to draw
 * now: each is off whenever the whole is.
 */
export function useChristmas(): {
    on: boolean;
    season: boolean;
    set: (on: boolean) => void;
    parts: ChristmasParts;
    setParts: (change: Partial<ChristmasParts>) => void;
    hat: HatStyle | null;
    lights: boolean;
    snow: boolean;
    tree: boolean;
} {
    const on = useSyncExternalStore(subscribePrefs, snapshot, () => false);
    const parts = useSyncExternalStore(subscribePrefs, readParts);
    return {
        on,
        season: isChristmasSeason(),
        set: setChristmas,
        parts,
        setParts: setChristmasParts,
        hat: on && parts.hat !== 'none' ? parts.hat : null,
        lights: on && parts.lights,
        snow: on && parts.snow,
        tree: on && parts.tree,
    };
}
