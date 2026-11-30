// The scientific number contract: the traffic experiment (HANDOFF §3) and the Amdahl experiment (HANDOFF §5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { braessTemplate } from '../public/core/templates.js';
import {
  finalizeSpec, execute, judgeClaim, enumerateDomain, analyzeEnumeration, baselineInputs,
  compareOutputs, blankSpec, fmtNum, isRounded,
} from '../public/core/model.js';

const { spec: braess, errors: braessErrors } = finalizeSpec(braessTemplate());

test('the first-work template passes validation', () => {
  assert.deepEqual(braessErrors, []);
  assert.deepEqual(baselineInputs(braess), { N: 4000 });
});

test('number contract: the five traffic volumes in the HANDOFF §3 table', () => {
  const table = [
    [4000, 65, 80, 15],
    [3100, 60.5, 62, 1.5],
    [3000, 60, 60, 0],
    [2900, 59.5, 58, -1.5],
    [2000, 55, 40, -15],
  ];
  for (const [N, tOld, tNew, delta] of table) {
    const r = execute(braess, { N });
    assert.equal(r.status, 'ok');
    assert.equal(r.outputs.T_old, tOld, `N=${N} T_old`);
    assert.equal(r.outputs.T_new, tNew, `N=${N} T_new`);
    assert.equal(r.outputs.delta, delta, `N=${N} delta`);
  }
});

test('the trace records the expression actually interpreted and the substituted values', () => {
  const r = execute(braess, { N: 4000 });
  const tNew = r.trace.find((t) => t.name === 'T_new');
  assert.equal(tNew.expr, 'c_new + 0 + c_new');
  assert.equal(tNew.substituted, '40 + 0 + 40');
  assert.equal(tNew.value, 80);
  assert.equal(r.outputs.T_back, 85, 'textbook: any other route would now take 85 minutes');
  assert.equal(r.units.T_new, 'min');
  assert.equal(r.evidenceType, 'model-derivation');
});

test('the closed forms agree with the equivalent forms in the HANDOFF on the whole domain', () => {
  for (let N = 100; N <= 4000; N += 100) {
    const r = execute(braess, { N }, { trace: false });
    assert.equal(r.outputs.T_old, 45 + N / 200);
    assert.equal(r.outputs.T_new, (2 * N) / 100);
    assert.equal(r.outputs.delta, (3 * N) / 200 - 45);
  }
});

// Independent check that does not use the formulas of the work: enumerate flow assignments on the
// network directly and find the Wardrop equilibria.
// Routes: upper A→C→B (x1), lower A→D→B (x2), shortcut route A→C→D→B (x3).
function equilibria(N, withShortcut) {
  const steps = 100;
  const unit = N / steps;
  const found = [];
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; i + j <= steps; j++) {
      const k = steps - i - j;
      if (!withShortcut && k !== 0) continue;
      const x1 = i * unit;
      const x2 = j * unit;
      const x3 = k * unit;
      const ac = (x1 + x3) / 100;
      const db = (x2 + x3) / 100;
      const cost = [ac + 45, 45 + db, withShortcut ? ac + 0 + db : Infinity];
      const best = Math.min(...cost);
      const flows = [x1, x2, x3];
      // equilibrium: no route that carries cars is slower than the fastest route
      if (flows.every((f, r) => f === 0 || cost[r] <= best + 1e-9)) found.push({ flows, time: best });
    }
  }
  return found;
}

test('independent equilibrium search: without the shortcut the only equilibrium is an even split, and its time equals T_old', () => {
  for (let N = 100; N <= 4000; N += 100) {
    const eq = equilibria(N, false);
    assert.equal(eq.length, 1, `N=${N} should have exactly one equilibrium`);
    assert.deepEqual(eq[0].flows, [N / 2, N / 2, 0]);
    assert.ok(Math.abs(eq[0].time - execute(braess, { N }).outputs.T_old) <= 1e-9);
  }
});

test('independent equilibrium search: with the shortcut the only equilibrium is everyone on A→C→D→B, and its time equals T_new', () => {
  for (let N = 100; N <= 4000; N += 100) {
    const eq = equilibria(N, true);
    assert.equal(eq.length, 1, `N=${N} should have exactly one equilibrium`);
    assert.deepEqual(eq[0].flows, [0, 0, N]);
    const r = execute(braess, { N });
    assert.ok(Math.abs(eq[0].time - r.outputs.T_new) <= 1e-9);
    assert.ok(r.outputs.T_back >= r.outputs.T_new, 'switching back alone is never faster');
  }
});

test('outside the domain (8000): no verdict, and the allowed range is shown', () => {
  const r = execute(braess, { N: 8000 });
  assert.equal(r.status, 'out-of-domain');
  assert.deepEqual(r.outputs, {});
  assert.match(r.domainErrors[0].message, /N = 8000 is outside the domain/);
  assert.match(r.domainErrors[0].message, /100, 200, …, 4000 cars \(step 100, 40 values\)/);
  for (const c of braess.claims) {
    const v = judgeClaim(braess, c, r);
    assert.equal(v.code, 'out-of-domain');
    assert.match(v.text, /no verdict is given/);
  }
  assert.equal(execute(braess, { N: 2050 }).status, 'out-of-domain', 'a value off the step is also outside the domain');
  assert.equal(execute(braess, { N: 0 }).status, 'out-of-domain');
});

const conjecture = {
  id: 'C3', quantifier: 'forall', predicate: 'delta > 0', provenance: 'reader', author: 'Bob',
  text: 'Across the whole adjustable domain of this model, adding the road always makes everyone strictly slower.',
  scope: '', sourceId: null, quote: '', locator: '', at: null, expected: null, expectedText: null,
};
const [c1, c2] = braess.claims;

test('verdicts aim at the claim: N=4000 reproduces the textbook example as stated', () => {
  const r = execute(braess, { N: 4000 });
  assert.equal(judgeClaim(braess, c2, r).code, 'reproduced');
  assert.equal(judgeClaim(braess, c1, r).code, 'witness');
  assert.equal(judgeClaim(braess, conjecture, r).code, 'holds-here');
});

test('verdicts aim at the claim: N=2000 reverses the direction without refuting the textbook example, yet it is a counterexample to the universal conjecture', () => {
  const r = execute(braess, { N: 2000 });
  const v2 = judgeClaim(braess, c2, r);
  assert.equal(v2.code, 'changed-reversed');
  assert.match(v2.text, /does not test this sentence/);
  assert.match(v2.text, /reverses the direction/);
  const v1 = judgeClaim(braess, c1, r);
  assert.equal(v1.code, 'not-here');
  assert.match(v1.text, /does not refute it/);
  assert.match(v1.text, /N = 4000/);
  const v3 = judgeClaim(braess, conjecture, r);
  assert.equal(v3.code, 'counterexample');
  assert.equal(v3.label, 'Counterexample in the domain');
  assert.match(v3.text, /N = 2000 cars is an allowed input, yet the test expression delta > 0 is false/);
});

test('verdicts aim at the claim: N=3000 is an exact tie, which is also a counterexample to "strictly slower"', () => {
  const r = execute(braess, { N: 3000 });
  assert.equal(judgeClaim(braess, c2, r).code, 'changed-tie');
  assert.equal(judgeClaim(braess, conjecture, r).code, 'counterexample');
  assert.equal(judgeClaim(braess, c2, execute(braess, { N: 3500 })).code, 'changed-same');
});

test('a wrongly registered baseline is reported as "Baseline does not reproduce", and both sets of values are kept', () => {
  const wrong = structuredClone(braess);
  wrong.claims[1].expected.T_new = 70;
  const v = judgeClaim(wrong, wrong.claims[1], execute(wrong, { N: 4000 }));
  assert.equal(v.code, 'baseline-mismatch');
  assert.equal(v.label, 'Baseline does not reproduce');
  assert.match(v.text, /T_new = 70/);
  assert.match(v.text, /T_new = 80/);
  const cmp = compareOutputs(wrong, { T_new: 70 }, { T_new: 80 });
  assert.equal(cmp[0].pass, false);
  assert.equal(cmp[0].absDiff, 10);
});

test('full enumeration of the domain: the turning point is exactly N=3000', () => {
  const en = enumerateDomain(braess);
  assert.equal(en.enumerable, true);
  assert.equal(en.count, 40);
  const a = analyzeEnumeration(braess, en, conjecture);
  assert.deepEqual(
    a.segments.map((s) => [s.from, s.to, s.sign, s.count]),
    [[100, 2900, -1, 29], [3000, 3000, 0, 1], [3100, 4000, 1, 10]],
  );
  assert.deepEqual([a.tally.holds, a.tally.fails], [10, 30]);
  assert.match(a.conclusion, /does not hold on the domain: 30 counterexamples/);
  assert.match(a.text, /N = 100…2900: the new road makes everyone faster \(29 points\); N = 3000: exact tie \(1 point\); N = 3100…4000: the new road makes everyone slower \(10 points\)/);
  assert.match(analyzeEnumeration(braess, en, c1).conclusion, /10 witnesses/);
});

// ---------- Amdahl (what the second author enters from blank; here only the numeric core is checked) ----------

function amdahlDraft() {
  const d = blankSpec();
  d.title = 'Give a program eight cores: is it eight times faster?';
  d.question = 'If you give a program eight cores, does it run eight times faster?';
  d.sources.push({ id: 'S1', kind: 'original-research', title: 'Validity of the single processor approach to achieving large scale computing capabilities', authors: 'Gene M. Amdahl', year: '1967', url: 'https://doi.org/10.1145/1465482.1465560', locator: 'AFIPS 1967', excerpt: '', excerptNote: '' });
  d.assumptions.push({ id: 'A1', text: 'Fixed workload' }, { id: 'A2', text: 'The parallel part is shared out ideally' }, { id: 'A3', text: 'No overhead' });
  d.parameters.push(
    { name: 's', label: 'Serial fraction', unit: '', kind: 'real', min: '0', max: '1', step: '', baseline: '0', assumptionIds: [] },
    { name: 'p', label: 'Processors', unit: 'processors', kind: 'integer', min: '1', max: '64', step: '', baseline: '8', assumptionIds: [] },
  );
  d.outputs.push({ name: 'S', label: 'Speedup', unit: '×', expr: '1 / (s + (1-s)/p)', assumptionIds: ['A1', 'A2', 'A3'], primary: true });
  d.claims.push(
    { id: 'C1', quantifier: 'instance', predicate: 'S == 8', provenance: 'adapter', text: 'A fully parallel program is exactly 8 times faster on 8 processors', at: { s: '0', p: '8' }, expectedText: { S: '8' } },
    { id: 'C2', quantifier: 'forall', predicate: 's == 0 or S <= 1/s', provenance: 'adapter', text: 'With a serial part the speedup never exceeds 1/s' },
  );
  d.baseline.expectedText = { S: '8' };
  d.checkpoints.push(
    { id: 'K1', label: '', inputs: { s: '0.25', p: '4' }, expectedText: { S: '16/7' } },
    { id: 'K2', label: '', inputs: { s: '0.25', p: '8' }, expectedText: { S: '32/11' } },
  );
  d.tolerance.abs = '1e-9';
  d.challenge.prompt = 'Change the serial fraction from 0 to 0.25, then raise the processors from 4 to 8. What happens?';
  return d;
}

test('Amdahl: the three acceptance points are within the absolute tolerance 1e-9', () => {
  const { spec, errors } = finalizeSpec(amdahlDraft());
  assert.deepEqual(errors, []);
  assert.equal(spec.tolerance.abs, 1e-9);
  const cases = [
    [{ s: 0, p: 8 }, 8],
    [{ s: 0.25, p: 4 }, 16 / 7],
    [{ s: 0.25, p: 8 }, 32 / 11],
  ];
  for (const [inputs, expected] of cases) {
    const r = execute(spec, inputs);
    assert.equal(r.status, 'ok');
    assert.ok(Math.abs(r.outputs.S - expected) <= 1e-9, `S(${JSON.stringify(inputs)}) = ${r.outputs.S}`);
    assert.equal(r.units.S, '×');
  }
  assert.equal(spec.checkpoints[0].expected.S, 16 / 7, 'an expected value may be written as the constant expression 16/7');
  assert.equal(spec.checkpoints[1].expectedText.S, '32/11');
});

test('Amdahl: domain, whole-number constraint and the universal claim', () => {
  const { spec } = finalizeSpec(amdahlDraft());
  assert.equal(execute(spec, { s: 0.25, p: 3.5 }).status, 'out-of-domain');
  assert.match(execute(spec, { s: 0.25, p: 3.5 }).domainErrors[0].message, /p = 3.5 is not a whole number/);
  assert.equal(execute(spec, { s: 1.2, p: 8 }).status, 'out-of-domain');
  assert.equal(execute(spec, { s: 0, p: 65 }).status, 'out-of-domain');
  assert.equal(judgeClaim(spec, spec.claims[0], execute(spec, { s: 0, p: 8 })).code, 'reproduced');
  assert.equal(judgeClaim(spec, spec.claims[1], execute(spec, { s: 0.25, p: 8 })).code, 'holds-here');
  assert.equal(judgeClaim(spec, spec.claims[0], execute(spec, { s: 0.25, p: 8 })).code, 'changed');
  assert.equal(enumerateDomain(spec).enumerable, false, 'a continuous parameter cannot be enumerated point by point');
  for (const s of [0.01, 0.25, 0.5, 0.99, 1]) {
    for (const p of [1, 2, 8, 64]) {
      const r = execute(spec, { s, p });
      assert.ok(r.outputs.S <= 1 / s + 1e-12, `S ≤ 1/s at s=${s}, p=${p}`);
    }
  }
});

test('studio validation: a formula error is reported on the field it belongs to', () => {
  const d = amdahlDraft();
  d.outputs[0].expr = '1 / (s + (1-s)/q)';
  d.claims[0].predicate = 'S + 1';
  d.parameters[1].max = 'abc';
  d.checkpoints[0].expectedText.S = '16/';
  const { errors } = finalizeSpec(d);
  const at = (path) => errors.find((e) => e.path === path)?.message ?? '';
  assert.match(at('outputs.0.expr'), /Uses the variable "q", which is not defined yet/);
  assert.match(at('claims.0.predicate'), /A test expression must be a comparison or logic expression/);
  assert.match(at('parameters.1.max'), /A numeric value is needed/);
  assert.match(at('checkpoints.0.expected.S'), /An expected value must be a number or a constant expression/);
  const d2 = amdahlDraft();
  d2.checkpoints[1].inputs.p = '99';
  d2.outputs[0].expr = 'fetch(1)';
  const e2 = finalizeSpec(d2).errors;
  assert.match(e2.find((e) => e.path === 'checkpoints.1.inputs.p').message, /is outside the domain/);
  assert.match(e2.find((e) => e.path === 'outputs.0.expr').message, /Unsupported function "fetch"/);
});

test('display rounding only affects what is shown, never the stored value', () => {
  const v = 16 / 7;
  assert.equal(fmtNum(v), '2.2857');
  assert.equal(isRounded(v), true);
  assert.equal(isRounded(60.5), false);
  assert.equal(fmtNum(-15), '−15');
});
