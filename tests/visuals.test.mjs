// Animated pictures and named parameter values: validation and the numbers they show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { finalizeSpec, execute, baselineInputs, blankSpec, conditionsText, valueLabel, diffSpecs } from '../public/core/model.js';
import { visualFrame, frameValues, describeFrame, raceOrder, visualById, defaultVisual, VISUAL_KINDS } from '../public/core/visuals.js';
import { braessTemplate } from '../public/core/templates.js';

// A small valid work: Amdahl's speedup with two parameters.
function speedup(extra = {}) {
  const s = blankSpec();
  Object.assign(s, {
    title: 'Give a program more cores',
    question: 'Does eight times the cores give eight times the speed?',
    sources: [{ id: 'S1', kind: 'worked-example', title: 'A note on speedup', authors: 'A. Author' }],
    assumptions: [{ id: 'A1', text: 'A fixed fraction of the work is serial.' }],
    parameters: [
      { name: 's', label: 'Serial fraction', unit: '', kind: 'real', min: 0, max: 1, step: '', baseline: 0.25, assumptionIds: ['A1'] },
      { name: 'p', label: 'Processors', unit: '', kind: 'integer', min: 1, max: 64, step: '', baseline: 8, assumptionIds: [] },
    ],
    outputs: [
      { name: 'S', label: 'Speedup', unit: '×', expr: '1 / (s + (1 - s) / p)', primary: true, assumptionIds: ['A1'] },
      { name: 'lost', label: 'Speed lost to serial work', unit: '×', expr: 'p - S', primary: false, assumptionIds: [] },
      { name: 'share', label: 'Share of the ideal speed', unit: '%', expr: '100 * S / p', primary: false, assumptionIds: [] },
    ],
    claims: [{ id: 'C1', text: 'More processors never slow the program down.', quantifier: 'forall', provenance: 'adapter', predicate: 'S >= 1' }],
    baseline: { evidenceType: 'model-derivation', expectedText: { S: '32/11' } },
    tolerance: { abs: '1e-9' },
    challenge: { prompt: 'Find the serial fraction at which 64 processors give less than 10 times the speed.', guessPrompt: '', guessOptions: [] },
    ...extra,
  });
  return s;
}

const PICTURES = [
  { id: 'V1', kind: 'bars', title: 'Speed with p processors', unit: '×', items: [{ label: 'Ideal', value: 'p', icon: '✨' }, { label: 'Real', value: 'S' }], highlight: '2' },
  { id: 'V2', kind: 'race', title: 'Who finishes the job first?', unit: 's', better: 'lower', items: [{ label: 'One processor', value: '100', icon: '🐢' }, { label: 'p processors', value: '100 / S', icon: '🚀' }] },
  { id: 'V3', kind: 'dots', title: 'How much of the ideal speed is left', value: 'share', total: 100, filledLabel: 'kept', emptyLabel: 'lost' },
  { id: 'V4', kind: 'gauge', title: 'Speedup', unit: '×', value: 'S', min: '1', max: 'p' },
  { id: 'V5', kind: 'balance', title: 'Kept against lost', unit: '×', items: [{ label: 'Kept', value: 'S' }, { label: 'Lost', value: 'lost' }] },
  { id: 'V6', kind: 'parts', title: 'Where the time goes', unit: '', items: [{ label: 'Serial', value: 's' }, { label: 'Parallel', value: '(1 - s) / p' }] },
];

test('a work with all kinds of picture validates, and each picture keeps only the fields of its kind', () => {
  const { spec, errors } = finalizeSpec(speedup({ visuals: PICTURES.map((v) => ({ ...v, junk: 'dropped', total: v.total ?? '' })) }));
  assert.deepEqual(errors, []);
  assert.equal(spec.visuals.length, 6);
  assert.deepEqual(Object.keys(spec.visuals[0]).sort(), ['highlight', 'id', 'items', 'kind', 'title', 'unit']);
  assert.deepEqual(spec.visuals[0].items[0], { label: 'Ideal', value: 'p', icon: '✨' });
  assert.deepEqual(spec.visuals[0].items[1], { label: 'Real', value: 'S' });
  assert.equal(spec.visuals[1].better, 'lower');
  assert.deepEqual(Object.keys(spec.visuals[2]).sort(), ['emptyLabel', 'filledLabel', 'id', 'kind', 'title', 'total', 'unit', 'value']);
  assert.equal(spec.visuals[2].total, 100);
  assert.equal(visualById(spec, 'V4').kind, 'gauge');
  assert.equal(defaultVisual(spec).id, 'V1');
  // a second pass changes nothing
  assert.equal(JSON.stringify(finalizeSpec(spec).spec), JSON.stringify(spec));
});

test('a steps picture carries labels and notes, and no formulas', () => {
  const steps = { id: 'V1', kind: 'steps', title: 'How the study went', items: [{ label: 'Recruit', note: '120 volunteers' }, { label: 'Measure', note: 'twice a day', icon: '📏' }, { label: 'Compare' }] };
  const { spec, errors } = finalizeSpec(speedup({ visuals: [steps] }));
  assert.deepEqual(errors, []);
  assert.deepEqual(spec.visuals[0].items[1], { label: 'Measure', note: 'twice a day', icon: '📏' });
  const frame = visualFrame(spec.visuals[0], execute(spec, baselineInputs(spec)));
  assert.equal(frame.ok, true);
  assert.deepEqual(frameValues(frame), []);
  assert.match(describeFrame(frame), /Step 1: Recruit \(120 volunteers\)\. Step 2: Measure/);
});

test('a work without pictures keeps no "visuals" key', () => {
  for (const visuals of [undefined, [], null]) {
    const { spec, errors } = finalizeSpec(speedup(visuals === undefined ? {} : { visuals }));
    assert.deepEqual(errors, []);
    assert.ok(!('visuals' in spec));
  }
  const template = finalizeSpec(braessTemplate());
  const again = finalizeSpec(template.spec);
  assert.equal(JSON.stringify(again.spec), JSON.stringify(template.spec));
});

test('mistakes in a picture are reported on the field they belong to', () => {
  const bad = [
    { id: 'V1', kind: 'pie', title: 'x' },
    { id: 'V1', kind: 'bars', items: [{ label: 'A', value: 'p' }] },
    { id: 'V3', kind: 'bars', items: [{ label: 'A', value: 'nope + 1' }, { label: '', value: 'S' }, { label: 'C', value: 'S > 1' }, { label: 'D', value: '' }] },
    { id: 'V4', kind: 'balance', items: [{ label: 'only one', value: 'S' }] },
    { id: 'V5', kind: 'dots', value: 'share', total: 5 },
    { id: 'V6', kind: 'gauge', value: 'S', min: '', max: 'p )' },
    { id: 'V7', kind: 'steps', items: [{ label: 'alone' }] },
  ];
  const { errors } = finalizeSpec(speedup({ visuals: bad }));
  const at = (path) => errors.filter((e) => e.path === path).map((e) => e.message).join(' | ');
  assert.match(at('visuals'), /at most 6 pictures/);
  assert.match(at('visuals.0.kind'), /Choose what kind/);
  assert.match(at('visuals.1.id'), /missing or duplicated/);
  assert.match(at('visuals.2.items.0.value'), /"nope", which is not a parameter or an output/);
  assert.match(at('visuals.2.items.1.label'), /short label/);
  assert.match(at('visuals.2.items.2.value'), /not a true\/false test/);
  assert.match(at('visuals.2.items.3.value'), /Enter a number or a formula/);
  assert.match(at('visuals.3.items'), /exactly 2 items/);
  assert.match(at('visuals.4.total'), /from 10 to 400/);
  assert.match(at('visuals.5.min'), /Enter a number or a formula/);
  assert.ok(at('visuals.5.max').length > 0, 'a formula that does not parse is reported');
  assert.match(at('visuals.6.items'), /2 to 7 items/);
});

test('icons are short text: markup and control characters never reach a spec', () => {
  const { spec } = finalizeSpec(speedup({ visuals: [{ id: 'V1', kind: 'bars', items: [{ label: 'A', value: 'p', icon: '<img src=x onerror=alert(1)>' }, { label: 'B', value: 'S', icon: '🚗' }] }] }));
  assert.equal(/[<>&"']/.test(spec.visuals[0].items[0].icon), false);
  assert.ok(spec.visuals[0].items[0].icon.length <= 16);
  assert.equal(spec.visuals[0].items[1].icon, '🚗');
});

test('a frame holds the numbers of one run, computed by the interpreter', () => {
  const { spec } = finalizeSpec(speedup({ visuals: PICTURES }));
  const run = execute(spec, { s: 0.25, p: 8 });
  const S = 32 / 11;

  const bars = visualFrame(spec.visuals[0], run);
  assert.equal(bars.ok, true);
  assert.deepEqual(frameValues(bars), [8, S]);
  assert.equal(bars.highlight, 1);
  assert.equal(describeFrame(bars), 'Speed with p processors. Ideal 8 ×; Real 2.91 ×.');

  const race = visualFrame(spec.visuals[1], run);
  assert.deepEqual(frameValues(race), [100, 100 / S]);
  assert.deepEqual(raceOrder(race), [1, 0], 'the smaller time finishes first');
  assert.match(describeFrame(race), /p processors finishes first\.$/);
  assert.deepEqual(raceOrder({ ...race, better: 'higher' }), [0, 1]);

  const dots = visualFrame(spec.visuals[2], run);
  assert.equal(dots.value, 36, '100 × (32/11) / 8 = 36.36… is shown as 36 dots');
  assert.ok(Math.abs(dots.exact - 36.3636363636) < 1e-6);
  assert.equal(describeFrame(dots), 'How much of the ideal speed is left. 36 of 100 kept; 64 lost.');

  const gauge = visualFrame(spec.visuals[3], run);
  assert.deepEqual([gauge.value, gauge.min, gauge.max], [S, 1, 8]);
  assert.match(describeFrame(gauge), /2\.91 × on a scale from 1 to 8\./);

  const balance = visualFrame(spec.visuals[4], run);
  assert.match(describeFrame(balance), /Lost is heavier\.$/);

  const parts = visualFrame(spec.visuals[5], run);
  assert.deepEqual(frameValues(parts), [0.25, 0.75 / 8]);
  assert.match(describeFrame(parts), /Serial 0\.25 \(73%\); Parallel 0\.0938 \(27%\)\./);
});

test('a run without a result gives a frame without numbers, and a tie is called a tie', () => {
  const { spec } = finalizeSpec(speedup({ visuals: PICTURES }));
  const outside = execute(spec, { s: 2, p: 8 });
  assert.equal(outside.status, 'out-of-domain');
  for (const v of spec.visuals) {
    const frame = visualFrame(v, outside);
    assert.equal(frame.ok, false);
    assert.ok(frameValues(frame).every((x) => x === null));
    assert.match(describeFrame(frame), /No result at these conditions\./);
  }
  const one = execute(spec, { s: 0.25, p: 1 });
  assert.match(describeFrame(visualFrame(spec.visuals[1], one)), /A tie at the front\./);
  // a gauge whose scale has no width cannot be drawn
  assert.equal(visualFrame(spec.visuals[3], one).ok, false);
  // dots never leave the grid
  const all = visualFrame({ ...spec.visuals[2], value: '250' }, one);
  assert.equal(all.value, 100);
  assert.equal(visualFrame({ ...spec.visuals[2], value: '0 - 5' }, one).value, 0);
});

test('a tour scene may show a picture by its id, and a missing picture is reported', () => {
  const tour = { scenes: [
    { id: 'T1', kind: 'title', narration: 'Hello.' },
    { id: 'T2', kind: 'set', inputs: { p: 8 }, view: 'V2', narration: 'Watch the race.' },
    { id: 'T3', kind: 'sweep', param: 'p', from: 1, to: 64, seconds: 5, view: 'chart', narration: 'More and more processors.' },
    { id: 'T4', kind: 'set', inputs: {}, view: 'V9', narration: 'Missing.' },
    { id: 'T5', kind: 'set', inputs: {}, view: 'whatever', narration: 'Unknown words fall back.' },
  ] };
  const { spec, errors } = finalizeSpec(speedup({ visuals: PICTURES, tour }));
  assert.deepEqual(errors.map((e) => e.path), ['tour.scenes.3.view']);
  assert.deepEqual(spec.tour.scenes.map((sc) => sc.view), [undefined, 'V2', 'chart', 'auto', 'auto']);
});

test('the values of a whole-number parameter can be named', () => {
  const groups = { name: 'g', label: 'Group', unit: '', kind: 'integer', min: 1, max: 3, step: '', baseline: 1, choices: ['Placebo', 'Low dose', 'High dose'], assumptionIds: [] };
  const base = speedup();
  base.parameters.push(groups);
  base.outputs.push({ name: 'score', label: 'Score', unit: 'points', expr: 'if(g == 1, 71.2, if(g == 2, 78.9, 83.1))', primary: true, assumptionIds: [] });
  const { spec, errors } = finalizeSpec(base);
  assert.deepEqual(errors, []);
  const g = spec.parameters[2];
  assert.equal(valueLabel(g, 2), 'Low dose');
  assert.equal(valueLabel(g, 4), null);
  assert.equal(valueLabel(spec.parameters[1], 8), null);
  assert.equal(conditionsText(spec, { s: 0.25, p: 8, g: 3 }), 's = 0.25, p = 8, g = 3 (High dose)');
  assert.equal(execute(spec, { s: 0.25, p: 8, g: 2 }).outputs.score, 78.9);

  const wrong = (choices, extra = {}) => {
    const d = speedup();
    d.parameters.push({ ...groups, choices, ...extra });
    return finalizeSpec(d).errors.filter((e) => e.path === 'parameters.2.choices').map((e) => e.message).join(' ');
  };
  assert.match(wrong(['A', 'B']), /Name each of the 3 allowed values/);
  assert.match(wrong(['A', '', 'C']), /1 to 60 characters/);
  assert.match(wrong(['A', 'B', 'C'], { kind: 'real' }), /whole-number parameter with step 1/);
  // no names: no key
  const plain = speedup();
  plain.parameters.push({ ...groups, choices: [] });
  assert.ok(!('choices' in finalizeSpec(plain).spec.parameters[2]));
});

test('the version diff reports changed pictures', () => {
  const a = finalizeSpec(speedup({ visuals: PICTURES })).spec;
  const b = structuredClone(a);
  b.visuals.pop();
  const rows = diffSpecs(a, b).filter((i) => i.section === 'Paper and tour');
  assert.deepEqual(rows.map((r) => r.kind), ['changed']);
  assert.match(rows[0].text, /Animated pictures: 6 → 5/);
  assert.match(diffSpecs(a, a).find((i) => /Animated pictures/.test(i.text)).text, /unchanged \(6\)/);
  assert.equal(Object.keys(VISUAL_KINDS).length, 7);
});
