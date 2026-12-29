import './setup';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { SAFER_TOPICS, href, type Route } from '../src/lib/routes';
import worker from '../worker/index';
import { ANSWER_HEADERS, FEATURES, PAGE_CACHE, PAGE_HEADERS, POLICY } from '../worker/security';

/* What the site tells browsers about its own pages (worker/security.ts),
   held to what the site really is: the scripts in index.html, everything the
   app loads, and every feature of the device it uses. A mistake here either
   lets something in, or stops something that should work, and only on the
   built site: the dev server sends none of this. */

const root = (file: string) => path.join(globalThis.__ROOT__, file);
const read = (file: string) => fs.readFileSync(root(file), 'utf8');
const html = read('index.html');

/* ── the build's own headers (public/_headers) ──────────────────────── */

interface Rule {
    set: [string, string][];
    off: string[];
}
const rules = new Map<string, Rule>();
{
    let at: Rule | undefined;
    for (const line of read('public/_headers').split('\n')) {
        if (!line.trim() || line.trim().startsWith('#')) continue;
        if (!/^\s/.test(line)) {
            assert.ok(!rules.has(line.trim()), `one block for ${line.trim()}`);
            rules.set(line.trim(), (at = { set: [], off: [] }));
        } else if (line.trim().startsWith('! ')) at!.off.push(line.trim().slice(2).toLowerCase());
        else {
            const cut = line.indexOf(':');
            at!.set.push([line.slice(0, cut).trim().toLowerCase(), line.slice(cut + 1).trim()]);
        }
    }
}
/** What a file at `at` is sent with, as Cloudflare works it out: every rule
 *  that matches, in byte order of their patterns, each taking off before it
 *  sets, and two values of one header joined. */
function sentWith(at: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const pattern of [...rules.keys()].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))) {
        const whole = new RegExp(`^${pattern.split('*').map(s => s.replace(/[.\\+?^${}()|[\]]/g, '\\$&')).join('.*')}$`);
        if (!whole.test(at)) continue;
        for (const name of rules.get(pattern)!.off) delete out[name];
        for (const [name, value] of rules.get(pattern)!.set) out[name] = name in out ? `${out[name]}, ${value}` : value;
    }
    return out;
}

test('the files of the build are sent with what the Worker sends its pages with', () => {
    assert.deepEqual(Object.fromEntries(rules.get('/*')!.set), PAGE_HEADERS);
    for (const line of read('public/_headers').split('\n')) assert.ok(line.length <= 2000, 'Cloudflare reads 2,000 characters of a line');
    for (const at of ['/assets/index-abc.js', '/data/index.json', '/sw.js', '/safer', '/no-such-page']) {
        const { 'cache-control': _, ...rest } = sentWith(at);
        assert.deepEqual(rest, PAGE_HEADERS, at);
    }
});

test('cards and icons may be shown in other places, and nothing else changes for them', () => {
    for (const at of ['/og/site.png', '/og/report/rp-74.png', '/favicon.png', '/favicon.ico', '/apple-touch-icon.png'])
        assert.deepEqual(sentWith(at), { ...PAGE_HEADERS, 'cross-origin-resource-policy': 'cross-origin' }, at);
});

test('every page says not to be rewritten on the way, and only pages do', () => {
    const wrangler = JSON.parse(read('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, '')) as { assets: { run_worker_first: string[] } };
    const first = wrangler.assets.run_worker_first;
    const throughWorker = (at: string) => first.some(p => (p.endsWith('/*') ? at.startsWith(p.slice(0, -1)) : p === at));
    // One address, at least, for every page there is.
    const pages: Route[] = [
        { page: 'home' },
        { page: 'substance', id: 'lsd' },
        { page: 'substance', id: 'lsd', structure: true },
        { page: 'report', id: 'rp-74' },
        { page: 'mix', ids: [] },
        { page: 'mix', ids: ['mdma', 'tramadol'] },
        { page: 'kind', category: 'psychedelic' },
        { page: 'browse' },
        { page: 'saved' },
        { page: 'emergency' },
        { page: 'safer' },
        ...SAFER_TOPICS.map((topic): Route => ({ page: 'safer', topic })),
        { page: 'structures' },
        { page: 'now' },
        { page: 'watch', id: 'x' },
        { page: 'log' },
        { page: 'log', id: 'caffeine', dose: 100, unit: 'mg' },
        { page: 'journal' },
        { page: 'journal', view: 'log' },
        { page: 'settings' },
        { page: 'settings', sub: 'account' },
    ];
    const named = new Set([...read('src/lib/routes.ts').matchAll(/^ {4}\| \{ page: '(\w+)'/gm)].map(m => m[1]));
    assert.ok(named.size > 10);
    for (const page of named) assert.ok(pages.some(p => p.page === page), `a new page, ${page}: give it an address here`);
    // As a browser asks for them, which is up to the #; and a dose's as its links had it before.
    for (const at of [...pages.map(p => href(p).split('#')[0]), '/log/caffeine/100mg/oral'])
        if (!throughWorker(at)) assert.equal(sentWith(at)['cache-control'], PAGE_CACHE, `${at} doesn’t go through the Worker: it needs its own line in public/_headers`);
    // Said of a script or the catalogue, it would only switch compression off.
    for (const at of ['/assets/index-abc.js', '/assets/index-abc.css', '/data/index.json', '/data/substances/lsd.json', '/sw.js']) assert.equal(sentWith(at)['cache-control'], undefined, at);
});

/* ── index.html ─────────────────────────────────────────────────────── */

/** The scripts written into a page, each as a policy names it. */
const inlineOf = (page: string) =>
    [...page.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)].filter(m => !/\ssrc=/.test(m[1] ?? '')).map(m => `'sha256-${createHash('sha256').update(m[2]).digest('base64')}'`);
const named = POLICY['script-src'].filter(s => s.startsWith("'sha"));

test('the policy names the scripts written in index.html, and no others', () => {
    const inline = inlineOf(html);
    assert.equal(inline.length, 2);
    assert.deepEqual(
        named,
        inline,
        `A script in index.html changed, and the policy would stop it. In worker/security.ts (INLINE) and public/_headers the hashes should be:\n${inline.join('\n')}`,
    );
});

test('and the build leaves them as they’re written', async () => {
    // The page alone, through the same build: one that rewrote what's in
    // these scripts would put them out of the policy.
    const { build } = (await import(pathToFileURL(root('node_modules/vite/dist/node/index.js')).href)) as typeof import('vite');
    const at = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'journal-page-'));
    try {
        fs.mkdirSync(path.join(at, 'src'));
        fs.writeFileSync(path.join(at, 'index.html'), html);
        fs.writeFileSync(path.join(at, 'src/main.tsx'), 'document.title += "";');
        const made = (await build({ root: at, configFile: false, logLevel: 'silent', build: { write: false } })) as { output: { fileName: string; source?: unknown }[] };
        const page = String(made.output.find(f => f.fileName === 'index.html')?.source);
        assert.match(page, /src="\/assets\//);
        assert.deepEqual(inlineOf(page), named);
    } finally {
        fs.rmSync(at, { recursive: true, force: true });
    }
});

test('index.html has nothing else the policy would stop', () => {
    const body = html.replace(/<!--[\s\S]*?-->/g, '').replace(/(<script(?:\s[^>]*)?>)[\s\S]*?<\/script>/g, '$1');
    assert.doesNotMatch(body, /<[^>]*\sstyle\s*=/i, 'no style="": the policy takes styles from files');
    assert.doesNotMatch(body, /<style/i);
    assert.doesNotMatch(body, /<[^>]*\son\w+\s*=/i, 'no onclick="" and the like');
    assert.doesNotMatch(body, /javascript:|<base|<i?frame|<object|<embed/i);
    for (const [tag] of body.matchAll(/<(?:script|img|link)\b[^>]*>/g)) {
        // The page's own address, and the scripts written into it.
        if (/rel="canonical"/.test(tag) || tag === '<script>') continue;
        assert.match(tag, /\s(?:src|href)="\/(?!\/)/, `from the site itself: ${tag}`);
    }
});

/* ── what the app loads ─────────────────────────────────────────────── */

const ts = createRequire(root('package.json'))('typescript') as typeof import('typescript');
type Node = import('typescript').Node;

const under = (dir: string, wanted: RegExp): string[] =>
    fs.readdirSync(root(dir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? under(`${dir}/${e.name}`, wanted) : wanted.test(e.name) ? [`${dir}/${e.name}`] : []));
/** The app's code, but for the words of its translations. */
const code = under('src', /\.tsx?$/).filter(f => !/\/zh-Han[st](-data)?\.ts$/.test(f));

interface Load {
    /** The directive of the policy it comes under. */
    by: string;
    address: string;
    where: string;
}

/** An address on some other site. (An SVG's namespace looks like one.) */
const OUTSIDE = /^(?:https?:|wss?:)?\/\/(?!www\.w3\.org\/)[\w-]+[\w.:${}-]*/;
/** What loads by an attribute, per tag. */
const TAGS: Record<string, string> = { img: 'img-src', image: 'img-src', use: 'img-src', input: 'img-src', script: 'script-src', iframe: 'frame-src', frame: 'frame-src', audio: 'media-src', video: 'media-src', source: 'media-src', track: 'media-src', embed: 'object-src', object: 'object-src', link: 'style-src' };
const CALLS: Record<string, string> = { fetch: 'connect-src', sendBeacon: 'connect-src', import: 'script-src', importScripts: 'script-src', register: 'worker-src' };
const MADE: Record<string, string> = { WebSocket: 'connect-src', EventSource: 'connect-src', Worker: 'worker-src', SharedWorker: 'worker-src', Audio: 'media-src', FontFace: 'font-src' };

/** Every address on another site that `files` load something from: written
 *  where it's loaded, or under a name that's used there. */
function loads(files: Record<string, string>): Load[] {
    /** Every name in every file, and where each file uses it. */
    const uses = new Map<Node, Map<string, Node[]>>();
    const starts: Node[] = [];
    for (const [name, text] of Object.entries(files)) {
        const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, /x$/.test(name) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
        const here = new Map<string, Node[]>();
        uses.set(file, here);
        const visit = (n: Node): void => {
            if (ts.isIdentifier(n)) {
                const at = here.get(n.text);
                if (at) at.push(n);
                else here.set(n.text, [n]);
            }
            if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && OUTSIDE.test(n.text)) starts.push(n);
            if (ts.isTemplateExpression(n) && OUTSIDE.test(n.getText().slice(1))) starts.push(n);
            ts.forEachChild(n, visit);
        };
        visit(file);
    }
    /** Where `name`, declared here, is used: within the block it's in, and
     *  for one a whole file has, in the files that import it. */
    const usesOf = (name: import('typescript').Identifier): Node[] => {
        let scope: Node = name.parent;
        while (!ts.isSourceFile(scope) && !ts.isBlock(scope) && !(ts.isArrowFunction(scope) && scope !== name.parent)) scope = scope.parent;
        const inside = (uses.get(name.getSourceFile())!.get(name.text) ?? []).filter(u => u !== name && u.pos >= scope.pos && u.end <= scope.end);
        if (!ts.isSourceFile(scope)) return inside;
        const elsewhere = [...uses].filter(([file, names]) => file !== scope && names.get(name.text)?.some(u => ts.isImportSpecifier(u.parent)));
        return [...inside, ...elsewhere.flatMap(([, names]) => names.get(name.text)!)];
    };

    const found: Load[] = [];
    const follow = (from: Node, address: string, seen: Set<Node>) => {
        const add = (by: string) => {
            const file = from.getSourceFile();
            found.push({ by, address, where: `${file.fileName}:${file.getLineAndCharacterOfPosition(from.getStart()).line + 1}` });
        };
        for (let n = from, p = n.parent; p; n = p, p = n.parent) {
            if (ts.isJsxAttribute(p)) {
                const name = p.name.getText();
                const tag = p.parent.parent.tagName.getText();
                if (/^(src|srcSet|poster|data)$/.test(name)) add(TAGS[tag] ?? 'img-src');
                else if (/^(href|xlinkHref)$/.test(name) && /^(link|image|use)$/.test(tag)) add(TAGS[tag]);
                return;
            }
            if (ts.isJsxElement(p) || ts.isJsxFragment(p) || ts.isBlock(p) || ts.isTypeNode(p)) return;
            if (ts.isCallExpression(p) && p.expression !== n) {
                const called = p.expression.getText().split(/[.?]+/).pop()!;
                if (CALLS[called]) return add(CALLS[called]);
            }
            if (ts.isNewExpression(p) && p.expression !== n && MADE[p.expression.getText().split('.').pop()!]) return add(MADE[p.expression.getText().split('.').pop()!]);
            if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && p.right === n) {
                if (/\.(src|srcset|poster)$/.test(p.left.getText())) return add('img-src');
                if (/\.background(Image)?$|\.maskImage$/i.test(p.left.getText())) return add('img-src');
                return;
            }
            if (ts.isPropertyAssignment(p) && p.initializer === n) {
                if (/^(src|srcSet|poster|image|picture|background|backgroundImage|maskImage|WebkitMaskImage)$/.test(p.name.getText())) return add('img-src');
                if (/^(href|url|more|source)$/.test(p.name.getText())) return;
            }
            const name = (ts.isVariableDeclaration(p) || ts.isPropertyDeclaration(p)) && p.initializer === n && ts.isIdentifier(p.name) ? p.name : ts.isFunctionDeclaration(p) ? p.name : undefined;
            if (name) {
                if (!seen.has(name)) {
                    seen.add(name);
                    for (const use of usesOf(name)) follow(use, address, seen);
                }
                return;
            }
        }
    };
    for (const n of starts) follow(n, n.getText().slice(1, -1), new Set());
    return found;
}

const siteOf = (address: string) => /^(?:(?:https?|wss?):)?\/\/[^/$]+/.exec(address)?.[0] ?? address;
const allowed = (l: Load) => (POLICY[l.by] ?? POLICY['default-src']).includes(siteOf(l.address));

test('what loads from elsewhere is found, and a link isn’t', () => {
    const found = loads({
        'a.tsx': `
            export const CDN = 'https://cdn.example.com';
            const tile = (x: number) => \`https://tiles.example.org/\${x}.png\`;
            const DOCS = 'https://docs.example.com';
            export const A = () => <a href="https://link.example.com"><img src={\`\${CDN}/a.png\`} /></a>;
            export const B = () => { const all = [{ src: tile(1), key: 'a' }]; return all.map(t => <img src={t.src} />); };
            export const C = () => <p>https://words.example.com <a href={DOCS}>docs</a></p>;
            const LINKS = [{ label: 'x', href: 'https://listed.example.com' }];
            export const D = () => LINKS.map(l => <a href={l.href}><img src="/own.png" /></a>);
        `,
        'b.ts': `
            void fetch('https://api.example.com/x');
            new WebSocket('wss://live.example.com');
            void import('https://code.example.com/x.js');
            const img = new Image();
            img.src = '//pixel.example.com/p.gif';
        `,
    });
    assert.deepEqual(
        new Set(found.map(l => `${l.by} ${siteOf(l.address)}`)),
        new Set([
            'img-src https://cdn.example.com',
            'img-src https://tiles.example.org',
            'connect-src https://api.example.com',
            'connect-src wss://live.example.com',
            'script-src https://code.example.com',
            'img-src //pixel.example.com',
        ]),
    );
});

test('everything the app loads from another site is allowed by the policy, and nothing more is', () => {
    const found = loads(Object.fromEntries([...code, 'public/sw.js'].map(f => [f, read(f)])));
    for (const l of found) assert.ok(allowed(l), `${l.where}: the policy stops this. ${siteOf(l.address)} would have to be in ${l.by} (worker/security.ts, public/_headers), if it has to be loaded at all.`);
    const needed = new Set(found.map(l => `${l.by} ${siteOf(l.address)}`));
    for (const [by, sources] of Object.entries(POLICY)) for (const s of sources) if (/^\w+:\/\//.test(s)) assert.ok(needed.has(`${by} ${s}`), `nothing loads from ${s} any more: take it out of ${by}`);
    for (const f of under('src', /\.css$/))
        for (const m of read(f)
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .matchAll(/(?:url\(|@import\s+)\s*['"]?([^'")\s]*)/g))
            assert.match(m[1], /^(data:image\/|\/(?!\/)|\.|#|tailwindcss$)/, `${f}: from the site itself`);
});

test('the pictures the catalogue’s reports name are the site’s own', () => {
    for (const f of fs.readdirSync(root('public/data/reports')))
        for (const m of read(`public/data/reports/${f}`).matchAll(/"src":\s*"([^"]*)"/g)) assert.match(m[1], /^\/(?!\/)/, f);
});

test('nothing in the app is written in a way the policy stops', () => {
    for (const f of code) {
        const text = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
        assert.doesNotMatch(text, /<style[\s>{]|createElement\(\s*['"`]style['"`]/, `${f}: a style element. Put it in a stylesheet`);
        assert.doesNotMatch(text, /setAttribute\(\s*['"`]style['"`]|<\w[^<>{}]*\sstyle="/, `${f}: a style written as text. Set it on element.style`);
        assert.doesNotMatch(text, /\beval\(|new Function\(|document\.write\(|srcdoc|javascript:/i, f);
    }
    // Forms: answered by the app, never sent by the browser.
    for (const f of code) {
        const forms = read(f).split('<form').length - 1;
        if (forms) assert.ok(read(f).split('preventDefault()').length - 1 >= forms, `${f}: each form's onSubmit starts with preventDefault()`);
    }
});

test('what of the device is left on is what the app uses, and all it uses', () => {
    const all = code.map(f => read(f).replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');
    // By name alone: `(navigator as …).wakeLock` is a use like any other.
    const uses: Record<string, RegExp> = {
        accelerometer: /\bDeviceMotionEvent\b|\bdevicemotion\b|\bAccelerometer\b/,
        autoplay: /\bAudioContext\b|new Audio\(|<audio\b|<video\b/,
        bluetooth: /\bbluetooth\b/,
        camera: /\bgetUserMedia\b|\scapture[=\s]/,
        'clipboard-read': /\bclipboard\??\.read/,
        'clipboard-write': /\bclipboard\??\.write/,
        'display-capture': /\bgetDisplayMedia\b/,
        fullscreen: /\brequestFullscreen\b/i,
        geolocation: /\bgeolocation\b/,
        gyroscope: /\bDeviceOrientationEvent\b|\bdeviceorientation\b|\bGyroscope\b/,
        hid: /\.hid\b/,
        'identity-credentials-get': /\bidentity:\s*\{/,
        'idle-detection': /\bIdleDetector\b/,
        'local-fonts': /\bqueryLocalFonts\b/,
        magnetometer: /\bMagnetometer\b/,
        microphone: /\bgetUserMedia\b|SpeechRecognition\b/,
        midi: /\brequestMIDIAccess\b/,
        'otp-credentials': /\botp:\s*\{/,
        payment: /\bPaymentRequest\b/,
        'publickey-credentials-create': /\bcredentials\??\.create\b/,
        'publickey-credentials-get': /\bcredentials\??\.get\b/,
        'screen-wake-lock': /\bwakeLock\b/,
        serial: /\.serial\b/,
        usb: /\.usb\b/,
        'web-share': /\bnavigator\??\.share\b/,
        'window-management': /\bgetScreenDetails\b/,
        'xr-spatial-tracking': /\.xr\b/,
    };
    assert.deepEqual(Object.keys(FEATURES).sort(), Object.keys(uses).sort());
    for (const [name, on] of Object.entries(FEATURES))
        assert.equal(on, uses[name].test(all), on ? `nothing uses ${name}: turn it off in worker/security.ts and public/_headers` : `the app uses ${name}: turn it on in worker/security.ts and public/_headers`);
});

/* ── what the Worker answers ────────────────────────────────────────── */

// The runtime's own, which only the Worker has: here the page goes through as it is.
(globalThis as Record<string, unknown>).HTMLRewriter = class {
    on() {
        return this;
    }
    transform(res: Response) {
        return res;
    }
};
const env = {
    ASSETS: {
        async fetch(input: Request | string) {
            const at = new URL(typeof input === 'string' ? input : input.url).pathname;
            const file = at === '/' ? 'index.html' : `public${decodeURIComponent(at)}`;
            if (!fs.existsSync(root(file))) return new Response(html, { headers: { 'content-type': 'text/html' } });
            return new Response(read(file), { headers: { 'content-type': file.endsWith('.html') ? 'text/html' : 'application/json', etag: '"1"' } });
        },
    },
};
const get = (at: string, init: RequestInit = {}) => worker.fetch(new Request(`https://journal.mahiro.uk${at}`, init), env as never);
const has = (res: Response, headers: Record<string, string>, at: string) => {
    for (const [k, v] of Object.entries(headers)) assert.equal(res.headers.get(k), v, `${at}: ${k}`);
};

test('every page the Worker writes carries the policy, with its own scripts in it', async () => {
    for (const at of ['/', '/s/lsd', '/mix/mdma+tramadol', '/journal', '/settings/account', '/watch/AAAAAAAAAAAAAAAAAAAAAA', '/s/no-such-thing']) {
        const res = await get(at);
        has(res, { ...PAGE_HEADERS, 'cache-control': PAGE_CACHE }, at);
        assert.deepEqual(inlineOf(await res.text()), named, at);
    }
    // Someone's shared night, and a journal: nothing for a search engine.
    for (const at of ['/watch/AAAAAAAAAAAAAAAAAAAAAA', '/journal']) assert.equal((await get(at)).headers.get('x-robots-tag'), 'noindex');
});

test('and everything else it answers says there’s nothing in it to run', async () => {
    const all: [string, RequestInit?][] = [
        ['/api/account'],
        ['/api/login', { method: 'POST', body: '{}' }],
        ['/api/no-such-thing'],
        ['/api/telegram'],
        ['/manifest.webmanifest'],
        ['/manifest.webmanifest', { headers: { 'accept-language': 'zh-CN' } }],
        ['/manifest.webmanifest?plain=Notes'],
        ['/?substance=lsd'],
    ];
    for (const [at, init] of all) has(await get(at, init), ANSWER_HEADERS, at);
    for (const at of ['/api/account', '/api/no-such-thing', '/manifest.webmanifest?plain=Notes']) assert.equal((await get(at)).headers.get('cache-control'), 'no-store', at);
    // The other addresses' browsers ask for this one from there.
    has(await get('/.well-known/webauthn'), { ...ANSWER_HEADERS, 'cross-origin-resource-policy': 'cross-origin' }, 'webauthn');
});

test('the name the site is disguised under isn’t sent to it', async () => {
    // The service worker, in a browser that would fail at anything it fetched.
    const heard: Record<string, (event: unknown) => void> = {};
    const page = { addEventListener: (name: string, fn: (event: unknown) => void) => (heard[name] = fn), location: { origin: 'https://journal.mahiro.uk' } };
    new Function('self', 'caches', 'fetch', read('public/sw.js'))(page, undefined, () => assert.fail('asked the network'));
    for (const name of ['Notes', '  a name as long as somebody might ever choose it ', '便笺 & "更多"']) {
        const at = `/manifest.webmanifest?plain=${encodeURIComponent(name)}`;
        let answered: Response | undefined;
        heard.fetch({ request: { method: 'GET', mode: 'cors', url: `https://journal.mahiro.uk${at}` }, respondWith: (res: Response) => (answered = res) });
        assert.ok(answered);
        const said = await answered.json();
        assert.equal(said.name, name.trim().slice(0, 30));
        // The same as the Worker's, for a browser the service worker isn't in yet.
        assert.deepEqual(said, await (await get(at)).json());
    }
});

test('the address of a shared night goes to nobody', () => {
    // An origin at the most, on every page, and nothing with a link out.
    assert.equal(PAGE_HEADERS['referrer-policy'], 'strict-origin');
    for (const f of code)
        for (const [tag] of read(f)
            .replace(/=>/g, '  ')
            .matchAll(/<a\b[^>]*target="_blank"[^>]*>/g))
            assert.match(tag, /rel="[^"]*noreferrer/, `${f}: a link out says where it was from`);
});
