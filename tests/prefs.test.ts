import { Device, isDevice, serve } from './device';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PICTURE_PARTS } from '../src/components/PictureExport';
import { FEATURES } from '../src/lib/features';
import { cleanPrefs, getPrefs, mergePrefs, pref, prefsFor, setPrefs, type Prefs, type PrefLog } from '../src/lib/prefs';

/* The settings, in one line, each with when it was chosen. What a reader
   chose has to hold from one visit to the next and come out the same on
   every device, whichever of them speaks first; and nothing that isn't a
   setting's value may become one. */

const KEY = 'journal.prefs.v1';

if (isDevice) serve({ choose: (v: Partial<Prefs>) => setPrefs(v), settings: getPrefs, is: (id: keyof Prefs) => pref(id) });
else {
    const device = (opts: ConstructorParameters<typeof Device>[1] = {}) => new Device(import.meta.url, opts);
    const kept = async (d: Device) => JSON.parse((await d.stored())[KEY] ?? 'null') as PrefLog | null;

    test('of two devices’ choices the one made last holds, and the account’s on a tie', () => {
        const here: PrefLog = { 'journal.look': { v: 'map', at: 30 }, 'journal.mark': { v: 'ring', at: 10 }, 'cats.style': { v: 'blue', at: 5 }, address: { v: true, at: 7 } };
        const there: PrefLog = { 'journal.look': { v: 'calendar', at: 20 }, 'journal.mark': { v: 'solid', at: 40 }, 'cats.style': { v: 'pink', at: 5 }, 'feature.levels': { v: true, at: 3 } };
        assert.deepEqual(mergePrefs(here, there), {
            'journal.look': { v: 'map', at: 30 },
            // Back to how it was at first, chosen later: that is a choice too.
            'journal.mark': { v: 'solid', at: 40 },
            'cats.style': { v: 'pink', at: 5 },
            // Chosen on one of the two only.
            address: { v: true, at: 7 },
            'feature.levels': { v: true, at: 3 },
        });
        assert.deepEqual(mergePrefs(here, undefined), here);
        assert.deepEqual(mergePrefs({}, there), there);
    });

    test('however copies are put together, they come out the same', () => {
        const looks = ['list', 'calendar', 'map'] as const;
        const styles = ['flag', 'blue', 'pink'] as const;
        let at = 0;
        const some = (): PrefLog => {
            const one: PrefLog = {};
            if (Math.random() < 0.7) one['journal.look'] = { v: looks[Math.floor(Math.random() * 3)], at: ++at };
            if (Math.random() < 0.7) one['cats.style'] = { v: styles[Math.floor(Math.random() * 3)], at: ++at };
            if (Math.random() < 0.7) one['feature.shade'] = { v: Math.random() < 0.5, at: ++at };
            return one;
        };
        for (let i = 0; i < 300; i++) {
            const [a, b, c] = [some(), some(), some()];
            const all = mergePrefs(a, mergePrefs(b, c));
            assert.deepEqual(mergePrefs(mergePrefs(a, b), c), all);
            assert.deepEqual(mergePrefs(c, mergePrefs(a, b)), all);
            assert.deepEqual(mergePrefs(all, b), all);
            assert.deepEqual(mergePrefs(b, all), all);
        }
    });

    test('what isn’t a setting, or can’t be its value, is dropped', () => {
        const good = { 'journal.look': { v: 'map', at: 5 }, 'christmas.off': { v: 2026, at: 5 }, 'cats.on': { v: false, at: 5 } };
        assert.deepEqual(cleanPrefs(good), good);
        const bad = {
            'journal.look': { v: 'kanban', at: 5 },
            'journal.mark': { v: true, at: 5 },
            'cats.on': { v: 'false', at: 5 },
            'cats.style': { v: 'constructor', at: 5 },
            'christmas.off': { v: 2026.5, at: 5 },
            'christmas.hat': { v: ['holly'], at: 5 },
            'picture.title': { v: null, at: 5 },
            'picture.theme': 'dark',
            address: null,
            'feature.now': { at: 5 },
            // Never a setting, or no longer one.
            'feature.nothing': { v: true, at: 5 },
            'picture.style': { v: 'dial', at: 5 },
            theme: { v: 'dark', at: 5 },
            constructor: { v: true, at: 5 },
            ...JSON.parse('{"__proto__": {"v": true, "at": 5}}'),
            // No such time.
            'feature.shade': { v: true, at: 0 },
            'feature.levels': { v: true, at: -4 },
            'feature.together': { v: true, at: '5' },
            'feature.limits': { v: false, at: Infinity },
            'feature.medicines': { v: false, at: NaN },
            'feature.patterns': { v: false, at: 9e15 },
            'feature.products': { v: false },
        };
        assert.deepEqual(cleanPrefs(bad), {});
        for (const nothing of [null, undefined, 'x', 3, [], [{ v: true, at: 5 }], {}]) assert.deepEqual(cleanPrefs(nothing), {});
        // Whatever else came with a choice stays behind.
        assert.deepEqual(cleanPrefs({ address: { v: true, at: 5, by: 'x' } }), { address: { v: true, at: 5 } });
    });

    test('a choice a later version made, and this one can’t read, isn’t answered with an older one', () => {
        const theirs = { 'journal.look': { v: 'river', at: 50 }, 'cats.style': { v: 'tabby', at: 50 }, address: { v: true, at: 50 } };
        const ours: PrefLog = { 'journal.look': { v: 'map', at: 40 }, 'cats.style': { v: 'blue', at: 60 }, address: { v: false, at: 10 } };
        assert.deepEqual(prefsFor(theirs, ours), {
            // Newer than theirs, so it is what was chosen last.
            'cats.style': { v: 'blue', at: 60 },
            // One this version can read is left to the merge.
            address: { v: false, at: 10 },
        });
        assert.deepEqual(prefsFor(undefined, ours), ours);
        // Chosen in the same instant: the account's stands, read or not.
        assert.deepEqual(prefsFor({ 'journal.look': { v: 'river', at: 40 } }, { 'journal.look': { v: 'map', at: 40 } }), {});
    });

    test('every feature and every part of a picture has a setting', () => {
        const ids = [...FEATURES.flatMap(g => g.items.map(i => `feature.${i.id}`)), ...PICTURE_PARTS.map(p => `picture.${p}`)];
        const all = Object.fromEntries(ids.map(id => [id, { v: true, at: 1 }]));
        assert.deepEqual(cleanPrefs(all), all);
    });

    test('a choice is kept for the next visit, and one that changes nothing isn’t kept', async () => {
        const a = device();
        assert.deepEqual(await a.stored(), {}, 'with nothing chosen, nothing is written');
        await a.ask('choose', { 'journal.look': 'list', 'cats.on': true });
        assert.deepEqual(await a.stored(), {}, 'nor when what is chosen is what it is');
        const before = Date.now();
        await a.ask('choose', { 'journal.look': 'map', 'christmas.off': 2026 });
        const line = (await kept(a))!;
        assert.equal(line['journal.look']!.v, 'map');
        assert.ok(line['journal.look']!.at >= before && line['journal.look']!.at <= Date.now());
        const b = device({ store: await a.stored() });
        assert.equal(await b.ask('is', 'journal.look'), 'map');
        assert.equal(await b.ask('is', 'christmas.off'), 2026);
        // Back to the list: kept as a choice, since other devices have to hear of it.
        await b.ask('choose', { 'journal.look': 'list' });
        const back = (await kept(b))!['journal.look']!;
        assert.equal(back.v, 'list');
        assert.ok(back.at > line['journal.look']!.at);
        // What isn't its value isn't taken from the site's own code either.
        await b.ask('choose', { 'journal.look': 'kanban' });
        assert.equal(await b.ask('is', 'journal.look'), 'list');
        await Promise.all([a.close(), b.close()]);
    });

    test('a device whose clock runs ahead doesn’t win for ever', async () => {
        const ahead = device({ ahead: 400 * 86400_000 });
        await ahead.ask('choose', { 'journal.mark': 'ring' });
        const other = device({ store: await ahead.stored() });
        assert.equal(await other.ask('is', 'journal.mark'), 'ring');
        await other.ask('choose', { 'journal.mark': 'solid' });
        const merged = mergePrefs((await kept(ahead))!, (await kept(other))!);
        assert.equal(merged['journal.mark']!.v, 'solid');
        await Promise.all([ahead.close(), other.close()]);
    });

    test('a choice made in another tab is taken up, and not undone by the next one here', async () => {
        const tab = device();
        await tab.ask('choose', { address: true });
        const theirs = { ...(await kept(tab))!, 'cats.style': { v: 'pink', at: Date.now() } };
        await tab.ask('otherTab', KEY, JSON.stringify(theirs));
        assert.equal(await tab.ask('is', 'cats.style'), 'pink');
        await tab.ask('choose', { 'journal.look': 'calendar' });
        const line = (await kept(tab))!;
        assert.deepEqual(Object.keys(line).sort(), ['address', 'cats.style', 'journal.look']);
        await tab.close();
    });

    const BEFORE = {
        'journal.features.v1': '{"together":false,"limits":true,"shade":true,"nothing":true}',
        'journal.picture-style.v1': 'dial',
        'journal.picture-look.v1': '{"off":["rating","times","theme","nothing"],"theme":"dark"}',
        'journal.look.v1': 'calendar',
        'app-session-mark': 'ring',
        'app-cn-doses': 'shown',
        'app-site-address': 'on',
        'app-christmas': 'off-2026',
        'app-christmas-parts': '{"hat":"slouch","lights":true,"snow":false,"tree":true}',
        'app-pixel-cats': 'false',
        'app-pixel-cat-style': 'blue',
    };
    const AFTER = {
        // Kept as "limits: true, turned off"; "shade: true" says only what it starts as.
        'feature.together': true,
        'feature.limits': false,
        'picture.theme': 'dark',
        'picture.rating': false,
        'picture.times': false,
        'journal.look': 'calendar',
        'journal.mark': 'ring',
        'doses.cn': true,
        address: true,
        'christmas.off': 2026,
        'christmas.hat': 'slouch',
        'christmas.snow': false,
        'cats.on': false,
        'cats.style': 'blue',
    };

    test('settings from before they were kept together are brought over once, older than any choice', async () => {
        const others = { 'journal.theme.v2': '"dark"', 'journal.lang.v1': '"zh-Hans"', 'journal.quiet.v1': '{"name":"Notes"}' };
        const a = device({ store: { ...BEFORE, ...others } });
        const stored = await a.stored();
        assert.deepEqual(Object.keys(stored).sort(), [...Object.keys(others), KEY].sort(), 'the old lines are gone, and what the page needs first stays');
        assert.deepEqual(await kept(a), Object.fromEntries(Object.entries(AFTER).map(([id, v]) => [id, { v, at: 1 }])));

        // Someone who left everything as it was has nothing to bring.
        const plain = device({ store: { 'app-pixel-cats': 'true', 'app-pixel-cat-style': 'flag', 'journal.picture-style.v1': 'lines', 'app-christmas-parts': '{"hat":"holly"}' } });
        assert.deepEqual(await plain.stored(), {});

        // One already chosen since isn't undone by an older version's line,
        // and a line with something else in it is only cleared away.
        const later = device({ store: { [KEY]: '{"journal.look":{"v":"map","at":900}}', 'journal.look.v1': 'calendar', 'app-session-mark': 'ring', 'journal.features.v1': '{oops', 'app-christmas': 'off-soon', 'app-pixel-cat-style': 'tabby' } });
        assert.deepEqual(await later.stored(), { [KEY]: '{"journal.look":{"v":"map","at":900},"journal.mark":{"v":"ring","at":1}}' });
        await Promise.all([a.close(), plain.close(), later.close()]);
    });

    test('a picture was once drawn one of two ways: which is let go, and the rest of its look is kept', async () => {
        // Kept in a line of its own, as the version before has it.
        const alone = device({ store: { 'journal.picture-style.v1': 'dial' } });
        assert.deepEqual(await alone.stored(), {});
        const look = device({ store: { 'journal.picture-style.v1': 'dial', 'journal.picture-look.v1': '{"off":["rating"],"theme":"dark"}' } });
        assert.deepEqual(Object.keys(await look.stored()), [KEY]);
        assert.deepEqual(await kept(look), { 'picture.theme': { v: 'dark', at: 1 }, 'picture.rating': { v: false, at: 1 } });
        // Kept with the other settings: read without it, and gone from the line with the next choice.
        const had = device({ store: { [KEY]: '{"picture.style":{"v":"dial","at":900},"picture.theme":{"v":"dark","at":900}}' } });
        assert.deepEqual(await had.ask('settings'), { 'picture.theme': { v: 'dark', at: 900 } });
        await had.ask('choose', { 'picture.rating': false });
        assert.deepEqual(Object.keys((await kept(had))!).sort(), ['picture.rating', 'picture.theme']);
        await Promise.all([alone, look, had].map(d => d.close()));
    });

    test('with no room to bring them over, the old lines stay, and the settings hold all the same', async () => {
        const full = device({ store: BEFORE, full: true });
        assert.deepEqual(await full.stored(), BEFORE);
        for (const [id, v] of Object.entries(AFTER)) assert.equal(await full.ask('is', id), v, id);
        await full.ask('choose', { 'journal.look': 'map' });
        assert.equal(await full.ask('is', 'journal.look'), 'map');
        await full.close();
    });
}
