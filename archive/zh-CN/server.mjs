// 活的论文 · 本地静态服务器（零依赖）
// 只提供 public/ 与 samples/ 下的静态文件；所有科学计算与存储都在浏览器本机完成。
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
  '.ico': 'image/x-icon',
};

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
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '只支持 GET');
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return send(res, 400, '路径无法解析');
    }
    let file;
    if (pathname === '/samples' || pathname.startsWith('/samples/')) {
      file = resolveInside(SAMPLES_DIR, pathname.slice('/samples'.length) || '/');
    } else {
      file = resolveInside(PUBLIC_DIR, pathname === '/' ? '/index.html' : pathname);
    }
    if (!file) return send(res, 403, '禁止访问');
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) return send(res, 404, '没有这个文件');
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
    console.log(`活的论文 已启动： http://localhost:${port}/`);
    console.log('按 Ctrl+C 停止。数据保存在浏览器本机（IndexedDB），不同端口互不相通。');
  });
}
