import { h, svg } from './dom.js';

const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const test = id => ({'data-testid': id});
const keyOf = gap => gap.left + ':' + gap.right;
const finitePair = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const fmt = (n, places = 2) => Number(n).toFixed(places);
const wholeFrame = (n, length) => Number.isInteger(n) && n >= 1 && n <= length;

// A center-of-interval seek avoids rounding into the preceding decoded image; the public time
// remains the start of the 1-based frame, and scientific coordinates are never rescaled.
export function sourceFrameTime(frame, fps, inside = false) {
  if (!Number.isInteger(frame) || frame < 1 || !Number.isFinite(fps) || fps <= 0) throw new RangeError('Invalid frame mapping.');
  return (frame - 1 + (inside ? .5 : 0)) / fps;
}
export function frameForTime(time, fps, length) {
  return clamp(Math.floor(time * fps + 1e-7) + 1, 1, length);
}
export function detailCrop(width, height, [cx, cy]) {
  const w = Math.min(width, height * 16 / 9, Math.max(96, Math.min(width * .24, 368)));
  const h = w * 9 / 16;
  return {x: clamp(cx - w / 2, 0, width - w), y: clamp(cy - h / 2, 0, height - h), w, h};
}
export function inView([x, y], v) {
  return x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h;
}
export function pointFromView(x, y, rect, view) {
  if (!(rect.width > 0 && rect.height > 0)) return null;
  const u = (x - rect.left) / rect.width, v = (y - rect.top) / rect.height;
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return null;
  return [view.x + (x - rect.left) * (view.w / rect.width), view.y + (y - rect.top) * (view.h / rect.height)];
}
export function playWindow(left, right, target, fps, length) {
  return {start: Math.max(1, left - Math.round(fps * 1.5)), end: Math.min(length, right + Math.round(fps)), stop: target};
}

const abortError = () => new DOMException('Stopped', 'AbortError');
function check(signal) { if (signal.aborted) throw abortError(); }
function waitFor(video, events, ready, signal) {
  check(signal);
  if (video.error) return Promise.reject(new Error('This browser could not decode the selected MP4.'));
  if (ready()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = error => {
      clearTimeout(timer);
      for (const name of events) video.removeEventListener(name, next);
      video.removeEventListener('error', fail); signal.removeEventListener('abort', abort);
      if (error) reject(error); else resolve();
    };
    const next = () => { if (ready()) done(); };
    const fail = () => done(new Error('This browser could not decode the selected MP4.'));
    const abort = () => done(abortError());
    const timer = setTimeout(() => done(new Error('The selected MP4 did not yield a decoded frame.')), 12000);
    for (const name of events) video.addEventListener(name, next);
    video.addEventListener('error', fail); signal.addEventListener('abort', abort, {once:true});
  });
}
function delay(ms, signal) {
  check(signal);
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(abortError()); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, Math.max(0, ms));
    signal.addEventListener('abort', abort, {once:true});
  });
}
function frameDecoder(media) {
  if (media.kind === 'jpeg-sequence' && typeof media.frameBlob === 'function') {
    return {
      async read(frame, signal) {
        check(signal);
        const bytes = await media.frameBlob(frame);
        check(signal);
        if (!(bytes instanceof Blob) || bytes.size === 0) throw new Error('The selected sequence is missing this image.');
        const sig = new Uint8Array(await bytes.slice(0,3).arrayBuffer());
        if (sig[0]!==255 || sig[1]!==216 || sig[2]!==255) throw new Error('The selected frame is not a numbered JPEG image.');
        check(signal);
        const bitmap = await createImageBitmap(bytes);
        if (signal.aborted) { bitmap.close(); throw abortError(); }
        return {image:bitmap, width:bitmap.width, height:bitmap.height, release:() => bitmap.close()};
      },
      pause() {}, close() {}
    };
  }
  if (media.kind !== 'mp4' || !(media.blob instanceof Blob) || !media.blob.size)
    throw new Error('Select a local MP4 or numbered JPEG sequence to watch this clip.');
  const url = URL.createObjectURL(media.blob), video = document.createElement('video');
  video.preload = 'auto'; video.muted = true; video.playsInline = true; video.src = url;
  const packet = () => ({image:video, width:video.videoWidth, height:video.videoHeight, release(){}});
  return {
    async read(frame, signal) {
      video.pause();
      await waitFor(video, ['loadedmetadata'], () => video.readyState >= 1, signal);
      check(signal);
      // A mislabeled, truncated clip must not display its last picture as a later scientific frame.
      const t = sourceFrameTime(frame, media.fps, true);
      if (!Number.isFinite(video.duration) || t >= video.duration + .001)
        throw new Error('The selected MP4 ends before this frame.');
      if (Math.abs(t - video.currentTime) > .001 || video.readyState < 2) video.currentTime = t;
      await waitFor(video, ['seeked','loadeddata','canplay'], () => !video.seeking &&
        video.readyState >= 2 && Math.abs(video.currentTime - t) < .25 / media.fps, signal);
      return packet();
    },
    async playTo(end, onFrame, signal) {
      check(signal);
      await video.play();
      check(signal);
      await new Promise((resolve, reject) => {
        let ticket, timer, finished = false;
        const useVideoClock = typeof video.requestVideoFrameCallback === 'function';
        const finish = error => {
          if (finished) return;
          finished = true; video.pause();
          if (ticket != null) {
            if (useVideoClock) video.cancelVideoFrameCallback(ticket); else cancelAnimationFrame(ticket);
          }
          clearTimeout(timer); signal.removeEventListener('abort', abort);
          video.removeEventListener('ended', ended); video.removeEventListener('error', failed);
          if (error) reject(error); else resolve();
        };
        const abort = () => finish(abortError());
        const ended = () => finish();
        const failed = () => finish(new Error('Playback stopped before the end of the selected context.'));
        let previous = -1;
        const tick = (_now, metadata) => {
          const frame = useVideoClock ? clamp(1 + Math.round(metadata.mediaTime * media.fps), 1, media.length)
            : frameForTime(video.currentTime, media.fps, media.length);
          if (frame >= end) { finish(); return; }
          if (frame !== previous) {
            previous = frame;
            try {onFrame(frame, packet());} catch(error) {finish(error);return;}
          }
          schedule();
        };
        const schedule = () => { ticket = useVideoClock ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick); };
        signal.addEventListener('abort', abort, {once:true});
        video.addEventListener('ended', ended); video.addEventListener('error', failed);
        timer = setTimeout(failed, 15000 + 1000 * Math.max(0, sourceFrameTime(end, media.fps) - video.currentTime));
        schedule();
      });
    },
    pause:() => video.pause(),
    close() { video.pause(); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); }
  };
}

const symbols = {
  left:  {name:'Previous raw', color:'#9bd9ff', glyph:'△'},
  right: {name:'Next raw', color:'#9bd9ff', glyph:'▽'},
  linear:{name:'Straight line', color:'#ffd25b', glyph:'◇'},
  full:  {name:'BR-26s-Full', color:'#e4a5ff', glyph:'□'},
  ref:   {name:'Human center', color:'#8ef7c1', glyph:'⊕'},
  guess: {name:'Your mark', color:'#fff', glyph:'×'}
};
const markerKeys = ['left','right','linear','full','ref'];
function markers(gap, detail, guess) {
  return {left:gap.left_raw, right:gap.right_raw, linear:detail.linear, full:detail.full, ref:detail.reference,
    ...(guess?.point ? {guess:guess.point} : {})};
}
function markerShape(key, [x, y], unit) {
  // Widths stay readable on a phone; only the reference scoring radius has a scientific size.
  const r = (key === 'ref' ? 4 : key === 'guess' ? 7 : 6) * unit, d2 = r * .78;
  const paths = {
    left:'M0 '+(-r)+' L'+r+' '+d2+' H'+(-r)+' Z',
    right:'M0 '+r+' L'+r+' '+(-d2)+' H'+(-r)+' Z',
    linear:'M0 '+(-r)+' L'+r+' 0 0 '+r+' '+(-r)+' 0 Z',
    full:'M'+(-d2)+' '+(-d2)+' H'+d2+' V'+d2+' H'+(-d2)+' Z',
    ref:'M'+(-r)+' 0 H'+r+' M0 '+(-r)+' V'+r,
    guess:'M'+(-r)+' '+(-r)+' L'+r+' '+r+' M'+r+' '+(-r)+' L'+(-r)+' '+r
  };
  const attributes = {d:paths[key], fill:'none', 'vector-effect':'non-scaling-stroke', 'stroke-linejoin':'round','stroke-linecap':'round'};
  return svg('g', {transform:'translate('+x+' '+y+')','data-marker':key},
    svg('path', {...attributes, stroke:'#16221e','stroke-width':4}),
    svg('path', {...attributes, stroke:symbols[key].color, 'stroke-width':1.9}));
}

function viewport(kind) {
  const canvas = h('canvas', {'aria-hidden':'true'}), overlay = svg('svg', {'aria-hidden':'true',preserveAspectRatio:'none'});
  const surface = h('div', {class:'wx-film__surface',...test('wx-'+kind+'-surface')}, canvas, overlay);
  const note = h('figcaption', {class:'wx-film__caption'});
  const fig = h('figure',{class:'wx-film__viewport wx-film__viewport--'+kind},
    h('div',{class:'wx-film__view-title'}, h('span',null,kind === 'full' ? '01  /  Full frame' : '02  /  Detail crop'),
      h('span', {class:'wx-film__view-hint'}, kind === 'full' ? 'Source view' : 'Human center')),
    surface, note);
  return {fig, surface, canvas, overlay, note};
}
function paintView(p, v, image) {
  p.surface.style.aspectRatio = v.w + ' / ' + v.h;
  const w = Math.max(1,Math.round(v.w)), h = Math.max(1,Math.round(v.h));
  if (p.canvas.width !== w) p.canvas.width = w;
  if (p.canvas.height !== h) p.canvas.height = h;
  p.canvas.getContext('2d', {alpha:false}).drawImage(image, v.x,v.y,v.w,v.h,0,0,w,h);
  p.overlay.setAttribute('viewBox',[v.x,v.y,v.w,v.h].join(' '));
}
function plot(p, v, pts, revealed) {
  p.overlay.replaceChildren();
  const unit = v.w / (p.surface.getBoundingClientRect().width || v.w);
  if (revealed && pts.ref) {
    const [cx, cy] = pts.ref;
    p.overlay.append(svg('circle',{cx,cy,r:20, fill:'#2be595','fill-opacity':'.10',
      stroke:'#172820','stroke-width':3.5,'vector-effect':'non-scaling-stroke'}),
      svg('circle',{cx,cy,r:20,fill:'none',stroke:symbols.ref.color,'stroke-width':1.7,
        'vector-effect':'non-scaling-stroke','data-scoring-radius':'20'}));
  }
  for (const [key, point] of Object.entries(pts)) if (inView(point, v)) p.overlay.append(markerShape(key, point, unit));
}
function viewCaption(pts, v, base, tag) {
  const outside = Object.keys(pts).filter(k => !inView(pts[k],v)).map(k => symbols[k].name);
  return outside.length ? base+' Outside '+tag+': '+outside.join(', ')+'.' : base;
}
const btn = (id, text, action, className = '') => h('button',
  {type:'button',class:'wx-film__btn '+className,...test(id),onclick:action},text);
const legendKey = key => h('span', {class:'wx-film__legend-key'},
  h('b',{class:'wx-film__symbol wx-film__symbol--'+key,'aria-hidden':'true'},symbols[key].glyph), symbols[key].name);

function buildEvidence(detail, gap, guess, media, excluded) {
  const hit = d => d <= 20, le = detail.linear_error_px, fe = detail.full_error_px;
  const outcome = hit(le) && hit(fe) ? 'Both methods hit' : hit(le) ? 'Only the line hits' : hit(fe) ? 'Only Full hits' : 'Neither method hits';
  const table = h('table',{},h('caption',{},'Positions and errors in original image pixels. Errors below retain the computed precision.'),
    h('thead',{},h('tr',{},...['Source','Frame','X (px)','Y (px)','Error (px)','At 20 px'].map(t=>h('th',{scope:'col'},t)))));
  const rows = h('tbody'); table.append(rows);
  function row(key, frame, pair, err, state) {
    rows.append(h('tr',{'data-source':key},h('th',{scope:'row'},symbols[key].name),h('td',{},frame),
      h('td',{},String(pair[0])),h('td',{},String(pair[1])),h('td',{},err == null ? '—' : String(err)),
      h('td',{},state)));
  }
  row('left',gap.left,gap.left_raw,null,'Raw observation');
  row('right',gap.right,gap.right_raw,null,'Raw observation');
  row('linear',detail.frame,detail.linear,le,hit(le)?'Hit':'Miss');
  row('full',detail.frame,detail.full,fe,hit(fe)?'Hit':'Miss');
  row('ref',detail.frame,detail.reference,null,'Human annotation');
  if (guess?.point) {
    const e = Math.hypot(guess.point[0]-detail.reference[0],guess.point[1]-detail.reference[1]);
    row('guess',detail.frame,guess.point,e,hit(e)?'Hit':'Miss');
  }
  const chip = (name,num) => h('div',{class:'wx-film__metric'},h('span',{},name),h('strong',{},fmt(num),h('small',{},' px')));
  const meta = 'Frame '+detail.frame+' · Image ID '+detail.image_id+' · '+media.width+' × '+media.height+' source pixels.';
  const exclusions = Object.entries(excluded ?? {}).filter(([,n])=>Number.isInteger(n) && n>=0);
  const exclusionsNote = exclusions.length ? h('p',{},'Source exclusions for this clip: '+
    exclusions.map(([k,n])=>k.replaceAll('_',' ')+' ('+n+')').join('; ')+'.') : null;
  return [
    h('div',{class:'wx-film__scoreline'},h('div',{},h('p',{class:'wx-film__kicker'},'Frame '+detail.frame+'  /  re-scored archived predictions'),
      h('h3',{},outcome)),h('div',{class:'wx-film__metrics'},chip('Straight line',le),chip('BR-26s-Full',fe))),
    h('details',{class:'wx-film__numbers',open:true},h('summary',{},'Numerical evidence'),h('p',{},meta),
      h('div',{class:'wx-film__table-scroll',tabindex:'0','aria-label':'Scrollable coordinates and errors'},table),
      h('p',{},'Hit rule: Euclidean distance ≤ 20 source pixels from the human center; equality counts. Raw anchors are from their own frames, projected onto this picture for comparison.'),
      h('p',{},'This window has known rows, two finite raw anchors, one matching ball track throughout and a finite archived Full prediction on every missing frame. Ambiguous labels, unknown rows, missing anchors or predictions, and track switches are excluded.'),exclusionsNote)
  ];
}

export function mountFootballPlayer(root, {clip, gaps = [], initialFrame, onReveal = () => {}, excluded} = {}) {
  const media = clip?.media, binding = clip?.binding;
  const section = h('section',{class:'wx-film',...test('wx-player'),'aria-label':'Football film room'});
  root.replaceChildren(section);
  if (!media || ![media.width,media.height,media.length].every(n=>Number.isInteger(n)&&n>0) ||
      !(Number.isFinite(media.fps) && media.fps > 0)) {
    section.append(h('p',{},'Select a local clip with its dimensions, frame count and frame rate to open the film room.'));
    return () => section.remove();
  }
  const {width,height,length,fps} = media, fullView = {x:0,y:0,w:width,h:height};
  const available = gaps.filter(g=>g?.frames?.length && finitePair(g.left_raw) && finitePair(g.right_raw));
  const byFrame = new Map();
  for (const gap of available) for (const detail of gap.frames) byFrame.set(detail.frame, {gap,detail});
  let gap = byFrame.get(initialFrame)?.gap ?? available[0] ?? null;
  let target = byFrame.get(initialFrame)?.detail.frame ?? gap?.frames[0].frame ?? (wholeFrame(initialFrame,length) ? initialFrame : 1);
  let current = target, displayed = null, guess = null, revealed = false, playing = false, cropFirst = false, ink = true;
  let decoder, job = new AbortController(), cached = null, disposed = false, warning = '';
  const detail = () => byFrame.get(target)?.detail;
  const full = viewport('full'), crop = viewport('crop');
  crop.fig.hidden = true;
  const panelGrid = h('div',{class:'wx-film__panels',...test('wx-stage'),tabindex:'0',role:'group',
    'aria-label':'Film viewer. Use left and right arrow keys to step one source frame.'},full.fig, crop.fig);
  const status = h('p',{class:'wx-film__status',role:'status',...test('wx-player-status')});
  const location = h('span',{class:'wx-film__time',...test('wx-readout')});
  const position = h('input',{type:'number',min:1,max:length,step:1,value:current,'aria-label':'Source frame number',...test('wx-frame')});
  const scrub = h('input',{type:'range',min:1,max:length,step:1,value:current,'aria-label':'Seek to source frame',...test('wx-scrub')});
  const gapSelect = h('select',{'aria-label':'Eligible window',...test('wx-gap')},
    ...available.map(g=>h('option',{value:keyOf(g)},'Frames '+g.left+' → '+g.right+'  ·  '+g.frames.length+' missing')));
  const targetSelect = h('select',{'aria-label':'Missing frame to inspect',...test('wx-target')});
  const gapField = h('label',{class:'wx-film__field'},h('span',{},'Eligible window'),gapSelect);
  const targetField = h('label',{class:'wx-film__field'},h('span',{},'Target frame'),targetSelect);
  const fullBtn = btn('wx-full-view','Full frame',()=>setView(false));
  const cropBtn = btn('wx-crop-view','Detail crop',()=>setView(true));
  const inkBtn = btn('wx-overlay','Hide markers',()=>{ink=!ink;update();});
  const switcher = h('div',{class:'wx-film__switch','aria-label':'Viewer options'},fullBtn,cropBtn,inkBtn);
  const legend = h('div',{class:'wx-film__legend','aria-label':'Marker legend'},...markerKeys.map(legendKey));
  crop.fig.append(legend);
  const playBtn = btn('wx-play','▶  Play context',()=>{ if (playing) jump(current); else void playback(); },'wx-film__btn--play');
  const prevBtn = btn('wx-prev','←',()=>jump(current-1)), nextBtn = btn('wx-next','→',()=>jump(current+1));
  prevBtn.setAttribute('aria-label','Previous frame'); nextBtn.setAttribute('aria-label','Next frame');
  const returnBtn = btn('wx-return','Return to target',()=>jump(target),'wx-film__btn--text');
  const leftAnchor = btn('wx-anchor-left','',()=>jump(gap.left,true),'wx-film__btn--text');
  const rightAnchor = btn('wx-anchor-right','',()=>jump(gap.right,true),'wx-film__btn--text');
  const anchors = h('div',{class:'wx-film__anchors'},h('span',{},'Raw anchors:'),leftAnchor,rightAnchor);
  const lineBtn = btn('wx-guess-line','Straight line',()=>choose({method:'line'}));
  const fullGuessBtn = btn('wx-guess-full','BR-26s-Full',()=>choose({method:'full'}));
  const revealBtn = btn('wx-reveal','Show result',()=>{ if (revealed) hide(); else reveal(); },'wx-film__btn--reveal');
  const resetBtn = btn('wx-clear-guess','Change prediction',()=>{guess=null; update();});
  const guessText = h('p',{class:'wx-film__guess-copy',...test('wx-guess-status')});
  const guessBox = h('div',{class:'wx-film__guess'},h('div',{},h('p',{class:'wx-film__kicker'},'Your prediction'),
    h('h3',{},'Which method lands closer?'),guessText),
    h('div',{class:'wx-film__choices'},lineBtn,fullGuessBtn,resetBtn,revealBtn));
  const evidence = h('div',{class:'wx-film__evidence',...test('wx-evidence'),hidden:true});
  const shortcut = btn('wx-alternate-frame','Try frame 481',()=>{
    const next = target === 481 ? 208 : 481; if (byFrame.has(next)) jump(next);
  },'wx-film__btn--text');
  const transport = h('div',{class:'wx-film__transport'},h('div',{class:'wx-film__transport-line'},playBtn,
    h('div',{class:'wx-film__stepper'},prevBtn,h('label',{},'Frame ',position),h('span',{},'/ '+length),nextBtn),location),scrub,
    h('div',{class:'wx-film__context-row'},status,h('div',{class:'wx-film__waypoints'},anchors,returnBtn)));
  section.append(h('div',{class:'wx-film__header'},h('div',{},h('p',{class:'wx-film__kicker'},'Film room'),
    h('h2',{},'Inspect the missing ball')),h('div',{class:'wx-film__binding'},h('strong',{},binding?.clip ?? 'Selected clip'),
       h('span',{},[binding?.split,fps+' fps',width+' × '+height].filter(Boolean).join('  /  ')))),
    h('div',{class:'wx-film__selectors'},gapField,targetField,shortcut,switcher),panelGrid,transport);
  if (gap) section.append(guessBox,evidence);
  else section.append(h('div',{class:'wx-film__empty',...test('wx-empty')},h('strong',{},'Insufficient evidence. '),
    'There are no eligible windows here. You can still step through the source footage.'));
  const refreshTargets = () => {
    if (!gap) { gapField.hidden = true; targetField.hidden = true; anchors.hidden=true; return; }
    gapSelect.value = keyOf(gap);
    leftAnchor.textContent = String(gap.left);rightAnchor.textContent = String(gap.right);
    leftAnchor.setAttribute('aria-label','Inspect previous raw observation on frame '+gap.left);
    rightAnchor.setAttribute('aria-label','Inspect next raw observation on frame '+gap.right);
    targetSelect.replaceChildren(...gap.frames.map(d=>h('option',{value:d.frame},String(d.frame))));
    targetSelect.value = String(target);
  };
  function setView(wantsCrop) {
    if (wantsCrop && !revealed) return;
    cropFirst = wantsCrop; update();
  }
  function redraw() {
    const actual = detail(), show = !!(revealed && actual && displayed === target && cached);
    const anchor = !playing && !show && gap && displayed!=null ?
      displayed===gap.left ? 'left' : displayed===gap.right ? 'right' : null : null;
    const pts = show ? markers(gap,actual,guess) : anchor ? {[anchor]:gap[anchor+'_raw']} :
      guess?.point && displayed===target ? {guess:guess.point} : {};
    if (cached) paintView(full,fullView,cached.image);
    else {full.canvas.getContext('2d').clearRect(0,0,full.canvas.width,full.canvas.height); full.surface.style.aspectRatio = width+' / '+height;}
    plot(full,fullView,show && !ink ? {} : pts,show && ink);
    full.note.textContent = show ? viewCaption(pts,fullView,'All positions in the original coordinate system.','source image') :
      anchor ? symbols[anchor].name+' on frame '+displayed+': ('+fmt(pts[anchor][0])+', '+fmt(pts[anchor][1])+') in source pixels.' :
      (guess?.point ? 'Your white cross marks your prediction.' : 'Original footage · source coordinates');
    crop.fig.hidden = !show; panelGrid.classList.toggle('wx-film__panels--two',show);
    panelGrid.classList.toggle('wx-film__panels--crop',show && cropFirst);
    if (show) {
      const v = detailCrop(width,height,actual.reference);
      paintView(crop,v,cached.image); plot(crop,v,ink?pts:{},ink);
      crop.note.textContent = viewCaption(pts,v,ink ? 'Scoring ring: 20 px radius.' : 'Markers hidden for inspection.','crop');
      crop.surface.dataset.sourceRect = [v.x,v.y,v.w,v.h].join(',');
    } else { crop.overlay.replaceChildren(); crop.note.textContent = ''; delete crop.surface.dataset.sourceRect;
      crop.canvas.getContext('2d').clearRect(0,0,crop.canvas.width,crop.canvas.height); }
    panelGrid.dataset.displayedFrame = displayed == null ? '' : String(displayed);
    section.dataset.playing = String(playing); section.dataset.revealed = String(show);
  }
  function transportText() {
    if (document.activeElement !== position || Number(position.value) !== current) position.value = String(current);
    scrub.value = String(current); prevBtn.disabled = current <= 1; nextBtn.disabled = current >= length;
    const sec = sourceFrameTime(current,fps);
    location.textContent = String(Math.floor(sec / 60)).padStart(2,'0')+':'+fmt(sec%60,3).padStart(6,'0')+'  ·  '+(playing?'Playing':'Frame '+current);
    const message = warning || (playing ? (gap?'Watching both sides of the gap; playback returns to frame '+target+'.':'Playing the selected source context.') :
      displayed == null ? 'Opening source frame '+current+'…' : !gap ? 'Source frame '+current+'.' :
      current === target ? 'Stopped on missing frame '+target+'.' :
      'Inspecting frame '+current+'. The selected missing frame is '+target+'.');
    if (status.textContent!==message) status.textContent=message;
    status.classList.toggle('wx-film__status--warning',!!warning);
    returnBtn.hidden = !gap || current === target || playing; returnBtn.textContent = 'Return to frame '+target;
    playBtn.textContent = playing ? 'Ⅱ  Pause' : '▶  Play context';
  }
  function update() {
    const ready = !!(gap && current === target && displayed === target && cached && !playing && !warning);
    transportText(); redraw();
    switcher.hidden = !revealed; cropBtn.disabled = !revealed;
    fullBtn.setAttribute('aria-pressed',String(!cropFirst)); cropBtn.setAttribute('aria-pressed',String(cropFirst));
    inkBtn.setAttribute('aria-pressed',String(ink));inkBtn.textContent=ink?'Hide markers':'Show markers';
    shortcut.hidden = !(binding?.clip === 'SNGS-021' && revealed && byFrame.has(208) && byFrame.has(481));
    shortcut.textContent = 'Try frame '+(target === 481 ? 208 : 481)+' →';
    revealBtn.disabled = !ready; resetBtn.hidden = !guess || revealed;
    lineBtn.disabled = fullGuessBtn.disabled = !ready || !!guess || revealed;
    lineBtn.setAttribute('aria-pressed', String(guess?.method==='line'));
    fullGuessBtn.setAttribute('aria-pressed', String(guess?.method==='full'));
    revealBtn.textContent = revealed ? 'Hide result' : 'Show result';
    guessText.textContent = guess?.point ? 'Your mark: ('+fmt(guess.point[0],1)+', '+fmt(guess.point[1],1)+') in source pixels.' :
      guess?.method ? 'Your pick: '+(guess.method==='line'?'straight line.':'BR-26s-Full.') :
      revealed ? 'Result shown without a prediction.' : 'Pick a method or mark the ball on the full frame. You can also reveal without guessing.';
    full.surface.classList.toggle('wx-film__surface--pick',ready&&!revealed&&!guess);
  }
  function forget() {
    revealed=false; guess=null; cropFirst=false; ink=true; evidence.hidden=true; evidence.replaceChildren();
    onReveal(null);
  }
  function hide() { forget(); update(); }
  function choose(choice) {
    if (!gap || revealed || guess || displayed!==target || playing || warning) return;
    guess=choice; update();
  }
  function reveal() {
    if (!gap || !cached || displayed !== target || playing || warning) return;
    const d = detail();
    if (!d || ![d.reference,d.linear,d.full].every(finitePair) || ![d.full_error_px,d.linear_error_px].every(Number.isFinite)) return;
    revealed=true; legend.replaceChildren(...markerKeys.map(legendKey),...(guess?.point?[legendKey('guess')]:[]));
    evidence.replaceChildren(...buildEvidence(d,gap,guess,media,excluded)); evidence.hidden=false;
    update(); onReveal({gap,detail:d,guess});
  }
  function accept(frame, packet) {
    if (packet.width!==width || packet.height!==height) {
      packet.release(); throw new Error('Decoded image dimensions do not match the selected frame mapping.');
    }
    cached?.release(); cached=packet; current=frame; displayed=frame; warning='';
  }
  function fresh() {
    job.abort(); decoder?.pause(); job=new AbortController(); return job.signal;
  }
  function fail(error, signal) {
    if (signal.aborted || disposed || error?.name==='AbortError') return;
    warning = 'Frame unavailable. '+(['The selected','This browser','Decoded image','Playback stopped','Select a local'].some(p=>error?.message?.startsWith(p)) ?
      error.message : 'The selected media could not be decoded.');
    playing=false; decoder?.pause(); cached?.release(); cached=null; displayed=null;
    forget(); update();
  }
  async function load(frame) {
    const signal = fresh(); playing=false; current=frame; displayed=null; cached?.release(); cached=null; warning=''; update();
    try {
      const packet = await decoder.read(frame,signal);
      if (signal.aborted || disposed) {packet.release(); return;}
      accept(frame,packet); update();
    } catch (error) {fail(error,signal);}
  }
  function jump(n, keepWindow=false) {
    if (disposed) return;
    if (!Number.isInteger(n)) { position.value=String(current); return; }
    const frame=clamp(n,1,length);
    if (!keepWindow && byFrame.has(frame)) { gap=byFrame.get(frame).gap; target=frame; refreshTargets(); }
    forget(); void load(frame);
  }
  async function playback() {
    if (!decoder) return;
    const signal=fresh(), b=playWindow(gap?.left??current,gap?.right??current,target,fps,length);
    if (!gap) { b.start=current; b.end=Math.min(length,current+Math.round(fps*2)); b.stop=b.end; }
    forget(); playing=true; displayed=null; cached?.release(); cached=null; current=b.start; warning=''; update();
    const source = async f => {
      const p=await decoder.read(f,signal);
      if (signal.aborted || disposed) {p.release(); throw abortError();}
      accept(f,p); transportText(); redraw();
    };
    try {
      await source(b.start);
      if (b.end>b.start && decoder.playTo) {
        await decoder.playTo(b.end,(f,p)=>{if (!signal.aborted) {accept(f,p);transportText();redraw();}},signal);
      } else if (b.end>b.start) {
        const started=performance.now();
        for (let f=b.start+1;f<=b.end;f++) {await delay(started+(f-b.start)*1000/fps-performance.now(),signal); await source(f);}
      }
      check(signal); await source(b.stop); check(signal); playing=false; update();
    } catch (error) {fail(error,signal);}
  }
  gapSelect.addEventListener('change',()=>{ const picked=available.find(g=>keyOf(g)===gapSelect.value);
    if (picked) {gap=picked;target=gap.frames[0].frame;refreshTargets();jump(target,true);} });
  targetSelect.addEventListener('change',()=>jump(Number(targetSelect.value)));
  position.addEventListener('change',()=>{if (position.value==='') {position.value=String(current);return;}jump(Number(position.value));});
  scrub.addEventListener('input',()=>jump(Number(scrub.value)));
  section.addEventListener('keydown',event=>{
    if (!['ArrowLeft','ArrowRight'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.closest('select, input[type=range], textarea, [contenteditable=true]')) return;
    event.preventDefault(); jump(current+(event.key==='ArrowRight'?1:-1));
  });
  full.surface.addEventListener('click',e=>{const p=pointFromView(e.clientX,e.clientY,full.surface.getBoundingClientRect(),fullView);
    if (p) choose({point:p});});
  refreshTargets();
  const observer = new ResizeObserver(()=>{if (!disposed && !playing && cached) redraw();});
  observer.observe(panelGrid);
  try {decoder=frameDecoder(media);void load(target);}
  catch(error) {fail(error,job.signal);}
  return () => {if (disposed) return;disposed=true;job.abort();observer.disconnect();cached?.release();cached=null;
    decoder?.close();evidence.replaceChildren();section.remove();};
}
