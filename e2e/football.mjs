// Licensed media is read by the browser from a file picker. Only packages and numeric receipts are saved.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from '../server.mjs';
import { readPackage } from '../public/core/pkg.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const channel = process.argv.find(a => a.startsWith('--channel='))?.slice(10) || 'chrome';
const out = path.join(root, 'acceptance', channel === 'chrome' ? 'wx0015' : 'wx0015-' + channel);
const pack = id => path.join(root, 'cases', 'wx0015', 'local', id + '.wxclip');
const A = pack('SNGS-021'), B = pack('SNGS-117'), C = pack('SNGS-118');
const profileDir = await fs.mkdtemp(path.join(os.tmpdir(), 'living-paper-wx-'));
const server = createServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const profiles = [], receipts = [], errors = [], external = [];
const selector = (page, name) => page.getByTestId(name);
const textOf = (page, name) => selector(page,name).innerText();
function ok(step, condition, detail) {
  assert.ok(condition, step + (detail === undefined ? '' : ' — ' + JSON.stringify(detail)));
  receipts.push({step,...(detail === undefined ? {} : {observed:detail})});
  console.log('PASS ' + step);
}
async function profile(role) {
  const context = await chromium.launchPersistentContext(path.join(profileDir,role), {
    channel, headless:true, locale:'en-US', viewport:{width:1280,height:950}, acceptDownloads:true,
  });
  profiles.push(context);
  await context.route(/^https?:\/\//, route => {
    if (new URL(route.request().url()).origin === base) return route.continue();
    external.push(new URL(route.request().url()).origin);
    return route.abort();
  });
  const page=context.pages()[0] || await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(base);
  await selector(page,'new-blank').waitFor();
  ok(role+' starts with an empty library',await selector(page,'shelf-empty').count()===1);
  await selector(page,'identity').click();
  await selector(page,'ask-input').fill(role === 'Publisher' ? 'WX0015 case editor' : 'Research relay · '+role);
  await selector(page,'ask-ok').click();
  await page.waitForFunction(()=>document.querySelector('#identity')?.dataset.name?.length>0);
  return page;
}
async function bind(page,id,file) {
  await selector(page,id).setInputFiles(file);
}
async function imported(page,file) {
  await selector(page,'import-file').setInputFiles(file);
  await page.locator('[data-testid=import-result][data-status=ok]').waitFor();
  await selector(page,'open-imported').click();
  await selector(page,'wx-work').waitFor();
}
async function exported(page,name) {
  const [download] = await Promise.all([page.waitForEvent('download'),selector(page,'wx-export').click()]);
  const destination=path.join(out,name+'.lpaper.json');
  await download.saveAs(destination);
  const raw=await fs.readFile(destination,'utf8');
  const report=await readPackage(raw);
  ok(name+' export validates',report.ok,report.ok ? report.head.id : report.problems);
  ok(name+' package contains no footage, source frame arrays or workstation path',
    !/data:(image|video)|[A-Z]:\\\\|Labels-GameState\.json|"(bbox_image|annotations|decoded_frame_probes|left_raw|right_raw)"\s*:/.test(raw) && raw.length<150000,
    {bytes:Buffer.byteLength(raw)});
  return destination;
}
async function atStage(page,stage) {
  await page.locator('[data-testid=wx-work][data-stage='+stage+']').waitFor();
}
async function summary(page,wanted) {
  await page.waitForFunction(wanted=>Object.entries(wanted).every(([k,v]) =>
    document.querySelector('[data-testid="wx-stat-'+k+'"]')?.textContent.trim()===String(v)),wanted);
  return Object.fromEntries(await Promise.all(Object.keys(wanted).map(async k=>[k,Number(await textOf(page,'wx-stat-'+k))])));
}
const aStats={gaps:48,frames:65,both:3,full_only:27,linear_only:1,neither:34,full_hits:30,linear_hits:4,full_win_gaps:17,tied_gaps:30,linear_win_gaps:1};
const bStats={gaps:12,frames:16,both:3,full_only:3,linear_only:0,neither:10,full_hits:6,linear_hits:3,full_win_gaps:3,tied_gaps:9,linear_win_gaps:0};
const cStats={gaps:20,frames:26,both:2,full_only:7,linear_only:1,neither:16,full_hits:9,linear_hits:3,full_win_gaps:6,tied_gaps:13,linear_win_gaps:1};

try {
  const author=await profile('Publisher');
  ok('Library offers the football authoring entry',await selector(author,'wx-create').count()===1);
  await fs.mkdir(out,{recursive:true});
  await selector(author,'wx-create').click();
  await bind(author,'wx-author-file',path.join(root,'e2e','football-player-gray-test.mp4'));
  await author.locator('[data-testid=wx-author-status][data-state=missing]').waitFor();
  ok('Media alone previews locally and cannot publish a scored study',!await selector(author,'wx-publish').isEnabled() && await author.locator('video').count()===1);
  await bind(author,'wx-author-file',A);
  await selector(author,'wx-publish').click();
  await atStage(author,'work');
  const release=await exported(author,'01-author-work');

  const reader=await profile('Reader');
  await imported(reader,release);
  ok('Fresh reader sees required original binding and no scored frames',
    (await textOf(reader,'wx-binding')).includes('SNGS-021') && !(await selector(reader,'wx-evidence').count()));
  await reader.getByText('The original paper and its detector comparison',{exact:true}).click();
  ok('A reader can supply the original manuscript to inspect its tables',await selector(reader,'wx-paper-file').count()===1);
  await selector(reader,'wx-paper-file').setInputFiles({name:'unrelated.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nunrelated')});
  await reader.locator('[data-testid=wx-paper-status][data-state=error]').waitFor();
  const manuscript = process.env.WX_PAPER_PDF;
  if (!manuscript) throw new Error('Set WX_PAPER_PDF to your licensed local copy of the WX0015 paper for the full football relay.');
  await bind(reader,'wx-paper-file',manuscript);
  await reader.locator('[data-testid=wx-paper-status][data-state=ready]').waitFor();
  ok('The matched manuscript opens its two original tables from a local PDF',
    (await selector(reader,'wx-table2').getAttribute('href')).endsWith('#page=8') && (await selector(reader,'wx-table4').getAttribute('href')).endsWith('#page=9'));
  await reader.getByText('The original paper and its detector comparison',{exact:true}).click();
  const damaged=path.join(profileDir,'damaged.wxclip');
  await fs.copyFile(A,damaged);
  const handle=await fs.open(damaged,'r+');
  try { const pos=(await handle.stat()).size-1, byte=Buffer.alloc(1); await handle.read(byte,0,1,pos);byte[0]^=1;await handle.write(byte,0,1,pos); } finally { await handle.close(); }
  await bind(reader,'wx-source-file',damaged);
  await reader.locator('[data-testid=wx-bind-status][data-state=error]').waitFor();
  ok('A one-byte change is rejected before scoring',await selector(reader,'wx-stage').count()===0);
  await bind(reader,'wx-source-file',A);
  await selector(reader,'wx-reveal').waitFor();
  await reader.waitForFunction(()=>document.querySelector('[data-testid=wx-stage]')?.dataset.displayedFrame==='208');
  await selector(reader,'wx-play').click();
  await reader.waitForFunction(()=>document.querySelector('[data-testid=wx-player]')?.dataset.playing==='true');
  await reader.waitForFunction(()=>document.querySelector('[data-testid=wx-player]')?.dataset.playing==='false' &&
    document.querySelector('[data-testid=wx-stage]')?.dataset.displayedFrame==='208');
  ok('Real MP4 context playback stops at source frame 208 before reveal',!await selector(reader,'wx-evidence').isVisible());
  ok('Answers are hidden before choosing or revealing',!await selector(reader,'wx-evidence').isVisible());
  await selector(reader,'wx-guess-line').click();
  await selector(reader,'wx-reveal').click();
  const ev=await textOf(reader,'wx-evidence');
  ok('Frame 208 comes from the bound film and has the two measured errors',
    ev.includes('119.36') && ev.includes('12.93') && ev.includes('208'));
  ok('A clip-wide scan scores every short gap',true,await summary(reader,aStats));
  await selector(reader,'wx-gap').selectOption('480:482'); await selector(reader,'wx-reveal').click();
  const reversed=await textOf(reader,'wx-evidence');
  ok('The second one-frame gap reverses the outcome',reversed.includes('2.98') && reversed.includes('179.89'));
  await reader.getByText('Change the challenge condition',{exact:true}).click();
  await selector(reader,'wx-max').fill('1');await selector(reader,'wx-step').fill('20');
  ok('An edited condition cannot sign or display the previous whole-clip score',
    !await selector(reader,'wx-sign-finding').isVisible() && !await selector(reader,'wx-summary').isVisible());
  await selector(reader,'wx-apply-rule').click();await selector(reader,'wx-show-totals').click();
  ok('Applying an observable endpoint-step filter recomputes the clip',true,await summary(reader,{gaps:19,frames:19,full_hits:6,linear_hits:3}));
  await selector(reader,'wx-max').fill('100');await selector(reader,'wx-min').fill('100');await selector(reader,'wx-apply-rule').click();
  ok('A filter matching no frames explicitly yields insufficient evidence',(await textOf(reader,'wx-summary')).includes('Insufficient evidence'),await summary(reader,{gaps:0,frames:0}));
  await selector(reader,'wx-min').fill('1');await selector(reader,'wx-max').fill('3');await selector(reader,'wx-step').fill('');await selector(reader,'wx-apply-rule').click();
  await selector(reader,'wx-gap').selectOption('207:209'); await selector(reader,'wx-guess-line').click(); await selector(reader,'wx-reveal').click();
  await selector(reader,'wx-finding-scope').fill('In SNGS-021 at frame 208, the line hits and Full misses the 20 px circle.');
  await selector(reader,'wx-finding-conjecture').fill('Another clip contains a 1–3-frame gap where the line wins.');
  await selector(reader,'wx-sign-finding').click();
  await atStage(reader,'finding');
  const finding=await exported(reader,'02-reader-finding');

  const verifier=await profile('Verifier');
  await imported(verifier,finding);
  ok('Imported results cannot authorize an independent replay',!(await selector(verifier,'wx-replay').isEnabled()));
  await bind(verifier,'wx-source-file',B);
  await verifier.locator('[data-testid=wx-bind-status][data-state=error]').waitFor();
  ok('Original replay rejects another valid clip',!await selector(verifier,'wx-replay').isEnabled());
  await bind(verifier,'wx-source-file',A);
  await selector(verifier,'wx-replay').click();
  await atStage(verifier,'replay');
  ok('A independently reproduces', (await textOf(verifier,'wx-status')).includes('Reproduced on the original clip'),await summary(verifier,aStats));
  await exported(verifier,'03-independent-replay');
  await bind(verifier,'wx-repeat-file',A);
  await verifier.locator('[data-testid=wx-target-status][data-state=error]').waitFor();
  ok('Reusing A is rejected as a cross-video test',!await selector(verifier,'wx-lock').isEnabled());
  await bind(verifier,'wx-repeat-file',B);
  await selector(verifier,'wx-lock').click();
  await selector(verifier,'wx-locked').waitFor();
  ok('B is locked with the inherited rule before any B outcome is shown',
    (await textOf(verifier,'wx-locked')).includes('SNGS-117') && !await selector(verifier,'wx-target-result').count());
  const lockId=await selector(verifier,'wx-locked').getAttribute('data-lock-id');
  await verifier.reload();
  await bind(verifier,'wx-repeat-file',B);
  await selector(verifier,'wx-locked').waitFor();
  ok('The same unscored target lock survives refresh and rebinding',!!lockId && (await selector(verifier,'wx-locked').getAttribute('data-lock-id'))===lockId);
  await selector(verifier,'wx-run-repeat').click();
  await atStage(verifier,'repeat');
  ok('B retains a separately signed negative repeat',(await textOf(verifier,'wx-status')).includes('Not reproduced on this clip'),await summary(verifier,bStats));
  const negative=await exported(verifier,'04-cross-video-not-reproduced');
  const check=await readPackage(await fs.readFile(negative,'utf8'));
  ok('Four generations preserve the three bylines and independent parent links',check.lineage.length===4,
    check.lineage.map(v=>({id:v.id,parent:v.body.parentId,by:v.body.publisher.name})));
  await bind(verifier,'wx-repeat-file',C);
  await selector(verifier,'wx-selection').selectOption('post-hoc');
  await selector(verifier,'wx-lock').click();await selector(verifier,'wx-locked').waitFor();await selector(verifier,'wx-run-repeat').click();
  await atStage(verifier,'repeat');
  await verifier.getByText('SNGS-118 / Cross-video retest',{exact:true}).waitFor();
  ok('An explicitly post-hoc second external clip preserves its positive outcome',
    (await textOf(verifier,'wx-status')).includes('Reproduced on this clip'),await summary(verifier,cStats));
  await exported(verifier,'05-post-hoc-positive');

  const recipient=await profile('Recipient');
  await imported(recipient,negative);
  ok('A fourth empty profile can open B as a recorded result', (await textOf(recipient,'wx-status')).includes('Not reproduced on this clip'));
  ok('An imported verification does not unlock a local retest',!await selector(recipient,'wx-repeat-file').count());
  await recipient.getByText('Inspect and recheck the target clip',{exact:true}).click();
  await bind(recipient,'wx-check-file',B);
  await selector(recipient,'wx-check-result').click();
  await recipient.locator('[data-testid=wx-check-status][data-state=consistent]').waitFor();
  ok('Fourth profile independently confirms the negative record from B source bytes',(await textOf(recipient,'wx-check-status')).includes('12 gaps'));
  await selector(recipient,'wx-gap').selectOption('288:290');
  await recipient.waitForFunction(()=>document.querySelector('[data-testid=wx-stage]')?.dataset.displayedFrame==='289');
  await selector(recipient,'wx-reveal').click();
  const jpeg=await textOf(recipient,'wx-evidence');
  ok('The external JPEG sequence displays the bound real frame and its scores',jpeg.includes('2.64') && jpeg.includes('48.77'));
  await recipient.getByText('Version history · 4',{exact:true}).click();
  await selector(recipient,'wx-lineage').click();
  await selector(recipient,'lineage').waitFor();
  ok('The shared lineage page shows all four empirical generations',await recipient.locator('[data-testid^=gen-]').count()===4);
  await selector(recipient,'diff-4').click();await selector(recipient,'diff-table').waitFor();
  const diff=await textOf(recipient,'diff-table');
  ok('Comparing the replay and external retest identifies both source clips and the negative outcome',
    diff.includes('SNGS-021') && diff.includes('SNGS-117') && diff.includes('not-reproduced'));
  ok('Raw case folder is absent from the static app',(await recipient.request.get(base+'/cases/wx0015/local/SNGS-021.wxclip')).status()===404);
  ok('Browser relay used no external origins and raised no page errors',errors.length===0 && external.length===0,{errors,external});
  const report={date:new Date().toISOString(),browser:channel,profiles:profiles.length,roles:'automated independent persistent browser profiles',checks:receipts};
  await fs.writeFile(path.join(out,'relay-results.json'),JSON.stringify(report,null,2)+'\n');
  if(process.argv.includes('--publish-sample')) {
    await fs.copyFile(release,path.join(root,'public','wx0015.lpaper.json'));
  }
  console.log('Football relay complete: '+receipts.length+' checks.');
} finally {
  await Promise.allSettled(profiles.map(context=>context.close()));
  await new Promise(resolve=>server.close(resolve));
  // The temp directory was exclusively allocated above and contains only these isolated profiles and a test copy.
  if(path.dirname(profileDir)===os.tmpdir() && path.basename(profileDir).startsWith('living-paper-wx-'))
    await fs.rm(profileDir,{recursive:true,force:true,maxRetries:3,retryDelay:150});
}
