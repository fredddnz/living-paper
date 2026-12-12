// Offline renderer. Serves one self-contained scene to a temporary local Chrome profile.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const [list = '0,1,2,3,4', width = '450', height = '800'] = process.argv.slice(2);
const frames = list.includes(':')
  ? Array.from(
      { length: +list.split(':')[1] - Number(list.split(':')[0]) },
      (_, i) => i + Number(list.split(':')[0]),
    )
  : list.split(',').map(Number);
const w = Number(width),
  h = Number(height),
  dir =
    process.env.PULSE === '1'
      ? 'out/pulse/frames'
      : process.env.RUSH_FOLDER === '1'
        ? 'out/morning/frames'
        : 'out/frames';
fs.mkdirSync(dir, { recursive: true });
let idx = 0,
  chrome;
const start = Date.now(),
  html = fs.readFileSync('out/Auckland2040.html');
const server = http.createServer(async (req, res) => {
  const origin = 'http://127.0.0.1:' + server.address().port;
  if (req.headers.host !== origin.slice(7) || (req.headers.origin && req.headers.origin !== origin)) {
    res.writeHead(403).end();
    return;
  }
  if (req.url === '/render')
    return res.writeHead(200, { 'content-type': 'text/html;charset=utf-8' }).end(html);
  if (req.url === '/options') return res.end(JSON.stringify({ frames, w, h }));
  if (req.url === '/done' && idx === frames.length) {
    res.end('ok');
    return stop(0);
  }
  if (req.method !== 'POST' || Number(req.headers['content-length']) > 6000000) {
    res.writeHead(400).end();
    return;
  }
  let chunks = [];
  for await (const data of req) chunks.push(data);
  let b = Buffer.concat(chunks);
  if (req.url === '/fail') {
    console.log(b.toString().slice(0, 650));
    res.end();
    return stop(1);
  }
  if (req.url === '/f/' + frames[idx] && b[0] === 255 && b[1] === 216) {
    fs.writeFileSync(dir + '/' + String(frames[idx]).padStart(4, '0') + '.jpg', b);
    idx++;
    if (idx % 24 === 0 || idx === frames.length)
      console.log(idx, Math.round((Date.now() - start) / 100) / 10 + 's');
    res.end('ok');
  } else res.writeHead(400).end();
});
const stop = (n) => {
  server.close();
  if (chrome) chrome.kill();
  setTimeout(() => process.exit(n), 250);
};
server.listen(0, '127.0.0.1', () => {
  const url =
    'http://127.0.0.1:' +
    server.address().port +
    '/render' +
    (process.env.RUSH_FOLDER === '1' ? '#short' : process.env.ORIGINAL_FILM === '1' ? '#original' : '');
  chrome = spawn(
    process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    [
      '--headless=new',
      '--disable-background-networking',
      '--no-first-run',
      '--enable-webgl',
      '--use-angle=d3d11',
      '--user-data-dir=' + path.resolve('out/profile-' + process.pid),
      url,
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  chrome.on('error', (e) => {
    console.error(e);
    stop(1);
  });
});
let last = -1;
setInterval(() => {
  if (last === idx) {
    console.log('Stalled at', idx);
    stop(1);
  }
  last = idx;
}, 90000);
