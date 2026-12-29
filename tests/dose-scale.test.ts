import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { amountAlong, amountAt, bandOf, namedZones } from '../src/components/IngestionForm';
import { apart } from '../src/components/LevelRail';
import { railOf } from '../src/lib/doseBands';
import type { Detail, DoseRow } from '../src/lib/data';

const ROOT = (globalThis as unknown as { __ROOT__: string }).__ROOT__;
const DATA = path.join(ROOT, 'public/data/substances');
const details = fs.readdirSync(DATA).map(f => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')) as Detail);
const rows = details.flatMap(d => d.doseRows.filter(r => r.segments).map(r => ({ at: `${d.id}, ${r.roa}`, row: r, rail: railOf(r) })));
const row = (id: string, roa = 'Oral') => details.find(d => d.id === id)!.doseRows.find(r => r.roa === roa) as DoseRow;
const named = (r: DoseRow) => namedZones(r, railOf(r)).flatMap(z => (z.name ? [z.name] : []));

test('before an amount, the log form’s scale names its levels', () => {
    assert.deepEqual(named(row('caffeine')), ['Threshold', 'Light', 'Common', 'Strong', 'Heavy', 'Extreme']);
    // A medicine has its label's doses, and no levels to name.
    assert.deepEqual(named(row('ibuprofen')), ['The label’s dose']);
    // Past its source's one level, PMMA's scale goes on without a name.
    const pmma = row('pmma');
    assert.deepEqual(named(pmma), ['Common']);
    assert.equal(namedZones(pmma, railOf(pmma)).at(-1)!.name, undefined);
});

test('every name stands over its own level’s ticks, and only once', () => {
    for (const { at, row, rail } of rows.filter(r => !r.row.label)) {
        // A level that begins where the next one does has no ticks, and isn't named.
        const names = namedZones(row, rail).filter((z, i, all) => z.name && !(all[i + 1]?.from <= z.from));
        for (const z of names) assert.equal(z.color, `var(--tier-${z.name!.toLowerCase()})`, at);
        assert.equal(new Set(names.map(z => z.name)).size, names.length, at);
    }
});

test('a place on the scale is an amount its doses could be written as', () => {
    const caffeine = railOf(row('caffeine'));
    assert.equal(amountAt(caffeine, 0), caffeine.lo);
    assert.equal(amountAt(caffeine, 1), caffeine.hi);
    // Log-spaced, as it's drawn: half way along is the middle by ratio.
    assert.ok(Math.abs(amountAt(caffeine, 0.5) - Math.sqrt(caffeine.domain[0] * caffeine.domain[1])) <= caffeine.step);
    for (const { at, row, rail } of rows) {
        let last = 0;
        for (let p = 0; p <= 1; p += 0.05) {
            const v = amountAt(rail, p);
            assert.ok(v > 0 && v >= last && v <= rail.hi, `${at} at ${p}: ${v}`);
            last = v;
        }
        // The middle of each level's run is an amount at that level.
        const zones = namedZones(row, rail);
        zones.forEach((z, i) => {
            const to = zones[i + 1]?.from ?? rail.hi;
            if (!z.name || row.label || to <= z.from) return;
            const place = Math.log(Math.sqrt(z.from * to) / rail.domain[0]) / Math.log(rail.domain[1] / rail.domain[0]);
            assert.equal(bandOf(row, amountAt(rail, place)), z.name.toLowerCase(), at);
        });
    }
});

test('the arrow keys go from one end of the scale to the other', () => {
    for (const { at, rail } of rows) {
        const [lo, hi] = [amountAt(rail, 0), amountAt(rail, 1)];
        // With no amount yet, the first press begins at the low end.
        let v = amountAlong(rail, null, 1);
        assert.equal(v, lo, at);
        let presses = 0;
        for (; v < hi && presses < 200; presses++) v = amountAlong(rail, v, 1);
        assert.equal(v, hi, at);
        for (; v > lo && presses < 400; presses++) v = amountAlong(rail, v, -1);
        assert.equal(v, lo, at);
        // At an end it stays, and an amount past the end isn't lowered by going up.
        assert.equal(amountAlong(rail, lo, -Infinity), lo, at);
        assert.equal(amountAlong(rail, hi, 1), hi, at);
        assert.equal(amountAlong(rail, hi * 4, 1), hi * 4, at);
        assert.equal(amountAlong(rail, hi * 4, -1), hi, at);
    }
});

test('names on the scale keep off each other and inside its ends', () => {
    const of = (...mids: number[]) => mids.map(mid => ({ mid, width: 30 }));
    // With room, each is centred on its own ticks.
    assert.deepEqual(apart(of(40, 100, 200), 300), [25, 85, 185]);
    // Two that would touch each give half the way, and a third they run into gives too.
    assert.deepEqual(apart(of(100, 110), 300), [72, 108]);
    assert.deepEqual(apart(of(100, 110, 141), 300), [66, 102, 138]);
    // At an end, a name comes in, and moves the next one along.
    assert.deepEqual(apart(of(5, 20, 295), 300), [0, 36, 270]);
    // Where they can't all fit, the first gives way.
    assert.deepEqual(apart(of(10, 40, 70), 80), [null, 14, 50]);
});
