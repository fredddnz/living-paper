import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparePapers, sealComparison, verifyComparison } from '../public/core/paper-comparison.js';
import { digestOf } from '../public/core/canonical.js';
const Q = 'Compare success?';
function source(letter, cohort, n, d) {
    return {
        id: letter.repeat(64),
        title: cohort,
        observation: {
            page: 1,
            quote: "success; higher; per device; standard devices; baseline; at day one; " + cohort + "; " + n + "/" + d,
            method: 'text',
            outcome: 'success',
            direction: 'higher',
            basis: 'per device',
            population: 'standard devices',
            arm: 'baseline',
            window: 'at day one',
            cohort,
            measure: 'absolute-proportion',
            numerator: n,
            denominator: d
        }
    };
}
const unrelated = {
    id: 'c'.repeat(64),
    title: 'Rainfall',
    observation: null
};
const clone = (o)=>JSON.parse(JSON.stringify(o));
const pair = ()=>[
        source('a', 'station Alder', 81, 120),
        source('b', 'station Birch', 33, 60)
    ];
test('+12.5 expected', ()=>{
    const [a, b] = pair();
    const v = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.strictEqual(v.value, 12.5);
});
test('reverse activeIds -12.5', ()=>{
    const [a, b] = pair();
    const v = comparePapers([
        a,
        b
    ], [
        b.id,
        a.id
    ]);
    assert.strictEqual(v.value, -12.5);
});
test('14/40 vs 21/60 zero', ()=>{
    const a = clone(source('a', 'A', 14, 40)), b = clone(source('b', 'B', 21, 60));
    const v = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.strictEqual(v.value, 0);
});
test('withdrawal no-link', ()=>{
    const [a, b] = pair();
    const v = comparePapers([
        a,
        b
    ], [
        a.id
    ]);
    assert.strictEqual(v.kind, 'no-link');
});
test('restore +12.5', ()=>{
    const [a, b] = pair();
    assert.equal(comparePapers([
        a,
        b
    ], [
        b.id
    ]).kind, 'no-link');
    const v = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.strictEqual(v.value, 12.5);
});
test('third unrelated no impact', ()=>{
    const [a, b] = pair();
    const v = comparePapers([
        a,
        unrelated,
        b
    ], [
        a.id,
        unrelated.id,
        b.id
    ]);
    assert.strictEqual(v.value, 12.5);
});
test('per reading precludes numeric', ()=>{
    const [a, b] = pair();
    a.observation.basis = 'per reading';
    const v = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.notStrictEqual(v.kind, 'numeric');
});
test('same cohort precludes numeric', ()=>{
    const a = clone(source('a', 'A', 81, 120)), b = clone(source('b', 'A', 33, 60));
    const v = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.notStrictEqual(v.kind, 'numeric');
});
test('relative change precludes numeric', ()=>{
    const [a, b] = pair();
    a.observation.measure = 'reported';
    const v = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.notStrictEqual(v.kind, 'numeric');
});
test('OCR precludes numeric', ()=>{
    const [a, b] = pair();
    a.observation.method = 'ocr';
    const v = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.equal(v.kind, 'comparison');
});
test('count 81→82 no quote change precludes numeric', ()=>{
    const [a, b] = pair();
    a.observation.numerator = 82;
    const v = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.notStrictEqual(v.kind, 'numeric');
});
test('all-unknown not zero', ()=>{
    const a = clone(source('a', 'A', 81, 120)), b = clone(source('b', 'A', 33, 60));
    a.observation = null;
    b.observation = null;
    const v = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.notStrictEqual(v.value, 0);
});
test('correct envelope verifies match', async ()=>{
    const [a, b] = pair();
    const bundle = await sealComparison({
        sources: [
            a,
            b
        ],
        activeIds: [
            a.id,
            b.id
        ],
        question: Q
    });
    const r = await verifyComparison(bundle);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.match, true);
});
test('nested title tamper no repair !ok', async ()=>{
    const [a, b] = pair();
    const bundle = await sealComparison({
        sources: [
            a,
            b
        ],
        activeIds: [
            a.id,
            b.id
        ],
        question: Q
    });
    bundle.body.sources[0].title = 'Hacked';
    const r = await verifyComparison(bundle);
    assert.strictEqual(r.ok, false);
});
test('rehash recorded.value ok match-false computed 12.5', async ()=>{
    const [a, b] = pair();
    const bundle = await sealComparison({
        sources: [
            a,
            b
        ],
        activeIds: [
            a.id,
            b.id
        ],
        question: Q
    });
    bundle.body.recorded.value = 99;
    bundle.digest = await digestOf(bundle.body);
    const r = await verifyComparison(bundle);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.match, false);
    assert.strictEqual(r.computed.value, 12.5);
});
test('tampered unit minutes rehashed still !ok', async ()=>{
    const [a, b] = pair();
    const bundle = await sealComparison({
        sources: [
            a,
            b
        ],
        activeIds: [
            a.id,
            b.id
        ],
        question: Q
    });
    bundle.body.recorded.unit = 'minutes';
    bundle.digest = await digestOf(bundle.body);
    const r = await verifyComparison(bundle);
    assert.strictEqual(r.ok, false);
});
test('explicitly shared samples and ambiguous count pairs withhold a difference', ()=>{
    for (const suffix of [
        '; overlapping samples',
        '; 22 of 100 were retested'
    ]){
        const [a, b] = pair();
        b.observation.quote += suffix;
        const result = comparePapers([
            a,
            b
        ], [
            a.id,
            b.id
        ]);
        assert.equal(result.kind, 'comparison');
        assert.ok(!Object.hasOwn(result, 'value'));
    }
});
test('two anchored reported observations can be compared without calculating a number', ()=>{
    const [a, b] = pair();
    for (const s of [
        a,
        b
    ]){
        s.observation.measure = 'reported';
        s.observation.numerator = null;
        s.observation.denominator = null;
    }
    const result = comparePapers([
        a,
        b
    ], [
        a.id,
        b.id
    ]);
    assert.equal(result.kind, 'comparison');
    assert.ok(!Object.hasOwn(result, 'value'));
});
