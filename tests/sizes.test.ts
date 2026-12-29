import './setup';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b64url, bytesIn, pack, packFull, roomFor, seal, unb64url, unpack, unseal } from '../src/lib/keys';
import { openWatch, sealWatch, type Watched } from '../src/lib/watch';

/* A sealed copy's size is what the server can read off it, so it comes in
   steps. What it's filled out with has to be of no account to whoever opens
   it, an older version of the site too, and never what makes a copy too
   large to keep (worker/api.ts: 1,500,000 characters, and 64,000 for a
   shared night). */

const KB = 1024;
const MAX_VAULT = 1_500_000;
const MAX_WATCH = 64_000;
const key = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']) as Promise<CryptoKey>;
/** Words that don't pack to nothing, nor to much. */
const notes = (n: number) => Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), substance: ['caffeine', 'l-theanine', 'nicotine', 'melatonin'][i % 4], dose: (i * 37) % 210, time: 1_700_000_000_000 + i * 31_000_007 }));
/** Letters that don't pack at all. */
const dense = (chars: number) => {
    const out = new Uint8Array(Math.ceil((chars * 3) / 4));
    for (let i = 0; i < out.length; i += 65_536) crypto.getRandomValues(out.subarray(i, i + 65_536));
    return b64url(out).slice(0, chars);
};

test('sizes come in steps, never less than what there is and never past the most', () => {
    assert.equal(roomFor(1, 8 * KB, 1e6), 8 * KB);
    assert.equal(roomFor(8 * KB, 8 * KB, 1e6), 8 * KB);
    assert.equal(roomFor(8 * KB + 1, 8 * KB, 1e6), 16 * KB);
    // Past 128 KB the steps widen, to stay near an eighth of the whole.
    assert.equal(roomFor(130 * KB, 8 * KB, 1e6), 144 * KB);
    assert.equal(roomFor(300 * KB, 8 * KB, 1e6), 320 * KB);
    // The last step is what there's room for; what doesn't fit is as it is.
    assert.equal(roomFor(999_999, 8 * KB, 1e6), 1e6);
    assert.equal(roomFor(1_000_001, 8 * KB, 1e6), 1_000_001);
    const sizes = new Set<number>();
    let last = 0;
    for (let n = 1; n <= 1e6; n += 97) {
        const to = roomFor(n, 8 * KB, 1e6);
        assert.ok(to >= n && to <= 1e6 && to >= last);
        assert.ok(to - n < Math.max(8 * KB, n / 8), `${n} to ${to}`);
        sizes.add(to);
        last = to;
    }
    assert.ok(sizes.size < 45, `${sizes.size} sizes for a million`);
});

test('the most that fits is the most the server takes, to the character', async () => {
    const k = await key();
    for (const most of [MAX_VAULT, MAX_WATCH]) {
        assert.ok((await seal(new Uint8Array(bytesIn(most)), k, 'u')).length <= most);
        assert.ok((await seal(new Uint8Array(bytesIn(most) + 1), k, 'u')).length > most);
    }
});

test('a copy filled out opens to what was put in, at just the size of its step', async () => {
    const k = await key();
    for (const n of [0, 1, 7, 60, 200, 240, 260, 900, 5000]) {
        const copy = { v: 1, journal: { ingestions: notes(n), notes: 'spät — 晚了 "\\" ☕️' }, saved: {} };
        const bare = (await pack(JSON.stringify(copy))).length;
        const packed = await packFull(copy, 8 * KB, bytesIn(MAX_VAULT));
        assert.ok(packed.length >= bare);
        assert.equal(packed.length, roomFor(packed.length, 8 * KB, bytesIn(MAX_VAULT)), `${n} doses: ${packed.length} is a step`);
        // As every version of the site reads one: opened, and what it knows taken out of it.
        const { pad, ...read } = JSON.parse(await unseal(await seal(packed, k, 'u'), k, 'u'));
        assert.deepEqual(read, copy);
        assert.equal(typeof pad, 'string');
    }
    // And one made before there was any filling out.
    const old = { v: 1, journal: { ingestions: notes(3) }, saved: {} };
    assert.deepEqual(JSON.parse(await unseal(await seal(await pack(JSON.stringify(old)), k, 'u'), k, 'u')), old);
    await assert.rejects(unseal(await seal(await pack('{}'), k, 'u'), k, 'another'), 'only for the account it is of');
});

test('a copy a few bytes short of a step comes out at a step all the same', async () => {
    // Letters of a kind the rest hasn't got come to two bytes each: the sizes
    // there are to choose from are few, just where the most depends on it.
    const words = notes(200);
    let letters = '';
    const copy = () => ({ v: 1, journal: { ingestions: words }, notes: letters });
    const bare = async () => (await pack(JSON.stringify(copy()))).length;
    while ((await bare()) < 8 * KB - 120) letters += dense(40);
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) {
        seen.add((await packFull(copy(), 8 * KB, 1e6)).length);
        letters += dense(2);
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), [8 * KB, 16 * KB]);
    // With room for hardly a letter more, it's as near as it comes, and fits.
    for (const room of [0, 1, 2, 3, 5]) {
        const full = (await pack(`${JSON.stringify(copy()).slice(0, -1)},"pad":""}`)).length;
        const packed = await packFull(copy(), 8 * KB, full + room);
        assert.ok(packed.length >= full && packed.length <= full + room);
        const { pad: _, ...read } = JSON.parse(await unpack(packed));
        assert.deepEqual(read, copy());
    }
});

test('the letters are drawn afresh each time', async () => {
    const pads = await Promise.all([1, 2, 3].map(async () => JSON.parse(await unpack(await packFull({ v: 1 }, 2 * KB, 1e6))).pad as string));
    assert.equal(new Set(pads).size, 3);
});

test('near the limit a copy is filled out no further than fits, and past it not at all', async () => {
    const k = await key();
    const most = bytesIn(MAX_VAULT);
    // A letter that doesn't pack is about three quarters of a byte.
    const near = { v: 1, notes: dense(Math.floor((most - 40_000) * 1.325)) };
    const bare = (await pack(JSON.stringify(near))).length;
    assert.ok(bare > 1024 * KB && bare < most, `${bare} is in the last step`);
    const packed = await packFull(near, 8 * KB, most);
    assert.equal(packed.length, most);
    const sealed = await seal(packed, k, 'u');
    assert.ok(sealed.length <= MAX_VAULT && sealed.length > MAX_VAULT - 4);
    assert.equal(JSON.parse(await unseal(sealed, k, 'u')).notes, near.notes);
    // One that's too large by itself is left as it is, for the site to say so.
    const over = { v: 1, notes: dense(Math.floor(most * 1.36)) };
    const plain = await pack(JSON.stringify(over));
    assert.ok(plain.length > most);
    assert.equal((await packFull(over, 8 * KB, most)).length, plain.length);
});

test('where the browser can’t compress, it’s filled out all the same', async () => {
    const g = globalThis as { CompressionStream?: unknown };
    const kept = g.CompressionStream;
    delete g.CompressionStream;
    try {
        for (const n of [0, 3, 40, 200]) {
            const copy = { v: 1, doses: notes(n), notes: '咖啡' };
            const packed = await packFull(copy, 2 * KB, 1e6);
            assert.equal(packed[0], 0);
            assert.equal(packed.length % (2 * KB), 0);
            const { pad: _, ...read } = JSON.parse(await unpack(packed));
            assert.deepEqual(read, copy);
        }
    } finally {
        g.CompressionStream = kept;
    }
});

const night = (n: number): Watched => ({
    v: 1,
    sent: 1,
    every: 30,
    checked: 1,
    expires: 2,
    doses: notes(n).map(d => ({ ...d, name: d.substance, route: 'ORAL', unit: 'mg', estimate: false })),
    medicines: [],
});

/** A night's copy opened, or made, by hand: the way every version of the site does it. */
const nightKey = (k: string) => crypto.subtle.importKey('raw', unb64url(k) as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
const about = (id: string) => new TextEncoder().encode(`oyama-journal/v1/watch/${id}`);

test('a shared night is one size, with one dose in it or forty', async () => {
    const k = 'A'.repeat(43);
    const sizes = new Set<number>();
    for (const n of [0, 1, 2, 5, 12, 40]) {
        const shared = night(n);
        const sealed = await sealWatch(shared, 'an-id', k);
        assert.match(sealed, /^w1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$/);
        assert.deepEqual(await openWatch(sealed, 'an-id', k), shared);
        sizes.add(sealed.length);
    }
    assert.equal(sizes.size, 1);
    // One of very many doses still fits, as it did.
    for (const n of [300, 900]) {
        const sealed = await sealWatch(night(n), 'an-id', k);
        assert.ok(sealed.length <= MAX_WATCH, `${n} doses: ${sealed.length}`);
    }
});

test('a link opens whichever version of the site made it, and in whichever', async () => {
    const k = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const shared = night(3);
    // Made before there was any filling out, opened now.
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: about('an-id') }, await nightKey(k), (await pack(JSON.stringify(shared))) as BufferSource);
    assert.deepEqual(await openWatch(`w1.${b64url(iv)}.${b64url(new Uint8Array(ct))}`, 'an-id', k), shared);
    // Made now, opened as it was before.
    const [v, iv2, ct2] = (await sealWatch(shared, 'an-id', k)).split('.');
    assert.equal(v, 'w1');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64url(iv2) as BufferSource, additionalData: about('an-id') }, await nightKey(k), unb64url(ct2) as BufferSource);
    const { pad, ...read } = JSON.parse(await unpack(new Uint8Array(plain)));
    assert.deepEqual(read, shared);
    assert.equal(typeof pad, 'string');
});
