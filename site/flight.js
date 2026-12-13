// Only load PDF.js and the local database after a reader chooses a paper.
const $ = id => document.getElementById(id);
const file = $('local-paper');
let busy = false;
async function open(files) {
  if (busy || document.querySelector('dialog[open]')) return;
  const status = $('intake');
  if (files && files.length !== 1) {
    status.textContent = 'Choose one PDF here, or open up to ten together in the Library.';
    return;
  }
  busy = $('choose').disabled = $('sample').disabled = true;
  status.textContent = 'Opening the PDF in this browser…';
  let session;
  try {
    const [{ keepPaper }, { readSession, playFilm }] = await Promise.all([
      import('./ui/paper.js'), import('./ui/film.js')
    ]);
    let selected = files?.[0];
    if (!selected) {
      const res = await fetch('./samples/bounce-note.pdf');
      if (!res.ok) throw Error('Sample unavailable. Try a local PDF.');
      selected = new File([await res.blob()], 'How high will the ball bounce.pdf', {type: 'application/pdf'});
    }
    if (await selected.slice(0,5).text() !== '%PDF-') throw Error('Choose a PDF file to play.');
    session = await keepPaper(selected);
    const story = await readSession(session, undefined, (n,total) => {
      status.textContent = 'Looking for passages and equations · ' + n + ' / ' + total;
    });
    status.textContent = 'Saved in your local library. Open another PDF anytime.';
    await playFilm(session, story, './app.html#/paper/' + session.sha256);
  } catch (error) {
    status.textContent = error.name === 'PasswordException' ? 'Open an unlocked copy of the PDF.' :
      error.name === 'QuotaExceededError' ? 'This browser has no storage left for this PDF.' :
      'Could not open this file. ' + error.message;
  } finally {
    busy = $('choose').disabled = $('sample').disabled = false;
    await session?.pdf.close();
  }
}
$('choose').onclick = () => file.click();
$('sample').onclick = () => open();
file.onchange = () => {
  if (file.files.length) open([...file.files]);
  file.value = '';
};
window.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  $('drop').hidden = busy || !!document.querySelector('dialog[open]');
});
window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true; });
window.addEventListener('drop', e => {
  e.preventDefault();
  $('drop').hidden = true;
  open([...e.dataTransfer.files]);
});

// Little folds of paper catch the light in a shallow current around the pointer.
const air = $('air');
const ctx = air.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let frame, last, visible, breeze = 0;
const folds = Array.from({length: 42}, () => ({
  x: Math.random(), y: Math.random(), size: 1 + Math.random() ** 3 * 7, angle: Math.random() * 6,
}));
function draw(now) {
  const dt = Math.min(50, now - last) / 1000;
  last = now;
  const w = air.clientWidth, h = air.clientHeight;
  const d = Math.min(2, devicePixelRatio);
  if (air.width !== Math.round(w*d) || air.height !== Math.round(h*d)) {
    air.width = Math.round(w*d); air.height = Math.round(h*d);
    ctx.setTransform(d,0,0,d,0,0);
  }
  ctx.clearRect(0,0,w,h);
  breeze *= Math.exp(-dt * 2);
  for (const f of folds) {
    f.x = (f.x + dt * (.012 + .004*f.size + breeze*.07)) % 1;
    f.angle += dt * (.5 + f.size*.18 + breeze*2);
    const x = w*f.x, y = h*(.06 + .83*f.y) + 22*Math.sin(f.angle*.6);
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(f.angle);
    ctx.scale(f.size, f.size*Math.cos(f.angle));
    ctx.globalAlpha = (w < 760 ? (y < h*.45 ? .65 : 0) : Math.max(0, f.x-.33)) * Math.sin(f.x*Math.PI);
    ctx.fillStyle = '#eefcff';
    ctx.beginPath(); ctx.moveTo(-1,0); ctx.lineTo(.45,-.53); ctx.lineTo(1,.27); ctx.lineTo(-.25,.53); ctx.fill();
    ctx.restore();
  }
  frame = requestAnimationFrame(draw);
}
function motion() {
  cancelAnimationFrame(frame);
  if (visible && !document.hidden && !reduced.matches && !document.querySelector('dialog[open]')) {
    last = performance.now();
    frame = requestAnimationFrame(draw);
  } else ctx.clearRect(0,0,air.width,air.height);
}
air.parentNode.addEventListener('pointermove', e => { breeze = Math.min(1, breeze + Math.abs(e.movementX)*.006); });
new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; motion(); }).observe(air);
reduced.addEventListener('change', motion);
document.addEventListener('visibilitychange', motion);
document.addEventListener('toggle', e => { if (e.target.matches('dialog')) motion(); }, true);
