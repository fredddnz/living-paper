// 发行快照、运行、发现、复验记录的封存，以及作品文件（发行包）的导出与导入校验。
// 每条记录 = { type, id, digest, body }；id 由 body 的内容摘要导出，body 一经封存不再修改。
import { digestOf } from './canonical.js';
import { finalizeSpec, isRunnerSupported, runnerText, baselineInputs, verifyTargets, overallStatus } from './model.js';
import { RUNNER } from './expr.js';

export const PACKAGE_FORMAT = 'living-paper/package';
export const PACKAGE_VERSION = 1;
export const RECORD_VERSION = 1;
export const FILE_SUFFIX = '.lpaper.json';
const PREFIX = { version: 'lpv', run: 'run', finding: 'fnd', verification: 'vrf' };
const KIND = { version: 'living-paper/version', run: 'living-paper/run', finding: 'living-paper/finding', verification: 'living-paper/verification' };
const MAX_PACKAGE_CHARS = 8_000_000;
const known = (type) => typeof type === 'string' && Object.prototype.hasOwnProperty.call(PREFIX, type);

export async function sealRecord(type, body) {
  if (!known(type)) throw new Error(`未知记录类型 ${type}`);
  const full = { kind: KIND[type], formatVersion: RECORD_VERSION, ...body };
  const digest = await digestOf(full);
  return { type, id: `${PREFIX[type]}-${digest.slice(7, 23)}`, digest, body: full };
}

export async function checkRecord(rec) {
  if (!rec || typeof rec !== 'object' || !known(rec.type) || typeof rec.id !== 'string' || typeof rec.digest !== 'string' || !rec.body || typeof rec.body !== 'object') {
    return { ok: false, reason: '记录结构不完整' };
  }
  let actual;
  try {
    actual = await digestOf(rec.body);
  } catch (e) {
    return { ok: false, reason: `内容无法规范化（${e.message}）` };
  }
  if (actual !== rec.digest) return { ok: false, reason: '内容与摘要不符', expected: rec.digest, actual };
  if (rec.id !== `${PREFIX[rec.type]}-${actual.slice(7, 23)}`) return { ok: false, reason: '标识与内容摘要不符', expected: rec.digest, actual };
  if (rec.body.kind !== KIND[rec.type]) return { ok: false, reason: '记录类型与内容不符' };
  return { ok: true, actual };
}

// 从 head 沿父版本回溯到第一代；返回 [第一代, …, head]
export function lineageOf(versionsById, headId) {
  const chain = [];
  const seen = new Set();
  let id = headId;
  while (id) {
    if (seen.has(id)) throw new Error('版本关系出现循环');
    seen.add(id);
    const v = versionsById.get(id);
    if (!v) throw new Error(`缺少版本 ${id}`);
    chain.unshift(v);
    id = v.body.parentId;
  }
  return chain;
}

export function fileNameFor(version) {
  const title = String(version.body.spec?.title ?? '作品').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 24) || '作品';
  return `${title}.第${version.body.generation}代.${version.id.slice(4, 12)}${FILE_SUFFIX}`;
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
    note: '摘要只用于一致性校验（文件是否完整、引用是否对得上），不证明作者身份。',
    manifestDigest: await digestOf({ head: headId, manifest }),
    records,
  };
}

const fail = (status, title, problems) => ({ ok: false, status, title, problems });

// 读取并校验一个作品文件。不执行其中任何内容；表达式只在之后由受限解释器读取。
export async function readPackage(text) {
  if (typeof text !== 'string' || text.length > MAX_PACKAGE_CHARS) {
    return fail('unsupported-format', '格式不支持', ['文件过大或不是文本，无法作为作品文件读取。']);
  }
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch {
    return fail('not-json', '无法读取', ['这不是可读的作品文件：JSON 解析失败（文件可能被截断或不是活的论文导出的文件）。']);
  }
  if (!pkg || typeof pkg !== 'object' || pkg.format !== PACKAGE_FORMAT) {
    return fail('unsupported-format', '格式不支持', [`文件声明的格式是“${String(pkg?.format ?? '（无）')}”，本程序只认识 ${PACKAGE_FORMAT}。`]);
  }
  if (pkg.formatVersion !== PACKAGE_VERSION) {
    return fail('unsupported-format', '格式不支持', [`文件的格式版本是 ${String(pkg.formatVersion)}，本程序只支持版本 ${PACKAGE_VERSION}。请升级程序，或请对方用兼容版本重新导出。`]);
  }
  if (!Array.isArray(pkg.records) || typeof pkg.head !== 'string') {
    return fail('unsupported-format', '格式不支持', ['文件缺少记录列表或当前版本标识。']);
  }

  // 1. 逐条校验内容摘要
  const problems = [];
  for (const rec of pkg.records) {
    const c = await checkRecord(rec);
    if (!c.ok) {
      problems.push(`记录 ${String(rec?.id ?? '（无标识）')}：${c.reason}。${c.expected ? `文件登记 ${c.expected.slice(0, 23)}…，实际内容 ${c.actual.slice(0, 23)}…。` : ''}`);
    } else if (rec.body.formatVersion !== RECORD_VERSION) {
      return fail('unsupported-format', '格式不支持', [`记录 ${rec.id} 的格式版本是 ${String(rec.body.formatVersion)}，本程序只支持版本 ${RECORD_VERSION}。`]);
    }
  }
  if (problems.length) {
    return fail('integrity-failed', '内容校验失败', [...problems, '文件在传输中损坏，或在导出后被改动。未导入任何内容。']);
  }
  const manifest = pkg.records.map((r) => ({ type: r.type, id: r.id, digest: r.digest }));
  if (pkg.manifestDigest !== (await digestOf({ head: pkg.head, manifest }))) {
    return fail('integrity-failed', '内容校验失败', ['记录清单与文件登记的清单摘要不符：有记录被增删或调换。未导入任何内容。']);
  }

  // 2. 引用是否完整
  const versions = new Map(pkg.records.filter((r) => r.type === 'version').map((r) => [r.id, r]));
  let lineage;
  try {
    lineage = lineageOf(versions, pkg.head);
  } catch (e) {
    return fail('broken-reference', '引用不完整', [`${e.message}：文件没有带齐当前版本及其全部祖先，无法还原这条作品线。`]);
  }
  for (let i = 0; i < lineage.length; i++) {
    const b = lineage[i].body;
    if (b.generation !== i + 1 || (i > 0 && b.workId !== lineage[0].body.workId)) {
      return fail('broken-reference', '引用不完整', [`版本 ${lineage[i].id} 的代数或作品线标识与它的祖先对不上。`]);
    }
  }
  const others = pkg.records.filter((r) => r.type !== 'version');
  const dangling = others.filter((r) => !versions.has(r.body.versionId));
  if (dangling.length) {
    return fail('broken-reference', '引用不完整', dangling.map((r) => `记录 ${r.id} 指向的版本 ${String(r.body.versionId)} 不在文件里。`));
  }

  // 3. 哪些版本本机可以执行
  const notRunnable = [];
  for (const v of lineage) {
    const spec = v.body.spec;
    if (!isRunnerSupported(spec?.runner)) {
      notRunnable.push({ id: v.id, status: 'unsupported-runner', reason: `运行器 ${runnerText(spec?.runner)} 不受支持（本程序只执行 ${runnerText(RUNNER)}）` });
      continue;
    }
    const { errors } = finalizeSpec(spec);
    if (errors.length) notRunnable.push({ id: v.id, status: 'exec-error', reason: `作品内容无法执行：${errors[0].message}` });
  }

  return {
    ok: true,
    status: 'ok',
    title: notRunnable.length ? '已通过内容校验，但有版本本机无法执行' : '已通过内容校验',
    problems: notRunnable.map((n) => `版本 ${n.id}：${n.reason}。可以阅读，不能运行或复验。`),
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

// 读取一个锁定版本，在本机重算它登记的全部结果，并与发行者记录逐项对照。
// 返回未封存的复验内容；调用方负责保存本机运行并封存复验记录。
export async function verifyVersion(version, { runs = [], findings = [] } = {}) {
  const integrity = await checkRecord(version);
  const base = { versionId: version.id, integrity: { ok: integrity.ok, expected: version.digest, actual: integrity.actual ?? null } };
  if (!integrity.ok) {
    return { ...base, status: 'integrity-failed', items: [], message: `锁定版本的内容与其摘要不符（${integrity.reason}），未执行任何计算。` };
  }
  const spec = version.body.spec;
  if (!isRunnerSupported(spec.runner)) {
    return { ...base, status: 'unsupported-runner', items: [], message: `运行器 ${runnerText(spec.runner)} 不受支持，本程序只执行 ${runnerText(RUNNER)}。未执行任何计算。` };
  }
  const { spec: checked, errors } = finalizeSpec(spec);
  if (errors.length) {
    return { ...base, status: 'exec-error', items: [], message: `作品内容无法执行：${errors[0].message}` };
  }
  const targets = [{ target: { type: 'baseline', id: 'baseline', label: '基线' }, inputs: baselineInputs(checked), expected: checked.baseline.expected }];
  for (const k of checked.checkpoints) {
    targets.push({ target: { type: 'checkpoint', id: k.id, label: `检查点 ${k.id}${k.label ? ` · ${k.label}` : ''}` }, inputs: k.inputs, expected: k.expected });
  }
  for (const r of runs) {
    if (r.body.versionId !== version.id) continue;
    targets.push({ target: { type: 'run', id: r.id, label: `历史运行 ${r.id.slice(0, 12)}（${r.body.executedBy?.name ?? '未署名'}）` }, inputs: r.body.inputs, expected: r.body.outputs, recordedStatus: r.body.status });
  }
  for (const f of findings) {
    if (f.body.versionId !== version.id || !f.body.enumeration) continue;
    const en = f.body.enumeration;
    en.rows.forEach((row, i) => {
      const inputs = Object.fromEntries(en.params.map((n, k) => [n, row[k]]));
      const expected = Object.fromEntries(en.outputs.map((n, k) => [n, row[en.params.length + k]]).filter(([, v]) => v !== null));
      targets.push({ target: { type: 'enumeration', id: `${f.id}#${i}`, label: `枚举点 ${i + 1}/${en.rows.length}（发现 ${f.id.slice(0, 12)}）` }, inputs, expected });
    });
  }
  const items = verifyTargets(checked, targets);
  return { ...base, status: overallStatus(items), items, toleranceAbs: checked.tolerance.abs, runner: { ...checked.runner }, message: '' };
}
