import './setup';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keep } from '../src/hooks/useSame';

/* What a part of a page is drawn from stays the same thing while it says the
   same (hooks/useSame.ts), so the part isn't drawn again for nothing. */

test('a thing is kept until what it says changes', () => {
    const at = (latest: number) => [{ id: 'a', time: 1000, course: { over: 300, latest } }];
    const first = keep(undefined, at(480));
    // Made anew, with the same in it: the one that was there.
    assert.equal(keep(first, at(480)), first);
    assert.equal(keep(first, first.it), first);
    // Something in it has changed, however deep.
    const next = keep(first, at(490));
    assert.notEqual(next, first);
    assert.equal(next.it[0].course.latest, 490);
    assert.equal(keep(next, at(490)), next);
    // And back.
    assert.deepEqual(keep(next, at(480)).it, first.it);
});
