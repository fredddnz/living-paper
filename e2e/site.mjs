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
  ctx.on('request', req => { if (new URL(req.url()).pathname.includes('/api/')) appRequests.push(req.method() + ' ' + new URL(req.url()).pathname); });
  const resp = await page.goto(base);
  assert.equal(resp.status(), 200);
  await page.locator('figure img').waitFor();
  assert.ok(await page.locator('figure img').evaluate(async img => { await img.decode(); return img.naturalWidth > 800; }));
  const tid = id => page.getByTestId(id);
  const lead = page.locator('#lead');
  assert.equal(await lead.count(), 1, 'Landing page should run the harbour model');
  assert.equal(await lead.innerText(), 'Bus tunnel wins by 44');
  assert.equal(await page.locator('#road').innerText(), '158');
  assert.equal(await page.locator('#bus').innerText(), '114');
  if (process.env.LP_SITE_SCREENSHOT) {
    await page.evaluate(async () => document.fonts.ready);
    await page.screenshot({ path: path.join(root, 'acceptance/playable-site.jpg'), quality: 90 });
  }
  await page.locator('#sample').click();
  await tid('film').waitFor({timeout:8000});
  assert.equal(await tid('film-mode').innerText(), 'Equation available');
  await page.locator('.film-page [data-highlight="found"]').waitFor();
  await tid('film-equation').click();
  await page.locator('.film-model input').fill('3');
  assert.equal(await tid('film-value').innerText(), 'H = 64');
  assert.match(await page.locator('.film-plot').getAttribute('aria-label'), /100 cm.*64 cm/);
  await page.keyboard.press('Escape');
  await tid('film').waitFor({state:'detached'});
  const maker = await ctx.newPage();
  async function upload(html) {
    await maker.setContent('<style>section+section{break-before:page}</style>' + html);
    const buffer = await maker.pdf({ printBackground:true });
    await page.locator('#local-paper').setInputFiles({ name:'fresh.pdf', mimeType:'application/pdf', buffer });
    await tid('film').waitFor({timeout:8000});
  }
  await upload('<h1>Testing a new slope</h1><p>We investigate how distance changes as we adjust the duration.</p><p>y = 7 * x</p>');
  await tid('film-equation').click();
  await page.locator('.film-model input').fill('4');
  assert.equal(await tid('film-value').innerText(), 'y = 28');
  assert.equal(await page.locator('.film-plot circle').count(),82);
  await tid('film-close').click();
  await upload('<section><svg><circle r="35" cx="40" cy="40"/></svg></section><section><svg><rect width="80" height="80"/></svg></section>');
  assert.equal(await tid('film-mode').innerText(), 'Page tour');
  assert.equal(await tid('film-equation').count(), 0);
  await tid('film-next').click();
  await page.locator('.film-page [data-page="2"][data-highlight="none"] canvas').waitFor();
  await tid('film-close').click();
  await maker.close();
  if (process.env.LP_LOCAL_CHAPTER && server) {
    await page.locator('#local-paper').setInputFiles(path.join(root,'papers/local/networks-book-ch08.pdf'));
    await tid('film').waitFor();
    await page.locator('.film-page [data-highlight="found"]').waitFor({timeout:8000});
    console.log('Chapter mode:',await tid('film-mode').innerText(),await page.locator('.film-track button').count(),'frames');
    await tid('film-close').click();
  }
  console.log('PASS sample, fresh equation and image-only page tour');
  await page.locator('#shift').fill('15');
  assert.equal(await lead.innerText(), 'Road tunnel wins by 206');
  await page.getByRole('button', { name: 'Reset' }).click();
  await page.locator('#restricted').check();
  assert.equal(await lead.innerText(), 'Road tunnel wins by 781');
  await page.getByRole('button', { name: 'Share result' }).click();
  const link = await page.locator('#share-link').inputValue();
  const reader = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await reader.goto(link);
  assert.equal(await reader.locator('#lead').innerText(), 'Road tunnel wins by 781');
  assert.equal(await reader.locator('#replay').innerText(), 'Re-run matches both shared counts.');
  assert.ok(await reader.locator('#restricted').isChecked());
  assert.ok(await reader.locator('#lead').evaluate(el => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight));
  await reader.goto(base);
  for (const width of [320, 360, 390, 768, 1024]) {
    await reader.setViewportSize({ width, height: 844 });
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + width);
    assert.ok(await reader.locator('.brand').evaluate(el => el.offsetHeight <= 34), 'wrapped brand at ' + width);
    if (width === 390) {
      assert.ok(await reader.locator('#choose').evaluate(el => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight));
      await reader.locator('#sample').click();
      await reader.getByTestId('film-equation').click();
      await reader.locator('.film-page [data-highlight="found"]').waitFor();
      assert.ok(await reader.locator('.film-page canvas').evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.width > 100 && box.left >= 0 && box.right <= innerWidth;
      }));
      await reader.getByRole('link',{name:'Open reader'}).click();
      await reader.getByTestId('paper-story').waitFor();
      await reader.goto(base);
    }
  }
  const altered = new URL(link);
  altered.searchParams.set('late', '0,0');
  await reader.goto(altered.href);
  assert.match(await reader.locator('#replay').innerText(), /counts differ/);
  assert.equal(await reader.locator('#lead').innerText(), 'Road tunnel wins by 781');
  await reader.locator('#reset').click();
  assert.ok(await reader.locator('#replay').isHidden());
  await reader.close();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'How it works' }).click();
  assert.ok(await page.locator('#guide').isVisible());
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Explore in 3D' }).click();
  const city = page.frameLocator('iframe');
  await city.locator('#shift').waitFor({ state: 'attached' });
  await city.locator('#comparison').getByText('13,157', { exact: true }).waitFor({ timeout: 10000 });
  assert.ok(await city.locator('#comparison').getByText('12,376', { exact: true }).isVisible());
  await page.getByRole('button', { name: 'Close 3D' }).click();
  await page.locator('iframe').waitFor({ state: 'detached' });
  console.log('PASS harbour reversals, fresh mobile replay, help and 3D loading');
  await page.locator('a[href$="#/roads"]').click();
  await page.locator('[data-testid="preview"][data-valid="true"]').waitFor();
  await page.goto(base);
  await page.locator('a[href$="#/trader"]').click();
  await tid('trader-forecast-b').check();
  await tid('trader-settle').click();
  assert.equal(await tid('trader-profit').getAttribute('data-value'), '-10');
  console.log('PASS road experiment, live forecast and settlement');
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
  await tid('story-film').click();
  await tid('film-return').click();
  await tid('enliven-kit').waitFor();
  assert.equal(await tid('enliven-inbox').count(), 0);
  assert.deepEqual(appRequests, []);
  assert.deepEqual(problems, []);
  console.log('PASS research machine, local PDF reader, manual drafting kit and no calls to local server routes');
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
}
