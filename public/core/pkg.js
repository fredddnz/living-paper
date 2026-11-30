// Sealing of release snapshots, runs, findings and verification records,
// plus export and import checks for work files (packages).
// Every record is { type, id, digest, body }. The id is derived from the content digest of the body,
// and a sealed body is never modified again.
import { digestOf } from './canonical.js';
import { finalizeSpec, isRunnerSupported, runnerText, baselineInputs, verifyTargets, overallStatus } from './model.js';
import { RUNNER } from './expr.js';
import { isFootballRecord, checkFootballEnvelope, validateFootballGraph } from './football-records.js';

export const PACKAGE_FORMAT = 'living-paper/package';
export const PACKAGE_VERSION = 1;
export const RECORD_VERSION = 1;
export const FILE_SUFFIX = '.lpaper.json';
const PREFIX = { version: 'lpv', run: 'run', finding: 'fnd', verification: 'vrf' };
const KIND = { version: 'living-paper/version', run: 'living-paper/run', finding: 'living-paper/finding', verification: 'living-paper/verification' };
const MAX_PACKAGE_CHARS = 8_000_000;
const known = (type) => typeof type === 'string' && Object.prototype.hasOwnProperty.call(PREFIX, type);

export async function sealRecord(type, body) {
  if (!known(type)) throw new Error(`unknown record type ${type}`);
  const full = { kind: KIND[type], formatVersion: RECORD_VERSION, ...body };
  const digest = await digestOf(full);
  return { type, id: `${PREFIX[type]}-${digest.slice(7, 23)}`, digest, body: full };
}

export async function checkRecord(rec) {
  if (!rec || typeof rec !== 'object' || !known(rec.type) || typeof rec.id !== 'string' || typeof rec.digest !== 'string' || !rec.body || typeof rec.body !== 'object') {
    return { ok: false, reason: 'the record structure is incomplete' };
  }
  let actual;
  try {
    actual = await digestOf(rec.body);
  } catch (e) {
    return { ok: false, reason: `the content cannot be canonicalised (${e.message})` };
  }
  if (actual !== rec.digest) return { ok: false, reason: 'the content does not match its digest', expected: rec.digest, actual };
  if (rec.id !== `${PREFIX[rec.type]}-${actual.slice(7, 23)}`) return { ok: false, reason: 'the id does not match the content digest', expected: rec.digest, actual };
  if (rec.body.kind !== KIND[rec.type]) return { ok: false, reason: 'the record type does not match its content' };
  return { ok: true, actual };
}

// Walk from head back through parent versions to generation 1. Returns [generation 1, …, head].
export function lineageOf(versionsById, headId) {
  const chain = [];
  const seen = new Set();
  let id = headId;
  while (id) {
    if (seen.has(id)) throw new Error('The version lineage contains a cycle');
    seen.add(id);
    const v = versionsById.get(id);
    if (!v) throw new Error(`Version ${id} is missing`);
    chain.unshift(v);
    id = v.body.parentId;
  }
  return chain;
}

export function slugOf(title, max = 40) {
  const words = String(title ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  let slug = '';
  for (const w of words) {
    if ((slug ? slug.length + 1 : 0) + w.length > max) break;
    slug = slug ? `${slug}-${w}` : w;
  }
  return slug || 'work';
}

export function fileNameFor(version) {
  return `${slugOf(version.body.spec?.title)}.gen${version.body.generation}.${version.id.slice(4, 12)}${FILE_SUFFIX}`;
}

export async function buildPackage({ headId, versions, runs = [], findings = [], verifications = [], exportedBy, exportedAt }) {
  const byId = new Map(versions.map((v) => [v.id, v]));
  const chain = lineageOf(byId, headId);
  const ids = new Set(chain.map((v) => v.id));
  const strip = (r) => ({ type: r.type, id: r.id, digest: r.digest, body: r.body });
  const within = (list) => list.filter((r) => ids.has(r.body.versionId)).map(strip);
  const records = [...chain.map(strip), ...within(runs), ...within(findings), ...within(verifications)];
  const manifest = records.map((r) => ({ type: r.type, id: r.id, digest: r.digest }));
  return {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_VERSION,
    head: headId,
    exportedAt,
    exportedBy: { name: exportedBy, selfDeclared: true },
    note: 'Digests are only consistency checks (is the file complete, do references match). They do not prove who the author is.',
    manifestDigest: await digestOf({ head: headId, manifest }),
    records,
  };
}

const fail = (status, title, problems) => ({ ok: false, status, title, problems });

// Read and check a work file. Nothing inside it is executed; expressions are only read later by the restricted interpreter.
export async function readPackage(text) {
  if (typeof text !== 'string' || text.length > MAX_PACKAGE_CHARS) {
    return fail('unsupported-format', 'Unsupported format', ['The file is too large or is not text, so it cannot be read as a work file.']);
  }
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch {
    return fail('not-json', 'Cannot read file', ['This is not a readable work file: JSON parsing failed (the file may be truncated, or it was not exported by Living Paper).']);
  }
  if (!pkg || typeof pkg !== 'object' || pkg.format !== PACKAGE_FORMAT) {
    return fail('unsupported-format', 'Unsupported format', [`The file declares the format "${String(pkg?.format ?? '(none)')}"; this program only reads ${PACKAGE_FORMAT}.`]);
  }
  if (pkg.formatVersion !== PACKAGE_VERSION) {
    return fail('unsupported-format', 'Unsupported format', [`The file uses format version ${String(pkg.formatVersion)}; this program supports version ${PACKAGE_VERSION}. Upgrade the program, or ask the sender to export with a compatible version.`]);
  }
  if (!Array.isArray(pkg.records) || typeof pkg.head !== 'string') {
    return fail('unsupported-format', 'Unsupported format', ['The file is missing its record list or its head version id.']);
  }

  // 1. check every content digest
  const problems = [];
  for (const rec of pkg.records) {
    const c = await checkRecord(rec);
    if (!c.ok) {
      problems.push(`Record ${String(rec?.id ?? '(no id)')}: ${c.reason}.${c.expected ? ` The file registers ${c.expected.slice(0, 23)}…, but the actual content gives ${c.actual.slice(0, 23)}….` : ''}`);
    } else if (rec.body.formatVersion !== RECORD_VERSION) {
      return fail('unsupported-format', 'Unsupported format', [`Record ${rec.id} uses format version ${String(rec.body.formatVersion)}; this program supports version ${RECORD_VERSION}.`]);
    }
  }
  if (problems.length) {
    return fail('integrity-failed', 'Integrity check failed', [...problems, 'The file was damaged in transit or changed after export. Nothing was imported.']);
  }
  const manifest = pkg.records.map((r) => ({ type: r.type, id: r.id, digest: r.digest }));
  if (pkg.manifestDigest !== (await digestOf({ head: pkg.head, manifest }))) {
    return fail('integrity-failed', 'Integrity check failed', ['The record list does not match the manifest digest registered in the file: records were added, removed or swapped. Nothing was imported.']);
  }

  // 2. are the references complete?
  const versions = new Map(pkg.records.filter((r) => r.type === 'version').map((r) => [r.id, r]));
  let lineage;
  try {
    lineage = lineageOf(versions, pkg.head);
  } catch (e) {
    return fail('broken-reference', 'Incomplete references', [`${e.message}: the file does not carry the head version together with all of its ancestors, so the lineage cannot be restored.`]);
  }
  for (let i = 0; i < lineage.length; i++) {
    const b = lineage[i].body;
    if (b.generation !== i + 1 || (i > 0 && b.workId !== lineage[0].body.workId)) {
      return fail('broken-reference', 'Incomplete references', [`The generation number or lineage id of version ${lineage[i].id} does not match its ancestors.`]);
    }
  }
  const others = pkg.records.filter((r) => r.type !== 'version');
  if (!lineage.length || versions.size !== lineage.length || new Set(pkg.records.map(r => r.id)).size !== pkg.records.length) {
    return fail('broken-reference', 'Incomplete references', ['The package must contain one head, exactly its ancestors, and no duplicate records.']);
  }
  const dangling = others.filter((r) => !versions.has(r.body.versionId));
  if (dangling.length) {
    return fail('broken-reference', 'Incomplete references', dangling.map((r) => `Record ${r.id} points at version ${String(r.body.versionId)}, which is not in the file.`));
  }

  // A typed empirical release is never interpreted as expressions. Its portable claim can be
  // checked for consistency here; recomputing its science still requires the recipient's files.
  const notRunnable = [];
  const empirical = pkg.records.some(isFootballRecord);
  if (empirical) {
    try {
      checkFootballEnvelope(pkg);
      await validateFootballGraph(lineage, others);
    } catch (e) {
      return fail('broken-reference', 'Invalid empirical work', [String(e.message) + ' Nothing was imported.']);
    }
  }
  for (const v of empirical ? [] : lineage) {
    const spec = v.body.spec;
    if (!isRunnerSupported(spec?.runner)) {
      notRunnable.push({ id: v.id, status: 'unsupported-runner', reason: `runner ${runnerText(spec?.runner)} is not supported (this program only executes ${runnerText(RUNNER)})` });
      continue;
    }
    const { errors } = finalizeSpec(spec);
    if (errors.length) notRunnable.push({ id: v.id, status: 'exec-error', reason: `the work content cannot be executed: ${errors[0].message}` });
  }

  return {
    ok: true,
    status: 'ok',
    title: notRunnable.length ? 'Integrity check passed, but a version cannot be executed on this machine' : 'Integrity check passed',
    problems: notRunnable.map((n) => `Version ${n.id}: ${n.reason}. It can be read, but not run or verified.`),
    pkg,
    head: versions.get(pkg.head),
    lineage,
    notRunnable,
    records: pkg.records,
    counts: {
      versions: lineage.length,
      runs: others.filter((r) => r.type === 'run').length,
      findings: others.filter((r) => r.type === 'finding').length,
      verifications: others.filter((r) => r.type === 'verification').length,
    },
  };
}

// Read one locked version, recompute everything it registers on this machine, and compare item by item
// with the publisher's records. Returns the unsealed report; the caller saves local runs and seals the record.
export async function verifyVersion(version, { runs = [], findings = [] } = {}) {
  const integrity = await checkRecord(version);
  const base = { versionId: version.id, integrity: { ok: integrity.ok, expected: version.digest, actual: integrity.actual ?? null } };
  if (!integrity.ok) {
    return { ...base, status: 'integrity-failed', items: [], message: `The locked version does not match its digest (${integrity.reason}); nothing was computed.` };
  }
  const spec = version.body.spec;
  if (isFootballRecord(version)) {
    return { ...base, status: 'local-evidence-required', items: [], message: 'Select the matching local football evidence and recompute the signed finding with its empirical runner.' };
  }
  if (!isRunnerSupported(spec.runner)) {
    return { ...base, status: 'unsupported-runner', items: [], message: `Runner ${runnerText(spec.runner)} is not supported; this program only executes ${runnerText(RUNNER)}. Nothing was computed.` };
  }
  const { spec: checked, errors } = finalizeSpec(spec);
  if (errors.length) {
    return { ...base, status: 'exec-error', items: [], message: `The work content cannot be executed: ${errors[0].message}` };
  }
  const targets = [{ target: { type: 'baseline', id: 'baseline', label: 'Baseline' }, inputs: baselineInputs(checked), expected: checked.baseline.expected }];
  for (const k of checked.checkpoints) {
    targets.push({ target: { type: 'checkpoint', id: k.id, label: `Checkpoint ${k.id}${k.label ? ` · ${k.label}` : ''}` }, inputs: k.inputs, expected: k.expected });
  }
  for (const r of runs) {
    if (r.body.versionId !== version.id) continue;
    targets.push({ target: { type: 'run', id: r.id, label: `Earlier run ${r.id.slice(0, 12)} (${r.body.executedBy?.name ?? 'unsigned'})` }, inputs: r.body.inputs, expected: r.body.outputs, recordedStatus: r.body.status });
  }
  for (const f of findings) {
    if (f.body.versionId !== version.id || !f.body.enumeration) continue;
    const en = f.body.enumeration;
    en.rows.forEach((row, i) => {
      const inputs = Object.fromEntries(en.params.map((n, k) => [n, row[k]]));
      const expected = Object.fromEntries(en.outputs.map((n, k) => [n, row[en.params.length + k]]).filter(([, v]) => v !== null));
      targets.push({ target: { type: 'enumeration', id: `${f.id}#${i}`, label: `Enumeration point ${i + 1}/${en.rows.length} (finding ${f.id.slice(0, 12)})` }, inputs, expected });
    });
  }
  const items = verifyTargets(checked, targets);
  return { ...base, status: overallStatus(items), items, toleranceAbs: checked.tolerance.abs, runner: { ...checked.runner }, message: '' };
}
