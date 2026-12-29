import { Device, hook, isDevice, serve, type Server } from './device';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { featureOn } from '../src/lib/features';
import { wipeDevice } from '../src/lib/kv';
import { applyPrefs, getPrefs, mergePrefs, setPrefs, type PrefLog } from '../src/lib/prefs';
import { endShares, openWatch, pushShare, startShare, startWatchSharing, stopShare, useStillOpen, type Share } from '../src/lib/watch';

/* A shared session, ended: by the person, or by Session watch being turned
   off. Ended means nothing of it is left on the server, whatever was on its
   way there, and however long it takes until the server can be reached; but
   a switch turned off long ago on another device, which reaches this one in
   the middle of a night, isn't about that night. */

const KEY = 'journal.watch.v1';
const ENDING = 'journal.watch.ending.v1';

if (isDevice)
    serve({
        start: startWatchSharing,
        share: async () => {
            const s = startShare({ hours: 8, every: 30, scope: 'session', withWeight: false, withMedicines: false });
            await pushShare();
            return s;
        },
        // The link is handed over at once; the copy follows it.
        begin: () => startShare({ hours: 8, every: 30, scope: 'session', withWeight: false, withMedicines: false }),
        end: stopShare,
        // Resolves when everything asked of the server by now is answered.
        asked: endShares,
        stillOpen: () => hook(useStillOpen),
        // As Settings has it: the server is asked, and nothing waits for it.
        erase: () => {
            void stopShare();
            return wipeDevice();
        },
        choose: setPrefs,
        // As a sync puts in what another device chose.
        arrives: (theirs: PrefLog) => applyPrefs(mergePrefs(getPrefs(), theirs)),
        push: pushShare,
        on: () => featureOn('watch'),
        settings: getPrefs,
    });
else {
    /** The server's side of a shared session: the copy, and whether it's there. */
    const nights = () => {
        const kept = new Map<string, string>();
        const tokens = new Map<string, string>();
        /** What is asked of it goes nowhere (`down`), or is done and the answer lost (`mute`). */
        const line = { down: false, mute: false, asked: [] as string[] };
        /** Holds up the next request of a kind, until it's let go. */
        const held = new Map<string, { there: () => void; go: Promise<void> }>();
        const hold = (method: string) => {
            let letGo = () => {};
            let there = () => {};
            const arrived = new Promise<void>(done => (there = done));
            held.set(method, { there, go: new Promise(done => (letGo = done)) });
            return { arrived, letGo };
        };
        const serveIt: Server = async (path, method, body, said) => {
            const h = held.get(method);
            if (h) {
                held.delete(method);
                h.there();
                await h.go;
            }
            if (line.down) return { status: 0 };
            line.asked.push(method);
            const answer = (() => {
                const b = body as { id: string; token: string; data: string } | undefined;
                const id = path.split('/')[3];
                if (method === 'POST') {
                    kept.set(b!.id, b!.data);
                    tokens.set(b!.id, b!.token);
                } else if (!kept.has(id)) return { status: 404 };
                else if (method === 'DELETE') {
                    assert.ok(said.keepalive, 'the page may be closed straight after');
                    if (said.bearer === tokens.get(id)) kept.delete(id);
                    return { status: 204 };
                } else kept.set(id, b!.data);
                return { status: 200, body: { expires: Date.now() + 8 * 3600_000 } };
            })();
            return line.mute ? { status: 0 } : answer;
        };
        return { kept, serveIt, hold, line };
    };
    /** What a device still has to ask the server to take away. */
    const toEnd = async (d: Device) => JSON.parse((await d.stored())[ENDING] ?? '[]') as Partial<Share>[];

    test('turned off here, what is being shared ends, on the server too', async () => {
        const { kept, serveIt } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        await a.ask('start');
        const s = await a.ask<Share>('share');
        assert.equal((await openWatch(kept.get(s.id)!, s.id, s.key)).every, 30);
        await a.ask('choose', { 'feature.watch': false });
        assert.equal((await a.stored())[KEY], undefined);
        await a.ask('push');
        assert.equal(kept.size, 0);
        await a.close();
    });

    test('turned off while the page was shut, it ends when the page is next opened', async () => {
        const { kept, serveIt } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        await a.ask('start');
        await a.ask('share');
        const store = await a.stored();
        await a.close();
        const off = { 'feature.watch': { v: false, at: Date.now() + 1000 } };
        const b = new Device(import.meta.url, { store: { ...store, 'journal.prefs.v1': JSON.stringify(off) }, server: serveIt });
        await b.ask('start');
        assert.equal((await b.stored())[KEY], undefined);
        await b.ask('push');
        assert.equal(kept.size, 0);
        await b.close();
    });

    test('a switch turned off before it began, arriving from another device, doesn’t end it', async () => {
        const { kept, serveIt } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        await a.ask('start');
        const s = await a.ask<Share>('share');
        await a.ask('arrives', { 'feature.watch': { v: false, at: s.checked - 1000 } });
        assert.equal(await a.ask('on'), true, 'its page has to be there, to answer a check-in or end it');
        await a.ask('push');
        assert.equal(kept.size, 1);
        // And that stands as the last choice, so the others don't undo it.
        const now = (await a.ask<PrefLog>('settings'))['feature.watch']!;
        assert.ok(now.v && now.at > s.checked - 1000);
        await a.close();
    });

    test('ended while its first copy is on the way, it is taken off the server when that gets there', async () => {
        const { kept, serveIt, hold } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        const post = hold('POST');
        await a.ask('begin');
        await post.arrived;
        await a.ask('end');
        post.letGo();
        await a.ask('push');
        assert.equal(kept.size, 0);
        await a.close();
    });

    test('one begun while the last word of another is on its way is there, and stays', async () => {
        const { kept, serveIt, hold } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        await a.ask('share');
        const put = hold('PUT');
        const last = a.ask('push');
        await put.arrived;
        await a.ask('end');
        const next = await a.ask<Share>('begin');
        // The server says there is no such session any more: that's the first.
        put.letGo();
        await last;
        assert.deepEqual([...kept.keys()], [next.id]);
        assert.equal((JSON.parse((await a.stored())[KEY]) as Share).id, next.id);
        await a.close();
    });

    test('ended without a connection, it is asked for again until the copy is gone', async () => {
        const tries: Record<string, (d: Device) => Promise<unknown>> = {
            'a while later': d => d.ask('wait'),
            'when the connection is back': d => d.ask('happens', 'online'),
            'when the page comes back into view': d => d.ask('hide', true).then(() => d.ask('hide', false)),
            'every now and then': d => d.ask('round'),
            'and out of view too': d => d.ask('hide', true).then(() => d.ask('round')),
        };
        for (const [when, tryAgain] of Object.entries(tries)) {
            const { kept, serveIt, line } = nights();
            const a = new Device(import.meta.url, { server: serveIt });
            await a.ask('start');
            const { id, token, expires } = await a.ask<Share>('share');
            const share = JSON.parse((await a.stored())[KEY]) as Share;
            line.down = true;
            await a.ask('end');
            assert.equal((await a.stored())[KEY], undefined);
            // What it takes to ask, and never what it takes to read it.
            assert.deepEqual(await toEnd(a), [{ id, token, expires: share.expires }]);
            assert.ok(share.expires >= expires - 1000 && !JSON.stringify(await a.stored()).includes(share.key));
            assert.equal(await a.ask('stillOpen'), true);
            // Still no connection: it stays.
            await tryAgain(a);
            await a.ask('asked');
            assert.equal((await toEnd(a)).length, 1);

            line.down = false;
            await tryAgain(a);
            await a.ask('asked');
            assert.equal(kept.size, 0, when);
            assert.deepEqual(await toEnd(a), []);
            assert.equal(await a.ask('stillOpen'), false);
            assert.equal((await a.stored())[ENDING], undefined);
            await a.close();
        }
    });

    test('or by the next page opened here', async () => {
        const { kept, serveIt, line } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        await a.ask('share');
        line.down = true;
        await a.ask('end');
        const store = await a.stored();
        await a.close();
        line.down = false;
        const b = new Device(import.meta.url, { store, server: serveIt });
        await b.ask('start');
        await b.ask('asked');
        assert.equal(kept.size, 0);
        assert.equal((await b.stored())[ENDING], undefined);
        await b.close();
    });

    test('that the link may still open is said only once the server couldn’t be asked', async () => {
        const { serveIt, hold, line } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        await a.ask('share');
        const gone = hold('DELETE');
        const ending = a.ask('end');
        await gone.arrived;
        assert.equal(await a.ask('stillOpen'), false, 'it is on its way');
        line.down = true;
        gone.letGo();
        await ending;
        assert.equal(await a.ask('stillOpen'), true);
        await a.close();
    });

    test('one that has run out meanwhile is gone by itself, and isn’t asked for', async () => {
        const { serveIt, line } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        await a.ask('share');
        line.down = true;
        await a.ask('end');
        const store = await a.stored();
        await a.close();
        line.down = false;
        line.asked.length = 0;
        const b = new Device(import.meta.url, { store, server: serveIt, ahead: 9 * 3600_000 });
        await b.ask('start');
        await b.ask('asked');
        assert.deepEqual(line.asked, []);
        assert.equal((await b.stored())[ENDING], undefined);
        await b.close();
    });

    test('ended in two tabs, one each, without a connection: neither forgets the other’s', async () => {
        const { kept, serveIt, line } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        const b = new Device(import.meta.url, { server: serveIt });
        const [one, two] = [await a.ask<Share>('share'), await b.ask<Share>('share')];
        assert.equal(kept.size, 2);
        line.down = true;
        await a.ask('end');
        // Its line is in storage, and the other tab hasn't heard of it.
        await b.ask('unheard', { ...(await b.stored()), [ENDING]: (await a.stored())[ENDING] });
        await b.ask('end');
        assert.deepEqual((await toEnd(b)).map(e => e.id), [one.id, two.id]);
        line.down = false;
        await b.ask('wait');
        await b.ask('asked');
        assert.equal(kept.size, 0);
        assert.equal((await b.stored())[ENDING], undefined);
        await Promise.all([a.close(), b.close()]);
    });

    test('ended while its first copy is on the way, and no answer to that ever comes: it is asked for once more', async () => {
        for (const down of [false, true]) {
            const { kept, serveIt, hold, line } = nights();
            const a = new Device(import.meta.url, { server: serveIt });
            await a.ask('start');
            const post = hold('POST');
            await a.ask('begin');
            await post.arrived;
            // There's nothing to take away yet, as the server says.
            await a.ask('end');
            assert.deepEqual(line.asked, ['DELETE']);
            assert.equal((await toEnd(a)).length, 1);
            // It gets there, and its answer doesn't get back.
            line.mute = true;
            const landed = hold('DELETE');
            post.letGo();
            await landed.arrived;
            assert.equal(kept.size, 1);
            line.mute = false;
            line.down = down;
            landed.letGo();
            await a.ask('push');
            await a.ask('asked');
            if (down) {
                assert.equal((await toEnd(a)).length, 1);
                line.down = false;
                await a.ask('wait');
                await a.ask('asked');
            }
            assert.equal(kept.size, 0);
            assert.equal((await a.stored())[ENDING], undefined);
            await a.close();
        }
    });

    test('everything here erased: what was shared ends with it, and nothing of that stays', async () => {
        const { kept, serveIt } = nights();
        const a = new Device(import.meta.url, { server: serveIt });
        await a.ask('start');
        await a.ask('share');
        await a.ask('erase');
        await a.ask('asked');
        for (let k = 0; k < 100 && kept.size; k++) await new Promise(done => setTimeout(done, 5));
        assert.equal(kept.size, 0);
        assert.deepEqual(await a.stored(), {});
        await a.close();
    });

    test('with nothing shared, the switch is only a switch', async () => {
        const a = new Device(import.meta.url);
        await a.ask('start');
        await a.ask('choose', { 'feature.watch': false });
        assert.equal(await a.ask('on'), false);
        await a.close();
    });
}
