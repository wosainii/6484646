import { useSyncExternalStore } from 'react';
import type { PicturePart, PictureTheme } from '../components/PictureExport';
import type { CatStyle } from '../contexts/PixelCatContext';
import type { Feature } from './features';
import type { JournalLook } from './journal-look';
import { kv, type SETTING_KEYS } from './kv';
import type { ChristmasParts } from './season';
import type { MarkStyle } from './session-mark';

/* Every setting the reader chooses, in one place: the features turned on and
   off, how the journal and its pictures look, Christmas, the cats.

   Each is kept with when it was last chosen, so the copies of several
   devices merge to the newest choice of each, and going back to how it was
   at first travels like any other choice. One never chosen isn't kept: it is
   whatever the site starts with.

   They are kept with the journal (lib/kv.ts), so a lock encrypts them on
   this device too, and with an account they go inside its encrypted copy
   (lib/account.ts), never beside it. Whatever is read, from this device or
   out of that copy, is held against what the setting may be, and dropped if
   it isn't that.

   Not here, since the page needs them before a lock's code is typed: the
   theme (lib/store.ts), the language (lib/lang.ts), and the plain name and
   icon (lib/quiet.ts). Those stay readable on this device and are no part
   of the account's copy. */

/** Every setting, and what it may be. The names are in kept copies: one can
 *  be added, or dropped for good (a copy that still has it is read without
 *  it), but none renamed. */
export type Prefs = { [F in Feature as `feature.${F}`]: boolean } & { [P in PicturePart as `picture.${P}`]: boolean } & {
    'picture.theme': PictureTheme;
    'journal.look': JournalLook;
    'journal.mark': MarkStyle;
    'doses.cn': boolean;
    address: boolean;
    /** The season Christmas was turned off in, by the year of its December; 0, not at all. */
    'christmas.off': number;
    'christmas.hat': ChristmasParts['hat'];
    'christmas.lights': boolean;
    'christmas.snow': boolean;
    'christmas.tree': boolean;
    'cats.on': boolean;
    'cats.style': CatStyle;
};
export type PrefId = keyof Prefs;

interface Setting<T> {
    /** What it is until it's chosen. */
    first: T;
    /** Whether a value read from somewhere is one it may have. */
    may: (v: unknown) => boolean;
}

const on: Setting<boolean> = { first: true, may: v => typeof v === 'boolean' };
const off: Setting<boolean> = { ...on, first: false };
/** One of a few. `all` names every one, so a choice added to the type and forgotten here doesn't compile. */
const oneOf = <T extends string>(first: T, all: Record<T, true>): Setting<T> => {
    const names = Object.keys(all);
    return { first, may: v => names.includes(v as string) };
};

const SETTINGS: { [K in PrefId]: Setting<Prefs[K]> } = {
    'feature.lastTime': on,
    'feature.limits': on,
    'feature.medicines': on,
    'feature.lingering': on,
    'feature.patterns': on,
    'feature.products': on,
    'feature.paracetamol': on,
    'feature.now': on,
    'feature.doseLink': on,
    'feature.watch': on,
    'feature.crewCard': on,
    'feature.emergencyTools': on,
    'feature.volumetric': on,
    'feature.picture': on,
    'feature.report': on,
    // Off until turned on: an estimate some would rather not see unasked; a
    // shade that makes every chart longer to say what's written under it too;
    // and blood levels, which most who keep a journal here have no use for.
    'feature.together': off,
    'feature.shade': off,
    'feature.levels': off,

    'picture.theme': oneOf<PictureTheme>('app', { app: true, light: true, dark: true }),
    'picture.title': on,
    'picture.chart': on,
    'picture.structures': on,
    'picture.doses': on,
    'picture.times': on,
    'picture.mixes': on,
    'picture.rating': on,

    'journal.look': oneOf<JournalLook>('list', { list: true, calendar: true, map: true }),
    'journal.mark': oneOf<MarkStyle>('solid', { solid: true, ring: true }),
    'doses.cn': off,
    address: off,

    'christmas.off': { first: 0, may: v => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 9999 },
    'christmas.hat': oneOf<ChristmasParts['hat']>('holly', { holly: true, slouch: true, small: true, none: true }),
    'christmas.lights': on,
    'christmas.snow': on,
    'christmas.tree': on,

    'cats.on': on,
    'cats.style': oneOf<CatStyle>('flag', { flag: true, blue: true, pink: true }),
};
const IDS = Object.keys(SETTINGS) as PrefId[];

/** A setting's value, and when it was chosen, ms. */
export interface Choice<T = unknown> {
    v: T;
    at: number;
}
/** What has been chosen. A setting that isn't in it is what it starts as. */
export type PrefLog = { [K in PrefId]?: Choice<Prefs[K]> };

/* ── reading a copy, and two as one ─────────────────────────────────── */

/** A moment there can be: later than it, a date says nothing. */
const isTime = (t: unknown): t is number => typeof t === 'number' && Number.isInteger(t) && t > 0 && t <= 8.64e15;

/** What a copy says of each setting there is, whatever the value. */
function* choicesIn(raw: unknown): Generator<[PrefId, Choice]> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const own = new Map<string, unknown>(Object.entries(raw));
    for (const id of IDS) {
        const c = own.get(id) as Choice | null | undefined;
        if (c && typeof c === 'object' && isTime(c.at)) yield [id, { v: c.v, at: c.at }];
    }
}

/** A copy's settings, with anything that isn't one, or can't be one's value, dropped. */
export function cleanPrefs(raw: unknown): PrefLog {
    const out: Record<string, Choice> = {};
    for (const [id, c] of choicesIn(raw)) if (SETTINGS[id].may(c.v)) out[id] = c;
    return out as PrefLog;
}

/** Two devices' settings as one: for each, the one chosen last (the
 *  account's on a tie). */
export function mergePrefs(local: PrefLog, remote: PrefLog | null | undefined): PrefLog {
    const out: Record<string, Choice> = { ...remote };
    for (const [id, c] of Object.entries(local)) if (!out[id] || c.at > out[id].at) out[id] = c;
    return out as PrefLog;
}

/** This device's settings, for the account's copy `raw`: all of them, but
 *  for one the copy has a later choice of that this version can't read, as
 *  when a later version of the site has a look this one doesn't. Ours in its
 *  place would have the device that chose it put it back, and this one take
 *  it out again, for as long as both are open. */
export function prefsFor(raw: unknown, local: PrefLog): PrefLog {
    const out: Record<string, Choice> = { ...local };
    for (const [id, c] of choicesIn(raw)) if (!SETTINGS[id].may(c.v) && out[id] && c.at >= out[id].at) delete out[id];
    return out as PrefLog;
}

/* ── kept on this device ────────────────────────────────────────────── */

const KEY = 'journal.prefs.v1';

function read(): PrefLog {
    try {
        return cleanPrefs(JSON.parse(kv.get(KEY) ?? 'null'));
    } catch {
        return {};
    }
}

let log = read();
const subs = new Set<() => void>();
/** Told of choices made here, not of ones merged in from the account. */
const localSubs = new Set<() => void>();

function commit(next: PrefLog, merged = false) {
    log = next;
    // Storage full or off: the choice still holds until the page closes.
    kv.set(KEY, Object.keys(next).length ? JSON.stringify(next) : null);
    subs.forEach(f => f());
    if (!merged) localSubs.forEach(f => f());
}

// Another tab changed one: take theirs.
kv.on(KEY, () => {
    log = read();
    subs.forEach(f => f());
});

/** Calls `f` after any change, wherever it was made. */
export const subscribePrefs = (f: () => void) => {
    subs.add(f);
    return () => {
        subs.delete(f);
    };
};

/** Calls `f` after each choice made on this device. */
export function onPrefsChange(f: () => void): () => void {
    localSubs.add(f);
    return () => {
        localSubs.delete(f);
    };
}

/** All that has been chosen, as it is now. */
export const getPrefs = () => log;
/** Puts in the settings merged with the account's copy; none, to forget them. */
export const applyPrefs = (next: PrefLog) => commit(next, true);

/** A setting in `l`: what was chosen, or what it starts as. */
export const prefIn = <K extends PrefId>(l: PrefLog, id: K): Prefs[K] => (l[id]?.v ?? SETTINGS[id].first) as Prefs[K];
/** A setting, as it is now. For code outside a component. */
export const pref = <K extends PrefId>(id: K): Prefs[K] => prefIn(log, id);
/** When a setting was last chosen, or 0 when it never was. */
export const prefChosen = (id: PrefId) => log[id]?.at ?? 0;

/** Chooses one or more settings. One that is that already is left as it is. */
export function setPrefs(values: Partial<Prefs>) {
    // From what's stored now: another tab may have chosen something since.
    const next = mergePrefs(log, read()) as Record<string, Choice>;
    let changed = false;
    for (const id of Object.keys(values) as PrefId[]) {
        const v: unknown = values[id];
        if (v === undefined || !SETTINGS[id].may(v) || v === (next[id]?.v ?? SETTINGS[id].first)) continue;
        // Later than the choice it takes the place of, even one made on a
        // device whose clock runs ahead: that one would win for ever.
        next[id] = { v, at: Math.max(Date.now(), (next[id]?.at ?? 0) + 1) };
        changed = true;
    }
    if (changed) commit(next as PrefLog);
}
export const setPref = <K extends PrefId>(id: K, v: Prefs[K]) => setPrefs({ [id]: v } as Partial<Prefs>);

/** A setting, for a component: it is drawn again when it changes. */
export function usePref<K extends PrefId>(id: K): Prefs[K] {
    return useSyncExternalStore(
        subscribePrefs,
        () => pref(id),
        () => SETTINGS[id].first as Prefs[K],
    );
}

/* ── as they were kept before ───────────────────────────────────────── */

/* Until they were put together, each setting was a line of its own, outside
   the lock, with no time to it. They are read into the one line once, and
   taken away. With no knowing when they were chosen, they count as older
   than any choice made since; the ones left as the site starts with say
   nothing, and aren't kept. (With a lock on, lib/kv.ts brings the lines into
   the box first, when the journal's own is opened.) */

type OldKey = Exclude<(typeof SETTING_KEYS)[number], typeof KEY>;
const OLD: Record<OldKey, (line: string) => Record<string, unknown>> = {
    // {"limits": true} was limits turned off; {"shade": false}, shade turned on.
    'journal.features.v1': line => Object.fromEntries(Object.entries(JSON.parse(line) as object).map(([id, isOff]) => [`feature.${id}`, typeof isOff === 'boolean' ? !isOff : null])),
    // Which of two ways a picture was drawn. There's one now: nothing to bring over, and the line goes.
    'journal.picture-style.v1': () => ({}),
    'journal.picture-look.v1': line => {
        const look = JSON.parse(line) as { off?: unknown; theme?: unknown };
        return { ...Object.fromEntries((Array.isArray(look.off) ? look.off : []).map(part => [`picture.${part}`, false])), 'picture.theme': look.theme };
    },
    'journal.look.v1': line => ({ 'journal.look': line }),
    'app-session-mark': line => ({ 'journal.mark': line }),
    'app-cn-doses': line => ({ 'doses.cn': line === 'shown' }),
    'app-site-address': line => ({ address: line === 'on' }),
    // "off-2026": for the season that began in December 2026.
    'app-christmas': line => ({ 'christmas.off': Number(/^off-(\d{4})$/.exec(line)?.[1] ?? 0) }),
    'app-christmas-parts': line => Object.fromEntries(Object.entries(JSON.parse(line) as object).map(([part, v]) => [`christmas.${part}`, v])),
    'app-pixel-cats': line => ({ 'cats.on': line !== 'false' }),
    'app-pixel-cat-style': line => ({ 'cats.style': line }),
};
/** The time put to a choice that has none. */
const LONG_AGO = 1;

function takeOld() {
    const lines = (Object.keys(OLD) as OldKey[]).flatMap(key => {
        const line = kv.get(key);
        return line === null ? [] : [{ key, line }];
    });
    if (!lines.length) return;
    const next: Record<string, Choice> = { ...log };
    for (const { key, line } of lines) {
        let said: Map<string, unknown>;
        try {
            said = new Map(Object.entries(OLD[key](line)));
        } catch {
            continue; // Not what was ever written there.
        }
        for (const id of IDS) {
            const v = said.get(id);
            if (v == null || !SETTINGS[id].may(v) || v === SETTINGS[id].first) continue;
            if ((next[id]?.at ?? 0) <= LONG_AGO) next[id] = { v, at: LONG_AGO };
        }
    }
    log = next as PrefLog;
    if (Object.keys(next).length) {
        const text = JSON.stringify(next);
        kv.set(KEY, text);
        // No room for it: the old lines stay, for another time.
        if (kv.get(KEY) !== text) return;
    }
    for (const { key } of lines) kv.set(key, null);
}
takeOld();
