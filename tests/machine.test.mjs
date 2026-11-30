// Paper machines: the prepared machine checks out and reproduces its numbers; pulling a paper out
// removes exactly what that paper carried; a bad machine is refused with a reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { checkMachine, runMachine, partSpecsFrom, machineControls, baselineControls, sensitivity, lineOf, stepEvidence, checkMachineQuotes, machinesFor, MAX_PAPERS } from '../public/core/machine.js';
import { loadMachine, listMachines } from '../server/machine-route.mjs';
import { createServer } from '../server.mjs';

const bundle = await loadMachine('forecast-battery');
const { specs, problems } = partSpecsFrom(bundle.machine, bundle.drafts);
const machine = bundle.machine;
const clone = () => structuredClone(machine);
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

test('the prepared machine reads its three living versions and passes its check', () => {
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(specs).sort(), ['julch', 'kapoor', 'miseta']);
  const r = checkMachine(machine, specs);
  assert.deepEqual(r.errors, []);
  assert.equal(r.ok, true);
});

test('at the baseline the chain gives the numbers the machine promises', () => {
  const run = runMachine(machine, specs, {});
  near(run.steps.cut.value, 3.182271298);
  near(run.steps.lost.value, 4.367725906);
  near(run.steps.extra.value, 0.145340984);
  near(run.steps.per_kwh.value, 0.96531277);
  assert.equal(run.steps.cost.value, 23);
  near(run.steps.share.value, 4.197012042);
  assert.equal(run.steps.cut.state, 'paper');
  assert.equal(run.steps.extra.state, 'assumption');
  assert.equal(run.steps.budget.state, 'witness');
  assert.equal(run.answers.forecast.option.label, 'Far less: under 1% more');
  assert.equal(run.answers.pays.option.label, 'No, not even a tenth');
});

test('pulling a paper out turns only what it carried into gaps, and putting it back restores every number', () => {
  const base = runMachine(machine, specs, {});
  const noKapoor = runMachine(machine, specs, {}, { pulled: ['kapoor'] });
  assert.equal(noKapoor.steps.cut.state, 'gap');
  assert.equal(noKapoor.steps.extra.state, 'unknown');
  assert.deepEqual(noKapoor.steps.extra.missing, ['kapoor']);
  assert.equal(noKapoor.answers.forecast.state, 'unknown');
  assert.equal(noKapoor.answers.pays.state, 'answered');
  assert.equal(noKapoor.steps.share.value, base.steps.share.value);

  const noJulch = runMachine(machine, specs, {}, { pulled: ['julch'] });
  assert.equal(noJulch.answers.pays.state, 'unknown');
  assert.deepEqual(noJulch.answers.pays.missing, ['julch']);
  assert.equal(noJulch.steps.extra.value, base.steps.extra.value);

  const noMiseta = runMachine(machine, specs, {}, { pulled: ['miseta'] });
  assert.equal(noMiseta.answers.forecast.state, 'unknown');
  assert.equal(noMiseta.answers.pays.state, 'unknown');
  assert.equal(noMiseta.steps.cut.state, 'paper');

  const noWitness = runMachine(machine, specs, {}, { pulled: ['ghiassi'] });
  assert.equal(noWitness.steps.budget.state, 'gap');
  assert.equal(noWitness.answers.pays.value, base.answers.pays.value);

  const back = runMachine(machine, specs, {}, { pulled: [] });
  assert.deepEqual(back.steps, base.steps);
});

test('the knobs move the numbers the way the formulas say', () => {
  const pumped = runMachine(machine, specs, { tech: 1 });
  assert.equal(pumped.steps.cost.value, 5);
  near(pumped.steps.share.value, 19.306255394);
  const twice = runMachine(machine, specs, { cycles: 2 });
  near(twice.steps.share.value, 4.197012042 / 2);
  const lear = runMachine(machine, specs, { forecaster: 1 });
  assert.equal(lear.steps.cut.value, 0);
  assert.equal(lear.steps.extra.value, 0);
  const steep = runMachine(machine, specs, { k: 3 });
  near(steep.steps.extra.value, 3 * 0.145340984);
  assert.equal(steep.answers.forecast.option.label, 'Far less: under 1% more');
});

test('each answer rests on its own line of steps, knobs and papers', () => {
  assert.deepEqual(lineOf(machine, 'forecast'), { steps: ['cut', 'lost', 'extra'], controls: ['forecaster', 'k'], parts: ['kapoor', 'miseta'], witnesses: [] });
  const pays = lineOf(machine, 'pays');
  assert.deepEqual(pays.steps, ['earn', 'per_kwh', 'cost', 'share']);
  assert.deepEqual(pays.controls, ['cycles', 'tech']);
  assert.deepEqual(pays.parts.sort(), ['julch', 'miseta']);
  assert.deepEqual(pays.witnesses, ['budget']);
});

test('which knob matters most: storage technology, then charges per day; the forecast does not touch the second answer', () => {
  const s = sensitivity(machine, specs, {}, 'pays');
  assert.deepEqual(s.filter((x) => x.matters).map((x) => x.name), ['tech', 'cycles']);
  assert.equal(s.find((x) => x.name === 'forecaster').matters, false);
  const f = sensitivity(machine, specs, {}, 'forecast');
  assert.deepEqual(f.filter((x) => x.matters).map((x) => x.name).sort(), ['forecaster', 'k']);
});

test('the knobs offer the choices of the living versions they come from', () => {
  const c = machineControls(machine, specs);
  assert.equal(c.find((x) => x.name === 'tech').choices[0], 'Pumped hydro');
  assert.equal(c.find((x) => x.name === 'forecaster').values.length, 6);
  assert.equal(c.find((x) => x.name === 'cycles').kind, 'assumption');
  assert.deepEqual(baselineControls(machine, specs), { forecaster: 6, k: 1, cycles: 1, tech: 5 });
});

test('a step points to the page of the setting it shows', () => {
  const cost = machine.steps.find((s) => s.id === 'cost');
  assert.match(stepEvidence(machine, specs, cost, { g: 5 }).quote, /Li-ion batteries today/);
  assert.match(stepEvidence(machine, specs, cost, { g: 1 }).quote, /PSH systems/);
  assert.equal(stepEvidence(machine, specs, cost, { g: 3 }).quote, '');
  assert.equal(stepEvidence(machine, specs, cost, { g: 3 }).page, 8);
  const per = machine.steps.find((s) => s.id === 'per_kwh');
  assert.equal(stepEvidence(machine, specs, per).part, 'miseta');
});

test('quotes are looked up in the PDFs that are here, and reported when a PDF is not', async () => {
  const texts = { 'miseta:11': 'By using this method, the pro fi t of the system can be increased by up to 46.26% with predicted exchange rates. The largest percentage pro fi t (52.94%) was more than 50% compared to the non- controlled case. The largest daily pro fi t (465.48 EUR /1000) was obtained for the system' };
  const r = await checkMachineQuotes(machine, async (part, page) => (part === 'miseta' ? texts[`${part}:${page}`] ?? '' : null));
  const miseta = r.items.filter((i) => i.part === 'miseta');
  assert.deepEqual(miseta.map((i) => i.status), ['found', 'found', 'found', 'missing']);
  assert.ok(r.items.filter((i) => i.part !== 'miseta').every((i) => i.status === 'no-pdf'));
});

test('a bad machine is refused with a reason', () => {
  const cases = [
    [(m) => { delete m.steps.find((s) => s.id === 'extra').assumption; }, 'steps.2.assumption'],
    [(m) => { m.steps.find((s) => s.id === 'share').expr = '100 * per_kwh / price'; }, 'steps.6.expr'],
    [(m) => { m.steps.find((s) => s.id === 'cost').output = 'cheapest'; }, 'steps.5.output'],
    [(m) => { m.steps.find((s) => s.id === 'share').expr = 'budget * 2'; }, 'steps.6.expr'],
    [(m) => { m.answers[1].options[1].when = 'share >= 1 and share < 100'; }, 'answers.1.options'],
    [(m) => { m.controls[3].baseline = 9; }, 'controls.3.baseline'],
    [(m) => { m.controls[1].note = ''; }, 'controls.1.note'],
    [(m) => { m.steps[0].inputs = { m: 'tech' }; }, 'steps.0.inputs.m'],
    [(m) => { m.parts[1].sha256 = m.parts[0].sha256; }, 'parts'],
    [(m) => { m.expected.share = '5'; }, 'expected.share'],
    [(m) => { m.steps[1].source.page = 40; }, 'steps.1.source.page'],
    [(m) => { m.parts = Array.from({ length: MAX_PAPERS + 1 }, (_, i) => ({ ...m.parts[0], key: `p${i}`, sha256: String(i).padStart(64, '0') })); }, 'parts'],
  ];
  for (const [change, path] of cases) {
    const m = clone();
    change(m);
    const r = checkMachine(m, specs);
    assert.equal(r.ok, false, `refuses: ${path}`);
    assert.ok(r.errors.some((e) => e.path === path), `${path} in ${JSON.stringify(r.errors.map((e) => e.path))}`);
  }
});

test('machines are found for a set of PDFs when at least two of their papers are in it', () => {
  const list = [{ ...machine, parts: machine.parts }];
  const shas = machine.parts.map((p) => p.sha256);
  assert.equal(machinesFor(list, [shas[0]]).length, 0);
  assert.deepEqual(machinesFor(list, [shas[0], shas[2], 'f'.repeat(64)])[0].here, ['kapoor', 'julch']);
  assert.equal(machinesFor(list, shas)[0].here.length, 4);
});

test('the server lists the machine and serves it with its living versions, and nothing outside the folder', async () => {
  const list = await listMachines();
  assert.deepEqual(list.map((m) => m.id), ['forecast-battery']);
  assert.equal(list[0].parts.length, 4);
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (p) => new Promise((resolve, reject) => http.get(base + p, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }).on('error', reject));
  try {
    const one = await get('/api/machines/forecast-battery');
    assert.equal(one.status, 200);
    const body = JSON.parse(one.body);
    assert.deepEqual(Object.keys(body.drafts).sort(), ['julch', 'kapoor', 'miseta']);
    assert.equal((await get('/api/machines/no-such-machine')).status, 404);
    assert.equal((await get('/api/machines/..%2F..%2Fpackage')).status, 404);
    assert.equal((await get('/api/machines')).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
