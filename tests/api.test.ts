import './setup';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { test } from 'node:test';
import { handleApi, netOf, type ApiEnv } from '../worker/api';

/* The accounts' server, asked as a stranger would ask it: on a database of
   its own, made by the real migrations, in memory. */

function database() {
    const db = new DatabaseSync(':memory:');
    const dir = path.join(globalThis.__ROOT__, 'migrations');
    for (const f of fs.readdirSync(dir).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
    const statement = (sql: string, args: SQLInputValue[] = []) => ({
        bind: (...values: SQLInputValue[]) => statement(sql, values),
        first: async () => db.prepare(sql).get(...args) ?? null,
        all: async () => ({ results: db.prepare(sql).all(...args) }),
        run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    });
    const d1 = {
        prepare: (sql: string) => statement(sql),
        batch: async (all: ReturnType<typeof statement>[]) => {
            const out = [];
            for (const s of all) out.push(await s.run());
            return out;
        },
    };
    return { db, env: { DB: d1 } as unknown as ApiEnv };
}

const { db, env } = database();
const key = (fill: string, bytes = 32) => fill.repeat(Math.ceil((bytes * 4) / 3));
const wrapped = (fill: string) => ({ iv: key(fill, 12), data: key(fill, 48) });

async function ask(at: string, init: { method?: string; body?: unknown; headers?: Record<string, string>; env?: ApiEnv } = {}) {
    const res = await handleApi(
        new Request(`https://journal.mahiro.uk${at}`, {
            method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
            headers: init.headers,
            body: init.body === undefined ? undefined : JSON.stringify(init.body),
        }),
        init.env ?? env,
    );
    // Nothing here may be kept by anything on the way, a refusal included.
    assert.equal(res.headers.get('cache-control'), 'no-store', at);
    const text = await res.text();
    return { status: res.status, text, body: (text ? JSON.parse(text) : null) as Record<string, any>, headers: Object.fromEntries(res.headers) };
}
const count = (sql: string, ...args: SQLInputValue[]) => Number((db.prepare(sql).get(...args) as { n: number }).n);

const signUp = (username: string, auth = key('a')) => ask('/api/signup', { body: { username, auth, key: wrapped('b'), recovery: { auth: key('c'), key: wrapped('d') } } });

test('a copy of the database signs nobody in, and opens nothing', async () => {
    const made = await signUp('alice');
    assert.equal(made.status, 201);
    const watch = { id: key('w', 16), token: key('t') };
    assert.equal((await ask('/api/watch', { body: { ...watch, hours: 1, data: `w1.${key('i', 12)}.${key('s', 40)}` } })).status, 201);

    // What the browser proves itself with is nowhere in it: only a hash is.
    const secrets = { 'the session': made.body.token as string, 'the sign-in key': key('a'), 'the recovery key': key('c'), 'the shared night’s token': watch.token };
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[])
        for (const row of db.prepare(`SELECT * FROM "${name}"`).all())
            for (const [column, value] of Object.entries(row)) for (const [what, secret] of Object.entries(secrets)) assert.ok(!String(value).includes(secret), `${what} is in ${name}.${column}`);

    // And the session works, with nothing of the wrapped key's own key in it.
    const me = await ask('/api/account', { headers: { authorization: `Bearer ${made.body.token}` } });
    assert.equal(me.status, 200);
    assert.deepEqual(me.body.key, wrapped('b'));
});

test('how a sign-in fails doesn’t say whether there’s an account', async () => {
    for (const [at, body] of [
        ['/api/login', { auth: key('x') }],
        ['/api/recover/start', { recoveryAuth: key('x') }],
    ] as const) {
        const there = await ask(at, { body: { username: 'alice', ...body } });
        const not = await ask(at, { body: { username: 'nobody', ...body } });
        assert.equal(there.status, 401);
        assert.deepEqual(not, there, at);
    }
    // Counted for the one there is, and what was typed for the other, which
    // may have been a password, isn't kept.
    assert.equal(count('SELECT failed_attempts AS n FROM login_backoff WHERE account = ?', 'alice'), 2);
    assert.equal(count('SELECT count(*) AS n FROM login_backoff'), 1);
});

test('five wrong passwords lock a name, and the right one doesn’t open it then', async () => {
    for (let k = 0; k < 3; k++) assert.equal((await ask('/api/login', { body: { username: 'Alice', auth: key('x') } })).status, 401);
    const locked = await ask('/api/login', { body: { username: 'alice', auth: key('a') } });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.error, 'ACCOUNT_LOCKED');
    // The first lock is a quarter of an hour, or the second it has run for.
    assert.ok(Math.abs(Number(locked.headers['retry-after']) - 900) <= 2);
    db.prepare('UPDATE login_backoff SET locked_until = unixepoch() - 1').run();
    assert.equal((await ask('/api/login', { body: { username: 'alice', auth: key('a') } })).status, 200);
    assert.equal(count('SELECT count(*) AS n FROM login_backoff'), 0);
});

test('a page of another site can’t use its visitors to ask', async () => {
    const from = (site: string) => ({ 'sec-fetch-site': site });
    const before = count('SELECT count(*) AS n FROM watches');
    const night = { id: key('z', 16), token: key('t'), hours: 1, data: `w1.${key('i', 12)}.${key('s', 40)}` };
    for (const [at, body] of [
        ['/api/login', { username: 'alice', auth: key('x') }],
        ['/api/watch', night],
        ['/api/lollipop', {}],
    ] as const)
        assert.equal((await ask(at, { body, headers: from('cross-site') })).status, 403, at);
    assert.equal(count('SELECT count(*) AS n FROM watches'), before);
    assert.equal(count('SELECT count(*) AS n FROM login_backoff'), 0);
    // The site's own pages can, and so can what isn't a browser and says nothing.
    assert.equal((await ask(`/api/watch/${key('w', 16)}`, { headers: from('same-origin') })).status, 200);
    assert.equal((await ask(`/api/watch/${key('w', 16)}`)).status, 200);
});

test('a shared night is replaced and ended only by the device that shares it', async () => {
    const at = `/api/watch/${key('w', 16)}`;
    const copy = (fill: string) => ({ data: `w1.${key('i', 12)}.${key(fill, 40)}` });
    const holder = { authorization: `Bearer ${key('t')}` };
    for (const headers of [{}, { authorization: `Bearer ${key('u')}` }, { authorization: 'Bearer ' }] as Record<string, string>[]) {
        assert.equal((await ask(at, { method: 'PUT', body: copy('e'), headers })).status, 404);
        await ask(at, { method: 'DELETE', headers });
    }
    // Nor can someone else make one under its name.
    assert.equal((await ask('/api/watch', { body: { id: key('w', 16), token: key('u'), hours: 1, ...copy('e') } })).status, 409);
    assert.equal((await ask(at)).body.data, copy('s').data);

    assert.equal((await ask(at, { method: 'PUT', body: copy('n'), headers: holder })).status, 200);
    const seen = await ask(at);
    assert.equal(seen.body.data, copy('n').data);
    // The sealed copy and two times: nothing about who shares it or who looks.
    assert.deepEqual(Object.keys(seen.body).sort(), ['data', 'expires', 'updated']);
    // A new copy doesn't make it last longer, and it's gone when it ends.
    assert.ok(seen.body.expires <= Date.now() + 3601_000);
    db.prepare('UPDATE watches SET expires_at = unixepoch() - 1').run();
    assert.equal((await ask(at)).status, 404);
    assert.equal((await ask(at, { method: 'PUT', body: copy('n'), headers: holder })).status, 404);
});

test('one that has run out is deleted, though nobody shares another', async () => {
    const left = () => count('SELECT count(*) AS n FROM watches');
    const data = `w1.${key('i', 12)}.${key('s', 40)}`;
    const at = `/api/watch/${key('r', 16)}`;
    /** One that ended a second ago. */
    const runOut = async () => {
        assert.equal((await ask('/api/watch', { body: { id: key('r', 16), token: key('t'), hours: 1, data } })).status, 201);
        db.prepare('UPDATE watches SET expires_at = unixepoch() - 1').run();
        assert.equal(left(), 1);
    };
    // With whatever is asked about it, or about any other.
    for (const [path, init, status] of [
        [at, {}, 404],
        [at, { method: 'PUT', body: { data }, headers: { authorization: `Bearer ${key('t')}` } }, 404],
        [`/api/watch/${key('q', 16)}`, { method: 'DELETE' }, 204],
        ['/api/watch', { body: { id: 'no such' } }, 400],
    ] as const) {
        await runOut();
        assert.equal((await ask(path, init)).status, status);
        assert.equal(left(), 0, `${path} ${JSON.stringify(init)}`);
    }

    // And with anything else, though not every time: that's asked far more often.
    await runOut();
    await ask('/api/vault');
    assert.equal(left(), 1);
    const now = Date.now;
    try {
        Date.now = () => now() + 601_000;
        await ask('/api/vault');
        assert.equal(left(), 0);
        // One that is still going on stays, however often it's looked for.
        await ask('/api/watch', { body: { id: key('r', 16), token: key('t'), hours: 1, data } });
        Date.now = () => now() + 1300_000;
        await ask('/api/vault');
        await ask(`/api/watch/${key('q', 16)}`);
        assert.equal(left(), 1);
        assert.equal((await ask(at)).status, 200);
    } finally {
        Date.now = now;
        db.prepare('DELETE FROM watches').run();
    }
});

test('accounts work where that can’t be done', async () => {
    const real = env.DB!;
    let tried = 0;
    const DB = {
        ...real,
        prepare: (sql: string) => {
            if (!/DELETE FROM watches WHERE expires_at/.test(sql)) return real.prepare(sql);
            tried++;
            throw new Error('no such table: watches');
        },
    } as typeof real;
    const now = Date.now;
    try {
        // Long enough after the last that it's due.
        Date.now = () => now() + 3600_000;
        const signedIn = await ask('/api/login', { body: { username: 'alice', auth: key('a') }, env: { ...env, DB } });
        assert.equal(tried, 1);
        assert.equal(signedIn.status, 200);
        assert.equal((await ask('/api/vault', { headers: { authorization: `Bearer ${signedIn.body.token}` }, env: { ...env, DB } })).status, 200);
        assert.equal((await ask(`/api/watch/${key('q', 16)}`, { env: { ...env, DB } })).status, 404);
        assert.equal(tried, 2);
    } finally {
        Date.now = now;
        db.prepare('DELETE FROM sessions').run();
    }
});

test('a session ends when it says, and leaves nothing behind', async () => {
    const token = (await ask('/api/login', { body: { username: 'alice', auth: key('a') } })).body.token as string;
    const mine = { authorization: `Bearer ${token}` };
    assert.equal((await ask('/api/vault', { headers: mine })).status, 200);
    db.prepare('UPDATE sessions SET expires_at = unixepoch() - 1').run();
    assert.equal((await ask('/api/vault', { headers: mine })).body.error, 'SIGNED_OUT');
    // Anyone's sign-in clears away everyone's old ones.
    assert.equal((await signUp('bob')).status, 201);
    assert.equal(count('SELECT count(*) AS n FROM sessions'), 1);
});

test('tries are counted for a whole home’s addresses, not each one', async () => {
    const of = (ip: string) => netOf(new Request('https://journal.mahiro.uk/', { headers: { 'cf-connecting-ip': ip } }));
    assert.equal(of('203.0.113.7'), '203.0.113.7');
    assert.equal(of('::ffff:203.0.113.7'), '203.0.113.7');
    assert.equal(of('2001:db8:0:12:aaaa:bbbb:cccc:dddd'), '2001:db8:0:12::/64');
    assert.equal(of('2001:DB8:0:12::1'), '2001:db8:0:12::/64');
    assert.equal(of('2001:0db8::0012:0:0:1'), '2001:db8:0:0::/64');
    assert.notEqual(of('2001:db8:0:13::1'), of('2001:db8:0:12::1'));

    // Two addresses of one home share the ten tries a minute.
    const tries = new Map<string, number>();
    const limited = { ...env, RL_AUTH: { limit: async ({ key: k }: { key: string }) => ({ success: tries.set(k, (tries.get(k) ?? 0) + 1).get(k)! <= 10 }) } };
    const answers: number[] = [];
    for (let k = 0; k < 11; k++)
        answers.push((await ask('/api/login', { env: limited, body: { username: `someone-${k}`, auth: key('x') }, headers: { 'cf-connecting-ip': `2001:db8:0:12::${k + 1}` } })).status);
    assert.deepEqual(answers, [...Array(10).fill(401), 429]);
});
