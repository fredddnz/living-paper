import { h, downloadText } from './dom.js';
import { renderTraderChart } from './trader-chart.js';
import { marketForm } from './trader-market.js';
import { scenarioByline, scenarioChoices, scenarioReceipt } from './scenario-round.js';
import { MARKETS, buildTraderSpec, normalizeMarket, traderMarketFromSpec } from '../core/battery-trader.js';
import { baselineInputs, execute } from '../core/model.js';
import { makeRootVersion, makeRun } from '../core/records.js';
import { readPackage } from '../core/pkg.js';
import * as svc from '../services.js';
import * as store from '../store.js';

const letters = ['', 'A', 'B'];
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const money = value => (value < 0 ? '−' : value > 0 ? '+' : '') + '$' + number.format(Math.abs(value));
const attr = id => ({ 'data-testid': 'trader-' + id });

function runChoice(spec, choice) {
  const result = execute(spec, { choice });
  if (result.status !== 'ok') throw new Error('The rule could not settle this trade.');
  return result;
}

function rules(market) {
  return h('details', { class: 'bt-rules' }, h('summary', null, 'Trading rule and price source'),
    h('p', null, 'Buy 1 MWh in hour 1. Sell once in the later hour with the higher forecast price. On a tie, sell in hour 2. Settle both trades at actual prices, with no fees or losses.'),
    h('p', null, 'Forecast error is the mean absolute error over all three hours, in $/MWh.'),
    h('p', null, h('strong', null, market.title + '. '), market.source),
    h('a', { href: '#/machine/forecast-battery' }, 'Read the four-paper forecasting and storage example'));
}

function comparison(spec, picked) {
  const [a, b] = [1, 2].map(choice => runChoice(spec, choice).outputs);
  const rows = [a, b].map((out, i) => {
    const choice = i + 1;
    return h('tr', { class: choice === picked ? 'bt-chosen-row' : '' },
      h('th', { scope: 'row' }, 'Forecast ' + letters[choice]),
      h('td', null, number.format(out.mae)), h('td', null, money(out.profit)));
  });
  const table = h('table', { class: 'bt-comparison' },
    h('caption', null, 'Both forecasts on this period'),
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Forecast'), h('th', { scope: 'col' }, 'MAE ($/MWh)'), h('th', { scope: 'col' }, 'Profit'))),
    h('tbody', null, rows));
  const lowerError = a.mae < b.mae ? 'A' : 'B';
  const higherProfit = a.profit > b.profit ? 'A' : 'B';
  let takeaway;
  if (a.sell_hour === b.sell_hour) takeaway = `Both forecasts chose hour ${a.sell_hour} and earned the same amount.`;
  else if (a.profit === b.profit) takeaway = 'The two sale hours had the same actual price.';
  else if (a.mae === b.mae) takeaway = `Both forecasts had the same average error. Forecast ${higherProfit} picked the more profitable hour.`;
  else takeaway = lowerError === higherProfit ? `Forecast ${lowerError} had the smaller average error and picked the more profitable hour.`
    : `Forecast ${lowerError} had the smaller average error. Forecast ${higherProfit} picked the more profitable hour.`;
  return h('div', null, table, h('p', { class: 'bt-insight' }, takeaway));
}

export async function renderTrader(root, version, ctx) {
  root.classList.add('bt');
  let market = version ? traderMarketFromSpec(version.body.spec, { allowDisputedReceipt: true }) : normalizeMarket(MARKETS[0]);
  if (!market) {
    root.append(h('h1', null, 'This edition uses a different trading rule'),
      h('p', null, 'Its formulas or market data differ from this game. Inspect its locked work to review the calculation.'),
      h('a', { href: '#/evidence/' + version.id }, 'Open the evidence'));
    return;
  }
  let spec = version ? version.body.spec : buildTraderSpec(market, 1);
  let choice = version ? baselineInputs(spec).choice : null;
  let stage = version ? 'record' : 'pick';
  let parent = version;
  let challenging = false;
  let settlement = null;
  let busy = false;
  let verification = null;
  let identity = await svc.getName();
  if (version) {
    const records = await svc.recordsFor([version.id]);
    verification = svc.latestVerification(records.verifications, version.id);
  }
  const notice = h('p', { class: 'bt-error', role: 'alert', ...attr('notice') });
  const page = h('div');
  const picker = h('input', { type: 'file', accept: '.json,.lpaper,application/json', class: 'bt-file', 'aria-label': 'Open a saved round or challenge', ...attr('import'),
    onchange: async () => {
      const file = picker.files[0];
      if (file) await act(async () => {
        const text = await file.text();
        const checked = await readPackage(text);
        if (!checked.ok) throw new Error(checked.problems?.[0] || checked.title);
        if (!traderMarketFromSpec(checked.head.body.spec, { allowDisputedReceipt: true })) throw new Error('This file does not contain a compatible battery trading round.');
        const { log } = await svc.importPackageText(text, file.name);
        if (log.status !== 'ok') throw new Error(log.problems?.[0] || 'The work could not be imported.');
        ctx.navigate('#/v/' + log.head);
      });
      picker.value = '';
    } });
  const openFile = h('label', { class: 'bt-open' }, 'Open a challenge file', picker);
  const heading = h('header', { class: 'bt-header' },
    h('div', null, h('h1', null, 'One-Minute Battery Trader'),
      h('p', null, 'Your battery holds 1 MWh. Choose a price forecast to decide when to sell.')),
    openFile);
  root.append(heading, notice, page);

  async function act(task) {
    if (busy) return;
    busy = true;
    notice.textContent = '';
    root.setAttribute('aria-busy', 'true');
    try { await task(); }
    catch (error) { notice.textContent = error.message || 'The action could not be completed.'; }
    finally { busy = false; root.removeAttribute('aria-busy'); }
  }

  async function original() {
    if (parent) return parent;
    const initial = buildTraderSpec(market, choice);
    const at = '2026-11-20T00:00:00.000Z';
    const release = await makeRootVersion({ spec: initial, name: 'Living Paper', contribution: 'The original three-hour teaching round.',
      now: at, workId: 'work-battery-trader-' + letters[choice].toLowerCase() });
    const run = await makeRun({ versionId: release.id, result: runChoice(initial, choice), name: 'Living Paper', purpose: 'baseline', now: at });
    await store.commitSealed([release, run]);
    parent = release;
    return release;
  }

  function exportButton(prominent = false) {
    return h('button', { type: 'button', class: prominent ? 'round-primary' : 'bt-text', ...attr('export'), onclick: () => act(async () => {
      const saved = await original();
      const transfer = await svc.exportVersion(saved.id);
      downloadText(transfer.fileName, transfer.text);
    }) }, version?.body.parentId ? 'Download challenge' : 'Download original round');
  }

  async function beginChallenge() {
    await original();
    stage = 'period';
    draw(true);
  }

  function pickPanel() {
    const options = [market.a, market.b].map((forecast, i) => {
      const hour = forecast[1] >= forecast[2] ? 2 : 3;
      return { key: 'forecast-' + letters[i + 1].toLowerCase(), value: i + 1, label: 'Forecast ' + letters[i + 1], detail: 'Sell in hour ' + hour, hour };
    });
    return scenarioChoices({ prefix: 'trader', selected: choice, options, question: 'Which forecast will you trade?', commitLabel: 'Settle trade',
      hint: 'The actual prices for hours 2 and 3 are revealed at settlement.',
      onPick: option => { choice = option.value; drawChart(false, option.hour); },
      onConfirm: option => { choice = option.value; settlement = runChoice(spec, choice).outputs; stage = 'settled'; draw(true); } });
  }

  function bylineForm() {
    return scenarioByline({ prefix: 'trader', name: identity,
      statement: 'On ' + market.title + ', forecast ' + letters[choice] + ' settles at ' + money(settlement.profit) + ' for 1 MWh.',
      shareNote: 'Your byline, prices and trading rule travel with the file.',
      onPublish: byline => act(async () => {
        const release = await svc.publishScenarioChallenge({ parent, spec: buildTraderSpec(market, choice), inputs: { choice }, ...byline });
        await svc.setName(byline.name);
        ctx.navigate('#/v/' + release.id);
      }) });
  }

  function resultPanel(recorded) {
    const out = recorded ? version.body.spec.baseline.expected : settlement;
    const fmtPrice = value => '$' + number.format(value);
    const branch = recorded ? version.body.branch : null;
    const shareFirst = branch && version.local?.origin === 'local';
    return h('div', { class: 'bt-result' },
      h('h2', { tabindex: '-1', 'data-step-heading': true }, recorded ? (branch ? 'Signed challenge' : 'Original round') : 'Your trade'),
      recorded ? h('p', { class: 'bt-record-label' }, 'Publisher’s recorded profit') : null,
      h('p', { class: 'bt-profit', ...attr('profit'), 'data-value': out.profit, 'data-sign': out.profit < 0 ? 'loss' : 'gain' }, money(out.profit)),
      h('p', { class: 'bt-ledger' }, 'Forecast ' + letters[choice] + ' · Bought at ' + fmtPrice(out.buy_price) + ' in hour 1. Sold at ' + fmtPrice(out.sale_price) + ' in hour ' + out.sell_hour + '.'),
      recorded ? h('div', { class: 'bt-byline' }, h('strong', null, version.body.publisher.name),
        branch ? h('p', null, branch.statement) : null) : comparison(spec, choice),
      recorded ? scenarioReceipt({ prefix: 'trader', record: verification, output: 'profit', recordedLabel: 'Recorded profit', format: money }) : null,
      shareFirst ? h('div', { class: 'bt-send' }, exportButton(true), h('p', { class: 'round-hint' }, 'Give this file to a reader to re-run on their device.')) : null,
      recorded ? h('button', { class: shareFirst ? 'bt-secondary' : 'round-primary', type: 'button', ...attr('rerun'), onclick: () => act(async () => {
        const name = await svc.ensureName('Re-running this edition records your name on the local verification');
        if (!name) return;
        identity = name;
        const { record } = await svc.runVerification(version, name);
        verification = record;
        draw(true);
      }) }, verification ? 'Re-run again' : 'Re-run on this device') : null,
      challenging ? bylineForm() : h('div', { class: 'bt-actions' },
        h('button', { type: 'button', class: recorded ? 'bt-secondary' : 'round-primary', ...attr('challenge'), onclick: () => act(beginChallenge) }, 'Challenge on another period'),
        shareFirst ? null : exportButton(),
        !recorded ? h('button', { type: 'button', class: 'bt-text', ...attr('again'), onclick: () => {
          parent = null; choice = null; settlement = null; stage = 'pick'; draw(true);
        } }, 'Trade again') : null),
      recorded ? h('a', { class: 'bt-link', href: '#/evidence/' + version.id }, 'Full evidence and edition history') : null);
  }

  let chartBox;
  function drawChart(revealed, hour) {
    chartBox.replaceChildren(renderTraderChart(market, { picked: choice, revealed, sellHour: hour }));
  }
  function draw(focus = false) {
    if (stage === 'period') {
      page.replaceChildren(marketForm(market, next => {
        const nextSpec = buildTraderSpec(next, 1);
        market = next; spec = nextSpec; choice = null; settlement = null; challenging = true; stage = 'pick'; draw(true);
      }, () => { stage = version ? 'record' : 'settled'; draw(true); }));
    } else {
      const recorded = stage === 'record';
      const out = recorded ? version.body.spec.baseline.expected : settlement;
      chartBox = h('div', { class: 'bt-chart-box' });
      drawChart(Boolean(out), out?.sell_hour);
      const grid = h('div', { class: 'bt-grid' },
        h('section', { class: 'bt-market', 'aria-label': 'Market chart' },
          h('div', { class: 'bt-market-heading' }, h('h2', null, market.title), h('span', null, 'Prices in $/MWh')),
          chartBox, rules(market)),
        h('section', { class: 'bt-ticket', 'aria-label': 'Trade ticket' }, out ? resultPanel(recorded) : pickPanel()));
      page.replaceChildren(grid);
    }
    if (focus) page.querySelector('[data-step-heading]')?.focus({ preventScroll: true });
  }
  draw();
}
