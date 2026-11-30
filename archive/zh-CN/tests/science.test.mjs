// 科学数值合同：交通实验（HANDOFF §3）与 Amdahl 实验（HANDOFF §5）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { braessTemplate } from '../public/core/templates.js';
import {
  finalizeSpec, execute, judgeClaim, enumerateDomain, analyzeEnumeration, baselineInputs,
  compareOutputs, blankSpec, fmtNum, isRounded,
} from '../public/core/model.js';

const { spec: braess, errors: braessErrors } = finalizeSpec(braessTemplate());

test('首例模板通过校验', () => {
  assert.deepEqual(braessErrors, []);
  assert.deepEqual(baselineInputs(braess), { N: 4000 });
});

test('数值合同：HANDOFF §3 表中五个车流量', () => {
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
    assert.equal(r.outputs['T旧'], tOld, `N=${N} T旧`);
    assert.equal(r.outputs['T新'], tNew, `N=${N} T新`);
    assert.equal(r.outputs['Δ'], delta, `N=${N} Δ`);
  }
});

test('执行轨迹记录了实际解释的表达式和代入值', () => {
  const r = execute(braess, { N: 4000 });
  const tNew = r.trace.find((t) => t.name === 'T新');
  assert.equal(tNew.expr, 'c新 + 0 + c新');
  assert.equal(tNew.substituted, '40 + 0 + 40');
  assert.equal(tNew.value, 80);
  assert.equal(r.outputs['T退'], 85, '教材：其它路线此时要 85 分钟');
  assert.equal(r.units['T新'], '分');
  assert.equal(r.evidenceType, 'model-derivation');
});

test('闭式与 HANDOFF 的等价写法在整个定义域一致', () => {
  for (let N = 100; N <= 4000; N += 100) {
    const r = execute(braess, { N }, { trace: false });
    assert.equal(r.outputs['T旧'], 45 + N / 200);
    assert.equal(r.outputs['T新'], (2 * N) / 100);
    assert.equal(r.outputs['Δ'], (3 * N) / 200 - 45);
  }
});

// 独立检验：不用作品里的公式，直接在路网上穷举流量分配，找出 Wardrop 均衡。
// 路线：上线 A→C→B（x1），下线 A→D→B（x2），捷径线 A→C→D→B（x3）。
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
      // 均衡：每条有车的路线都不比最快的路线慢
      if (flows.every((f, r) => f === 0 || cost[r] <= best + 1e-9)) found.push({ flows, time: best });
    }
  }
  return found;
}

test('独立求均衡：未开捷径时唯一均衡是两路平分，耗时等于 T旧', () => {
  for (let N = 100; N <= 4000; N += 100) {
    const eq = equilibria(N, false);
    assert.equal(eq.length, 1, `N=${N} 应只有一个均衡`);
    assert.deepEqual(eq[0].flows, [N / 2, N / 2, 0]);
    assert.ok(Math.abs(eq[0].time - execute(braess, { N }).outputs['T旧']) <= 1e-9);
  }
});

test('独立求均衡：开放捷径后唯一均衡是全部走 A→C→D→B，耗时等于 T新', () => {
  for (let N = 100; N <= 4000; N += 100) {
    const eq = equilibria(N, true);
    assert.equal(eq.length, 1, `N=${N} 应只有一个均衡`);
    assert.deepEqual(eq[0].flows, [0, 0, N]);
    const r = execute(braess, { N });
    assert.ok(Math.abs(eq[0].time - r.outputs['T新']) <= 1e-9);
    assert.ok(r.outputs['T退'] >= r.outputs['T新'], '单独退回旧路线不会更快');
  }
});

test('定义域外（8000）停止判定，并给出允许范围', () => {
  const r = execute(braess, { N: 8000 });
  assert.equal(r.status, 'out-of-domain');
  assert.deepEqual(r.outputs, {});
  assert.match(r.domainErrors[0].message, /8000 超出定义域/);
  assert.match(r.domainErrors[0].message, /100、200、…、4000/);
  for (const c of braess.claims) {
    const v = judgeClaim(braess, c, r);
    assert.equal(v.code, 'out-of-domain');
    assert.match(v.text, /已停止判定/);
  }
  assert.equal(execute(braess, { N: 2050 }).status, 'out-of-domain', '不在步长上的值也在域外');
  assert.equal(execute(braess, { N: 0 }).status, 'out-of-domain');
});

const conjecture = {
  id: 'C3', quantifier: 'forall', predicate: 'Δ > 0', provenance: 'reader', author: '乙',
  text: '在此模型的整个可调域，加路总会严格变慢。', scope: '', sourceId: null, quote: '', locator: '',
  at: null, expected: null, expectedText: null,
};
const [c1, c2] = braess.claims;

test('判定对准主张：N=4000 原样复现教材算例', () => {
  const r = execute(braess, { N: 4000 });
  assert.equal(judgeClaim(braess, c2, r).code, 'reproduced');
  assert.equal(judgeClaim(braess, c1, r).code, 'witness');
  assert.equal(judgeClaim(braess, conjecture, r).code, 'holds-here');
});

test('判定对准主张：N=2000 是方向反转，不是对教材算例的反驳；却是全称猜想的域内反例', () => {
  const r = execute(braess, { N: 2000 });
  const v2 = judgeClaim(braess, c2, r);
  assert.equal(v2.code, 'changed-reversed');
  assert.match(v2.text, /没有检验这句话/);
  assert.match(v2.text, /方向反转/);
  const v1 = judgeClaim(braess, c1, r);
  assert.equal(v1.code, 'not-here');
  assert.match(v1.text, /不会因为这一处不成立而被否定/);
  assert.match(v1.text, /N = 4000/);
  const v3 = judgeClaim(braess, conjecture, r);
  assert.equal(v3.code, 'counterexample');
  assert.match(v3.text, /域内反例/);
});

test('判定对准主张：N=3000 恰好持平，也是“严格变慢”猜想的域内反例', () => {
  const r = execute(braess, { N: 3000 });
  assert.equal(judgeClaim(braess, c2, r).code, 'changed-tie');
  assert.equal(judgeClaim(braess, conjecture, r).code, 'counterexample');
  assert.equal(judgeClaim(braess, c2, execute(braess, { N: 3500 })).code, 'changed-same');
});

test('基线被记错时报告“基线复验不一致”，并保留两组数值', () => {
  const wrong = structuredClone(braess);
  wrong.claims[1].expected['T新'] = 70;
  const v = judgeClaim(wrong, wrong.claims[1], execute(wrong, { N: 4000 }));
  assert.equal(v.code, 'baseline-mismatch');
  assert.match(v.text, /T新 = 70/);
  assert.match(v.text, /T新 = 80/);
  const cmp = compareOutputs(wrong, { T新: 70 }, { T新: 80 });
  assert.equal(cmp[0].pass, false);
  assert.equal(cmp[0].absDiff, 10);
});

test('完整枚举定义域：分界恰在 N=3000', () => {
  const en = enumerateDomain(braess);
  assert.equal(en.enumerable, true);
  assert.equal(en.count, 40);
  const a = analyzeEnumeration(braess, en, conjecture);
  assert.deepEqual(
    a.segments.map((s) => [s.from, s.to, s.sign, s.count]),
    [[100, 2900, -1, 29], [3000, 3000, 0, 1], [3100, 4000, 1, 10]],
  );
  assert.deepEqual([a.tally.holds, a.tally.fails], [10, 30]);
  assert.match(a.conclusion, /不成立/);
  assert.match(analyzeEnumeration(braess, en, c1).conclusion, /10 个见证/);
});

// ---------- Amdahl（第二位作者从空白录入的内容，这里只验数值内核） ----------

function amdahlDraft() {
  const d = blankSpec();
  d.title = '给程序加八个核，能快八倍吗？';
  d.question = '给程序加八个核，它能快八倍吗？';
  d.sources.push({ id: 'S1', kind: 'original-research', title: 'Validity of the single processor approach to achieving large scale computing capabilities', authors: 'Gene M. Amdahl', year: '1967', url: 'https://doi.org/10.1145/1465482.1465560', locator: 'AFIPS 1967', excerpt: '', excerptNote: '' });
  d.assumptions.push({ id: 'A1', text: '固定工作量' }, { id: 'A2', text: '并行部分理想均分' }, { id: 'A3', text: '额外开销为零' });
  d.parameters.push(
    { name: 's', label: '串行比例', unit: '', kind: 'real', min: '0', max: '1', step: '', baseline: '0', assumptionIds: [] },
    { name: 'p', label: '处理器数', unit: '个', kind: 'integer', min: '1', max: '64', step: '', baseline: '8', assumptionIds: [] },
  );
  d.outputs.push({ name: 'S', label: '加速比', unit: '倍', expr: '1 / (s + (1-s)/p)', assumptionIds: ['A1', 'A2', 'A3'], primary: true });
  d.claims.push(
    { id: 'C1', quantifier: 'instance', predicate: 'S == 8', provenance: 'adapter', text: '完全可并行时 8 核正好 8 倍', at: { s: '0', p: '8' }, expectedText: { S: '8' } },
    { id: 'C2', quantifier: 'forall', predicate: 's == 0 or S <= 1/s', provenance: 'adapter', text: '有串行部分时加速比不超过 1/s' },
  );
  d.baseline.expectedText = { S: '8' };
  d.checkpoints.push(
    { id: 'K1', label: '', inputs: { s: '0.25', p: '4' }, expectedText: { S: '16/7' } },
    { id: 'K2', label: '', inputs: { s: '0.25', p: '8' }, expectedText: { S: '32/11' } },
  );
  d.tolerance.abs = '1e-9';
  d.challenge.prompt = '把串行比例从 0 改到 0.25，再把处理器从 4 加到 8，会发生什么？';
  return d;
}

test('Amdahl：三个验收点在绝对容差 1e-9 内', () => {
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
    assert.equal(r.units.S, '倍');
  }
  assert.equal(spec.checkpoints[0].expected.S, 16 / 7, '期望值可写成常数算式 16/7');
  assert.equal(spec.checkpoints[1].expectedText.S, '32/11');
});

test('Amdahl：定义域、整数约束与全称主张', () => {
  const { spec } = finalizeSpec(amdahlDraft());
  assert.equal(execute(spec, { s: 0.25, p: 3.5 }).status, 'out-of-domain');
  assert.equal(execute(spec, { s: 1.2, p: 8 }).status, 'out-of-domain');
  assert.equal(execute(spec, { s: 0, p: 65 }).status, 'out-of-domain');
  assert.equal(judgeClaim(spec, spec.claims[0], execute(spec, { s: 0, p: 8 })).code, 'reproduced');
  assert.equal(judgeClaim(spec, spec.claims[1], execute(spec, { s: 0.25, p: 8 })).code, 'holds-here');
  assert.equal(judgeClaim(spec, spec.claims[0], execute(spec, { s: 0.25, p: 8 })).code, 'changed');
  assert.equal(enumerateDomain(spec).enumerable, false, '连续参数不能逐点枚举');
  for (const s of [0.01, 0.25, 0.5, 0.99, 1]) {
    for (const p of [1, 2, 8, 64]) {
      const r = execute(spec, { s, p });
      assert.ok(r.outputs.S <= 1 / s + 1e-12, `S ≤ 1/s 在 s=${s}, p=${p}`);
    }
  }
});

test('创作器校验：公式错误定位到对应字段', () => {
  const d = amdahlDraft();
  d.outputs[0].expr = '1 / (s + (1-s)/q)';
  d.claims[0].predicate = 'S + 1';
  d.parameters[1].max = 'abc';
  d.checkpoints[0].expectedText.S = '16/';
  d.checkpoints[1].inputs.p = '99';
  const { errors } = finalizeSpec(d);
  const at = (path) => errors.find((e) => e.path === path)?.message ?? '';
  assert.match(at('outputs.0.expr'), /尚未定义的变量“q”/);
  assert.match(at('claims.0.predicate'), /判定式必须是比较或逻辑式/);
  assert.match(at('parameters.1.max'), /需要一个数值/);
  assert.match(at('checkpoints.0.expected.S'), /期望值需要是数字或常数算式/);
  const d2 = amdahlDraft();
  d2.checkpoints[1].inputs.p = '99';
  d2.outputs[0].expr = 'fetch(1)';
  const e2 = finalizeSpec(d2).errors;
  assert.match(e2.find((e) => e.path === 'checkpoints.1.inputs.p').message, /超出定义域/);
  assert.match(e2.find((e) => e.path === 'outputs.0.expr').message, /不支持函数“fetch”/);
});

test('界面舍入只影响显示，不影响原值', () => {
  const v = 16 / 7;
  assert.equal(fmtNum(v), '2.2857');
  assert.equal(isRounded(v), true);
  assert.equal(isRounded(60.5), false);
  assert.equal(fmtNum(-15), '−15');
});
