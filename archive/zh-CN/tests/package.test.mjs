// 发行包：封存、校验、三代接力、以及四种"会误导读者"的文件。
import test from 'node:test';
import assert from 'node:assert/strict';
import { braessTemplate } from '../public/core/templates.js';
import { finalizeSpec, execute, baselineInputs } from '../public/core/model.js';
import { sealRecord, checkRecord, buildPackage, readPackage, verifyVersion, lineageOf, fileNameFor } from '../public/core/pkg.js';
import { makeRootVersion, makeChildVersion, makeRun, makeVerification, branchSpec } from '../public/core/records.js';
import { canonicalize, digestOf } from '../public/core/canonical.js';
import { repack } from './helpers.mjs';

const { spec } = finalizeSpec(braessTemplate());

async function threeGenerations() {
  const v1 = await makeRootVersion({ spec, name: '甲', contribution: '首发', now: '2026-11-16T08:00:00.000Z', workId: 'work-test' });
  const r2000 = execute(spec, { N: 2000 });
  const run1 = await makeRun({ versionId: v1.id, result: r2000, name: '乙', purpose: 'explore', now: '2026-11-16T09:00:00.000Z' });
  const b2 = branchSpec(spec, { inputs: r2000.inputs, outputs: r2000.outputs });
  assert.deepEqual(b2.errors, []);
  const v2 = await makeChildVersion({ parent: v1, spec: b2.spec, name: '乙', role: 'brancher', contribution: '改为 2000', now: '2026-11-16T09:01:00.000Z' });
  const r3000 = execute(b2.spec, { N: 3000 });
  const b3 = branchSpec(b2.spec, { inputs: r3000.inputs, outputs: r3000.outputs });
  const v3 = await makeChildVersion({ parent: v2, spec: b3.spec, name: '丙', role: 'brancher', contribution: '改为 3000', now: '2026-11-16T10:00:00.000Z' });
  return { v1, v2, v3, run1 };
}

test('规范化 JSON 与键序无关，摘要稳定', async () => {
  assert.equal(canonicalize({ b: 1, a: [2, { d: 1, c: -0 }] }), '{"a":[2,{"c":0,"d":1}],"b":1}');
  assert.equal(await digestOf({ a: 1, b: 2 }), await digestOf({ b: 2, a: 1 }));
  assert.throws(() => canonicalize({ x: NaN }));
});

test('封存的版本：标识由内容导出，改一个字就校验失败', async () => {
  const { v1 } = await threeGenerations();
  assert.match(v1.id, /^lpv-[0-9a-f]{16}$/);
  assert.equal((await checkRecord(v1)).ok, true);
  const tampered = structuredClone(v1);
  tampered.body.publisher.name = '冒名者';
  const c = await checkRecord(tampered);
  assert.equal(c.ok, false);
  assert.match(c.reason, /内容与摘要不符/);
});

test('子版本带父标识与改动；父版本保持不变', async () => {
  const { v1, v2, v3 } = await threeGenerations();
  assert.equal(v2.body.parentId, v1.id);
  assert.equal(v3.body.parentId, v2.id);
  assert.deepEqual([v1.body.generation, v2.body.generation, v3.body.generation], [1, 2, 3]);
  assert.deepEqual(baselineInputs(v1.body.spec), { N: 4000 });
  assert.deepEqual(baselineInputs(v2.body.spec), { N: 2000 });
  assert.deepEqual(baselineInputs(v3.body.spec), { N: 3000 });
  assert.equal(v2.body.spec.baseline.expected['T旧'], 55);
  assert.equal(v2.body.spec.baseline.expected['T新'], 40);
  assert.ok(v2.body.change.items.some((i) => i.section === '基线条件' && /4000 → 2000/.test(i.text)));
  assert.ok(v2.body.change.items.some((i) => i.section === '公式与程序' && i.kind === 'same'));
  assert.equal((await checkRecord(v1)).ok, true);
});

test('三代发行包：导出后在另一端读出完整作品线与署名', async () => {
  const { v1, v2, v3, run1 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v3.id, versions: [v3, v1, v2], runs: [run1], exportedBy: '丙', exportedAt: '2026-11-16T10:05:00.000Z' });
  const report = await readPackage(JSON.stringify(pkg));
  assert.equal(report.ok, true, report.problems?.join(' '));
  assert.deepEqual(report.lineage.map((v) => v.id), [v1.id, v2.id, v3.id]);
  assert.deepEqual(report.lineage.map((v) => v.body.publisher.name), ['甲', '乙', '丙']);
  assert.deepEqual(report.counts, { versions: 3, runs: 1, findings: 0, verifications: 0 });
  assert.equal(report.notRunnable.length, 0);
  assert.match(fileNameFor(v3), /第3代\.[0-9a-f]{8}\.lpaper\.json$/);
  assert.equal(lineageOf(new Map(report.lineage.map((v) => [v.id, v])), v3.id).length, 3);
});

test('独立复验：一致时逐项给出发行者记录与本机算得', async () => {
  const { v1, v2, run1 } = await threeGenerations();
  const rep = await verifyVersion(v2);
  assert.equal(rep.status, 'consistent');
  const base = rep.items.find((i) => i.target.type === 'baseline');
  assert.deepEqual(base.inputs, { N: 2000 });
  const tNew = base.comparisons.find((c) => c.name === 'T新');
  assert.deepEqual([tNew.recorded, tNew.recomputed, tNew.pass, tNew.tolerance], [40, 40, true, 1e-9]);
  assert.equal(rep.items.filter((i) => i.target.type === 'checkpoint').length, 4);
  const rep1 = await verifyVersion(v1, { runs: [run1] });
  assert.equal(rep1.status, 'consistent');
  assert.equal(rep1.items.filter((i) => i.target.type === 'run').length, 1);
  const vr = await makeVerification({ report: rep1, name: '丙', now: '2026-11-16T10:02:00.000Z', environment: 'node-test' });
  assert.equal(vr.body.verifier.name, '丙');
  assert.equal((await checkRecord(vr)).ok, true);
});

test('失败路径：损坏的快照 → 内容校验失败，什么都不导入', async () => {
  const { v1, v2 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v2.id, versions: [v1, v2], exportedBy: '乙', exportedAt: 'x' });
  const text = JSON.stringify(pkg).replace('"baseline":4000', '"baseline":4100');
  assert.notEqual(text, JSON.stringify(pkg));
  const report = await readPackage(text);
  assert.equal(report.ok, false);
  assert.equal(report.status, 'integrity-failed');
  assert.match(report.problems.join(''), /内容与摘要不符/);
  assert.match(report.problems.join(''), /未导入任何内容/);
});

test('失败路径：文件被截断、格式版本未知、缺少祖先', async () => {
  const { v1, v2 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v2.id, versions: [v1, v2], exportedBy: '乙', exportedAt: 'x' });
  assert.equal((await readPackage(JSON.stringify(pkg).slice(0, 500))).status, 'not-json');
  assert.equal((await readPackage(JSON.stringify({ ...pkg, formatVersion: 7 }))).status, 'unsupported-format');
  assert.equal((await readPackage(JSON.stringify({ hello: 'world' }))).status, 'unsupported-format');
  const noParent = { ...pkg, records: pkg.records.filter((r) => r.id !== v1.id) };
  noParent.manifestDigest = await digestOf({ head: noParent.head, manifest: noParent.records.map((r) => ({ type: r.type, id: r.id, digest: r.digest })) });
  const rep = await readPackage(JSON.stringify(noParent));
  assert.equal(rep.status, 'broken-reference');
  const dropped = { ...pkg, records: pkg.records.slice(0, 1) };
  assert.equal((await readPackage(JSON.stringify(dropped))).status, 'integrity-failed', '清单被删改');
});

test('失败路径：未知运行器版本 → 可读但不可执行，复验状态明确', async () => {
  const { v1 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v1.id, versions: [v1], exportedBy: '甲', exportedAt: 'x' });
  const future = await repack(pkg, (rec) => { rec.body.spec.runner = { language: 'lp-expr', version: 99 }; });
  const report = await readPackage(JSON.stringify(future));
  assert.equal(report.ok, true);
  assert.equal(report.notRunnable[0].status, 'unsupported-runner');
  assert.match(report.problems[0], /lp-expr v99 不受支持/);
  const rep = await verifyVersion(report.head);
  assert.equal(rep.status, 'unsupported-runner');
  assert.equal(rep.items.length, 0);
  assert.equal(execute(report.head.body.spec, { N: 4000 }).status, 'unsupported-runner');
});

test('失败路径：格式正确但历史结果被记错 → 复验不一致，两组数值并列', async () => {
  const { v1 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v1.id, versions: [v1], exportedBy: '甲', exportedAt: 'x' });
  const wrong = await repack(pkg, (rec) => {
    rec.body.spec.baseline.expected['T新'] = 70;
    rec.body.spec.baseline.expectedText['T新'] = '70';
  });
  const report = await readPackage(JSON.stringify(wrong));
  assert.equal(report.ok, true, '文件自身是自洽的，校验应通过');
  assert.equal(report.notRunnable.length, 0);
  const rep = await verifyVersion(report.head);
  assert.equal(rep.status, 'mismatch');
  const base = rep.items.find((i) => i.target.type === 'baseline');
  assert.equal(base.status, 'mismatch');
  const tNew = base.comparisons.find((c) => c.name === 'T新');
  assert.deepEqual([tNew.recorded, tNew.recomputed, tNew.pass], [70, 80, false]);
  const tOld = base.comparisons.find((c) => c.name === 'T旧');
  assert.deepEqual([tOld.recorded, tOld.recomputed, tOld.pass], [65, 65, true]);
});

test('失败路径：包里夹带任意代码的"公式" → 不执行，状态为表达式无法执行', async () => {
  const { v1 } = await threeGenerations();
  const pkg = await buildPackage({ headId: v1.id, versions: [v1], exportedBy: '甲', exportedAt: 'x' });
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

test('历史运行被记错 → 该条历史运行复验不一致，基线仍一致', async () => {
  const { v1, run1 } = await threeGenerations();
  const { kind, formatVersion, ...rest } = structuredClone(run1.body);
  rest.outputs['T新'] = 41;
  const forged = await sealRecord('run', rest);
  const rep = await verifyVersion(v1, { runs: [forged] });
  assert.equal(rep.status, 'mismatch');
  assert.equal(rep.items.find((i) => i.target.type === 'baseline').status, 'consistent');
  const item = rep.items.find((i) => i.target.type === 'run');
  assert.equal(item.status, 'mismatch');
  assert.deepEqual(item.comparisons.find((c) => c.name === 'T新').recomputed, 40);
});
