// Paper machines kept with the project: papers/machines/<id>.machine.json, each joining living versions
// kept in papers/living. Read-only routes:
//   GET /api/machines        every machine, with the SHA-256 of each paper it joins
//   GET /api/machines/<id>   one machine and the living versions (drafts) of its parts
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const machinesFolder = () => path.resolve(process.env.LIVING_PAPER_MACHINES || path.join(ROOT, 'papers', 'machines'));
// the same folder the drafting route keeps living versions in (it is optional; this route is not)
const libraryFolder = () => path.resolve(process.env.LIVING_PAPER_LIBRARY || path.join(ROOT, 'papers', 'living'));
const ID = /^[a-z][a-z0-9-]{0,31}$/;
const DRAFT = /^[\w.-]+$/;

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

export async function listMachines() {
  let names = [];
  try { names = await fs.readdir(machinesFolder()); } catch { return []; }
  const out = [];
  for (const n of names.filter((x) => x.endsWith('.machine.json')).sort()) {
    try {
      const m = await readJson(path.join(machinesFolder(), n));
      if (!ID.test(String(m.id)) || `${m.id}.machine.json` !== n) continue;
      out.push({
        id: m.id, title: String(m.title ?? ''), question: String(m.question ?? ''),
        parts: (m.parts ?? []).map((p) => ({ key: String(p.key), cite: String(p.cite ?? ''), sha256: String(p.sha256 ?? ''), role: String(p.role ?? '') })),
      });
    } catch { /* a file that cannot be read is left out */ }
  }
  return out;
}

export async function loadMachine(id) {
  if (!ID.test(String(id))) return null;
  let machine;
  try { machine = await readJson(path.join(machinesFolder(), `${id}.machine.json`)); } catch { return null; }
  const drafts = {};
  for (const p of machine.parts ?? []) {
    const name = String(p.living ?? '');
    if (!name || !DRAFT.test(name)) continue;
    try { drafts[p.key] = await readJson(path.join(libraryFolder(), `${name}.draft.json`)); } catch { /* reported by the machine check */ }
  }
  return { machine, drafts };
}

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

// Returns true when the request was for one of these routes and has been answered.
export async function handleMachineRoute(req, res, pathname) {
  if (pathname !== '/api/machines' && !pathname.startsWith('/api/machines/')) return false;
  if (req.method !== 'GET') { json(res, 405, { error: 'Use GET.' }); return true; }
  if (pathname === '/api/machines') { json(res, 200, await listMachines()); return true; }
  const bundle = await loadMachine(pathname.slice('/api/machines/'.length));
  if (!bundle) json(res, 404, { error: 'There is no such machine.' });
  else json(res, 200, bundle);
  return true;
}
