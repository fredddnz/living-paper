// 测试辅助：制造"格式正确、摘要自洽，但内容被人改过"的作品文件。
import { sealRecord } from '../public/core/pkg.js';
import { digestOf } from '../public/core/canonical.js';

// 对包里每个版本执行 mutate(rec)，然后重新封存全部记录并重建清单摘要。
export async function repack(pkg, mutate) {
  const records = structuredClone(pkg.records);
  const idMap = new Map();
  for (const rec of records) {
    if (rec.type === 'version') {
      if (rec.body.parentId && idMap.has(rec.body.parentId)) rec.body.parentId = idMap.get(rec.body.parentId);
      mutate(rec);
    } else if (idMap.has(rec.body.versionId)) rec.body.versionId = idMap.get(rec.body.versionId);
    const { kind, formatVersion, ...rest } = rec.body;
    void kind;
    const sealed = await sealRecord(rec.type, rest);
    sealed.body.formatVersion = formatVersion;
    sealed.digest = await digestOf(sealed.body);
    sealed.id = `${sealed.id.slice(0, 4)}${sealed.digest.slice(7, 23)}`;
    idMap.set(rec.id, sealed.id);
    Object.assign(rec, sealed);
  }
  const head = idMap.get(pkg.head);
  const manifest = records.map((r) => ({ type: r.type, id: r.id, digest: r.digest }));
  return { ...pkg, head, records, manifestDigest: await digestOf({ head, manifest }) };
}
