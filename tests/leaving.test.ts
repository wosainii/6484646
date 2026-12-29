import { Device, isDevice, serve, type Server } from './device';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountState, allSent, signOut, startSync, syncNow } from '../src/lib/account';
import { applyMerged, getJournal, type Ingestion } from '../src/lib/journal';
import { keepKey } from '../src/lib/keys';
import { kv } from '../src/lib/kv';
import { applySavedLog, applyWeight, getSavedLog } from '../src/lib/store';
import { pushShare, startShare, startWatchSharing } from '../src/lib/watch';

/* Signing out with "Remove it from this device" (pages/Account.tsx). What
   goes from here has to be in the account, so that's asked first (allSent),
   by what is stored and not by how the last sync seemed to go. And what goes,
   goes: nothing left behind names what was in the journal, and nothing is
   shared from here any more. */

const USER = 'user-1';
const ACCOUNT = 'journal.account.v1';
const JOURNAL = 'journal.log.v1';
const signedIn = (more: object = {}) => ({ [ACCOUNT]: JSON.stringify({ token: 'a-token', user: { id: USER, username: 'someone', created: 1 }, base: 0, dirty: false, synced: null, ...more }) });
const dose = (id: string, substance = 'heroin') => ({ id, substance, name: substance, route: 'ORAL', dose: 100, unit: 'mg', estimate: false, time: Date.now() - 60_000, at: Date.now() }) as Ingestion;

if (isDevice)
    serve({
        start: async () => {
            await keepKey(USER, await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), 'AES-GCM', false, ['encrypt', 'decrypt']));
            startWatchSharing();
            startSync();
            await syncNow();
        },
        log: (d: Ingestion) => {
            applyMerged({ ...getJournal(), ingestions: [...getJournal().ingestions, d] });
            const a = kv.get(ACCOUNT);
            if (a) kv.set(ACCOUNT, JSON.stringify({ ...JSON.parse(a), dirty: true }));
        },
        doses: () => getJournal().ingestions.map(i => i.id),
        fill: () => {
            applySavedLog({ ketamine: { on: true, at: 5 } });
            applyWeight({ kg: 60, unit: 'kg', at: 5 });
            kv.set('journal.patterns.seen.v1', '{"heroin":1}');
        },
        saved: () => Object.keys(getSavedLog()),
        sync: syncNow,
        allSent,
        reason: () => accountState().error,
        here: () => !!accountState().account,
        share: async () => {
            const s = startShare({ hours: 8, every: 30, scope: 'session', withWeight: false, withMedicines: false });
            await pushShare();
            return s.id;
        },
        out: signOut,
    });
else {
    /** The server: an account's copy, and what is shared. */
    class Site {
        version = 0;
        data = '';
        nights = new Set<string>();
        /** It can't be reached, or it knows no such device any more. */
        down = false;
        signedOut = false;
        /** Held up: the next request like this one, until it's let go. */
        held: { what: string; there: () => void; go: Promise<void> } | null = null;
        hold(what: string) {
            let letGo = () => {};
            let there = () => {};
            const arrived = new Promise<void>(done => (there = done));
            this.held = { what, there, go: new Promise(done => (letGo = done)) };
            return { arrived, letGo };
        }
        serve: Server = async (path, method, body) => {
            const h = this.held;
            if (h && `${method} ${path}`.startsWith(h.what)) {
                this.held = null;
                h.there();
                await h.go;
            }
            if (this.down) return { status: 0 };
            const b = body as { id: string; base: number; data: string };
            if (path.startsWith('/api/watch')) {
                const id = path.split('/')[3];
                if (method === 'POST') this.nights.add(b.id);
                else if (!this.nights.has(id)) return { status: 404 };
                if (method === 'DELETE') return this.nights.delete(id), { status: 204 };
                return { status: 200, body: { expires: Date.now() + 8 * 3600_000 } };
            }
            if (this.signedOut) return { status: 401, body: { error: 'SIGNED_OUT', message: 'x' } };
            if (path === '/api/logout') return { status: 204 };
            if (method === 'GET') return { status: 200, body: this.version ? { version: this.version, data: this.data } : { version: 0 } };
            if (b.base !== this.version) return { status: 409, body: { error: 'CONFLICT', message: 'x' } };
            this.data = b.data;
            return { status: 200, body: { version: ++this.version } };
        };
    }
    async function on(site: Site, store: Record<string, string> = signedIn()) {
        const d = new Device(import.meta.url, { store, server: site.serve });
        await d.ask('start');
        return d;
    }

    test('whether the account has all there is here is asked of what’s stored, after one more sync', async () => {
        const site = new Site();
        const a = await on(site);
        await a.ask('log', dose('one'));
        assert.equal(await a.ask('allSent'), true, 'the sync it begins with sends it');
        const b = await on(site);
        assert.deepEqual(await b.ask('doses'), ['one']);

        // No connection: it hasn't, and the sync says why.
        site.down = true;
        await a.ask('log', dose('two'));
        assert.equal(await a.ask('allSent'), false);
        assert.match(await a.ask('reason'), /./);
        assert.equal(await b.ask('allSent'), true, 'with nothing of its own to send, one without a connection has all of it');
        site.down = false;
        assert.equal(await a.ask('allSent'), true);
        await Promise.all([a.close(), b.close()]);
    });

    test('a server that never answers is waited for so long and no longer', async () => {
        const site = new Site();
        const a = await on(site);
        await a.ask('log', dose('one'));
        const vault = site.hold('GET /api/vault');
        const asked = a.ask('allSent');
        await vault.arrived;
        await a.ask('wait');
        assert.equal(await asked, false);
        vault.letGo();
        await a.close();
    });

    test('what another tab changes while this one is syncing isn’t taken for sent', async () => {
        const site = new Site();
        const a = await on(site);
        await a.ask('log', dose('one'));
        // Its copy is made, and on its way.
        const vault = site.hold('PUT /api/vault');
        const syncing = a.ask('sync');
        await vault.arrived;
        const b = new Device(import.meta.url, { store: await a.stored(), server: site.serve });
        await b.ask('log', dose('two'));
        // The other tab's lines, heard here: the dose, and that there's something to send.
        const now = await b.stored();
        for (const k of [JOURNAL, ACCOUNT]) await a.ask('otherTab', k, now[k]);
        vault.letGo();
        await syncing;
        assert.equal(await a.ask('allSent'), true);
        const c = await on(site);
        assert.deepEqual((await c.ask<string[]>('doses')).sort(), ['one', 'two']);
        await Promise.all([a, b, c].map(d => d.close()));
    });

    test('signed out by the server meanwhile, nothing is taken for sent, and all of it stays', async () => {
        const site = new Site();
        const a = await on(site);
        site.signedOut = true;
        await a.ask('log', dose('one'));
        assert.equal(await a.ask('allSent'), false);
        assert.equal(await a.ask('here'), false);
        assert.deepEqual(await a.ask('doses'), ['one']);
        await a.close();
    });

    test('signing out waits so long for the server to answer and no longer, and removes what it was to', async () => {
        const site = new Site();
        const a = await on(site);
        await a.ask('log', dose('one'));
        await a.ask('sync');
        const logout = site.hold('POST /api/logout');
        const out = a.ask('out', false);
        await logout.arrived;
        assert.equal(await a.ask('here'), true);
        await a.ask('wait');
        await out;
        assert.deepEqual([await a.ask('here'), await a.ask('doses')], [false, []]);
        // Its answer, when it comes at last, changes nothing.
        logout.letGo();
        await a.ask('sync');
        assert.deepEqual([await a.ask('here'), await a.ask('doses'), await a.ask('reason')], [false, [], null]);
        await a.close();
    });

    test('removed from this device, nothing left on it says what was in it', async () => {
        const site = new Site();
        // The lists as they are now, and one as an older version kept it.
        const a = await on(site, { ...signedIn(), 'journal.recent.v2': '["heroin","ketamine"]', 'journal.saved.v2': '["heroin"]', 'journal.theme.v2': '"dark"' });
        await a.ask('log', dose('one'));
        await a.ask('fill');
        await a.ask('sync');
        await a.ask('keepOffline', 'journal-data-v1', ['/data/substances/heroin.json']);
        await a.ask('keepOffline', 'journal-shell-v1', ['/']);
        await a.ask('out', false);
        const left = await a.stored();
        for (const [k, v] of Object.entries(left)) assert.ok(!/heroin|ketamine/.test(v), `${k}: ${v}`);
        assert.deepEqual(await a.ask('offline'), { 'journal-shell-v1': ['/'] });
        assert.equal(left['journal.theme.v2'], '"dark"', 'how the site looks isn’t the journal');
        // Nor does the list as it was kept once come back on the next visit.
        const b = new Device(import.meta.url, { store: left });
        assert.deepEqual(await b.ask('saved'), []);
        await Promise.all([a.close(), b.close()]);
    });

    test('kept here instead, all of it stays, and so do the lists beside it', async () => {
        const site = new Site();
        const a = await on(site, { ...signedIn(), 'journal.recent.v2': '["heroin"]' });
        await a.ask('log', dose('one'));
        await a.ask('fill');
        await a.ask('keepOffline', 'journal-data-v1', ['/data/substances/heroin.json']);
        const night = await a.ask<string>('share');
        await a.ask('out', true);
        assert.deepEqual([await a.ask('doses'), await a.ask('saved')], [['one'], ['ketamine']]);
        assert.equal((await a.stored())['journal.recent.v2'], '["heroin"]');
        assert.deepEqual(Object.keys(await a.ask<object>('offline')), ['journal-data-v1']);
        assert.ok(site.nights.has(night), 'someone may be counting on it');
        await a.close();
    });

    test('a night being shared ends as its journal goes, now or once the server can be reached', async () => {
        for (const down of [false, true]) {
            const site = new Site();
            const a = await on(site);
            await a.ask('log', dose('one'));
            await a.ask('sync');
            const night = await a.ask<string>('share');
            assert.ok(site.nights.has(night));
            site.down = down;
            await a.ask('out', false);
            assert.equal((await a.stored())['journal.watch.v1'], undefined);
            site.down = false;
            await a.ask('wait');
            for (let k = 0; k < 100 && site.nights.size; k++) await new Promise(done => setTimeout(done, 5));
            assert.equal(site.nights.size, 0);
            assert.equal((await a.stored())['journal.watch.ending.v1'], undefined);
            await a.close();
        }
    });

    test('signing out doesn’t wait for the share to end', async () => {
        const site = new Site();
        const a = await on(site);
        await a.ask('log', dose('one'));
        await a.ask('sync');
        const night = await a.ask<string>('share');
        const ending = site.hold(`DELETE /api/watch/${night}`);
        await a.ask('out', false);
        assert.deepEqual(await a.ask('doses'), []);
        await ending.arrived;
        ending.letGo();
        await a.close();
    });
}
