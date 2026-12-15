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
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  const externalReqs = [];
  function observe(p) {
    p.on('pageerror', e => errors.push(e.message));
    p.on('request', req => {
      const url = req.url();
      if (url.startsWith('http') && (!url.startsWith(base) || url.includes('/api/'))) {
        externalReqs.push(url);
      }
    });
  }
  observe(page);

  await page.goto(base);
  await page.click('#try-prediction');
  const dialog = page.locator('dialog.prediction');
  await dialog.waitFor();
  assert.equal(await dialog.locator('canvas').count(), 0);
  const dText = await dialog.innerText();
  assert.ok(!dText.includes('0.5') && !dText.includes('2.5'));

  for (const w of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width: w, height: 900 });
    const sw = await dialog.evaluate(el => el.scrollWidth);
    const cw = await dialog.evaluate(el => el.clientWidth);
    assert.ok(sw <= cw + 1, `overflow at ${w}`);
    if (process.env.LP_EVIDENCE) await page.screenshot({ path: path.join(process.env.LP_EVIDENCE, `choice-${w}.png`) });
  }

  await page.getByRole('radio', { name: 'Cedar' }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Lock in my guess' }).focus();
  await page.keyboard.press('Enter');
  await page.getByText('Kite is lower.', { exact: true }).waitFor();
  await page.getByText('0.5 kWh', { exact: true }).waitFor();
  await page.waitForTimeout(620);
  if (process.env.LP_EVIDENCE) await page.screenshot({ path: path.join(process.env.LP_EVIDENCE, 'locked.png') });

  await page.getByText('See page 6', { exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.prediction-mark').length === 2);
  const tops = await page.locator('.prediction-mark').evaluateAll(els => els.map(el => el.style.top));
  assert.notEqual(tops[0], tops[1]);
  if (process.env.LP_EVIDENCE) {
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(process.env.LP_EVIDENCE, 'source.png') });
  }

  await page.getByRole('button', { name: 'Ask a classmate' }).click();
  await page.context().grantPermissions([]);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error('Denied');
        }
      }
    });
  });
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await page.getByText('Copy manually').waitFor();
  const link = await page.locator('.prediction input[readonly]').inputValue();
  assert.match(new URL(link).hash, /^#predict\/1\/[0-9a-f]{64}\/[0-9a-f]{64}$/);

  const bytes = Buffer.from(await page.evaluate(async () => Array.from((await import('./core/prediction-sample.js')).samplePdf())));

  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const p2 = await ctx2.newPage();
  observe(p2);
  await p2.goto(link);
  await p2.setInputFiles('#local-paper', { name: 'copy.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([bytes, Buffer.from(' ')]) });
  await p2.waitForFunction(() => document.querySelector('#intake')?.textContent.includes('Different file'));

  await p2.setInputFiles('#local-paper', { name: 'orig.pdf', mimeType: 'application/pdf', buffer: bytes });
  await p2.locator('dialog.prediction').waitFor();
  assert.equal(await p2.locator('.prediction-mark').count(), 0);
  await p2.getByRole('radio', { name: 'Kite' }).check();
  await p2.getByRole('button', { name: 'Lock in my guess' }).click();
  await p2.getByText('Kite is lower.', { exact: true }).waitFor();
  await p2.getByText('0.5 kWh', { exact: true }).waitFor();
  await p2.setViewportSize({ width: 320, height: 900 });
  assert.ok(await p2.locator('dialog.prediction').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.equal(new URL(p2.url()).hash, '');

  await p2.getByText('Forget this file', { exact: true }).click();
  await p2.locator('dialog.prediction').waitFor({ state: 'detached' });
  assert.equal(await p2.evaluate(async sha => !!await (await import('./store.js')).get('papers', sha), new URL(link).hash.split('/')[2]),false);
  await p2.reload();
  const sha = new URL(link).hash.split('/')[2];
  const exists = await p2.evaluate(async sha => !!(await (await import('./store.js')).get('papers', sha)), sha);
  assert.equal(exists, false);
  await p2.setInputFiles('#local-paper', {
    name: 'revision.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.concat([bytes, Buffer.from(' ')])
  });
  await p2.locator('dialog.prediction').waitFor();
  await p2.keyboard.press('Escape');
  await p2.locator('dialog.prediction').waitFor({ state: 'detached' });

  const tampered = link.replace(/[a-f0-9]+$/, m => m.slice(0, -1) + (m.slice(-1) === 'a' ? 'b' : 'a'));
  const p3 = await ctx2.newPage();
  observe(p3);
  await p3.goto(tampered);
  await p3.setInputFiles('#local-paper', { name: 'orig.pdf', mimeType: 'application/pdf', buffer: bytes });
  await p3.waitForFunction(() => document.querySelector('#intake')?.textContent.includes('question has changed'));

  await page.getByText('Try another condition', { exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.prediction-mark'));
  await page.getByRole('radio', { name: 'Kite' }).check();
  await page.getByRole('button', { name: 'Lock in my guess' }).click();
  await page.getByText('Cedar is lower.', { exact: true }).waitFor();
  await page.getByText('0.4 kWh', { exact: true }).waitFor();

  {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    ctx.setDefaultTimeout(8000);
    const paper = await ctx.newPage();
    observe(paper);
    await paper.goto(base);

    // Test 1: Upload invalid bytes
    await paper.setInputFiles('#local-paper', {
      name: 'invalid.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('not a real pdf')
    });
    await paper.waitForFunction(() => document.querySelector('#intake').textContent.includes('Choose a PDF'));

    // Test 2: Create and upload valid PDF
    const maker = await ctx.newPage();
    await maker.setContent(`
      <!DOCTYPE html>
      <html lang="en">
      <body>
        <div>Table 5. Mean absolute error in kWh for the same 48 offices in June.</div>
        <div>
          <span style="display:inline-block;width:150px;text-align:left;font:12px Arial;">Split</span>
          <span style="display:inline-block;width:150px;text-align:left;font:12px Arial;">Method</span>
          <span style="display:inline-block;width:150px;text-align:left;font:12px Arial;">MAE (kWh)</span>
        </div>
        <div>
          <span style="display:inline-block;width:150px;text-align:left;font:12px Arial;">Test</span>
          <span style="display:inline-block;width:150px;text-align:left;font:12px Arial;">Fern</span>
          <span style="display:inline-block;width:150px;text-align:left;font:12px Arial;">4.5</span>
        </div>
        <div>
          <span style="display:inline-block;width:150px;text-align:left;font:12px Arial;">Test</span>
          <span style="display:inline-block;width:150px;text-align:left;font:12px Arial;">Larch</span>
          <span style="display:inline-block;width:150px;text-align:left;font:12px Arial;">8.8</span>
        </div>
      </body>
      </html>
    `);
    const pdfBuffer = await maker.pdf();
    await maker.close();
    await paper.evaluate(bytesArray => {
      const el = document.querySelector('#local-paper');
      for (const array of [bytesArray, bytesArray]) {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(array)], 'other.pdf', { type: 'application/pdf' }));
        el.files = dt.files;
        el.dispatchEvent(new Event('change'));
      }
    }, Array.from(pdfBuffer));
    await paper.locator('dialog.prediction').waitFor();
    assert.equal(await paper.locator('dialog.prediction').count(), 1);
    await paper.keyboard.press('Escape');
    await paper.locator('dialog.prediction').waitFor({ state: 'detached' });

    await paper.setInputFiles('#local-paper', {
      name: 'Winner-Larch.pdf',
      mimeType: 'application/pdf',
      buffer: pdfBuffer
    });

    const dialog = paper.locator('dialog.prediction');
    await dialog.waitFor();
    const text = await dialog.innerText();
    assert.ok(!text.includes('4.5'));
    assert.ok(!text.includes('Winner-Larch'));
    await dialog.getByRole('radio', { name: 'Fern' }).check();
    await dialog.getByRole('button', { name: 'Lock in my guess' }).click();
    await dialog.getByText('Fern is lower.').waitFor();
    await dialog.getByText('4.3 kWh').waitFor();
    await dialog.getByRole('button', { name: 'Forget this file' }).click();
    await dialog.waitFor({ state: 'detached' });

    // Test 3: IndexedDB blocked page
    const blockedPage = await browser.newPage();
    observe(blockedPage);
    await blockedPage.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', {
        get() { throw new Error('Blocked'); }
      });
    });
    await blockedPage.goto(base);

    await blockedPage.click('#try-prediction');
    await blockedPage.locator('dialog.prediction').waitFor();
    await blockedPage.getByRole('button', { name: 'Skip to source' }).click();
    await blockedPage.locator('.paper-film').waitFor();
    await paper.uncheck('#allow-predictions');
    await paper.setInputFiles('#local-paper', {
      name: 'office.pdf',
      mimeType: 'application/pdf',
      buffer: pdfBuffer
    });
    await paper.locator('.paper-film').waitFor();
    assert.equal(await paper.locator('dialog.prediction').count(), 0);

    await blockedPage.close();
    await ctx.close();
    assert.equal(errors.length, 0, `errors: ${errors.join(', ')}`);
    assert.equal(externalReqs.length, 0, `external: ${externalReqs.join(', ')}`);
    console.log('PASS: two condition reversal, peer replay, changed file, tampering, independent office table, blocked storage and source marks');
  }
} finally {
  if (browser) await browser.close();
  if (server) server.close();
}
