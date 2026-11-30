// Browser acceptance for the trader (#/trader): a market where the reader commits to a forecast before the
// price path is revealed, a challenger forks the demo author's baseline into a later period and publishes a
// signed statement, and an independent verifier re-runs the challenger's file on a machine that never saw it.
//
// Every role has its own fresh browser context, so work travels between them only as the downloaded
// .lpaper.json. A damaged copy and a resealed copy with a wrong recorded profit check that tampering is
// caught, and a phone-sized, reduced-motion context settles a forecast with the keyboard alone.
// No model is called and nothing leaves this machine, and the checks prove both. All names, statements
// and markets here are invented demo data. Keep the verified input file with the receipt and screenshot.
//
// Usage: node e2e/trader.mjs [--channel=chrome|msedge] [--out=<folder>]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { mountTrafficRound } from './fixtures/traffic-round.mjs';
import { readPackage, checkRecord, verifyVersion } from '../public/core/pkg.js';
import { digestOf } from '../public/core/canonical.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const wanted = arg('channel');
if (wanted && !['chrome', 'msedge'].includes(wanted)) {
  console.error('Usage: node e2e/trader.mjs [--channel=chrome|msedge] [--out=<folder>]');
  process.exit(2);
}
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
const { createServer } = await import('../server.mjs');
const app = createServer();
await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + app.address().port;

// invented people and words
const AUTHOR = 'Demo Author';
const CHALLENGER = 'Casey Challenger';
const VERIFIER = 'Vera Verifier';
const INSPECTOR = 'Ines Inspector';
const READER = 'Pat Phone';
const STATEMENT = 'In the late rally, forecast B settles at a profit of 40.';

const result = {
  started: new Date().toISOString(), channel: null, browser: null,
  roles: { author: AUTHOR, challenger: CHALLENGER, verifier: VERIFIER, inspector: INSPECTOR, phone: READER },
  checks: [], issues: [], modelRequests: [], apiRequests: [], notes: [], ids: {}, files: {},
};
const art = {};
const roles = new WeakMap();
let browser;
let out = '';
const at = (p, id) => p.getByTestId(id);
const db = (p, name) => p.evaluate(async (n) => (await import('/store.js')).all(n), name);
const upload = (file) => ({ name: file.name, mimeType: 'application/json', buffer: file.bytes });
const checkStatus = async (p) => ((await at(p, 'trader-check').count()) ? at(p, 'trader-check').getAttribute('data-status') : null);

async function check(name, run, ready = true) {
  const row = { name, pass: false };
  result.checks.push(row);
  if (!ready) {
    row.skipped = 'a step it depends on failed';
    console.log('SKIP ' + name);
    return false;
  }
  try {
    const actual = await run();
    if (actual !== undefined) row.actual = actual;
    row.pass = true;
    console.log('PASS ' + name);
  } catch (e) {
    row.error = String(e?.message ?? e).split('\n').slice(0, 3).join(' ').slice(0, 600);
    console.log('FAIL ' + name + '\n     ' + row.error);
  }
  return row.pass;
}
async function until(fn, what, timeout = 15000) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('Timed out waiting for ' + what);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function launch() {
  for (const channel of wanted ? [wanted] : ['chrome', 'msedge']) {
    try {
      browser = await chromium.launch({ channel });
      result.channel = channel;
      result.browser = browser.version();
      return;
    } catch (e) {
      if (wanted || channel === 'msedge') throw e;
    }
  }
}
// a brand-new context: nothing stored, no byline, and no way off this machine
async function profile(role, viewport = { width: 1280, height: 900 }, opts = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true, locale: 'en-US', ...opts });
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (['http:', 'https:'].includes(u.protocol) && u.origin !== origin) { result.issues.push(`[${role}] external request to ${u.origin}`); return route.abort(); }
    if (u.pathname.startsWith('/api/draft') || u.pathname.startsWith('/api/inbox')) { result.modelRequests.push(`[${role}] ${route.request().method()} ${u.pathname}`); return route.abort(); }
    if (u.pathname.startsWith('/api/')) result.apiRequests.push(`[${role}] ${route.request().method()} ${u.pathname}`);
    return route.continue();
  });
  const p = await context.newPage();
  roles.set(p, role);
  p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => result.issues.push(`[${role}] ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') result.issues.push(`[${role}] console: ${m.text()}`); });
  p.on('dialog', (d) => { result.issues.push(`[${role}] native dialog: ${d.message()}`); d.dismiss().catch(() => {}); });
  p.on('websocket', (ws) => result.issues.push(`[${role}] websocket to ${ws.url()}`));
  await p.goto(origin + '/#/trader');
  await p.waitForFunction(() => document.documentElement.dataset.route === location.hash);
  return p;
}

// A control may sit in a closed <details>: open every one around it first.
async function reveal(p, id) {
  const el = at(p, id);
  await el.waitFor({ state: 'attached' });
  await el.evaluate((node) => { for (let d = node.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true; });
  return el;
}
// When the page asks for a byline (the existing ask dialog), give it; returns whether it asked.
async function answerAsk(p, byline, after, keyboard = false) {
  const dialog = at(p, 'ask-dialog');
  if (!(await dialog.waitFor({ timeout: 2500 }).then(() => true, () => false))) return false;
  await at(p, 'ask-input').fill(byline);
  if (keyboard) await p.keyboard.press('Enter');
  else await at(p, 'ask-ok').click();
  await dialog.waitFor({ state: 'detached' });
  result.notes.push(`${roles.get(p)} was asked for a byline after ${after}`);
  return true;
}
async function press(p, id, byline) {
  await (await reveal(p, id)).click();
  return byline ? answerAsk(p, byline, id) : false;
}
// focus a control (or the focusable element inside it) and act with a key
async function key(p, id, name, byline) {
  const focused = await (await reveal(p, id)).evaluate((n) => {
    const sel = 'input, button, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';
    const t = n.matches(sel) ? n : n.querySelector(sel);
    t?.focus();
    return !!t && t === document.activeElement;
  });
  assert.ok(focused, `${id} cannot take keyboard focus`);
  await p.keyboard.press(name);
  return byline ? answerAsk(p, byline, id, true) : false;
}
async function download(p, id, byline) {
  const [dl] = await Promise.all([p.waitForEvent('download'), press(p, id, byline)]);
  return { name: dl.suggestedFilename(), bytes: await fs.readFile(await dl.path()) };
}
// a downloaded work file, read and checked with the existing core
async function readWork(file) {
  assert.match(file.name, /\.lpaper\.json$/, `the download "${file.name}" is not a .lpaper.json file`);
  const report = await readPackage(file.bytes.toString('utf8'));
  assert.equal(report.status, 'ok', `${report.title}: ${(report.problems ?? []).join(' ')}`);
  assert.deepEqual(report.notRunnable, [], 'a version in the file cannot be re-run');
  return report;
}

const chartRevealed = (p) => p.waitForFunction(() => document.querySelector('[data-testid="trader-chart"]')?.dataset.revealed === 'true', null, { timeout: 10000 });
function numberIn(text) {
  const m = String(text ?? '').replace(/[−–]/g, '-').replace(/(\d),(?=\d{3}\b)/g, '$1').match(/([-+])?\s*(\d+(?:\.\d+)?)/);
  return m ? (m[1] === '-' ? -1 : 1) * Number(m[2]) : null;
}
// the profit on screen: data-value if the page gives one, else the number in its text (it may count up)
async function profitIs(p, want) {
  let seen = null;
  const el = at(p, 'trader-profit');
  await until(async () => {
    if (!(await el.count())) return false;
    const raw = await el.getAttribute('data-value');
    seen = raw !== null && raw.trim() !== '' ? Number(raw) : numberIn(await el.innerText());
    return seen === want;
  }, 'the profit', 10000).catch((e) => {
    const why = String(e.message).startsWith('Timed out') ? '' : ` (${String(e.message).split('\n')[0]})`;
    throw new Error(`trader-profit shows ${seen}, expected ${want}${why}`);
  });
}

// Profit results held in records: numbers under a profit-like key, directly inside outputs, expected,
// expectedText, recorded or recomputed. Inputs and market data are never touched.
const PROFIT = /profit|pnl/i;
const RESULTS = new Set(['outputs', 'expected', 'expectedText', 'recorded', 'recomputed']);
function profitSlots(records) {
  const found = [];
  const walk = (node, trail, rec, inResults) => {
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      const here = `${trail}.${k}`;
      const numeric = typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
      if (inResults && PROFIT.test(k) && numeric) found.push({ rec, holder: node, key: k, path: here, value: Number(v) });
      else walk(v, here, rec, RESULTS.has(k));
    }
  };
  for (const rec of records) walk(rec.body, rec.id, rec, false);
  return found;
}
function bumpProfit(records, from) {
  const hits = profitSlots(records).filter((s) => s.value === from && s.key in s.holder);
  for (const s of hits) s.holder[s.key] = typeof s.holder[s.key] === 'number' ? from + 1 : String(from + 1);
  return hits.map((s) => s.path);
}
// recorded against recomputed profit, item by item, in a re-run report or verification record
function profitPairs(items = []) {
  const pairs = [];
  for (const it of items) {
    for (const [k, v] of Object.entries(it.recorded ?? {})) {
      if (PROFIT.test(k) && typeof v === 'number' && typeof it.recomputed?.[k] === 'number') pairs.push({ target: it.target?.id ?? null, key: k, recorded: v, recomputed: it.recomputed[k] });
    }
  }
  return pairs;
}
// Seal changed records again so the file is self-consistent: every record whose content changed, and every
// record that points at one, gets its new digest and id, and the manifest is rebuilt.
async function reseal(pkg, records) {
  const moved = new Map();
  const swap = (node) => {
    if (typeof node === 'string') return moved.get(node) ?? node;
    if (Array.isArray(node)) return node.map(swap);
    if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, swap(v)]));
    return node;
  };
  for (let round = 0; round <= records.length; round++) {
    let changed = false;
    for (const rec of records) {
      rec.body = swap(rec.body);
      rec.digest = await digestOf(rec.body);
      const id = rec.id.slice(0, rec.id.indexOf('-') + 1) + rec.digest.slice(7, 23);
      if (id === rec.id) continue;
      for (const [k, v] of moved) if (v === rec.id) moved.set(k, id);
      moved.set(rec.id, id);
      rec.id = id;
      changed = true;
    }
    if (!changed) break;
  }
  const head = moved.get(pkg.head) ?? pkg.head;
  const manifest = records.map((r) => ({ type: r.type, id: r.id, digest: r.digest }));
  return { ...pkg, head, records, manifestDigest: await digestOf({ head, manifest }) };
}

try {
  await launch();
  out = arg('out') ? path.resolve(arg('out')) : path.join(root, 'acceptance', 'trader-' + result.channel);
  await fs.mkdir(out, { recursive: true });

  // ---------- the demo author: the first market, and the baseline file ----------
  const ap = await profile(AUTHOR);
  const opened = await check('#/trader opens on the first market, with the chart hidden until a forecast is settled', async () => {
    for (const id of ['trader-forecast-a', 'trader-forecast-b', 'trader-settle']) await at(ap, id).waitFor();
    await at(ap, 'trader-chart').waitFor({ state: 'attached' });
    const revealed = await at(ap, 'trader-chart').getAttribute('data-revealed');
    assert.notEqual(revealed, 'true', 'the chart is revealed before any forecast');
    return { chartRevealed: revealed };
  });
  await check('Choosing B marks the planned sale hour while both future settlements stay hidden', async () => {
    await press(ap, 'trader-forecast-b');
    const chart = at(ap, 'trader-chart');
    assert.equal(await chart.getAttribute('data-sell-hour'), '3');
    assert.equal(await chart.getAttribute('data-revealed'), 'false');
    assert.equal(await chart.getByText('Hidden until the reveal', { exact: true }).count(), 2);
    assert.equal(await chart.locator('[data-role="sold"]').count(), 0);
  }, opened);
  const settled = await check('The demo author forecasts A on the first market and settles at +30, and the chart is revealed', async () => {
    await press(ap, 'trader-forecast-a');
    await press(ap, 'trader-settle', AUTHOR);
    await chartRevealed(ap);
    await profitIs(ap, 30);
  }, opened);
  await check('After the reveal the author downloads the baseline as a standard .lpaper.json that passes the integrity check', async () => {
    const file = await download(ap, 'trader-export', AUTHOR);
    const report = await readWork(file);
    art.baseline = { ...file, report };
    result.ids.baseline = report.head.id;
    result.files.baseline = file.name;
    return { file: file.name, head: report.head.id, generation: report.head.body.generation, publisher: report.head.body.publisher?.name ?? null, counts: report.counts };
  }, settled);
  await ap.context().close();

  // ---------- a phone reader: keyboard only, reduced motion, nothing wider than the screen ----------
  const pp = await profile(READER, { width: 390, height: 844 }, { reducedMotion: 'reduce' });
  await check('On a 390 px phone with reduced motion, the keyboard alone settles B on the first market at -10, with nothing wider than the screen', async () => {
    await at(pp, 'trader-forecast-b').waitFor();
    assert.ok(await pp.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), 'reduced motion is not in effect');
    await key(pp, 'trader-forecast-b', 'Space');
    await key(pp, 'trader-settle', 'Enter', READER);
    await chartRevealed(pp);
    await profitIs(pp, -10);
    await pp.waitForTimeout(400);
    const fit = await pp.evaluate((ids) => {
      const width = innerWidth;
      const scrollWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
      const outside = ids.filter((id) => {
        const r = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
        return r && r.width > 0 && (r.left < -1 || r.right > width + 1);
      });
      const looping = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity).length;
      return { width, scrollWidth, outside, looping };
    }, ['trader-forecast-a', 'trader-forecast-b', 'trader-settle', 'trader-profit', 'trader-chart']);
    assert.ok(fit.scrollWidth <= fit.width, `the page is ${fit.scrollWidth} px wide on a ${fit.width} px screen`);
    assert.deepEqual(fit.outside, [], 'controls reach past the edge of the screen');
    assert.equal(fit.looping, 0, 'endless animations keep running under reduced motion');
    return fit;
  });
  await check('A reader enters a new price series, trades a forecast tie and exports the source note with the rule', async () => {
    await press(pp, 'trader-challenge');
    await at(pp, 'trader-period').selectOption('custom');
    const fields = { title: 'Evening shift', actual: '50, 80, 40', a: '-10, 20, 20', b: '-10, 5, 12', source: 'Invented evening series for this check.' };
    for (const [name, value] of Object.entries(fields)) await at(pp, 'trader-custom-' + name).fill(value);
    await press(pp, 'trader-next-period');
    const error = pp.locator('.bt-form [role=alert]');
    assert.match(await error.innerText(), /different actual price series/i);
    await at(pp, 'trader-custom-actual').fill('-10, ?, 4');
    await press(pp, 'trader-next-period');
    assert.match(await error.innerText(), /three prices/i);
    await at(pp, 'trader-custom-actual').fill('-10, 7, 4');
    await press(pp, 'trader-next-period');
    await press(pp, 'trader-forecast-a');
    await press(pp, 'trader-settle');
    await profitIs(pp, 17);
    await at(pp, 'trader-byline').fill(READER);
    await press(pp, 'trader-publish');
    const file = await download(pp, 'trader-export');
    const work = await readWork(file);
    assert.equal(work.head.body.spec.sources[0].excerptNote, fields.source);
    const replay = await verifyVersion(work.head, { runs: work.records.filter(r => r.type === 'run' && r.body.versionId === work.head.id) });
    const baseline = replay.items.find(item => item.target.type === 'baseline');
    assert.equal(replay.status, 'consistent');
    assert.equal(baseline.recomputed.sell_hour, 2);
    assert.equal(baseline.recomputed.profit, 17);
    return { source: fields.source, saleHour: 2, profit: 17 };
  });
  await pp.context().close();

  // ---------- the challenger: the baseline file only, then the Late rally ----------
  const base = art.baseline?.report;
  const cp = base ? await profile(CHALLENGER) : null;
  const challenged = await check('A fresh challenger imports only the baseline file on #/trader and opens a challenge on the Late rally period', async () => {
    await at(cp, 'trader-import').setInputFiles(upload(art.baseline));
    await until(async () => (await db(cp, 'versions')).some((v) => v.id === base.head.id), 'the baseline in local storage');
    await press(cp, 'trader-challenge');
    const period = await reveal(cp, 'trader-period');
    await period.waitFor();
    const first = await period.inputValue();
    await period.selectOption('1');
    const label = await period.evaluate((s) => s.selectedOptions[0]?.textContent.trim() ?? '');
    assert.match(label, /Late rally/, `option 1 of trader-period reads "${label}"`);
    await press(cp, 'trader-next-period');
    const log = (await db(cp, 'imports')).find((l) => l.fileName === art.baseline.name);
    return { periodBefore: first, period: label, importLog: log?.status ?? null };
  }, !!base);
  const rally = await check('In the Late rally the challenger picks B and settles at +40', async () => {
    await press(cp, 'trader-forecast-b');
    await press(cp, 'trader-settle', CHALLENGER);
    await chartRevealed(cp);
    await profitIs(cp, 40);
  }, challenged);
  const published = await check('The challenger signs a statement and publishes it as the next generation', async () => {
    await (await reveal(cp, 'trader-byline')).fill(CHALLENGER);
    await (await reveal(cp, 'trader-statement')).fill(STATEMENT);
    await press(cp, 'trader-publish', CHALLENGER);
    const head = await until(async () => (await db(cp, 'versions')).find((v) => v.body.parentId === base.head.id && v.body.publisher?.name === CHALLENGER), 'the published generation in local storage');
    result.ids.challenge = head.id;
    return { version: head.id, generation: head.body.generation, role: head.body.role ?? null };
  }, rally);
  await check("The challenger's export is a standard .lpaper.json whose version, run and finding carry their own bylines", async () => {
    const file = await download(cp, 'trader-export', CHALLENGER);
    const report = await readWork(file);
    const { head, lineage, records } = report;
    assert.equal(head.id, result.ids.challenge, 'the export is not the published generation');
    assert.equal(head.body.parentId, base.head.id, 'the new generation does not grow from the baseline');
    assert.equal(head.body.generation, base.head.body.generation + 1);
    assert.deepEqual(lineage.slice(0, -1).map((v) => v.id), base.lineage.map((v) => v.id), 'the baseline lineage changed on the way');
    assert.equal(lineage[0].body.publisher?.name, base.lineage[0].body.publisher?.name, "the author's byline changed");
    assert.equal(head.body.publisher?.name, CHALLENGER);
    assert.equal(head.body.publisher?.selfDeclared, true, 'the byline is not marked self-declared');
    const baseIds = new Set(base.records.map((r) => r.id));
    const fresh = records.filter((r) => !baseIds.has(r.id));
    const finding = fresh.find((r) => r.type === 'finding' && String(r.body.statement ?? '').includes(STATEMENT));
    assert.ok(finding, 'the statement was not published as a finding');
    assert.equal(finding.body.author?.name, CHALLENGER, 'the finding carries another byline');
    const stored = profitSlots(fresh).filter((s) => s.value === 40);
    assert.ok(stored.length, "no stored profit of 40 in the challenger's records");
    const run = fresh.find((r) => r.type === 'run' && stored.some((s) => s.rec === r));
    assert.ok(run, 'no run in the file holds the profit of 40');
    assert.equal(run.body.executedBy?.name, CHALLENGER, `the run is signed "${run.body.executedBy?.name}"`);
    if (finding.body.runId) assert.ok(records.some((r) => r.id === finding.body.runId), 'the finding points at a run that is not in the file');
    art.challenge = { ...file, report, fresh };
    result.files.challenge = file.name;
    return { file: file.name, generation: head.body.generation, run: run.id, finding: finding.id, storedProfit: stored.map((s) => s.path), exportedBy: report.pkg.exportedBy?.name ?? null, counts: report.counts };
  }, published);
  await cp?.context().close();
  await check("Re-run in Node with the existing core, the challenger's head reproduces its stored profit", async () => {
    const { head, records } = art.challenge.report;
    const rep = await verifyVersion(head, { runs: records.filter((r) => r.type === 'run' && r.body.purpose !== 'verify'), findings: records.filter((r) => r.type === 'finding') });
    assert.equal(rep.status, 'consistent', rep.message || rep.items.find((i) => i.status !== 'consistent')?.message);
    const pairs = profitPairs(rep.items);
    assert.ok(pairs.some((x) => x.recorded === 40 && x.recomputed === 40), 'no re-run item compares the profit of 40');
    return { items: rep.items.length, pairs };
  }, !!art.challenge);

  // ---------- the independent verifier: only the challenger's file, nothing verified here before ----------
  const headId = art.challenge?.report.head.id;
  const vp = art.challenge ? await profile(VERIFIER) : null;
  const received = await check("A fresh verifier with nothing verified on this machine receives only the challenger's file", async () => {
    await at(vp, 'trader-import').waitFor({ state: 'attached' });
    assert.equal((await db(vp, 'verifications')).length, 0, 'verification records exist before anything was imported');
    await at(vp, 'trader-import').setInputFiles(upload(art.challenge));
    const head = await until(async () => (await db(vp, 'versions')).find((v) => v.id === headId), "the challenger's generation in local storage");
    assert.equal(head.local?.origin, 'imported', 'the generation is not marked as imported');
    assert.equal((await db(vp, 'verifications')).filter((v) => v.local?.origin === 'local').length, 0, 'a local verification exists before any re-run');
    const status = await checkStatus(vp);
    assert.notEqual(status, 'consistent', 'the file is shown as verified before it was re-run here');
    return { origin: head.local.origin, fileName: head.local.fileName ?? null, checkBefore: status };
  }, !!vp);
  const rerun = await check('The verifier re-runs it under an independent byline, and the check reads consistent', async () => {
    const asked = await press(vp, 'trader-rerun', VERIFIER);
    await vp.waitForFunction(() => document.querySelector('[data-testid="trader-check"]')?.dataset.status === 'consistent', null, { timeout: 20000 })
      .catch(async () => { throw new Error(`trader-check data-status is ${await checkStatus(vp)}`); });
    await at(vp, 'trader-check').scrollIntoViewIfNeeded();
    await vp.waitForTimeout(600);
    await vp.screenshot({ path: path.join(out, 'trader-verified.png'), fullPage: true, animations: 'disabled' });
    result.screenshot = 'trader-verified.png';
    return { askedForByline: asked };
  }, received);
  await check('Stored and freshly computed profit agree at 40, and the sealed verification and its runs name the verifier', async () => {
    const mine = (await db(vp, 'verifications')).filter((v) => v.local?.origin === 'local' && v.body.versionId === headId);
    assert.equal(mine.length, 1, `${mine.length} local verification records for the challenged generation`);
    const v = mine[0];
    assert.equal(v.body.status, 'consistent');
    assert.equal(v.body.verifier?.name, VERIFIER, `the verification is signed "${v.body.verifier?.name}"`);
    assert.equal(v.body.verifier?.selfDeclared, true);
    assert.ok(v.body.verifiedAt, 'the verification has no time');
    const sealed = await checkRecord({ type: v.type, id: v.id, digest: v.digest, body: v.body });
    assert.ok(sealed.ok, `the verification record: ${sealed.reason}`);
    let pairs = profitPairs(v.body.items);
    let from = 'verification record';
    if (!pairs.length) {
      // the trader may keep the comparison on the check itself
      const d = await at(vp, 'trader-check').evaluate((n) => ({ ...n.dataset }));
      const pick = (re) => numberIn(Object.entries(d).find(([k]) => re.test(k))?.[1]);
      pairs = [{ target: 'trader-check', key: 'profit', recorded: pick(/^(stored|recorded)/i), recomputed: pick(/^(fresh|recomputed|computed)/i) }].filter((x) => x.recorded !== null && x.recomputed !== null);
      from = 'trader-check';
    }
    assert.ok(pairs.length, 'no stored and freshly computed profit to compare');
    for (const x of pairs) assert.ok(Math.abs(x.recorded - x.recomputed) <= 1e-9, `${x.target}: stored ${x.recorded}, computed ${x.recomputed}`);
    assert.ok(pairs.some((x) => x.recorded === 40 && x.recomputed === 40), 'no comparison of the profit of 40');
    const runs = await db(vp, 'runs');
    const local = (v.body.items ?? []).map((i) => i.localRunId).filter(Boolean);
    for (const id of local) {
      const r = runs.find((x) => x.id === id);
      assert.ok(r, `the re-run's run ${id} is not stored`);
      assert.equal(r.body.executedBy?.name, VERIFIER, `the re-run's run ${id} is signed "${r.body.executedBy?.name}"`);
    }
    const finding = (await db(vp, 'findings')).find((f) => String(f.body.statement ?? '').includes(STATEMENT));
    assert.equal(finding?.body.author?.name, CHALLENGER, "the challenger's finding lost its byline");
    assert.equal(finding.local?.origin, 'imported');
    result.ids.verification = v.id;
    return { from, pairs, localRuns: local.length };
  }, rerun);
  await check("The verifier's export keeps the same head and carries the verification with its byline", async () => {
    const file = await download(vp, 'trader-export', VERIFIER);
    const report = await readWork(file);
    assert.equal(report.head.id, headId, 'a re-run changed the head version');
    const own = report.records.filter((r) => r.type === 'verification' && r.body.versionId === headId && r.body.verifier?.name === VERIFIER);
    assert.equal(own.length, 1, `${own.length} verification records by the verifier in the file`);
    assert.equal(own[0].body.status, 'consistent');
    result.files.portableExample = 'late-rally-challenge.lpaper.json';
    await fs.writeFile(path.join(out, result.files.portableExample), art.challenge.bytes);
    return { file: file.name, verifications: report.counts.verifications };
  }, rerun);
  await check('The full evidence page links the signed statement to the observation and the parent work', async () => {
    await vp.getByRole('link', { name: 'Full evidence and edition history' }).click();
    const branch = at(vp, 'branch-card');
    await branch.waitFor();
    assert.match(await branch.innerText(), /claimed|claim addressed and observation/i);
    assert.equal(await at(vp, 'branch-statement').innerText(), STATEMENT);
    assert.equal(await at(vp, 'parent-link').getAttribute('href'), '#/v/' + base.head.id);
  }, rerun);
  await vp?.context().close();

  // ---------- tampering, in its own fresh context ----------
  const ip = art.challenge ? await profile(INSPECTOR) : null;
  const pkg = art.challenge ? JSON.parse(art.challenge.bytes.toString('utf8')) : null;
  const isFresh = (r) => art.challenge.fresh.some((f) => f.id === r.id);
  await check("A damaged copy of the challenger's file is refused, and nothing from it is stored", async () => {
    await at(ip, 'trader-import').waitFor({ state: 'attached' });
    const damaged = structuredClone(pkg);
    const changed = bumpProfit(damaged.records.filter(isFresh), 40);
    assert.ok(changed.length, 'the stored profit could not be found to damage');
    const text = JSON.stringify(damaged, null, 1);
    assert.equal((await readPackage(text)).status, 'integrity-failed', 'the core does not catch the damaged copy');
    const REFUSAL = /integrity check failed|does not match its digest|changed after export|nothing was imported|damaged|tampered|refused|rejected/gi;
    const count = (t) => (String(t).match(REFUSAL) ?? []).length;
    const before = count(await ip.locator('body').innerText());
    await at(ip, 'trader-import').setInputFiles({ name: 'damaged-challenge.lpaper.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await until(async () => count(await ip.locator('body').innerText()) > before, 'a refusal on screen', 10000);
    await ip.waitForTimeout(300);
    const ids = new Set(art.challenge.fresh.map((r) => r.id));
    const stored = (await Promise.all(['versions', 'runs', 'findings', 'verifications'].map((s) => db(ip, s)))).flat().filter((r) => ids.has(r.id));
    assert.deepEqual(stored.map((r) => r.id), [], 'records from the damaged file were stored');
    return { changed };
  }, !!ip);
  await check('A resealed copy with a wrong recorded profit imports as well-formed, but its re-run is not consistent', async () => {
    const records = structuredClone(pkg.records);
    const changed = bumpProfit(records.filter(isFresh), 40);
    assert.ok(changed.length, 'the stored profit could not be found to change');
    const wrong = await reseal(pkg, records);
    assert.equal((await readPackage(JSON.stringify(wrong))).status, 'ok', 'the resealed copy is not self-consistent');
    assert.notEqual(wrong.head, pkg.head);
    await at(ip, 'trader-import').setInputFiles({ name: 'resealed-wrong-profit.lpaper.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(wrong, null, 1)) });
    await until(async () => (await db(ip, 'versions')).some((v) => v.id === wrong.head), 'the resealed generation in local storage');
    await press(ip, 'trader-rerun', INSPECTOR);
    const v = await until(async () => (await db(ip, 'verifications')).find((x) => x.body.versionId === wrong.head && x.local?.origin === 'local'), 'the verification record');
    await until(async () => (await checkStatus(ip)) === v.body.status, 'trader-check to show the verification', 5000).catch(() => {});
    const status = await checkStatus(ip);
    assert.notEqual(v.body.status, 'consistent', 'the wrong recorded profit re-ran as consistent');
    assert.notEqual(status, 'consistent', 'trader-check reads consistent for a wrong recorded profit');
    return { changed, verification: v.body.status, check: status, pairs: profitPairs(v.body.items) };
  }, !!ip);
  await ip?.context().close();

  await check('A traffic paper uses the same choice and signature controls, then re-runs from its file in the ordinary reader', async () => {
    const author = await profile('Traffic challenger');
    const reader = await profile('Traffic reviewer');
    try {
      await author.evaluate(mountTrafficRound);
      await press(author, 'scenario-cars-2000');
      await press(author, 'scenario-settle');
      assert.equal(await at(author, 'traffic-result').innerText(), '40 minutes');
      await at(author, 'scenario-byline').fill('Traffic challenger');
      const challenge = await download(author, 'scenario-publish');
      const { head } = await readWork(challenge);
      assert.equal(head.body.spec.trader, undefined);
      assert.equal(head.body.spec.baseline.expected.T_new, 40);
      await reader.goto(origin + '/#/');
      await at(reader, 'import-file').setInputFiles(upload(challenge));
      await press(reader, 'open-imported');
      await press(reader, 'verify', 'Traffic reviewer');
      await at(reader, 'verify-panel').waitFor();
      assert.equal(await at(reader, 'verify-panel').getAttribute('data-status'), 'consistent');
      const receipt = await reader.evaluate(async id => {
        const { scenarioReceipt } = await import('/ui/scenario-round.js');
        const { all } = await import('/store.js');
        const record = (await all('verifications')).find(v => v.body.versionId === id && v.local.origin === 'local');
        const card = scenarioReceipt({ record, output: 'T_new', recordedLabel: 'Recorded travel time', format: n => n + ' minutes' });
        return Array.from(card.querySelectorAll('dd'), cell => cell.textContent);
      }, head.id);
      assert.deepEqual(receipt, ['40 minutes', '40 minutes']);
      return { cars: 2000, receipt };
    } finally { await author.context().close(); await reader.context().close(); }
  });

  await check('No model was asked, and there were no external requests, page errors or native dialogs', () => {
    assert.deepEqual(result.modelRequests, []);
    assert.deepEqual(result.issues, []);
  });
} catch (e) {
  result.error = e.stack ?? e.message;
  console.error(e);
} finally {
  await browser?.close();
  app.closeAllConnections();
  await new Promise((resolve) => app.close(resolve));
  out ||= path.join(root, 'acceptance', 'trader-' + (result.channel ?? wanted ?? 'chrome'));
  await fs.mkdir(out, { recursive: true });
  result.finished = new Date().toISOString();
  result.passed = result.checks.filter((r) => r.pass).length;
  result.total = result.checks.length;
  await fs.writeFile(path.join(out, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  if (result.error || result.passed !== result.total) process.exitCode = 1;
  console.log(`${result.passed}/${result.total} trader checks · ${path.relative(root, out) || out}`);
}
