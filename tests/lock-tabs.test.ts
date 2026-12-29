import { Device, isDevice, serve } from './device';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeCode, kv, lockOff, lockOn, lockState, setOtherCode, settled, unlock, wipeDevice } from '../src/lib/kv';

/* Two tabs of one browser with the lock on. Each has the box open, and either
   may write it: what one changed is never undone by the other's next change,
   however late the other hears of it. And when what's stored isn't the box a
   tab has open any more, that tab writes nothing, and starts again. */

const DOSES = 'journal.log.v1';
const LOOK = 'journal.prefs.v1';
type Store = Record<string, string>;

if (isDevice) {
    // Which of its two places a new box takes is left to chance, but for here.
    let place: number | undefined;
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = ((a: Uint8Array) => (a.length === 1 && place !== undefined ? a.fill(place) : random(a as Uint8Array<ArrayBuffer>))) as typeof crypto.getRandomValues;
    let heard = 0;
    kv.on(DOSES, () => heard++);
    serve({
        open: unlock,
        lockOn: (code: string, at?: number) => {
            place = at;
            return lockOn(code);
        },
        lockOff,
        changeCode,
        setOtherCode,
        state: lockState,
        heard: () => heard,
        settled,
        erase: wipeDevice,
        get: (k: string) => kv.get(k),
        set: async (k: string, v: string | null) => {
            kv.set(k, v);
            await settled();
        },
    });
} else {
    const tab = (store: Store) => new Device(import.meta.url, { store });
    const boxIn = (store: Store) => Object.keys(store).find(k => k.startsWith('journal.box.'))!;
    /** Two tabs, both opened with the code. */
    async function two(): Promise<[Device, Device]> {
        const first = tab({ [DOSES]: 'one dose', 'journal.weight.v1': '60 kg' });
        await first.ask('lockOn', 'mine');
        const tabs: [Device, Device] = [tab(await first.stored()), tab(await first.stored())];
        await first.close();
        for (const t of tabs) assert.equal(await t.ask('open', 'mine'), true);
        return tabs;
    }
    /** What a visit after this one finds, once the code is typed. */
    async function later(store: Store, code = 'mine') {
        const t = tab(store);
        assert.equal(await t.ask('open', code), true);
        const found = { doses: await t.ask('get', DOSES), look: await t.ask('get', LOOK), weight: await t.ask('get', 'journal.weight.v1') };
        await t.close();
        return found;
    }

    test('what one tab logged stays when the other, which hasn’t heard of it, changes a setting', async () => {
        const [a, b] = await two();
        await a.ask('set', DOSES, 'two doses');
        await b.ask('unheard', await a.stored());
        await b.ask('set', LOOK, 'map');
        assert.equal(await b.ask('get', DOSES), 'two doses', 'and that tab shows it now');
        assert.deepEqual(await later(await b.stored()), { doses: 'two doses', look: 'map', weight: '60 kg' });

        // And so with a line one of them took away.
        await a.ask('unheard', await b.stored());
        await a.ask('set', 'journal.weight.v1', null);
        await b.ask('unheard', await a.stored());
        await b.ask('set', DOSES, 'three doses');
        assert.deepEqual(await later(await b.stored()), { doses: 'three doses', look: 'map', weight: null });
        await Promise.all([a.close(), b.close()]);
    });

    test('hearing of the other tab’s change doesn’t undo one that is still on its way', async () => {
        const [a, b] = await two();
        await a.ask('set', DOSES, 'two doses');
        const theirs = await a.stored();
        const box = boxIn(theirs);
        await Promise.all([b.ask('set', LOOK, 'map'), b.ask('otherTab', box, theirs[box])]);
        await b.ask('set', 'journal.saved.log.v1', 'one saved');
        assert.deepEqual(await later(await b.stored()), { doses: 'two doses', look: 'map', weight: '60 kg' });
        await Promise.all([a.close(), b.close()]);
    });

    test('a box the other tab writes while this one’s is being made is taken in first', async () => {
        const store = globalThis.localStorage;
        const all = () => Object.fromEntries(Array.from({ length: store.length }, (_, i) => [store.key(i)!, store.getItem(store.key(i)!)!]));
        store.clear();
        store.setItem(DOSES, 'one dose');
        await lockOn('mine');
        const other = tab(all());
        await other.ask('open', 'mine');
        await other.ask('set', DOSES, 'two doses');
        const theirs = await other.stored();
        const box = boxIn(theirs);
        const subtle = globalThis.crypto.subtle;
        const encrypt = subtle.encrypt;
        subtle.encrypt = function (this: SubtleCrypto, ...args: Parameters<SubtleCrypto['encrypt']>) {
            subtle.encrypt = encrypt;
            store.setItem(box, theirs[box]);
            return encrypt.apply(subtle, args);
        } as SubtleCrypto['encrypt'];
        let heard = 0;
        const stop = kv.on(DOSES, () => heard++);
        kv.set(LOOK, 'map');
        await settled();
        stop();
        assert.equal(heard, 1, 'the page is told of the dose');
        assert.equal(kv.get(DOSES), 'two doses');
        assert.deepEqual(await later(all()), { doses: 'two doses', look: 'map', weight: null });
        await lockOff();
        await other.close();
    });

    test('a tab that hasn’t heard of a new lock writes nothing over what is in it', async () => {
        const [a, b] = await two();
        await a.ask('lockOff');
        await a.ask('set', DOSES, 'two doses');
        await a.ask('lockOn', 'another');
        const now = await a.stored();
        await b.ask('unheard', now);
        await b.ask('set', DOSES, 'none');
        assert.deepEqual(await b.stored(), now);
        assert.equal((await later(now, 'another')).doses, 'two doses');
        await Promise.all([a.close(), b.close()]);
    });

    test('nor over what is plain again, once the lock is off', async () => {
        const [a, b] = await two();
        await a.ask('set', DOSES, 'two doses');
        await a.ask('lockOff');
        const now = await a.stored();
        assert.equal(now[DOSES], 'two doses');
        await b.ask('unheard', now);
        await b.ask('set', DOSES, 'none');
        await b.ask('lockOff');
        assert.deepEqual(await b.stored(), now);
        await Promise.all([a.close(), b.close()]);
    });

    test('nor brings back what was erased in the other', async () => {
        const [a, b] = await two();
        await a.ask('erase');
        assert.deepEqual(await a.stored(), {});
        await b.ask('unheard', {});
        await b.ask('set', DOSES, 'two doses');
        assert.deepEqual(await b.stored(), {});
        await Promise.all([a.close(), b.close()]);
    });

    test('a box lost by itself is written again from what is open', async () => {
        const [a, b] = await two();
        const now = await a.stored();
        const box = boxIn(now);
        await a.ask('otherTab', box, null);
        await a.ask('set', LOOK, 'map');
        assert.deepEqual(await later(await a.stored()), { doses: 'one dose', look: 'map', weight: '60 kg' });
        await Promise.all([a.close(), b.close()]);
    });

    /** What the page does when it's looked at again, and a sleeping one hears nothing before. */
    const wakes = (t: Device) => t.ask('happens', 'visibilitychange').then(() => t.ask('settled'));

    test('one that slept through the lock being turned off, or off and on again, starts again and leaves it as it is', async () => {
        const locked = tab({ [DOSES]: 'one dose' });
        await locked.ask('lockOn', 'mine', 0);
        const before = await locked.stored();
        // What the other tab made of it meanwhile.
        await locked.ask('lockOff');
        await locked.ask('set', DOSES, 'two doses');
        const states: Record<string, Store> = { 'the lock off': await locked.stored() };
        await locked.ask('lockOn', 'another', 0);
        states['on again, in the same place'] = await locked.stored();
        await locked.ask('lockOff');
        await locked.ask('lockOn', 'another', 1);
        states['on again, in the other place'] = await locked.stored();
        await locked.close();

        const here: Record<string, (t: Device) => Promise<unknown>> = {
            'comes back into view': wakes,
            'changes something': t => t.ask('set', DOSES, 'none'),
            'turns the lock off': t => t.ask('lockOff'),
            'changes the code': t => t.ask('changeCode', 'mine too').catch(() => {}),
            'sets another code': t => t.ask('setOtherCode', 'empty').catch(() => {}),
        };
        await Promise.all(
            Object.entries(states).map(async ([how, now]) => {
                for (const [what, act] of Object.entries(here)) {
                    const t = tab(before);
                    await t.ask('open', 'mine');
                    await t.ask('unheard', now);
                    await act(t);
                    assert.equal(await t.ask('reloads'), 1, `${how}, and it ${what}`);
                    assert.deepEqual(await t.stored(), now, `${how}, and it ${what}`);
                    // Once is enough, whatever else it does before it goes.
                    await wakes(t);
                    await t.ask('set', LOOK, 'map');
                    assert.equal(await t.ask('reloads'), 1);
                    assert.deepEqual(await t.stored(), now);
                    await t.close();
                }
            }),
        );
        assert.equal((await later(states['on again, in the same place'], 'another')).doses, 'two doses');
        assert.equal((await later(states['on again, in the other place'], 'another')).doses, 'two doses');
    });

    test('one that slept through the lock being turned on puts nothing beside it in plain', async () => {
        const other = tab({ [DOSES]: 'one dose' });
        await other.ask('lockOn', 'mine');
        const now = await other.stored();
        for (const act of [wakes, (t: Device) => t.ask('set', DOSES, 'two doses')]) {
            const t = tab({ [DOSES]: 'one dose' });
            await t.ask('unheard', now);
            await act(t);
            assert.equal(await t.ask('reloads'), 1);
            assert.deepEqual(await t.stored(), now);
            await t.close();
        }
        await other.close();
    });

    test('at the code there is nothing to start again from, however often it’s looked at', async () => {
        const first = tab({ [DOSES]: 'one dose' });
        await first.ask('lockOn', 'mine');
        const now = await first.stored();
        const t = tab(now);
        await wakes(t);
        await t.ask('happens', 'pageshow', { persisted: true });
        await t.ask('set', DOSES, 'two doses');
        assert.equal(await t.ask('reloads'), 0);
        assert.equal(await t.ask('state'), 'locked');
        assert.deepEqual(await t.stored(), now);
        // Turned off meanwhile in the other tab: any code opens it, and it goes on.
        await first.ask('lockOff');
        await t.ask('unheard', await first.stored());
        assert.equal(await t.ask('open', 'whatever'), true);
        await t.ask('set', DOSES, 'two doses');
        assert.equal((await t.stored())[DOSES], 'two doses');
        assert.equal(await t.ask('reloads'), 0);
        await Promise.all([first.close(), t.close()]);
    });

    test('nor once everything here was erased: the page goes elsewhere by itself', async () => {
        const [a, b] = await two();
        await a.ask('erase');
        await wakes(a);
        await a.ask('set', DOSES, 'two doses');
        assert.equal(await a.ask('reloads'), 0);
        assert.deepEqual(await a.stored(), {});
        // The other tab, which is still at the box, does start again.
        await b.ask('unheard', {});
        await wakes(b);
        assert.equal(await b.ask('reloads'), 1);
        assert.deepEqual(await b.stored(), {});
        await Promise.all([a.close(), b.close()]);
    });

    test('a page come back to with Back has what was written since', async () => {
        const [a, b] = await two();
        await b.ask('happens', 'pagehide', { persisted: true });
        await a.ask('set', DOSES, 'two doses');
        await b.ask('unheard', await a.stored());
        await b.ask('happens', 'pageshow', { persisted: true });
        // Opening the box again takes it a moment.
        for (let k = 0; k < 100 && (await b.ask('get', DOSES)) !== 'two doses'; k++) await new Promise(done => setTimeout(done, 5));
        assert.deepEqual([await b.ask('get', DOSES), await b.ask('heard'), await b.ask('reloads')], ['two doses', 1, 0]);
        await Promise.all([a.close(), b.close()]);

        // Without a lock too, and it says so only of what changed.
        const plain = tab({ [DOSES]: 'one dose' });
        for (const [now, heard] of [['one dose', 0], ['two doses', 1]] as const) {
            await plain.ask('happens', 'pagehide', { persisted: true });
            await plain.ask('unheard', { [DOSES]: now });
            // Loaded anew, it has read everything already.
            await plain.ask('happens', 'pageshow', { persisted: false });
            assert.equal(await plain.ask('heard'), 0);
            await plain.ask('happens', 'pageshow', { persisted: true });
            assert.equal(await plain.ask('heard'), heard);
        }
        assert.equal(await plain.ask('reloads'), 0);
        await plain.close();
    });
}
