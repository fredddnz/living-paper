// Browser acceptance for "bring any paper to life": a PDF dropped on the library becomes an instant
// read, then a living version through each drafting route, then a show the reader plays and takes over.
//
// No model is called. The routes are exercised like this:
//   inbox       the real route: the test plays the coding agent and writes the draft file into the inbox
//   claude-cli  a stand-in program (tests/claude-cli-standin.mjs) in place of the Claude Code program
//   file        a draft file chosen in the card
// Real papers: give a folder with --papers=<dir>. Every PDF there that has a draft in papers/living/
// (matched by its SHA-256) is run through the inbox route. Without it, the redistributable fixture runs.
//
// Usage: node e2e/enliven.mjs [--channel=msedge] [--papers=<folder>]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const channel = process.argv.includes('--channel=msedge') ? 'msedge' : 'chrome';
const papersDir = process.argv.find((a) => a.startsWith('--papers='))?.slice('--papers='.length) ?? process.env.LIVING_PAPER_DEMO_PAPERS ?? '';
const dir = path.join(root, 'acceptance', 'enliven-' + channel);
const inbox = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-inbox-'));
const standinLog = path.join(inbox, 'standin.log');
const fixturePdf = path.join(root, 'e2e/fixtures/mini-paper.pdf');
const fixtureDraft = path.join(root, 'e2e/fixtures/mini-paper.draft.json');

// The server reads these when a request arrives, so they are set before it starts.
// An empty library, so every paper goes through the route under test (the kept drafts get a check of their own).
const emptyLibrary = path.join(inbox, 'empty-library');
Object.assign(process.env, { LIVING_PAPER_INBOX: inbox, LIVING_PAPER_LIBRARY: emptyLibrary, LIVING_PAPER_CLAUDE_BIN: path.join(inbox, 'no-such-program') });
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.LIVING_PAPER_ENGINE;
const { createServer } = await import('../server.mjs');
const app = createServer();
await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + app.address().port;
const useCli = (mode, draft = fixtureDraft) => Object.assign(process.env, {
  LIVING_PAPER_CLAUDE_BIN: process.execPath, LIVING_PAPER_CLAUDE_ARGS: JSON.stringify([path.join(root, 'tests/claude-cli-standin.mjs')]),
  STANDIN_MODE: mode, STANDIN_DRAFT: draft, STANDIN_LOG: standinLog,
});
const noCli = () => { process.env.LIVING_PAPER_CLAUDE_BIN = path.join(inbox, 'no-such-program'); delete process.env.LIVING_PAPER_CLAUDE_ARGS; };

const result = { channel, started: new Date().toISOString(), checks: [], issues: [], papers: [] };
let browser;
const at = (p, id) => p.getByTestId(id);
const sha = (b) => createHash('sha256').update(b).digest('hex');
async function check(name, run) {
  const row = { name, pass: false };
  result.checks.push(row);
  const actual = await run();
  if (actual !== undefined) row.actual = actual;
  row.pass = true;
  console.log('PASS ' + name);
}
async function profile(viewport = { width: 1280, height: 900 }, opts = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true, ...opts });
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (['http:', 'https:'].includes(u.protocol) && u.origin !== origin) { result.issues.push('External request to ' + u.origin); return route.abort(); }
    return route.continue();
  });
  const p = await context.newPage();
  p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => result.issues.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of 40[01]|status of 50[12]/.test(m.text())) result.issues.push(m.text()); });
  await p.goto(origin);
  return p;
}
async function openPdf(p, bytes, name) {
  await p.goto(origin + '/#/');
  await at(p, 'home-pdf-file').setInputFiles({ name, mimeType: 'application/pdf', buffer: bytes });
  await at(p, 'paper-story').waitFor();
  await at(p, 'enliven').waitFor();
  await p.waitForFunction(() => document.querySelector('[data-testid="enliven"]')?.dataset.state !== 'checking');
  return p.getAttribute('[data-testid="enliven"]', 'data-state');
}
const inboxFiles = async () => (await fs.readdir(inbox)).filter((f) => !f.endsWith('.log') && f !== 'empty-library').sort();

// Plays the show far enough to prove each part: the guess, a picture, a sweep, the hand-over to the lab.
async function playShow(p, label, shots) {
  const tour = at(p, 'tour');
  await at(p, 'tour-start').click();
  if (await at(p, 'tour-voice').isEnabled()) await at(p, 'tour-voice').uncheck();
  await at(p, 'tour-play').click();
  assert.equal(await tour.getAttribute('data-state'), 'paused');
  const scenes = await p.$$eval('[data-testid^="tour-dot-"]', (els) => els.length);
  const spec = await p.evaluate(async () => {
    const id = location.hash.split('/').pop();
    const store = await import('/store.js');
    const { finalizeSpec } = await import('/core/model.js');
    const d = await store.get('drafts', id);
    return finalizeSpec(d.spec).spec;
  });
  const kinds = spec.tour.scenes.map((s) => s.kind);
  // the caption holds the whole narration from the first frame
  await at(p, 'tour-dot-0').click();
  assert.equal((await at(p, 'tour-caption').innerText()).replace(/\s+/g, ' ').trim(), spec.tour.scenes[0].narration);
  if (shots) await at(p, 'tour').screenshot({ path: path.join(dir, label + '-title.png') });
  // the guess: the right answer gets confetti
  const ask = kinds.indexOf('ask');
  if (ask >= 0) {
    await at(p, 'tour-dot-' + ask).click();
    const right = await p.evaluate(async ({ spec, ask }) => {
      const { execute, evalPredicate } = await import('/core/model.js');
      const { inputsBefore } = await import('/core/tour.js');
      const base = Object.fromEntries(spec.parameters.map((x) => [x.name, x.baseline]));
      const run = execute(spec, inputsBefore(spec.tour, ask, base));
      return spec.challenge.guessOptions.findIndex((o) => evalPredicate(spec, o.when, run));
    }, { spec, ask });
    await at(p, 'tour-guess-' + right).click();
    await p.waitForFunction(() => document.querySelector('[data-testid="tour-stage"]')?.dataset.fx === 'burst');
    assert.match(await at(p, 'tour-guess-feedback').innerText(), /You called it/);
    if (shots) { await p.waitForTimeout(500); await at(p, 'tour').screenshot({ path: path.join(dir, label + '-guess.png') }); }
  }
  // a picture scene shows the picture it names, with the numbers of that run
  const pictureScene = spec.tour.scenes.findIndex((s) => s.kind === 'set' && /^V\d+$/.test(s.view ?? '') && spec.visuals.find((v) => v.id === s.view)?.kind !== 'steps');
  if (pictureScene >= 0) {
    const view = spec.tour.scenes[pictureScene].view;
    await at(p, 'tour-dot-' + pictureScene).click();
    const fig = at(p, 'tour-stage').getByTestId('visual-' + view);
    await fig.waitFor();
    assert.equal(await fig.getAttribute('data-ok'), 'true');
    await p.waitForFunction((v) => document.querySelector(`[data-testid="tour-stage"] [data-testid="visual-${v}"]`)?.dataset.state === 'settled', view, { timeout: 8000 });
    if (shots) await at(p, 'tour').screenshot({ path: path.join(dir, label + '-picture.png') });
  }
  // a sweep moves its picture through the values and ends at its last value
  const sweep = kinds.indexOf('sweep');
  let swept = null;
  if (sweep >= 0) {
    const sc = spec.tour.scenes[sweep];
    await at(p, 'tour-play').click(); // resume, so the sweep runs
    await at(p, 'tour-dot-' + sweep).click();
    const seen = new Set();
    const t0 = Date.now();
    while (Date.now() - t0 < (sc.seconds + 1) * 1000) {
      const text = await at(p, 'tour-conditions').innerText().catch(() => '');
      seen.add(text);
      if (text.includes(`${sc.param} = ${sc.to}`)) break;
      await p.waitForTimeout(120);
    }
    assert.ok(seen.size >= 3, `the sweep shows several values (${[...seen].join(' | ')})`);
    swept = seen.size;
    await at(p, 'tour-play').click(); // pause
    if (shots) await at(p, 'tour').screenshot({ path: path.join(dir, label + '-sweep.png') });
  }
  // taking the controls hands the conditions to the lab
  await at(p, 'tour-dot-' + (scenes - 1)).click();
  await at(p, 'tour-take').click();
  const lab = at(p, 'lab');
  await lab.waitFor();
  const param = spec.parameters[0];
  const slider = at(p, 'lab-slider-' + param.name);
  const before = await at(p, 'lab-out-' + spec.outputs.find((o) => o.primary !== false).name).getAttribute('data-raw');
  await slider.focus();
  await p.keyboard.press('Home');
  const after = await at(p, 'lab-out-' + spec.outputs.find((o) => o.primary !== false).name).getAttribute('data-raw');
  assert.notEqual(before, after, 'moving a slider recomputes at once');
  assert.equal(Number(await slider.inputValue()), param.min);
  // the number on screen ends on the new value, even right after an animated change
  const out = 'lab-out-' + spec.outputs.find((o) => o.primary !== false).name;
  await p.waitForFunction((id) => { const v = document.querySelector('[data-testid="' + id + '"] .lab-number-value'); return v && v.dataset.shown === v.dataset.value && Number(v.dataset.value) === Number(v.closest('[data-raw]').dataset.raw); }, out, { timeout: 3000 });
  if (shots) { await p.waitForTimeout(900); await lab.screenshot({ path: path.join(dir, label + '-lab.png') }); }
  return { scenes, swept, guessed: ask >= 0 };
}

try {
  await fs.mkdir(dir, { recursive: true });
  browser = await chromium.launch({ channel });
  result.browser = browser.version();
  const fixture = await fs.readFile(fixturePdf);

  await check('With no model connected, the card offers the coding-agent inbox and a chat assistant', async () => {
    const p = await profile();
    assert.equal(await openPdf(p, fixture, 'mini-paper.pdf'), 'manual');
    await at(p, 'enliven-inbox').waitFor();
    await p.getByText('Use any chat assistant instead').click();
    const [kit] = await Promise.all([p.waitForEvent('download'), at(p, 'enliven-kit').click()]);
    assert.match(await fs.readFile(await kit.path(), 'utf8'), /mini-paper\.pdf/);
    await at(p, 'enliven').screenshot({ path: path.join(dir, 'card-manual.png') });
    await p.context().close();
  });

  await check('Inbox route: the PDF, its pages and the kit reach the folder, the agent’s draft opens the show by itself', async () => {
    const p = await profile();
    await openPdf(p, fixture, 'mini-paper.pdf');
    await at(p, 'enliven-inbox').click();
    const prompt = await at(p, 'enliven-prompt').innerText();
    assert.match(prompt, /^Draft a living paper: follow .+\.request\.md$/);
    const files = await inboxFiles();
    const base = files.find((f) => f.endsWith('.request.md')).replace('.request.md', '');
    assert.deepEqual(files, ['.kit.md', '.pages.txt', '.pdf', '.request.md'].map((x) => base + x).sort());
    assert.deepEqual(await fs.readFile(path.join(inbox, base + '.pdf')), fixture);
    assert.match(await fs.readFile(path.join(inbox, base + '.pages.txt'), 'utf8'), /\[\[Page 2\]\]/);
    await at(p, 'enliven').screenshot({ path: path.join(dir, 'card-waiting.png') });
    // the test plays the coding agent
    await fs.copyFile(fixtureDraft, path.join(inbox, base + '.draft.json'));
    await p.waitForURL(/#\/preview\/draft-live-[a-f0-9]{64}$/, { timeout: 15000 });
    await at(p, 'preview-check').waitFor();
    assert.equal(await at(p, 'preview-check').getAttribute('data-baseline'), 'consistent');
    assert.equal(await at(p, 'preview-check').getAttribute('data-quotes-found'), await at(p, 'preview-check').getAttribute('data-quotes-total'));
    const record = await p.evaluate(async () => (await import('/store.js')).get('drafts', location.hash.split('/').pop()));
    assert.equal(record.meta.ai.engine, 'inbox');
    assert.equal(record.meta.ai.origin, 'your coding agent');
    assert.equal(record.spec.paper.sha256, sha(fixture));
    for (const f of await inboxFiles()) await fs.rm(path.join(inbox, f));
    await p.context().close();
    return { base, quotes: record.meta.ai.check.quotes };
  });

  await check('Claude Code route: the program on this computer drafts from the page texts, and the show opens', async () => {
    useCli('structured');
    const p = await profile();
    assert.equal(await openPdf(p, fixture, 'mini-paper.pdf'), 'offer');
    await at(p, 'enliven').screenshot({ path: path.join(dir, 'card-offer.png') });
    await at(p, 'enliven-go').click();
    await p.waitForURL(/#\/preview\/draft-live-/, { timeout: 30000 });
    await at(p, 'tour-start').waitFor();
    const calls = (await fs.readFile(standinLog, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
    const call = calls.at(-1);
    assert.ok(call.args.includes('--json-schema') && call.args.includes('--tools') && call.args.includes('--safe-mode'));
    assert.match(call.input, /\[\[Page 1\]\]/);
    assert.ok(!call.args.some((a) => a.includes('Page 1')), 'the paper is never on the command line');
    const record = await p.evaluate(async () => (await import('/store.js')).get('drafts', location.hash.split('/').pop()));
    assert.equal(record.meta.ai.engine, 'claude-cli');
    await p.context().close();
    return { calls: calls.length, requestChars: call.length };
  });

  await check('A signed-out Claude Code gets one clear sentence and the other routes', async () => {
    useCli('auth');
    const p = await profile();
    await p.goto(origin + '/#/');
    await p.evaluate(async (id) => (await import('/store.js')).del('drafts', id), 'draft-live-' + sha(fixture));
    await openPdf(p, fixture, 'mini-paper.pdf');
    await at(p, 'enliven-go').click();
    await p.waitForFunction(() => document.querySelector('[data-testid="enliven"]')?.dataset.state === 'failed');
    assert.match(await at(p, 'enliven').innerText(), /not signed in\. Open a terminal, run "claude", sign in/);
    await at(p, 'enliven-inbox').waitFor();
    await at(p, 'enliven').screenshot({ path: path.join(dir, 'card-signed-out.png') });
    await p.context().close();
  });

  await check('A paper with nothing to animate is told so kindly, and nothing is stored', async () => {
    noCli();
    const p = await profile();
    await openPdf(p, fixture, 'mini-paper.pdf');
    const none = { ...JSON.parse(await fs.readFile(fixtureDraft, 'utf8')), fit: { mode: 'none', reason: 'This essay argues a point without numbers a reader could change.' } };
    await p.getByText('Use any chat assistant instead').click();
    await at(p, 'enliven-file').setInputFiles({ name: 'answer.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(none)) });
    await p.waitForFunction(() => document.querySelector('[data-testid="enliven"]')?.dataset.state === 'nofit');
    assert.match(await at(p, 'enliven').innerText(), /without numbers a reader could change/);
    assert.equal(await p.evaluate(async (id) => !!(await (await import('/store.js')).get('drafts', id)), 'draft-live-' + sha(fixture)), false);
    await p.context().close();
  });

  // Real papers: the inbox route with drafts written by a coding agent (papers/living/*.draft.json).
  const drafts = new Map();
  for (const f of (await fs.readdir(path.join(root, 'papers/living')).catch(() => [])).filter((x) => x.endsWith('.draft.json'))) drafts.set(f, JSON.parse(await fs.readFile(path.join(root, 'papers/living', f), 'utf8')));
  const pdfs = papersDir ? (await fs.readdir(papersDir).catch(() => [])).filter((f) => /\.pdf$/i.test(f)) : [];
  const bySha = new Map();
  for (const f of pdfs) {
    const bytes = await fs.readFile(path.join(papersDir, f));
    bySha.set(sha(bytes), { file: f, bytes });
  }
  const index = JSON.parse(await fs.readFile(path.join(root, 'papers/living/index.json'), 'utf8').catch(() => '[]'));
  for (const entry of index) {
    const paper = bySha.get(entry.sha256);
    if (!paper) { console.log('skip (PDF not given): ' + entry.draft); continue; }
    const label = entry.draft.replace('.draft.json', '');
    await check(`Real paper, inbox route, played and taken over: ${paper.file}`, async () => {
      const p = await profile();
      await openPdf(p, paper.bytes, paper.file);
      await at(p, 'paper-story').screenshot({ path: path.join(dir, label + '-instant.png') });
      await at(p, 'enliven-inbox').click();
      await at(p, 'enliven-prompt').waitFor();
      const base = (await inboxFiles()).find((f) => f.endsWith('.request.md')).replace('.request.md', '');
      await fs.writeFile(path.join(inbox, base + '.draft.json'), JSON.stringify(drafts.get(entry.draft)));
      await p.waitForURL(/#\/preview\/draft-live-/, { timeout: 20000 });
      const strip = at(p, 'preview-check');
      await strip.waitFor();
      const quotes = [await strip.getAttribute('data-quotes-found'), await strip.getAttribute('data-quotes-total')];
      assert.equal(quotes[0], quotes[1], 'every quote is on the page it names');
      assert.equal(await strip.getAttribute('data-baseline'), 'consistent');
      await p.screenshot({ path: path.join(dir, label + '-poster.png') });
      const played = await playShow(p, label, true);
      for (const f of await inboxFiles()) await fs.rm(path.join(inbox, f));
      await p.context().close();
      const row = { file: paper.file, quotes: quotes.join(' of '), ...played };
      result.papers.push(row);
      return row;
    });
  }

  const keptPaper = index.map((e) => ({ e, paper: bySha.get(e.sha256) })).find((x) => x.paper);
  if (keptPaper) {
    await check('A paper whose living version is kept with the project offers it at once', async () => {
      process.env.LIVING_PAPER_LIBRARY = path.join(root, 'papers', 'living');
      const p = await profile();
      assert.equal(await openPdf(p, keptPaper.paper.bytes, keptPaper.paper.file), 'prepared');
      await at(p, 'enliven').screenshot({ path: path.join(dir, 'card-prepared.png') });
      await at(p, 'enliven-use').click();
      await p.waitForURL(/#\/preview\/draft-live-/, { timeout: 20000 });
      await at(p, 'tour-start').waitFor();
      const strip = at(p, 'preview-check');
      assert.equal(await strip.getAttribute('data-quotes-found'), await strip.getAttribute('data-quotes-total'));
      process.env.LIVING_PAPER_LIBRARY = emptyLibrary;
      await p.context().close();
      return keptPaper.paper.file;
    });
  }

  await check('The fixture show plays on a phone-sized screen without sideways scrolling', async () => {
    const p = await profile({ width: 390, height: 844 }, { reducedMotion: 'reduce' });
    await p.goto(origin + '/#/');
    await p.evaluate(async ([id, text, digest]) => {
      const store = await import('/store.js');
      const { draftToSpec } = await import('/core/draft.js');
      const spec = draftToSpec(JSON.parse(text), { fileName: 'mini-paper.pdf', sha256: digest, pages: 2 }).spec;
      await store.put('drafts', { id, spec, parentVersionId: null, meta: { from: 'paper' }, updatedAt: new Date().toISOString() });
    }, ['draft-phone', await fs.readFile(fixtureDraft, 'utf8'), sha(fixture)]);
    await p.goto(origin + '/#/preview/draft-phone');
    await at(p, 'tour-start').click();
    await at(p, 'tour-play').click();
    await at(p, 'tour-dot-3').click();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.screenshot({ path: path.join(dir, 'phone.png'), fullPage: true });
    await p.context().close();
  });

  await check('No remote requests or browser errors', () => { assert.deepEqual(result.issues, []); });
} catch (e) {
  result.error = e.stack ?? e.message;
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  app.closeAllConnections();
  await new Promise((resolve) => app.close(resolve));
  await fs.rm(inbox, { recursive: true, force: true });
  result.finished = new Date().toISOString();
  result.passed = result.checks.filter((r) => r.pass).length;
  await fs.writeFile(path.join(dir, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(result.passed + '/' + result.checks.length + ' enliven checks');
}
