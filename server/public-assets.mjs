import { realpath, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { relative, isAbsolute, sep, resolve, extname } from 'node:path';

const MIME = {
  '.mjs': 'text/javascript', '.js': 'text/javascript',
  '.wasm': 'application/wasm', '.json': 'application/json',
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.pdf': 'application/pdf', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.mp4': 'video/mp4',
  '.bcmap': 'application/octet-stream', '.woff2': 'font/woff2',
};

export async function serveAsset(req, res, dist, pathname) {
  const method = req.method;
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return;
  }
  let real;
  try { real = await realpath(dist); } catch { res.writeHead(404).end(); return; }
  let p;
  try { p = decodeURIComponent(pathname); } catch { res.writeHead(404).end(); return; }
  if (p === '/') p = '/index.html';
  if (isAbsolute(p)) p = p.slice(1);
  let target;
  try { target=await realpath(resolve(real,p)); } catch { res.writeHead(404).end(); return; }
  if (target !== real && !target.startsWith(real + sep)) {
    res.writeHead(403).end(); return;
  }
  if (relative(real, target).split(sep).includes('..') || relative(real, target) === '') {
    res.writeHead(403).end(); return;
  }
  let st;
  try { st = await stat(target); } catch { res.writeHead(404).end(); return; }
  if (!st.isFile()) { res.writeHead(404).end(); return; }
  const ext = extname(target).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Content-Length': String(st.size) };
  if (method === 'HEAD') { res.writeHead(200, headers).end(); return; }
  const stream = createReadStream(target);
  stream.on('error', () => { if (!res.headersSent) res.writeHead(500).end(); else res.destroy(); });
  res.writeHead(200,headers);
  stream.pipe(res);
}
