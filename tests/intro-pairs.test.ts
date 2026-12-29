import { data } from './setup';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ComboMatrix, Detail, IndexEntry } from '../src/lib/data';
import { INTRO_PAIRS } from '../src/lib/introPairs';
import { checkPair } from '../src/lib/mix';
import zhHans from '../src/lib/zh-Hans';
import zhHant from '../src/lib/zh-Hant';

/* The intro says what the mix checker would. It keeps its own short list,
   since the catalogue isn't loaded yet when it's shown, so a refresh of the
   data that changes an answer has to change it here too. */

const byId = new Map(data<IndexEntry[]>('index.json').map(e => [e.id, e]));
const matrix = data<ComboMatrix>('combos.json');
const detail = (id: string) => data<Detail>(`substances/${id}.json`);

test('every pair in the intro has the mix checker’s own answer', () => {
    for (const [a, , b, , verdict] of INTRO_PAIRS) {
        const [A, B] = [byId.get(a), byId.get(b)];
        assert.ok(A && B, `${a} and ${b} are in the catalogue`);
        assert.equal(checkPair(A, B, detail(a), detail(b), matrix).verdict, verdict, `${a} + ${b}`);
    }
});

test('every name in the intro’s pairs is the catalogue’s, in each language', () => {
    for (const [a, an, b, bn] of INTRO_PAIRS)
        for (const [id, name] of [
            [a, an],
            [b, bn],
        ]) {
            const e = byId.get(id)!;
            assert.equal(name, e.name);
            assert.equal(zhHant[name], e.zh, name);
            assert.equal(zhHans[name], e.zhHans ?? e.zh, name);
        }
});
