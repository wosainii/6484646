import { b64url, pack, unb64url, unpack } from './keys';

/* Where the journal, everything said of the person and the settings are kept
   on this device, and the lock on them.

   Without a lock it is the browser's own storage (localStorage), one line a
   key, as before. With one, those lines are kept together in a box that is
   encrypted (AES-GCM) with a random key, and that key is stored wrapped by
   the one a code makes (PBKDF2-SHA256, 600,000 rounds). Nothing of the
   journal is readable on the device until the code is typed; once it is,
   the lines live in memory and every change is written back into the box.

   A second code can open a second, empty box (the "other code"): someone
   made to open the site opens that one. The two boxes are stored the same
   way and either code is simply a code that works. It is no defence against
   someone who examines the device: the boxes differ in size.

   What is never in the box: the theme, the language, the plain name and
   icon (lib/quiet.ts) and the like, which the page needs before the code is
   typed; the account's journal key, which the browser holds without giving
   it out (lib/keys.ts); and what is kept so pages open offline
   (lib/offline.ts, public/sw.js), which names the substances opened, saved
   and logged. */

const META = 'journal.lock.v1';
const BOX = (i: number) => `journal.box.${i}`;
const ROUNDS = 600_000;

/** The lines that are the person's: the journal and what goes with it. */
export const LOCKED_KEYS = [
    'journal.log.v1',
    'journal.saved.v2',
    'journal.saved.log.v1',
    'journal.recent.v2',
    'journal.weight.v1',
    'journal.account.v1',
    'journal.account.note.v1',
    'journal.person.v1',
    'journal.watch.v1',
    'journal.watch.ending.v1',
    'journal.patterns.seen.v1',
];

/** The settings (lib/prefs.ts), and the lines they were kept in before, one
 *  each and outside the lock. Apart from the ones above: they aren't a sign
 *  that anyone kept a journal here. */
export const SETTING_KEYS = [
    'journal.prefs.v1',
    'journal.features.v1',
    'journal.picture-style.v1',
    'journal.picture-look.v1',
    'journal.look.v1',
    'app-session-mark',
    'app-cn-doses',
    'app-site-address',
    'app-christmas',
    'app-christmas-parts',
    'app-pixel-cats',
    'app-pixel-cat-style',
] as const;

/** Every line that goes in the box when the lock is turned on. */
const BOXED: readonly string[] = [...LOCKED_KEYS, ...SETTING_KEYS];

/** A line only the journal's own box has, so the site can tell it from the
 *  empty one once it's open. It is inside the box: nothing outside says
 *  which is which. */
const MAIN = 'journal.lock.main';

interface Wrapped {
    iv: string;
    data: string;
}
interface Meta {
    v: 1;
    salt: string;
    /** One wrapped key per box. Which is the journal's and which the empty
     *  one's isn't written anywhere. */
    slots: (Wrapped | null)[];
    /** Minutes out of sight before the code is asked for again; 0: only when the site is opened. */
    after?: number;
}

const enc = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;
const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

function ls(): Storage | null {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}
const rawGet = (key: string): string | null => {
    try {
        return ls()?.getItem(key) ?? null;
    } catch {
        return null;
    }
};
const rawSet = (key: string, value: string | null): boolean => {
    try {
        if (value == null) ls()?.removeItem(key);
        else ls()?.setItem(key, value);
        return true;
    } catch {
        return false;
    }
};

function readMeta(): Meta | null {
    try {
        const m = JSON.parse(rawGet(META) ?? 'null') as Meta | null;
        return m && m.v === 1 && typeof m.salt === 'string' && Array.isArray(m.slots) ? m : null;
    } catch {
        return null;
    }
}

/* ── the box, open ──────────────────────────────────────────────────── */

let mem: Map<string, string> | null = null;
/** At the code: there's a lock, and nothing of it is open here. */
let atCode = !!readMeta();
let slot = -1;
let boxKey: CryptoKey | null = null;
/** The key the code made, kept while the box is open so the code or the
 *  other code can be changed without asking for it again. */
let codeKey: CryptoKey | null = null;
/** The box in storage that `mem` was read from or written as: any other there
 *  now is another tab's. */
let seen: string | null = null;
/** What was changed here since, and isn't in storage yet (null: taken away). */
const unsaved = new Map<string, string | null>();

function opened(lines: Map<string, string>, n: number, key: CryptoKey, by: CryptoKey, sealed: string | null) {
    mem = lines;
    atCode = false;
    slot = n;
    boxKey = key;
    codeKey = by;
    seen = sealed;
    unsaved.clear();
}

const subs = new Map<string, Set<() => void>>();
const emit = (key: string) => subs.get(key)?.forEach(f => f());

async function codeKeyFrom(code: string, salt: string): Promise<CryptoKey> {
    const pw = await subtle().importKey('raw', enc.encode(code.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey(
        { name: 'PBKDF2', hash: 'SHA-256', salt: unb64url(salt) as BufferSource, iterations: ROUNDS },
        pw,
        { name: 'AES-GCM', length: 256 },
        false,
        ['wrapKey', 'unwrapKey'],
    );
}

const newBoxKey = () => subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']) as Promise<CryptoKey>;

async function wrapKey(key: CryptoKey, by: CryptoKey): Promise<Wrapped> {
    const iv = random(12);
    const data = await subtle().wrapKey('raw', key, by, { name: 'AES-GCM', iv });
    return { iv: b64url(iv), data: b64url(new Uint8Array(data)) };
}

/** The key inside `w`, or null when `by` isn't what wrapped it. Kept
 *  readable: it is wrapped again when a code changes. */
async function unwrapKey(w: Wrapped, by: CryptoKey): Promise<CryptoKey | null> {
    try {
        return await subtle().unwrapKey('raw', unb64url(w.data) as BufferSource, by, { name: 'AES-GCM', iv: unb64url(w.iv) as BufferSource }, { name: 'AES-GCM', length: 256 }, true, [
            'encrypt',
            'decrypt',
        ]);
    } catch {
        return null;
    }
}

async function sealBox(lines: Map<string, string>, key: CryptoKey, n: number): Promise<string> {
    const iv = random(12);
    const plain = await pack(JSON.stringify(Object.fromEntries(lines)));
    const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(BOX(n)) }, key, plain as BufferSource);
    return `b1.${b64url(iv)}.${b64url(new Uint8Array(ct))}`;
}

async function openBox(sealed: string | null, key: CryptoKey, n: number): Promise<Map<string, string>> {
    if (!sealed) return new Map();
    const [v, iv, ct] = sealed.split('.');
    if (v !== 'b1' || !iv || !ct) throw new Error('Not a box');
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: unb64url(iv) as BufferSource, additionalData: enc.encode(BOX(n)) }, key, unb64url(ct) as BufferSource);
    const obj = JSON.parse(await unpack(new Uint8Array(plain))) as Record<string, string>;
    return new Map(Object.entries(obj).filter(([, v]) => typeof v === 'string'));
}

let writing: Promise<void> | null = null;
let dirty = false;
/** Whether the last write of the box got in (storage can be full). */
let wrote = true;

/** Everything was erased, and the page is about to go: nothing is kept any more. */
let erased = false;

let leaving = false;
/** What's stored isn't what this page has open any more: the lock was turned
 *  on or off, or off and on again, in another tab, or everything erased. Most
 *  often it was told (below), but a tab asleep in the background isn't. What
 *  this one has is from before, so it writes none of it and starts again. */
function startAgain() {
    if (leaving || erased) return;
    leaving = true;
    window.location.reload();
}

/** Takes in what another tab wrote to the box, with what was changed here and
 *  isn't saved yet on top. False when what's there isn't this box any more:
 *  this page is then starting again. */
async function catchUp(): Promise<boolean> {
    while (mem && boxKey) {
        const [there, key, n] = [rawGet(BOX(slot)), boxKey, slot];
        if (there && there === seen) return true;
        if (!there) {
            // Only the box is gone, and what's open here is all there is of it.
            if (readMeta()?.slots[n]) {
                seen = null;
                return true;
            }
            startAgain();
            return false;
        }
        const next = await openBox(there, key, n).catch(() => null);
        // Shut meanwhile, or written once more: that one, then.
        if (boxKey !== key || rawGet(BOX(n)) !== there) continue;
        if (!next) {
            startAgain();
            return false;
        }
        for (const [k, v] of unsaved) {
            if (v == null) next.delete(k);
            else next.set(k, v);
        }
        const before = mem;
        mem = next;
        seen = there;
        for (const k of new Set([...before.keys(), ...next.keys()])) if (before.get(k) !== next.get(k)) emit(k);
    }
    return false;
}

/** Writes the open box back, once more after a write already under way.
 *  Another tab can have the same box open. So the box is made from what is in
 *  storage and what was changed here, and made again if the other tab has
 *  written by the time it is sealed: neither puts back what it had before the
 *  other's change. */
function persist(): Promise<void> {
    dirty = true;
    writing ??= (async () => {
        try {
            while (dirty) {
                dirty = false;
                if (!(await catchUp()) || !mem || !boxKey) return;
                const [key, n, from, changes] = [boxKey, slot, seen, [...unsaved]];
                const sealed = await sealBox(mem, key, n);
                if (rawGet(BOX(n)) !== from) {
                    dirty = true;
                    continue;
                }
                wrote = rawSet(BOX(n), sealed);
                if (!wrote || boxKey !== key) continue;
                seen = sealed;
                for (const [k, v] of changes) if (unsaved.get(k) === v) unsaved.delete(k);
            }
        } finally {
            writing = null;
        }
    })();
    return writing;
}

/** Resolves once every change so far is in storage. */
export const settled = () => writing ?? Promise.resolve();

/* ── reading and writing a line ─────────────────────────────────────── */

export const kv = {
    get(key: string): string | null {
        return mem ? (mem.get(key) ?? null) : rawGet(key);
    },
    set(key: string, value: string | null) {
        // A sync still on its way would bring back what was just erased.
        if (erased) return;
        if (!mem) {
            // The lock was turned on in another tab, and this one starts
            // again at the code: nothing goes beside the box in plain.
            if (!readMeta()) rawSet(key, value);
            else if (!atCode) startAgain();
            return;
        }
        if (value == null) mem.delete(key);
        else mem.set(key, value);
        unsaved.set(key, value);
        void persist();
    },
    /** Calls `f` when another tab changes this line. */
    on(key: string, f: () => void): () => void {
        if (!subs.has(key)) subs.set(key, new Set());
        subs.get(key)!.add(f);
        return () => {
            subs.get(key)?.delete(f);
        };
    },
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', e => {
        // The lock was turned on, off or changed in another tab, or the
        // whole of the storage was emptied (null): start again.
        if (e.key === META || e.key === null) {
            window.location.reload();
            return;
        }
        if (!mem) {
            emit(e.key);
            return;
        }
        if (e.key === BOX(slot)) void catchUp();
    });
    // Put to sleep in the background, a tab may not have heard of what the
    // others wrote: looked at again before anything is changed here.
    const wake = () => {
        if (mem) void catchUp();
        else if (!atCode && readMeta()) startAgain();
    };
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') wake();
    });
    // A page come back to with Back can be the very one that was left, which
    // heard nothing in between: what changed since is read again. Only that:
    // where storage takes nothing, what a page has is all there is.
    let left = new Map<string, string | null>();
    window.addEventListener('pagehide', e => {
        if (e.persisted) left = new Map([...subs.keys()].map(key => [key, rawGet(key)]));
    });
    window.addEventListener('pageshow', e => {
        if (!e.persisted) return;
        wake();
        if (lockState() === 'off') for (const [key, was] of left) if (rawGet(key) !== was) emit(key);
    });
}

/* ── the lock ───────────────────────────────────────────────────────── */

/** 'off': no lock. 'locked': a code is needed. 'open': the code was typed. */
export function lockState(): 'off' | 'locked' | 'open' {
    if (mem) return 'open';
    return readMeta() ? 'locked' : 'off';
}

/** Whether what's open is the empty box the other code opens. There, the
 *  lock can't be turned off or changed: either would cost the journal its
 *  own box. */
export const inOtherBox = () => !!mem && !mem.has(MAIN);

/** Shuts the open box, as closing the page does. */
export function forgetOpen() {
    mem = null;
    atCode = !!readMeta();
    boxKey = null;
    codeKey = null;
    slot = -1;
    seen = null;
    unsaved.clear();
}

/** Minutes out of sight before the code is asked for again. */
export const lockAfter = () => readMeta()?.after ?? 0;

/** Whether an other code is set: one that opens an empty journal. Never
 *  said from inside that box. */
export const hasOtherCode = () => !inOtherBox() && (readMeta()?.slots.filter(Boolean).length ?? 0) > 1;

/** Box `n`, opened with its key. The settings used to be plain lines outside
 *  the lock (SETTING_KEYS): with the journal's own box they are taken in, and
 *  the plain ones go once the box with them in it is in storage. The empty
 *  box is left as it is, with settings of its own or none: they are the
 *  journal's, and wait for it. With its lines, the box they are from. */
async function openWhole(key: CryptoKey, n: number): Promise<[Map<string, string>, string | null]> {
    for (let tries = 1; ; tries++) {
        const sealed = rawGet(BOX(n));
        const lines = await openBox(sealed, key, n);
        const outside = lines.has(MAIN) ? SETTING_KEYS.filter(k => rawGet(k) != null) : [];
        for (const k of outside) if (!lines.has(k)) lines.set(k, rawGet(k)!);
        const whole = outside.length ? await sealBox(lines, key, n) : sealed;
        if (rawGet(BOX(n)) !== sealed) {
            // Another tab wrote the box meanwhile: again, from what it wrote.
            if (tries < 5) continue;
            return [lines, sealed];
        }
        // With no room for it, both stay as they were, and it's tried again
        // the next time; the settings are in what was opened either way.
        if (whole === sealed || !whole || !rawSet(BOX(n), whole) || rawGet(BOX(n)) !== whole) return [lines, sealed];
        for (const k of outside) rawSet(k, null);
        return [lines, whole];
    }
}

/** Tries a code. True when it opened a box, the journal's or the empty one's. */
export async function unlock(code: string): Promise<boolean> {
    const meta = readMeta();
    if (!meta) {
        // Turned off in another tab since it was asked for.
        atCode = false;
        return true;
    }
    const by = await codeKeyFrom(code, meta.salt);
    for (let n = 0; n < meta.slots.length; n++) {
        const w = meta.slots[n];
        const key = w && (await unwrapKey(w, by));
        if (!key) continue;
        try {
            const [lines, sealed] = await openWhole(key, n);
            opened(lines, n, key, by, sealed);
        } catch {
            continue;
        }
        return true;
    }
    return false;
}

/** The lines as they are now, for the box: the journal's and the settings. */
function plainLines(): Map<string, string> {
    const lines = new Map<string, string>([[MAIN, '1']]);
    for (const k of BOXED) {
        const v = rawGet(k);
        if (v != null) lines.set(k, v);
    }
    return lines;
}

/** Turns the lock on: every line the journal keeps, and the settings, go into
 *  a box only `code` opens. The plain lines are taken away only once the box
 *  has been written and read back. */
export async function lockOn(code: string): Promise<void> {
    if (readMeta()) throw new Error('Already locked');
    const salt = b64url(random(16));
    const by = await codeKeyFrom(code, salt);
    const key = await newBoxKey();
    // Which of the two places the journal's box takes is left to chance.
    const n = random(1)[0] & 1;
    const lines = plainLines();
    const sealed = await sealBox(lines, key, n);
    if (!rawSet(BOX(n), sealed) || rawGet(BOX(n)) !== sealed) {
        rawSet(BOX(n), null);
        throw new Error('No room');
    }
    await openBox(sealed, key, n);
    const slots: (Wrapped | null)[] = [null, null];
    slots[n] = await wrapKey(key, by);
    const meta: Meta = { v: 1, salt, slots, after: 5 };
    if (!rawSet(META, JSON.stringify(meta))) {
        rawSet(BOX(n), null);
        throw new Error('No room');
    }
    // As they are at this moment: a sync may have changed one while the box
    // was being made, and that change goes in after it.
    const last = plainLines();
    for (const k of BOXED) rawSet(k, null);
    opened(last, n, key, by, sealed);
    for (const k of new Set([...lines.keys(), ...last.keys()])) if (lines.get(k) !== last.get(k)) unsaved.set(k, last.get(k) ?? null);
    if (unsaved.size) void persist();
}

/** Turns the lock off: the open box's lines go back as plain ones, and
 *  both boxes are taken away. */
export async function lockOff(): Promise<void> {
    if (!mem) return;
    if (inOtherBox()) throw new Error('Not the journal’s box');
    await settled();
    // Turned off in another tab already, or on again since: what's stored is
    // newer than what's open here, and this one starts again from it.
    if (!(await catchUp()) || !mem) return;
    const lines = mem;
    const before = new Map<string, string | null>();
    for (const [k, v] of lines) {
        if (k === MAIN) continue;
        before.set(k, rawGet(k));
        if (rawSet(k, v)) continue;
        // No room for all of them in plain: the lock stays on, and none is
        // left readable beside it.
        for (const [had, was] of before) rawSet(had, was);
        throw new Error('No room');
    }
    rawSet(META, null);
    rawSet(BOX(0), null);
    rawSet(BOX(1), null);
    forgetOpen();
}

/** A new code for the box that's open. */
export async function changeCode(code: string): Promise<void> {
    // Never over a lock another tab has put on since: its box would stay shut.
    const meta = (await catchUp()) && readMeta();
    if (!meta || !mem || !boxKey) throw new Error('Not open');
    if (inOtherBox()) throw new Error('Not the journal’s box');
    const other = meta.slots[1 - slot];
    // The other box's key is wrapped by the other code, salted the same:
    // a new salt would shut it. So the salt stays while there is one.
    const salt = other ? meta.salt : b64url(random(16));
    const by = await codeKeyFrom(code, salt);
    if (other && (await unwrapKey(other, by))) throw new Error('Same as the other code');
    const slots = [...meta.slots];
    slots[slot] = await wrapKey(boxKey, by);
    if (!rawSet(META, JSON.stringify({ ...meta, salt, slots }))) throw new Error('No room');
    codeKey = by;
}

/** Sets the other code, which opens an empty journal, or takes it away
 *  (and its box with it) when `code` is null. From the journal's own box
 *  only. */
export async function setOtherCode(code: string | null): Promise<void> {
    const meta = (await catchUp()) && readMeta();
    if (!meta || !mem || !codeKey) throw new Error('Not open');
    if (inOtherBox()) throw new Error('Not the journal’s box');
    const n = 1 - slot;
    const slots = [...meta.slots];
    if (code == null) {
        slots[n] = null;
        rawSet(META, JSON.stringify({ ...meta, slots }));
        rawSet(BOX(n), null);
        return;
    }
    const by = await codeKeyFrom(code, meta.salt);
    if (await unwrapKey(meta.slots[slot]!, by)) throw new Error('Same as the code');
    const key = await newBoxKey();
    const sealed = await sealBox(new Map(), key, n);
    slots[n] = await wrapKey(key, by);
    if (!rawSet(BOX(n), sealed) || !rawSet(META, JSON.stringify({ ...meta, slots }))) throw new Error('No room');
}

export function setLockAfter(minutes: number) {
    const meta = readMeta();
    if (meta) rawSet(META, JSON.stringify({ ...meta, after: minutes }));
}

/** Whether the last change made it into storage. */
export const lastWriteHeld = () => wrote;

/** Everything this site keeps on this device, gone: the journal, the
 *  settings, the lock, the account's sign-in and keys, and what was kept for
 *  offline. Nothing is said to the account, so its encrypted copy stays as it
 *  is. For a page that is left straight after: it keeps nothing any more. */
export async function wipeDevice(): Promise<void> {
    erased = true;
    forgetOpen();
    // A box on its way into storage lands first, or it would after.
    await settled().catch(() => {});
    try {
        const store = ls();
        if (store) {
            // All of it is this site's. One at a time, since that is how the
            // site's other tabs hear of each line that goes; the lock first,
            // or one with the box open would think only the box was lost, and
            // put it back.
            const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
            for (const k of [META, ...keys]) if (k != null) store.removeItem(k);
        }
    } catch {
        /* nothing to clear */
    }
    try {
        await new Promise<void>(done => {
            const req = indexedDB.deleteDatabase('oyama-journal');
            req.onsuccess = req.onerror = req.onblocked = () => done();
        });
    } catch {
        /* no database */
    }
    try {
        for (const name of await caches.keys()) if (name.startsWith('journal-')) await caches.delete(name);
    } catch {
        /* no caches */
    }
}
