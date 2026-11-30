// The restricted expression interpreter: what it computes and what it refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, evaluate, format, inferType, dependencies, ExprError, isIdentifier } from '../public/core/expr.js';

const run = (src, env = {}) => evaluate(parse(src), new Map(Object.entries(env)));

test('arithmetic and precedence', () => {
  assert.equal(run('1 + 2 * 3'), 7);
  assert.equal(run('(1 + 2) * 3'), 9);
  assert.equal(run('2 ^ 3 ^ 2'), 512);
  assert.equal(run('-2 ^ 2'), -4);
  assert.equal(run('10 - 4 - 3'), 3);
  assert.equal(run('45 + N/200', { N: 4000 }), 65);
  assert.equal(run('1 / (s + (1 - s)/p)', { s: 0, p: 8 }), 8);
});

test('variable names may use underscores and any letters, including Greek', () => {
  assert.equal(run('T_new - T_old', { T_new: 80, T_old: 65 }), 15);
  assert.equal(run('Δ > 0', { Δ: 15 }), true);
  assert.ok(isIdentifier('T_old'));
  assert.ok(isIdentifier('Δ'));
  assert.ok(!isIdentifier('2x'));
  assert.ok(!isIdentifier('and'));
  assert.ok(!isIdentifier('min'));
});

test('comparisons, logic and whitelisted functions', () => {
  assert.equal(run('3 >= 3 and not (2 > 5)'), true);
  assert.equal(run('s == 0 or S <= 1/s', { s: 0, S: 8 }), true, '"or" short-circuits, so there is no division by zero');
  assert.equal(run('min(3, 1, 2) + max(1, 5) + abs(-2)'), 8);
  assert.equal(run('if(x > 0, 1, -1)', { x: -3 }), -1);
  assert.equal(run('near(0.1 + 0.2, 0.3, 1e-9)'), true);
  assert.equal(run('sqrt(16) + floor(2.7) + ceil(2.1) + round(2.5)'), 12);
});

test('typographic operators and full-width parentheses are accepted as aliases', () => {
  assert.equal(run('(2 × 3) ÷ 4 − 1'), 0.5);
  assert.equal(run('\uFF082 × 3\uFF09 ÷ 4 − 1'), 0.5);
  assert.equal(run('delta ≤ 0', { delta: 0 }), true);
  assert.equal(run('delta ≠ 0', { delta: 0 }), false);
});

test('rejects arbitrary code, assignment, member access, strings and loops', () => {
  const rejected = [
    'alert(1)', 'fetch("http://example.com")', 'x = 1', 'a.b', 'a[0]', '"text"', "'t'", '`t`',
    'while(true)', '1; 2', '{}', '() => 1', 'new Date()', 'this', 'N++', 'import("x")', 'eval("1")',
    'constructor', '__proto__', 'globalThis', 'process.exit(1)', 'N => N', '$x', 'a ? b : c', '1 < 2 < 3',
  ];
  for (const src of rejected) {
    assert.throws(() => run(src, { N: 1, a: 1, b: 2, c: 3 }), ExprError, `should reject: ${src}`);
  }
});

test('names on Object.prototype are never variables or functions', () => {
  assert.throws(() => evaluate(parse('toString'), {}), /is not defined/);
  assert.throws(() => evaluate(parse('hasOwnProperty'), new Map()), /is not defined/);
  assert.throws(() => parse('toString(1)'), /Unsupported function/);
  assert.throws(() => parse('valueOf()'), ExprError);
  assert.throws(() => parse('constructor(1)'), /Unsupported function/);
});

test('errors carry a position; a missing multiplication sign gets its own hint', () => {
  assert.throws(() => parse('2N'), /Missing operator/);
  assert.throws(() => parse('1 +'), /something is missing/);
  assert.throws(() => parse('(1 + 2'), /closing parenthesis/);
  try {
    parse('1 + ;');
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e instanceof ExprError);
    assert.equal(e.pos, 4);
  }
  assert.throws(() => parse('x'.repeat(401)), /too long/);
});

test('division by zero and non-finite results are execution errors, never a silent Infinity', () => {
  assert.throws(() => run('1 / 0'), /Division by zero/);
  assert.throws(() => run('1 / (s - s)', { s: 2 }), /Division by zero/);
  assert.throws(() => run('10 ^ 400'), /not a finite number/);
  assert.throws(() => run('ln(0)'), /positive argument/);
});

test('type checks: outputs must be numbers, test expressions must be true/false', () => {
  const ty = (src) => inferType(parse(src), () => 'number');
  assert.equal(ty('a + b'), 'number');
  assert.equal(ty('a > b'), 'boolean');
  assert.throws(() => ty('(a > b) + 1'), ExprError);
  assert.throws(() => ty('a and b'), ExprError);
  assert.throws(() => inferType(parse('zzz + 1'), () => undefined), /is not defined/);
});

test('normalised text, and substitution of the values actually used', () => {
  const ast = parse('c_new+0+c_new');
  assert.equal(format(ast), 'c_new + 0 + c_new');
  assert.equal(format(ast, new Map([['c_new', 40]])), '40 + 0 + 40');
  assert.equal(format(parse('a - (b - c)')), 'a - (b - c)');
  assert.equal(format(parse('(a + b) * c')), '(a + b) * c');
  assert.equal(format(parse('a * b + c')), 'a * b + c');
  assert.equal(format(parse('T_new - T_old'), new Map([['T_new', 40], ['T_old', -5]])), '40 - (-5)');
  assert.deepEqual([...dependencies(parse('1 / (s + (1 - s)/p)'))].sort(), ['p', 's']);
  // re-parsing the normalised text gives the same value
  const src = '1 / (s + (1 - s)/p)';
  assert.equal(run(format(parse(src)), { s: 0.25, p: 4 }), run(src, { s: 0.25, p: 4 }));
});
