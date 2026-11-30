// Rights-cleared film-room browser checks. No research material or internet access.
// node e2e/football-player.mjs [--channel=msedge] | --serve (a localhost fixture for visual inspection).
// The sole MP4 is synthetic: ffmpeg -f lavfi -i "nullsrc=s=320x180:r=5,geq=lum=16+12*N:cb=128:cr=128"
//   -frames:v 12 -c:v libx264 -crf 15 -g 6 -bf 2 -pix_fmt yuv420p -movflags +faststart football-player-gray-test.mp4
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const harness = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Film room · synthetic inspection</title><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/football-player.css"></head>
<body><main id="app"><p class="eyebrow">Living Paper &nbsp;/&nbsp; Synthetic test film</p><div id="fixture"></div></main>
<script type="module">
import { mountFootballPlayer } from '/ui/football-player.js';
const options=new URLSearchParams(location.search), kind=options.get('kind')||'jpeg-sequence', empty=options.has('empty');
const mp4=kind==='mp4', width=mp4?320:640,height=mp4?180:360,fps=5,length=12;
const bytes=mp4 ? await (await fetch('/gray.mp4')).blob():null, blobLog=[], revocations=[];
const make=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL);
URL.createObjectURL=b=>{const u=make(b);blobLog.push(u);return u;};URL.revokeObjectURL=u=>{revocations.push(u);revoke(u);};
const points=((f)=>[width*.60+(f-5)*3,height*.63]);
function getGap(left,right) {
 const frames=Array.from({length:right-left-1},(_,i)=>{const f=left+i+1,r=points(f);
 const linear=[r[0]+10,r[1]],full=[r[0]-(width*.48),r[1]-height*.30];
 return {frame:f,image_id:'SYNTH-TEST-'+f,reference:r,linear,full,linear_error_px:10,full_error_px:Math.hypot(full[0]-r[0],full[1]-r[1]),verdict:'linear_only'};});
 return {left,right,left_raw:[frames[0].reference[0]-15,frames[0].reference[1]-7],
 right_raw:[frames[0].reference[0]+35,frames[0].reference[1]+7],frames};
}
function sequence(f) {
 const c=document.createElement('canvas');c.width=width;c.height=height;const g=c.getContext('2d');
 // Entire illustration drawn here with simple geometric shapes; never derived from football footage.
 for(let x=0;x<width;x+=width/10){g.fillStyle=Math.round(x/(width/10))%2?'#527956':'#5e855f';g.fillRect(x,0,width/10+1,height);}
 g.strokeStyle='#bbceac';g.lineWidth=2;g.strokeRect(20,20,width-40,height-40);
 g.beginPath();g.moveTo(width/2,20);g.lineTo(width/2,height-20);g.stroke();
 g.beginPath();g.arc(width/2,height/2,50,0,2*Math.PI);g.stroke();
 g.strokeRect(20,90,70,height-180);g.strokeRect(width-90,90,70,height-180);
 for(let i=0;i<9;i++){let x=65+(i*69+f*(i%3+1))%(width-100), y=60+(i*43)%(height-100);
 g.fillStyle='rgba(26,47,32,.5)';g.beginPath();g.ellipse(x+3,y+3,8,4,.4,0,2*Math.PI);g.fill();
 g.fillStyle=i%2?'#e8b373':'#bddeef';g.beginPath();g.arc(x,y,5,0,2*Math.PI);g.fill();}
 const [bx,by]=points(f);g.beginPath();g.arc(bx,by,3,0,2*Math.PI);g.fillStyle='white';g.fill();g.strokeStyle='#182c20';g.lineWidth=1;g.stroke();
 g.fillStyle='rgb('+f*18+',40,80)';g.fillRect(0,0,14,14);
 g.fillStyle='#203629';g.fillRect(30,26,114,24);g.fillStyle='#f6f7e6';g.font='12px monospace';g.fillText('TEST / F'+String(f).padStart(2,'0'),39,42);
 return new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.97));
}
const frames=new Map();const media={kind,width,height,fps,length,blob:bytes,frameBlob:async f=>{
 if(options.has('broken'))return new Blob(['damaged'],{type:'image/jpeg'});
 if(options.has('slow')&&f===7)await new Promise(r=>setTimeout(r,200));
 if(!frames.has(f))frames.set(f,sequence(f));return frames.get(f);}};
window.events=[];window.urls={blobLog,revocations};window.cleanup=mountFootballPlayer(document.querySelector('#fixture'),{
 clip:{binding:{clip:'FICTIONAL-01',split:'Synthetic'},media},gaps:empty?[]:[getGap(4,6),getGap(8,11)],initialFrame:5,
 excluded:{unknown_rows:2},onReveal:e=>window.events.push(e ? {frame:e.detail.frame,guess:e.guess}:null)});
</script></body></html>`;

const routes = new Map([
 ['/styles.css',['../public/styles.css','text/css']],['/football-player.css',['../public/football-player.css','text/css']],
 ['/ui/dom.js',['../public/ui/dom.js','text/javascript']],['/ui/football-player.js',['../public/ui/football-player.js','text/javascript']],
 ['/gray.mp4',['./football-player-gray-test.mp4','video/mp4']]
]);
const serve = http.createServer(async(req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname;
 if (p==='/') {res.writeHead(200,{'content-type':'text/html;charset=utf-8'});res.end(harness);return;}
 const f=routes.get(p);
 if(!f) {res.writeHead(p==='/favicon.ico'?204:404);res.end();return;}
 try {const body=await readFile(new URL(f[0],import.meta.url));res.writeHead(200,{'content-type':f[1]});res.end(body);}
 catch {res.writeHead(500);res.end();}
});
await new Promise(r=>serve.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+serve.address().port;
if(process.argv.includes('--serve')) {
 console.log(base);await new Promise(r=>{process.once('SIGINT',r);process.once('SIGTERM',r);});serve.close();
} else {
 let browser;
 try {
  const channel=process.argv.find(s=>s.startsWith('--channel='))?.slice(10)||'chrome';
  browser=await chromium.launch({channel,headless:true,args:['--disable-background-networking']});
  const context=await browser.newContext({viewport:{width:1040,height:850},deviceScaleFactor:1.5});
  const errors=[], network=[];
  await context.route('**/*',route=>{
    if(route.request().url().startsWith(base+'/')||route.request().url().startsWith('blob:'))return route.continue();
    network.push(route.request().url());return route.abort();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
  const el=id=>page.getByTestId('wx-'+id);
  const ready=n=>page.waitForFunction(n=>document.querySelector('[data-testid=wx-stage]')?.dataset.displayedFrame===String(n),n);
  const go=async (f)=>{await el('frame').fill(String(f));await el('frame').press('Enter');await ready(f);};
  const pixel=()=>el('full-surface').locator('canvas').evaluate(c=>Array.from(c.getContext('2d').getImageData(4,4,1,1).data).slice(0,3));
  const events=()=>page.evaluate(()=>window.events);
  await page.goto(base+'/?slow');await ready(5);
  await el('gap').hover();await el('gap').focus();await el('gap').press('Escape');
  assert.ok(!(await el('evidence').isVisible()));assert.equal(await el('evidence').textContent(),'');
  assert.equal(await el('stage').locator('[data-marker],[data-scoring-radius]').count(),0);
  const offered=await el('gap').locator('option').allTextContents();
  assert.deepEqual(offered,['Frames 4 → 6  ·  1 missing','Frames 8 → 11  ·  2 missing']);
  assert.ok(!/SYNTH-TEST|Only the line|Outside crop|Scoring ring/.test(await page.locator('body').innerText()));
  await el('anchor-left').click();await ready(4);
  assert.deepEqual(await el('stage').locator('[data-marker]').evaluateAll(ns=>ns.map(n=>n.dataset.marker)),['left']);
  assert.match(await el('stage').innerText(),/Previous raw.*source pixels/);
  await el('anchor-right').click();await ready(6);
  assert.deepEqual(await el('stage').locator('[data-marker]').evaluateAll(ns=>ns.map(n=>n.dataset.marker)),['right']);
  await el('return').click();await ready(5);
  assert.equal(await el('stage').locator('[data-marker],[data-scoring-radius]').count(),0);
  await el('guess-line').click();assert.ok(!(await el('evidence').isVisible()));
  assert.equal(await el('guess-full').isDisabled(),true);await el('reveal').click();
  assert.match(await el('evidence').innerText(),/Only the line hits/);
  assert.equal(await el('evidence').locator('tbody [data-source=linear] td').nth(3).textContent(),'10');
  assert.match(await el('evidence').innerText(),/unknown rows \(2\)/);
  assert.deepEqual((await events()).at(-1),{frame:5,guess:{method:'line'}});
  assert.equal(await el('full-surface').locator('[data-marker]').count(),5);
  assert.equal(await el('full-surface').locator('[data-scoring-radius="20"]').getAttribute('r'),'20');
  assert.equal(await el('crop-surface').locator('[data-marker=full]').count(),0);
  assert.match(await el('stage').innerText(),/Outside crop: BR-26s-Full/);
  await el('overlay').click();assert.equal(await el('stage').locator('[data-marker],[data-scoring-radius]').count(),0);
  assert.ok(await el('crop-surface').isVisible());assert.ok(await el('evidence').isVisible());
  await el('overlay').click();assert.equal(await el('full-surface').locator('[data-marker]').count(),5);
  await el('crop-view').click();
  assert.equal(await el('crop-view').getAttribute('aria-pressed'),'true');
  assert.ok(await el('full-surface').isVisible());
  const rgb=await pixel();assert.ok(Math.abs(rgb[0]-90)<6,'JPEG pixel belongs to F5: '+rgb);
  await el('stage').focus();await page.keyboard.press('ArrowRight');await ready(6);
  assert.ok(!(await el('evidence').isVisible()));assert.equal((await events()).at(-1),null);
  await el('return').click();await ready(5);
  await page.setViewportSize({width:390,height:740});
  const surface=await el('full-surface').boundingBox();
  await el('full-surface').click({position:{x:surface.width/2,y:surface.height/2}});
  await el('reveal').click();const mark=(await events()).at(-1).guess.point;
  assert.ok(Math.abs(mark[0]-320)<2 && Math.abs(mark[1]-180)<2,'screen pin maps into source pixels: '+mark);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile without page overflow');
  await el('gap').selectOption('8:11');await ready(9);assert.ok(!(await el('evidence').isVisible()));
  await el('target').selectOption('10');await ready(10);await el('reveal').click();
  assert.deepEqual((await events()).at(-1),{frame:10,guess:null});
  await el('play').click();
  await page.waitForFunction(()=>document.querySelector('[data-testid=wx-player]').dataset.playing==='false');
  await ready(10);assert.ok(!(await el('evidence').isVisible()));
  // Request a slow decode followed by a fast seek; the old bitmap must not win the race.
  await el('frame').fill('7');await el('frame').press('Enter');await go(5);
  await page.waitForTimeout(280);await ready(5);
  await go(1);assert.ok(Math.abs((await pixel())[0]-18)<6);
  await go(12);assert.ok(Math.abs((await pixel())[0]-216)<6);
  console.log('PASS: JPEG source pixels; blind menu, guess and reveal; complete numerical evidence; off-crop disclosure; keyboard, mobile pin, multi-frame selection, context stop and stale-load cancellation.');
  await page.goto(base+'/?kind=mp4');await ready(5);
  for (const f of [1,2,5,6,10,12]) {
   await go(f);const color=await pixel(),expected=(12*(f-1))*255/219;
   assert.ok(color.every(v=>Math.abs(v-expected)<5),'MP4 decoded F'+f+'; expected grey '+expected+'; saw '+color);
  }
  await go(5);await el('play').click();
  await page.waitForFunction(()=>document.querySelector('[data-testid=wx-player]').dataset.playing==='false');
  await ready(5);assert.ok(Math.abs((await pixel())[0]-56)<5,'MP4 stops on the actual F5 picture');
  await el('guess-full').click();await el('reveal').click();
  assert.equal((await events()).at(-1).guess.method,'full');
  await page.evaluate(()=>{window.cleanup();window.cleanup();});assert.equal(await el('player').count(),0);
  assert.deepEqual(await page.evaluate(()=>({made:window.urls.blobLog.length,freed:window.urls.revocations.length,
    same:window.urls.blobLog[0]===window.urls.revocations[0]})),{made:1,freed:1,same:true});
  console.log('PASS: H.264 MP4 frame 1, adjacent frames and final frame checked against actual decoded pixels; native context playback returns to requested frame; object URL revoked exactly once.');
  await page.goto(base+'/?empty');await ready(5);assert.match(await el('empty').textContent(),/Insufficient evidence/);
  assert.equal(await el('reveal').count(),0);await el('prev').click();await ready(4);
  await page.goto(base+'/?broken');await el('player-status').getByText(/Frame unavailable/).waitFor();
  assert.ok(await el('reveal').isDisabled());assert.ok(!(await el('evidence').isVisible()));
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log('PASS: no windows still permits raw playback; unreadable source withholds evidence; no page errors or external browser requests.');
 } finally { if(browser)await browser.close();await new Promise(r=>serve.close(r)); }
}
