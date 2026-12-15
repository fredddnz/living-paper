// Only load PDF.js and the local database after a reader chooses a paper.
const $ = id => document.getElementById(id);
const file = $('local-paper');
let busy = false;
let activeController = null;

if (location.hash.startsWith('#predict/')) {
  $('intake').textContent = 'Choose your matching PDF to replay this prediction.';
}
if (location.hash.startsWith('#predict/')) {
  const btn = $('leave-invite');
  btn.hidden = false;
  btn.onclick = () => {
    history.replaceState(null, '', location.pathname + location.search);
    btn.hidden = true;
    if (activeController) activeController.abort();
    const intake = $('intake');
    if (intake) intake.textContent = 'Open another PDF.';
  };
}

async function open(files, isPrediction = false) {
  if (document.querySelector('dialog[open]')) return;
  const status = $('intake');
  if (files && files.length !== 1) {
    status.textContent = 'Choose one PDF here, or open up to ten together in the Library.';
    return;
  }
  activeController?.abort();
  $('cancel-index').hidden = false;
  if (location.hash.startsWith('#predict/') && (isPrediction || !files)) history.replaceState(null, '', location.pathname);
  busy = $('choose').disabled = $('sample').disabled = true;
  status.textContent = 'Opening the PDF in this browser…';

  const controller = new AbortController();
  activeController = controller;
  const signal = controller.signal;

  let session;
  try {
    const [{ openPaper }, { readSession, playFilm }] = await Promise.all([
      import('./ui/paper.js'), import('./ui/film.js')
    ]);

    let selected = files?.[0];
    if (!selected) {
      const res = await fetch('./samples/bounce-note.pdf');
      if (!res.ok) throw Error('Sample unavailable. Try a local PDF.');
      selected = new File([await res.blob()], 'How high will the ball bounce.pdf', {type: 'application/pdf'});
    }

    if (await selected.slice(0,5).text() !== '%PDF-') throw Error('Choose a PDF file to play.');

    session = await openPaper(await selected.arrayBuffer(), selected.name);

    signal.throwIfAborted();
      const fragment = location.hash.startsWith('#predict/') ? location.hash : '';
      if (fragment) {
        const { preflightInvitation } = await import('./core/prediction-invite.js');
        const result = await preflightInvitation(fragment, session.sha256);
        if (!result.ok) {
          status.textContent = 'Different file or unsupported invitation. Choose the matching PDF.';
          return;
        }
      }
    // Build evidence
    const evidence = {pages:[],language:session.pdf.language};
    const enabled = !!fragment || isPrediction || $('allow-predictions').checked;
    const maxPages = enabled ? Math.min(32, session.pages) : 0;
    for (let n = 1; n <= maxPages; n++) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      status.textContent = `Indexing page ${n} of ${maxPages}...`;
      try { const layout = await session.pdf.layout(n); evidence.pages.push({page:n,items:layout.items}); } catch { evidence.pages.push({page:n,items:[]}); } signal.throwIfAborted();
    }

    const { compilePrediction } = await import('./core/prediction.js');
    const candidate = compilePrediction(evidence);

    if (fragment) {
        const { checkInvitation } = await import('./core/prediction-invite.js');
        const result = await checkInvitation(fragment, session.sha256, candidate);
        if (!result.ok) {
          status.textContent = 'The question has changed. Get a new invitation.';
          return;
        }
          history.replaceState(null, '', location.pathname + location.search);
        $('leave-invite').hidden = true;
      }
      signal.throwIfAborted();
    // Persist via store
    let store;
    try {
      store = await import('./store.js');
      await store.put('papers', {
        id: session.sha256,
        fileName: selected.name,
        size: selected.size,
        pages: session.pages,
        blob: selected,
        addedAt: new Date().toISOString()
      });
    } catch (e) {
      store = null;
    }

    signal.throwIfAborted();
      $('cancel-index').hidden = true;
      status.textContent = store ? 'Saved locally.' : 'In memory only.';
      if (candidate.ok) {
        const { mountPrediction } = await import('./ui/prediction.js');
        signal.throwIfAborted();
        const result = await mountPrediction({
          session,
          evidence,
          candidate,
          signal,
          onForget: () => store?.del('papers', session.sha256)
        });
        if (result === 'forgot') {
          status.textContent = 'File forgotten.';
          return;
        }
        if (result !== 'read') return;
      }
      const note = enabled && !candidate.ok ? `No verified comparison on pages 1–${maxPages}. Opening guided reading.` : '';
      const story = await readSession(session, signal, (n, total) => {
        if (!signal.aborted) status.textContent = 'Preparing guided reading · ' + n + ' / ' + total;
      });
      signal.throwIfAborted();
      if (note) status.textContent = note;
      await playFilm(session, story, store ? './app.html#/paper/' + session.sha256 : null, signal);
  } catch (error) {
    if (activeController !== controller) return; if (signal.aborted) { status.textContent = 'Cancelled'; return; }
    if (error.name === 'PasswordException') {
      status.textContent = 'Open an unlocked copy of the PDF.';
    } else if (error.name === 'QuotaExceededError') {
      status.textContent = 'This browser has no storage left for this PDF.';
    } else {
      status.textContent = 'Could not open this file. ' + error.message;
    }
  } finally {
    if (activeController === controller) {
      $('cancel-index').hidden = true;
      busy = $('choose').disabled = $('sample').disabled = false;
      activeController = null;
    }
    await session?.pdf.close();
  }
}

$('choose').onclick = () => file.click();
$('sample').onclick = () => open();
$('try-prediction').onclick = async () => {
  const { samplePdf } = await import('./core/prediction-sample.js');
  const syntheticFile = new File([samplePdf()], 'Synthetic comparison.pdf', { type: 'application/pdf' });
  open([syntheticFile], true);
};
$('cancel-index').onclick = () => {
  if (activeController) {
    activeController.abort();
  }
};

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

window.addEventListener('hashchange', () => {
  if (activeController) {
    activeController.abort();
  }
});
window.addEventListener('pagehide', () => {
  if (activeController) {
    activeController.abort();
  }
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
