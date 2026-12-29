import { data } from './setup';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { search, type Detail, type IndexEntry } from '../src/lib/data';
import { lingerHours } from '../src/lib/advice';
import { warnsAsOpioid } from '../src/lib/opioids';
// @ts-expect-error: the sync scripts use plain JavaScript
import { METHIODONE_BODY, METHIODONE_HALF_LIFE, METHIODONE_TOXICITY } from '../scripts/lib/methiodone.mjs';

/* The warning every opioid's page opens with. One left without it is the
   kind of gap that hurts someone, so the few that go without are counted. */

const index = data<IndexEntry[]>('index.json');
const byId = new Map(index.map(e => [e.id, e]));
const warns = (id: string) => {
    const e = byId.get(id);
    assert.ok(e, `${id} is in the catalogue`);
    return warnsAsOpioid(e);
};

test('an opioid’s page opens with the warning', () => {
    for (const id of ['ic-26', 'heroin', 'fentanyl', 'methadone', 'morphine', 'oxycodone', 'codeine', 'tramadol', 'buprenorphine', 'kratom', 'pst', 'loperamide'])
        assert.equal(warns(id), true, id);
});

test('every opioid judged to slow breathing has it', () => {
    const without = index.filter(e => e.category === 'Opioid' && e.traits?.includes('breathing') && !warnsAsOpioid(e)).map(e => e.id);
    assert.deepEqual(without, []);
});

test('what reverses an overdose doesn’t, nor what isn’t an opioid', () => {
    for (const id of ['naloxone', 'naltrexone', 'nalmefene', 'diprenorphine', 'lofexidine', 'alcohol', 'caffeine', 'diazepam']) assert.equal(warns(id), false, id);
    assert.equal(index.filter(e => e.category === 'Opioid' && !warnsAsOpioid(e)).length, 40);
});

test('methiodone is found by the names it goes by', () => {
    for (const q of ['1161', 'win 1161-3', 'WIN1161-3', 'ic-26', 'methiodone']) assert.equal(search(index, q)[0]?.entry.id, 'ic-26', q);
});

/* What the 2026 case reports measured in people (scripts/lib/methiodone.mjs).
   A half-life worked out from a single patient is still the only one there
   is, so the journal has to reckon with a dose for days, not for a day. */

test('methiodone’s page carries what has been measured in people', () => {
    const d = data<Detail>('substances/ic-26.json');
    assert.match(d.halfLife ?? '', /13 h/);
    assert.deepEqual(d.pharmacology?.body?.map(r => r.what), ['halfLife', 'brokenDown', 'turnsInto', 'leaves']);
    assert.equal(d.toxicity?.length, 3);
    for (const doi of ['10.1007/s00204-026-04624-4', '10.1007/s00204-026-04546-1', '10.1002/dta.70148'])
        assert.ok(d.citations?.some(c => c.url?.includes(doi)), doi);
    assert.equal(lingerHours('ic-26', d), 13 * 5);
    // A refresh rebuilds the file from TripSit and PsychonautWiki, which have
    // none of this: what it puts back has to be what the page shows now.
    assert.equal(d.halfLife, METHIODONE_HALF_LIFE);
    assert.deepEqual(d.toxicity, METHIODONE_TOXICITY);
    assert.deepEqual(d.pharmacology?.body, METHIODONE_BODY);
});
