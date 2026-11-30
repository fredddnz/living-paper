// Living Paper · local server.
// It serves static files from public/ and samples/. All scientific computation and all storage happen in
// the browser on this machine. The only other thing it does is the optional AI drafting route under
// /api/draft (see server/draft-route.mjs), which is loaded on first use and is absent from builds
// that ship without it.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const SAMPLES_DIR = path.join(ROOT, 'samples');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

// The drafting route is optional: a copy of this server without server/draft-route.mjs still runs.
// The machine route only reads paper machines kept in papers/machines.
let draftRoute = null;
let machineRoute = null;
async function handleApi(req, res, pathname) {
  machineRoute ??= await import('./server/machine-route.mjs').catch(() => false);
  if (machineRoute && (await machineRoute.handleMachineRoute(req, res, pathname))) return;
  draftRoute ??= await import('./server/draft-route.mjs').catch(() => false);
  if (draftRoute && (await draftRoute.handleDraftRoute(req, res, pathname))) return;
  send(res, 404, JSON.stringify({ error: 'This server has no such route.' }), 'application/json; charset=utf-8');
}

function resolveInside(baseDir, relPath) {
  const target = path.normalize(path.join(baseDir, relPath));
  if (target !== baseDir && !target.startsWith(baseDir + path.sep)) return null;
  return target;
}

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

export function createServer() {
  return http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return send(res, 400, 'Bad path');
    }
    if (pathname.startsWith('/api/')) {
      handleApi(req, res, pathname).catch((e) => { console.error(e); if (!res.headersSent) send(res, 500, 'Server error'); });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Only GET is supported');
    let file;
    if (pathname === '/samples' || pathname.startsWith('/samples/')) {
      file = resolveInside(SAMPLES_DIR, pathname.slice('/samples'.length) || '/');
    } else {
      file = resolveInside(PUBLIC_DIR, pathname === '/' ? '/index.html' : pathname);
    }
    if (!file) return send(res, 403, 'Forbidden');
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) return send(res, 404, 'Not found');
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  });
}

function portFromArgs() {
  const i = process.argv.indexOf('--port');
  if (i >= 0 && process.argv[i + 1]) return Number(process.argv[i + 1]);
  return Number(process.env.PORT) || 4173;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = portFromArgs();
  createServer().listen(port, '127.0.0.1', () => {
    console.log(`Living Paper is running at http://localhost:${port}/`);
    console.log('Press Ctrl+C to stop. Data is stored in the browser on this machine (IndexedDB); different ports do not share data.');
  });
}
