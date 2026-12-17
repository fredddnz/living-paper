import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const HEX = /^[0-9a-f]{32}$/;
const validId = (id) => typeof id === 'string' && HEX.test(id);
const validIdx = (i) => Number.isInteger(i) && i >= 0 && i <= 9;

function ensureDir(d) { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); }

function assertSafe(p) {
  try { if (fs.lstatSync(p).isSymbolicLink()) throw new Error('symlink'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
}

function atomicWrite(dir, name, data) {
  const tmp = path.join(dir, '.' + randomUUID().replace(/-/g, '').slice(0, 12));
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, path.join(dir, name));
}

export function jobFiles(root) {
  const jd = path.join(root, 'jobs');
  const pd = path.join(root, 'published');
  const runtime = process.env.LIVING_PAPER_ORIGINALS_DIR;
  const originals = runtime ? path.join(runtime, createHash('sha256').update(path.resolve(root)).digest('hex')) : jd;
  function rawDir(id) { return path.join(originals,id); }

  function idDir(id) { return path.join(jd, id); }

  function ids() {
    if (!fs.existsSync(jd)) return [];
    return fs.readdirSync(jd).filter((d) => {
      if (!validId(d)) return false;
      try { return fs.statSync(path.join(jd, d, 'state.json')).isFile(); }
      catch { return false; }
    });
  }

  function load(id) {
    if (!validId(id)) return null;
    const f = path.join(idDir(id), 'state.json');
    if (!fs.existsSync(f)) return null;
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
    catch { fs.rmSync(idDir(id), { recursive: true, force: true }); return null; }
  }

  function save(job) {
    if (!job || !validId(job.id)) throw new Error('invalid job id');
    const dir = idDir(job.id);
    ensureDir(dir);
    atomicWrite(dir, 'state.json', JSON.stringify(job));
  }

  function remove(id) {
    if (!validId(id)) return;
    const dir = idDir(id);
    assertSafe(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    if(originals!==jd) { assertSafe(rawDir(id)); fs.rmSync(rawDir(id),{recursive:true,force:true}); }
  }

  function putPdf(id, i, base64) {
    if (!validId(id) || !validIdx(i)) throw new Error('bad pdf args');
    const dir = rawDir(id);
    ensureDir(dir);
    fs.writeFileSync(path.join(dir, `${i}.pdf`), Buffer.from(base64, 'base64'), { mode: 0o600 });
  }

  function getPdf(id, i) {
    if (!validId(id) || !validIdx(i)) throw new Error('bad pdf args');
    const f = path.join(rawDir(id), `${i}.pdf`);
    if (!fs.existsSync(f)) throw new Error('pdf missing');
    return fs.readFileSync(f).toString('base64');
  }

  function dropPdf(id, i) {
    if (!validId(id) || !validIdx(i)) return;
    try { fs.unlinkSync(path.join(rawDir(id), `${i}.pdf`)); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }

  function putEdition(id, bundle) {
    if (!validId(id)) throw new Error('bad edition id');
    ensureDir(pd);
    atomicWrite(pd, `${id}.json`, JSON.stringify(bundle));
  }

  function edition(id) {
    if (!validId(id)) return null;
    const f = path.join(pd, `${id}.json`);
    if (!fs.existsSync(f)) return null;
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
  }

  return { ids, load, save, remove, putPdf, getPdf, dropPdf, putEdition, edition };
}
