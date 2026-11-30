// AI drafting: the one place where this application asks a model for help, and only when asked.
// Three routes lead from a PDF to a drafted living paper:
//   api         the Anthropic API, with the key in this server's environment (billed to that key)
//   claude-cli  the Claude Code program on this computer, with the person's own sign-in
//   inbox       a folder on this computer: the PDF, its page texts and the drafting kit are written
//               there, and a coding agent that is already open (Claude Code, Codex, …) writes the draft
// Whatever the route, the draft is checked here (formulas, registered numbers, quotes against the
// page texts the browser sends, the guess, the pictures) and sent back for repair when it fails.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DRAFT_INSTRUCTIONS, DRAFT_SCHEMA, DEFAULT_DRAFT_MODEL, parseDraft, draftingKit } from '../public/core/draft.js';
import { checkDraft, checkSummary } from '../public/core/draft-check.js';

export const MAX_BODY_BYTES = 60 * 1024 * 1024; // a 32 MB PDF in base64, its page texts and the JSON around it
const MAX_PDF_BASE64 = 44 * 1024 * 1024;
const MAX_PAGES = 80;
const MAX_PAGE_CHARS = 20000;
const MAX_REPAIRS = 2;
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

let sdkPromise = null;
const loadSdk = () => (sdkPromise ??= import('@anthropic-ai/sdk').then((m) => m.default).catch(() => null));

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const NO_SDK = 'AI drafting needs the Anthropic SDK, which is an optional dependency. Run "npm install" in the project folder and restart the server. You can still use the drafting kit with any assistant.';
const NO_CREDENTIAL = 'The server found no valid Anthropic credential. Set ANTHROPIC_API_KEY in the environment you start the server from (or log in with "ant auth login"), then restart it. You can still use the drafting kit with any assistant.';
const CLI_SIGNED_OUT = 'Claude Code is installed, but it is not signed in. Open a terminal, run "claude", sign in, and try again.';

export const draftModel = () => process.env.LIVING_PAPER_MODEL || DEFAULT_DRAFT_MODEL;
const hasCredential = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

// ---------- the Claude Code program ----------

// The program runs with the person's own sign-in: the API settings of this server are not passed on,
// so choosing Claude Code never bills the server's API key instead.
function cliEnv() {
  const env = { ...process.env };
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL']) delete env[k];
  return env;
}

function cliCommand() {
  const bin = process.env.LIVING_PAPER_CLAUDE_BIN || 'claude';
  let lead = [];
  try { lead = JSON.parse(process.env.LIVING_PAPER_CLAUDE_ARGS || '[]'); } catch { lead = []; }
  return { bin, lead: Array.isArray(lead) ? lead.map(String) : [] };
}
let cliProbe = null;
// When the program answers that it is signed out, the card stops offering it for a while (without
// spending a request to ask again): sign in, wait two minutes or restart the server, and it is offered again.
let cliSignedOutAt = 0;
const cliSignedOut = () => Date.now() - cliSignedOutAt < 2 * 60 * 1000;
// Runs the program for a quick question (its version, whether it is signed in) without blocking the server.
// Resolves to its standard output, or null when it cannot be started, fails or takes over 15 seconds.
function askCli(args) {
  const { bin, lead } = cliCommand();
  return new Promise((resolve) => {
    let out = '';
    let child;
    try { child = spawn(bin, [...lead, ...args], { env: cliEnv(), windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { resolve(null); return; }
    const timer = setTimeout(() => { child.kill(); resolve(null); }, 15000);
    child.stdout.on('data', (d) => { if (out.length < 1e5) out += d; });
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? out : null); });
  });
}

export async function cliVersion() {
  const key = JSON.stringify(cliCommand());
  if (cliProbe && cliProbe.key === key) return cliProbe.version;
  const out = await askCli(['--version']);
  const version = out && /\d+\.\d+/.test(out) ? out.trim().split('\n')[0] : null;
  cliProbe = { key, version };
  return version;
}

// Whether the program is signed in, from 'claude auth status' (no model request). Asked again after 30 s.
let cliAuth = null;
export async function cliLoggedIn() {
  const key = JSON.stringify(cliCommand());
  if (cliAuth && cliAuth.key === key && Date.now() - cliAuth.at < 30000) return cliAuth.loggedIn;
  let loggedIn = false;
  try { loggedIn = JSON.parse(await askCli(['auth', 'status'])).loggedIn === true; } catch { loggedIn = false; }
  cliAuth = { key, at: Date.now(), loggedIn };
  return loggedIn;
}

// For tests: forget what is known about the program.
export function resetCliState() { cliAuth = null; cliProbe = null; cliSignedOutAt = 0; }

function runCli(request) {
  const { bin, lead } = cliCommand();
  const args = [...lead, '-p', '--output-format', 'json', '--tools', '', '--safe-mode', '--no-session-persistence',
    '--system-prompt', DRAFT_INSTRUCTIONS, '--json-schema', JSON.stringify(DRAFT_SCHEMA)];
  if (process.env.LIVING_PAPER_CLI_MODEL) args.push('--model', process.env.LIVING_PAPER_CLI_MODEL);
  const timeout = Number(process.env.LIVING_PAPER_CLI_TIMEOUT_MS) || 15 * 60 * 1000;
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    let done = false;
    const child = spawn(bin, args, { env: cliEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
    const timer = setTimeout(() => { if (!done) { done = true; child.kill(); reject(new HttpError(504, 'Claude Code did not finish within the time limit. Try again, or use another route.')); } }, timeout);
    child.stdout.on('data', (d) => { if (out.length < 8e6) out += d; });
    child.stderr.on('data', (d) => { if (err.length < 1e5) err += d; });
    child.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); reject(new HttpError(501, `Claude Code could not be started (${e.code ?? e.message}). Is it installed on this computer?`)); } });
    child.on('close', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      let reply;
      try { reply = JSON.parse(out); } catch {
        reject(new HttpError(502, `Claude Code stopped without an answer (exit code ${code}). ${err.trim().slice(0, 300)}`));
        return;
      }
      const text = String(reply.result ?? '');
      if (reply.is_error) {
        if (/authenticat|oauth|log ?in|sign ?in|credential/i.test(text)) { cliSignedOutAt = Date.now(); cliAuth = null; reject(new HttpError(401, CLI_SIGNED_OUT)); return; }
        reject(new HttpError(502, `Claude Code answered with an error: ${text.slice(0, 300)}`));
        return;
      }
      resolve({ draft: reply.structured_output ?? text, model: Object.keys(reply.modelUsage ?? {})[0] ?? 'Claude Code', usage: reply.usage ?? null });
    });
    child.stdin.on('error', () => { /* the program may exit before reading everything */ });
    child.stdin.end(request);
  });
}

// The text a model reads when it cannot read the PDF itself: the file name and every page, marked.
function pagesBlock(fileName, pageTexts) {
  return [`File name: ${fileName}`, `Pages: ${pageTexts.length}`, '',
    ...pageTexts.map((t, i) => `[[Page ${i + 1}]]\n${t}`)].join('\n');
}

// ---------- the Anthropic API ----------

async function callApi({ fileName, pdfBase64, pageTexts, previous, problems }) {
  const Anthropic = await loadSdk();
  if (!Anthropic) throw new HttpError(501, NO_SDK);
  let client;
  try { client = new Anthropic(); } catch { throw new HttpError(401, NO_CREDENTIAL); }
  const name = String(fileName ?? '').replace(/[^\w .()-]/g, '').slice(0, 120);
  const content = pdfBase64
    ? [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 }, cache_control: { type: 'ephemeral' } }]
    : [{ type: 'text', text: pagesBlock(name, pageTexts), cache_control: { type: 'ephemeral' } }];
  content.push({ type: 'text', text: `Draft the living paper for the attached document${name ? ` (file name: ${name})` : ''}.` });
  const messages = [{ role: 'user', content }];
  if (previous) {
    messages.push({ role: 'assistant', content: [{ type: 'text', text: JSON.stringify(previous) }] });
    messages.push({ role: 'user', content: [{ type: 'text', text: repairRequest(problems) }] });
  }
  let message;
  try {
    // Streaming, because a full draft is a long answer. If the model declines, the server-side
    // fallback lets another model continue instead of returning nothing.
    const stream = client.beta.messages.stream({
      model: draftModel(),
      max_tokens: 64000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high', format: { type: 'json_schema', schema: DRAFT_SCHEMA } },
      system: DRAFT_INSTRUCTIONS,
      messages,
    });
    message = await stream.finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new HttpError(401, NO_CREDENTIAL);
    if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, 'The model is rate limited right now. Wait a moment and try again.');
    if (e instanceof Anthropic.BadRequestError) throw new HttpError(400, `The model rejected the request: ${e.message}`);
    if (e instanceof Anthropic.APIConnectionError) throw new HttpError(502, 'The server could not reach the Anthropic API. Check the network connection.');
    if (e instanceof Anthropic.APIError) throw new HttpError(502, `The Anthropic API returned an error (${e.status ?? 'no status'}): ${e.message}`);
    if (/api[_ ]?key|auth/i.test(String(e?.message))) throw new HttpError(401, NO_CREDENTIAL);
    throw e;
  }
  if (message.stop_reason === 'refusal') {
    throw new HttpError(422, `The model declined to draft from this document${message.stop_details?.explanation ? `: ${message.stop_details.explanation}` : '.'}`);
  }
  if (message.stop_reason === 'max_tokens') throw new HttpError(502, 'The draft was cut off before it was complete. Try again, or draft from a shorter document.');
  return {
    draft: message.content.filter((b) => b.type === 'text').map((b) => b.text).join(''),
    model: message.model,
    usage: { inputTokens: message.usage?.input_tokens ?? null, outputTokens: message.usage?.output_tokens ?? null },
  };
}

const repairRequest = (problems) => [
  'The application checked your draft and found these problems:',
  ...problems.map((p) => `- ${p}`),
  '',
  'Return the complete corrected draft as one JSON object that follows the schema. Fix each problem at its source: copy quotes exactly from the page you name, correct a formula or an expected value only when the paper supports the correction, and say in notes_for_author what you changed and what is still uncertain.',
].join('\n');

// ---------- the drafting loop ----------

export async function draftStatus() {
  const sdk = !!(await loadSdk());
  const credential = hasCredential() ? 'found in the environment' : 'not found in the environment';
  const cli = await cliVersion();
  const cliReady = !!cli && !cliSignedOut() && (await cliLoggedIn());
  const engines = [
    { id: 'api', label: 'Anthropic API', available: sdk && hasCredential(), note: !sdk ? NO_SDK : hasCredential() ? `Sends the PDF to Anthropic with this server's API key. Model: ${draftModel()}.` : 'No API key is set in the environment of this server.' },
    { id: 'claude-cli', label: 'Claude Code on this computer', available: cliReady, note: cli && !cliReady ? CLI_SIGNED_OUT : cli ? `Uses Claude Code (${cli}) with your own sign-in. The page texts of the PDF are sent to Anthropic.` : 'Claude Code was not found on this computer.' },
    { id: 'inbox', label: 'A coding agent you already have open', available: true, note: 'Writes the PDF and the drafting kit to a folder on this computer for Claude Code, Codex or any agent that can read files.' },
  ];
  const forced = process.env.LIVING_PAPER_ENGINE;
  const preferred = forced && engines.some((e) => e.id === forced) ? forced : engines.find((e) => e.available && e.id !== 'inbox')?.id ?? 'inbox';
  return {
    engines, preferred, sdk, credential, model: draftModel(),
    note: !sdk ? NO_SDK
      : hasCredential() ? `Drafting sends the PDF to Anthropic and is billed to that credential. Model: ${draftModel()}.`
        : 'No API key is set in the server environment. Drafting will only work if a login profile from "ant auth login" exists.',
  };
}

function cleanPageTexts(pageTexts) {
  if (!Array.isArray(pageTexts)) return [];
  return pageTexts.slice(0, MAX_PAGES).map((t) => String(t ?? '').slice(0, MAX_PAGE_CHARS));
}

export async function createDraft({ fileName, pdfBase64, pageTexts, engine }) {
  if (engine === 'claude-cli') { cliSignedOutAt = 0; cliAuth = null; } // asked for explicitly: try again
  const texts = cleanPageTexts(pageTexts);
  // A request that names no route keeps the behaviour of the first version: the API. The program on
  // this computer is only started when the person chose it.
  const chosen = engine || process.env.LIVING_PAPER_ENGINE || 'api';
  if (chosen === 'api') {
    if (typeof pdfBase64 !== 'string' || !pdfBase64) throw new HttpError(400, 'The request carries no PDF.');
    if (pdfBase64.length > MAX_PDF_BASE64) throw new HttpError(413, 'The PDF is larger than 32 MB, the limit for one request.');
  } else if (chosen === 'claude-cli') {
    if (!texts.some((t) => t.trim())) throw new HttpError(400, 'The request carries no page text. Claude Code reads the text of the pages, and this PDF has none.');
  } else throw new HttpError(400, `There is no drafting route called "${chosen}".`);

  const name = String(fileName ?? '').replace(/[^\w .()-]/g, '').slice(0, 120);
  const ask = (previous, problems) => (chosen === 'api'
    ? callApi({ fileName: name, pdfBase64, pageTexts: texts, previous, problems })
    : runCli([pagesBlock(name, texts), '', previous ? `Your previous draft:\n${JSON.stringify(previous)}\n\n${repairRequest(problems)}` : 'Draft the living paper for this document.'].join('\n')));

  // The check needs to know that the draft is tied to a PDF (page scenes need one) and how many pages it has.
  const paperFile = { fileName: name, sha256: pdfBase64 ? createHash('sha256').update(Buffer.from(pdfBase64, 'base64')).digest('hex') : '0'.repeat(64), pages: texts.length || 9999 };
  const check = (d) => checkDraft(d, { paperFile, pageCount: texts.length, getPageText: texts.length ? (n) => texts[n - 1] ?? '' : null });
  let answer = await ask(null, null);
  let draft = readDraft(answer.draft);
  let result = await check(draft);
  let repairs = 0;
  let usage = answer.usage;
  while (!result.ok && result.fit?.mode !== 'none' && repairs < MAX_REPAIRS) {
    repairs += 1;
    try {
      answer = await ask(draft, result.problems.slice(0, 25));
    } catch (e) {
      if (e instanceof HttpError && repairs > 0) break; // keep the first draft; the author sees the problems
      throw e;
    }
    const next = readDraft(answer.draft);
    const checked = await check(next);
    if (checked.problems.length <= result.problems.length) { draft = next; result = checked; }
    usage = answer.usage ?? usage;
  }
  return {
    draft, model: answer.model, engine: chosen, usage, repairs,
    check: { ...checkSummary(result), fit: result.fit },
  };
}

function readDraft(value) {
  try {
    return parseDraft(value);
  } catch (e) {
    throw new HttpError(502, `The model answered, but not with a usable draft: ${e.message}`);
  }
}

// ---------- the inbox ----------

export const inboxFolder = () => path.resolve(process.env.LIVING_PAPER_INBOX || path.join(ROOT, 'papers', 'inbox'));
// Living versions prepared earlier and kept with the project, listed in index.json by the SHA-256 of their PDF.
export const libraryFolder = () => path.resolve(process.env.LIVING_PAPER_LIBRARY || path.join(ROOT, 'papers', 'living'));

async function prepared(sha256) {
  try {
    const index = JSON.parse(await fs.readFile(path.join(libraryFolder(), 'index.json'), 'utf8'));
    // only a plain file name inside the folder, never a path
    const entry = Array.isArray(index) ? index.find((e) => e?.sha256 === sha256 && /^[\w.-]+\.draft\.json$/.test(String(e.draft))) : null;
    if (!entry) return null;
    return { status: 'ready', base: entry.draft.replace(/\.draft\.json$/, ''), source: 'library', title: String(entry.title ?? ''), draft: parseDraft(await fs.readFile(path.join(libraryFolder(), entry.draft), 'utf8')) };
  } catch {
    return null;
  }
}
const SHA = /^[0-9a-f]{64}$/;
const slug = (name) => String(name ?? '').replace(/\.pdf$/i, '').normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 48) || 'paper';

async function findInbox(sha256) {
  const folder = inboxFolder();
  let names = [];
  try { names = await fs.readdir(folder); } catch { return null; }
  const request = names.find((n) => n.endsWith(`-${sha256.slice(0, 12)}.request.md`));
  return request ? request.slice(0, -'.request.md'.length) : null;
}

export async function inboxSend({ fileName, sha256, pdfBase64, pageTexts }) {
  if (!SHA.test(String(sha256))) throw new HttpError(400, 'The request carries no valid SHA-256 digest of the PDF.');
  if (typeof pdfBase64 !== 'string' || !pdfBase64) throw new HttpError(400, 'The request carries no PDF.');
  if (pdfBase64.length > MAX_PDF_BASE64) throw new HttpError(413, 'The PDF is larger than 32 MB.');
  const pdf = Buffer.from(pdfBase64, 'base64');
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new HttpError(400, 'This file is not a PDF.');
  const texts = cleanPageTexts(pageTexts);
  const folder = inboxFolder();
  await fs.mkdir(folder, { recursive: true });
  const base = `${slug(fileName)}-${sha256.slice(0, 12)}`;
  const rel = path.relative(ROOT, folder).replace(/\\/g, '/') || '.';
  const at = (ext) => path.join(folder, base + ext);
  await fs.writeFile(at('.pdf'), pdf);
  await fs.writeFile(at('.pages.txt'), pagesBlock(String(fileName ?? ''), texts));
  await fs.writeFile(at('.kit.md'), draftingKit({ fileName: String(fileName ?? 'the PDF'), pages: texts.length || null }));
  await fs.writeFile(at('.request.md'), [
    `# Draft a living paper for ${String(fileName ?? 'this PDF')}`,
    '',
    `1. Read the paper: \`${rel}/${base}.pdf\` (its text, page by page, is in \`${rel}/${base}.pages.txt\`; page numbers count from the first page of the file).`,
    `2. Follow the instructions and the JSON schema in \`${rel}/${base}.kit.md\`.`,
    `3. Write the draft to \`${rel}/${base}.draft.json\`: one valid JSON object and nothing else. Living Paper is waiting for that file and opens it by itself.`,
    '',
    `PDF SHA-256: ${sha256}`,
    '',
  ].join('\n'));
  return { folder: rel, base, prompt: `Draft a living paper: follow ${rel}/${base}.request.md` };
}

export async function inboxPoll(sha256) {
  if (!SHA.test(String(sha256))) throw new HttpError(400, 'Give the SHA-256 digest of the PDF.');
  const base = await findInbox(sha256);
  if (!base) return (await prepared(sha256)) ?? { status: 'none' };
  let text;
  try { text = await fs.readFile(path.join(inboxFolder(), base + '.draft.json'), 'utf8'); } catch { return { status: 'waiting', base }; }
  try {
    return { status: 'ready', base, draft: parseDraft(text) };
  } catch (e) {
    return { status: 'waiting', base, problem: `The draft file is there but cannot be read yet: ${e.message}` };
  }
}

// ---------- HTTP ----------

// A request from a page of this server only: the browser marks cross-site requests, and the custom
// header cannot be sent across origins without a preflight that this server never answers.
export function isSameOrigin(req) {
  if (req.headers['x-living-paper'] !== 'draft') return false;
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  const origin = req.headers.origin;
  if (!origin) return site === 'same-origin';
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) { reject(new HttpError(413, 'The request is too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function answer(res, work) {
  try {
    json(res, 200, await work());
  } catch (e) {
    if (e instanceof HttpError) json(res, e.status, { error: e.message });
    else if (e instanceof SyntaxError) json(res, 400, { error: 'The request body is not JSON.' });
    else { console.error(e); json(res, 500, { error: 'Drafting failed on the server. See the server log.' }); }
  }
}

// Returns true when the request was for one of these routes and has been answered.
export async function handleDraftRoute(req, res, pathname) {
  if (pathname === '/api/draft/status' && req.method === 'GET') {
    json(res, 200, await draftStatus());
    return true;
  }
  if (pathname === '/api/inbox') {
    if (req.method === 'GET') {
      const sha = new URL(req.url, 'http://localhost').searchParams.get('sha256') ?? '';
      await answer(res, () => inboxPoll(sha));
      return true;
    }
    if (req.method !== 'POST') { json(res, 405, { error: 'Use GET or POST.' }); return true; }
    if (!isSameOrigin(req)) { json(res, 403, { error: 'This route only answers the Living Paper page served by this server.' }); return true; }
    await answer(res, async () => inboxSend(JSON.parse(await readBody(req))));
    return true;
  }
  if (pathname !== '/api/draft') return false;
  if (req.method !== 'POST') { json(res, 405, { error: 'Use POST.' }); return true; }
  if (!isSameOrigin(req)) { json(res, 403, { error: 'This route only answers the Living Paper page served by this server.' }); return true; }
  await answer(res, async () => createDraft(JSON.parse(await readBody(req))));
  return true;
}
