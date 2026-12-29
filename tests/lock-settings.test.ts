import { Device, isDevice, serve } from './device';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeCode, forgetOpen, inOtherBox, kv, lockOff, lockOn, lockState, LOCKED_KEYS, SETTING_KEYS, setOtherCode, settled, unlock } from '../src/lib/kv';
import type { Prefs } from '../src/lib/prefs';

/* The settings under the lock: with it on they are in the journal's box, as
   the journal is, and those of someone whose lock was on before they went
   in are brought in the next time their own code is typed. Never into the
   box the other code opens. */

const KEY = 'journal.prefs.v1';
const JOURNAL = 'journal.log.v1';
const settingLines = (store: Record<string, string>) => Object.keys(store).filter(k => (SETTING_KEYS as readonly string[]).includes(k));

if (isDevice) {
    // As main.tsx has it: nothing that reads a line is loaded before the code is typed.
    serve({
        open: async (code: string) => {
            const ok = await unlock(code);
            if (ok || lockState() === 'off') await import('../src/lib/prefs');
            await settled();
            return ok;
        },
        choose: async (v: Partial<Prefs>) => {
            (await import('../src/lib/prefs')).setPrefs(v);
            await settled();
        },
        settings: async () => Object.fromEntries(Object.entries((await import('../src/lib/prefs')).getPrefs()).map(([id, c]) => [id, c.v])),
        line: (k: string) => kv.get(k),
        write: async (k: string, v: string) => {
            kv.set(k, v);
            await settled();
        },
        lockOn,
        lockOff,
        changeCode,
        setOtherCode,
        other: inOtherBox,
        state: lockState,
    });
} else {
    const device = (store: Record<string, string> = {}, more: { full?: boolean } = {}) => new Device(import.meta.url, { store, ...more });
    const OLD = { 'journal.features.v1': '{"together":false}', 'journal.picture-style.v1': 'dial', 'journal.look.v1': 'map', 'app-pixel-cats': 'false', 'app-pixel-cat-style': 'flag', 'app-christmas': 'off-2026' };
    const CHOSEN = { 'feature.together': true, 'journal.look': 'map', 'cats.on': false, 'christmas.off': 2026 };
    const OUTSIDE = { 'journal.theme.v2': '"dark"', 'journal.lang.v1': '"zh-Hans"', 'journal.quiet.v1': '{"name":"Notes"}', 'journal-onboarding-seen': 'true' };

    test('settings go in with the journal when the lock is turned on, and come out when it’s turned off', async () => {
        const a = device({ [JOURNAL]: '{"v":1}', ...OUTSIDE });
        await a.ask('open', '');
        await a.ask('choose', { 'journal.look': 'calendar', 'feature.levels': true });
        await a.ask('lockOn', 'correct horse');
        let store = await a.stored();
        assert.deepEqual(settingLines(store), []);
        for (const [k, v] of Object.entries(store)) assert.ok(!/calendar|levels/.test(v), `${k} says nothing of them`);
        for (const [k, v] of Object.entries(OUTSIDE)) assert.equal(store[k], v, `${k} is needed before the code`);

        // One chosen with the lock on goes into the box, not beside it.
        await a.ask('choose', { 'journal.mark': 'ring' });
        store = await a.stored();
        assert.deepEqual(settingLines(store), []);
        const all = { 'journal.look': 'calendar', 'feature.levels': true, 'journal.mark': 'ring' };

        // The next visit: nothing until the code is typed, then all of it.
        const b = device(store);
        assert.equal(await b.ask('line', KEY), null);
        assert.equal(await b.ask('open', 'wrong'), false);
        assert.equal(await b.ask('open', 'correct horse'), true);
        assert.deepEqual(await b.ask('settings'), all);

        // Another code, and still there.
        await b.ask('changeCode', 'battery staple');
        const c = device(await b.stored());
        assert.equal(await c.ask('open', 'correct horse'), false);
        assert.equal(await c.ask('open', 'battery staple'), true);
        assert.deepEqual(await c.ask('settings'), all);

        // Off: plain again, and read as they were.
        await c.ask('lockOff');
        store = await c.stored();
        assert.deepEqual(settingLines(store), [KEY]);
        assert.deepEqual(Object.keys(store).filter(k => /^journal\.(lock|box)/.test(k)), []);
        const d = device(store);
        await d.ask('open', '');
        assert.deepEqual(await d.ask('settings'), all);
        await Promise.all([a, b, c, d].map(x => x.close()));
    });

    /** A device locked by the site as it was, which kept the settings outside. */
    async function lockedBefore() {
        const was = device({ [JOURNAL]: '{"v":1,"ingestions":[]}', ...OUTSIDE });
        await was.ask('lockOn', 'mine');
        await was.ask('setOtherCode', 'theirs');
        const store = { ...(await was.stored()), ...OLD };
        await was.close();
        return store;
    }

    test('a lock from before the settings went in takes them in when the journal’s own code is typed', async () => {
        const store = await lockedBefore();
        const a = device(store);
        assert.deepEqual(await a.stored(), store, 'nothing is moved before the code');
        assert.equal(await a.ask('open', 'mine'), true);
        assert.deepEqual(await a.ask('settings'), CHOSEN);
        const after = await a.stored();
        assert.deepEqual(settingLines(after), []);
        // They are in the box itself, not only in this visit.
        const b = device(after);
        assert.equal(await b.ask('open', 'mine'), true);
        assert.deepEqual(await b.ask('settings'), CHOSEN);
        assert.equal(await b.ask('line', JOURNAL), '{"v":1,"ingestions":[]}');
        // The lines they came from aren't, nor the one that's no setting any more.
        for (const k of Object.keys(OLD)) assert.equal(await b.ask('line', k), null, k);
        // And once in, the box isn't written again for being opened.
        assert.deepEqual(await b.stored(), after);
        await Promise.all([a.close(), b.close()]);
    });

    test('the other code’s box is never given them, nor changed for being opened', async () => {
        const store = await lockedBefore();
        const a = device(store);
        assert.equal(await a.ask('open', 'theirs'), true);
        assert.equal(await a.ask('other'), true);
        assert.deepEqual(await a.ask('settings'), {}, 'it is as the site starts');
        assert.deepEqual(await a.stored(), store, 'and everything stays where it was');
        // What's chosen there stays there.
        await a.ask('choose', { 'journal.look': 'calendar' });
        const after = await a.stored();
        assert.deepEqual(settingLines(after).sort(), Object.keys(OLD).sort());
        const b = device(after);
        assert.equal(await b.ask('open', 'mine'), true);
        assert.deepEqual(await b.ask('settings'), CHOSEN);
        const c = device(await b.stored());
        assert.equal(await c.ask('open', 'theirs'), true);
        assert.deepEqual(await c.ask('settings'), { 'journal.look': 'calendar' });
        await Promise.all([a, b, c].map(x => x.close()));
    });

    test('with no room for the box they stay outside, and hold for the visit', async () => {
        const store = await lockedBefore();
        const a = device(store, { full: true });
        assert.equal(await a.ask('open', 'mine'), true);
        assert.deepEqual(await a.ask('settings'), CHOSEN);
        assert.deepEqual(await a.stored(), store, 'neither the box nor the lines are touched');
        await a.close();
    });

    test('one device’s lines in the box win over ones left outside it', async () => {
        // The site as it was, opened once more from its offline copy, wrote its
        // cats and looks outside again; the reader has chosen since.
        const a = device(await lockedBefore());
        await a.ask('open', 'mine');
        await a.ask('choose', { 'journal.look': 'list' });
        const b = device({ ...(await a.stored()), 'journal.look.v1': 'calendar', 'app-session-mark': 'ring' });
        await b.ask('open', 'mine');
        assert.deepEqual(await b.ask('settings'), { ...CHOSEN, 'journal.look': 'list', 'journal.mark': 'ring' });
        assert.deepEqual(settingLines(await b.stored()), []);
        await Promise.all([a.close(), b.close()]);
    });

    test('a tab left open when another turned the lock on writes nothing beside it', async () => {
        const a = device({ [JOURNAL]: '{"v":1}' });
        await a.ask('open', '');
        const locked = device(await a.stored());
        await locked.ask('lockOn', 'mine');
        // The other tab hears of the lock last.
        for (const [k, v] of Object.entries(await locked.stored())) await a.ask('otherTab', k, v);
        await a.ask('otherTab', JOURNAL, null);
        await a.ask('write', JOURNAL, '{"v":1,"ingestions":["caffeine"]}');
        await a.ask('choose', { address: true });
        assert.deepEqual(Object.keys(await a.stored()).sort(), Object.keys(await locked.stored()).sort());
        await Promise.all([a.close(), locked.close()]);
    });

    /* The rest in this process, with storage that can be made to misbehave. */

    const store = globalThis.localStorage;
    const keys = () => Array.from({ length: store.length }, (_, i) => store.key(i)!);

    test('a box another tab writes while the settings are brought in isn’t lost', async () => {
        store.clear();
        store.setItem(JOURNAL, 'one dose');
        await lockOn('mine');
        store.setItem('journal.look.v1', 'map');
        // The other tab, with the box open, logs one more just as this one,
        // which has read the box, is about to write it back.
        const box = keys().find(k => k.startsWith('journal.box.'))!;
        const before = store.getItem(box)!;
        kv.set(JOURNAL, 'two doses');
        await settled();
        const newer = store.getItem(box)!;
        store.setItem(box, before);
        forgetOpen();
        const subtle = globalThis.crypto.subtle;
        const encrypt = subtle.encrypt;
        subtle.encrypt = function (this: SubtleCrypto, ...args: Parameters<SubtleCrypto['encrypt']>) {
            subtle.encrypt = encrypt;
            store.setItem(box, newer);
            return encrypt.apply(subtle, args);
        } as SubtleCrypto['encrypt'];
        assert.equal(await unlock('mine'), true);
        assert.equal(kv.get(JOURNAL), 'two doses');
        assert.equal(kv.get('journal.look.v1'), 'map');
        assert.equal(store.getItem('journal.look.v1'), null);
        forgetOpen();
        assert.equal(await unlock('mine'), true);
        assert.equal(kv.get(JOURNAL), 'two doses');
        assert.equal(kv.get('journal.look.v1'), 'map');
        await lockOff();
    });

    test('a change that comes in while the lock is being turned on goes in too', async () => {
        store.clear();
        store.setItem(JOURNAL, 'one dose');
        const subtle = globalThis.crypto.subtle;
        const wrapKey = subtle.wrapKey;
        subtle.wrapKey = function (this: SubtleCrypto, ...args: Parameters<SubtleCrypto['wrapKey']>) {
            subtle.wrapKey = wrapKey;
            // The box is sealed by now: a sync brings in one more.
            kv.set(JOURNAL, 'two doses');
            kv.set(KEY, '{"address":{"v":true,"at":5}}');
            return wrapKey.apply(subtle, args);
        } as SubtleCrypto['wrapKey'];
        await lockOn('mine');
        await settled();
        assert.equal(store.getItem(JOURNAL), null);
        assert.equal(store.getItem(KEY), null);
        forgetOpen();
        assert.equal(await unlock('mine'), true);
        assert.equal(kv.get(JOURNAL), 'two doses');
        assert.equal(kv.get(KEY), '{"address":{"v":true,"at":5}}');
        await lockOff();
    });

    test('with no room to turn the lock off, it stays on and nothing is left readable', async () => {
        store.clear();
        store.setItem(JOURNAL, 'one dose');
        store.setItem('journal.weight.v1', '{"kg":60}');
        store.setItem(KEY, '{"address":{"v":true,"at":5}}');
        await lockOn('mine');
        const locked = keys().sort();
        const setItem = store.setItem;
        store.setItem = (k, v) => {
            // The journal fits, and what comes after it doesn't.
            if (k !== JOURNAL) throw new Error('QuotaExceededError');
            setItem.call(store, k, v);
        };
        await assert.rejects(lockOff(), /No room/);
        store.setItem = setItem;
        assert.deepEqual(keys().sort(), locked);
        assert.equal(lockState(), 'open');
        forgetOpen();
        assert.equal(await unlock('mine'), true);
        assert.equal(kv.get(JOURNAL), 'one dose');
        await lockOff();
        assert.equal(store.getItem(KEY), '{"address":{"v":true,"at":5}}');
        assert.equal(store.getItem('journal.weight.v1'), '{"kg":60}');
    });

    test('a closing address isn’t kept open for settings alone (lib/oldHost.ts)', () => {
        for (const k of SETTING_KEYS) assert.ok(!LOCKED_KEYS.includes(k), k);
    });
}
