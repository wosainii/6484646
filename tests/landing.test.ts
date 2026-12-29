import './setup';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyJournal, sessionWith, type Ingestion, type JournalData, type OtherDose } from '../src/lib/journal';
import { landing } from '../src/lib/scroll';

/* After a dose is logged the reader is taken to it (goToDose, lib/scroll.ts):
   which session's page it's on, and how far down that page. */

const HOUR = 3600_000;
const T = 1_700_000_000_000;
const dose = (id: string, hours: number, over: Partial<Ingestion> = {}): Ingestion => ({
    id,
    substance: 'caffeine',
    name: 'Caffeine',
    route: 'Oral',
    dose: 100,
    unit: 'mg',
    estimate: false,
    time: T + hours * HOUR,
    at: T,
    ...over,
});
const other = (id: string, hours: number): OtherDose => ({ ...dose(id, hours), who: 'Sam' });
const journal = (ingestions: Ingestion[], others: OtherDose[] = []): JournalData => ({ ...emptyJournal(), ingestions, others });
const sessionId = (d: JournalData, id: string) => sessionWith(d, id)?.id;

/** Two evenings, two days apart. */
const first = [dose('a1', 0), dose('a2', 3)];
const second = [dose('b1', 48), dose('b2', 50)];

test('a dose joins the session it was taken in', () => {
    assert.equal(sessionId(journal([...first, ...second, dose('new', 51)]), 'new'), 'b1');
});

test('one for an earlier day is in that day’s session, not in the one showing', () => {
    assert.equal(sessionId(journal([...first, ...second, dose('new', 4)]), 'new'), 'a1');
});

test('one far from any other, or that starts a new session, is in its own', () => {
    assert.equal(sessionId(journal([...first, ...second, dose('new', 24)]), 'new'), 'new');
    assert.equal(sessionId(journal([...first, ...second, dose('new', 51, { fresh: true })]), 'new'), 'new');
});

test('a new session begun in the middle of one takes the later doses with it', () => {
    const d = journal([...second, dose('new', 49, { fresh: true })]);
    assert.equal(sessionId(d, 'b1'), 'b1');
    assert.equal(sessionId(d, 'new'), 'new');
    assert.equal(sessionId(d, 'b2'), 'new');
});

test('one from before a session’s first gives the session its own name, and the old one still leads there', () => {
    const d = journal([...first, ...second, dose('new', 47)]);
    assert.equal(sessionId(d, 'new'), 'new');
    assert.equal(sessionId(d, 'b1'), 'new');
    assert.deepEqual(sessionWith(d, 'b1')?.ingestions.map(i => i.id), ['new', 'b1', 'b2']);
});

test('one between two sessions can make them one', () => {
    const d = journal([dose('a', 0), dose('b', 20), dose('new', 10)]);
    assert.equal(sessionId(d, 'new'), 'a');
    assert.equal(sessionId(d, 'b'), 'a');
});

test('a substance typed in by hand is found like any other', () => {
    assert.equal(sessionId(journal([...second, dose('new', 51, { substance: '感冒灵', name: '感冒灵', dose: undefined })]), 'new'), 'b1');
});

test('a product’s ingredients are in one session, its first a new one’s first', () => {
    const d = journal([...second, dose('p1', 51, { fresh: true }), dose('p2', 51, { time: T + 51 * HOUR + 1 }), dose('p3', 51, { time: T + 51 * HOUR + 1 })]);
    for (const id of ['p1', 'p2', 'p3']) assert.equal(sessionId(d, id), 'p1');
});

test('someone else’s dose is in the session it was taken during', () => {
    const at = (hours: number) => sessionId(journal([...first, ...second], [other('sam', hours)]), 'sam');
    assert.equal(at(1), 'a1');
    // Up to an hour before one's own first, and on until an hour before the next session.
    assert.equal(at(47.5), 'b1');
    assert.equal(at(46), 'a1');
    assert.equal(at(60), 'b1');
});

test('someone else’s from before any session, or a dose that’s gone, is on no page', () => {
    assert.equal(sessionId(journal(first, [other('sam', -5)]), 'sam'), undefined);
    assert.equal(sessionId(journal([], [other('sam', 0)]), 'sam'), undefined);
    assert.equal(sessionId(journal(first), 'gone'), undefined);
});

/* A phone's page: 844 px, the title over its first 80 and the tabs over its last 106. */
const phone = { height: 844, above: 80, below: 106, end: 1600 };
const onScreen = (top: number, at: number) => top - landing({ top, height: 70 }, phone, at);

test('a page stays where it is when the row is clear of both bars there', () => {
    assert.equal(landing({ top: 500, height: 70 }, phone, 0), 0);
    assert.equal(landing({ top: 700, height: 70 }, phone, 400), 400);
});

test('else the row comes to the middle of what the bars leave', () => {
    // Under the tabs, below the screen, and above it.
    for (const [top, at] of [[700, 0], [1500, 0], [600, 900]]) assert.equal(onScreen(top, at), (80 + 844 - 106) / 2 - 35);
    // Only just under the title.
    assert.equal(onScreen(1000, 940), 374);
});

test('a page goes no further than its ends', () => {
    assert.equal(landing({ top: 2300, height: 70 }, phone, 0), 1600);
    assert.equal(landing({ top: 90, height: 70 }, phone, 300), 0);
    // One that has got shorter, as the form in it closed.
    assert.equal(landing({ top: 300, height: 70 }, { ...phone, end: 150 }, 700), 150);
    assert.equal(landing({ top: 300, height: 70 }, { ...phone, end: -40 }, 700), 0);
});

test('a row taller than the screen is shown from its top', () => {
    assert.equal(1000 - landing({ top: 1000, height: 900 }, phone, 0), 80);
});
