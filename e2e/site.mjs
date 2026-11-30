// Run against a static build under a subpath, or supply the published site's URL.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.pdf': 'application/pdf', '.wasm': 'application/wasm' };
let base = process.argv[2];
let server, browser;
try {
  if (!base) {
    server = createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const pathname = decodeURIComponent(url.pathname);
      const file = path.resolve(dist, '.' + (pathname.slice('/demo'.length) || '/'));
      if (!pathname.startsWith('/demo/') || (file !== dist && !file.startsWith(dist + path.sep))) return res.writeHead(404).end();
      const target = file === dist ? path.join(dist, 'index.html') : file;
      try { const data = await readFile(target); res.writeHead(200, { 'Content-Type': types[path.extname(target)] || 'application/octet-stream' }).end(data); }
      catch { res.writeHead(404).end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port + '/demo/';
  }
  browser = await chromium.launch({ channel: process.env.LP_BROWSER || 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const problems = [];
  const appRequests = [];
  page.on('pageerror', e => problems.push(e.message));
  ctx.on('request', req => { if (new URL(req.url()).pathname.startsWith('/api/')) appRequests.push(req.method() + ' ' + new URL(req.url()).pathname); });
  const resp = await page.goto(base);
  assert.equal(resp.status(), 200);
  await page.locator('figure img').waitFor();
  assert.ok(await page.locator('figure img').evaluate(async img => { await img.decode(); return img.naturalWidth > 800; }));
  const tid = id => page.getByTestId(id);
  await page.getByRole('link', { name: 'Live Demo', exact: true }).click();
  await tid('trader-forecast-b').check();
  await tid('trader-settle').click();
  assert.equal(await tid('trader-profit').getAttribute('data-value'), '-10');
  console.log('PASS landing, real screenshot, live forecast and settlement');
  const sample = await ctx.request.get(new URL('samples/late-rally-challenge.lpaper.json', base).href);
  assert.equal(sample.status(), 200);
  await tid('trader-import').setInputFiles({ name: 'late-rally-challenge.lpaper.json', mimeType: 'application/json', buffer: await sample.body() });
  await tid('trader-rerun').click();
  await tid('ask-input').fill('Public demo reviewer');
  await tid('ask-ok').click();
  await page.locator('[data-testid="trader-check"][data-status="consistent"]').waitFor();
  assert.deepEqual(await Promise.all(['trader-recorded', 'trader-recomputed'].map(id => tid(id).getAttribute('data-value'))), ['40', '40']);
  console.log('PASS downloadable challenge and independent $40 verification');
  await page.goto(new URL('app.html#/machine/forecast-battery', base).href);
  await page.getByRole('link', { name: 'Play One-Minute Battery Trader' }).waitFor();
  assert.ok(await page.getByRole('heading', { name: /better price forecast/ }).isVisible());
  await page.goto(new URL('app.html#/', base).href);
  await tid('home-pdf-file').setInputFiles(path.join(root, 'e2e/fixtures/mini-paper.pdf'));
  await tid('paper-story').waitFor();
  await tid('enliven-kit').waitFor();
  assert.equal(await tid('enliven-inbox').count(), 0);
  assert.deepEqual(appRequests, []);
  assert.deepEqual(problems, []);
  console.log('PASS research machine, local PDF reader, manual drafting kit and no calls to local server routes');
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
}
