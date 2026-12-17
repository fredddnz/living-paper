'use strict';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createModel} from '../server/public-model.mjs';

const QUOTE='The recorded outcome was mobility.';
const BASE='http://127.0.0.1:8100';
const paper={id:'a'.repeat(64),title:'Annual report',mode:'excerpts',pages:[{page:1,text:QUOTE}]};
function harness({tokens={count:48},quote=QUOTE,page=1,readFull}={}) {
  const calls=[];
  const fetchImpl=async(url,opts)=>{
    calls.push({url,body:JSON.parse(opts.body)});
    if(url===BASE+'/tokenize') return Response.json(tokens);
    assert.equal(url,BASE+'/v1/chat/completions');
    const content=JSON.stringify({id:'invented',title:'Different',observation:{quote,page,outcome:'mobility',measure:'reported'}});
    return Response.json({choices:[{message:{content}}]});
  };
  return {calls,model:createModel({baseURL:BASE,keyFile:null,fetchImpl,readFull})};
}
test('input identity survives model output and quotes must occur on the cited page',async()=>{
  const {model}=harness();
  const source=await model.processPaper(paper,{question:'Which outcome?'});
  assert.equal(source.id,paper.id);assert.equal(source.title,paper.title);assert.equal(source.observation.quote,QUOTE);
  assert.equal((await harness({quote:'Unknown passage.'}).model.processPaper(paper)).observation,null);
});
test('tokenizer and model see identical chat framing and bounded output',async()=>{
  const {model,calls}=harness();await model.processPaper(paper);
  assert.equal(calls.length,2);
  const [t,c]=calls.map(row=>row.body);
  assert.deepEqual(t.messages,c.messages);assert.equal(t.add_generation_prompt,true);
  assert.equal(c.model,'qwen3.8-flash-next');assert.ok(c.max_tokens>0 && c.max_tokens<=3000);
});
test('missing, zero or oversize token counts refuse completion',async()=>{
  for(const tokens of [{},{count:0},{count:18001}]) {
    const {model,calls}=harness({tokens});
    await assert.rejects(model.processPaper(paper));assert.equal(calls.length,1);
  }
});
test('full mode awaits parser bytes and records OCR provenance',async()=>{
  const bytes=Buffer.from('%PDF-synthetic');
  const readFull=async(buf)=>{assert.deepEqual(buf,bytes);return [{page:2,text:QUOTE,method:'ocr'}];};
  const {model}=harness({page:2,readFull});
  const s=await model.processPaper({...paper,mode:'full',pdfBase64:bytes.toString('base64')});
  assert.equal(s.observation.method,'ocr');assert.equal(s.observation.page,2);
  assert.equal(s.observation.quote,QUOTE);
});
