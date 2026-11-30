// 受限表达式解释器：能算什么、拒绝什么。
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, evaluate, format, inferType, dependencies, ExprError, isIdentifier } from '../public/core/expr.js';

const run = (src, env = {}) => evaluate(parse(src), new Map(Object.entries(env)));

test('算术与优先级', () => {
  assert.equal(run('1 + 2 * 3'), 7);
  assert.equal(run('(1 + 2) * 3'), 9);
  assert.equal(run('2 ^ 3 ^ 2'), 512);
  assert.equal(run('-2 ^ 2'), -4);
  assert.equal(run('10 - 4 - 3'), 3);
  assert.equal(run('45 + N/200', { N: 4000 }), 65);
  assert.equal(run('1 / (s + (1 - s)/p)', { s: 0, p: 8 }), 8);
});

test('变量名可以是汉字和希腊字母', () => {
  assert.equal(run('T新 - T旧', { T新: 80, T旧: 65 }), 15);
  assert.equal(run('Δ > 0', { Δ: 15 }), true);
  assert.ok(isIdentifier('T旧'));
  assert.ok(!isIdentifier('2x'));
  assert.ok(!isIdentifier('and'));
  assert.ok(!isIdentifier('min'));
});

test('比较、逻辑与白名单函数', () => {
  assert.equal(run('3 >= 3 and not (2 > 5)'), true);
  assert.equal(run('s == 0 or S <= 1/s', { s: 0, S: 8 }), true, 'or 短路，不会除以零');
  assert.equal(run('min(3, 1, 2) + max(1, 5) + abs(-2)'), 8);
  assert.equal(run('if(x > 0, 1, -1)', { x: -3 }), -1);
  assert.equal(run('near(0.1 + 0.2, 0.3, 1e-9)'), true);
  assert.equal(run('sqrt(16) + floor(2.7) + ceil(2.1) + round(2.5)'), 12);
});

test('全角括号与数学符号别名', () => {
  assert.equal(run('（2 × 3）÷ 4 − 1'), 0.5);
  assert.equal(run('Δ ≤ 0', { Δ: 0 }), true);
  assert.equal(run('Δ ≠ 0', { Δ: 0 }), false);
});

test('拒绝任意代码、赋值、成员访问、字符串和循环', () => {
  const rejected = [
    'alert(1)', 'fetch("http://example.com")', 'x = 1', 'a.b', 'a[0]', '"text"', "'t'", '`t`',
    'while(true)', '1; 2', '{}', '() => 1', 'new Date()', 'this', 'N++', 'import("x")', 'eval("1")',
    'constructor', '__proto__', 'globalThis', 'process.exit(1)', 'N => N', '$x', 'a ? b : c', '1 < 2 < 3',
  ];
  for (const src of rejected) {
    assert.throws(() => run(src, { N: 1, a: 1, b: 2, c: 3 }), ExprError, `应拒绝：${src}`);
  }
});

test('原型上的名字不会被当成变量', () => {
  assert.throws(() => evaluate(parse('toString'), {}), /没有定义/);
  assert.throws(() => evaluate(parse('hasOwnProperty'), new Map()), /没有定义/);
  assert.throws(() => parse('toString(1)'), /不支持函数/);
  assert.throws(() => parse('valueOf()'), ExprError);
  assert.throws(() => parse('constructor(1)'), /不支持函数/);
});

test('错误信息带位置，漏写乘号有专门提示', () => {
  assert.throws(() => parse('2N'), /缺少运算符/);
  assert.throws(() => parse('1 +'), /中断/);
  assert.throws(() => parse('(1 + 2'), /右括号/);
  try {
    parse('1 + ;');
    assert.fail('应当报错');
  } catch (e) {
    assert.ok(e instanceof ExprError);
    assert.equal(e.pos, 4);
  }
  assert.throws(() => parse('x'.repeat(401)), /太长/);
});

test('除以零和非有限结果是执行错误，不会悄悄变成 Infinity', () => {
  assert.throws(() => run('1 / 0'), /除以零/);
  assert.throws(() => run('1 / (s - s)', { s: 2 }), /除以零/);
  assert.throws(() => run('10 ^ 400'), /有限数/);
  assert.throws(() => run('ln(0)'), /必须为正/);
});

test('类型检查：输出须为数值，判定式须为真假值', () => {
  const ty = (src) => inferType(parse(src), () => 'number');
  assert.equal(ty('a + b'), 'number');
  assert.equal(ty('a > b'), 'boolean');
  assert.throws(() => ty('(a > b) + 1'), ExprError);
  assert.throws(() => ty('a and b'), ExprError);
  assert.throws(() => inferType(parse('zzz + 1'), () => undefined), /没有定义/);
});

test('规范化输出与代入实际取值', () => {
  const ast = parse('c新+0+c新');
  assert.equal(format(ast), 'c新 + 0 + c新');
  assert.equal(format(ast, new Map([['c新', 40]])), '40 + 0 + 40');
  assert.equal(format(parse('a - (b - c)')), 'a - (b - c)');
  assert.equal(format(parse('(a + b) * c')), '(a + b) * c');
  assert.equal(format(parse('a * b + c')), 'a * b + c');
  assert.equal(format(parse('T新 - T旧'), new Map([['T新', 40], ['T旧', -5]])), '40 - (-5)');
  assert.deepEqual([...dependencies(parse('1 / (s + (1 - s)/p)'))].sort(), ['p', 's']);
  // 规范化后的文本重新解析，得到相同的值
  const src = '1 / (s + (1 - s)/p)';
  assert.equal(run(format(parse(src)), { s: 0.25, p: 4 }), run(src, { s: 0.25, p: 4 }));
});
