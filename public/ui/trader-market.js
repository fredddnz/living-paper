import { h } from './dom.js';
import { MARKETS, normalizeMarket } from '../core/battery-trader.js';

function samePrices(a, b) {
  return a.actual.every((price, i) => price === b.actual[i]);
}

function readPrices(input, label) {
  const cells = input.value.trim().split(/[,;\s]+/);
  if (cells.length !== 3 || cells.some(cell => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(cell))) {
    throw new Error(label + ' needs three prices, for example 50, 80, 40.');
  }
  return cells.map(Number);
}

// A new period can come from the teaching pack or from the reader's own three observations.
export function marketForm(parentMarket, onPlay, onBack) {
  const choices = MARKETS.map((market, i) => ({ market, i })).filter(({ market }) => !samePrices(market, parentMarket));
  const select = h('select', { id: 'trader-period', 'data-testid': 'trader-period' },
    choices.map(({ market, i }) => h('option', { value: String(i) }, market.title)),
    h('option', { value: 'custom' }, 'Enter my own prices'));
  const title = h('input', { type: 'text', maxlength: 96, 'data-testid': 'trader-custom-title' });
  const source = h('input', { type: 'text', maxlength: 240, 'data-testid': 'trader-custom-source' });
  const actual = h('input', { type: 'text', placeholder: '50, 80, 40', 'data-testid': 'trader-custom-actual' });
  const a = h('input', { type: 'text', placeholder: '50, 110, 70', 'data-testid': 'trader-custom-a' });
  const b = h('input', { type: 'text', placeholder: '50, 52, 70', 'data-testid': 'trader-custom-b' });
  const custom = h('fieldset', { class: 'bt-custom', hidden: true },
    h('legend', null, 'Three hourly prices in $/MWh'),
    h('label', null, 'Period name', title), h('label', null, 'Price source or scenario note', source),
    h('label', null, 'Actual prices', actual), h('label', null, 'Forecast A', a), h('label', null, 'Forecast B', b));
  const feedback = h('p', { class: 'bt-error', role: 'alert' });
  select.addEventListener('change', () => { custom.hidden = select.value !== 'custom'; feedback.textContent = ''; });
  return h('form', { class: 'bt-form', onsubmit: event => {
    event.preventDefault();
    try {
      let next;
      if (select.value === 'custom') {
        if (!source.value.trim()) throw new Error('Name the source or describe how you constructed these prices.');
        next = normalizeMarket({ title: title.value.trim(), source: source.value.trim(),
          actual: readPrices(actual, 'Actual prices'), a: readPrices(a, 'Forecast A'), b: readPrices(b, 'Forecast B') });
      } else {
        next = normalizeMarket(MARKETS[Number(select.value)]);
      }
      if (samePrices(next, parentMarket)) throw new Error('Choose a different actual price series for your challenge.');
      onPlay(next);
    } catch (error) { feedback.textContent = error.message; }
  } },
  h('h2', { tabindex: '-1', 'data-step-heading': true }, 'Change the market'),
  h('p', null, 'Keep the trading rule. Test your choice against a different three-hour period.'),
  h('label', null, 'Market period', select), custom, feedback,
  h('div', { class: 'bt-actions' }, h('button', { class: 'round-primary', type: 'submit', 'data-testid': 'trader-next-period' }, 'Play this period'),
    h('button', { class: 'bt-text', type: 'button', onclick: onBack }, 'Back')));
}
