import { data } from './setup';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasColour } from '../src/lib/canvasColour';
import { speak } from '../src/lib/i18n';
import { PALETTE } from '../src/lib/journal';
import { draw, SIZE, type NightPicture } from '../src/lib/picture';
import { joinSpans, pillRows } from '../src/lib/pictureLayout';
import { setPrefs } from '../src/lib/prefs';
import zhHans from '../src/lib/zh-Hans';

/* A night's picture (lib/picture.ts), drawn on a canvas that only takes note:
   what is written, where, how large and in which ink, and the grounds under
   it. A letter there takes a little more room than it does in most type, so
   what fits here fits. */

interface Word {
    text: string;
    x: number;
    y: number;
    w: number;
    size: number;
    ink: string;
}
interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
    ink: string;
}

async function drawn(p: NightPicture) {
    const words: Word[] = [],
        boxes: Box[] = [];
    let path: Omit<Box, 'ink'> | null = null;
    const nothing = () => {};
    const sizeOf = () => Number(ctx.font.match(/([\d.]+)px/)![1]);
    const room = (text: string) => [...text].reduce((w, c) => w + (c > '⺀' ? 1 : c === ' ' ? 0.3 : 0.62), 0) * sizeOf();
    const ctx = {
        font: '',
        fillStyle: '',
        textAlign: 'left',
        ...Object.fromEntries(['save', 'restore', 'moveTo', 'lineTo', 'bezierCurveTo', 'closePath', 'stroke', 'setLineDash', 'clip', 'rect', 'arc', 'drawImage'].map(k => [k, nothing])),
        measureText: (text: string) => ({ width: room(text), actualBoundingBoxLeft: 0, actualBoundingBoxRight: room(text) }),
        beginPath: () => (path = null),
        roundRect: (x: number, y: number, w: number, h: number) => (path = { x, y, w, h }),
        fill: () => path && boxes.push({ ...path, ink: ctx.fillStyle }),
        fillRect: (x: number, y: number, w: number, h: number) => boxes.push({ x, y, w, h, ink: ctx.fillStyle }),
        fillText: (text: string, x: number, y: number) => {
            const w = room(text);
            words.push({ text, x: x - (ctx.textAlign === 'right' ? w : ctx.textAlign === 'center' ? w / 2 : 0), y, w, size: sizeOf(), ink: ctx.fillStyle });
        },
    };
    const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (done: (b: Blob) => void) => done(new Blob([])) };
    Object.assign(document, { createElement: () => canvas });
    await draw(p);
    // A card has the page's width; the page itself has all of it.
    const cards = boxes.filter(b => b.w < SIZE.w && b.x + b.w === SIZE.w - b.x && b.h > 60);
    const word = (text: string) => words.find(w => w.text === text) ?? assert.fail(`${text} isn’t on it: ${words.map(w => w.text).join(' | ')}`);
    return { words, boxes, cards, word, said: words.map(w => w.text), height: canvas.height };
}
Object.assign(globalThis, {
    fetch: async (url: string) => ({ ok: true, json: async () => data(url.replace('/data/', '')) }),
    Image: class {
        width = 90;
        height = 90;
        onload = () => {};
        set src(_: string) {
            queueMicrotask(() => this.onload());
        }
    },
});

const H = 3_600_000;
const EVENING = new Date(2026, 11, 24, 20, 0).getTime();
/** 75 minutes to a peak that lasts until 3 h, and over at 5 h. */
const course = { firstEffects: 30, peakStart: 75, peakEnd: 180, over: 300, afterEnd: null, total: null };
type Thing = { id: string; name: string; at: number[]; amount?: string; total?: string; route?: string; timed?: false };
/** A night of these, each dose so many hours in, handed over as the session's page does. */
const night = (things: Thing[], more: Partial<NightPicture> = {}): NightPicture => ({
    substances: things.map((s, k) => ({ id: s.id, name: s.name, color: PALETTE[k % PALETTE.length], total: s.total ?? '450 mg', route: s.route })),
    doses: things.flatMap((s, k) => s.at.map(h => ({ time: EVENING + h * H, course: s.timed === false ? null : course, strength: 1, group: s.id, color: PALETTE[k % PALETTE.length], amount: s.amount ?? '150 mg' }))),
    words: { peak: 'Peak', over: 'Mostly over by' },
    file: 'night',
    ...more,
});
const caffeine: Thing = { id: 'caffeine', name: 'Caffeine', at: [0, 1.5], route: 'Oral' };
/** Something typed in: not in the catalogue, so without a structure or a course. */
const tea: Thing = { id: 'my tea', name: 'My tea', at: [1], route: 'Oral', total: '2 cups', amount: '2 cups', timed: false };
const LONG = '3-cyclopropylmethyl-5-ethyl-8-hydroxy-11-methyl-3,4,5,6-tetrahydro-2,6-methano-3-benzazocin-1(2H)-one';
const crowd: Thing[] = [
    { ...caffeine, name: LONG, total: '2 capsules of the green kind' },
    { ...tea, name: 'Kratom, red vein, the extra strong one from the shop on the corner by the station', amount: 'one of the large spoons that came with it, not quite full, and then half of another' },
    { id: 'nicotine', name: '尼古丁', at: Array.from({ length: 23 }, (_, k) => k / 3), amount: '1 mg Smoked' },
    { id: 'zolpidem', name: '唑吡坦', at: [2, 14, 26], route: 'Intramuscular' },
    ...Array.from({ length: 8 }, (_, k): Thing => ({ id: `x${k}`, name: `Dextromethorphan ${k}`, at: [k], route: 'Oral' })),
];
const pairsOf = (n: number, name = 'Dextromethorphan') => Array.from({ length: n }, (_, k) => ({ a: `${name} ${k}`, b: 'Lisdexamfetamine', word: 'Unsafe', status: 'danger' as const }));
const full = { title: '圣诞节前夜和大学室友在她家通宵打牌看电影聊天吃火锅到天亮最后一起去看日出的那一次', now: { at: EVENING + 3 * H, label: 'now' }, pairs: [...pairsOf(1, LONG), ...pairsOf(40)], rating: 'Shulgin rating: ± A threshold: maybe something, maybe not.' };

for (const lang of ['en', 'zh-Hans'] as const)
    test(`no words run into others or off the picture, however long they are (${lang})`, async t => {
        speak(lang, lang === 'en' ? null : zhHans);
        setPrefs({ 'feature.together': true });
        t.after(() => {
            speak('en', null);
            setPrefs({ 'feature.together': false });
        });
        for (const p of [night(crowd, full), night(crowd.slice(1), { ...full, title: LONG, chart: false }), night([caffeine, tea]), night([tea], { rating: 'x'.repeat(200) })]) {
            const { words, height } = await drawn(p);
            for (const [k, a] of words.entries()) {
                assert.ok(a.x >= 64 - 1e-6 && a.x + a.w <= SIZE.w - 64 + 1e-6 && a.y < height - 64, `${a.text} is off the page`);
                for (const b of words.slice(k + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y <= b.y - 0.74 * b.size || b.y <= a.y - 0.74 * a.size, `${a.text} and ${b.text} meet`);
            }
        }
    });

for (const theme of ['light', 'dark'] as const)
    test(`everything written can be read on what it’s written on (${theme})`, async () => {
        const rgb = (css: string) => (css.startsWith('rgb') ? css.match(/\d+/g)!.map(Number) : [1, 3, 5].map(k => parseInt(canvasColour(css).slice(k, k + 2), 16)));
        const shine = (css: string) => rgb(css).map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, v, k) => sum + v * [0.2126, 0.7152, 0.0722][k], 0);
        const status = (['danger', 'warning', 'info', 'positive', 'muted'] as const).map((s, k) => ({ a: `A${k}`, b: 'B', word: `verdict ${k}`, status: s }));
        // All ten colours, five kinds of pill.
        const { words, boxes } = await drawn(night(PALETTE.map((_, k) => ({ ...caffeine, id: k ? `caffeine ${k}` : 'my tea', name: `Thing ${k}`, route: `Route ${k}` })), { theme, now: { at: EVENING, label: 'now' }, pairs: status, rating: 'rated' }));
        for (const w of words) {
            const on = boxes.findLast(b => w.x + 1 >= b.x && w.x + 1 <= b.x + b.w && w.y - 4 >= b.y && w.y - 4 <= b.y + b.h)!;
            const [a, b] = [shine(w.ink), shine(on.ink)].sort((x, y) => y - x);
            assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${w.text}: ${((a + 0.05) / (b + 0.05)).toFixed(2)}`);
        }
    });

test('every dose is written, however many there were', async () => {
    const at = Array.from({ length: 31 }, (_, k) => k / 4);
    const { said, words } = await drawn(night([{ ...caffeine, at }]));
    const doses = said.filter(t => t.endsWith(' 150 mg'));
    assert.equal(doses.length, 31);
    assert.equal(new Set(doses).size, 31);
    // Under one another, not wherever the line before left off.
    const lefts = new Set(words.filter(w => w.text.endsWith(' 150 mg')).map(w => Math.round(w.x)));
    assert.ok(lefts.size > 1 && lefts.size < 6, `${lefts.size} columns`);
});

test('doses hours apart have a peak each, and those that meet have one', async () => {
    const times = async (at: number[]) => (({ said }) => said[said.indexOf('Peak') + 1])(await drawn(night([{ ...caffeine, at }])));
    assert.equal(await times([0]), '21:15–23:00');
    assert.equal(await times([0, 0.5]), '21:15–23:30');
    assert.equal(await times([0, 2]), '21:15–01:00 next day');
    assert.equal(await times([0, 9]), '21:15–23:00 and 06:15–08:00 next day');
    // More than three are easier seen than read.
    assert.ok(!(await drawn(night([{ ...caffeine, at: [0, 6, 12, 18] }]))).said.includes('Peak'));
});

test('what was typed in has a row like any other, and no column of tiles by itself', async () => {
    const both = await drawn(night([caffeine, tea]));
    assert.equal(both.word('My tea').x, both.word('Caffeine').x);
    assert.ok(both.said.includes('M') && !both.said.includes('C'), 'its first letter where the other has a structure');
    const alone = await drawn(night([tea]));
    assert.ok(!alone.said.includes('M'));
    // Nothing of it can be drawn: one card, its words as far in on the left as on the right.
    assert.equal(alone.cards.length, 1);
    const [name, total] = [alone.word('My tea'), alone.word('2 cups')];
    assert.equal(name.x, SIZE.w - (total.x + total.w));
    assert.ok(alone.said.includes('No data on how long it lasts'));
});

test('what’s turned off leaves nothing behind, not a card or a gap', async () => {
    const p = night([caffeine], { title: 'Friends for dinner', now: { at: EVENING + H, label: 'now' }, pairs: pairsOf(2), rating: 'rated' });
    const all = await drawn(p);
    assert.equal(all.cards.length, 2);
    const bare = await drawn({ ...p, title: undefined, chart: false, structures: false, amounts: false, words: undefined, pairs: undefined, rating: undefined });
    assert.deepEqual(bare.said, ['24', 'Thursday, December 2026', '20:00–21:30', 'Caffeine', 'Oral', '450 mg', 'Oyama Journal', 'journal.mahiro.uk']);
    assert.equal(bare.cards.length, 1);
    // From the card to the foot, as much as from the last pill to it.
    const over = (d: typeof all) => d.word('Oyama Journal').y - Math.max(...d.boxes.filter(b => b.w < SIZE.w).map(b => b.y + b.h));
    assert.ok(Math.abs(over(all) - over(bare)) < 1e-6);
});

test('now is on it only while the night is', async () => {
    const at = async (h: number) => (await drawn(night([caffeine], { now: { at: EVENING + h * H, label: 'now' } }))).said.includes('now');
    assert.deepEqual([await at(1), await at(24 * 5)], [true, false]);
});

test('what didn’t mix is on it two by two, and what there’s no room for is counted', async () => {
    const few = await drawn(night([caffeine], { pairs: [{ a: 'Caffeine', b: 'Alcohol', word: 'Need care together', status: 'warning' }] }));
    assert.ok(few.said.includes('Caffeine + Alcohol') && few.said.includes('Caution'), 'one word is enough beside their names');
    for (const n of [3, 6, 7, 40]) {
        const { said } = await drawn(night([caffeine], { pairs: pairsOf(n) }));
        const shown = said.filter(t => t.includes(' + ')).length;
        const more = said.find(t => /^And \d+ more$/.test(t));
        assert.equal(shown + Number(more?.match(/\d+/)![0] ?? 0), n);
        if (n <= 6) assert.equal(more, undefined);
    }
});

test('pills go along each row as far as they fit', () => {
    assert.deepEqual(pillRows([40, 50, 60, 100, 20], 100, 10, 6), { rows: [[0, 1], [2], [3], [4]], more: 0 });
    // The last row is kept for how many more there are.
    assert.deepEqual(pillRows([90, 90, 90, 40, 40, 90], 100, 10, 3), { rows: [[0], [1]], more: 4 });
    assert.deepEqual(pillRows([90, 90, 90], 100, 10, 3), { rows: [[0], [1], [2]], more: 0 });
    assert.deepEqual(pillRows([], 100, 10, 3), { rows: [], more: 0 });
});

test('peaks that meet, or nearly, are one', () => {
    assert.deepEqual(joinSpans([[60, 90], [0, 30]], 10), [[0, 30], [60, 90]], 'in order');
    assert.deepEqual(joinSpans([[0, 30], [40, 90]], 10), [[0, 90]]);
    assert.deepEqual(joinSpans([[0, 100], [20, 40], [105, 120]], 10), [[0, 120]], 'one inside another');
    assert.deepEqual(joinSpans([], 10), []);
});
