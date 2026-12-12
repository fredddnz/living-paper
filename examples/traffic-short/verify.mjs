// Re-evaluate the saved decisions with Living Paper's original engine.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {execute} from '../../public/core/model.js';
import {braessTemplate} from '../../public/core/templates.js';

const read = v => JSON.parse(readFileSync(new URL('./'+v+'.json', import.meta.url)));
const predictions = [read('gpt-6.3-astra'), read('gpt-6.2-astra')];
const spec = braessTemplate();
const decisions = new Map();
for(let N=100; N<=4000; N+=100){
  const r = execute(spec,{N},{trace:false});
  assert.equal(r.status,'ok');
  const {T_old:closed,T_new:open,delta} = r.outputs;
  const choice = delta<0?'OPEN':delta>0?'CLOSE':'TIE';
  decisions.set(N,{cars:N,closed,open,choice});
  for(const m of predictions){
    const action = N<m.threshold ? m.below : N>m.threshold ? m.above : 'TIE';
    assert.equal(action,choice,'policy at N='+N);
  }
}
const result=[4000,2000,3000].map(N=>decisions.get(N));
for(const m of predictions) assert.deepEqual(m.cases,result);
console.log(JSON.stringify(result));
