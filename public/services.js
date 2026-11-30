// Actions shared by the screens: bylines, saving records, import, export, independent re-runs.
import * as store from './store.js';
import { readPackage, buildPackage, fileNameFor, verifyVersion, lineageOf } from './core/pkg.js';
import { makeRun, makeVerification } from './core/records.js';
import { isFootballRecord, publicText } from './core/football-records.js';
import { askText } from './ui/dom.js';
import { staticSite, findPublishedDraft } from './hosting.js';

const STORE_OF = { version: 'versions', run: 'runs', finding: 'findings', verification: 'verifications' };

export const now = () => new Date().toISOString();

export async function getName() {
  return (await store.get('settings', 'identity'))?.name ?? '';
}
export async function setName(name) {
  await store.put('settings', { id: 'identity', name: String(name).trim() });
  document.dispatchEvent(new CustomEvent('identity-changed'));
}
// Actions that leave a byline (publishing, verifying) need a display name first.
export async function ensureName(reason = 'This action leaves your byline') {
  const current = await getName();
  if (current) return current;
  const name = await askText({
    title: 'Choose a display name first',
    label: 'Display name',
    hint: `${reason}. A display name is self-declared; this program does not verify identity. It is stored with each record, so changing it later does not rewrite bylines that were already published.`,
  });
  if (name) await setName(name);
  return name;
}

// A record that already exists is never overwritten: published content is read-only.
export async function saveRecord(rec, local) {
  const storeName = STORE_OF[rec.type];
  const existing = await store.get(storeName, rec.id);
  if (existing) return existing;
  const value = { type: rec.type, id: rec.id, digest: rec.digest, body: rec.body, local };
  await store.put(storeName, value);
  return value;
}

export async function versionsMap() {
  return new Map((await store.all('versions')).map((v) => [v.id, v]));
}
export async function lineage(versionId) {
  return lineageOf(await versionsMap(), versionId);
}
export async function childrenOf(versionId) {
  return (await store.all('versions')).filter((v) => v.body.parentId === versionId);
}
export async function recordsFor(versionIds) {
  const ids = new Set(versionIds);
  const pick = async (name) => (await store.all(name)).filter((r) => ids.has(r.body.versionId));
  const [runs, findings, verifications] = await Promise.all([pick('runs'), pick('findings'), pick('verifications')]);
  return { runs, findings, verifications };
}

export async function importPackageText(text, fileName) {
  const report = await readPackage(text);
  const at = now();
  const log = {
    id: `imp-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    at, fileName,
    status: report.status, title: report.title, problems: report.problems ?? [],
    head: report.ok ? report.head.id : null,
    counts: report.counts ?? null,
    lineage: report.ok ? report.lineage.map((v) => ({ id: v.id, generation: v.body.generation, name: v.body.publisher?.name ?? '', title: v.body.spec?.title ?? '' })) : [],
  };
  if (report.ok) {
    for (const rec of report.records) await saveRecord(rec, { origin: 'imported', at, fileName });
  }
  await store.put('imports', log);
  return { report, log };
}

export async function exportVersion(versionId) {
  const map = await versionsMap();
  const chain = lineageOf(map, versionId);
  const { runs, findings, verifications } = await recordsFor(chain.map((v) => v.id));
  const empirical = isFootballRecord(map.get(versionId));
  const by = (await getName()) || 'unsigned';
  const pkg = await buildPackage({
    headId: versionId, versions: chain, runs, findings, verifications,
    exportedBy: empirical ? publicText(by, 100, 'export byline') : by, exportedAt: now(),
  });
  const text = JSON.stringify(pkg, null, 1);
  if (empirical) {
    const report = await readPackage(text);
    if (!report.ok) throw new Error('Cannot export an incomplete football work: ' + report.problems.join(' '));
  }
  return { fileName: fileNameFor(map.get(versionId)), text, pkg, chain };
}

export async function saveRun(versionId, result, purpose) {
  if (isFootballRecord(await store.get('versions', versionId))) throw new Error('Select local football sources and use the empirical runner.');
  const at = now();
  const run = await makeRun({ versionId, result, name: (await getName()) || 'Unsigned reader', purpose, now: at });
  return saveRecord(run, { origin: 'local', at });
}

// Any lp-expr paper can publish a changed scenario with the same portable records.
export async function publishScenarioChallenge({ parent, spec, inputs, name, statement, claimId }) {
  const { createScenarioChallenge } = await import('./core/scenario-challenge.js');
  const edition = await createScenarioChallenge({ parent, spec, inputs, name, statement, claimId, now: now() });
  await store.commitSealed([edition.version, edition.run, edition.finding]);
  return edition.version;
}

// Independent re-run: read the locked version, recompute on this machine the results it registers and the
// earlier runs that came with the file, compare item by item, and save a verification record.
export async function runVerification(version, name) {
  if (isFootballRecord(version)) throw new Error('Select the matching local football evidence to replay this finding.');
  const { runs, findings } = await recordsFor([version.id]);
  const report = await verifyVersion(version, { runs: runs.filter((r) => r.body.purpose !== 'verify'), findings });
  const at = now();
  const localRunIds = {};
  for (const item of report.items) {
    if (item.target.type === 'enumeration' || !item.result) continue;
    const run = await makeRun({ versionId: version.id, result: item.result, name, purpose: 'verify', now: at });
    await saveRecord(run, { origin: 'local', at });
    localRunIds[item.target.id] = run.id;
  }
  const rec = await makeVerification({ report, name, now: at, environment: navigator.userAgent, localRunIds });
  const record = await saveRecord(rec, { origin: 'local', at });
  return { report, record };
}

// ---------- AI drafting (the only network call this application makes, and only when asked) ----------

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function draftStatus() {
  if (staticSite) return { engines: [], available: false };
  try {
    const res = await fetch('/api/draft/status', { cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function postJson(url, body, signal) {
  if (staticSite) throw new Error('Run the local app to connect a drafting agent.');
  let res;
  try {
    res = await fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-living-paper': 'draft' }, body: JSON.stringify(body) });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new Error('The local server could not be reached. Is it still running?');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || `The server answered with status ${res.status}.`); err.status = res.status; throw err; }
  return data;
}

// Asks the local server for a draft. engine: 'api' (the server's API key) or 'claude-cli' (the Claude
// Code program on this computer). The page texts let the server check every quote before answering.
export function requestDraft({ fileName, buffer, pageTexts = [], engine = undefined, signal = undefined }) {
  return postJson('/api/draft', { fileName, pdfBase64: buffer ? toBase64(buffer) : '', pageTexts, engine }, signal);
}

// Writes the PDF, its page texts and the drafting kit into the inbox folder for a coding agent.
export function inboxSend({ fileName, sha256, buffer, pageTexts = [] }) {
  return postJson('/api/inbox', { fileName, sha256, pdfBase64: toBase64(buffer), pageTexts });
}

export async function inboxPoll(sha256) {
  if (staticSite) return findPublishedDraft(sha256);
  const res = await fetch('/api/inbox?sha256=' + encodeURIComponent(sha256), { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The server answered with status ${res.status}.`);
  return data;
}

export function latestVerification(verifications, versionId) {
  return verifications
    .filter((v) => v.body.versionId === versionId && v.local?.origin === 'local')
    .sort((a, b) => (a.body.verifiedAt < b.body.verifiedAt ? 1 : -1))[0] ?? null;
}
