import './setup';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

/* The service worker (public/sw.js), with a browser's part and the site's
   played by the test. The site opens without a connection, in the newest
   build this device has met; and what's kept for that says nothing of which
   pages were opened, nor of a night someone else shared. */

const code = fs.readFileSync(path.join(globalThis.__ROOT__, 'public/sw.js'), 'utf8');
const ORIGIN = 'https://journal.mahiro.uk';
const at = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).href.slice(ORIGIN.length);

/** The site as it's deployed: every page names its build's script and says what it's of. */
class Site {
    build = 'one';
    down = false;
    /** The files that aren't there yet. */
    missing = new Set<string>();
    asked: string[] = [];
    fetch = async (r: string | { url: string }) => {
        const url = at(r);
        this.asked.push(url);
        if (this.down) throw new TypeError('Failed to fetch');
        const as = (type: string, body: string, status = 200) => new Response(body, { status, headers: { 'content-type': type } });
        const page = (status = 200) =>
            as('text/html; charset=utf-8', `<title>${url === '/' ? 'Oyama’s Journal' : `Of ${url}`}</title><link rel="canonical" href="${ORIGIN}${url}"><script src="/assets/index-${this.build}.js"></script>`, status);
        if (this.missing.has(url)) return page(404);
        if (url === '/build.json') return as('application/json', JSON.stringify({ a: { file: `assets/index-${this.build}.js`, css: [`assets/index-${this.build}.css`] }, b: { file: `assets/zh-${this.build}.js` } }));
        if (url.startsWith('/assets/')) return url.includes(`-${this.build}.`) ? as('text/javascript', url) : page(404);
        if (url.startsWith('/data/')) return as('application/json', JSON.stringify({ of: url }));
        return page();
    };
}

/** A browser that has been to the site: what it keeps, and the pages it has open. */
class Browser {
    kept = new Map<string, Map<string, Response>>();
    pages = new Map<string, string>();
    private heard: Record<string, (e: object) => void> = {};
    private n = 0;
    constructor(private site: Site) {
        this.start();
    }
    /** This version of the file, over what an earlier one kept. */
    private start() {
        const cache = (name: string) => {
            if (!this.kept.has(name)) this.kept.set(name, new Map());
            const files = this.kept.get(name)!;
            const put = async (r: string | { url: string }, res: Response) => void files.set(at(r), res);
            return {
                match: async (r: string | { url: string }) => files.get(at(r))?.clone(),
                put,
                add: async (r: string) => put(r, await this.site.fetch(r)),
                keys: async () => [...files.keys()].map(k => ({ url: ORIGIN + k })),
                delete: async (r: string | { url: string }) => files.delete(at(r)),
            };
        };
        new Function('self', 'caches', 'fetch', 'setTimeout', code)(
            {
                addEventListener: (type: string, f: (e: object) => void) => (this.heard[type] = f),
                location: { origin: ORIGIN },
                skipWaiting: async () => {},
                clients: { claim: async () => {}, get: async (id: string) => (this.pages.has(id) ? { url: this.pages.get(id) } : undefined) },
            },
            { open: async (name: string) => cache(name), keys: async () => [...this.kept.keys()], delete: async (name: string) => this.kept.delete(name) },
            (r: string | { url: string }) => this.site.fetch(r),
            // How long it's patient with the network: nothing for the test to wait for.
            (f: () => void, ms: number, ...args: []) => setTimeout(f, ms, ...args).unref(),
        );
    }
    private async event(type: string, e: object) {
        const waits: Promise<unknown>[] = [];
        let answer: Promise<Response> | undefined;
        this.heard[type]({ ...e, waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<Response>) => (answer = p) });
        const got = await answer;
        await Promise.all(waits);
        return got!;
    }
    async install() {
        await this.event('install', {});
        await this.event('activate', {});
    }
    /** Opens a page, and says what it got; `asks` for the page's own requests. */
    async open(url: string) {
        const res = await this.event('fetch', { request: { url: ORIGIN + url, method: 'GET', mode: 'navigate' }, clientId: '' });
        const id = `page-${++this.n}`;
        this.pages.set(id, ORIGIN + url);
        return { html: await res.text(), asks: (file: string) => this.event('fetch', { request: { url: ORIGIN + file, method: 'GET', mode: 'cors' }, clientId: id }), close: () => this.pages.delete(id) };
    }
    /** The names of all it keeps. */
    files = () => [...this.kept.values()].flatMap(m => [...m.keys()]).sort();
    /** The page it opens without a connection. */
    front = async () => (await this.kept.get('journal-shell-v1')!.get('/')!.clone().text());
}
const SEARCH = ['/data/combos.json', '/data/curves.json', '/data/index.json'];
const files = (build: string) => ['/', `/assets/index-${build}.css`, `/assets/index-${build}.js`, `/assets/zh-${build}.js`];

test('the page kept is the front page, whichever was opened', async () => {
    const site = new Site();
    const b = new Browser(site);
    await b.install();
    assert.deepEqual(b.files(), [...files('one'), ...SEARCH].sort());
    site.asked.length = 0;
    for (const url of ['/s/heroin', '/journal', '/mix/mdma+tramadol', '/?substance=lsd']) assert.match((await b.open(url)).html, new RegExp(`Of ${url.replace(/[+?]/g, '\\$&')}<`));
    // Nothing is asked for beyond the page itself.
    assert.deepEqual(site.asked, ['/s/heroin', '/journal', '/mix/mdma+tramadol', '/?substance=lsd']);
    assert.match(await b.front(), /Oyama’s Journal/);
    assert.ok(!/heroin|mdma/.test(await b.front()));

    // Without a connection it opens them all.
    site.down = true;
    for (const url of ['/', '/s/heroin', '/emergency']) assert.match((await b.open(url)).html, /Oyama’s Journal.*index-one\.js/);
});

test('the one an older version kept under another page’s title goes with the next', async () => {
    const site = new Site();
    const b = new Browser(site);
    b.kept.set('journal-shell-v1', new Map([['/', await site.fetch('/s/heroin')], ['/assets/index-one.js', new Response('kept')]]));
    await b.install();
    assert.match(await b.front(), /Oyama’s Journal/);
    assert.equal(await b.kept.get('journal-shell-v1')!.get('/assets/index-one.js')!.text(), 'kept', 'what is the same isn’t fetched again');
});

test('a new build is kept whole from whichever page is opened first, and the one before goes', async () => {
    for (const url of ['/', '/s/heroin', '/watch/AAAAAAAAAAAAAAAAAAAAAA']) {
        const site = new Site();
        const b = new Browser(site);
        await b.install();
        site.build = 'two';
        assert.match((await b.open(url)).html, /index-two\.js/);
        assert.deepEqual(b.files(), [...files('two'), ...SEARCH].sort(), url);
        assert.match(await b.front(), /Oyama’s Journal.*index-two\.js/);
        site.down = true;
        assert.match((await b.open('/journal')).html, /index-two\.js/);
        assert.equal(await (await (await b.open('/journal')).asks('/assets/zh-two.js')).text(), '/assets/zh-two.js');
    }
});

test('a build that can’t be had whole leaves the one before as it was', async () => {
    for (const missing of ['/assets/zh-two.js', '/']) {
        const site = new Site();
        const b = new Browser(site);
        await b.install();
        site.build = 'two';
        site.missing.add(missing);
        await b.open('/s/heroin');
        assert.match(await b.front(), /index-one\.js/, missing);
        for (const f of files('one')) assert.ok(b.files().includes(f), f);
        // It's tried again with the next page.
        site.missing.clear();
        await b.open('/s/lsd');
        assert.match(await b.front(), /index-two\.js/);
    }
});

test('where the front page is still the old build’s, that one stays kept', async () => {
    // In the minutes a deploy takes to reach everywhere, two pages can be of two builds.
    const site = new Site();
    const b = new Browser(site);
    await b.install();
    const real = site.fetch;
    site.fetch = async r => {
        site.build = at(r) === '/s/heroin' ? 'two' : 'one';
        return real(r);
    };
    await b.open('/s/heroin');
    assert.match(await b.front(), /index-one\.js/);
    assert.deepEqual(b.files(), [...files('one'), ...SEARCH].sort());
});

test('someone else’s night leaves nothing of what they took on the watcher’s device', async () => {
    const site = new Site();
    const b = new Browser(site);
    await b.install();
    const theirs = await b.open('/watch/AAAAAAAAAAAAAAAAAAAAAA?lang=en');
    for (const file of ['/data/substances/heroin.json', '/data/structures/12.json', '/data/index.json', '/data/combos.json']) assert.deepEqual(await (await theirs.asks(file)).json(), { of: file });
    assert.deepEqual(b.files(), [...files('one'), ...SEARCH].sort());

    // Nor when their page is gone by the time the file comes.
    let arrive = () => {};
    const late = new Promise<void>(done => (arrive = done));
    const real = site.fetch;
    site.fetch = async r => (await late, real(r));
    const asking = theirs.asks('/data/substances/ketamine.json');
    await new Promise(done => setTimeout(done, 5));
    theirs.close();
    arrive();
    await asking;
    site.fetch = real;
    assert.ok(!b.files().some(f => /heroin|ketamine/.test(f)));

    // What the reader opens for themself is kept, and answers either page offline.
    const mine = await b.open('/s/heroin');
    await mine.asks('/data/substances/heroin.json');
    assert.ok(b.files().includes('/data/substances/heroin.json'));
    site.down = true;
    const again = await b.open('/watch/AAAAAAAAAAAAAAAAAAAAAA');
    assert.deepEqual(await (await again.asks('/data/substances/heroin.json')).json(), { of: '/data/substances/heroin.json' });
});

test('accounts and shared nights are none of its business', async () => {
    const b = new Browser(new Site());
    await b.install();
    const page = await b.open('/watch/AAAAAAAAAAAAAAAAAAAAAA');
    for (const url of ['/api/watch/AAAAAAAAAAAAAAAAAAAAAA', '/api/vault', '/version.json', '/build.json']) assert.equal(await page.asks(url), undefined, url);
});
