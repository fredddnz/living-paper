import { h, clear } from './dom.js';
import { pageView } from './paper.js';
import { paperStory } from '../core/reading.js';
import { filmPlan } from '../core/film.js';
import { evaluate, parse } from '../core/expr.js';
import { filmPlot } from './film-plot.js';

export async function readSession(session, signal, onProgress) {
  try {
    return await paperStory({ fileName: session.fileName, pages: session.pages,
      ...await session.pdf.metadata().catch(() => ({})), getText: n => session.pdf.text(n), signal, onProgress });
  } catch (e) {
    if (signal?.aborted) throw e;
    // A broken text layer can still have readable page images.
    return { title: session.fileName, pages: session.pages, sampled: [], scenes: [{kind:'image', page:1, quote:''}] };
  }
}

const action = (id, text, fn) => h('button', {type:'button', 'data-testid':'film-' + id, onclick:fn}, text);
const number = x => String(Number(x.toPrecision(6)));

function experiment(scene, stop, digest) {
  const inputs = {...scene.initial};
  const expression = parse(scene.expr);
  const output = h('output', {'data-testid':'film-value'});
  const plot = filmPlot(digest,scene,expression);
  const panel = h('div', {class:'film-model'}, output, plot.el);
  function update(active = scene.variables[0]) {
    let result;
    try { result = evaluate(expression, inputs); output.textContent = scene.output + ' = ' + number(result); }
    catch { output.textContent = 'Undefined at these settings'; }
    plot.update(inputs,active,result);
  }
  for (const name of scene.variables) {
    const {min,max,values} = scene.controls[name];
    const value = h('b', null, number(inputs[name]));
    const slider = h('input', {type:'range', min:values ? 0 : min, max:values ? values.length-1 : max,
      step:values ? 1 : 'any', value:values ? values.indexOf(inputs[name]) : inputs[name],
      'aria-label':scene.labels?.[name] ?? name, 'aria-valuetext':value.textContent,
      oninput:() => {
        stop();
        inputs[name] = values ? values[slider.valueAsNumber] : slider.valueAsNumber;
        value.textContent = number(inputs[name]);
        slider.setAttribute('aria-valuetext',value.textContent);
        update(name);
      }});
    panel.append(h('label', null, h('span', null, scene.labels?.[name] ?? name, ' ', value), slider));
  }
  panel.append(h('small', null, scene.observations ? 'Input options from the printed table.' : 'Illustrative ranges. Check units and assumptions in the original.'));
  update();
  return panel;
}

function observations(scene, stop) {
  const row = h('div', {class:'film-row'});
  const slider = h('input', {type:'range', min:0, max:scene.rows.length-1, step:1, value:0,
    'aria-label':'Reported row', oninput:()=>{stop(); update();}});
  function update() {
    clear(row).append(...scene.rows[slider.valueAsNumber].map((v,i)=>h('span',null,scene.columns[i], ' ',h('b',null,v))));
  }
  update();
  return h('div',{class:'film-model'},row,slider,h('small',null,'Reported rows only. No interpolation.'));
}

// The caller owns the PDF session. A single view is rendered at a time, including during scrubbing.
export function playFilm(session, story, readerURL, signal) {
  const {frames,mode,equation} = filmPlan(story);
  const lifetime = new AbortController();
  const opts = {signal:lifetime.signal};
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let index = 0, view, timer, elapsed = 0, start, ready = false, ended = false;
  let playing = !reduce && frames.length > 1;
  const dialog = h('dialog', {class:'paper-film','data-testid':'film','aria-label':'Play paper'});
  const copy = h('section', {class:'film-copy'});
  const page = h('div',{class:'film-page'});
  const count = h('span', {class:'film-count'});
  const progress = h('div',{class:'film-track'});
  const play = action('play','Play',()=> {
    if (ended) { playing = true; show(0); }
    else if (playing) pause();
    else { playing = true; schedule(); }
  });
  const back = action('back','Previous',()=>jump(index-1));
  const next = action('next','Next',()=>jump(index+1));
  const close=action('close','×',()=>{dialog.close(); dialog.remove();});
  close.setAttribute('aria-label','Close player');
  const reader = readerURL ? h('a',{href:readerURL},'Open reader') : action('return','Back to reader',()=>dialog.close());
  const body = h('div',{class:'film-body'},copy,page);
  const bars = frames.map((f,i)=>{
    const mark = action('seek-'+i,h('i'),()=>jump(i));
    const label = (i+1) + '. ' + f.label + ' · Page ' + f.page;
    mark.title = label;
    mark.setAttribute('aria-label',label);
    progress.append(mark);
    return mark;
  });
  dialog.append(h('div',{class:'film-shell'},
    h('div',{class:'film-head'},h('span', {class:'film-mode','data-testid':'film-mode'},mode),
      h('strong',null,story.title),close),
    body,
    h('div',{class:'film-nav'},progress,h('div',{class:'film-controls'},count,back,play,next,reader))));
  function sync() {
    play.textContent = ended ? 'Replay' : playing ? 'Pause' : 'Play';
    play.hidden = frames.length === 1;
    back.disabled = !index;
    next.disabled = index === frames.length-1;
    count.textContent = (index+1)+' / '+frames.length;
    dialog.dataset.state = playing ? 'playing' : 'paused';
  }
  const duration = () => Math.min(24000, Math.max(6500,frames[index].quote.length*70));
  function pause() {
    if (playing && ready) elapsed += performance.now()-start;
    playing = false;
    clearTimeout(timer);
    bars[index].firstChild.style.animationPlayState = 'paused';
    sync();
  }
  function schedule() {
    clearTimeout(timer);
    sync();
    if (!ready || !playing) return;
    start = performance.now();
    bars[index].firstChild.style.animationPlayState = 'running';
    timer = setTimeout(()=>{
      if (index+1 < frames.length) show(index+1);
      else { ended = true; pause(); }
    }, Math.max(0,duration()-elapsed));
  }
  function jump(i) {
    if (!frames[i]) return;
    pause();
    show(i);
  }
  function show(i) {
    clearTimeout(timer);
    index = i; elapsed = 0; ended = ready = false;
    const {page:n,quote,label,scene} = frames[i];
    const kicker = h('p',{class:'film-label'}, label+'  /  Page '+n);
    const caption = h('blockquote',{dir:'auto','data-testid':'film-caption'},quote || 'Page '+n+' of '+session.pages);
    if (quote.length>120) caption.classList.add('long');
    clear(copy).append(kicker,caption);
    if (!quote) copy.append(h('p',null,'No readable passage detected. This tour shows original pages only.'));
    if (scene.kind === 'equation') copy.append(experiment(scene,pause,session.sha256));
    else if (scene.kind === 'table') copy.append(observations(scene,pause));
    else if (equation >= 0) copy.append(action('equation','Try the equation',()=>jump(equation)));
    else if (i === 0 && frames.some(f=>f.scene.kind==='table')) {
      copy.append(action('table','Explore the table',()=>jump(frames.findIndex(f=>f.scene.kind==='table'))));
    }
    copy.scrollTop = 0;
    bars.forEach((b,j)=>{
      b.setAttribute('aria-current',j===i?'step':'false');
      b.replaceChildren(h('i',{style:'animation-duration:'+duration()+'ms;width:'+(j<i?'100%':'0')}));
    });
    view?.destroy();
    const current = view = pageView(session,n,{width:480,height:590,focus:false,quote,minLength:scene.kind==='equation'?3:undefined});
    clear(page).append(current.el);
    sync();
    current.ready.then(({found})=>{
      if (view !== current || lifetime.signal.aborted) return;
      if (!found && quote) kicker.append(' · No exact highlight');
      ready = true;
      schedule();
    });
  }
  document.body.append(dialog);
  dialog.showModal();
  const resize = new ResizeObserver(([entry])=>{
    const {width,height} = entry.contentRect;
    page.style.setProperty('--fit', Math.min(1.5,width*.96/480,height*.96/590));
  });
  resize.observe(page);
  dialog.addEventListener('keydown',e=>{
    if (e.target.matches('input')) return;
    if (e.key==='ArrowLeft' || e.key==='ArrowRight') {
      e.preventDefault();
      jump(index+(e.key==='ArrowLeft'?-1:1));
    }
  });
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) pause(); },opts);
  signal?.addEventListener('abort',()=>dialog.close(),opts);
  const finished = new Promise(resolve=>dialog.addEventListener('close',()=>{
    lifetime.abort(); clearTimeout(timer); resize.disconnect(); view?.destroy(); dialog.remove(); resolve();
  },{once:true}));
  show(0);
  return finished;
}
