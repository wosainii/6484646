import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import './setup';
import { canvasColour } from '../src/lib/canvasColour';
import { curveIn, inkIn, inkOf, onPage } from '../src/lib/curveColours';
import { phraseList, speak } from '../src/lib/i18n';
import { cleanJournal, emptyJournal, PALETTE, syncMerge, toldApart, type Ingestion } from '../src/lib/journal';
import { DRAWING } from '../src/lib/pictureLayout';

test('a journal kept in the colours before comes back in the ones that took their place', () => {
    const kept = (colors: Record<string, string>) => cleanJournal({ v: 1, ingestions: [], colors }).colors;
    const before = [
        'oklch(62% 0.13 40)',
        'oklch(60% 0.12 250)',
        'oklch(70% 0.13 162)',
        'oklch(70% 0.13 355)',
        'oklch(58% 0.14 330)',
        'oklch(62% 0.11 195)',
        'oklch(58% 0.15 20)',
        'oklch(72% 0.1 228)',
        'oklch(55% 0.13 285)',
        'oklch(66% 0.12 60)',
    ];
    assert.deepEqual(Object.values(kept(Object.fromEntries(before.map((c, k) => [`s${k}`, c])))), PALETTE);
    // The sage, sand and olive from before those too.
    assert.deepEqual(kept({ caffeine: 'oklch(62% 0.12 150)', nicotine: 'oklch(70% 0.13 80)', melatonin: 'oklch(64% 0.12 110)', alcohol: PALETTE[0] }), {
        caffeine: PALETTE[2],
        nicotine: PALETTE[3],
        melatonin: PALETTE[7],
        alcohol: PALETTE[0],
    });
});

/* How far apart two colours look: the distance between them in OKLab, x100,
   as they are and as someone with red-green colour blindness sees them
   (Machado, Oliveira and Fernandes 2009, at full strength). */
const SEEN = {
    all: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
    ],
    protan: [
        [0.152286, 1.052583, -0.204868],
        [0.114503, 0.786281, 0.099216],
        [-0.003882, -0.048116, 1.051998],
    ],
    deutan: [
        [0.367322, 0.860646, -0.227968],
        [0.280085, 0.672501, 0.047413],
        [-0.01182, 0.04294, 0.968881],
    ],
};
function lab(css: string, by: keyof typeof SEEN): number[] {
    const n = parseInt(canvasColour(css).slice(1), 16);
    const lin = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    const [r, g, b] = SEEN[by].map(m => Math.min(1, Math.max(0, m[0] * lin[0] + m[1] * lin[1] + m[2] * lin[2])));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
        m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
        s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const apart = (a: string, b: string, by: keyof typeof SEEN) => 100 * Math.hypot(...lab(a, by).map((v, k) => v - lab(b, by)[k]));

for (const dark of [false, true])
    test(`any two curve colours are easy to tell apart on the ${dark ? 'dark' : 'light'} page`, () => {
        const set = PALETTE.map(c => curveIn(c, dark));
        for (let i = 0; i < set.length; i++)
            for (let j = i + 1; j < set.length; j++) {
                const pair = `${i + 1} and ${j + 1}`;
                assert.ok(apart(set[i], set[j], 'all') >= 15, `${pair}: ${apart(set[i], set[j], 'all').toFixed(1)}`);
                assert.ok(Math.min(apart(set[i], set[j], 'protan'), apart(set[i], set[j], 'deutan')) >= 6, `${pair}, red-green colour blind`);
            }
    });

test('the page’s curve tokens are the same colours', () => {
    const css = fs.readFileSync('src/styles/oyama-tokens.css', 'utf8');
    const [light, dark] = [css.slice(0, css.indexOf('\n.dark {')), css.slice(css.indexOf('\n.dark {'))];
    PALETTE.forEach((c, k) => {
        const token = (from: string) => from.match(new RegExp(`--curve-${k + 1}: ([^;]+);`))?.[1];
        assert.equal(token(light), curveIn(c, false));
        assert.equal(token(dark), curveIn(c, true));
        // As a page draws it, read back by a canvas.
        assert.equal(curveIn(onPage(c), true), curveIn(c, true));
        // The step of it that words are in, asked for by either.
        const ink = (from: string) => from.match(new RegExp(`--curve-${k + 1}-ink: ([^;]+);`))?.[1];
        assert.equal(ink(light), inkIn(c, false));
        assert.equal(ink(dark), inkIn(onPage(c), true));
        for (const from of [c, onPage(c)]) assert.ok(inkOf(from).startsWith(`var(--curve-${k + 1}-ink,`));
    });
    assert.equal(onPage('#123456'), '#123456');
    assert.equal(inkIn('#123456', true), '#123456');
});

/** How bright a colour is, as contrast is worked out from (WCAG 2). */
function shine(css: string): number {
    const n = parseInt(canvasColour(css).slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => (Math.max(shine(a), shine(b)) + 0.05) / (Math.min(shine(a), shine(b)) + 0.05);

/* A name is told from another by its colour alone, with no mark before it, so
   that colour has to be readable as words, and still look like its curve's. */
for (const dark of [false, true])
    test(`a name in its curve’s colour can be read on the ${dark ? 'dark' : 'light'} page, and told from another`, () => {
        const css = fs.readFileSync('src/styles/oyama-tokens.css', 'utf8');
        const part = dark ? css.slice(css.indexOf('\n.dark {')) : css.slice(0, css.indexOf('\n.dark {'));
        const token = (name: string) => part.match(new RegExp(`--${name}: ([^;]+);`))![1];
        const inks = PALETTE.map(c => inkIn(c, dark));
        inks.forEach((ink, k) => {
            for (const ground of ['bg', 'surface-hover']) assert.ok(contrast(ink, token(ground)) >= 4.5, `${k + 1} on ${ground}: ${contrast(ink, token(ground)).toFixed(2)}`);
            const [, , hue] = curveIn(PALETTE[k], dark).match(/[\d.]+/g)!.map(Number);
            assert.ok(Math.abs(Number(ink.match(/[\d.]+/g)![2]) - hue) <= 8, `${k + 1} keeps its hue`);
            for (let j = 0; j < k; j++) assert.ok(apart(ink, inks[j], 'all') >= 8, `${j + 1} and ${k + 1}: ${apart(ink, inks[j], 'all').toFixed(1)}`);
        });
    });

test('two things taken in one session never share a colour, however many the journal has', () => {
    const DAY = 86_400_000;
    const dose = (k: number, time: number): Ingestion => ({ id: `d${k}`, substance: `s${k}`, name: `s${k}`, route: 'Oral', dose: 1, unit: 'mg', estimate: false, time });
    // Eight nights a week apart, five things on each, none of them twice.
    const ingestions = Array.from({ length: 40 }, (_, k) => dose(k, Math.floor(k / 5) * 7 * DAY + (k % 5) * 3_600_000));
    const { colors } = syncMerge({ ...emptyJournal(), ingestions }, emptyJournal());
    for (let night = 0; night < 8; night++) assert.equal(new Set(ingestions.slice(night * 5, night * 5 + 5).map(i => colors[i.substance])).size, 5, `night ${night + 1}`);
    // And each colour is worn as often as any other.
    const worn = PALETTE.map(c => Object.values(colors).filter(x => x === c).length);
    assert.ok(Math.max(...worn) - Math.min(...worn) <= 1, worn.join());
});

test('two that each had their colour already change when they meet in one session', () => {
    const H = 3_600_000;
    const dose = (substance: string, hours: number): Ingestion => ({ id: `${substance}-${hours}`, substance, name: substance, route: 'Oral', dose: 1, unit: 'mg', estimate: false, time: hours * H });
    const [terracotta, , green] = PALETTE;
    // Alcohol long before, then a night with both, further apart than a session's gap but with something between them.
    const ingestions = [dose('alcohol', 0), dose('pregabalin', 1000), dose('phenobarbital', 1001), dose('pregabalin', 1010), dose('alcohol', 1015)];
    const colors = { alcohol: terracotta, pregabalin: green, phenobarbital: terracotta };
    const next = toldApart({ ingestions, colors });
    // The one that's been worn longest stays.
    assert.equal(next.alcohol, terracotta);
    assert.equal(next.pregabalin, green);
    assert.ok(PALETTE.includes(next.phenobarbital) && ![terracotta, green].includes(next.phenobarbital), next.phenobarbital);
    // Done again, or merged with an account that still has the old ones, it's the same.
    assert.equal(toldApart({ ingestions, colors: next }), next);
    const old = { ...emptyJournal(), ingestions, colors };
    assert.deepEqual(syncMerge(old, old).colors, next);
    assert.deepEqual(syncMerge({ ...old, colors: next }, old).colors, next);
    // Never in one session: the same colour is left alone.
    const alone = { ingestions: [dose('a', 0), dose('b', 100)], colors: { a: green, b: green } };
    assert.equal(toldApart(alone), alone.colors);
});

test('with more in one session than there are colours, it still comes to an end', () => {
    const ingestions = Array.from({ length: 23 }, (_, k): Ingestion => ({ id: `d${k}`, substance: `s${k}`, name: `s${k}`, route: 'Oral', dose: 1, unit: 'mg', estimate: false, time: k * 60_000 }));
    const next = toldApart({ ingestions, colors: Object.fromEntries(ingestions.map(i => [i.substance, PALETTE[0]])) });
    const worn = PALETTE.map(c => Object.values(next).filter(x => x === c).length);
    assert.ok(Math.max(...worn) - Math.min(...worn) <= 1, worn.join());
    assert.equal(toldApart({ ingestions, colors: next }), next);
});

test('the picture draws structures in the site’s own line', () => {
    const css = fs.readFileSync('src/styles/oyama-tokens.css', 'utf8');
    const lines = [...css.matchAll(/--illustration-line:\s*([^;]+);/g)].map(m => m[1].trim());
    assert.deepEqual([...new Set(lines)], [DRAWING.light, DRAWING.dark]);
});

test('a list of names has no spaces between Chinese words, and has them beside Latin letters', () => {
    speak('zh-Hans', { ' and ': ' 和 ', ', ': '、' });
    assert.equal(phraseList(['咖啡因', '酒精']), '咖啡因和酒精');
    assert.equal(phraseList(['LSD', '酒精', 'GHB']), 'LSD、酒精和 GHB');
    assert.equal(phraseList(['15:52', '18:22']), '15:52 和 18:22');
    speak('en', null);
    assert.equal(phraseList(['Caffeine', 'Alcohol']), 'Caffeine and Alcohol');
});
