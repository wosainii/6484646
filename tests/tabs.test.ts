import { Device, hook, isDevice, serve } from './device';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wipeDevice } from '../src/lib/kv';
import { applySavedLog, forgetRecent, getRecent, getSavedLog, getWeight, onSavedChange, pushRecent, setWeightUnit, useSaved, useWeight, type SavedLog } from '../src/lib/store';

/* The saved list, the substances looked at lately and the body weight, in two
   tabs of one browser: each shows what the other changed, and changes only
   what it's told to, never putting back the rest as it was before the other
   had written. */

const SAVED = 'journal.saved.log.v1';
const RECENT = 'journal.recent.v2';
const WEIGHT = 'journal.weight.v1';
type Store = Record<string, string>;

if (isDevice) {
    let told = 0;
    onSavedChange(() => told++);
    serve({
        star: (id: string) => hook(useSaved).toggle(id),
        unstarAll: () => hook(useSaved).clear(),
        saved: () => hook(useSaved).ids,
        // As a sync puts in the account's list.
        arrives: applySavedLog,
        log: getSavedLog,
        told: () => told,
        look: pushRecent,
        forget: forgetRecent,
        recent: getRecent,
        weigh: (kg: number) => hook(useWeight).save(kg, 'kg'),
        unit: setWeightUnit,
        weight: () => {
            const w = getWeight();
            return w && [w.kg, w.unit];
        },
        erase: wipeDevice,
    });
} else {
    /** Two tabs, and the way the one hears what the other wrote. */
    async function two(store: Store) {
        const a = new Device(import.meta.url, { store });
        const b = new Device(import.meta.url, { store });
        let was = store;
        const hears = async (to: Device, from: Device) => {
            const now = await from.stored();
            for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) if (was[k] !== now[k]) await to.ask('otherTab', k, now[k] ?? null);
            was = now;
        };
        return { a, b, hears, close: () => Promise.all([a.close(), b.close()]) };
    }

    test('a substance starred in each tab: both stay', async () => {
        const { a, b, hears, close } = await two({ [SAVED]: JSON.stringify({ caffeine: { on: true, at: 5 } }) });
        await a.ask('star', 'mdma');
        await hears(b, a);
        assert.deepEqual(await b.ask('saved'), ['mdma', 'caffeine'], 'the other tab shows it');
        assert.equal(await b.ask('told'), 0, 'which is no change of its own, to be sent to an account');
        await b.ask('star', 'lsd');
        await hears(a, b);
        assert.deepEqual(new Set(await a.ask<string[]>('saved')), new Set(['lsd', 'mdma', 'caffeine']));
        await a.ask('star', 'caffeine');
        await hears(b, a);
        assert.deepEqual(new Set(await b.ask<string[]>('saved')), new Set(['lsd', 'mdma']));
        await close();
    });

    test('nor is one lost that this tab hasn’t heard of yet', async () => {
        const { a, b, close } = await two({ [SAVED]: JSON.stringify({ caffeine: { on: true, at: 5 } }), [RECENT]: '["caffeine"]', [WEIGHT]: '{"kg":80,"unit":"kg","at":5}' });
        await a.ask('star', 'mdma');
        await a.ask('look', 'mdma');
        await a.ask('weigh', 60);
        await b.ask('unheard', await a.stored());
        await b.ask('star', 'lsd');
        await b.ask('look', 'lsd');
        await b.ask('unit', 'lb');
        assert.deepEqual(new Set(await b.ask<string[]>('saved')), new Set(['lsd', 'mdma', 'caffeine']));
        assert.deepEqual(await b.ask('recent'), ['lsd', 'mdma', 'caffeine']);
        assert.deepEqual(await b.ask('weight'), [60, 'lb']);
        // Taking them all off takes off the one it hadn't heard of as well.
        await a.ask('unheard', await b.stored());
        await a.ask('unstarAll');
        for (const e of Object.values(await a.ask<SavedLog>('log'))) assert.equal(e.on, false);
        await close();
    });

    test('a weight set in one tab, then pounds chosen in the other', async () => {
        const { a, b, hears, close } = await two({ [WEIGHT]: '{"kg":80,"unit":"kg","at":5}' });
        await a.ask('weigh', 60);
        await hears(b, a);
        assert.deepEqual(await b.ask('weight'), [60, 'kg']);
        await b.ask('unit', 'lb');
        await hears(a, b);
        assert.deepEqual(await a.ask('weight'), [60, 'lb']);
        await close();
    });

    test('what one tab erased doesn’t come back from the other', async () => {
        const { a, b, hears, close } = await two({ [SAVED]: '{"heroin":{"on":true,"at":5}}', [RECENT]: '["heroin","ketamine"]', [WEIGHT]: '{"kg":80,"unit":"kg","at":5}' });
        await a.ask('erase');
        assert.deepEqual(await a.stored(), {});
        await hears(b, a);
        assert.deepEqual([await b.ask('saved'), await b.ask('recent'), await b.ask('weight')], [[], [], null]);
        await b.ask('look', 'caffeine');
        await b.ask('star', 'caffeine');
        await b.ask('unit', 'lb');
        // The weight by its name: a bare 80 is in the time things were changed now and then.
        assert.ok(!/heroin|ketamine|kg\W+80/.test(JSON.stringify(await b.stored())));
        await close();
    });

    test('the list as it was kept once is still read, and no longer changed', async () => {
        const old = { 'journal.saved.v2': '["mdma","caffeine"]' };
        const { a, b, hears, close } = await two(old);
        assert.deepEqual(await a.ask('saved'), ['mdma', 'caffeine']);
        await a.ask('star', 'lsd');
        assert.equal((await a.stored())['journal.saved.v2'], old['journal.saved.v2']);
        await hears(b, a);
        assert.deepEqual(await b.ask('saved'), ['lsd', 'mdma', 'caffeine']);
        await close();
    });

    test('with no room in storage, what is changed holds for as long as the page is open', async () => {
        const a = new Device(import.meta.url, { store: { [SAVED]: '{"caffeine":{"on":true,"at":5}}' }, full: true });
        for (const id of ['mdma', 'lsd']) {
            await a.ask('star', id);
            await a.ask('look', id);
        }
        await a.ask('weigh', 60);
        await a.ask('unit', 'lb');
        assert.deepEqual(new Set(await a.ask<string[]>('saved')), new Set(['lsd', 'mdma', 'caffeine']));
        assert.deepEqual(await a.ask('recent'), ['lsd', 'mdma']);
        assert.deepEqual(await a.ask('weight'), [60, 'lb']);
        await a.ask('forget');
        assert.deepEqual(await a.ask('recent'), []);
        await a.close();
    });

    test('a list with nothing in it leaves nothing behind, and a longer one no more than eight', async () => {
        const a = new Device(import.meta.url);
        for (let i = 0; i < 10; i++) await a.ask('look', `s${i}`);
        assert.deepEqual(await a.ask('recent'), ['s9', 's8', 's7', 's6', 's5', 's4', 's3', 's2']);
        await a.ask('look', 's5');
        assert.deepEqual((await a.ask<string[]>('recent')).slice(0, 3), ['s5', 's9', 's8']);
        await a.ask('forget');
        assert.deepEqual(await a.stored(), {});
        await a.close();
    });
}
