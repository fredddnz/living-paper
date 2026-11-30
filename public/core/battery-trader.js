import { canonicalize } from './canonical.js';
import { numberText, parse } from './expr.js';
import { blankSpec, execute, finalizeSpec, isRunnerSupported, parseConstant } from './model.js';

const FORECASTS = ['Forecast A', 'Forecast B'];
const PRICE_UNIT = '$/MWh';
const DEFAULT_SOURCE = 'Synthetic prices invented for this three-hour worked example.';

function readTape(tape, label) {
  if (!Array.isArray(tape) || tape.length !== 3) {
    throw new TypeError(`${label} must contain exactly three prices in H1, H2, H3 order.`);
  }
  return [0, 1, 2].map(i => {
    const price = tape[i];
    if (!Number.isFinite(price)) throw new TypeError(`${label} price at H${i + 1} must be a finite number.`);
    return Object.is(price, -0) ? 0 : price;
  });
}

export function normalizeMarket(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Supply a market object with a title and three price tapes.');
  if (typeof input.title !== 'string' || !input.title.trim()) throw new TypeError('Give the market a nonempty title.');
  if (input.source !== undefined && typeof input.source !== 'string') throw new TypeError('Supply the market source as text or omit it.');
  return {
    title: input.title.trim(),
    actual: readTape(input.actual, 'Actual'),
    a: readTape(input.a, FORECASTS[0]),
    b: readTape(input.b, FORECASTS[1]),
    source: input.source?.trim() || DEFAULT_SOURCE,
  };
}

function freezeMarket(market) {
  Object.freeze(market.actual);
  Object.freeze(market.a);
  Object.freeze(market.b);
  return Object.freeze(market);
}

export const MARKETS = Object.freeze([
  { title: 'Opening bell', actual: [50, 80, 40], a: [50, 110, 70], b: [50, 52, 70] },
  { title: 'Late rally', actual: [50, 42, 90], a: [50, 85, 60], b: [50, 55, 88] },
  { title: 'Below zero', actual: [-20, -35, -5], a: [40, -9, -9], b: [-35, -40, -2] },
].map(input => freezeMarket(normalizeMarket(input))));

function meanErrorExpression(tape, actual) {
  // A finite mean can have an overflowing sum. Scaling by a power of two keeps
  // that forecast's intermediate values in range without rounding the other tape.
  const sum = tape.reduce((total, price, i) => total + Math.abs(price - actual[i]), 0);
  const scaled = !Number.isFinite(sum);
  const errors = tape.map((price, i) => {
    const observed = i === 0 ? 'buy_price' : `(${numberText(actual[i])})`;
    return scaled ? `abs(${numberText(price)}/4 - ${observed}/4)` : `abs(${numberText(price)} - ${observed})`;
  });
  return `(${errors.join(' + ')}) / ${scaled ? '0.75' : '3'}`;
}

function traderOutputs({ actual, a, b }) {
  const forecast = a.map((price, i) => `if(choice == 1, ${numberText(price)}, ${numberText(b[i])})`);
  const [h1, h2, h3] = actual.map(numberText);
  return [
    { name: 'buy_price', label: 'Actual purchase price', unit: PRICE_UNIT,
      expr: h1, primary: false, assumptionIds: ['A1'] },
    { name: 'sell_hour', label: 'Sale hour', unit: 'hour',
      expr: `if(${forecast[1]} >= ${forecast[2]}, 2, 3)`, assumptionIds: ['A2'] },
    { name: 'sale_price', label: 'Actual sale price', unit: PRICE_UNIT,
      expr: `if(sell_hour == 2, ${h2}, ${h3})`, primary: false, assumptionIds: ['A1', 'A2'] },
    { name: 'profit', label: 'Profit on one MWh', unit: '$',
      expr: 'sale_price - buy_price', assumptionIds: ['A1'] },
    { name: 'mae', label: 'Mean absolute error', unit: PRICE_UNIT,
      expr: `if(choice == 1, ${meanErrorExpression(a, actual)}, ${meanErrorExpression(b, actual)})`, assumptionIds: ['A3'] },
  ];
}

function expectedAt(draft, choice) {
  const result = execute(draft, { choice }, { trace: false });
  if (result.status !== 'ok') {
    throw new RangeError(`Check the prices for ${FORECASTS[choice - 1]}. ${result.error?.message ?? result.status}`);
  }
  return result.outputs;
}

export function buildTraderSpec(input, choice = 1) {
  const market = normalizeMarket(input);
  const example = market.source === DEFAULT_SOURCE;
  if (choice !== 1 && choice !== 2) throw new RangeError('Set choice to 1 for Forecast A or 2 for Forecast B.');
  const draft = {
    ...blankSpec(),
    title: `Battery trading on ${market.title}`,
    question: 'Does the forecast with the smaller mean absolute error earn more on this trade?',
    intro: 'Buy one MWh in hour 1. Choose a forecast to schedule the sale, then settle the trade at the actual prices.',
    sources: [{
      id: 'S1', kind: 'worked-example', title: market.title, authors: example ? 'Living Paper worked example' : 'Reader-supplied market',
      locator: 'Read each tape from left to right for H1, H2 and H3.',
      excerpt: `${example ? 'Synthetic' : 'Reader-supplied'} prices in ${PRICE_UNIT}. Actual [${market.actual.join(', ')}]. Forecast A [${market.a.join(', ')}]. Forecast B [${market.b.join(', ')}].`,
      excerptNote: market.source,
    }],
    assumptions: [
      { id: 'A1', text: 'Buy exactly 1 MWh at the actual H1 price and sell that full 1 MWh at the actual price in the chosen hour. Storage losses and fees are zero.' },
      { id: 'A2', text: 'Choose the sale hour before settlement using the selected forecast. Sell at the higher forecast price in H2 or H3. A tie goes to H2.' },
      { id: 'A3', text: 'Each of the three hours has equal weight in mean absolute error (MAE). Prices are in dollars per MWh.' },
    ],
    parameters: [{
      name: 'choice', label: 'Forecast', unit: '', kind: 'integer', min: 1, max: 2, step: 1,
      baseline: choice, choices: FORECASTS, assumptionIds: ['A2'],
    }],
    outputs: traderOutputs(market),
    comparison: { output: 'profit', positive: 'Trading gain', negative: 'Trading loss', zero: 'Break-even trade' },
    tolerance: { abs: 0 },
    challenge: { prompt: 'Switch forecasts and compare the sale hours, profits and mean absolute errors.' },
    derivation: 'Read the three tapes in the worked example. Compare H2 and H3 on your chosen forecast, taking H2 if they tie. From the actual tape subtract the H1 price from the selected sale price to get the dollar profit on 1 MWh. For MAE, take the absolute difference between forecast and actual at each hour, add the three differences and divide by three.',
  };

  const baseline = expectedAt(draft, choice);
  const other = choice === 1 ? 2 : 1;
  draft.baseline.expected = baseline;
  draft.checkpoints = [{ id: 'K1', label: FORECASTS[other - 1], sourceId: 'S1', inputs: { choice: other }, expected: expectedAt(draft, other) }];
  draft.claims = [{
    id: 'C1', quantifier: 'instance', provenance: 'adapter', sourceId: 'S1', at: { choice },
    text: `${FORECASTS[choice - 1]} selects H${baseline.sell_hour} and yields a profit of ${numberText(baseline.profit)} dollars on this tape.`,
    predicate: `sell_hour == ${baseline.sell_hour} and profit == ${numberText(baseline.profit)}`,
    expected: baseline, scope: market.title,
  }];
  const { spec, errors } = finalizeSpec(draft);
  if (errors.length) throw new Error(`Invalid battery work at ${errors[0].path}. ${errors[0].message}`);
  Object.defineProperty(spec, 'trader', { enumerable: true, value: Object.freeze({ v: 1, market: freezeMarket(market) }) });
  return spec;
}

// Keep the interpreter's operators, variables and numeric values. Source positions and the
// original spelling of a number can change when a reader reformats a formula.
function formulaStructure(expr) {
  return JSON.stringify(parse(expr), (key, value) => key === 'pos' || key === 'raw' ? undefined : value);
}

// Distinct tapes can yield identical settlements and MAEs for both choices. Bind the
// metadata to the actual formulas and units by output name, independently of display order.
function scientificContent(spec, allowDisputedReceipt) {
  const source = spec.sources.find(s => s.id === 'S1');
  return canonicalize({
    source: [source.kind, source.title, source.excerpt, source.excerptNote],
    parameters: spec.parameters.map(p => [p.name, p.kind, p.min, p.max, p.step, p.unit, p.choices, p.baseline]),
    outputs: Object.fromEntries(spec.outputs.map(({ name, unit, expr }) => [
      name, [unit, formulaStructure(expr)],
    ])),
    receipt: allowDisputedReceipt ? null : Object.fromEntries(spec.outputs.map(({ name }) =>
      [name, [spec.baseline.expected[name], parseConstant(spec.baseline.expectedText[name])]])),
    tolerance: spec.tolerance.abs,
  });
}

export function traderMarketFromSpec(spec, { allowDisputedReceipt = false } = {}) {
  if (spec?.trader?.v !== 1 || !isRunnerSupported(spec.runner)) return null;
  try {
    const expected = buildTraderSpec(spec.trader.market, spec.parameters[0].baseline);
    if (scientificContent(spec, allowDisputedReceipt) !== scientificContent(expected, allowDisputedReceipt) || finalizeSpec(spec).errors.length) return null;
    return normalizeMarket(expected.trader.market);
  } catch {
    return null;
  }
}
