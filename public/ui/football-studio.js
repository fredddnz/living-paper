import { h, clear } from './dom.js';
import { ensureName, importPackageText } from '../services.js';
import * as store from '../store.js';
import { openClip } from '../core/football.js';
import { publishWork } from '../football-library.js';
import { TITLE, QUESTION, DEFAULT_RULE, button, busyAction, ruleInputs, fingerprint, statusLine,
  message, sourcePicker, localFileHint, paperPanel, remember } from './football-common.js';

export async function openFootballEdition(root,ctx) {
  const status=statusLine('wx-edition-status');
  root.append(h('section',{class:'card'},h('h1',null,'WX0015 football experiment'),status));
  try {
    message(status,'pending','Opening the signed work…');
    const response=await fetch('./wx0015.lpaper.json',{cache:'no-store'});
    if(!response.ok) throw Error('The signed edition is unavailable in this copy.');
    const text=await response.text(), pkg=JSON.parse(text);
    const current=await store.get('versions',pkg.head);
    let id=current?.id;
    if(!id) {
      const {log}=await importPackageText(text,'wx0015.lpaper.json');
      if(log.status!=='ok') throw Error(log.problems.join(' '));
      id=log.head;
    }
    if(root.isConnected) ctx.navigate('#/v/'+id);
  } catch(e) {
    message(status,'error',e.message);
    root.append(h('p',null,h('a',{href:'#/'},'Import a local work in the library'),' or ',
      h('a',{href:'#/football/new'},'create a football work'),'.'));
  }
}

export async function renderFootballStudio(root,ctx) {
  let opened=null, turn=0, previewUrl=null;
  const title=h('input',{type:'text',value:TITLE,maxlength:180,required:true,'data-testid':'wx-title'});
  const question=h('textarea',{rows:2,maxlength:400,required:true,'data-testid':'wx-question'},QUESTION);
  const fields=ruleInputs(DEFAULT_RULE), status=statusLine('wx-author-status');
  const sources=h('div'), fileInfo=h('div'), preview=h('div');
  function discardPreview() {
    clear(preview);
    if(previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl=null;
  }
  ctx.onDispose(()=>{turn++;discardPreview();});
  const publish=button('Sign and publish this work','wx-publish',null,true);
  publish.disabled=true;
  let shortClip='';
  const picker=sourcePicker('Select a local case file','wx-author-file',async file=>{
    const mine=++turn;
    opened=null;publish.disabled=true;clear(fileInfo);discardPreview();
    if(/\.(mp4|jpe?g)$/i.test(file.name)) {
      previewUrl=URL.createObjectURL(file);
      preview.append(/\.mp4$/i.test(file.name)
        ? h('video',{src:previewUrl,controls:true,preload:'metadata','aria-label':'Local footage preview'})
        : h('img',{src:previewUrl,alt:'Locally selected source frame'}));
      message(status,'missing','Footage loaded for preview. To score, bind frame mapping, labeled ball centers with identity, raw YOLO observations and frozen Full predictions in a .wxclip.');
      return;
    }
    message(status,'pending','Reading the case and checking the file fingerprints…');
    try {
      const result=await openClip(file);
      if(mine!==turn) return;
      opened=result;shortClip=result.binding.clip;remember(result);
      fileInfo.append(fingerprint(result.binding));
      message(status,'ready','Bound '+shortClip+' · '+result.binding.split+' · '+result.binding.mapping.length+' source frames.');
      publish.disabled=false;
    } catch(e) { if(mine===turn) message(status,'error',e.message); }
  });
  picker.querySelector('input').accept='.wxclip,.mp4,.jpg,.jpeg';
  sources.append(picker,localFileHint(null),status,fileInfo,preview);
  const publishStatus=statusLine('wx-publish-status');
  busyAction(publish,publishStatus,async()=>{
    if(!opened) throw Error('Select a complete local case first.');
    const rule=fields.read(), name=await ensureName('Publishing records your display name with the work');
    if(!name) return;
    if(!title.value.trim()||!question.value.trim()) throw Error('Give the work a title and a question.');
    const version=await publishWork({opened,name,rule,title:title.value.trim(),question:question.value.trim()});
    ctx.navigate('#/v/'+version.id);
  });
  root.append(h('article',{class:'wx-page'},
    h('header',{class:'wx-intro'},h('a',{href:'#/'},'← Library'),
      h('p',{class:'wx-kicker'},'Studio / Empirical work'),
      h('h1',null,'Publish a football challenge'),
      h('p',null,'Bind the footage and archived predictions, then choose the claim other readers can test. The published work will carry your rule and input fingerprints.')),
    h('section',{class:'card wx-form'},h('h2',null,'Work and source'),
      h('label',null,'Title',title),h('label',null,'Opening question',question),sources),
    h('section',{class:'card wx-form'},h('h2',null,'Challenge condition'),fields.fields,
      h('p',{class:'wx-small'},'Endpoint step measures the distance between the two raw detections divided by the number of frame steps. The scoring circle has a fixed radius of 20 original pixels.'),publish,publishStatus),
    paperPanel(null,ctx)));
}
