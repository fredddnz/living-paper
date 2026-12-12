import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const html = fs.readFileSync('out/Auckland2040.html', 'utf8');
const harness = `<script>
const pick=id=>document.getElementById(id), events=[];
function check(ok){events.push(ok?'pass':'FAIL')}
const active=()=>document.querySelector('.row[aria-pressed="true"]');
check(pick("pick").textContent==='Bus tunnel');
pick('stress').selectedIndex=1;pick('stress').dispatchEvent(new Event('input'));
check(pick("pick").textContent==='Road tunnel' && active().textContent.includes("13,157"));
pick('stress').selectedIndex=2;pick('stress').dispatchEvent(new Event('input'));
check(active().textContent.includes('14,000'));
for(let i=0;i<4;i++){const q=document.querySelectorAll('.row')[i];q.click();check(active()===q)}
pick('people').value=18000;pick('people').dispatchEvent(new Event('input'));
pick('dispatch').click();check(pick('peopleO').value==='18,000'&&!pick('dispatch').checked);
pick("explain").click();check(pick('info').open);pick('dismiss').click();pick("pause").click();
check(pick('pause').textContent==='Resume');
pick('watch').click();check(pick('film').open);pick('stop').click();pick("reset").click();
check(pick('pick').textContent==='Bus tunnel'&&pick('peopleO').value==='14,000');
pick('challenge').click();check(pick('pair').textContent.includes('13,834')&&pick('gap').textContent.includes('8 fewer'));
pick('ferryShare').value=0;pick('ferryShare').dispatchEvent(new Event('input'));check(pick('pair').textContent.includes('13,323'));
pick('ferryShare').value=13;pick('ferryShare').dispatchEvent(new Event('input'));check(pick('gap').textContent.includes('34 more'));
pick('reset').click();check(pick('ferryShare').value==='12');
document.body.setAttribute("data-probe",events.join(','));
</script>`;
fs.writeFileSync('out/test-local.html', html + harness);
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const r = spawnSync(
  chrome,
  [
    '--headless=new',
    '--no-first-run',
    '--disable-background-networking',
    '--user-data-dir=' + path.resolve('out/qa-' + process.pid),
    '--dump-dom',
    'file:///' + path.resolve('out/test-local.html').replaceAll('\\', '/'),
  ],
  { windowsHide: true, encoding: 'utf8', timeout: 50000, maxBuffer: 8e6 },
);
const test = r.stdout.match(/data-probe="([a-zA-Z,]+)"/)?.[1];
console.log(test);
assert.equal(test, Array(16).fill('pass').join(','));
