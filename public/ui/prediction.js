import {h} from './dom.js';
import {compilePrediction} from '../core/prediction.js';
import {chart,showSource,showInvite} from './prediction-view.js';

const metricLabel = metric => metric === 'MAE' ? 'mean absolute error' : metric;

export async function mountPrediction({session,evidence,candidate,signal,onForget}){
  const dlg=h('dialog',{class:'prediction','aria-label':'Predict a finding'});
  document.body.appendChild(dlg);
  let round=candidate.conditions.indexOf(candidate.question.condition), cur=null, settled=false, sourceController=new AbortController(); const initialRound=round; let practice=false;
  let resolve;
  const p=new Promise(res=>{resolve=res;});
  const finish = (r) => { if (!settled) { settled = true; sourceController.abort(); dlg.close(); dlg.remove(); resolve(r); } };
  const abort=()=>finish('close');
  signal&&signal.addEventListener('abort',abort);
  dlg.addEventListener('close',()=>{signal&&signal.removeEventListener('abort',abort);finish('close');});
  dlg.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();finish('close');}});

  const head=h('div',{class:'pred-head'},
    h('span',{class:'eyebrow'},'Predict a finding'),
    h('button',{class:'pred-x',type:'button','aria-label':'Close',onclick:()=>finish('close')},'×'));
  const copy=h('div',{class:'pred-copy'});
  const plot=h('div',{class:'pred-plot'});
  const grid=h('div',{class:'pred-grid'},copy,plot);
  const footer=h('div',{class:'pred-foot'});
  const live=h('div',{class:'pred-live','aria-live':'polite'});
  dlg.appendChild(h('div',{class:'pred-wrap'},head,grid,live,footer));

  const allValues=[];
  for(const c of candidate.conditions){
    const r=compilePrediction(evidence,c);
    if(r.ok){allValues.push(0,r.solution.left,r.solution.right);}
  }

  function render(){
    live.replaceChildren(); sourceController.abort(); sourceController = new AbortController(); head.querySelector('.eyebrow').textContent = practice ? 'Practice' : 'Predict a finding';
    const cond=candidate.conditions[round];
    const res=compilePrediction(evidence,cond);
    if(!res.ok){copy.replaceChildren(h('p',{},'No prediction available.'));plot.replaceChildren();footer.replaceChildren();return;}
    cur=res;
    const q=res.question;
    const heading=h('h2',{},`Which method has the lower ${metricLabel(q.metric)}?`);
    const meta=h('p',{class:'pred-meta'},q.unit,' · ',q.condition);
    const fieldset=h('fieldset',{class:'pred-options'},
      h('legend',{},'Your guess'),
      h('label',{},h('input',{type:'radio',name:'pred',value:'0'}),q.orderedLabels[0]),
      h('label',{},h('input',{type:'radio',name:'pred',value:'1'}),q.orderedLabels[1]),
      h('label',{},h('input',{type:'radio',name:'pred',value:'2'}),'Same'));
    const lock=h('button',{class:'primary',type:'button',disabled:true},'Lock in my guess');
    const skip=h('button',{type:'button',onclick:()=>finish('read')},'Skip to source');
    fieldset.addEventListener('change',()=>{lock.disabled=!fieldset.querySelector('input:checked');});
    lock.onclick=()=>reveal(fieldset,lock,skip);
    copy.replaceChildren(heading,meta,fieldset,lock,skip);
    plot.replaceChildren(chart(cur,false,allValues));
    footer.replaceChildren(h('button',{type:'button',onclick:forget},'Forget this file'));
    copy.querySelector('input')?.focus();
  }

  function reveal(fieldset,lock,skip){
    const sel=fieldset.querySelector('input:checked');
    const idx=Number(sel.value);
    const sol=cur.solution;
    const correct=sol.answer;
    const matched=cur.question.options[idx]===correct;
    const answerText=correct==='Same'?'The methods are equal.':`${correct} is lower.`;
    const expl=matched?'Your prediction matched the reported result.':'Your prediction did not match the reported result.';
    const result=h('div',{class:'pred-result'},
      h('p',{class:'pred-answer'},answerText),
      h('p',{class:'pred-expl'},expl));
    plot.replaceChildren(chart(cur,true,allValues));
    const srcSlot=h('div',{class:'pred-src'});
    const invSlot=h('div',{class:'pred-inv'});
    const btns=h('div',{class:'pred-actions'},
      h('button',{type:'button',onclick:()=>showSource(srcSlot,session,cur,sourceController.signal)},`See page ${cur.anchors[0]?.page??''}`));
    if(candidate.conditions.length>1){btns.appendChild(h('button',{type:'button',onclick:next},'Try another condition'));}
    if(round===initialRound){btns.appendChild(h('button',{type:'button',onclick:()=>showInvite(invSlot,session,cur)},'Ask a classmate'));}
    copy.replaceChildren(h('h2', {}, `Which method has the lower ${metricLabel(cur.question.metric)}?`), h('p', { class: 'pred-meta' }, cur.question.unit, ' · ', cur.question.condition), result, btns); live.replaceChildren(invSlot, srcSlot);
    footer.replaceChildren(h('button',{type:'button',onclick:forget},'Forget this file'));
    btns.querySelector('button')?.focus();
  }

  function next() { round = (round + 1) % candidate.conditions.length; if (round === initialRound) practice = true; render(); }

  async function forget(){
    try{await onForget();finish('forgot');}
    catch(e){live.replaceChildren(h('p',{class:'pred-err'},'Could not forget this file.'));}
  }

  render();
  dlg.showModal();
  return p;
}
