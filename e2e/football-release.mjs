// Exercise only the unpacked application and its records. The local B evidence is supplied separately.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const project = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(project, 'acceptance', 'wx0015');
const archive = path.join(output, 'LivingPaper-WX0015.zip');
const zip = await fs.readFile(archive);
const tar = process.platform === 'win32' ? 'tar.exe' : 'tar';
const entries = execFileSync(tar, ['-tf', archive], { encoding:'utf8' }).trim().split(/\r?\n/);
const runtimeEntry = /^(README\.md|package\.json|server\.mjs|cases\/wx0015\/prepare_case\.py|public\/(index\.html|wx0015\.lpaper\.json|[a-z-]+\.css|((core|ui)\/)?[a-z0-9-]+\.js)|samples\/(index\.json|[a-z0-9.-]+\.lpaper\.json)|works\/0[1-5]-[a-z-]+\.lpaper\.json)$/;
assert.ok(entries.every(entry => runtimeEntry.test(entry)), 'Only app code, instructions and result records may ship');
assert.equal(new Set(entries).size, entries.length);
const works = entries.filter(entry => entry.startsWith('works/')).sort();
assert.equal(works.length, 5);
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'wx0015-release-'));
const privateB = path.join(project, 'cases', 'wx0015', 'local', 'SNGS-117.wxclip');
let browser, server;
try {
  execFileSync(tar, ['-xf', archive, '-C', temp]);
  assert.ok(!(await fs.readdir(temp)).includes('node_modules'));
  const entryURL = relative => pathToFileURL(path.join(temp, relative)).href;
  const { readPackage } = await import(entryURL('public/core/pkg.js'));
  const heads = [];
  for (const work of works) {
    const raw = await fs.readFile(path.join(temp, work), 'utf8');
    assert.doesNotMatch(raw, /data:(image|video)|[A-Z]:\\\\|Labels-GameState\.json|"(bbox_image|annotations|decoded_frame_probes|left_raw|right_raw)"\s*:/);
    const checked = await readPackage(raw);
    assert.equal(checked.ok, true, work);
    heads.push(checked.head.id);
  }
  const entry = await fs.readFile(path.join(temp, 'public', 'wx0015.lpaper.json'));
  assert.deepEqual(entry, await fs.readFile(path.join(temp, works[0])));
  const { createServer } = await import(entryURL('server.mjs'));
  server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ channel:'chrome', headless:true });
  const context = await browser.newContext({locale:'en-US'});
  const external = [], errors = [];
  await context.route(/^https?:\/\//, route => {
    const dest = new URL(route.request().url()).origin;
    if (dest === origin) return route.continue();
    external.push(dest);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(String(error)));
  const field = id => page.getByTestId(id);
  await page.goto(origin);
  await field('shelf-empty').waitFor();
  await page.goto(origin + '/#/football');
  await field('wx-source-file').waitFor();
  assert.equal(await field('version-id').innerText(), heads[0]);
  assert.equal(await field('wx-stage').count(), 0);
  const unavailable = await page.request.get(origin + '/cases/wx0015/local/SNGS-117.wxclip');
  assert.equal(unavailable.status(), 404);
  await page.getByRole('link', {name:'← Library', exact:true}).click();
  await field('import-file').setInputFiles(path.join(temp, works[3]));
  await page.locator('[data-testid=import-result][data-status=ok]').waitFor();
  await field('open-imported').click();
  await field('wx-status').waitFor();
  assert.match(await field('wx-status').innerText(), /Not reproduced on this clip/);
  assert.equal(await field('version-id').innerText(), heads[3]);
  await page.getByText('Inspect and recheck the target clip', {exact:true}).click();
  assert.equal(await field('wx-check-result').isEnabled(), false);
  await field('wx-check-file').setInputFiles(privateB);
  await field('wx-check-result').click();
  await page.locator('[data-testid=wx-check-status][data-state=consistent]').waitFor();
  const message = await field('wx-check-status').innerText();
  assert.match(message, /12 gaps, 16 interior frames/);
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  const receipt = {checkedAt:new Date().toISOString(), archive:path.basename(archive),
    sha256:createHash('sha256').update(zip).digest('hex'), bytes:zip.length, entryCount:entries.length,
    verifiedWorkHeads:heads, launch:'Unpacked app in an empty temporary directory, no node_modules, new Chrome context',
    privateAssetsInArchive:0, outsideRequestCount:external.length, pageErrors:errors,
    separatelyBoundTarget:'SNGS-117', signedVerdict:'not-reproduced', recomputation:message};
  await fs.writeFile(path.join(output, 'portable-release-check.json'), JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify(receipt,null,2));
} finally {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
  const [actual, parent] = await Promise.all([fs.realpath(temp), fs.realpath(os.tmpdir())]);
  if (path.dirname(actual) === parent && path.basename(actual).startsWith('wx0015-release-'))
    await fs.rm(actual, {recursive:true, force:true, maxRetries:3, retryDelay:100});
}
