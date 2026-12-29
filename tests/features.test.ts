import './setup';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FEATURES, featureOn, setFeature } from '../src/lib/features';

// Where every setting is kept, each with when it was chosen (lib/prefs.ts).
const kept = () => {
    const log = JSON.parse(localStorage.getItem('journal.prefs.v1') ?? '{}') as Record<string, { v: unknown; at: number }>;
    return Object.fromEntries(Object.entries(log).map(([id, c]) => [id, c.v]));
};

test('three features wait to be turned on, the shade after a curve among them', () => {
    const all = FEATURES.flatMap(g => g.items.map(i => i.id));
    assert.deepEqual(
        all.filter(f => !featureOn(f)),
        ['together', 'shade', 'levels'],
    );
});

test('a feature turned on stays on, and one never touched leaves nothing behind', () => {
    setFeature('shade', false);
    assert.deepEqual(kept(), {}, 'it was off already');
    setFeature('shade', true);
    assert.equal(featureOn('shade'), true);
    assert.deepEqual(kept(), { 'feature.shade': true });
    // Put back as it was, it is kept as off: another device has to hear of it.
    setFeature('shade', false);
    assert.equal(featureOn('shade'), false);
    assert.deepEqual(kept(), { 'feature.shade': false });
    // One that's on to begin with is the other way round.
    setFeature('limits', false);
    assert.equal(featureOn('limits'), false);
    assert.deepEqual(kept(), { 'feature.shade': false, 'feature.limits': false });
    setFeature('limits', true);
    assert.equal(featureOn('limits'), true);
});
