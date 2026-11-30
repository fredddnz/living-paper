import { h } from './dom.js';
import { PROTOCOL, DEFAULT_RULE, DEFAULT_TITLE as TITLE, DEFAULT_QUESTION as QUESTION, footballScience } from '../core/football-records.js';
export { PROTOCOL, DEFAULT_RULE, TITLE, QUESTION };

export const button = (text,id,handler,primary=false) => h('button',{
  type:'button',class:primary?'btn primary':'btn','data-testid':id,onclick:handler,
},text);
export const statusLine = id => h('p',{class:'wx-feedback',role:'status','aria-live':'polite','data-testid':id});
export function message(el,state,text) {
  el.dataset.state=state;
  el.textContent=text;
}

// File selections stay in this tab's memory. Only hashes and numeric records enter IndexedDB.
const openedHere = new Map();
export function remember(opened) {
  openedHere.delete(opened.binding.digest);
  openedHere.set(opened.binding.digest,opened);
  while(openedHere.size>3) openedHere.delete(openedHere.keys().next().value);
}
export const remembered = binding => binding && openedHere.get(binding.digest);
export const forget = binding => binding && openedHere.delete(binding.digest);

export function sourcePicker(label,id,onChange) {
  const input=h('input',{type:'file',accept:'.wxclip',class:'wx-file','data-testid':id,'aria-label':label});
  input.addEventListener('change',()=>{
    const file=input.files[0];
    input.value='';
    if(file) onChange(file);
  });
  return h('label',{class:'wx-picker'},h('span',null,label),input);
}

export function ruleText(rule) {
  const interval=rule.minGap===rule.maxGap ? String(rule.minGap) : rule.minGap+'–'+rule.maxGap;
  const chord=rule.maxStep===null ? '' : ' · endpoint displacement ≤ '+rule.maxStep+' px per frame step';
  return interval+' missing frame'+(rule.maxGap===1?'':'s')+chord+' · hit within 20 original pixels';
}

export function ruleInputs(rule) {
  const num=(value,id,label,attrs={})=>h('input',{type:'number',value:value??'','aria-label':label,'data-testid':id,...attrs});
  const first=num(rule.minGap,'wx-min','Minimum missing frames',{min:1,step:1,required:true});
  const last=num(rule.maxGap,'wx-max','Maximum missing frames',{min:1,step:1,required:true});
  const speed=num(rule.maxStep,'wx-step','Maximum endpoint displacement per frame step',{min:0,step:'any',placeholder:'Any'});
  const quant=h('select',{'aria-label':'Claim to test','data-testid':'wx-quantifier',value:rule.quantifier},
    h('option',{value:'exists'},'At least one gap where the line wins'),
    h('option',{value:'total'},'More hits for the line across all matching frames'));
  const fields=h('div',{class:'wx-controls'},
    h('label',null,'Minimum missing frames',first),h('label',null,'Maximum missing frames',last),
    h('label',null,'Max endpoint step (px/frame)',speed),h('label',null,'Claim to test',quant));
  function read() {
    const minGap=first.valueAsNumber,maxGap=last.valueAsNumber;
    if(!Number.isSafeInteger(minGap)||!Number.isSafeInteger(maxGap)||minGap<1||maxGap<minGap)
      throw Error('Enter a positive gap range with the minimum at or below the maximum.');
    const maxStep=speed.value.trim()==='' ? null : speed.valueAsNumber;
    if(speed.validity.badInput || (maxStep!==null && (!Number.isFinite(maxStep)||maxStep<0)))
      throw Error('Enter a nonnegative displacement in pixels per frame step, or leave it empty.');
    return {minGap,maxGap,maxStep,quantifier:quant.value};
  }
  return {fields,read};
}

export function ruleClaim(rule) {
  return rule.quantifier==='total' ? 'Across all matching frames, does the line score more hits than Full?'
    : 'Is there at least one matching gap where the line scores more hits than Full?';
}

const stat = (s,key)=>h('span',{'data-testid':'wx-stat-'+key},String(s[key]));
export function summaryPanel(result,rule) {
  const s=result.summary, noEvidence=s.gaps===0;
  const hasWin=rule.quantifier==='exists' ? s.linear_win_gaps>0 : s.linear_hits>s.full_hits;
  const metrics=[['gaps','Eligible gaps'],['frames','Interior frames'],['full_hits','Full hits'],['linear_hits','Line hits']];
  const cells=[['both','Both hit'],['full_only','Full only'],['linear_only','Line only'],['neither','Neither hit']];
  const wins=[['full_win_gaps','Full wins'],['tied_gaps','Ties'],['linear_win_gaps','Line wins']];
  const table=(caption,entries)=>h('table',{class:'wx-counts'},h('caption',null,caption),
    h('thead',null,h('tr',null,entries.map(([,name])=>h('th',{scope:'col'},name)))),
    h('tbody',null,h('tr',null,entries.map(([key])=>h('td',null,stat(s,key))))));
  return h('section',{class:'wx-summary','data-testid':'wx-summary'},
    h('h3',null,'Whole-clip score'),h('p',{class:'wx-small'},ruleText(rule)),
    h('p',null,h('strong',null,noEvidence?'Insufficient evidence':hasWin?'Yes.':'No.'),
      noEvidence?' No gaps meet the bound condition.':
      rule.quantifier==='exists'?' '+s.linear_win_gaps+' of '+s.gaps+' eligible gaps gave the line more hits.':
        ' The line hit '+s.linear_hits+' times and Full hit '+s.full_hits+' times in '+s.frames+' frames.'),
    h('dl',{class:'wx-metrics'},metrics.map(([key,name])=>h('div',null,h('dt',null,name),h('dd',null,stat(s,key))))),
    result.population ? h('p',{class:'wx-small','data-testid':'wx-population'},'Before applying this condition: '+
      result.population.gaps+' eligible gaps, '+result.population.frames+' interior frames on this clip.') : null,
    h('div',{class:'wx-table-row'},table('Frame outcomes',cells),table('Whole-gap outcomes',wins)));
}

export function paperPanel(science,ctx) {
  science??=footballScience();
  const pdfStatus=statusLine('wx-paper-status'), links=h('div',{class:'row wrap'});
  let pdfUrl=null, selection=0;
  function releasePdf() {
    links.replaceChildren();
    if(pdfUrl) URL.revokeObjectURL(pdfUrl);
    pdfUrl=null;
  }
  ctx.onDispose(()=>{selection++;releasePdf();});
  const pdf=sourcePicker('Verify a local copy of the manuscript (optional)','wx-paper-file',async file=>{
    const mine=++selection;
    releasePdf();
    message(pdfStatus,'pending','Checking the manuscript SHA-256…');
    try {
      const sha=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
      if(mine!==selection)return;
      const digest=Array.from(new Uint8Array(sha),n=>n.toString(16).padStart(2,'0')).join('');
      if(digest!==science.manuscriptSha256)throw Error('This file differs from the corrected WX0015 manuscript.');
      pdfUrl=URL.createObjectURL(file.slice(0,file.size,'application/pdf'));
      for(const [page,id,name] of [[4,'wx-equation','Equation (1) · p. 4'],[8,'wx-table2','Table 2 · p. 8'],[9,'wx-table4','Table 4 · p. 9']])
        links.append(h('a',{href:pdfUrl+'#page='+page,target:'_blank',rel:'noopener','data-testid':id},name));
      message(pdfStatus,'ready','The manuscript matches the signed source fingerprint.');
    } catch(e) { if(mine===selection)message(pdfStatus,'error',e.message); }
  });
  pdf.querySelector('input').accept='application/pdf,.pdf';
  const number=n=>n.toLocaleString('en-US');
  const population=(name,group)=>[group.clips+' '+name+' clips',number(group.annotated),...[group.rawHits,group.fullHits].map(hits=>
    number(hits)+' ('+(100*hits/group.annotated).toFixed(2)+'%)')];
  const counts=science.paperPopulations;
  return h('details',{class:'card wx-paper'},
    h('summary',null,'The original paper and its detector comparison'),
    h('p',null,h('cite',null,science.paper),' · '+science.authors+'. Corrected WX0015 manuscript.'),
    h('div',{class:'scroll'},h('table',{class:'data'},
      h('caption',null,'Published accuracy within 20 px of the annotated ball center'),
      h('thead',null,h('tr',null,['Population','Annotated frames','YOLO26s','BR-26s-Full'].map(x=>h('th',{scope:'col'},x)))),
      h('tbody',null,[population('development',counts.development),population('external',counts.external46)].map(row=>
        h('tr',null,row.map(x=>h('td',null,x))))))),
    h('p',null,'Table 1 (p. 6) gives frame coverage. Tables 2 (p. 8) and 4 (p. 9) compare the model with the raw detector. Development uses held-out videos. External Full coordinates average ten fold models.'),
    h('p',null,'The straight line is a new opponent. It uses the two observed YOLO centers that immediately bound a natural detector gap, with weight (t − L) / (R − L). The paper’s Eq. (1), p. 4, uses recursive 0.35/0.65 weights.'),
    h('p',null,'The player re-scores archived predictions. Historical feature preparation included reference-dependent filtering. Missing detector coordinates do not establish physical occlusion, a camera cut or the cause of an error.'),
    pdf,pdfStatus,links,h('p',{class:'wx-small'},'Protocol ',h('code',null,PROTOCOL),' · ',
      h('a',{href:'./core/wx0015-natural-gaps-v1.js',target:'_blank',rel:'noopener'},'Inspect the scoring program')),
    h('dl',{class:'wx-source-hashes'},h('dt',null,'Manuscript SHA-256'),h('dd',null,h('code',null,science.manuscriptSha256)),
      h('dt',null,'Scoring program SHA-256'),h('dd',null,h('code',null,science.scoringProgramSha256))));
}

export function fingerprint(binding) {
  return h('details',{class:'wx-fingerprint'},h('summary',null,'Input fingerprints and frame mapping'),
    h('p',null,binding.mapping.width+' × '+binding.mapping.height+' · '+binding.mapping.fps+' fps · '+binding.mapping.length+' frames · first source frame 1'),
    h('dl',null,Object.entries({package:binding.digest,...binding.roles}).map(([label,hash])=>
      h('div',null,h('dt',null,label),h('dd',null,h('code',null,hash))))));
}

export function localFileHint(clip) {
  return h('p',{class:'wx-small'},'On this computer, choose ',h('code',null,'cases/wx0015/local/'+(clip?clip+'.wxclip':'<clip>.wxclip')),
    ' in the LivingPaper folder. This file supplies the footage, reference centers and archived predictions.');
}

export function exclusions(result) {
  const entries=Object.entries(result.excluded??{}).filter(([,n])=>n>0);
  return h('details',{class:'wx-exclusions'},h('summary',null,'Which detector gaps were excluded?'),
    h('p',null,'Every interior frame and both adjacent raw observations need a matching, unambiguous reference and a consistent ball track. Interior frames also need a frozen Full output.'),
    entries.length ? h('ul',null,entries.map(([label,n])=>h('li',null,label.replaceAll('_',' ')+' · '+n))) :
      h('p',null,'No candidate gaps were excluded by the eligibility checks.'),
    h('p',{class:'wx-small'},'Rule filters are applied after these source checks. Endpoints are observations and never count as scored frames.'));
}

export function busyAction(el,feedback,action) {
  el.addEventListener('click',async()=>{
    if(el.disabled) return;
    el.disabled=true;
    try { await action(); } catch(e) { message(feedback,'error',e.message??String(e)); }
    finally { if(el.isConnected) el.disabled=false; }
  });
}
