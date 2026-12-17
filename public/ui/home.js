// The library: one obvious thing to do (open a paper), the papers already opened on this computer,
// works to play, and, quietly at the bottom, everything for authors and teachers.
import { h, clear, badge, fmtDate, toast, addAll, plural } from './dom.js';
import * as store from '../store.js';
import * as svc from '../services.js';
import { blankSpec, labelOf, ROLES } from '../core/model.js';
import { braessTemplate } from '../core/templates.js';
import { keepPaper, findPaper } from './paper.js';
import { MAX_PAPERS } from '../core/machine.js';
import { shelfHash, rememberIntake } from './shelf.js';
import { machineURL } from '../hosting.js';

const isPdfFile = (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';

export function importReportPanel(log, { testid = 'import-result' } = {}) {
  const ok = log.status === 'ok';
  return h('div', { class: `alert ${ok ? (log.problems.length ? 'stop' : 'ok') : 'bad'}`, role: ok ? 'status' : 'alert', 'data-testid': testid, 'data-status': log.status },
    h('p', null, h('strong', null, log.title), ` · file: ${log.fileName}`),
    log.problems.length ? h('ul', null, log.problems.map((p) => h('li', null, p))) : null,
    ok ? h('p', null, `Found ${plural(log.counts.versions, 'generation')}: `, log.lineage.map((v) => `generation ${v.generation} ${v.name}`).join(' → '),
      `; ${plural(log.counts.runs, 'run')}, ${plural(log.counts.findings, 'finding or question', 'findings or questions')}, ${plural(log.counts.verifications, 'verification record')}. All of these are the publisher's records. To check them on this machine, open the work and click "Re-run independently".`) : null,
    ok ? h('a', { class: 'btn primary', href: `#/v/${log.head}`, 'data-testid': 'open-imported' }, 'Open this work') : null,
  );
}

const HOOKS = [
  'Guess, then watch the traffic jam move when a free road opens.',
  'Add processors one by one and watch the speedup run out of steam.',
];

// What exists for a PDF on this computer, best first: a published work, a living version, the instant read.
function paperDestinations(papers, drafts, versions) {
  const parents = new Set(versions.map((v) => v.body.parentId));
  const heads = versions.filter((v) => !parents.has(v.id));
  return new Map(papers.map((p) => {
    const published = heads.find((v) => v.body.spec?.paper?.sha256 === p.id);
    if (published) return [p.id, { kind: 'published', href: '#/play/' + published.id, chip: 'Published living paper' }];
    if (drafts.some((d) => d.id === 'draft-live-' + p.id)) return [p.id, { kind: 'living', href: '#/preview/draft-live-' + p.id, chip: 'Living version' }];
    return [p.id, { kind: 'instant', href: '#/paper/' + p.id, chip: 'Instant read' }];
  }));
}

// A small picture of the first page, made once and kept with the PDF.
async function thumbnail(record) {
  if (record.thumb) return record.thumb;
  const session = await findPaper(record.id);
  if (!session) return null;
  try {
    const canvas = document.createElement('canvas');
    const task = await session.pdf.render(1, canvas, 150);
    await task.done;
    const thumb = canvas.toDataURL('image/jpeg', 0.72);
    const fresh = await store.get('papers', record.id);
    if (fresh) await store.put('papers', { ...fresh, thumb });
    return thumb;
  } finally {
    await session.pdf.close();
  }
}

export async function renderHome(root, ctx) {
  const [drafts, imports, papers, allVersions] = await Promise.all([store.all('drafts'), store.all('imports'), store.all('papers'), store.all('versions')]);

  const resultEl = h('div', { 'aria-live': 'polite' });
  const shelfEl = h('div');

  async function drawShelf() {
    const versions = await store.all('versions');
    const hasChild = new Set(versions.map((v) => v.body.parentId).filter(Boolean));
    const byWork = new Map();
    for (const v of versions) {
      if (!byWork.has(v.body.workId)) byWork.set(v.body.workId, []);
      byWork.get(v.body.workId).push(v);
    }
    clear(shelfEl);
    if (!byWork.size) {
      shelfEl.append(h('p', { class: 'hint', 'data-testid': 'shelf-empty' }, 'Published works will appear here.'));
      return;
    }
    for (const list of byWork.values()) {
      list.sort((a, b) => a.body.generation - b.body.generation || (a.body.publishedAt < b.body.publishedAt ? -1 : 1));
      shelfEl.append(h('article', { class: 'work', 'data-testid': 'work' },
        h('h3', null, list[list.length - 1].body.spec.title),
        h('p', { class: 'hint' }, list[0].body.spec.question),
        h('ul', { class: 'versions' }, list.map((v) => h('li', null,
          h('a', { href: `#/v/${v.id}`, 'data-testid': `open-${v.id}`, class: 'version-link' }, `Generation ${v.body.generation}`),
          ` · ${labelOf(ROLES, v.body.role, 'Publisher')} ${v.body.publisher?.name ?? ''} · ${fmtDate(v.body.publishedAt)} `,
          v.local?.origin === 'imported' ? badge('imported', 'warn') : badge('published here', 'ok'),
          hasChild.has(v.id) ? null : [' ', badge('latest generation', 'q'), ' ', h('a', { href: `#/play/${v.id}`, class: 'link' }, 'Play')],
          v.body.branch ? h('span', { class: 'hint' }, ` "${v.body.branch.statement}"`) : null,
        ))),
      ));
    }
  }

  async function importFiles(files) {
    if (files.length === 1 && (/\.pdf$/i.test(files[0].name) || files[0].type === 'application/pdf')) {
      await startPaper(files[0]);
      return;
    }
    clear(resultEl);
    let last = null;
    for (const file of files) {
      const workText = await file.text();
      let comparison;
      try { comparison = JSON.parse(workText); } catch { /* Legacy importer reports invalid JSON. */ }
      if (comparison?.format === 'living-paper/comparison') {
        try {
          const {rememberComparison} = await import('./comparison-entry.js');
          const suffix = await rememberComparison(comparison);
          resultEl.append(h('a',{class:'btn primary',href:'#/comparison/'+suffix,'data-testid':'open-imported'},'Open this comparison'));
        } catch(error) { resultEl.append(h('p',{role:'alert'},error.message)); }
        continue;
      }
      const { log } = await svc.importPackageText(workText, file.name);
      resultEl.append(importReportPanel(log));
      last = log;
    }
    if (last?.status === 'ok' && files.length === 1) toast('Import finished. You can open the work now.');
    await drawShelf();
  }

  const fileInput = h('input', { type: 'file', accept: '.json,.lpaper,application/json', multiple: true, 'data-testid': 'import-file', class: 'file', onchange: async () => { await importFiles([...fileInput.files]); fileInput.value = ''; } });
  const drop = h('div', { class: 'drop', 'data-testid': 'import-drop' },
    h('p', null, h('strong', null, 'Import a work file'), ' — drag the .lpaper.json file you were sent here, or'),
    h('label', { class: 'btn' }, 'Choose a file', fileInput),
    h('p', { class: 'hint' }, 'Import checks the package and its history. Open the work to run its formula or bind local evidence for an empirical score.'),
  );
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); await importFiles([...e.dataTransfer.files]); });

  async function newDraft(spec, from) {
    const draft = { id: 'draft-' + crypto.randomUUID(), parentVersionId: null, spec, meta: { contribution: '', changeNote: '', from }, updatedAt: svc.now() };
    await store.put('drafts', draft);
    ctx.navigate(`#/edit/${draft.id}`);
  }

  await drawShelf();

  const paperStatus = h('div', { class: 'hint motion-status', 'data-testid': 'pdf-open-status', role: 'status' });
  let opening = false;
  let samples = [];
  async function openBoundVersion(id, digest) {
    const bench = await store.get('workbench', id);
    if (bench?.paperId && bench.paperId !== digest) await store.put('workbench', { ...bench, paperId: digest });
    if (root.isConnected) ctx.navigate('#/v/' + id);
  }
  async function importSample(sample) {
    const response = await fetch('./samples/' + encodeURIComponent(sample.file), { cache: 'no-store' });
    if (!response.ok) throw new Error('This sample file could not be opened.');
    return svc.importPackageText(await response.text(), sample.file);
  }
  async function openSample(sample, expectedPaper, { play = false } = {}) {
    const { log, report } = await importSample(sample);
    if (!log.head) { clear(resultEl).append(importReportPanel(log)); return false; }
    if (expectedPaper && report.head.body.spec.paper?.sha256 !== expectedPaper) return false;
    if (expectedPaper) await openBoundVersion(log.head, expectedPaper);
    else if (root.isConnected) ctx.navigate((play ? '#/play/' : '#/v/') + log.head);
    return true;
  }
  async function startPaper(file) {
    if (opening) return;
    opening = true;
    paperStatus.textContent = 'Opening the PDF on this computer…';
    let session;
    try {
      session = await keepPaper(file);
      if (!root.isConnected) return;
      const digest = session.sha256;
      const editions = (await store.all('versions')).filter((v) => v.body.spec.paper?.sha256 === digest);
      const parents = new Set(editions.map((v) => v.body.parentId));
      const heads = editions.filter((v) => !parents.has(v.id));
      if (heads.length === 1) { await openBoundVersion(heads[0].id, digest); return; }
      if (heads.length > 1) {
        clear(paperStatus).append('Choose a saved work for this PDF.', h('ul', null, heads.map((v) => h('li', null,
          h('button', { type: 'button', class: 'link', onclick: () => openBoundVersion(v.id, digest) },
            v.body.spec.title + ' · ' + v.body.publisher.name + ' · generation ' + v.body.generation)))));
        return;
      }
      const sample = samples.find((s) => s.paperSha256 === digest);
      if (sample && await openSample(sample, digest)) return;
      if (root.isConnected) ctx.navigate('#/paper/' + digest);
    } catch (e) {
      paperStatus.textContent = e.message;
    } finally {
      opening = false;
      await session?.pdf.close();
    }
  }
  // Several PDFs at once make a shelf: each is read and kept here, the same paper counts once, and the
  // shelf shows the paper machines that join some of them. More than ten: the reader chooses first.
  const limitEl = h('div', { 'aria-live': 'polite' });
  function chooseSome(files) {
    const boxes = files.map((f, i) => h('input', { type: 'checkbox', checked: true, 'data-testid': `home-pick-${i}`, onchange: () => count() }));
    const counter = h('strong', { 'data-testid': 'home-pick-count' });
    const go = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'home-pick-go', onclick: () => startShelf(files.filter((_, i) => boxes[i].checked)) }, 'Read these together');
    const count = () => {
      const n = boxes.filter((b) => b.checked).length;
      counter.textContent = `${n} chosen`;
      go.disabled = n < 1 || n > MAX_PAPERS;
    };
    clear(limitEl).append(h('div', { class: 'home-limit', 'data-testid': 'home-limit', role: 'group', 'aria-label': 'Choose up to ten papers' },
      h('p', null, h('strong', null, `Living Paper reads up to ${MAX_PAPERS} papers together. You chose ${files.length}.`), ' Untick some, then read them. Nothing has been opened yet.'),
      h('ul', null, files.map((f, i) => h('li', null, h('label', null, boxes[i], f.name)))),
      h('div', { class: 'row wrap' }, counter, go, h('button', { type: 'button', class: 'link', onclick: () => clear(limitEl) }, 'Cancel'))));
    count();
    paperStatus.textContent = '';
  }
  async function startShelf(files) {
    if (opening) return;
    if (files.length > MAX_PAPERS) { chooseSome(files); return; }
    opening = true;
    clear(limitEl);
    const shas = [];
    const names = new Map();
    const failed = [];
    let duplicates = 0;
    try {
      for (const [i, f] of files.entries()) {
        paperStatus.textContent = `Reading ${i + 1} of ${files.length} PDFs on this computer…`;
        try {
          const session = await keepPaper(f);
          await session.pdf.close();
          if (shas.includes(session.sha256)) { duplicates += 1; continue; }
          shas.push(session.sha256);
          if (!names.has(f.name)) names.set(f.name, new Set());
          names.get(f.name).add(session.sha256);
        } catch {
          failed.push(f.name);
        }
      }
      if (!root.isConnected) return;
      if (!shas.length) { paperStatus.textContent = `None of these files could be opened as a PDF: ${failed.join(', ')}.`; return; }
      paperStatus.textContent = '';
      if (shas.length === 1 && !failed.length) { ctx.navigate('#/paper/' + shas[0]); return; }
      const hash = shelfHash(shas);
      rememberIntake({ hash, duplicates, failed, sameName: [...names].filter(([, s]) => s.size > 1).map(([n]) => n) });
      ctx.navigate(hash);
    } finally {
      opening = false;
    }
  }
  function receiveFiles(files) {
    if (!files.length) return;
    if (files.every(isPdfFile)) { if (files.length === 1) startPaper(files[0]); else startShelf(files); return; }
    paperStatus.textContent = 'Drop PDFs only here, or a work file that ends in .lpaper.json.';
  }
  const pdfInput = h('input', { type: 'file', accept: '.pdf,application/pdf', multiple: true, class: 'file', 'data-testid': 'home-pdf-file' });
  pdfInput.addEventListener('change', () => {
    const files = [...pdfInput.files];
    pdfInput.value = '';
    receiveFiles(files);
  });
  const pdfDrop = h('section', { class: 'motion-entry', 'data-testid': 'home-pdf-drop' },
    h('div', { class: 'motion-copy' }, h('h1', null, 'Research, ', h('em', null, 'in motion.')),
      h('p', null, 'Drop any paper, or up to ten at once. Watch it explained, guess the result, then move its numbers yourself and follow every claim back to the page.'),
      h('div', { class: 'motion-actions' },
        h('label', { class: 'btn primary motion-open' }, 'Open PDFs', h('span', { 'aria-hidden': 'true' }, '↗'), pdfInput),
        h('span', { class: 'motion-local' }, 'or drop them anywhere on this page · they stay on this computer')),
      paperStatus, limitEl),
    h('button', { type: 'button', class: 'motion-cover', 'aria-label': 'Play the sample PDF', 'data-testid': 'play-example-paper', onclick: async () => {
      try {
        const r = await fetch('./samples/bounce-note.pdf');
        if (!r.ok) throw new Error('The sample PDF could not be opened.');
        await startPaper(new File([await r.blob()], 'How high will the ball bounce.pdf', { type: 'application/pdf' }));
      } catch (e) { paperStatus.textContent = e.message; }
    } }, h('i', { class: 'cover-back' }),
      h('div', { class: 'cover-sheet' }, h('i', { class: 'cover-heading' }), h('i', { class: 'cover-lines' }),
        h('div', { class: 'cover-plot' }, [22, 40, 32, 60, 49, 77, 94].map((height, i) => h('i', { style: '--bar:' + height + '%;--i:' + i }))),
        h('i', { class: 'cover-lines short' })), h('span', { class: 'cover-play' }, '▶'), h('span', { class: 'cover-caption' }, 'Play a sample')));
  pdfDrop.addEventListener('dragover', (e) => { e.preventDefault(); pdfDrop.classList.add('over'); });
  pdfDrop.addEventListener('dragleave', () => pdfDrop.classList.remove('over'));
  pdfDrop.addEventListener('drop', (e) => { e.preventDefault(); pdfDrop.classList.remove('over'); receiveFiles([...e.dataTransfer.files]); });

  // The whole window takes a dropped file: a PDF becomes a story, a work file is imported.
  const overlay = h('div', { class: 'home-drop-overlay', 'data-testid': 'home-drop-overlay', hidden: true, 'aria-hidden': 'true' },
    h('div', null, h('span', { class: 'home-drop-icon' }, '⤓'), h('strong', null, 'Drop a PDF to play it, or several to read together'), h('span', null, 'A work file (.lpaper.json) is imported')));
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  const onEnter = (e) => { if (!hasFiles(e)) return; depth += 1; overlay.hidden = false; };
  const onLeave = (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) overlay.hidden = true; };
  const onOver = (e) => { if (hasFiles(e)) e.preventDefault(); };
  const onDrop = async (e) => {
    depth = 0;
    overlay.hidden = true;
    if (e.defaultPrevented || !hasFiles(e)) return; // the drop zones below handle their own drops
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    if (files.length && files.every(isPdfFile)) receiveFiles(files);
    else if (files.length && files.every((f) => /\.(json|lpaper)$/i.test(f.name))) { await importFiles(files); resultEl.scrollIntoView({ block: 'center' }); }
    else paperStatus.textContent = 'Drop PDFs, or a work file that ends in .lpaper.json.';
  };
  document.addEventListener('dragenter', onEnter);
  document.addEventListener('dragleave', onLeave);
  document.addEventListener('dragover', onOver);
  document.addEventListener('drop', onDrop);
  ctx.onDispose?.(() => {
    document.removeEventListener('dragenter', onEnter);
    document.removeEventListener('dragleave', onLeave);
    document.removeEventListener('dragover', onOver);
    document.removeEventListener('drop', onDrop);
  });

  // Works to play: the paper machines kept with this server, the two indexed samples, and the football experiment.
  const samplesEl = h('div', { class: 'samples' });
  samplesEl.append(h('article', { class: 'sample sample-compact', 'data-testid': 'trader-card' },
    h('h3', null, 'One-Minute Battery Trader'),
    h('p', { class: 'sample-hook' }, 'Choose a price forecast for one battery. Can the more accurate forecast lose money?'),
    h('div', { class: 'sample-actions' }, h('a', { class: 'sample-play', href: '#/trader', 'data-testid': 'trader-open' },
      h('span', { 'aria-hidden': 'true' }, '▶'), ' Trade one round'))));
  try {
    const res = await fetch(machineURL(), { cache: 'no-store' });
    if (res.ok) {
      for (const m of await res.json()) {
        samplesEl.append(h('article', { class: 'sample sample-compact sample-machine', 'data-testid': `machine-card-${m.id}` },
          h('h3', null, m.title),
          h('p', { class: 'sample-hook' }, `A paper machine: ${m.parts.length} papers joined into one chain. ${m.parts.map((p) => p.cite).join(' · ')}.`),
          h('div', { class: 'sample-actions' },
            h('a', { class: 'sample-play', href: `#/machine/${m.id}`, 'data-testid': `machine-play-${m.id}` }, h('span', { 'aria-hidden': 'true' }, '▶'), ' Play'))));
      }
    }
  } catch { /* the library works without machines */ }
  try {
    const res = await fetch('./samples/index.json', { cache: 'no-store' });
    if (res.ok) {
      samples = await res.json();
      for (const [i, s] of samples.entries()) {
        samplesEl.append(h('article', { class: 'sample sample-compact' },
          h('h3', null, s.title),
          h('p', { class: 'sample-hook' }, HOOKS[i] ?? s.question),
          h('div', { class: 'sample-actions' },
            h('button', { type: 'button', class: 'sample-play', 'data-testid': `sample-play-${i}`, onclick: async () => {
              try { await openSample(s, null, { play: true }); } catch (e) { toast(e.message); }
            } }, h('span', { 'aria-hidden': 'true' }, '▶'), ' Play'),
            h('button', { type: 'button', class: 'link sample-bench', 'data-testid': `sample-open-${i}`, onclick: async () => {
              try { await openSample(s); } catch (e) { toast(e.message); }
            } }, 'Evidence and workbench')),
        ));
      }
    }
  } catch { /* the library works without a samples folder */ }
  samplesEl.append(h('article', { class: 'sample sample-compact' }, h('h3', null, 'Can a straight line beat the football repair model?'),
    h('p', { class: 'sample-hook' }, 'Predict where the ball is in a missing video frame, then check it.'),
    h('div', { class: 'sample-actions' }, h('a', { class: 'sample-play', href: '#/football', 'data-testid': 'wx-open' }, h('span', { 'aria-hidden': 'true' }, '▶'), ' Play'))));

  // Your papers: every PDF opened in this browser, with what exists for it.
  const where = paperDestinations(papers, drafts, allVersions);
  const papersEl = papers.length ? h('section', { class: 'recent-papers', 'data-testid': 'home-papers' },
    h('h2', null, 'Your papers'),
    h('ul', { class: 'paper-cards' }, papers.sort((a, b) => b.addedAt.localeCompare(a.addedAt)).map((p, i) => {
      const dest = where.get(p.id);
      const img = h('img', { alt: '', class: 'paper-thumb', loading: 'lazy', hidden: !p.thumb, src: p.thumb ?? '' });
      const ph = h('span', { class: 'paper-thumb ph', hidden: !!p.thumb, 'aria-hidden': 'true' });
      if (!p.thumb && i < 8) thumbnail(p).then((src) => { if (src && img.isConnected) { img.src = src; img.hidden = false; ph.hidden = true; } }).catch(() => {});
      const remove = h('button', { type: 'button', class: 'paper-remove', title: 'Remove this PDF from this browser', 'aria-label': `Remove ${p.fileName} from this browser`, onclick: async () => {
        if (remove.dataset.armed !== 'yes') { remove.dataset.armed = 'yes'; remove.textContent = 'Remove?'; setTimeout(() => { if (remove.isConnected) { remove.dataset.armed = ''; remove.textContent = '×'; } }, 4000); return; }
        await store.del('papers', p.id);
        ctx.rerender();
      } }, '×');
      return h('li', { class: `paper-tile kind-${dest.kind}`, 'data-testid': 'home-paper-' + p.id.slice(0, 12), 'data-kind': dest.kind },
        h('a', { href: dest.href, class: 'paper-tile-link' }, img, ph,
          h('span', { class: 'paper-tile-text' },
            h('strong', null, p.fileName.replace(/\.pdf$/i, '').replace(/_+/g, ' ')),
            h('span', { class: 'paper-tile-meta' }, p.pages + (p.pages === 1 ? ' page' : ' pages')),
            h('span', { class: `paper-chip ${dest.kind}` }, dest.chip))),
        remove);
    }))) : null;

  root.classList.add('lp-home');
  addAll(root,
    pdfDrop,
    papersEl,
    h('section', { class: 'sample-shelf' }, h('h2', null, 'Play a living paper'), samplesEl),
    h('section', { class: 'author-zone', 'aria-labelledby': 'author-zone-title' },
      h('h2', { id: 'author-zone-title' }, 'For authors and teachers'),
      h('div', { class: 'author-grid' },
        h('section', { class: 'card' }, h('h3', null, 'Published works'), shelfEl, drop, resultEl),
        h('section', { class: 'card' },
          h('h3', null, 'Make a work'),
          h('div', { class: 'row wrap' },
            h('button', { type: 'button', class: 'btn primary', 'data-testid': 'new-paper', onclick: () => newDraft(blankSpec(), 'paper') }, 'New work from a paper (PDF)'),
            h('button', { type: 'button', class: 'btn', 'data-testid': 'new-blank', onclick: () => newDraft(blankSpec(), 'blank') }, 'New work from blank'),
            h('a', { class: 'btn', href: '#/football/new', 'data-testid': 'wx-create' }, 'Create a football challenge'),
            h('button', { type: 'button', class: 'btn', 'data-testid': 'new-template', onclick: () => newDraft(braessTemplate(), 'braess-template') }, 'New from the first-work template (traffic experiment)'),
            h('a', { class: 'btn ghost', href: '#/desk', 'data-testid': 'nav-desk-home' }, "Teacher's review desk"),
          ),
          drafts.length ? h('ul', { class: 'versions' }, drafts.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).map((d) => h('li', null,
            h('a', { href: d.id.startsWith('draft-live-') ? `#/preview/${d.id}` : `#/edit/${d.id}`, 'data-testid': 'draft-link' }, d.spec.title || d.spec.paper?.fileName || '(untitled draft)'),
            ` · ${d.id.startsWith('draft-live-') ? 'living version, not published' : 'draft, editable'} · ${fmtDate(d.updatedAt)}${d.parentVersionId ? ' · revision of a published version' : ''} `,
            d.id.startsWith('draft-live-') ? [h('a', { href: `#/edit/${d.id}`, class: 'link' }, 'Studio'), ' '] : null,
            h('button', { type: 'button', class: 'link', onclick: async () => { await store.del('drafts', d.id); ctx.rerender(); } }, 'Delete draft'),
          ))) : h('p', { class: 'hint' }, 'No drafts. A draft can be edited freely. A published version is read-only, and changing it creates a new version that points to its parent.'),
        )),
      imports.length ? h('details', { class: 'card' },
        h('summary', null, 'Import log'),
        h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'import-log' },
          h('thead', null, h('tr', null, ['Time', 'File', 'Status', 'Details'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', null, imports.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 30).map((l) => h('tr', { 'data-status': l.status },
            h('td', null, fmtDate(l.at)), h('td', null, l.fileName),
            h('td', null, badge(l.title, l.status === 'ok' ? 'ok' : 'bad')),
            h('td', null, l.status === 'ok' ? h('a', { href: `#/v/${l.head}` }, `${plural(l.counts.versions, 'generation')}: ${l.lineage.map((v) => v.name).join(' → ')}`) : (l.problems[0] ?? '')),
          ))),
        )),
      ) : null),
    overlay,
  );
}
