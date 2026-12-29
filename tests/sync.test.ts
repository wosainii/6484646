import { Device, isDevice, serve, type Server } from './device';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { accountState, signOut, startSync, syncNow } from '../src/lib/account';
import { applyMerged, cleanJournal, emptyJournal, getJournal, syncMerge, type Ingestion } from '../src/lib/journal';
import { keepKey, pack, seal, unseal } from '../src/lib/keys';
import { kv } from '../src/lib/kv';
import { cleanPerson, emptyPerson, getPerson, importPerson, mergePerson, personIsEmpty } from '../src/lib/person';
import { getPrefs, setPrefs, type PrefLog, type Prefs } from '../src/lib/prefs';
import { applySavedLog, applyWeight, getSavedLog, getWeight, mergeSaved } from '../src/lib/store';

/* The settings in an account's sealed copy. Each device here is one, running
   the site's own code in a worker (./device.ts); the server is a stand-in
   that keeps the copy and its number as worker/api.ts does, and counts the
   times it's written. What matters: the last choice reaches every device,
   an older version of the site on one of them loses nothing for the others,
   and no two of them go on writing back and forth. */

const USER = 'user-1';
const RAW = new Uint8Array(32).fill(7);
const theKey = () => crypto.subtle.importKey('raw', RAW, 'AES-GCM', false, ['encrypt', 'decrypt']);
const ACCOUNT = 'journal.account.v1';
const signedIn = (more: object = {}) => ({ [ACCOUNT]: JSON.stringify({ token: 'a-token', user: { id: USER, username: 'someone', created: 1 }, base: 0, dirty: false, synced: null, ...more }) });
const dose = (id: string, substance = 'caffeine') => ({ id, substance, name: substance, route: 'ORAL', dose: 100, unit: 'mg', estimate: false, time: 1_700_000_000_000 }) as Ingestion;

if (isDevice) {
    serve({
        // The key it has kept, and syncing as src/boot.tsx starts it.
        start: async () => {
            await keepKey(USER, await theKey());
            startSync();
            await syncNow();
        },
        sync: async () => {
            await syncNow();
            return accountState().status;
        },
        choose: (v: Partial<Prefs>) => setPrefs(v),
        settings: getPrefs,
        doses: () => getJournal().ingestions.map(i => i.id),
        log: (d: Ingestion) => {
            applyMerged({ ...getJournal(), ingestions: [...getJournal().ingestions, d] });
            kv.set(ACCOUNT, JSON.stringify({ ...JSON.parse(kv.get(ACCOUNT)!), dirty: true }));
        },
        fill: () => {
            applySavedLog({ caffeine: { on: true, at: 5 } });
            applyWeight({ kg: 60, unit: 'kg', at: 5 } as never);
            importPerson({ v: 1, medicines: { lithium: { on: true, at: 5, name: 'Lithium' } }, limits: { alcohol: { gap: 2, at: 5 } }, products: {} });
            kv.set('journal.patterns.seen.v1', '{"caffeine":1}');
        },
        has: () => ({ doses: getJournal().ingestions.length, saved: Object.keys(getSavedLog()).length, weight: getWeight()?.kg ?? null, person: !personIsEmpty(getPerson()), settings: Object.keys(getPrefs()).length }),
        out: (keepHere: boolean) => signOut(keepHere),
        note: () => JSON.parse(kv.get(ACCOUNT) ?? 'null') as unknown,
    });
} else {
    /** What the server holds for one account, and how often it was written. */
    class Account {
        version = 0;
        data = '';
        writes = 0;
        sizes: number[] = [];
        /** Held up, until it's let go. */
        held: Promise<void> | null = null;
        serve: Server = async (path, method, body) => {
            const url = new URL(path, 'http://localhost');
            if (url.pathname === '/api/logout') return { status: 204 };
            if (url.pathname !== '/api/vault') return { status: 404, body: { error: 'NOT_FOUND' } };
            if (method === 'GET') {
                const { version, data } = this;
                await this.held;
                if (!version) return { status: 200, body: { version: 0 } };
                return { status: 200, body: Number(url.searchParams.get('have')) === version ? { version, same: true } : { version, data } };
            }
            const { base, data } = body as { base: number; data: string };
            assert.match(data, /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$/);
            assert.ok(data.length <= 1_500_000);
            if (base !== this.version) return { status: 409, body: { error: 'CONFLICT', version: this.version } };
            this.put(data);
            return { status: 200, body: { version: this.version } };
        };
        put(data: string) {
            this.version++;
            this.writes++;
            this.data = data;
            this.sizes.push(data.length);
        }
        /** The copy as it is inside. */
        read = async () => JSON.parse(await unseal(this.data, await theKey(), USER)) as { journal: { ingestions: Ingestion[] }; prefs?: { settings?: PrefLog; person?: unknown }; pad?: string };
        /** A copy written by some other version of the site. */
        write = async (copy: object) => this.put(await seal(await pack(JSON.stringify(copy)), await theKey(), USER));
        /** How many times it's written while each device syncs, three times round. */
        async quiet(devices: { sync(): Promise<unknown> }[]) {
            const writes = this.writes;
            for (let i = 0; i < 3; i++) for (const d of devices) await d.sync();
            return this.writes - writes;
        }
    }

    const on = async (account: Account, store: Record<string, string> = signedIn(), more: { ahead?: number } = {}) => {
        const d = new Device(import.meta.url, { store, server: account.serve, ...more });
        await d.ask('start');
        return Object.assign(d, { sync: () => d.ask<string>('sync'), chosen: async () => Object.fromEntries(Object.entries(await d.ask<PrefLog>('settings')).map(([id, c]) => [id, c.v])) });
    };

    /** A copy as one was before the settings went in, with these doses. */
    const before = (...ids: string[]) => ({ v: 1, journal: syncMerge({ ...emptyJournal(), ingestions: ids.map(id => dose(id)) }, emptyJournal()), saved: {} });

    /** A device still on the site from before the settings went in. What it
     *  reads of a copy is the journal, the saved list and the person; it
     *  writes when it has something that isn't there, and writes those. */
    class Older {
        journal = emptyJournal();
        saved = {};
        person = emptyPerson();
        base = 0;
        dirty = false;
        constructor(private account: Account) {}
        log(d: Ingestion) {
            this.journal = { ...this.journal, ingestions: [...this.journal.ingestions, d] };
            this.dirty = true;
        }
        async sync() {
            const { version, data } = this.account;
            const copyOf = (journal: unknown, saved: unknown, person: ReturnType<typeof emptyPerson>) => ({ v: 1, journal, saved, ...(personIsEmpty(person) ? {} : { prefs: { person } }) });
            if (version === this.base && !this.dirty) return;
            let theirs: object | null = null;
            if (version !== this.base) {
                const raw = JSON.parse(await unseal(data, await theKey(), USER));
                const remote = { journal: cleanJournal(raw.journal), saved: raw.saved, person: cleanPerson(raw.prefs?.person) };
                theirs = copyOf(remote.journal, remote.saved, remote.person);
                this.journal = syncMerge(this.journal, remote.journal);
                this.saved = mergeSaved(this.saved, remote.saved);
                this.person = mergePerson(this.person, remote.person);
            }
            const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
            const merged = copyOf(this.journal, this.saved, this.person);
            if (!theirs || !isDeepStrictEqual(plain(merged), plain(theirs))) await this.account.write(merged);
            this.base = this.account.version;
            this.dirty = false;
        }
    }

    test('a setting chosen on one device is chosen on the others, and travels inside the sealed copy', async () => {
        const account = new Account();
        const [a, b] = [await on(account), await on(account)];
        await a.ask('choose', { 'journal.look': 'map', 'feature.levels': true });
        // By itself, a moment later.
        await a.ask('wait');
        await a.sync();
        assert.deepEqual((await account.read()).prefs?.settings?.['journal.look']?.v, 'map');
        await b.sync();
        assert.deepEqual(await b.chosen(), { 'journal.look': 'map', 'feature.levels': true });

        // Chosen again there, one of them back to how it was: both go back.
        await b.ask('choose', { 'journal.look': 'calendar', 'feature.levels': false });
        await b.sync();
        await a.sync();
        assert.deepEqual(await a.chosen(), { 'journal.look': 'calendar', 'feature.levels': false });
        assert.equal(await account.quiet([a, b]), 0);
        await Promise.all([a.close(), b.close()]);
    });

    test('of choices made apart, the last holds on both, whichever device syncs first', async () => {
        for (const first of [0, 1]) {
            const account = new Account();
            const devices = [await on(account), await on(account)];
            await devices[0].ask('choose', { 'journal.look': 'map', 'cats.style': 'blue' });
            await new Promise(done => setTimeout(done, 5));
            await devices[1].ask('choose', { 'journal.look': 'calendar', 'journal.mark': 'ring' });
            for (const n of [first, 1 - first, first]) await devices[n].sync();
            for (const d of devices) assert.deepEqual(await d.chosen(), { 'journal.look': 'calendar', 'cats.style': 'blue', 'journal.mark': 'ring' });
            assert.equal(await account.quiet(devices), 0);
            await Promise.all(devices.map(d => d.close()));
        }
    });

    test('both writing at once, neither’s choice is lost', async () => {
        const account = new Account();
        const [a, b] = [await on(account), await on(account)];
        await a.ask('choose', { 'journal.look': 'map' });
        await b.ask('choose', { 'journal.mark': 'ring' });
        await Promise.all([a.sync(), b.sync()]);
        await Promise.all([a.sync(), b.sync()]);
        const all = { 'journal.look': 'map', 'journal.mark': 'ring' };
        assert.deepEqual([await a.chosen(), await b.chosen()], [all, all]);
        assert.equal(await account.quiet([a, b]), 0);
        await Promise.all([a.close(), b.close()]);
    });

    test('a copy from before settings, and a device that kept them its own way: they go in, once', async () => {
        const account = new Account();
        await account.write(before('one'));
        // In step with that copy, and updated since: nothing here is new but the settings.
        const a = await on(account, { ...signedIn({ base: 1, synced: 5 }), 'journal.look.v1': 'map', 'app-pixel-cats': 'false' });
        assert.deepEqual((await account.read()).prefs?.settings, { 'journal.look': { v: 'map', at: 1 }, 'cats.on': { v: false, at: 1 } });
        assert.equal(account.writes, 2);
        assert.deepEqual(await a.ask('doses'), ['one']);
        // Another, updated too, with looks of its own from before: neither
        // was chosen since, so the account's stand, and what it hasn't comes in.
        const b = await on(account, { ...signedIn({ base: 1, synced: 5 }), 'journal.look.v1': 'calendar', 'app-session-mark': 'ring' });
        assert.deepEqual(await b.chosen(), { 'journal.look': 'map', 'cats.on': false, 'journal.mark': 'ring' });
        await a.sync();
        assert.deepEqual(await a.chosen(), await b.chosen());
        assert.equal(await account.quiet([a, b]), 0);
        await Promise.all([a.close(), b.close()]);

        // One that never chose anything reads the copy, and leaves it as it is.
        const untouched = new Account();
        await untouched.write(before('one'));
        const c = await on(untouched, signedIn({ base: 1, synced: 5 }));
        assert.equal(untouched.writes, 1);
        await c.close();
    });

    test('an older version of the site drops the settings when it writes; they go back, and it stops there', async () => {
        const account = new Account();
        const [a, b] = [await on(account), await on(account)];
        const older = new Older(account);
        await a.ask('choose', { 'journal.look': 'map', 'cats.style': 'pink' });
        for (const d of [a, b, older]) await d.sync();
        assert.equal(await account.quiet([a, older, b]), 0, 'it has no quarrel with a copy that holds more than it knows');

        older.log(dose('theirs'));
        await older.sync();
        assert.equal((await account.read()).prefs, undefined, 'its copy hasn’t got them');
        const writes = account.writes;
        await b.sync();
        assert.deepEqual(Object.keys((await account.read()).prefs!.settings!).sort(), ['cats.style', 'journal.look']);
        assert.equal(account.writes, writes + 1);
        assert.deepEqual(await b.ask('doses'), ['theirs']);
        assert.equal(await account.quiet([older, a, b]), 0);

        // The one device that has the newest choice, away while it happens.
        await a.ask('choose', { 'journal.look': 'calendar' });
        await a.sync();
        older.log(dose('again'));
        await older.sync();
        await b.sync();
        await a.sync();
        await b.sync();
        assert.deepEqual(await b.chosen(), { 'journal.look': 'calendar', 'cats.style': 'pink' });
        assert.equal(await account.quiet([b, older, a]), 0);
        await Promise.all([a.close(), b.close()]);
    });

    test('a value only a later version knows is left alone, unless something else is chosen after it', async () => {
        const account = new Account();
        const later = { v: 1, journal: emptyJournal(), saved: {}, prefs: { settings: { 'journal.look': { v: 'river', at: 100 }, 'sound.tick': { v: true, at: 100 }, address: { v: true, at: 100 } } } };
        const a = await on(account, { ...signedIn(), 'journal.look.v1': 'map' });
        await account.write(later);
        const writes = account.writes;
        await a.sync();
        assert.deepEqual(await a.chosen(), { 'journal.look': 'map', address: true }, 'here it goes by what it can show');
        assert.equal(account.writes, writes, 'and says nothing back');
        assert.equal(await account.quiet([a]), 0);

        // A dose here writes a copy without it. The later version puts its
        // own back, and there it ends.
        await a.ask('log', dose('here'));
        await a.sync();
        const copy = await account.read();
        await account.write({ ...later, journal: copy.journal, prefs: { settings: { ...copy.prefs!.settings, ...later.prefs.settings } } });
        assert.equal(await account.quiet([a]), 0);

        // Chosen here now, it is the newest, and goes to the account.
        await a.ask('choose', { 'journal.look': 'calendar' });
        await a.sync();
        assert.equal((await account.read()).prefs!.settings!['journal.look']!.v, 'calendar');
        await a.close();
    });

    test('a setting there no longer is does nothing to the others, and no two devices write back and forth over it', async () => {
        const account = new Account();
        const gone = { 'picture.style': { v: 'dial', at: 100 } };
        await account.write({ v: 1, journal: emptyJournal(), saved: {}, prefs: { settings: { ...gone, 'picture.theme': { v: 'dark', at: 100 }, 'picture.rating': { v: false, at: 100 } } } });
        const [a, b] = [await on(account), await on(account)];
        for (const d of [a, b]) assert.deepEqual(await d.chosen(), { 'picture.theme': 'dark', 'picture.rating': false });
        assert.equal(await account.quiet([a, b]), 0);
        assert.equal(account.writes, 1, 'a copy that has it is left as it is');

        // A device that still has it puts it back where a copy comes without it.
        const still = {
            async sync() {
                const copy = await account.read();
                if (!copy.prefs?.settings || !('picture.style' in copy.prefs.settings)) await account.write({ ...copy, prefs: { ...copy.prefs, settings: { ...copy.prefs?.settings, ...gone } } });
            },
        };
        await a.ask('choose', { 'picture.rating': true });
        for (const d of [a, still, b]) await d.sync();
        assert.equal(account.writes, 3, 'the choice made here, and theirs put back');
        assert.equal(await account.quiet([a, still, b]), 0, 'and there it ends');
        for (const d of [a, b]) assert.deepEqual(await d.chosen(), { 'picture.theme': 'dark', 'picture.rating': true });
        await Promise.all([a.close(), b.close()]);

        // Alone in a copy, it is as if nothing had been chosen.
        const only = new Account();
        await only.write({ v: 1, journal: emptyJournal(), saved: {}, prefs: { settings: gone } });
        const c = await on(only);
        assert.deepEqual(await c.chosen(), {});
        assert.equal(await only.quiet([c]), 0);
        assert.equal(only.writes, 1);
        await c.close();
    });

    test('an older version opened on the same device leaves the settings out; the next visit puts them back', async () => {
        const account = new Account();
        const a = await on(account);
        await a.ask('choose', { 'journal.mark': 'ring' });
        await a.sync();
        const store = await a.stored();
        await a.close();
        // The older one syncs a dose from here: it moves the number on, and
        // counts this device as in step.
        await account.write(before('older'));
        const line = JSON.parse(store[ACCOUNT]);
        store[ACCOUNT] = JSON.stringify({ ...line, base: account.version, dirty: false });
        const back = await on(account, store);
        assert.equal((await account.read()).prefs?.settings?.['journal.mark']?.v, 'ring');
        assert.equal(await account.quiet([back]), 0);
        await back.close();
    });

    test('devices of this version and an older one, in any order, end up alike and quiet', async () => {
        const account = new Account();
        const devices = [await on(account), await on(account, signedIn(), { ahead: 3 * 86400_000 }), await on(account, { ...signedIn(), 'app-session-mark': 'ring', 'journal.features.v1': '{"shade":false}' })];
        const older = new Older(account);
        const pick = <T,>(of: readonly T[]) => of[Math.floor(Math.random() * of.length)];
        for (let i = 0; i < 120; i++) {
            const d = pick(devices);
            const r = Math.random();
            if (r < 0.35) await d.ask('choose', pick([{ 'journal.look': pick(['list', 'calendar', 'map']) }, { 'cats.style': pick(['flag', 'blue', 'pink']) }, { 'journal.mark': pick(['solid', 'ring']) }, { 'feature.shade': Math.random() < 0.5 }, { 'christmas.off': pick([0, 2026]) }]));
            else if (r < 0.45) older.log(dose(`o${i}`));
            else if (r < 0.55) await d.ask('log', dose(`d${i}`));
            else if (r < 0.7) await older.sync();
            else if (r < 0.75) await Promise.all(devices.map(x => x.sync()));
            else await d.sync();
        }
        // Three times round: what each still had to say, the older one's copy
        // without the settings last; the settings put back; and all hear of them.
        for (let i = 0; i < 3; i++) for (const d of [...devices, older]) await d.sync();
        const [first, ...rest] = await Promise.all(devices.map(d => d.ask('settings')));
        for (const other of rest) assert.deepEqual(other, first);
        assert.deepEqual((await account.read()).prefs?.settings, first);
        const doses = await Promise.all(devices.map(d => d.ask<string[]>('doses')));
        for (const one of doses) assert.deepEqual(one, older.journal.ingestions.map(i => i.id));
        assert.equal(await account.quiet([...devices, older]), 0);
        await Promise.all(devices.map(d => d.close()));
    });

    test('what the server is sent comes in one size, whatever is in it', async () => {
        const account = new Account();
        const a = await on(account);
        await a.ask('choose', { 'journal.look': 'map' });
        await a.sync();
        for (let i = 0; i < 20; i++) {
            await a.ask('log', { ...dose(crypto.randomUUID()), time: 1_700_000_000_000 + i * 7e7, notes: `slept ${i} h` });
            await a.sync();
        }
        assert.equal(account.sizes.length, 22, 'one when it starts, one for the setting and one for each dose');
        assert.equal(new Set(account.sizes).size, 1);
        assert.ok((await account.read()).pad);
        // The letters it is filled out with are no part of anything here.
        for (const [k, v] of Object.entries(await a.stored())) assert.ok(!v.includes('"pad"'), k);
        await a.close();
    });

    test('taken off this device on signing out, all of it goes, and a sync on its way brings nothing back', async () => {
        const account = new Account();
        const a = await on(account);
        await a.ask('fill');
        await a.ask('log', dose('one'));
        await a.ask('choose', { 'doses.cn': true });
        await a.sync();
        assert.deepEqual(await a.ask('has'), { doses: 1, saved: 1, weight: 60, person: true, settings: 1 });

        // One device more writes, so there is something to bring.
        const b = await on(account);
        await b.ask('log', dose('two'));
        await b.sync();
        let letGo = () => {};
        account.held = new Promise(done => (letGo = done));
        const syncing = a.sync();
        await a.ask('out', false);
        account.held = null;
        letGo();
        await syncing;
        assert.deepEqual(await a.ask('has'), { doses: 0, saved: 0, weight: null, person: false, settings: 0 });
        const left = await a.stored();
        for (const [k, v] of Object.entries(left)) assert.ok(!/caffeine|lithium|alcohol|doses\.cn/i.test(v), `${k}: ${v}`);
        assert.equal(left[ACCOUNT], undefined);
        // The account has it all, for signing in again.
        const c = await on(account);
        assert.deepEqual(await c.ask('has'), { doses: 2, saved: 1, weight: 60, person: true, settings: 1 });

        // Kept here instead: all of it stays.
        await c.ask('out', true);
        assert.deepEqual(await c.ask('has'), { doses: 2, saved: 1, weight: 60, person: true, settings: 1 });
        await Promise.all([a, b, c].map(d => d.close()));
    });
}
