// The paper-to-experiment relay through the public UI. Only the freely redistributable two-page
// fixture is sent to the local API stand-in. The chapter is read in the browser.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from '../server.mjs';
import { createDraftStandIn } from '../tests/drafting-standin.mjs';
import { readPackage } from '../public/core/pkg.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixtures = path.join(root, 'e2e', 'fixtures');
const pdf = path.join(fixtures, 'mini-paper.pdf');
const chapter = path.join(root, 'papers', 'local', 'networks-book-ch08.pdf');
const channel = process.argv.includes('--channel=msedge') ? 'msedge' : 'chrome';
const dir = path.join(root, 'acceptance', 'paper-' + channel);
const draftText = await fs.readFile(path.join(fixtures, 'mini-paper.draft.json'), 'utf8');
const source = JSON.parse(draftText);
const bytes = await fs.readFile(pdf);
const calls = [];
const issues = [];
const requests = [];
const results = { channel, started: new Date().toISOString(), provider: 'Local SSE stand-in with a fixed test draft', checks: [], issues };
let browser;
let base;
let issued;
let versionId;

const listen = async (server) => {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
};
const mock = createDraftStandIn(() => ({ text: draftText, stop: 'end_turn' }), (r) => calls.push(r));
const app = createServer();
const tid = (id) => '[data-testid="' + id + '"]';
const at = (page, id) => page.getByTestId(id);
const click = (page, id) => at(page, id).click();
const attr = (page, id, name) => at(page, id).getAttribute(name);
const hasAttr = (page, id, k, v) => page.locator(tid(id) + '[' + k + '="' + v + '"]').first().waitFor({ state: 'attached' });
const field = (page, name) => page.locator('[data-field="' + name + '"]');
const visible = (p, id) => at(p, id).waitFor({ state: 'visible' });
const noVoice = async (p) => { const box = at(p, 'tour-voice'); if (await box.isEnabled()) await box.uncheck(); };
const tour = (p) => at(p, 'tour');
const dot = (p, index) => tour(p).getByTestId('tour-dot-' + index).click();
const pageView = (p, parent, n, state) => at(p, parent).locator(tid('page-view') + '[data-page="' + n + '"][data-highlight="' + state + '"]');
const raw = async (p, id) => Number(await attr(p, id, 'data-raw'));
const closeTo = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= 1e-10, a + ' differs from ' + b);
async function check(name, fn) {
  const item = { name, pass: false };
  results.checks.push(item);
  const actual = await fn();
  item.pass = true;
  if (actual !== undefined) item.observed = actual;
  console.log('PASS ' + name);
}
async function profile(label, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, locale: 'en-US', acceptDownloads: true });
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!['http:', 'https:'].includes(url.protocol)) return route.continue();
    if (url.origin !== base) {
      issues.push(label + ' external request ' + url.origin);
      return route.abort();
    }
    requests.push({ label, method: request.method(), path: url.pathname });
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => issues.push(label + ' ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') issues.push(label + ' ' + m.text()); });
  await page.goto(base);
  await visible(page, 'shelf-empty');
  return page;
}
async function drop(page, id, data, name) {
  const transfer = await page.evaluateHandle(({ text, name }) => {
    const dt = new DataTransfer();
    const content = Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
    dt.items.add(new File([content], name, { type: 'application/pdf' }));
    return dt;
  }, { text: data.toString('base64'), name });
  try { await at(page, id).dispatchEvent('drop', { dataTransfer: transfer }); }
  finally { await transfer.dispose(); }
}
async function screenshot(page, id, filename) {
  await page.waitForFunction(() => !document.querySelector('.toast'));
  await at(page, id).screenshot({ path: path.join(dir, filename) });
}
async function assertPassageInFrame(view) {
  await view.and(view.page().locator('[data-camera="focused"]')).waitFor();
  const fits = await view.evaluate((el) => {
    const bounds = el.getBoundingClientRect();
    const marks = [...el.querySelectorAll('.pv-mark')].map((mark) => mark.getBoundingClientRect());
    return marks.length > 0 && marks.every((r) => r.width > 0 && r.height > 0 &&
      r.left >= bounds.left - 1 && r.right <= bounds.right + 1 &&
      r.top >= bounds.top - 1 && r.bottom <= bounds.bottom + 1);
  });
  assert.ok(fits, 'Every highlighted line fits inside the focused page view');
}
async function playPaused(p) {
  await click(p, 'tour-start');
  await noVoice(p);
  await click(p, 'tour-play');
  await hasAttr(p, 'tour', 'data-state', 'paused');
}
async function authorFlow() {
  const p = await profile('author');
  await check('Library refuses a non-PDF and stays usable', async () => {
    await drop(p, 'home-pdf-drop', Buffer.from('This is text.'), 'wrong.pdf');
    await p.getByText('This file is not a PDF.', { exact: true }).waitFor();
    assert.equal(await at(p, 'shelf-empty').count(), 1);
  });
  await check('Dropping a two-page PDF opens its interactive story before the optional author studio', async () => {
    await drop(p, 'home-pdf-drop', bytes, 'mini-paper.pdf');
    await visible(p, 'paper-story');
    assert.equal(await at(p, 'publish-version').count(), 0);
    assert.equal(await at(p, 'story-scene-equation').count(), 1);
    await click(p, 'story-author');
    await visible(p, 'studio-paper-facts');
    assert.match(await at(p, 'studio-paper-facts').innerText(), /2 pages/);
    await playPaused(p);
    await pageView(p, 'tour', 1, 'found').waitFor();
    assert.equal(await tour(p).getByRole('button', { name: /^Scene \d+,/ }).count(), 2);
    await dot(p, 1);
    await pageView(p, 'tour', 2, 'found').waitFor();
    assert.ok(await pageView(p, 'tour', 2, 'found').locator('canvas').evaluate((c) => c.width > 0 && c.height > 0));
    assert.equal(calls.length, 0);
    assert.equal(requests.filter((r) => r.method === 'POST').length, 0);
  });
  await check('PDF and local reading survive a reload', async () => {
    await p.reload();
    await visible(p, 'tour-start');
    assert.match(await at(p, 'studio-paper-facts').innerText(), /open in this browser/);
  });
  await check('Drafting kit can be downloaded without using the model', async () => {
    const [file] = await Promise.all([p.waitForEvent('download'), click(p, 'draft-kit')]);
    assert.match(file.suggestedFilename(), /drafting-kit\.md$/);
    assert.match(await fs.readFile(await file.path(), 'utf8'), /mini-paper.pdf/);
    assert.equal(calls.length, 0);
  });
  await check('Draft import flags a wrong page and an invented sentence', async () => {
    const wrong = structuredClone(source);
    wrong.sources[0].excerpt_page = 2;
    wrong.claims[0].quote = 'This invented speedup claim never appeared in this note.';
    await at(p, 'draft-file').setInputFiles({ name: 'edited-draft.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(wrong)) });
    await hasAttr(p, 'quote-check', 'data-missing', 1);
    assert.equal(await attr(p, 'quote-check', 'data-moved'), '1');
    const row = p.locator('[data-path="sources.0.excerpt"]');
    assert.equal(await row.getAttribute('data-status'), 'moved');
    await row.getByTestId('use-page').click();
    await hasAttr(p, 'quote-check', 'data-moved', 0);
    assert.equal(await field(p, 'sources.0.excerptPage').inputValue(), '1');
    assert.equal(await attr(p, 'quote-check', 'data-missing'), '1');
    await screenshot(p, 'quote-check', 'quote-review.png');
  });
  await check('Editing a quote invalidates its previous result and a new check finds the corrected text', async () => {
    await field(p, 'claims.0.quote').fill(source.claims[0].quote);
    assert.equal(await at(p, 'quote-check').count(), 0);
    await click(p, 'check-quotes');
    await hasAttr(p, 'quote-check', 'data-missing', 0);
    assert.equal(await attr(p, 'quote-check', 'data-total'), await attr(p, 'quote-check', 'data-found'));
  });
  await check('Explicit draft request passes the fixture PDF through the real server and SDK to the local stand-in', async () => {
    await click(p, 'draft-ai');
    await p.getByText(/Click again to go ahead/).waitFor();
    assert.equal(calls.length, 0);
    await click(p, 'draft-ai');
    await p.locator(tid('ai-note')).filter({ hasText: 'fixture-model' }).waitFor();
    await hasAttr(p, 'quote-check', 'data-missing', 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.messages[0].content[0].source.data, bytes.toString('base64'));
    assert.equal(await field(p, 'outputs.0.expr').inputValue(), source.outputs[0].expr);
    assert.equal(await at(p, 'preview').getByTestId('tour-start').count(), 1);
    return { pages: 2, found: Number(await attr(p, 'quote-check', 'data-found')), model: 'fixture-model (local stand-in)' };
  });
  await check('Baseline and checkpoints run before the author publishes a tour', async () => {
    await click(p, 'run-baseline');
    await hasAttr(p, 'baseline-check', 'data-status', 'consistent');
    await at(p, 'author-name').fill('Mira');
    await click(p, 'publish-version');
    await visible(p, 'version-id');
    versionId = (await at(p, 'version-id').innerText()).trim();
    assert.match(versionId, /^lpv-[a-f0-9]{16}$/);
    return versionId;
  });
  await check('The published tour plays, pauses and highlights the page-1 passage on the PDF canvas', async () => {
    await playPaused(p);
    assert.equal(await tour(p).getByRole('button', { name: /^Scene \d+,/ }).count(), 8);
    await dot(p, 1);
    const v = pageView(p, 'tour', 1, 'found');
    await v.waitFor();
    await assertPassageInFrame(v);
    await screenshot(p, 'tour', 'guided-passage.png');
  });
  await check('Guess scene waits for input and compares the guess with a live result', async () => {
    await dot(p, 2);
    assert.equal(await at(p, 'tour-guess-feedback').count(), 0);
    await click(p, 'tour-guess-0');
    assert.match(await at(p, 'tour-guess-feedback').innerText(), /about three times faster/);
    await click(p, 'tour-continue');
    await hasAttr(p, 'tour', 'data-scene', 3);
    closeTo(await raw(p, 'tour-out-S'), 32 / 11);
    return 32 / 11;
  });
  await check('Interrupting the sweep transfers the actual frame’s inputs and unrounded output to the experiment', async () => {
    await dot(p, 4);
    await p.waitForFunction(() => {
      const value = Number(document.querySelector('[data-testid="tour-out-S"]')?.dataset.raw);
      return value > 3.15 && value < 3.75;
    });
    await click(p, 'tour-play');
    await hasAttr(p, 'tour', 'data-state', 'paused');
    const conditions = await at(p, 'tour-conditions').innerText();
    const count = Number(/p = (\d+)/.exec(conditions)?.[1]);
    assert.ok(count > 8 && count < 64, conditions);
    const frame = await raw(p, 'tour-out-S');
    closeTo(frame, 1 / (0.25 + 0.75 / count));
    await click(p, 'tour-take');
    await visible(p, 'input-p');
    assert.equal(await at(p, 'input-p').inputValue(), String(count));
    await hasAttr(p, 'out-S', 'data-raw', frame);
    await p.reload();
    await visible(p, 'input-p');
    assert.equal(await at(p, 'input-p').inputValue(), String(count));
    return { p: count, s: 0.25, speedup: frame };
  });
  await check('The reader can independently change inputs, recompute and return to the cited page', async () => {
    await at(p, 'input-p').fill('4');
    await at(p, 'input-p').press('Enter');
    await hasAttr(p, 'out-S', 'data-raw', 16 / 7);
    await click(p, 'show-page-C1');
    await pageView(p, 'paper-viewer', 1, 'found').waitFor();
    await click(p, 'viewer-next');
    await pageView(p, 'paper-viewer', 2, 'none').waitFor();
    assert.ok(await at(p, 'viewer-next').isDisabled());
    return 16 / 7;
  });
  await check('The exported work contains the signed scenes, paper digest and quote-check receipt', async () => {
    const [download] = await Promise.all([p.waitForEvent('download'), click(p, 'export')]);
    issued = path.join(dir, 'fixture-work.lpaper.json');
    await download.saveAs(issued);
    const content = await fs.readFile(issued, 'utf8');
    const examined = await readPackage(content);
    assert.equal(examined.ok, true);
    assert.equal(examined.head.id, versionId);
    const spec = examined.head.body.spec;
    assert.equal(spec.paper.draftOrigin, 'fixture-model');
    assert.equal(spec.tour.scenes.length, 8);
    assert.equal(spec.paper.quoteCheck.found, spec.paper.quoteCheck.total);
    assert.ok(!content.includes('%PDF-') && !content.includes(bytes.toString('base64').slice(0, 80)));
    return { scenes: 8, quotes: spec.paper.quoteCheck, sha256: spec.paper.sha256 };
  });
  await p.context().close();
}

async function readerFlow() {
  const p = await profile('recipient', { width: 412, height: 865 });
  await check('A clean recipient imports only the work and can play its scene captions', async () => {
    await at(p, 'import-file').setInputFiles(issued);
    await click(p, 'open-imported');
    await hasAttr(p, 'paper-bar', 'data-state', 'none');
    assert.equal((await at(p, 'version-id').innerText()).trim(), versionId);
    await playPaused(p);
    await dot(p, 6);
    await visible(p, 'tour-page-fallback');
    assert.equal(await tour(p).locator('canvas').count(), 0);
  });
  await check('A PDF with the same filename and visible text but a different digest cannot substantiate the cited page', async () => {
    await at(p, 'paper-file').setInputFiles({ name: 'mini-paper.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([bytes, Buffer.from('\n% alternate bytes\n')]) });
    await hasAttr(p, 'paper-bar', 'data-state', 'different');
    await visible(p, 'tour-page-fallback');
    assert.equal(await tour(p).locator('.pv-mark').count(), 0);
  });
  await check('Binding the matching PDF restores page 2, its highlight and the correct edition after reload', async () => {
    await at(p, 'paper-file').setInputFiles(pdf);
    await hasAttr(p, 'paper-bar', 'data-state', 'same');
    const v = pageView(p, 'tour', 2, 'found');
    await v.waitFor();
    await assertPassageInFrame(v);
    await screenshot(p, 'tour', 'recipient-phone-width.png');
    await p.reload();
    await hasAttr(p, 'paper-bar', 'data-state', 'same');
  });
  await check('The independent recipient reproduces the baseline, checkpoints and earlier runs', async () => {
    await click(p, 'identity');
    await at(p, 'ask-input').fill('Lee');
    await click(p, 'ask-ok');
    await click(p, 'verify');
    await hasAttr(p, 'verify-panel', 'data-status', 'consistent');
    const row = at(p, 'verify-panel').locator('tr[data-target-id="baseline"][data-output="S"]');
    closeTo(Number(await row.locator('.mine').textContent()), 32 / 11);
    return { recorded: Number(await row.locator('.rec').textContent()), computed: Number(await row.locator('.mine').textContent()) };
  });
  await check('Dropping a PDF again opens its previously imported work in this library', async () => {
    await click(p, 'nav-home');
    await drop(p, 'home-pdf-drop', bytes, 'renamed-note.pdf');
    await visible(p, 'version-id');
    assert.equal((await at(p, 'version-id').innerText()).trim(), versionId);
    await hasAttr(p, 'paper-bar', 'data-state', 'same');
  });
  await p.context().close();
}

async function chapterFlow() {
  const p = await profile('chapter');
  await check('The released traffic sample opens without a PDF and computes its nine-scene guide', async () => {
    await click(p, 'sample-open-0');
    await playPaused(p);
    assert.equal(await tour(p).getByRole('button', { name: /^Scene \d+,/ }).count(), 9);
    await dot(p, 3);
    assert.equal(await raw(p, 'tour-out-T_old'), 65);
    assert.equal(await raw(p, 'tour-out-T_new'), 80);
  });
  if (await fs.access(chapter).then(() => true, () => false)) {
    await check('Dropping the original textbook PDF opens the issued experiment and locates both printed captions', async () => {
      await click(p, 'nav-home');
      await at(p, 'home-pdf-file').setInputFiles(chapter);
      await hasAttr(p, 'paper-bar', 'data-state', 'same');
      await playPaused(p);
      for (const [i, page, printed] of [[1, 2, 230], [4, 4, 232]]) {
        await dot(p, i);
        await pageView(p, 'tour', page, 'found').waitFor();
        assert.ok((await at(p, 'tour-stage').innerText()).includes('p. ' + printed));
      }
      assert.equal(calls.length, 1);
      return { pdfPages: [2, 4], printedPages: [230, 232], draftedWithModel: false };
    });
  } else results.chapterOriginal = 'Skipped. The separately held textbook PDF is absent.';
  await p.context().close();
}

async function imageOnlyFlow() {
  const p = await profile('image-only');
  await check('An image-only PDF opens a magnifying lens on the actual page pixels', async () => {
    const maker = await p.context().newPage();
    await maker.setContent('<style>@page{size:320px 320px;margin:0}body{margin:0}canvas{display:block}</style><canvas width="320" height="320"></canvas>');
    await maker.locator('canvas').evaluate((canvas) => {
      const g = canvas.getContext('2d');
      g.fillStyle = '#1464c8';
      g.fillRect(0, 0, 320, 320);
    });
    const scan = await maker.pdf({ preferCSSPageSize: true, printBackground: true });
    await maker.close();
    await drop(p, 'home-pdf-drop', scan, 'image-only.pdf');
    const page = at(p, 'story-lens');
    await page.waitFor();
    await page.locator('canvas[data-rendered="true"]').waitFor();
    const rgb = await page.locator('canvas').first().evaluate((c) =>
      [...c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data].slice(0, 3));
    assert.ok(rgb[0] < 50 && rgb[1] >= 80 && rgb[1] < 130 && rgb[2] > 175, 'The embedded blue raster is drawn');
    assert.equal(await page.locator('.pv-mark').count(), 0);
    assert.ok(await at(p, 'lens-zoom').isVisible());
    await at(p, 'lens-play').click();
    await p.waitForFunction(() => document.querySelector('[data-testid="story-lens"] canvas').style.transformOrigin === '50% 50%');
    assert.equal(await at(p, 'lens-play').getAttribute('aria-pressed'), 'true');
    await p.getByRole('button', { name: 'Bottom', exact: true }).click();
    assert.equal(await at(p, 'lens-play').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('canvas').evaluate((c) => c.style.transformOrigin), '50% 100%');
    return { centerPixelRGB: rgb };
  });
  await p.context().close();
}

try {
  await fs.mkdir(dir, { recursive: true });
  // These test credentials apply only to this process and its loopback stand-in.
  process.env.ANTHROPIC_BASE_URL = await listen(mock);
  process.env.ANTHROPIC_API_KEY = 'fixture-credential';
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  process.env.LIVING_PAPER_MODEL = 'fixture-model';
  base = await listen(app);
  browser = await chromium.launch({ channel, headless: true });
  results.browser = browser.version();
  await authorFlow();
  await readerFlow();
  await imageOnlyFlow();
  await chapterFlow();
  await check('No browser errors or external requests in any role', () => assert.deepEqual(issues, []));
} catch (e) {
  results.error = e.message;
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const server of [app, mock]) {
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
  results.finished = new Date().toISOString();
  results.passed = results.checks.filter((item) => item.pass).length;
  await fs.writeFile(path.join(dir, 'results.json'), JSON.stringify(results, null, 2) + '\n');
  console.log(results.passed + '/' + results.checks.length + ' paper checks. ' + issues.length + ' browser issues.');
}
