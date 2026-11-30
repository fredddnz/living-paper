import test from 'node:test';
import assert from 'node:assert/strict';
import { baselineInputs, blankSpec, finalizeSpec } from '../public/core/model.js';
import { buildPackage, readPackage, sealRecord, verifyVersion } from '../public/core/pkg.js';
import { findingForBranch, makeRootVersion } from '../public/core/records.js';
import { createScenarioChallenge } from '../public/core/scenario-challenge.js';

const now = '2026-01-02T12:00:00.000Z';
const statement = 'This two-sided job takes fourteen impressions.';

async function printJob() {
  const root = finalizeSpec({
    ...blankSpec(),
    title: 'The invented print room', question: 'How long does a one-sided job take?',
    sources: [{ id: 's1', kind: 'worked-example', title: 'Invented press worksheet', authors: 'Demo editor' }],
    parameters: [{ name: 'sheets', label: 'Sheets', kind: 'integer', min: 1, max: 20, baseline: 6 }],
    outputs: [
      { name: 'impressions', label: 'Impressions', unit: 'prints', expr: 'sheets' },
      { name: 'minutes', label: 'Press time', unit: 'min', expr: 'impressions / 2', primary: false },
    ],
    claims: [{ id: 'c1', text: 'Each sheet takes at least one impression.', quantifier: 'forall',
      predicate: 'impressions >= sheets', provenance: 'source', sourceId: 's1' }],
    baseline: { expectedText: { impressions: '6', minutes: '3' } },
    challenge: { prompt: 'Try a different job size.' },
  });
  assert.deepEqual(root.errors, []);
  const parent = await makeRootVersion({ spec: root.spec, name: 'Demo editor', now, workId: 'work-print-room' });
  const spec = structuredClone(root.spec);
  spec.title = 'A two-sided print job';
  spec.question = 'How long does a two-sided job take across several presses?';
  spec.parameters.push({ name: 'presses', label: 'Active presses', kind: 'integer', min: 0, max: 4, baseline: 2 });
  spec.outputs[0].expr = '2 * sheets';
  spec.outputs[1].expr = 'impressions / presses';
  // A stale primary value and no secondary value must both be replaced by the actual calculation.
  spec.baseline = { expected: { impressions: 6 }, expectedText: { impressions: '6' } };
  return { parent, spec, inputs: { sheets: 7, presses: 3 }, name: '  Demo challenger  ', statement: '  ' + statement + '  ', now };
}

async function exportChallenge(args) {
  const { version, run, finding } = await createScenarioChallenge(args);
  const pkg = await buildPackage({
    headId: version.id, versions: [version, args.parent], runs: [run], findings: [finding],
    exportedBy: 'Demo challenger', exportedAt: now,
  });
  return JSON.stringify(pkg);
}

test('the imported print scenario replays the child baseline and the linked run, including its unrounded secondary output', async () => {
  const args = await printJob();
  const original = structuredClone(args);
  const imported = await readPackage(await exportChallenge(args));
  assert.deepEqual(args, original);
  assert.equal(imported.ok, true, imported.problems?.join(' '));
  assert.deepEqual(imported.notRunnable, []);
  assert.deepEqual(imported.counts, { versions: 2, runs: 1, findings: 1, verifications: 0 });

  const child = imported.head;
  assert.deepEqual(imported.lineage.map(v => v.id), [args.parent.id, child.id]);
  assert.equal(child.body.parentId, args.parent.id);
  assert.equal(child.body.workId, args.parent.body.workId);
  assert.equal(child.body.generation, 2);
  assert.equal(child.body.role, 'challenger');
  assert.equal(child.body.branch.type, 'observation');
  assert.equal(child.body.branch.statement, statement);
  assert.equal(child.body.branch.claimId, 'c1');
  assert.deepEqual(child.body.branch.fromInputs, { sheets: 6 });
  assert.deepEqual(child.body.branch.toInputs, args.inputs);
  assert.deepEqual(baselineInputs(child.body.spec), args.inputs);
  const expected = { impressions: 14, minutes: 14 / 3 };
  assert.deepEqual(child.body.spec.baseline.expected, expected);
  assert.deepEqual(child.body.spec.baseline.expectedText, { impressions: '14', minutes: String(14 / 3) });

  const run = imported.records.find(r => r.type === 'run');
  const finding = imported.records.find(r => r.type === 'finding');
  assert.equal(run.body.versionId, child.id);
  assert.equal(run.body.purpose, 'baseline');
  assert.equal(run.body.status, 'ok');
  assert.deepEqual(run.body.inputs, args.inputs);
  assert.equal(finding.body.versionId, child.id);
  assert.equal(finding.body.runId, run.id);
  assert.equal(finding.body.type, 'observation');
  assert.equal(finding.body.claimId, child.body.branch.claimId);
  assert.equal(finding.body.statement, statement);
  assert.equal(findingForBranch(child, [finding])?.id, finding.id);
  assert.equal(findingForBranch(child, [{ ...finding, body: { ...finding.body, versionId: args.parent.id } }]), null);
  assert.deepEqual(finding.body.inputs, args.inputs);
  assert.match(finding.body.observation, /impressions = 14/);
  assert.deepEqual(run.body.outputs, expected);
  for (const byline of [child.body.publisher, run.body.executedBy, finding.body.author]) {
    assert.deepEqual(byline, { name: 'Demo challenger', selfDeclared: true });
  }
  assert.deepEqual([child.body.publishedAt, run.body.executedAt, finding.body.createdAt], [now, now, now]);

  const report = await verifyVersion(child, { runs: [run], findings: [finding] });
  assert.equal(report.status, 'consistent');
  assert.deepEqual(report.items.map(item => item.target.id), ['baseline', run.id]);
  for (const item of report.items) {
    assert.deepEqual(item.inputs, args.inputs);
    assert.deepEqual(item.recorded, expected);
    assert.deepEqual(item.recomputed, expected);
    assert.ok(item.comparisons.every(comparison => comparison.pass));
  }
});

test('a challenge on a multi-claim paper can attach to one named claim or to the edition', async () => {
  const args = await printJob();
  args.spec.claims.push({ ...args.spec.claims[0], id: 'c2', text: 'The second testable claim.' });
  const general = await createScenarioChallenge(args);
  assert.equal(general.finding.body.claimId, null);
  const targeted = await createScenarioChallenge({ ...args, claimId: 'c2' });
  assert.equal(targeted.version.body.branch.claimId, 'c2');
  assert.equal(targeted.finding.body.claimId, 'c2');
  await assert.rejects(createScenarioChallenge({ ...args, claimId: 'unknown' }), /claim/i);
});

test('a correctly sealed run with a wrong press time is distinguished from the fresh calculation', async () => {
  const { version, run } = await createScenarioChallenge(await printJob());
  const incorrect = await sealRecord('run', { ...run.body, outputs: { ...run.body.outputs, minutes: 4 } });
  const report = await verifyVersion(version, { runs: [incorrect] });
  assert.equal(report.status, 'mismatch');
  assert.equal(report.items.find(item => item.target.type === 'baseline').status, 'consistent');
  const item = report.items.find(item => item.target.id === incorrect.id);
  assert.deepEqual([item.recorded.minutes, item.recomputed.minutes], [4, 14 / 3]);
});

test('a published scenario can itself be challenged', async () => {
  const args = await printJob();
  const first = await createScenarioChallenge(args);
  const next = await createScenarioChallenge({
    ...args, parent: first.version, spec: first.version.body.spec, inputs: { sheets: 9, presses: 3 },
    name: 'Second demo challenger', statement: 'Nine sheets take six minutes.',
  });
  assert.equal(next.version.body.generation, 3);
  assert.equal(next.version.body.parentId, first.version.id);
  assert.equal(next.version.body.workId, args.parent.body.workId);
  assert.deepEqual(next.version.body.branch.fromInputs, first.run.body.inputs);
  assert.deepEqual(next.run.body.outputs, { impressions: 18, minutes: 6 });
});

test('editing one formula byte in the exported JSON fails package integrity', async () => {
  const text = await exportChallenge(await printJob());
  const edited = text.replace('"expr":"impressions / presses"', '"expr":"impressions * presses"');
  assert.notEqual(edited, text);
  const imported = await readPackage(edited);
  assert.equal(imported.ok, false);
  assert.equal(imported.status, 'integrity-failed');
});

test('publication requires a display name and a statement', async () => {
  const args = await printJob();
  for (const field of ['name', 'statement']) {
    for (const value of [undefined, '  ', 42]) {
      await assert.rejects(createScenarioChallenge({ ...args, [field]: value }), new RegExp(field, 'i'));
    }
  }
});

test('a parent must be an intact version with a valid lineage identity', async () => {
  const args = await printJob();
  const altered = structuredClone(args.parent);
  altered.body.spec.title += ' edited';
  for (const parent of [null, await sealRecord('run', {}), altered, { ...args.parent, id: 'lpv-0000000000000000' }]) {
    await assert.rejects(createScenarioChallenge({ ...args, parent }), /parent/i);
  }
  for (const fields of [{ workId: ' ' }, { generation: 0 }, { generation: 2, parentId: null }, { formatVersion: 99 }]) {
    const parent = await sealRecord('version', { ...args.parent.body, ...fields });
    await assert.rejects(createScenarioChallenge({ ...args, parent }), /parent/i);
  }
});

test('the chosen inputs must supply every scenario parameter and satisfy its domain', async () => {
  const args = await printJob();
  for (const inputs of [{ sheets: 7 }, { sheets: 7, presses: '3' }, { sheets: 7, presses: 5 }, { sheets: 7, presses: 1.5 }]) {
    await assert.rejects(createScenarioChallenge({ ...args, inputs }), /presses/i);
  }
  await assert.rejects(createScenarioChallenge({ ...args, inputs: { ...args.inputs, copies: 2 } }), /copies/i);
});

test('a bad formula or a calculation that fails at the chosen inputs prevents publication', async () => {
  const args = await printJob();
  await assert.rejects(createScenarioChallenge({ ...args, inputs: { sheets: 7, presses: 0 } }), /zero/i);
  args.spec.outputs[1].expr = 'impressions / unregistered';
  await assert.rejects(createScenarioChallenge(args), /unregistered/i);
});
