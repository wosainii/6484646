import { Device, hook, isDevice, serve } from './device';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getJournal, syncMerge, useJournal, useLevels, useOthers, useWeights, type JournalData } from '../src/lib/journal';
import { laterThan } from '../src/lib/later';
import { getPerson, mergePerson, usePerson, type Person } from '../src/lib/person';
import { getSavedLog, getWeight, mergeSaved, mergeWeight, setWeightUnit, useSaved, useWeight, type BodyWeight, type SavedLog } from '../src/lib/store';

/* Copies merge by when each thing in them last changed, as its device's clock
   had it. A computer hours behind that puts right what a phone wrote has made
   the later change all the same: it's dated after what it changes, or the
   phone's would come back over it with the next sync. */

interface All {
    journal: JournalData;
    person: Person;
    saved: SavedLog;
    weight: BodyWeight | null;
}

if (isDevice) {
    const NIGHT = 1_700_000_000_000;
    serve({
        write: () => {
            const j = hook(useJournal);
            const first = { substance: 'caffeine', name: 'Caffeine', route: 'Oral', dose: 100, unit: 'mg', estimate: false, time: NIGHT };
            j.setMeta(j.add(first).id, { note: 'fine' });
            hook(useOthers).save({ ...first, who: 'A friend' });
            hook(useWeights).add({ kg: 80, time: NIGHT });
            hook(useLevels).add({ drug: 'lithium', value: 0.6, time: NIGHT });
            const p = hook(usePerson);
            p.setMedicine('lithium', 'Lithium', true);
            p.setLimit('alcohol', { gap: 2 });
            for (const id of ['cold', 'flu']) p.saveProduct({ id, name: id, per: 'tablet', parts: [{ substance: 'paracetamol', name: 'Paracetamol', amount: 325, unit: 'mg' }] });
            hook(useSaved).toggle('caffeine');
            hook(useWeight).save(80, 'kg');
        },
        putRight: () => {
            const { ingestions, others, weights, levels } = getJournal();
            const j = hook(useJournal);
            j.update({ ...ingestions[0], dose: 50 });
            j.setMeta(ingestions[0].id, { note: 'not so fine' });
            hook(useOthers).save({ ...others![0], dose: 50 });
            hook(useWeights).update({ ...weights![0], kg: 60 });
            hook(useLevels).update({ ...levels![0], value: 0.9 });
            const p = hook(usePerson);
            p.setMedicine('lithium', 'Lithium', false);
            p.setLimit('alcohol', { gap: 7 });
            p.saveProduct({ ...getPerson().products.cold, name: 'Cold and flu' });
            p.removeProduct('flu');
            hook(useSaved).toggle('caffeine');
            hook(useWeight).save(60, 'kg');
        },
        clear: () => {
            hook(useJournal).clear();
            hook(useSaved).clear();
            hook(useWeight).clear();
        },
        pounds: () => setWeightUnit('lb'),
        all: (): All => ({ journal: getJournal(), person: getPerson(), saved: getSavedLog(), weight: getWeight() }),
    });
} else {
    /** What a phone wrote, and what a computer three hours behind then made of it. */
    async function corrected(how: string): Promise<[All, All]> {
        const phone = new Device(import.meta.url);
        await phone.ask('write');
        const computer = new Device(import.meta.url, { store: await phone.stored(), ahead: -3 * 3600_000 });
        await computer.ask(how);
        const both: [All, All] = [await phone.ask('all'), await computer.ask('all')];
        await Promise.all([phone.close(), computer.close()]);
        return both;
    }
    /** The two merged, on whichever of them it happens. */
    const merged = (a: All, b: All): All => ({
        journal: syncMerge(a.journal, b.journal),
        person: mergePerson(a.person, b.person),
        saved: mergeSaved(a.saved, b.saved),
        weight: mergeWeight(a.weight, b.weight),
    });

    test('what a computer hours behind puts right stays right on every device', async () => {
        const [phone, computer] = await corrected('putRight');
        for (const { journal, person, saved, weight } of [merged(phone, computer), merged(computer, phone)]) {
            assert.equal(journal.ingestions[0].dose, 50, 'the dose');
            assert.equal(journal.meta![journal.ingestions[0].id].note, 'not so fine', 'the session’s notes');
            assert.equal(journal.others![0].dose, 50, 'a friend’s dose');
            assert.equal(journal.weights![0].kg, 60, 'a weighing');
            assert.equal(journal.levels![0].value, 0.9, 'a blood level');
            assert.equal(person.medicines.lithium.on, false, 'a daily medicine');
            assert.equal(person.limits.alcohol.gap, 7, 'a limit');
            assert.equal(person.products.cold.name, 'Cold and flu', 'a product');
            assert.equal(person.products.flu.gone, true, 'a product taken away');
            assert.equal(saved.caffeine.on, false, 'a star');
            assert.equal(weight!.kg, 60, 'the weight');
        }
    });

    test('and what it clears stays cleared', async () => {
        const [phone, computer] = await corrected('clear');
        for (const { journal, saved, weight } of [merged(phone, computer), merged(computer, phone)]) {
            assert.deepEqual(journal.ingestions, []);
            for (const said of Object.values(journal.meta ?? {})) assert.deepEqual(Object.keys(said), ['at'], 'the notes');
            assert.equal(saved.caffeine.on, false);
            assert.equal(weight!.kg, null);
        }
    });

    test('pounds chosen on it keep the weight there is', async () => {
        const [phone, computer] = await corrected('pounds');
        for (const { weight } of [merged(phone, computer), merged(computer, phone)]) assert.deepEqual([weight!.kg, weight!.unit], [80, 'lb']);
    });

    test('a change is dated now, or just after the one before it where that is later', () => {
        assert.equal(laterThan(undefined, 1000), 1000);
        assert.equal(laterThan(null, 1000), 1000);
        assert.equal(laterThan(900, 1000), 1000);
        assert.equal(laterThan(1000, 1000), 1001);
        assert.equal(laterThan(5000, 1000), 5001);
        // A time that isn't one, from a file someone edited, is no time.
        assert.equal(laterThan(NaN, 1000), 1000);
        assert.equal(laterThan('9999' as never, 1000), 1000);
    });
}
