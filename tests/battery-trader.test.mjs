import test from 'node:test';
import assert from 'node:assert/strict';
import { MARKETS, normalizeMarket, buildTraderSpec, traderMarketFromSpec } from '../public/core/battery-trader.js';
import { RUNNER } from '../public/core/expr.js';
import { baselineInputs, execute, finalizeSpec } from '../public/core/model.js';
import { buildPackage, readPackage, verifyVersion } from '../public/core/pkg.js';
import { branchSpec, makeRootVersion } from '../public/core/records.js';

const opening = { title: 'Opening bell', actual: [50, 80, 40], a: [50, 110, 70], b: [50, 52, 70] };
const late = { title: 'Late rally', actual: [50, 42, 90], a: [50, 85, 60], b: [50, 55, 88] };

// Hand-worked settlements and three-hour errors, independent of the generated expressions.
const openingA = { sell_hour: 2, buy_price: 50, sale_price: 80, profit: 30, mae: 20 };
const openingB = { sell_hour: 3, buy_price: 50, sale_price: 40, profit: -10, mae: 58 / 3 };
const lateA = { sell_hour: 2, buy_price: 50, sale_price: 42, profit: -8, mae: 73 / 3 };
const lateB = { sell_hour: 3, buy_price: 50, sale_price: 90, profit: 40, mae: 5 };

function replay(spec, choice) {
  const result = execute(spec, { choice });
  assert.equal(result.status, 'ok', result.error?.message);
  return result.outputs;
}

function sealExample(spec) {
  return makeRootVersion({ spec, name: 'Example author', contribution: 'Invented market', workId: 'work-trader-test', now: '2026-01-01T00:00:00Z' });
}

test('three distinct markets start with the specified opening and late tapes', () => {
  assert.equal(MARKETS.length, 3);
  assert.equal(new Set(MARKETS.map(m => m.title)).size, 3);
  for (const [i, market] of MARKETS.entries()) {
    const { source, ...tapes } = normalizeMarket(market);
    assert.equal(typeof source, 'string');
    if (i < 2) assert.deepEqual(tapes, [opening, late][i]);
  }
  assert.notDeepEqual(MARKETS[2].actual, opening.actual);
  assert.notDeepEqual(MARKETS[2].actual, late.actual);
});

test('normalization copies every tape, trims text and accepts an optional source', () => {
  const input = { title: '  Overnight  ', actual: [-3, 0, 0], a: [-1, -2, -2], b: [0.25, 1, 1], source: '  Invented in class  ' };
  const market = normalizeMarket(input);
  assert.deepEqual(market, { ...input, title: 'Overnight', source: 'Invented in class' });
  assert.notEqual(market, input);
  for (const key of ['actual', 'a', 'b']) assert.notEqual(market[key], input[key]);
  input.b[0] = 7;
  assert.equal(market.b[0], 0.25);
  assert.equal(typeof normalizeMarket(opening).source, 'string');
});

test('invalid inputs identify the title, tape, hour, source or forecast choice to fix', () => {
  const invalid = [
    [null, /market/i],
    [{ ...opening, title: '  ' }, /title/i],
    [{ ...opening, title: 12 }, /title/i],
    [{ ...opening, actual: [1, 2] }, /actual.*(three|3)/i],
    [{ ...opening, a: [1, 2, 3, 4] }, /forecast a.*(three|3)/i],
    [{ ...opening, b: '1,2,3' }, /forecast b.*(three|3)/i],
    [{ ...opening, actual: [1, , 3] }, /actual.*H2.*finite/i],
    [{ ...opening, a: [1, '2', 3] }, /forecast a.*H2.*finite/i],
    [{ ...opening, a: [null, 2, 3] }, /forecast a.*H1.*finite/i],
    [{ ...opening, b: [1, 2, Infinity] }, /forecast b.*H3.*finite/i],
    [{ ...opening, b: [NaN, 2, 3] }, /forecast b.*H1.*finite/i],
    [{ ...opening, source: 42 }, /source.*(string|text)/i],
  ];
  for (const [input, message] of invalid) {
    assert.throws(() => normalizeMarket(input), message);
    assert.throws(() => buildTraderSpec(input), message);
  }
  const spec = buildTraderSpec(opening);
  for (const choice of [0, 1.5, 3, '1', null, NaN]) {
    assert.throws(() => buildTraderSpec(opening, choice), /choice.*1.*2/i);
    assert.equal(execute(spec, { choice }).status, 'out-of-domain');
  }
});

test('the ordinary runner reproduces both choices and the profit reversal on both tapes', () => {
  for (const [market, a, b] of [[opening, openingA, openingB], [late, lateA, lateB]]) {
    for (const choice of [1, 2]) {
      const spec = buildTraderSpec(market, choice);
      assert.deepEqual(spec.runner, RUNNER);
      assert.deepEqual(finalizeSpec(spec), { spec, errors: [] });
      assert.deepEqual(baselineInputs(spec), { choice });
      assert.deepEqual(spec.baseline.expected, choice === 1 ? a : b);
      const plain = JSON.parse(JSON.stringify(spec));
      delete plain.trader;
      assert.deepEqual(replay(plain, 1), a);
      assert.deepEqual(replay(plain, 2), b);
    }
  }
});

test('ties sell at H2 even below zero, and the H1 forecast contributes to MAE only', () => {
  const spec = buildTraderSpec({ title: 'Below zero', actual: [-20, -35, -5], a: [40, -9, -9], b: [-35, -40, -2] });
  assert.deepEqual(replay(spec, 1), { sell_hour: 2, buy_price: -20, sale_price: -35, profit: -15, mae: 30 });
  assert.deepEqual(replay(spec, 2), { sell_hour: 3, buy_price: -20, sale_price: -5, profit: 15, mae: 23 / 3 });
  const flat = buildTraderSpec({ title: 'Flat', actual: [4.5, 4.5, 4.5], a: [4.5, 4.5, 4.5], b: [0, 1, 1] });
  assert.deepEqual(replay(flat, 1), { sell_hour: 2, buy_price: 4.5, sale_price: 4.5, profit: 0, mae: 0 });
});

test('a finite three-hour mean survives large errors and opposite-signed prices', () => {
  const large = buildTraderSpec({ title: 'Large errors', actual: [0, 0, 0], a: [1e308, 1e308, 1e308], b: [5e-324, 5e-324, 5e-324] });
  assert.equal(replay(large, 1).mae, 1e308);
  assert.equal(replay(large, 2).mae, 5e-324);
  const opposite = buildTraderSpec({ title: 'Wide spread', actual: [0, -1e308, 0], a: [0, 1e308, 0], b: [0, -1e308, 0] });
  assert.equal(replay(opposite, 1).mae, 2 * (1e308 / 3));
  assert.equal(replay(opposite, 2).mae, 0);
  assert.throws(() => buildTraderSpec({ ...opening, actual: [-1e308, 1e308, 0] }), /Forecast A.*profit.*finite/);
});

test('the spec carries immutable tape data, the supplied provenance and hand-replay directions', () => {
  const input = { ...structuredClone(opening), source: 'Classroom exercise 7' };
  const spec = buildTraderSpec(input);
  assert.deepEqual(baselineInputs(spec), { choice: 1 });
  assert.deepEqual(spec.trader, { v: 1, market: normalizeMarket(input) });
  for (const item of [spec.trader, spec.trader.market, spec.trader.market.actual, spec.trader.market.a, spec.trader.market.b]) {
    assert.ok(Object.isFrozen(item));
  }
  assert.throws(() => { spec.trader = null; }, TypeError);
  input.a[1] = -100;
  assert.equal(spec.trader.market.a[1], 110);
  const source = spec.sources.find(s => s.kind === 'worked-example');
  assert.ok(source);
  assert.match(buildTraderSpec(opening).sources[0].excerpt, /synthetic|invented/i);
  assert.doesNotMatch(source.excerpt + source.authors, /synthetic|invented|Living Paper worked example/i);
  assert.match(JSON.stringify(source), /Classroom exercise 7/);
  assert.match(spec.derivation, /H2/);
  assert.match(spec.derivation, /H3/);
  const assumptions = spec.assumptions.map(a => a.text).join(' ');
  assert.match(assumptions, /(?:1|one) MWh/i);
  assert.match(assumptions, /loss/i);
  assert.match(assumptions, /fee/i);
  const units = Object.fromEntries(spec.outputs.map(o => [o.name, o.unit]));
  assert.deepEqual(units, { buy_price: '$/MWh', sell_hour: 'hour', sale_price: '$/MWh', profit: '$', mae: '$/MWh' });
});

test('imported specs and ordinary branches recover a fresh market across presentation edits', () => {
  const original = buildTraderSpec(opening);
  const { spec, errors } = branchSpec(original, { inputs: { choice: 2 }, outputs: replay(original, 2) });
  assert.deepEqual(errors, []);
  const imported = JSON.parse(JSON.stringify(spec));
  imported.title = 'A classroom rerun';
  const profit = imported.outputs.find(o => o.name === 'profit');
  profit.label = 'Cash earned';
  profit.expr = '(' + profit.expr + ')';
  imported.outputs.find(o => o.name === 'buy_price').expr = '5.0e1';
  [imported.outputs[0], imported.outputs[1]] = [imported.outputs[1], imported.outputs[0]];
  assert.deepEqual(finalizeSpec(imported).errors, []);
  const market = traderMarketFromSpec(imported);
  assert.deepEqual(market, normalizeMarket(opening));
  market.actual[0] = 0;
  assert.equal(imported.trader.market.actual[0], 50);
});

test('market recognition rejects inconsistent metadata, formulas, units and parameter domains', () => {
  const original = buildTraderSpec(opening);
  assert.equal(traderMarketFromSpec(null), null);
  const edits = [
    s => { delete s.trader; },
    s => { s.trader.v = 2; },
    s => { s.trader.market.actual = [50, 80]; },
    s => { s.trader.market.source = 12; },
    s => { s.trader.market.title = 'Different tape'; },
    s => { s.trader.market.source = 'Different provenance'; },
    s => { delete s.runner; },
    s => { s.runner.language = 'other'; },
    s => { s.runner.version = 2; },
    s => { s.parameters[0].name = 'forecast'; },
    s => { s.parameters[0].kind = 'real'; },
    s => { s.parameters[0].max = 3; },
    s => { s.parameters[0].step = 0.5; },
    s => { s.parameters[0].baseline = 0; },
    s => { s.parameters[0].choices.reverse(); },
    s => { s.parameters[0].unit = 'MWh'; },
    s => { s.parameters.push({ ...s.parameters[0], name: 'amount' }); },
    s => { s.outputs.find(o => o.name === 'profit').expr = '30'; },
    s => { s.outputs.find(o => o.name === 'mae').unit = '%'; },
    s => { s.outputs.find(o => o.name === 'profit').unit = '$/MWh'; },
    s => { s.outputs = s.outputs.filter(o => o.name !== 'buy_price'); },
    s => { s.outputs.reverse(); },
    s => { s.outputs.push({ ...s.outputs[0] }); },
    s => { s.baseline.expected.profit = -999; },
    s => { s.baseline.expectedText.profit = '-999'; },
  ];
  for (const edit of edits) {
    const candidate = structuredClone(original);
    edit(candidate);
    assert.equal(traderMarketFromSpec(candidate), null, String(edit));
  }
});

test('two tapes with identical results cannot substitute for one another in the formulas', () => {
  const original = buildTraderSpec(opening);
  const alternative = buildTraderSpec({ ...opening, a: [50, 100, 80] });
  for (const choice of [1, 2]) assert.deepEqual(replay(original, choice), replay(alternative, choice));
  const mixed = structuredClone(original);
  mixed.trader = alternative.trader;
  mixed.sources = alternative.sources;
  assert.equal(traderMarketFromSpec(mixed), null);
});

test('a reader can open disputed receipts while still requiring the published rule and price tapes', () => {
  const published = structuredClone(buildTraderSpec(opening));
  published.baseline.expected.profit = 31;
  published.baseline.expectedText.profit = '31';
  assert.equal(traderMarketFromSpec(published), null);
  assert.deepEqual(traderMarketFromSpec(published, { allowDisputedReceipt: true }), normalizeMarket(opening));
  published.outputs.find(output => output.name === 'profit').expr = 'sale_price - buy_price + 1';
  assert.equal(traderMarketFromSpec(published, { allowDisputedReceipt: true }), null);
});

test('a JSON package replays both choices through the ordinary independent verifier', async () => {
  const spec = buildTraderSpec(opening, 2);
  const version = await sealExample(spec);
  const pkg = await buildPackage({ headId: version.id, versions: [version], exportedBy: 'Example author', exportedAt: version.body.publishedAt });
  const imported = await readPackage(JSON.stringify(pkg));
  assert.ok(imported.ok);
  assert.deepEqual(imported.notRunnable, []);
  assert.deepEqual(traderMarketFromSpec(imported.head.body.spec), normalizeMarket(opening));
  const report = await verifyVersion(imported.head);
  assert.equal(report.status, 'consistent');
  assert.deepEqual(report.items.map(i => [i.target.type, i.inputs.choice, i.recomputed]), [
    ['baseline', 2, openingB], ['checkpoint', 1, openingA],
  ]);
  assert.ok(report.items.every(i => i.comparisons.length === 5 && i.comparisons.every(c => c.pass)));
});

test('independent verification follows the stored formula when a market or a result disagrees', async () => {
  const spec = structuredClone(buildTraderSpec(opening));
  spec.trader.market.actual[1] = 900;
  assert.equal(traderMarketFromSpec(spec), null);
  const original = await verifyVersion(await sealExample(spec));
  assert.equal(original.status, 'consistent');
  assert.deepEqual(original.items[0].recomputed, openingA);

  spec.trader.market.actual[1] = 80;
  spec.outputs.find(o => o.name === 'profit').expr = 'buy_price - sale_price';
  assert.equal(traderMarketFromSpec(spec), null);
  const changed = await verifyVersion(await sealExample(spec));
  assert.equal(changed.status, 'mismatch');
  const comparison = changed.items[0].comparisons.find(c => c.name === 'profit');
  assert.equal(comparison.recorded, 30);
  assert.equal(comparison.recomputed, -30);
});
