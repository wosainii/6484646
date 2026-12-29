import { Device, hook, isDevice, serve } from './device';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Route } from '../src/lib/routes';

/* The page an address opens (lib/router.ts), in a browser with a history of
   its own. A dose's address keeps the dose after the #, where no server is
   asked for it; the pages before and after it are found as with any other,
   and what's after another page's # is that page's own affair. */

if (isDevice) {
    const entries: { state: unknown; url: string }[] = [];
    let at = -1;
    let router: typeof import('../src/lib/router');
    const show = () => {
        const { pathname, search, hash } = new URL(entries[at].url);
        Object.assign(location, { pathname, search, hash });
        Object.assign(history, { state: entries[at].state });
    };
    const full = (url: string) => new URL(url, entries[at]?.url ?? 'https://journal.mahiro.uk/').href;
    Object.assign(history, {
        pushState: (state: unknown, _: string, url: string) => {
            entries.splice(++at, Infinity, { state, url: full(url) });
            show();
        },
        replaceState: (state: unknown, _: string, url: string) => {
            entries[at] = { state, url: full(url) };
            show();
        },
    });
    const now = () => ({ route: hook(router.useRoute), address: entries[at].url.replace('https://journal.mahiro.uk', ''), key: router.entryKey() });
    serve({
        // From outside: a link, a sticker, a reload of what an entry holds.
        open: async (url: string, state: unknown = null) => {
            entries.push({ state, url: full(url) });
            at++;
            show();
            router = await import('../src/lib/router');
            return now();
        },
        go: (r: Route, opts?: object) => {
            router.go(r, opts);
            return now();
        },
        /** Where Back or Forward lands. The page hears of it as `popstate`. */
        move: (by: number) => {
            at += by;
            show();
        },
        now,
        entry: () => entries[at],
    });
} else {
    interface Page {
        route: Route;
        address: string;
        key: string;
    }
    const DOSE: Route = { page: 'log', id: 'lithium', dose: 400, unit: 'mg', route: 'Oral' };
    const at = async (url: string, state: unknown = null) => {
        const d = new Device(import.meta.url);
        const opened = await d.ask<Page>('open', url, state);
        return {
            opened,
            go: (r: Route, opts?: object) => d.ask<Page>('go', r, opts),
            move: async (by: number) => {
                await d.ask('move', by);
                await d.ask('happens', 'popstate');
                return d.ask<Page>('now');
            },
            entry: () => d.ask<{ state: unknown; url: string }>('entry'),
            close: d.close,
        };
    };

    test('a dose’s address opens the form with the dose, as it is now and as it was', async () => {
        for (const url of ['/log#lithium/400mg/oral', '/log/lithium/400mg/oral', '/log/#lithium/400mg/oral']) {
            const b = await at(url);
            assert.deepEqual(b.opened.route, DOSE, url);
            // The form is the journal's, and takes its address's place.
            const form = await b.go({ page: 'journal' }, { replace: true });
            assert.deepEqual([form.route, form.address], [{ page: 'journal' }, '/journal']);
            await b.close();
        }
    });

    test('opened from a page here, Back goes to that page, and Forward to the dose again', async () => {
        const b = await at('/journal/d0');
        const dose = await b.go(DOSE);
        assert.deepEqual([dose.route, dose.address], [DOSE, '/log#lithium/400mg/oral']);
        assert.deepEqual((await b.move(-1)).route, { page: 'journal', session: 'd0' });
        assert.deepEqual((await b.move(1)).route, DOSE);

        // Loaded again there: the same page, and as far in.
        const { state, url } = await b.entry();
        const again = await at(url, state);
        assert.deepEqual(again.opened, dose);
        await Promise.all([b.close(), again.close()]);
    });

    test('one dose’s address after another’s is another page', async () => {
        const b = await at('/log#lithium/400mg/oral');
        const other: Route = { page: 'log', id: 'lsd', dose: 100, unit: 'µg', route: 'Sublingual' };
        const next = await b.go(other);
        assert.deepEqual(next.route, other);
        assert.notEqual(next.key, b.opened.key);
        // Where it already is, there's nowhere to go.
        assert.deepEqual(await b.go(other), next);
        assert.deepEqual((await b.move(-1)).route, DOSE);
        await b.close();
    });

    test('what is after any other page’s # isn’t part of which page it is', async () => {
        const b = await at('/watch/AAAAAAAAAAAAAAAAAAAAAA#the-key');
        assert.deepEqual(b.opened.route, { page: 'watch', id: 'AAAAAAAAAAAAAAAAAAAAAA' });
        assert.ok(!b.opened.key.includes('the-key'));
        await b.close();
        // The site's links once had the whole page there.
        const old = await at('/#/s/lsd');
        assert.deepEqual([old.opened.route, old.opened.address], [{ page: 'substance', id: 'lsd' }, '/s/lsd']);
        await old.close();
    });
}
