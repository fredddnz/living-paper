// Browser acceptance for paper machines: several papers joined into one chain, and the shelf that
// several PDFs make when they are opened together.
//
// No model is called, and the checks prove it: the shelf and the machine never touch the drafting routes.
// With --papers=<folder> (searched with its subfolders), the four papers of the prepared machine are
// taken from there by their SHA-256, so the pages behind the numbers and the quote check are exercised
// on the real PDFs. Without it, the machine still plays from the living versions kept with the project.
//
// Usage: node e2e/machine.mjs [--channel=msedge] [--papers=<folder>]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const channel = process.argv.includes('--channel=msedge') ? 'msedge' : 'chrome';
const papersDir = process.argv.find((a) => a.startsWith('--papers='))?.slice('--papers='.length) ?? process.env.LIVING_PAPER_DEMO_PAPERS ?? '';
const dir = path.join(root, 'acceptance', 'machine-' + channel);
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
const { createServer } = await import('../server.mjs');
const app = createServer();
await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + app.address().port;

const machine = JSON.parse(await fs.readFile(path.join(root, 'papers/machines/forecast-battery.machine.json'), 'utf8'));
const result = { channel, started: new Date().toISOString(), checks: [], issues: [], modelRequests: [], numbers: {} };
let browser;
const at = (p, id) => p.getByTestId(id);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(Number(a) - b) <= tol, `${a} is not ${b}`);

async function check(name, run) {
  const row = { name, pass: false };
  result.checks.push(row);
  const actual = await run();
  if (actual !== undefined) row.actual = actual;
  row.pass = true;
  console.log('PASS ' + name);
}
async function profile(viewport = { width: 1280, height: 900 }, opts = {}) {
  const context = await browser.newContext({ viewport, ...opts });
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (['http:', 'https:'].includes(u.protocol) && u.origin !== origin) { result.issues.push('External request to ' + u.origin); return route.abort(); }
    if (u.pathname.startsWith('/api/draft') || u.pathname.startsWith('/api/inbox')) result.modelRequests.push(route.request().method() + ' ' + u.pathname);
    return route.continue();
  });
  const p = await context.newPage();
  p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => result.issues.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') result.issues.push(m.text()); });
  await p.goto(origin);
  return p;
}
async function pdf(p, title, body) {
  const maker = await p.context().newPage();
  try {
    await maker.setContent(`<!doctype html><meta charset="utf-8"><title>${title}</title><style>@page{size:A5;margin:14mm}body{font:13pt Georgia,serif}</style><h1>${title}</h1><p>${body}</p>`);
    return await maker.pdf({ preferCSSPageSize: true });
  } finally { await maker.close(); }
}
async function* walk(folder, depth = 0) {
  if (!folder || depth > 4) return;
  let entries = [];
  try { entries = await fs.readdir(folder, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = path.join(folder, e.name);
    if (e.isDirectory()) yield* walk(full, depth + 1);
    else if (/\.pdf$/i.test(e.name)) yield full;
  }
}
// wait until an act has revealed its chain
const revealed = (p, id) => p.waitForFunction((x) => document.querySelector(`[data-testid="mx-answer-${x}"]`)?.dataset.state === 'revealed', id, { timeout: 10000 });
const value = (p, id) => p.getAttribute(`[data-testid="mx-step-${id}"]`, 'data-value');
const answer = (p, id) => p.getAttribute(`[data-testid="mx-result-${id}"]`, 'data-value');

try {
  await fs.mkdir(dir, { recursive: true });
  browser = await chromium.launch({ channel });
  result.browser = browser.version();

  // the four papers of the machine, and one paper that is not part of it, from the reader's folder
  const real = new Map();
  let other = null;
  const want = new Map(machine.parts.map((x) => [x.sha256, x.key]));
  for await (const file of walk(papersDir)) {
    const bytes = await fs.readFile(file);
    const digest = sha(bytes);
    if (want.has(digest) && !real.has(want.get(digest))) real.set(want.get(digest), { file: path.basename(file), bytes });
    else if (!want.has(digest) && !other && /Kleissl/i.test(file)) other = { file: path.basename(file), bytes };
  }
  const allReal = real.size === machine.parts.length;
  result.papers = Object.fromEntries([...real].map(([k, v]) => [k, v.file]));
  if (other) result.papers.unrelated = other.file;

  await check('The library offers the paper machine, and it plays from its living versions with no PDF here', async () => {
    const p = await profile();
    await at(p, 'machine-card-forecast-battery').waitFor();
    await at(p, 'machine-play-forecast-battery').click();
    await p.waitForURL(/#\/machine\/forecast-battery$/);
    await at(p, 'mx-answer-forecast').waitFor();
    assert.match(await at(p, 'mx-check').innerText(), /7 numbers recomputed.*quotes not checked yet/);
    assert.equal(await at(p, 'mx-value-cut').innerText(), '?', 'numbers stay hidden until the guess');
    await p.screenshot({ path: path.join(dir, '01-top.png') });
    // a wrong guess: the chain answers, and the answer card shakes
    await at(p, 'mx-guess-forecast-0').click();
    await revealed(p, 'forecast');
    near(await answer(p, 'forecast'), 0.145340984);
    assert.equal(await at(p, 'mx-feedback-forecast').getAttribute('data-hit'), 'false');
    assert.match(await at(p, 'mx-feedback-forecast').innerText(), /You guessed "Yes, about 3% more"\. The chain says: "Far less: under 1% more"\./);
    assert.equal(await at(p, 'mx-result-forecast').getAttribute('data-fx'), 'shake');
    assert.ok(Number(await at(p, 'mx-line-forecast').getAttribute('data-flows')) >= 2, 'marbles rolled along the pipes');
    await p.waitForTimeout(700);
    await at(p, 'mx-answer-forecast').screenshot({ path: path.join(dir, '02-act1-revealed.png') });
    // a right guess: confetti
    await at(p, 'mx-guess-pays-2').click();
    await revealed(p, 'pays');
    near(await answer(p, 'pays'), 4.197012042);
    assert.equal(await at(p, 'mx-feedback-pays').getAttribute('data-hit'), 'true');
    assert.equal(await at(p, 'mx-result-pays').getAttribute('data-fx'), 'burst');
    near(await value(p, 'earn'), 0.96531277);
    assert.equal(await value(p, 'cost'), '23');
    assert.equal(await at(p, 'mx-step-budget').getAttribute('data-state'), 'witness');
    await p.waitForTimeout(700);
    await at(p, 'mx-answer-pays').screenshot({ path: path.join(dir, '03-act2-revealed.png') });
    result.numbers = { extra: await answer(p, 'forecast'), share: await answer(p, 'pays') };
    await p.context().close();
    return result.numbers;
  });

  await check('Pulling a paper out removes exactly what it carried, and putting it back restores every number', async () => {
    const p = await profile();
    await p.goto(origin + '/#/machine/forecast-battery');
    await at(p, 'mx-skip-forecast').click();
    await at(p, 'mx-skip-pays').click();
    await revealed(p, 'forecast');
    await revealed(p, 'pays');
    const before = await p.$$eval('[data-testid^="mx-step-"]', (els) => els.map((e) => [e.dataset.testid, e.dataset.state, e.dataset.value ?? null]));
    await at(p, 'mx-pull-kapoor').click();
    assert.equal(await at(p, 'mx-part-kapoor').getAttribute('data-state'), 'out');
    assert.equal(await at(p, 'mx-step-cut').getAttribute('data-state'), 'gap');
    assert.equal(await at(p, 'mx-step-extra').getAttribute('data-state'), 'unknown');
    assert.equal(await at(p, 'mx-result-forecast').getAttribute('data-state'), 'unknown');
    assert.match(await at(p, 'mx-result-forecast').innerText(), /Can't say without Kapoor & Wichitaksorn 2023/);
    assert.equal(await at(p, 'mx-result-pays').getAttribute('data-state'), 'answered', 'the other answer does not need that paper');
    near(await answer(p, 'pays'), 4.197012042);
    assert.equal(await p.getAttribute('[data-testid="mx-answer-forecast"] path[data-from="cut"]', 'data-state'), 'broken');
    await p.waitForTimeout(500);
    await at(p, 'mx-answer-forecast').screenshot({ path: path.join(dir, '04-kapoor-pulled.png') });
    await at(p, 'mx-pull-kapoor').click();
    await at(p, 'mx-pull-julch').click();
    assert.equal(await at(p, 'mx-result-pays').getAttribute('data-state'), 'unknown');
    assert.equal(await at(p, 'mx-result-forecast').getAttribute('data-state'), 'answered');
    await at(p, 'mx-pull-julch').click();
    await at(p, 'mx-pull-ghiassi').click();
    assert.equal(await at(p, 'mx-step-budget').getAttribute('data-state'), 'gap');
    near(await answer(p, 'pays'), 4.197012042);
    await at(p, 'mx-pull-ghiassi').click();
    const after = await p.$$eval('[data-testid^="mx-step-"]', (els) => els.map((e) => [e.dataset.testid, e.dataset.state, e.dataset.value ?? null]));
    assert.deepEqual(after, before);
    await p.context().close();
  });

  await check('The knobs move the numbers, and the bars say which knob matters most', async () => {
    const p = await profile();
    await p.goto(origin + '/#/machine/forecast-battery');
    await at(p, 'mx-skip-forecast').click();
    await at(p, 'mx-skip-pays').click();
    await revealed(p, 'pays');
    const swing = async (a) => p.$$eval(`[data-testid^="mx-matters-${a}-"]`, (els) => els.map((e) => e.dataset.testid.split('-').pop()));
    assert.deepEqual(await swing('pays'), ['tech', 'cycles']);
    assert.match(await at(p, 'mx-matters-pays').innerText(), /Does not move this answer: forecasting model, how closely lost profit follows forecast error/);
    await at(p, 'mx-knob-tech').selectOption({ label: 'Pumped hydro' });
    assert.equal(await value(p, 'cost'), '5');
    near(await answer(p, 'pays'), 19.306255394);
    assert.match(await at(p, 'mx-result-pays').innerText(), /A good part of it/);
    await at(p, 'mx-knob-tech').selectOption({ label: 'Lithium-ion battery' });
    await at(p, 'mx-knob-cycles').focus();
    await p.keyboard.press('End');
    assert.equal(await at(p, 'mx-knob-value-cycles').innerText(), '2 per day');
    near(await answer(p, 'pays'), 4.197012042 / 2);
    await at(p, 'mx-knob-forecaster').selectOption({ label: 'LEAR (linear benchmark)' });
    assert.equal(await answer(p, 'forecast'), '0');
    await at(p, 'mx-knob-k').focus();
    await p.keyboard.press('End');
    await at(p, 'mx-knob-forecaster').selectOption({ label: 'GARCH-t with LASSO inputs' });
    near(await answer(p, 'forecast'), 3 * 0.145340984);
    assert.match(await at(p, 'mx-result-forecast').innerText(), /Far less: under 1% more/);
    // the number on screen ends on the new value
    await p.waitForFunction(() => { const v = document.querySelector('[data-testid="mx-result-value-forecast"]'); return v.dataset.shown === v.dataset.value; });
    await at(p, 'mx-answer-forecast').screenshot({ path: path.join(dir, '05-knobs.png') });
    await p.context().close();
  });

  await check('Two different PDFs with the same name are kept apart, and the same PDF twice counts once', async () => {
    const p = await profile();
    const a = await pdf(p, 'Wind ramps in winter', 'A first paper about wind.');
    const b = await pdf(p, 'Tidal power in spring', 'A second, different paper.');
    await p.goto(origin + '/#/');
    await at(p, 'home-pdf-file').setInputFiles([
      { name: 'paper.pdf', mimeType: 'application/pdf', buffer: a },
      { name: 'paper.pdf', mimeType: 'application/pdf', buffer: b },
      { name: 'copy of the first.pdf', mimeType: 'application/pdf', buffer: a },
    ]);
    await p.waitForURL(/#\/shelf\//);
    await at(p, 'shelf-papers').waitFor();
    assert.equal(await p.locator('[data-testid^="shelf-paper-"]').count(), 2);
    assert.match(await at(p, 'shelf-dupes').innerText(), /1 of the files you chose were the same paper/);
    assert.match(await at(p, 'shelf-same-name').innerText(), /paper\.pdf/);
    await at(p, 'shelf-none').waitFor();
    await at(p, `shelf-paper-${sha(a).slice(0, 12)}`).waitFor();
    await at(p, `shelf-paper-${sha(b).slice(0, 12)}`).waitFor();
    await p.screenshot({ path: path.join(dir, '06-shelf-same-name.png') });
    await p.context().close();
  });

  await check('More than ten PDFs: the reader chooses which ten before anything is opened', async () => {
    const p = await profile();
    const files = [];
    for (let i = 1; i <= 11; i++) files.push({ name: `study-${i}.pdf`, mimeType: 'application/pdf', buffer: await pdf(p, `Study number ${i}`, `Results of study ${i}.`) });
    await p.goto(origin + '/#/');
    const stored = async () => p.evaluate(async () => (await (await import('/store.js')).all('papers')).length);
    const n0 = await stored();
    await at(p, 'home-pdf-file').setInputFiles(files);
    await at(p, 'home-limit').waitFor();
    assert.match(await at(p, 'home-limit').innerText(), /up to 10 papers together\. You chose 11\./);
    assert.equal(await at(p, 'home-pick-go').isDisabled(), true);
    assert.equal(await stored(), n0, 'nothing is opened before the reader chooses');
    await at(p, 'home-limit').screenshot({ path: path.join(dir, '07-limit.png') });
    await at(p, 'home-pick-10').uncheck();
    assert.equal(await at(p, 'home-pick-count').innerText(), '10 chosen');
    await at(p, 'home-pick-go').click();
    await p.waitForURL(/#\/shelf\//, { timeout: 60000 });
    await at(p, 'shelf-papers').waitFor();
    assert.equal(await p.locator('[data-testid^="shelf-paper-"]').count(), 10);
    assert.equal(await stored(), n0 + 10);
    await p.context().close();
  });

  if (allReal) {
    await check('The four real papers and an unrelated one make a shelf that offers the machine, and every quote is found on its page', async () => {
      const p = await profile();
      const picks = [...real.values()].map((x) => ({ name: x.file, mimeType: 'application/pdf', buffer: x.bytes }));
      if (other) picks.push({ name: other.file, mimeType: 'application/pdf', buffer: other.bytes });
      await at(p, 'home-pdf-file').setInputFiles(picks);
      await p.waitForURL(/#\/shelf\//, { timeout: 60000 });
      await at(p, 'shelf-papers').waitFor();
      const offer = at(p, 'shelf-machine-forecast-battery');
      await offer.waitFor();
      assert.equal(await offer.getAttribute('data-here'), '4');
      assert.equal(await offer.getAttribute('data-total'), '4');
      if (other) assert.equal(await at(p, `shelf-paper-${sha(other.bytes).slice(0, 12)}`).getAttribute('data-machine'), 'no');
      await p.screenshot({ path: path.join(dir, '08-shelf.png'), fullPage: true });
      await at(p, 'shelf-play-forecast-battery').click();
      await p.waitForURL(/#\/machine\/forecast-battery$/);
      await p.waitForFunction(() => document.querySelector('[data-testid="mx-check"]')?.dataset.quotesTotal === '7', null, { timeout: 30000 });
      const strip = at(p, 'mx-check');
      assert.equal(await strip.getAttribute('data-quotes-found'), '7');
      assert.equal(await strip.getAttribute('data-ok'), 'true');
      // the page behind each kind of number, with the quoted words highlighted
      await at(p, 'mx-skip-forecast').click();
      await at(p, 'mx-skip-pays').click();
      await revealed(p, 'pays');
      const pages = {};
      for (const [step, page] of [['cut', 1], ['lost', 11], ['per_kwh', 12], ['cost', 8], ['budget', 8]]) {
        await at(p, 'mx-source-' + step).click();
        const view = p.locator(`[data-testid="mx-drawer"] [data-testid="page-view"][data-page="${page}"]`);
        await view.waitFor();
        await p.waitForFunction(() => ['found', 'missing', 'none', 'error'].includes(document.querySelector('[data-testid="mx-drawer"] [data-testid="page-view"]')?.dataset.highlight), null, { timeout: 20000 });
        pages[step] = await view.getAttribute('data-highlight');
        assert.equal(pages[step], 'found', `the quote for ${step} is highlighted on page ${page}`);
        if (step === 'cost') { await p.waitForTimeout(1200); await at(p, 'mx-drawer').screenshot({ path: path.join(dir, '09-source-cost.png') }); }
        await at(p, 'mx-drawer-close').click();
      }
      // the assumption behind a joint between two papers is spelled out
      await at(p, 'mx-source-share').click();
      assert.match(await at(p, 'mx-assumes').innerText(), /A home battery in Hungary costs per kWh what the cost study's 100 MW systems cost in 2016/);
      await at(p, 'mx-drawer-close').click();
      await p.context().close();
      return pages;
    });
  } else {
    console.log('skip (give --papers=<folder> with the four PDFs): the real-paper shelf and page checks');
  }

  await check('The machine plays on a phone-sized screen without sideways scrolling', async () => {
    const p = await profile({ width: 390, height: 844 }, { reducedMotion: 'reduce' });
    await p.goto(origin + '/#/machine/forecast-battery');
    await at(p, 'mx-guess-forecast-3').click();
    await at(p, 'mx-guess-pays-2').click();
    await revealed(p, 'pays');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // on a phone the pipe from a station to one two rows down runs in the gutter, not behind a station
    const d = await p.getAttribute('[data-testid="mx-answer-forecast"] path.mx-pipe[data-from="cut"]', 'd');
    assert.match(d, / L /, 'the long pipe takes the gutter');
    await p.screenshot({ path: path.join(dir, '10-phone.png'), fullPage: true });
    await p.context().close();
  });

  await check('No model was asked, and there were no remote requests or browser errors', () => {
    assert.deepEqual(result.modelRequests, []);
    assert.deepEqual(result.issues, []);
  });
} catch (e) {
  result.error = e.stack ?? e.message;
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  app.closeAllConnections();
  await new Promise((resolve) => app.close(resolve));
  result.finished = new Date().toISOString();
  result.passed = result.checks.filter((r) => r.pass).length;
  await fs.writeFile(path.join(dir, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(result.passed + '/' + result.checks.length + ' machine checks');
}
