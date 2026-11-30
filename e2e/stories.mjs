// Exercise the reader with new PDF bytes and new results on each run. No model, remote asset or
// table of known PDF hashes participates. The published teaching note is also checked through the UI.
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from '../server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const channel = process.argv.includes('--channel=msedge') ? 'msedge' : 'chrome';
const dir = path.join(root, 'acceptance', 'stories-' + channel);
const app = createServer();
await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + app.address().port;
const result = { channel, started: new Date().toISOString(), checks: [], issues: [], draftRequests: 0 };
let browser;
const at = (p, id) => p.getByTestId(id);
const click = (p, id) => at(p, id).click();
const gotoScene = (p, kind) => click(p, 'story-scene-' + kind);
async function check(name, run) {
  const row = { name, pass: false }; result.checks.push(row);
  const actual = await run();
  if (actual !== undefined) row.actual = actual;
  row.pass = true; console.log('PASS ' + name);
}
async function profile(mobile = false) {
  const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 850 }, reducedMotion: mobile ? 'reduce' : 'no-preference' });
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (['http:', 'https:'].includes(u.protocol) && u.origin !== origin) { result.issues.push('External request to ' + u.origin); return route.abort(); }
    if (u.pathname === '/api/draft' && route.request().method() === 'POST') { result.draftRequests++; return route.abort(); }
    return route.continue();
  });
  const p = await context.newPage();
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => result.issues.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') result.issues.push(m.text()); });
  await p.goto(origin);
  return p;
}
async function pdf(p, title, pages) {
  const maker = await p.context().newPage();
  try {
    await maker.setContent('<!doctype html><meta charset="utf-8"><title>' + title + '</title><style>@page{size:A5;margin:14mm}body{font:13pt Georgia,serif}section+section{break-before:page}th,td{padding:3px 16px}h1{font-size:20pt}</style>' +
      pages.map((s) => '<section>' + s + '</section>').join(''));
    return await maker.pdf({ preferCSSPageSize: true, printBackground: true });
  } finally { await maker.close(); }
}
async function upload(p, bytes) {
  await p.goto(origin);
  await at(p, 'home-pdf-file').setInputFiles({ name: 'untitled.pdf', mimeType: 'application/pdf', buffer: bytes });
  await at(p, 'paper-story').waitFor();
  assert.match(new URL(p.url()).hash, /^#\/paper\/[a-f0-9]{64}$/);
}
async function range(p, id, index) {
  await at(p, id).focus();
  await p.keyboard.press('Home');
  for (let i = 0; i < index; i++) await p.keyboard.press('ArrowRight');
}
async function waitSource(p, page) {
  await click(p, 'story-source');
  await at(p, 'story-dialog').locator('[data-page="' + page + '"][data-highlight="found"] .pv-mark').first().waitFor();
  await click(p, 'source-close');
}

try {
  await fs.mkdir(dir, { recursive: true });
  browser = await chromium.launch({ channel });
  result.browser = browser.version();
  const p = await profile();
  await check('The library opens a real sample PDF directly into its automatically assembled story', async () => {
    await click(p, 'play-example-paper'); await at(p, 'paper-story').waitFor();
    assert.equal(await p.getByRole('heading', { level: 1 }).innerText(), 'How high will the ball bounce?');
    for (const k of ['sequence','comparison','equation','table','explore']) assert.equal(await at(p,'story-scene-' + k).count(), 1);
    assert.equal(await at(p, 'publish-version').count(), 0);
  });
  await check('The method can be paused and each animated step resolves to its printed sentence', async () => {
    await gotoScene(p, 'sequence');
    await click(p, 'method-step-1');
    assert.match(await at(p, 'method-passage').innerText(), /multiply the height by the retained fraction of 0.64/i);
    await waitSource(p, 1);
  });
  await check('Predicting the rebound reveals both reported heights and the source page', async () => {
    await gotoScene(p, 'comparison');
    assert.doesNotMatch(await at(p,'story-stage').innerText(), /rises from|64 cm/i);
    await click(p, 'story-guess-2');
    assert.match(await at(p, 'story-feedback').innerText(), /You called it/);
    assert.deepEqual(await p.locator('.story-endpoints strong').allTextContents(), ['16 cm','64 cm']);
    await at(p,'story-travel-dot').evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    await at(p,'paper-story').screenshot({ path: path.join(dir, 'predict-the-change.png') });
    await waitSource(p, 2);
  });
  await check('The row control selects complete table rows', async () => {
    await gotoScene(p, 'table'); await range(p, 'story-row', 3);
    assert.equal(await at(p, 'story-observation').innerText(), '64');
    assert.match(await p.locator('.story-conditions').innerText(), /100/);
  });
  await check('The moving curve uses real printed inputs, stops, and preserves live numeric values', async () => {
    await gotoScene(p, 'equation'); await range(p, 'story-input-h', 1);
    assert.equal(await at(p, 'story-output').getAttribute('data-value'), '32');
    assert.equal(await at(p, 'story-input-h').getAttribute('aria-label'), 'Release height h');
    await click(p, 'story-animate');
    await p.waitForFunction(() => document.querySelector('[data-testid=story-output]').dataset.value === '16');
    await click(p, 'story-animate'); await range(p, 'story-input-h', 2);
    assert.equal(await at(p, 'story-output').getAttribute('data-value'), '48');
    await at(p, 'paper-story').screenshot({ path: path.join(dir, 'equation.png') });
    await waitSource(p, 1);
  });
  const release = path.join(dir, 'bounce-experiment.lpaper.json');
  await check('An automatic equation draft publishes and exports through the normal studio', async () => {
    await click(p, 'story-model-draft');
    await p.locator('[data-field="sources.0.authors"]').fill('Living Paper teaching note');
    await click(p, 'run-baseline');
    await p.locator('[data-testid="baseline-check"][data-status="consistent"]').waitFor();
    await at(p, 'author-name').fill('Sam');
    await click(p, 'publish-version'); await at(p, 'version-id').waitFor();
    const [file] = await Promise.all([p.waitForEvent('download'), click(p,'export')]);
    await file.saveAs(release);
    return await at(p, 'version-id').innerText();
  });
  const recipient = await profile(true);
  await check('A fresh reader independently recomputes the exported experiment', async () => {
    await at(recipient, 'import-file').setInputFiles(release); await click(recipient, 'open-imported');
    await click(recipient, 'verify'); await at(recipient, 'ask-input').fill('Kit'); await click(recipient, 'ask-ok');
    await recipient.locator('[data-testid="verify-panel"][data-status="consistent"]').waitFor();
    const row = at(recipient,'verify-panel').locator('tr[data-target-id="baseline"][data-output="H"]');
    assert.equal(Number(await row.locator('.mine').textContent()), 16);
  });

  const a = randomInt(2, 9), b = randomInt(2, 11);
  const equation = 'E = ' + a + ' × z + ' + b;
  const measurements = [2, 4, 6].map((z) => '<tr><td>' + z + '</td><td>' + (a * z + b + (z === 6 ? 3 : 0)) + '.00</td></tr>').join('');
  const numericPDF = await pdf(p, 'Solute flow in a porous sample', [
    '<h1>Solute flow in a porous sample</h1><h2>Abstract</h2><p>We investigate solute flow through a variable channel.</p><h2>Methods</h2><p>' + equation + '</p>',
    '<h2>Results</h2><p>Table 1. Test observations.</p><table><tr><th>Input z</th><th>Efflux E</th></tr>' + measurements + '</table>',
  ]);
  await check('A newly printed, unregistered PDF uses its own coefficients and flags a discordant observation', async () => {
    await upload(p, numericPDF); await gotoScene(p, 'equation'); await range(p,'story-input-z',2);
    const calc = Number(await at(p, 'story-output').getAttribute('data-value'));
    assert.equal(calc, 6 * a + b); assert.match(await at(p, 'story-printed').innerText(), new RegExp(String(calc + 3)));
    await click(p, 'story-model-draft'); await p.locator('[data-field="sources.0.authors"]').fill('Fixture lab');
    await click(p,'run-baseline'); await p.locator('[data-testid="baseline-check"][data-status="mismatch"]').waitFor();
    assert.ok(await at(p,'publish-version').isDisabled());
    return { equation, input: 6, computed: calc, printed: calc + 3 };
  });

  const finding = 'Librarians described stewardship as the foundation of the reading community.';
  const qualitative = await pdf(recipient, 'Reading together in public libraries', [
    '<h1>Reading together in public libraries</h1><h2>Abstract</h2><p>We study how librarians exchange knowledge about book repair.</p>',
    '<h2>Methods</h2><p>We interviewed librarians about weekly reading circles.</p>',
    '<h2>Findings</h2><p>' + finding + '</p>',
  ]);
  await check('A qualitative PDF with the same filename produces a different, source-grounded game on a narrow screen', async () => {
    await upload(recipient, qualitative); await gotoScene(recipient, 'recall');
    assert.equal(await at(recipient, 'story-scene-equation').count(), 0);
    const stage = at(recipient, 'story-stage');
    await stage.getByRole('button', { name: 'Librarians', exact: true }).click();
    assert.equal(await stage.getAttribute('data-correct'), 'true');
    assert.equal(await stage.locator('blockquote').innerText(), finding);
    await waitSource(recipient, 3);
    await at(recipient, 'paper-story').screenshot({ path: path.join(dir, 'word-hunt-mobile.png') });
    assert.ok(await recipient.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
  await check('Scrubbing a term map changes the counted passage and the exact original page', async () => {
    await gotoScene(recipient, 'explore');
    await at(recipient, 'story-term').selectOption({ label: 'librarians' }); await range(recipient,'story-term-page',2);
    assert.match(await at(recipient, 'story-count').innerText(), /Page 3 · 1 mention/);
    await waitSource(recipient, 3);
    await recipient.reload(); await at(recipient,'paper-story').waitFor();
    assert.equal(await at(recipient, 'paper-story').getAttribute('data-state'), 'paused');
  });
  await check('A Chinese source is readable in the English interface', async () => {
    const chinese = await pdf(p, '潮间带海草调查', ['<h1>潮间带海草调查</h1><h2>摘要</h2><p>研究人员在潮间带记录不同月份海草床的分布情况。</p>',
      '<h2>结果</h2><p>调查发现海草覆盖率随季节变化，夏季样方中出现海草的次数较多。</p>']);
    await upload(p, chinese); await gotoScene(p,'explore');
    assert.match(await at(p, 'story-stage').innerText(), /[\u3400-\u9fff]/);
  });
  await check('A new cooling paper animates the two signed measurements in the direction printed', async () => {
    const cooling = await pdf(p, 'Heat transfer in a sleeve', ['<h1>Heat transfer in a sleeve</h1><h2>Results</h2><p>Cooling changed the temperature from −2.5 °C to −7.5 °C.</p>']);
    await upload(p, cooling); await gotoScene(p, 'comparison'); await click(p, 'story-guess-0');
    assert.deepEqual(await p.locator('.story-endpoints strong').allTextContents(), ['-2.5 °C','-7.5 °C']);
    const dot = at(p, 'story-travel-dot');
    const positions = await dot.evaluate(async (el) => {
      const animation = el.getAnimations()[0];
      animation.pause(); animation.currentTime = 0;
      const from = el.getBoundingClientRect().x;
      animation.finish(); await animation.finished;
      return [from, el.getBoundingClientRect().x];
    });
    assert.ok(positions[1] < positions[0], 'The marker travels left for a decrease below zero');
    await waitSource(p, 1);
  });
  const chapter = path.join(root, 'papers/local/networks-book-ch08.pdf');
  if (await fs.access(chapter).then(() => true, () => false)) {
    await check('The real 19-page chapter also plays through the general reader with an unregistered edition fingerprint', async () => {
      const copy = Buffer.concat([await fs.readFile(chapter), Buffer.from('\n% independent reading copy\n')]);
      await upload(p, copy); await gotoScene(p, 'explore');
      await at(p, 'story-term').selectOption({ label: 'equilibrium' });
      assert.match(await at(p, 'story-count').innerText(), /[1-9]\d* mentions?/);
      await click(p, 'story-source');
      await at(p,'story-dialog').locator('[data-highlight="found"] .pv-mark').first().waitFor();
      await click(p,'source-close');
    });
  }
  await check('No remote requests, AI draft calls or browser errors', () => {
    assert.deepEqual(result.issues, []); assert.equal(result.draftRequests, 0);
  });
} catch (e) {
  result.error = e.message; console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); app.closeAllConnections();
  await new Promise((resolve) => app.close(resolve));
  result.finished = new Date().toISOString();
  result.passed = result.checks.filter((r) => r.pass).length;
  await fs.writeFile(path.join(dir,'results.json'), JSON.stringify(result,null,2) + '\n');
  console.log(result.passed + '/' + result.checks.length + ' story checks');
}
