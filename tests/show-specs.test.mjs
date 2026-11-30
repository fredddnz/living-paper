// The two shared fixture works must stay valid, reproducible and playable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { finalizeSpec, execute, baselineInputs, verifyTargets, overallStatus, judgeAll, evalPredicate } from '../public/core/model.js';
import { visualFrame } from '../public/core/visuals.js';
import { inputsAfter, tourSeconds } from '../public/core/tour.js';
import { speedupSpec, dosesSpec } from '../e2e/fixtures/show-specs.mjs';

for (const [name, make] of [['speedup', speedupSpec], ['doses', dosesSpec]]) {
  test(`fixture work "${name}" validates, reproduces its registered values and draws every picture`, () => {
    const { spec, errors } = finalizeSpec(make());
    assert.deepEqual(errors, []);
    const targets = [
      { target: { type: 'baseline', id: 'baseline', label: 'Baseline' }, inputs: baselineInputs(spec), expected: spec.baseline.expected },
      ...spec.checkpoints.map((k) => ({ target: { type: 'checkpoint', id: k.id, label: k.label }, inputs: k.inputs, expected: k.expected })),
      ...spec.claims.filter((c) => c.quantifier === 'instance').map((c) => ({ target: { type: 'claim', id: c.id, label: c.text }, inputs: c.at, expected: c.expected })),
    ];
    assert.equal(overallStatus(verifyTargets(spec, targets)), 'consistent');
    const run = execute(spec, baselineInputs(spec));
    assert.equal(run.status, 'ok');
    for (const v of spec.visuals) assert.equal(visualFrame(v, run).ok, true, `${v.id} draws at the baseline`);
    assert.equal(judgeAll(spec, run).length, spec.claims.length);
    // exactly one guess option is true at the conditions of the guess scene
    const hits = spec.challenge.guessOptions.filter((o) => evalPredicate(spec, o.when, run));
    assert.equal(hits.length, 1);
    // every scene of the tour leaves the inputs inside the domain
    spec.tour.scenes.forEach((sc, i) => assert.equal(execute(spec, inputsAfter(spec.tour, i, baselineInputs(spec))).status, 'ok', `after scene ${sc.id}`));
    assert.ok(tourSeconds(spec.tour) > 30);
  });
}

test('the two fixtures cover a model and reported results', () => {
  const speed = finalizeSpec(speedupSpec()).spec;
  assert.deepEqual(speed.visuals.map((v) => v.kind), ['race', 'bars', 'dots', 'gauge', 'balance', 'parts']);
  const doses = finalizeSpec(dosesSpec()).spec;
  assert.deepEqual(doses.parameters[0].choices, ['Placebo', 'Low dose', 'High dose']);
  assert.equal(doses.visuals.at(-1).kind, 'steps');
  assert.equal(execute(doses, { g: 3 }).outputs.extra, 22);
});
