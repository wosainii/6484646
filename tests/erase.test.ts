import './setup';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kv, lockOn, wipeDevice } from '../src/lib/kv';

/* Erasing everything on this device: all of it goes, and nothing on its way
   when it was erased comes back after. The last thing a page does, so it's
   in a file of its own. */

test('nothing is left, and nothing comes back', async () => {
    const store = globalThis.localStorage;
    const keys = () => Array.from({ length: store.length }, (_, i) => store.key(i)!);
    store.clear();
    store.setItem('journal.log.v1', '{"v":1}');
    await lockOn('mine');
    // What isn't in the box, of this version and of the ones before it.
    for (const k of ['journal.theme.v2', 'journal-onboarding-seen', 'app-christmas', 'app-christmas-parts', 'app-cn-doses', 'app-pixel-cats', 'app-session-mark', 'app-site-address']) store.setItem(k, 'x');
    // A change on its way into the box as everything is erased.
    kv.set('journal.log.v1', '{"v":1,"ingestions":[]}');
    await wipeDevice();
    assert.deepEqual(keys(), []);
    // A sync that ends after it, in the moment before the page goes.
    kv.set('journal.log.v1', '{"v":1,"ingestions":[1]}');
    kv.set('journal.account.v1', '{"token":"t"}');
    await new Promise(done => setTimeout(done, 30));
    assert.deepEqual(keys(), []);
    assert.equal(kv.get('journal.log.v1'), null);
});
