// The AI drafting route, exercised against a local stand-in for the Anthropic API.
// No real credential is used and nothing leaves this machine: the SDK is pointed at a mock server.
// What this proves: the request the server sends (model, PDF document block, structured output,
// fallback) and how each kind of answer is handled. It does not prove a live call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftStandIn } from './drafting-standin.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.mjs';
import { createDraft, draftStatus, isSameOrigin, HttpError } from '../server/draft-route.mjs';
import { DRAFT_SCHEMA } from '../public/core/draft.js';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'e2e', 'fixtures');
const draftText = await fs.readFile(path.join(FIX, 'mini-paper.draft.json'), 'utf8');
const pdfBase64 = (await fs.readFile(path.join(FIX, 'mini-paper.pdf'))).toString('base64');

// ---------- a stand-in for POST /v1/messages that streams one answer ----------
const calls = [];
let nextAnswer = { text: draftText, stop: 'end_turn' };
const mock = createDraftStandIn(() => nextAnswer, (entry) => calls.push(entry));
await new Promise((r) => mock.listen(0, '127.0.0.1', r));

const saved = { key: process.env.ANTHROPIC_API_KEY, base: process.env.ANTHROPIC_BASE_URL, model: process.env.LIVING_PAPER_MODEL, bin: process.env.LIVING_PAPER_CLAUDE_BIN };
process.env.ANTHROPIC_API_KEY = 'test-key-for-the-local-mock';
// The real Claude Code program must never start in a unit test (it would inherit these settings).
process.env.LIVING_PAPER_CLAUDE_BIN = 'no-such-program-for-unit-tests';
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${mock.address().port}`;
delete process.env.LIVING_PAPER_MODEL;

const app = createServer();
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${app.address().port}`;

test.after(() => {
  mock.close();
  app.close();
  for (const [k, v] of [['ANTHROPIC_API_KEY', saved.key], ['ANTHROPIC_BASE_URL', saved.base], ['LIVING_PAPER_MODEL', saved.model], ['LIVING_PAPER_CLAUDE_BIN', saved.bin]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test('the request sent to the model: default model, the PDF itself, structured output, fallback', async () => {
  nextAnswer = { text: draftText, stop: 'end_turn' };
  calls.length = 0;
  const result = await createDraft({ fileName: 'mini-paper.pdf', pdfBase64 });
  assert.equal(result.draft.title, JSON.parse(draftText).title);
  assert.equal(result.model, 'claude-opus-5-5');
  assert.deepEqual(result.usage, { inputTokens: 4321, outputTokens: 987 });

  assert.equal(calls.length, 1);
  const { url, headers, body } = calls[0];
  assert.match(url, /^\/v1\/messages/);
  assert.equal(headers.authorization, 'Bearer test-key-for-the-local-mock', 'the credential comes from the server environment');
  assert.equal(headers['anthropic-version'], '2026-10-21');
  assert.match(String(headers['anthropic-beta']), /server-side-fallback-2026-07-01/);
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(body.stream, true);
  assert.equal(body.max_tokens, 64000);
  assert.equal(body.fallbacks, 'default');
  assert.deepEqual(body.thinking, { type: 'adaptive' });
  assert.equal(body.output_config.effort, 'high');
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.deepEqual(body.output_config.format.schema, DRAFT_SCHEMA);
  assert.match(body.system, /You are drafting a "living paper"/);
  const [doc, ask] = body.messages[0].content;
  assert.deepEqual([doc.type, doc.source.type, doc.source.media_type], ['document', 'base64', 'application/pdf']);
  assert.equal(doc.source.data, pdfBase64, 'the whole PDF is sent, untruncated, before the text');
  assert.equal(ask.type, 'text');
  assert.match(ask.text, /mini-paper\.pdf/);
  assert.ok(!('temperature' in body) && !('budget_tokens' in (body.thinking ?? {})));
});

test('the model can be changed with LIVING_PAPER_MODEL', async () => {
  process.env.LIVING_PAPER_MODEL = 'claude-fable-5-2';
  calls.length = 0;
  nextAnswer = { text: draftText, stop: 'end_turn' };
  await createDraft({ fileName: 'x.pdf', pdfBase64 });
  assert.equal(calls[0].body.model, 'claude-fable-5-2');
  delete process.env.LIVING_PAPER_MODEL;
});

test('answers that are not a usable draft are reported, not passed on', async () => {
  const fails = async (answer, status, pattern) => {
    nextAnswer = answer;
    await assert.rejects(() => createDraft({ fileName: 'x.pdf', pdfBase64 }), (e) => {
      assert.ok(e instanceof HttpError, `expected HttpError, got ${e}`);
      assert.equal(e.status, status);
      assert.match(e.message, pattern);
      return true;
    });
  };
  await fails({ text: '', stop: 'refusal' }, 422, /declined to draft/);
  await fails({ text: draftText.slice(0, 400), stop: 'max_tokens' }, 502, /cut off/);
  await fails({ text: 'I could not find a formula in this paper.', stop: 'end_turn' }, 502, /not with a usable draft/);
  await fails({ status: 401 }, 401, /no valid Anthropic credential/);
  await assert.rejects(() => createDraft({ fileName: 'x.pdf', pdfBase64: '' }), (e) => e.status === 400);
});

test('only a page served by this server may call the route', async () => {
  const req = (headers) => ({ headers: { host: 'localhost:4173', ...headers } });
  assert.equal(isSameOrigin(req({ 'x-living-paper': 'draft', origin: 'http://localhost:4173', 'sec-fetch-site': 'same-origin' })), true);
  assert.equal(isSameOrigin(req({ 'x-living-paper': 'draft', origin: 'http://localhost:4173' })), true);
  assert.equal(isSameOrigin(req({ origin: 'http://localhost:4173', 'sec-fetch-site': 'same-origin' })), false, 'the marker header is required');
  assert.equal(isSameOrigin(req({ 'x-living-paper': 'draft', origin: 'https://evil.example' })), false);
  assert.equal(isSameOrigin(req({ 'x-living-paper': 'draft', origin: 'http://localhost:4173', 'sec-fetch-site': 'cross-site' })), false);
  assert.equal(isSameOrigin(req({ 'x-living-paper': 'draft' })), false, 'a bare request with no origin is refused');
});

test('over HTTP: status, refusal of foreign callers, and a full draft round trip', async () => {
  const status = await (await fetch(`${BASE}/api/draft/status`)).json();
  assert.equal(status.sdk, true);
  assert.equal(status.model, 'claude-opus-5-5');
  assert.equal(status.credential, 'found in the environment');

  const post = (headers, body) => fetch(`${BASE}/api/draft`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const origin = BASE;
  assert.equal((await post({}, { pdfBase64 })).status, 403);
  assert.equal((await post({ 'x-living-paper': 'draft', origin: 'https://evil.example' }, { pdfBase64 })).status, 403);
  assert.equal((await fetch(`${BASE}/api/draft`)).status, 405);
  assert.equal((await fetch(`${BASE}/api/unknown`)).status, 404);
  assert.equal((await post({ 'x-living-paper': 'draft', origin }, {})).status, 400);

  nextAnswer = { text: draftText, stop: 'end_turn' };
  const ok = await post({ 'x-living-paper': 'draft', origin }, { fileName: 'mini-paper.pdf', pdfBase64 });
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.draft.tour.length, 8);
  assert.equal(data.model, 'claude-opus-5-5');

  nextAnswer = { text: '', stop: 'refusal' };
  const refused = await post({ 'x-living-paper': 'draft', origin }, { fileName: 'mini-paper.pdf', pdfBase64 });
  assert.equal(refused.status, 422);
  assert.match((await refused.json()).error, /declined/);

  // static files are still served, and still only by GET
  assert.equal((await fetch(`${BASE}/`)).status, 200);
  assert.equal((await fetch(`${BASE}/index.html`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${BASE}/vendor/pdfjs/pdf.min.mjs`)).status, 200);
});

test('status says plainly when no key is in the environment', async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  const s = await draftStatus();
  assert.equal(s.credential, 'not found in the environment');
  assert.match(s.note, /No API key is set/);
  process.env.ANTHROPIC_API_KEY = key;
});
