// 界面共用的动作：署名、保存记录、导入、导出、独立重跑。
import * as store from './store.js';
import { readPackage, buildPackage, fileNameFor, verifyVersion, lineageOf } from './core/pkg.js';
import { makeRun, makeVerification } from './core/records.js';
import { askText } from './ui/dom.js';

const STORE_OF = { version: 'versions', run: 'runs', finding: 'findings', verification: 'verifications' };

export const now = () => new Date().toISOString();

export async function getName() {
  return (await store.get('settings', 'identity'))?.name ?? '';
}
export async function setName(name) {
  await store.put('settings', { id: 'identity', name: String(name).trim() });
  document.dispatchEvent(new CustomEvent('identity-changed'));
}
// 署名类动作（发行、发表、复验）必须先有显示名
export async function ensureName(reason = '这个动作会留下你的署名') {
  const current = await getName();
  if (current) return current;
  const name = await askText({
    title: '先填一个显示名',
    label: '显示名',
    hint: `${reason}。显示名由你自填，本程序不验证身份；它会随记录保存，之后改名不会改写已发行的署名。`,
  });
  if (name) await setName(name);
  return name;
}

// 已存在的记录不覆盖：发行过的内容只读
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
  const pkg = await buildPackage({
    headId: versionId, versions: chain, runs, findings, verifications,
    exportedBy: (await getName()) || '未署名', exportedAt: now(),
  });
  return { fileName: fileNameFor(map.get(versionId)), text: JSON.stringify(pkg, null, 1), pkg, chain };
}

export async function saveRun(versionId, result, purpose) {
  const at = now();
  const run = await makeRun({ versionId, result, name: (await getName()) || '未署名读者', purpose, now: at });
  return saveRecord(run, { origin: 'local', at });
}

// 独立重跑：读取锁定版本，在本机重算它登记的结果和随包带来的历史运行，逐项对照并保存复验记录。
export async function runVerification(version, name) {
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

export function latestVerification(verifications, versionId) {
  return verifications
    .filter((v) => v.body.versionId === versionId && v.local?.origin === 'local')
    .sort((a, b) => (a.body.verifiedAt < b.body.verifiedAt ? 1 : -1))[0] ?? null;
}
