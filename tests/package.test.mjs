// Work files: sealing, checking, a three-generation relay, and the kinds of file that would mislead a reader.
import test from 'node:test';
import assert from 'node:assert/strict';
import { braessTemplate } from '../public/core/templates.js';
import { finalizeSpec, execute, baselineInputs } from '../public/core/model.js';
import { sealRecord, checkRecord, buildPackage, readPackage, verifyVersion, lineageOf, fileNameFor, slugOf } from '../public/core/pkg.js';
import { makeRootVersion, makeChildVersion, makeRun, makeVerification, branchSpec, changedInputsText } from '../public/core/records.js';
import { canonicalize, digestOf } from '../public/core/canonical.js';
import { repack } from './helpers.mjs';

const { spec } = finalizeSpec(braessTemplate());

async function threeGenerations() {
  const v1 = await makeRootVersion({ spec, name: 'Alice', contribution: 'First release', now: '2026-11-16T08:00:00.000Z', workId: 'work-test' });
  const r2000 = execute(spec, { N: 2000 });
  const run1 = await makeRun({ versionId: v1.id, result: r2000, name: 'Bob', purpose: 'explore', now: '2026-11-16T09:00:00.000Z' });
  const b2 = branchSpec(spec, { inputs: r2000.inputs, outputs: r2000.outputs });
  assert.deepEqual(b2.errors, []);
  const v2 = await makeChildVersion({ parent: v1, spec: b2.spec, name: 'Bob', role: 'brancher', contribution: 'Changed to 2000', now: '2026-11-16T09:01:00.000Z' });
  const r3000 = execute(b2.spec, { N: 3000 });
  const b3 = branchSpec(b2.spec, { inputs: r3000.inputs, outputs: r3000.outputs });
  const v3 = await makeChildVersion({ parent: v2, spec: b3.spec, name: 'Carol', role: 'brancher', contribution: 'Changed to 3000', now: '2026-11-16T10:00:00.000Z' });
  return { v1, v2, v3, run1 };
}

test('canonical JSON does not depend on key order, and digests are stable', async () => {
  assert.equal(canonicalize({ b: 1, a: [2, { d: 1, c: -0 }] }), '{"a":[2,{"c":0,"d":1}],"b":1}');
  assert.equal(await digestOf({ a: 1, b: 2 }), await digestOf({ b: 2, a: 1 }));
  assert.throws(() => canonicalize({ x: NaN }));
});

test('a sealed version: the id comes from the content, and changing one word fails the check', async () => {
  const { v1 } = await threeGenerations();
  assert.match(v1.id, /^lpv-[0-9a-f]{16}$/);
  assert.equal((await checkRecord(v1)).ok, true);
  const tampered = structuredClone(v1);
  tampered.body.publisher.name = 'Impostor';
  const c = await checkRecord(tampered);
  assert.equal(c.ok, false);
  assert.match(c.reason, /does not match its digest/);
});

test('a child version carries its parent id and its changes; the parent stays as it was', async () => {
  const { v1, v2, v3 } = await threeGenerations();
  assert.equal(v2.body.parentId, v1.id);
  assert.equal(v3.body.parentId, v2.id);
  assert.deepEqual([v1.body.generation, v2.body.generation, v3.body.generation], [1, 2, 3]);
  assert.deepEqual(baselineInputs(v1.body.spec), { N: 4000 });
  assert.deepEqual(baselineInputs(v2.body.spec), { N: 2000 });
  assert.deepEqual(baselineInputs(v3.body.spec), { N: 3000 });
  assert.equal(v2.body.spec.baseline.expected.T_old, 55);
  assert.equal(v2.body.spec.baseline.expected.T_new, 40);
  assert.ok(v2.body.change.items.some((i) => i.section === 'Baseline conditions' && /4000 → 2000/.test(i.text)));
  assert.ok(v2.body.change.items.some((i) => i.section === 'Formulas and program' && i.kind === 'same'));
  assert.equal(changedInputsText(spec, { N: 4000 }, { N: 2000 }), 'Changed Total traffic (N) from 4000 to 2000 cars');
  assert.equal((await checkRecord(v1)).ok, true);
});

test('a three-generation package: the other end reads the whole lineage and every byline', async () => {
  const { v1, v2, v3, run1 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v3.id, versions: [v3, v1, v2], runs: [run1], exportedBy: 'Carol', exportedAt: '2026-11-16T10:05:00.000Z' });
  const report = await readPackage(JSON.stringify(pkg));
  assert.equal(report.ok, true, report.problems?.join(' '));
  assert.deepEqual(report.lineage.map((v) => v.id), [v1.id, v2.id, v3.id]);
  assert.deepEqual(report.lineage.map((v) => v.body.publisher.name), ['Alice', 'Bob', 'Carol']);
  assert.deepEqual(report.counts, { versions: 3, runs: 1, findings: 0, verifications: 0 });
  assert.equal(report.notRunnable.length, 0);
  assert.match(fileNameFor(v3), /^add-a-road-to-the-city-who-gets-home\.gen3\.[0-9a-f]{8}\.lpaper\.json$/);
  assert.equal(slugOf('  ???  '), 'work');
  assert.equal(lineageOf(new Map(report.lineage.map((v) => [v.id, v])), v3.id).length, 3);
});

test('independent verification: when consistent, every item shows the publisher\'s record next to the value computed here', async () => {
  const { v1, v2, run1 } = await threeGenerations();
  const rep = await verifyVersion(v2);
  assert.equal(rep.status, 'consistent');
  const base = rep.items.find((i) => i.target.type === 'baseline');
  assert.deepEqual(base.inputs, { N: 2000 });
  const tNew = base.comparisons.find((c) => c.name === 'T_new');
  assert.deepEqual([tNew.recorded, tNew.recomputed, tNew.pass, tNew.tolerance], [40, 40, true, 1e-9]);
  assert.equal(rep.items.filter((i) => i.target.type === 'checkpoint').length, 4);
  const rep1 = await verifyVersion(v1, { runs: [run1] });
  assert.equal(rep1.status, 'consistent');
  assert.equal(rep1.items.filter((i) => i.target.type === 'run').length, 1);
  const vr = await makeVerification({ report: rep1, name: 'Carol', now: '2026-11-16T10:02:00.000Z', environment: 'node-test' });
  assert.equal(vr.body.verifier.name, 'Carol');
  assert.equal((await checkRecord(vr)).ok, true);
});

test('failure path: a damaged snapshot fails the integrity check and nothing is imported', async () => {
  const { v1, v2 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v2.id, versions: [v1, v2], exportedBy: 'Bob', exportedAt: 'x' });
  const text = JSON.stringify(pkg).replace('"baseline":4000', '"baseline":4100');
  assert.notEqual(text, JSON.stringify(pkg));
  const report = await readPackage(text);
  assert.equal(report.ok, false);
  assert.equal(report.status, 'integrity-failed');
  assert.match(report.problems.join(''), /does not match its digest/);
  assert.match(report.problems.join(''), /Nothing was imported/);
});

test('failure path: a truncated file, an unknown format version, a missing ancestor', async () => {
  const { v1, v2 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v2.id, versions: [v1, v2], exportedBy: 'Bob', exportedAt: 'x' });
  assert.equal((await readPackage(JSON.stringify(pkg).slice(0, 500))).status, 'not-json');
  assert.equal((await readPackage(JSON.stringify({ ...pkg, formatVersion: 7 }))).status, 'unsupported-format');
  assert.equal((await readPackage(JSON.stringify({ hello: 'world' }))).status, 'unsupported-format');
  const noParent = { ...pkg, records: pkg.records.filter((r) => r.id !== v1.id) };
  noParent.manifestDigest = await digestOf({ head: noParent.head, manifest: noParent.records.map((r) => ({ type: r.type, id: r.id, digest: r.digest })) });
  const rep = await readPackage(JSON.stringify(noParent));
  assert.equal(rep.status, 'broken-reference');
  const dropped = { ...pkg, records: pkg.records.slice(0, 1) };
  assert.equal((await readPackage(JSON.stringify(dropped))).status, 'integrity-failed', 'the record list was cut');
});

test('failure path: an unknown runner version can be read but not executed, and verification says so', async () => {
  const { v1 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v1.id, versions: [v1], exportedBy: 'Alice', exportedAt: 'x' });
  const future = await repack(pkg, (rec) => { rec.body.spec.runner = { language: 'lp-expr', version: 99 }; });
  const report = await readPackage(JSON.stringify(future));
  assert.equal(report.ok, true);
  assert.equal(report.notRunnable[0].status, 'unsupported-runner');
  assert.match(report.problems[0], /runner lp-expr v99 is not supported/);
  const rep = await verifyVersion(report.head);
  assert.equal(rep.status, 'unsupported-runner');
  assert.equal(rep.items.length, 0);
  assert.equal(execute(report.head.body.spec, { N: 4000 }).status, 'unsupported-runner');
});

test('failure path: a well-formed file with a wrongly recorded result does not reproduce, and both values are shown side by side', async () => {
  const { v1 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v1.id, versions: [v1], exportedBy: 'Alice', exportedAt: 'x' });
  const wrong = await repack(pkg, (rec) => {
    rec.body.spec.baseline.expected.T_new = 70;
    rec.body.spec.baseline.expectedText.T_new = '70';
  });
  const report = await readPackage(JSON.stringify(wrong));
  assert.equal(report.ok, true, 'the file itself is self-consistent, so the check should pass');
  assert.equal(report.notRunnable.length, 0);
  const rep = await verifyVersion(report.head);
  assert.equal(rep.status, 'mismatch');
  const base = rep.items.find((i) => i.target.type === 'baseline');
  assert.equal(base.status, 'mismatch');
  const tNew = base.comparisons.find((c) => c.name === 'T_new');
  assert.deepEqual([tNew.recorded, tNew.recomputed, tNew.pass], [70, 80, false]);
  const tOld = base.comparisons.find((c) => c.name === 'T_old');
  assert.deepEqual([tOld.recorded, tOld.recomputed, tOld.pass], [65, 65, true]);
});

test('failure path: a "formula" that smuggles in arbitrary code is never executed; the status is that it cannot be executed', async () => {
  const { v1 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v1.id, versions: [v1], exportedBy: 'Alice', exportedAt: 'x' });
  for (const evil of ['fetch("https://example.com")', '(() => { while(true){} })()', 'globalThis.alert(1)']) {
    const bad = await repack(pkg, (rec) => { rec.body.spec.outputs[0].expr = evil; });
    const report = await readPackage(JSON.stringify(bad));
    assert.equal(report.ok, true);
    assert.equal(report.notRunnable[0].status, 'exec-error');
    const rep = await verifyVersion(report.head);
    assert.equal(rep.status, 'exec-error');
    assert.equal(execute(report.head.body.spec, { N: 4000 }).status, 'exec-error');
  }
});

test('a wrongly recorded earlier run: that run does not reproduce while the baseline still does', async () => {
  const { v1, run1 } = await threeGenerations();
  const { kind, formatVersion, ...rest } = structuredClone(run1.body);
  void kind; void formatVersion;
  rest.outputs.T_new = 41;
  const forged = await sealRecord('run', rest);
  const rep = await verifyVersion(v1, { runs: [forged] });
  assert.equal(rep.status, 'mismatch');
  assert.equal(rep.items.find((i) => i.target.type === 'baseline').status, 'consistent');
  const item = rep.items.find((i) => i.target.type === 'run');
  assert.equal(item.status, 'mismatch');
  assert.deepEqual(item.comparisons.find((c) => c.name === 'T_new').recomputed, 40);
});
