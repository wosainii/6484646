import { useSyncExternalStore } from 'react';
import { nightOf } from './advice';
import { featureOn, setFeature } from './features';
import { getJournal, onLocalChange, sessionsOf, type Ingestion } from './journal';
import { b64url, bytesIn, packFull, unb64url, unpack } from './keys';
import { kv } from './kv';
import { getPerson, medicinesOf, onPersonChange } from './person';
import { prefChosen, subscribePrefs } from './prefs';
import { getWeight, line } from './store';

/* A night shared with someone trusted: "don't use alone", for someone who
   is alone.

   This device makes a key, encrypts what it shares with it (the night's
   doses, the medicines taken every day, the body weight, and when a
   check-in was last answered), and keeps the sealed copy on the server
   (worker/api.ts, /api/watch) for a day at most. The link it hands out
   ends in the key, after a #, which a browser never sends to a server: so
   whoever has the link can read the night, and the server can't.

   The copy is sent again when the journal changes, when a check-in is
   answered, and every two minutes while the site is open, so the watcher
   also sees how long it has been since this device last spoke. Nothing is
   sent from a closed page: a phone that has gone quiet looks exactly like
   that to the watcher, which is the point of telling them the time.

   Ending it takes the copy off the server. Until the server has said it's
   gone, what it takes to ask is kept here (endShares). */

const KEY = 'journal.watch.v1';
const ENDING = 'journal.watch.ending.v1';
const HOUR = 3600_000;
const BEAT = 2 * 60_000;
/** How long after a try that failed the server is asked again to take a copy away. */
const RETRY = 30_000;
/** How long it has to answer that: one that never does would hold up the next try. */
const PATIENCE = 15_000;

export type ShareScope = 'session' | 'day';

/** What the sharer chose to send, beside the doses' check-ins. */
export type ShareWhat = Pick<Share, 'scope' | 'withWeight' | 'withMedicines'>;

/** What this device keeps of the night it is sharing. */
export interface Share {
    id: string;
    /** Lets this device, and only it, replace or end the copy. */
    token: string;
    /** The key, as it goes in the link. */
    key: string;
    expires: number;
    /** Minutes between check-ins; 0 for none. */
    every: number;
    /** What the watcher sees: only the session going on (the default, and
     *  what a share made before this was chosen means), or every dose of the
     *  last 24 hours as well. */
    scope?: ShareScope;
    /** The session it was started from, by its id: what's shared for as long
     *  as no newer one has begun, however long ago its last dose was. */
    session?: string;
    /** Also send the body weight, and the medicines taken every day. Off
     *  unless chosen, as is a share made before these were asked. */
    withWeight?: boolean;
    withMedicines?: boolean;
    /** When a check-in was last answered (or the share was made). */
    checked: number;
    /** What the sharer is called, for the watcher. */
    name?: string;
    /** When the copy last reached the server. */
    sent?: number;
    /** Not on the server yet: the link is handed over in the same tap it's
     *  made, and the copy follows it there, sent again until it arrives. */
    pending?: boolean;
}

/** What the watcher reads. */
export interface Watched {
    v: 1;
    name?: string;
    /** When the sharing device wrote this. */
    sent: number;
    every: number;
    checked: number;
    expires: number;
    /** With `end` and `stomach`, where a dose has them: it lasts longer for them, and the watcher's page has to say so too. */
    doses: Pick<Ingestion, 'id' | 'substance' | 'name' | 'route' | 'dose' | 'unit' | 'estimate' | 'time' | 'end' | 'stomach'>[];
    medicines: { id: string; name: string }[];
    weightKg?: number;
}

const enc = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;
const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const aad = (id: string) => enc.encode(`oyama-journal/v1/watch/${id}`);
const aesKey = (key: string) => subtle().importKey('raw', unb64url(key) as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** A night's copy is filled out to steps of 2 KB (lib/keys.ts), which some
 *  fifty doses fit in: the server isn't told by its size how many there are.
 *  It takes 64,000 characters at most (worker/api.ts). */
const STEP = 2048;
const MOST = bytesIn(64_000);

export async function sealWatch(w: Watched, id: string, key: string): Promise<string> {
    const iv = random(12);
    const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad(id) }, await aesKey(key), (await packFull(w, STEP, MOST)) as BufferSource);
    return `w1.${b64url(iv)}.${b64url(new Uint8Array(ct))}`;
}

/** The night inside a sealed copy; throws when the key isn't its key. */
export async function openWatch(sealed: string, id: string, key: string): Promise<Watched> {
    const [v, iv, ct] = sealed.split('.');
    if (v !== 'w1' || !iv || !ct) throw new Error('Not a shared night');
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: unb64url(iv) as BufferSource, additionalData: aad(id) }, await aesKey(key), unb64url(ct) as BufferSource);
    const { pad: _, ...w } = JSON.parse(await unpack(new Uint8Array(plain))) as Watched & { pad?: string };
    if (w.v !== 1 || !Array.isArray(w.doses)) throw new Error('Not a shared night');
    return w;
}

/* ── the share kept on this device ──────────────────────────────────── */

function read(): Share | null {
    try {
        const s = JSON.parse(kv.get(KEY) ?? 'null') as Share | null;
        return s && typeof s.id === 'string' && typeof s.token === 'string' && typeof s.key === 'string' && s.expires > Date.now() ? s : null;
    } catch {
        return null;
    }
}

let share = read();
const subs = new Set<() => void>();
function set(next: Share | null) {
    share = next;
    kv.set(KEY, next ? JSON.stringify(next) : null);
    subs.forEach(f => f());
}
kv.on(KEY, () => {
    share = read();
    subs.forEach(f => f());
});

const subscribe = (f: () => void) => {
    subs.add(f);
    return () => {
        subs.delete(f);
    };
};

export function useShare(): Share | null {
    return useSyncExternalStore(subscribe, () => share);
}

/** The link to hand out. Its key is after the #. */
export const shareLink = (s: Share) => `${window.location.origin}/watch/${s.id}#${s.key}`;

/** When the next check-in is due, or null when none is asked for. */
export const dueAt = (s: Pick<Share, 'every' | 'checked'>) => (s.every > 0 ? s.checked + s.every * 60_000 : null);

/** What is shared: the session it was started from, or once a newer one has
 *  begun, the one a dose taken now would belong to. A dose taken now wouldn't
 *  belong to one whose last was twelve hours ago, but that one can still be
 *  going on, and its watcher shouldn't be left with an empty page. Only that
 *  session, unless the sharer chose the whole day: then anything else from
 *  the last 24 hours too (yesterday's water, a daily medicine's dose). */
export function snapshot(s: Share): Watched {
    const now = Date.now();
    const all = getJournal().ingestions;
    const night = new Map<string, Ingestion>();
    const begun = sessionsOf(all).find(x => x.start <= now);
    const its = !!begun && begun.ingestions.some(i => i.id === s.session);
    for (const i of its ? begun.ingestions : nightOf(all, now)) night.set(i.id, i);
    if (s.scope === 'day') for (const i of all) if (now - i.time < 24 * HOUR && i.time <= now + HOUR) night.set(i.id, i);
    const weight = getWeight();
    return {
        v: 1,
        ...(s.name ? { name: s.name } : {}),
        sent: now,
        every: s.every,
        checked: s.checked,
        expires: s.expires,
        doses: [...night.values()]
            .sort((a, b) => a.time - b.time)
            .map(({ id, substance, name, route, dose, unit, estimate, time, end, stomach }) => ({
                id,
                substance,
                name,
                route,
                dose,
                unit,
                estimate,
                time,
                ...(end ? { end } : {}),
                ...(stomach ? { stomach } : {}),
            })),
        medicines: s.withMedicines ? medicinesOf(getPerson()) : [],
        ...(s.withWeight && weight?.kg ? { weightKg: weight.kg } : {}),
    };
}

export class WatchError extends Error {
    constructor(
        public code: 'OFFLINE' | 'GONE' | 'UNAVAILABLE' | 'KEY' | 'TAKEN',
        message = code,
    ) {
        super(message);
    }
}

async function call(path: string, init: { method?: string; body?: unknown; token?: string; keepalive?: boolean; signal?: AbortSignal } = {}): Promise<Record<string, unknown>> {
    let res: Response;
    try {
        res = await fetch(path, {
            method: init.method ?? 'GET',
            headers: { ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
            body: init.body === undefined ? undefined : JSON.stringify(init.body),
            cache: 'no-store',
            keepalive: init.keepalive,
            signal: init.signal,
        });
    } catch {
        throw new WatchError('OFFLINE');
    }
    if (res.status === 204) return {};
    if (res.status === 404) throw new WatchError('GONE');
    if (res.status === 409) throw new WatchError('TAKEN');
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) throw new WatchError('UNAVAILABLE');
    return (await res.json()) as Record<string, unknown>;
}

/** Starts sharing tonight, for `hours`, asking for a check-in every
 *  `every` minutes (0: never). The id and the keys are made here, so the
 *  link is ready at once and can be handed over in the same tap, while the
 *  copy goes to the server behind it (pushShare, until it gets there). */
export function startShare(opts: { hours: number; every: number; session?: string } & ShareWhat): Share {
    const now = Date.now();
    const s: Share = {
        id: b64url(random(16)),
        token: b64url(random(32)),
        key: b64url(random(32)),
        expires: now + opts.hours * HOUR,
        every: opts.every,
        scope: opts.scope ?? 'session',
        session: opts.session,
        withWeight: !!opts.withWeight,
        withMedicines: !!opts.withMedicines,
        checked: now,
        pending: true,
    };
    set(s);
    void pushShare();
    return s;
}

/** What the watcher sees, changed while sharing: the next copy sent says so. */
export function setShareWhat(what: ShareWhat) {
    if (!share) return;
    set({ ...share, scope: what.scope, withWeight: what.withWeight, withMedicines: what.withMedicines });
    void pushShare();
}

/** How often a check-in is asked for, changed while sharing; counted from now. */
export function setCheckInEvery(every: number) {
    if (!share) return;
    set({ ...share, every, checked: Date.now() });
    void pushShare();
}

/* ── the ones that are over ─────────────────────────────────────────── */

/** A share that was ended here, until its copy is off the server. Never the
 *  key: what's left behind on this device opens nothing. */
type Ending = Pick<Share, 'id' | 'token' | 'expires'>;

const ending = line<Ending[]>(ENDING, () => {
    try {
        const list = JSON.parse(kv.get(ENDING) ?? '[]') as Ending[];
        return Array.isArray(list) ? list.filter(e => e && typeof e.id === 'string' && typeof e.token === 'string' && typeof e.expires === 'number') : [];
    } catch {
        return [];
    }
});
ending.subscribe(() => subs.forEach(f => f()));

/** What the server is being asked to take away at this moment, by its id. */
const asked = new Map<string, Promise<void>>();
/** The ones it couldn't be asked to: their links may still open. */
const stuck = new Set<string>();
/** The share whose first copy is on its way. Until that has landed, there may
 *  be nothing there to take away yet. */
let posting: string | null = null;
let retry = 0;

const toEnd = ({ id, token, expires }: Ending) => ending.set([...ending.now().filter(e => e.id !== id), { id, token, expires }]);
const ended = (id: string) => ending.set(ending.now().filter(e => e.id !== id));

function ask(e: Ending): Promise<void> {
    const under = asked.get(e.id);
    if (under) return under;
    const asking = (async () => {
        try {
            await call(`/api/watch/${e.id}`, { method: 'DELETE', token: e.token, keepalive: true, signal: AbortSignal.timeout?.(PATIENCE) });
        } catch (err) {
            // Not there is as good: it ran out, or never got there.
            if (!(err instanceof WatchError && err.code === 'GONE')) {
                stuck.add(e.id);
                subs.forEach(f => f());
                window.clearTimeout(retry);
                retry = window.setTimeout(() => void endShares(), RETRY);
                return;
            }
        } finally {
            asked.delete(e.id);
        }
        stuck.delete(e.id);
        if (posting !== e.id) ended(e.id);
    })();
    asked.set(e.id, asking);
    return asking;
}

/** Asks the server to take away the copy of every share that's over: when it
 *  ends, then whenever the page opens or comes back, with every beat and a
 *  while after each try that failed, until it's gone or has run out. */
export async function endShares(): Promise<void> {
    const now = Date.now();
    const list = ending.now();
    for (const e of list) if (e.expires <= now) ended(e.id);
    await Promise.all(list.filter(e => e.expires > now).map(ask));
}

/** Whether a link that was stopped may still open, as far as is known here:
 *  the server couldn't be asked to take its copy away, and will be again. */
export const useStillOpen = () => useSyncExternalStore(subscribe, () => ending.get().some(e => stuck.has(e.id) && e.expires > Date.now()));

/** A first copy that has landed, or hasn't. If its share was ended meanwhile
 *  the server may have been asked before there was anything to take away, and
 *  its answer to the copy can be lost: so it's asked once more. */
async function landed(s: Share) {
    await asked.get(s.id);
    posting = null;
    if (share?.id === s.id) return;
    toEnd(s);
    await endShares();
}

/* ── sending ────────────────────────────────────────────────────────── */

let pushing: Promise<void> | null = null;
let again = false;

/** Sends the copy again, as it is now. */
export function pushShare(): Promise<void> {
    if (pushing) {
        again = true;
        return pushing;
    }
    pushing = (async () => {
        try {
            do {
                again = false;
                const s = read();
                if (!s) {
                    if (share) set(null);
                    return;
                }
                try {
                    const data = await sealWatch(snapshot(s), s.id, s.key);
                    if (s.pending) {
                        // Made, not yet sent: it goes up as a new copy. Already
                        // there (a reply that was lost on the way): it's made.
                        posting = s.id;
                        try {
                            const made = await call('/api/watch', { method: 'POST', body: { id: s.id, token: s.token, hours: Math.max(0.1, (s.expires - Date.now()) / HOUR), data } });
                            if (share?.id === s.id) set({ ...share, pending: undefined, expires: typeof made.expires === 'number' ? made.expires : share.expires, sent: Date.now() });
                        } catch (e) {
                            if (!(e instanceof WatchError && e.code === 'TAKEN')) throw e;
                            if (share?.id === s.id) set({ ...share, pending: undefined });
                            again = true;
                        } finally {
                            await landed(s);
                        }
                        continue;
                    }
                    await call(`/api/watch/${s.id}`, { method: 'PUT', token: s.token, body: { data } });
                    if (share?.id === s.id) set({ ...share, sent: Date.now() });
                } catch (e) {
                    // That one was ended here, and another begun: on to it.
                    if (share && share.id !== s.id) continue;
                    // Ended on the server (it ran out): nothing left to share.
                    if (e instanceof WatchError && e.code === 'GONE') set(null);
                    return;
                }
            } while (again);
        } finally {
            pushing = null;
        }
    })();
    return pushing;
}

/** "I'm okay": the next check-in is counted from now. */
export function checkIn() {
    if (!share) return;
    set({ ...share, checked: Date.now() });
    void pushShare();
}

/** Ends the night being shared, if one is: nothing more is sent, and its copy
 *  is taken off the server, now or as soon as the server can be reached. */
export async function stopShare(): Promise<void> {
    if (share) {
        toEnd(share);
        set(null);
    }
    await endShares();
}

/** A shared night, read by the watcher. */
export async function fetchWatch(id: string, key: string): Promise<{ night: Watched; updated: number }> {
    const got = await call(`/api/watch/${encodeURIComponent(id)}`);
    try {
        return { night: await openWatch(String(got.data), id, key), updated: Number(got.updated) };
    } catch {
        throw new WatchError('KEY');
    }
}

/** Session watch turned off while a night is being shared: it ends, so
 *  nothing goes on being sent unseen. The choice may have come from another
 *  of the account's devices, and one older than the last word from here isn't
 *  about this night, which someone may be counting on: the watch stays on. */
function heedSwitch() {
    if (!share || featureOn('watch')) return;
    if (prefChosen('feature.watch') >= share.checked) void stopShare();
    else setFeature('watch', true);
}

let started = false;

/** Keeps a night that's being shared up to date, for as long as the page is open. */
export function startWatchSharing() {
    if (started) return;
    started = true;
    heedSwitch();
    subscribePrefs(heedSwitch);
    const changed = () => share && void pushShare();
    onLocalChange(changed);
    onPersonChange(changed);
    window.setInterval(() => {
        if (share && document.visibilityState === 'visible') void pushShare();
        // Out of sight too: ending one says nothing of how the sharer is.
        void endShares();
    }, BEAT);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        changed();
        void endShares();
    });
    window.addEventListener('online', () => {
        changed();
        void endShares();
    });
    changed();
    void endShares();
}
