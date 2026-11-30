import { h,clear,downloadText } from './dom.js';
import { ensureName,exportVersion } from '../services.js';
import { openClip,scoreClip } from '../core/football.js';
import { getFootballState,publishFinding,replayA,lockRepeat,publishRepeat,checkPublishedRetest } from '../football-library.js';
import { mountFootballPlayer } from './football-player.js';
import { button,busyAction,statusLine,message,ruleText,ruleClaim,ruleInputs,sourcePicker,paperPanel,
  summaryPanel,localFileHint,remember,remembered,forget,fingerprint,exclusions } from './football-common.js';

const stages={work:'Author release',finding:'Reader finding',replay:'Independent replay',repeat:'Cross-video retest'};
const outcomes={'consistent':'Reproduced on the original clip','mismatch':'Original result differs',
  'insufficient-evidence':'Insufficient evidence','reproduced':'Reproduced on this clip','not-reproduced':'Not reproduced on this clip'};

function lineage(state) {
  return h('details',{class:'wx-history'},h('summary',null,'Version history · '+state.history.length),
    h('ol',null,state.history.map(v=>h('li',null,h('a',{href:'#/v/'+v.id},'Generation '+v.body.generation),
      ' · '+v.body.publisher.name+' · ',h('code',null,v.id)))),
    h('a',{href:'#/lineage/'+state.version.id,'data-testid':'wx-lineage'},'Open lineage and compare generations'));
}

function readerExperiment(root,state,opened,ctx) {
  let rule={...state.rule}, current=null, disposePlayer=()=>{}, scored, frozen=false, pending=false;
  const ruleForm=ruleInputs(rule), info=statusLine('wx-filter-status'), board=h('div'), summary=h('div'), form=h('div');
  const controls=h('details',{class:'card wx-rule'},h('summary',null,'Change the challenge condition'),ruleForm.fields);
  const apply=button('Apply condition','wx-apply-rule',()=>{
    if(frozen) return;
    try { rule=ruleForm.read();pending=false;draw();message(info,'ready','Condition applied.'); }
    catch(e) { message(info,'error',e.message); }
  });
  controls.append(apply,info);
  const show=button('Score every matching gap','wx-show-totals',()=>{
    drawSummary(); if(!scored.gaps.length) findingForm();
  });
  const condition=h('p',{class:'wx-small'});
  ruleForm.fields.addEventListener('input',()=>{
    if(frozen)return;
    pending=true;current=null;clear(form);clear(summary);show.hidden=true;
    message(info,'pending','Apply the edited condition to score it or sign a finding.');
  });
  const entire=scoreClip(opened.data,{minGap:1,maxGap:opened.binding.mapping.length,maxStep:null,quantifier:'exists'}).summary;
  function drawSummary() {
    clear(summary).append(summaryPanel({...scored,population:entire},rule),exclusions(scored));
    show.hidden=true;
  }
  function findingForm() {
    clear(form);
    const f=current?.detail;
    if(pending || (!f && scored.gaps.length)) return;
    const observation=h('textarea',{rows:2,maxlength:600,'data-testid':'wx-finding-scope'},
      f ? 'On '+opened.binding.clip+' at frame '+f.frame+', '+
        ({linear_only:'the line hits and Full misses',full_only:'Full hits and the line misses',both:'both methods hit',neither:'both methods miss'}[f.verdict])+'.'
        : 'No eligible gaps match this condition on '+opened.binding.clip+'.');
    const conjecture=h('textarea',{rows:2,maxlength:600,'data-testid':'wx-finding-conjecture'},
      rule.quantifier==='exists'?'Another clip contains a gap under this same condition where the line wins.':
        'On another clip, the line scores more total hits under this condition.');
    const save=button('Sign and publish finding','wx-sign-finding',null,true), notification=statusLine('wx-sign-status');
    busyAction(save,notification,async()=>{
      const witness=current,selectedRule={...rule}, signedScope=observation.value.trim(), followup=conjecture.value.trim();
      if(!signedScope) throw Error('Describe the observation you are signing.');
      if(!witness && scored.gaps.length) throw Error('Reveal a scored frame first.');
      const name=await ensureName('This finding will keep your display name');
      if(!name) return;
      if(pending || witness!==current || !root.isConnected) throw Error('The selection changed. Review the current frame before signing.');
      frozen=true;
      try {
        const res=await publishFinding({versionId:state.version.id,opened,name,rule:selectedRule,
          frame:witness?.detail.frame??null,scope:signedScope,conjecture:followup,choice:witness?.guess?.method??(witness?.guess?.point?'point':null)});
        ctx.navigate('#/v/'+res.version.id);
      } finally { frozen=false; }
    });
    form.append(h('section',{class:'card wx-form'},h('h2',null,'Publish your finding'),
      h('label',null,'What did you observe on this clip?',observation),
      h('label',null,'What should another reader try on a different clip?',conjecture),save,notification));
  }
  function draw() {
    disposePlayer();current=null;clear(board);clear(summary);clear(form);
    scored=scoreClip(opened.data,rule);
    condition.textContent=ruleText(rule);
    show.hidden=false;
    const initial=opened.binding.clip==='SNGS-021'?208:opened.binding.clip==='SNGS-118'?341:undefined;
    disposePlayer=mountFootballPlayer(board,{clip:opened,gaps:scored.gaps,excluded:scored.excluded,initialFrame:initial,onReveal:witness=>{
      if(frozen || pending) return;
      current=witness;
      if(witness) { drawSummary();findingForm(); }
      else { clear(form); }
    }});
    if(!scored.gaps.length) { drawSummary();findingForm(); }
  }
  root.append(condition,board,controls,show,summary,form);draw();
  return ()=>{disposePlayer();};
}

function recorded(state) {
  const result=state.result??state.recorded;
  const verdict=state.verification?.body.status;
  const header=state.stage==='finding'?'Signed observation':outcomes[verdict]??'Recorded result';
  const sample=result?.sample;
  const section=h('section',{class:'card wx-record','data-testid':'wx-record'},
    h('p',{class:'wx-kicker'},state.binding.clip+' / '+stages[state.stage]),
    h('h2',{'data-testid':'wx-status'},header),
    h('p',null,'Signed by ',h('strong',null,state.version.body.publisher.name),
      ' · generation '+state.version.body.generation),
    state.stage==='repeat'?h('p',null,'Transferred from ',h('strong',null,state.sourceBinding.clip),
      ' under the same rule. Target selection: '+(state.selection==='post-hoc'?'after inspecting the outcomes':'before this retest')+'.'):null);
  const finding=state.finding?.body;
  if(finding) section.append(h('p',{class:'wx-small'},'Original observation · '+state.sourceBinding.clip+' · '+(state.finding.body.author?.name??state.history.find(v=>v.body.football.stage==='finding')?.body.publisher.name??'')),
    h('blockquote',null,finding.scope),
    finding.conjecture?h('p',null,h('strong',null,'Follow-up conjecture. '),finding.conjecture):h('span'));
  if(sample) section.append(h('p',{class:'wx-small'},'Recorded witness · frame '+sample.frame+' · raw anchors '+sample.left+' and '+sample.right+
    ' · Full '+sample.full_error_px.toFixed(2)+' px · line '+sample.linear_error_px.toFixed(2)+' px.'));
  if(result?.summary) section.append(summaryPanel(result,state.rule));
  return section;
}

function sourceGate(container,state,ctx) {
  const binding=state.sourceBinding, feedback=statusLine('wx-bind-status'), content=h('div');
  const heading=h('summary',null,state.stage==='work'?'Open the footage on this computer':'Bind the original evidence');
  const info=h('details',{class:'card wx-binding',open:true,'data-testid':'wx-binding'},heading,
    h('p',null,h('strong',null,binding.clip),' · '+binding.split+' · re-scored archived predictions'),
    localFileHint(binding.clip));
  let opened=null,disposePlayer=()=>{},generation=0;
  const replay=button('Re-run the original finding','wx-replay',null,true);
  replay.disabled=true;
  const isReader=state.stage==='work';
  function clearBound() { opened=null;disposePlayer();disposePlayer=()=>{};clear(content);replay.disabled=true; }
  ctx.onDispose(()=>{generation++;clearBound();});
  function mount(result) {
    opened=result;remember(result);replay.disabled=false;
    message(feedback,'ready','Local fingerprints match '+binding.clip+'.');
    if(isReader) {
      info.open=false;
      heading.textContent='Local footage bound · '+binding.clip+' · inspect or change file';
      disposePlayer=readerExperiment(content,state,result,ctx);
    }
  }
  const picker=sourcePicker('Choose '+binding.clip+'.wxclip','wx-source-file',async file=>{
    const token=++generation;clearBound();forget(binding);info.open=true;
    message(feedback,'pending','Checking original source and media fingerprints…');
    try { const result=await openClip(file,binding);if(token===generation)mount(result); }
    catch(e) { if(token===generation)message(feedback,'error',e.message); }
  });
  info.append(picker,feedback,fingerprint(binding));
  if(!isReader) {
    const response=statusLine('wx-replay-status');
    busyAction(replay,response,async()=>{
      const original=opened;
      if(!original) throw Error('Choose the matching original case file first.');
      const name=await ensureName('An independent replay records who checked the source');
      if(!name) return;
      if(original!==opened) throw Error('The selected source changed. Bind the original case again.');
      const res=await replayA({versionId:state.version.id,opened:original,name});
      ctx.navigate('#/v/'+res.version.id);
    });
    info.append(replay,response);
  }
  container.append(info,content);
  const existing=remembered(binding);
  if(existing)mount(existing);
  else message(feedback,'unresolved','Awaiting the local source. This browser has no verified input for this run yet.');
}

function repeatGate(container,state,ctx) {
  let target=null,lock=null,turn=0;
  const feedback=statusLine('wx-target-status'),lockedBox=h('div'),lockMessage=statusLine('wx-lock-status');
  const select=h('select',{'data-testid':'wx-selection','aria-label':'When was the target selected?'},
    h('option',{value:'preselected'},'Chosen before seeing its outcome'),
    h('option',{value:'post-hoc'},'Chosen after inspecting results'));
  const commit=button('Lock this rule and target','wx-lock',null,true);commit.disabled=true;
  ctx.onDispose(()=>{turn++;target=null;});
  const run=button('Run and sign the cross-video retest','wx-run-repeat',null,true);
  const resultLine=statusLine('wx-repeat-status');
  function showLock() {
    clear(lockedBox);lockedBox.append(h('div',{class:'wx-lock','data-testid':'wx-locked','data-lock-id':lock.id},
      h('strong',null,'Locked · '+target.binding.clip),
      h('p',null,ruleClaim(state.rule)),h('p',{class:'wx-small'},ruleText(state.rule)),
      h('p',{class:'wx-small'},'Selection history · '+(select.value==='post-hoc'?'after inspection':'before this retest')),
      run,resultLine));
    commit.disabled=true;select.disabled=true;
  }
  function abandon() {
    target=null;lock=null;clear(lockedBox);select.disabled=false;commit.disabled=true;
  }
  const picker=sourcePicker('Choose a different local .wxclip','wx-repeat-file',async file=>{
    const token=++turn;abandon();message(feedback,'pending','Identifying the selected clip…');
    try {
      const result=await openClip(file);
      if(token!==turn) return;
      if(result.binding.clip===state.sourceBinding.clip || result.binding.digest===state.sourceBinding.digest
        || result.binding.roles.media===state.sourceBinding.roles.media) throw Error('Choose a different source video. A replay of the original clip is already recorded.');
      target=result;select.value=result.binding.clip==='SNGS-118'?'post-hoc':'preselected';
      message(feedback,'ready','Selected '+result.binding.clip+'. The target has not been scored on this screen.');
      const resumable=state.locks?.find(item=>item.clip===target.binding.clip && item.binding.digest===target.binding.digest);
      if(resumable) { lock=resumable;select.value=resumable.selection;showLock(); }
      else commit.disabled=false;
    } catch(e) { if(token===turn)message(feedback,'error',e.message); }
  });
  busyAction(commit,lockMessage,async()=>{
    const selected=target;
    if(!selected) throw Error('Choose a different local case first.');
    const name=await ensureName('The lock records your target selection before the score is calculated');
    if(!name)return;
    if(target!==selected)throw Error('The target changed. Select it again.');
    lock=await lockRepeat({versionId:state.version.id,opened:selected,name,selection:select.value});
    showLock();commit.hidden=true;
  });
  picker.querySelector('input').addEventListener('change',()=>{commit.hidden=false;});
  busyAction(run,resultLine,async()=>{
    const selected=target,prescription=lock;
    if(!selected || !prescription)throw Error('Lock a distinct target and the inherited rule first.');
    const name=await ensureName('The cross-video retest records your independent byline');
    if(!name)return;
    if(target!==selected || lock!==prescription)throw Error('The locked target changed.');
    const res=await publishRepeat({lockId:prescription.id,opened:selected,name});
    remember(selected);
    ctx.navigate('#/v/'+res.version.id);
  });
  container.append(h('section',{class:'card wx-repeat'},h('h2',null,'Test this claim on a different video'),
    h('p',null,ruleClaim(state.rule)),h('p',{class:'wx-small'},ruleText(state.rule)),
    picker,localFileHint(state.stage==='repeat'?'SNGS-118':'SNGS-117'),h('label',null,'Target selection',select),
    feedback,commit,lockMessage,lockedBox));
}

function inspectRetest(page,state,ctx) {
  const heading=h('summary',null,'Inspect and recheck the target clip');
  const viewer=h('div'),feedback=statusLine('wx-check-status'),instructions=statusLine('wx-check-binding');
  const check=button('Recompute and compare with the signed retest','wx-check-result',null,true);
  const drawer=h('details',{class:'card wx-check'},heading,h('p',null,'Bind '+state.binding.clip+
    ' to inspect the external footage and independently compare its counts and selected frame with the published record.'));
  let target=remembered(state.binding),sequence=0,dispose=()=>{},mounted=false;
  function mount() {
    dispose();clear(viewer);mounted=false;check.disabled=!target;
    if(!target || !drawer.open) return;
    const scored=scoreClip(target.data,state.rule);
    dispose=mountFootballPlayer(viewer,{clip:target,gaps:scored.gaps,excluded:scored.excluded,initialFrame:state.result?.sample?.frame});
    mounted=true;
  }
  const picker=sourcePicker('Choose the signed target '+state.binding.clip+'.wxclip','wx-check-file',async file=>{
    const token=++sequence;target=null;forget(state.binding);mount();message(feedback,'','');
    message(instructions,'pending','Checking target fingerprints…');
    try {
      const opened=await openClip(file,state.binding);
      if(sequence!==token) return;
      target=opened;remember(opened);mount();
      message(instructions,'ready','The selected file matches the signed target.');
    } catch(e) { if(sequence===token)message(instructions,'error',e.message); }
  });
  check.disabled=!target;
  busyAction(check,feedback,async()=>{
    const selected=target;
    if(!selected) throw Error('Bind the exact target clip first.');
    const result=await checkPublishedRetest({versionId:state.version.id,opened:selected});
    if(target!==selected || !drawer.isConnected)return;
    const phrases={consistent:'This machine independently confirms the signed target result.',
      mismatch:'This machine found a discrepancy with the signed target result.',
      'insufficient-evidence':'The signed condition again has no eligible gaps.'};
    message(feedback,result.status,phrases[result.status]+' '+result.result.summary.gaps+' gaps, '+result.result.summary.frames+' interior frames.');
  });
  drawer.append(picker,localFileHint(state.binding.clip),instructions,check,feedback,viewer);
  drawer.addEventListener('toggle',()=>{if(drawer.open && target && !mounted)mount();else if(!drawer.open){dispose();clear(viewer);mounted=false;}});
  ctx.onDispose(()=>{sequence++;target=null;dispose();});
  page.append(drawer);
}

export async function renderFootballWork(root,id,ctx) {
  const state=await getFootballState(id);
  if(!state?.version) throw Error('This football work is missing from your local library.');
  const version=state.version, body=version.body;
  const page=h('article',{class:'wx-page','data-testid':'wx-work','data-stage':state.stage});
  const exportStatus=statusLine('wx-export-status');
  const exportButton=button('Export signed work','wx-export',null);
  busyAction(exportButton,exportStatus,async()=>{
    const file=await exportVersion(id);downloadText(file.fileName,file.text);
    message(exportStatus,'ready','Exported '+file.fileName+'. The recipient imports this file in the library and supplies their own matching local case.');
  });
  const intro=h('header',{class:'wx-intro'},h('a',{href:'#/'},'← Library'),
    h('p',{class:'wx-kicker'},'WX0015 / Football trajectory reconstruction'),
    h('h1',null,body.spec.title),h('p',null,body.spec.question),
    h('div',{class:'wx-byline'},h('span',null,stages[state.stage]+' · generation '+body.generation),
      h('span',null,body.publisher.name),h('code',{'data-testid':'version-id'},id)),
    exportButton,exportStatus);
  page.append(intro);
  if(state.stage!=='work') page.append(recorded(state));
  if(state.stage==='repeat') inspectRetest(page,state,ctx);
  if(state.mayRepeat) repeatGate(page,state,ctx);
  else sourceGate(page,state,ctx);
  page.append(paperPanel(body.spec.science,ctx),lineage(state));
  root.append(page);
}
