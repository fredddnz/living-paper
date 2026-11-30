// The drafting routes on the server: the inbox for a coding agent, the Claude Code program (through a
// stand-in), the automatic check and the repair round. No model is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDraftStandIn } from './drafting-standin.mjs';
import { createDraft, draftStatus, inboxSend, inboxPoll, HttpError, resetCliState } from '../server/draft-route.mjs';
import { checkDraft } from '../public/core/draft-check.js';
import { readPdf } from './pdftext.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'e2e', 'fixtures');
const draftText = await fs.readFile(path.join(FIX, 'mini-paper.draft.json'), 'utf8');
const pdfBytes = await fs.readFile(path.join(FIX, 'mini-paper.pdf'));
const pdfBase64 = pdfBytes.toString('base64');
const sha = createHash('sha256').update(pdfBytes).digest('hex');
const pdf = await readPdf(path.join(FIX, 'mini-paper.pdf'));
const inbox = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-engines-'));
const draftFile = path.join(inbox, 'answer.json');
await fs.writeFile(draftFile, draftText);

const saved = { ...process.env };
Object.assign(process.env, { LIVING_PAPER_INBOX: inbox, STANDIN_DRAFT: draftFile });
const cli = (mode) => Object.assign(process.env, {
  LIVING_PAPER_CLAUDE_BIN: process.execPath,
  LIVING_PAPER_CLAUDE_ARGS: JSON.stringify([path.join(ROOT, 'tests', 'claude-cli-standin.mjs')]),
  STANDIN_MODE: mode,
});
test.after(async () => {
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
  await fs.rm(inbox, { recursive: true, force: true });
});

test('the check passes the fixture draft against its PDF and names every problem it finds', async () => {
  const paperFile = { fileName: 'mini-paper.pdf', sha256: sha, pages: 2 };
  const good = await checkDraft(JSON.parse(draftText), { paperFile, pageCount: 2, getPageText: (n) => pdf.pages[n - 1] });
  assert.equal(good.ok, true, good.problems.join(' | '));
  assert.equal(good.quotes.found, good.quotes.total);
  assert.equal(good.baseline.status, 'consistent');

  const bad = JSON.parse(draftText);
  bad.baseline_expected = bad.baseline_expected.map((e) => ({ ...e, value: '2.5' }));
  bad.claims[0].quote_page = 2;
  bad.sources[0].excerpt = 'A sentence that this note never printed anywhere at all.';
  bad.guess_options = bad.guess_options.map((g) => ({ ...g, when: 'S > 0' }));
  const r = await checkDraft(bad, { paperFile, pageCount: 2, getPageText: (n) => pdf.pages[n - 1] });
  assert.equal(r.ok, false);
  const text = r.problems.join('\n');
  assert.match(text, /The baseline expects S = 2\.5 but the formula gives 2\.909/);
  assert.match(text, /claims\.0\.quote was not found on page 2; it is on page 1/);
  assert.match(text, /sources\.0\.excerpt is not in the text of the PDF/);
  assert.match(text, /3 guess options are true; exactly one must be/);

  const broken = JSON.parse(draftText);
  broken.outputs[0].expr = 'S = 1';
  const e = await checkDraft(broken, { paperFile });
  assert.equal(e.ok, false);
  assert.match(e.problems[0], /^outputs\.0\.expr: /);
  assert.equal(e.baseline.status, 'not-run');
});

test('a version 2 draft brings its pictures, named values, scene views and fit into the work', async () => {
  const d = JSON.parse(await fs.readFile(path.join(ROOT, 'papers', 'living', 'kapoor-2023-nz-price-forecasting.draft.json'), 'utf8'));
  const r = await checkDraft(d, { paperFile: { fileName: 'x.pdf', sha256: '1'.repeat(64), pages: 13 } });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.spec.visuals.map((v) => v.kind), ['race', 'bars', 'steps']);
  assert.equal(r.spec.parameters[0].choices.length, 6);
  assert.equal(r.spec.tour.scenes.find((s) => s.kind === 'sweep').view, 'V2');
  assert.deepEqual(r.fit, { mode: 'data', reason: d.fit.reason });
  // a version 1 draft still converts: no pictures, no names, every view automatic
  const v1 = await checkDraft(JSON.parse(draftText), { paperFile: { fileName: 'x.pdf', sha256: sha, pages: 2 } });
  assert.ok(!('visuals' in v1.spec));
  assert.ok(v1.spec.tour.scenes.filter((s) => s.view).every((s) => s.view === 'auto'));
});

test('inbox: the PDF, its page texts, the kit and the request are written, and a draft file is picked up', async () => {
  assert.deepEqual(await inboxPoll(sha), { status: 'none' });
  const sent = await inboxSend({ fileName: 'Mini paper (v2).pdf', sha256: sha, pdfBase64, pageTexts: pdf.pages });
  assert.equal(sent.base, 'mini-paper-v2-' + sha.slice(0, 12));
  assert.match(sent.prompt, new RegExp(`^Draft a living paper: follow .+/${sent.base}\\.request\\.md$`));
  const files = (await fs.readdir(inbox)).filter((f) => f.startsWith(sent.base)).sort();
  assert.deepEqual(files, ['.kit.md', '.pages.txt', '.pdf', '.request.md'].map((x) => sent.base + x).sort());
  assert.deepEqual(await fs.readFile(path.join(inbox, sent.base + '.pdf')), pdfBytes);
  const request = await fs.readFile(path.join(inbox, sent.base + '.request.md'), 'utf8');
  assert.match(request, new RegExp(`${sent.base}\\.draft\\.json`));
  assert.match(await fs.readFile(path.join(inbox, sent.base + '.pages.txt'), 'utf8'), /\[\[Page 1\]\][\s\S]*\[\[Page 2\]\]/);
  assert.equal((await inboxPoll(sha)).status, 'waiting');
  await fs.writeFile(path.join(inbox, sent.base + '.draft.json'), '{ "title": "half a draft');
  const half = await inboxPoll(sha);
  assert.equal(half.status, 'waiting');
  assert.match(half.problem, /cannot be read yet/);
  await fs.writeFile(path.join(inbox, sent.base + '.draft.json'), draftText);
  const ready = await inboxPoll(sha);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.draft.title, JSON.parse(draftText).title);
});

test('inbox: bad digests, files that are not PDFs and names that try to escape the folder are refused', async () => {
  await assert.rejects(inboxPoll('../../etc'), (e) => e instanceof HttpError && e.status === 400);
  await assert.rejects(inboxSend({ fileName: 'x.pdf', sha256: 'abc', pdfBase64 }), (e) => e.status === 400);
  await assert.rejects(inboxSend({ fileName: 'x.pdf', sha256: sha, pdfBase64: Buffer.from('hello').toString('base64') }), /not a PDF/);
  const sent = await inboxSend({ fileName: '../../../outside/evil.pdf', sha256: sha, pdfBase64, pageTexts: [] });
  assert.ok(!sent.base.includes('/') && !sent.base.includes('\\') && !sent.base.includes('..'));
  await fs.access(path.join(inbox, sent.base + '.pdf'));
});

test('Claude Code route: structured output and text answers are both read; the paper never goes on the command line', async () => {
  const log = path.join(inbox, 'cli.log');
  process.env.STANDIN_LOG = log;
  cli('structured');
  const a = await createDraft({ fileName: 'mini-paper.pdf', pageTexts: pdf.pages, engine: 'claude-cli' });
  assert.equal(a.engine, 'claude-cli');
  assert.equal(a.model, 'claude-standin');
  assert.equal(a.repairs, 0);
  assert.equal(a.check.quotes.found, a.check.quotes.total);
  cli('text');
  const b = await createDraft({ fileName: 'mini-paper.pdf', pageTexts: pdf.pages, engine: 'claude-cli' });
  assert.equal(b.draft.title, JSON.parse(draftText).title);
  const calls = (await fs.readFile(log, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  for (const c of calls) {
    assert.ok(c.args.includes('-p') && c.args.includes('--json-schema') && c.args.includes('--safe-mode'));
    assert.equal(c.args[c.args.indexOf('--tools') + 1], '');
    assert.ok(!c.args.join(' ').includes('Amdahl') && !c.args.join(' ').includes('[[Page'), 'the paper is sent on standard input only');
    assert.match(c.input, /\[\[Page 1\]\]/);
  }
  delete process.env.STANDIN_LOG;
});

test('Claude Code route: signed out, crashed, missing and without page text each give one clear message', async () => {
  cli('auth');
  await assert.rejects(createDraft({ fileName: 'x.pdf', pageTexts: pdf.pages, engine: 'claude-cli' }), (e) => e.status === 401 && /not signed in\. Open a terminal, run "claude"/.test(e.message));
  cli('crash');
  await assert.rejects(createDraft({ fileName: 'x.pdf', pageTexts: pdf.pages, engine: 'claude-cli' }), (e) => e.status === 502 && /stopped without an answer \(exit code 3\)/.test(e.message));
  cli('slow');
  process.env.LIVING_PAPER_CLI_TIMEOUT_MS = '800';
  await assert.rejects(createDraft({ fileName: 'x.pdf', pageTexts: pdf.pages, engine: 'claude-cli' }), (e) => e.status === 504);
  delete process.env.LIVING_PAPER_CLI_TIMEOUT_MS;
  await assert.rejects(createDraft({ fileName: 'x.pdf', pageTexts: [''], engine: 'claude-cli' }), /no page text/);
  process.env.LIVING_PAPER_CLAUDE_BIN = path.join(inbox, 'no-such-program');
  delete process.env.LIVING_PAPER_CLAUDE_ARGS;
  await assert.rejects(createDraft({ fileName: 'x.pdf', pageTexts: pdf.pages, engine: 'claude-cli' }), (e) => e.status === 501);
  cli('loggedout');
  resetCliState();
  const out = (await draftStatus()).engines.find((x) => x.id === 'claude-cli');
  assert.equal(out.available, false, 'a program that is not signed in is not offered');
  assert.match(out.note, /not signed in/);
  cli('structured');
  resetCliState();
  assert.equal((await draftStatus()).engines.find((x) => x.id === 'claude-cli').available, true);
  process.env.LIVING_PAPER_CLAUDE_BIN = path.join(inbox, 'no-such-program');
  delete process.env.LIVING_PAPER_CLAUDE_ARGS;
  const st = await draftStatus();
  assert.deepEqual(st.engines.map((e) => e.id), ['api', 'claude-cli', 'inbox']);
  assert.equal(st.engines.find((e) => e.id === 'claude-cli').available, false);
  assert.equal(st.engines.find((e) => e.id === 'inbox').available, true);
  await assert.rejects(createDraft({ fileName: 'x.pdf', pageTexts: pdf.pages, engine: 'telepathy' }), /no drafting route called/);
});

test('API route: a draft that fails the check is sent back once with its problems, and the repaired one is kept', async () => {
  const wrong = JSON.parse(draftText);
  wrong.baseline_expected = wrong.baseline_expected.map((e) => ({ ...e, value: '2.5' }));
  const answers = [JSON.stringify(wrong), draftText];
  const calls = [];
  const mock = createDraftStandIn(() => ({ text: answers.shift() ?? draftText, stop: 'end_turn' }), (c) => calls.push(c));
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  Object.assign(process.env, { ANTHROPIC_API_KEY: 'test-key-for-the-local-mock', ANTHROPIC_BASE_URL: `http://127.0.0.1:${mock.address().port}` });
  try {
    const r = await createDraft({ fileName: 'mini-paper.pdf', pdfBase64, pageTexts: pdf.pages, engine: 'api' });
    assert.equal(calls.length, 2);
    assert.equal(r.repairs, 1);
    assert.equal(r.check.baseline, 'consistent');
    assert.deepEqual(r.check.problems, []);
    const second = calls[1].body.messages;
    assert.deepEqual(second.map((m) => m.role), ['user', 'assistant', 'user']);
    assert.match(second[2].content[0].text, /The baseline expects S = 2\.5 but the formula gives 2\.909/);
    assert.deepEqual(second[0].content[0].cache_control, { type: 'ephemeral' }, 'the PDF is cached for the repair round');
  } finally {
    mock.close();
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_BASE_URL;
  }
});
