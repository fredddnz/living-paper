// The page that plays a paper: the show first, the live lab right under it, and everything else
// (the evidence, the versions, the studio) one link away.
//   renderPreview: a living version drafted from a PDF that nobody has published yet (store "drafts")
//   renderPlay:    a published version (store "versions")
import { h, fmtDate } from './dom.js';
import * as store from '../store.js';
import { finalizeSpec } from '../core/model.js';
import { createTour } from './tour.js';
import { createLab } from './lab.js';
import { findPaper, keepPaper } from './paper.js';

function notFound(root, what) {
  root.append(h('section', { class: 'card play-missing', 'data-testid': 'preview', 'data-kind': 'missing' },
    h('h1', null, `This ${what} is not in this browser`),
    h('p', null, 'It may have been removed, or it was made at another address. Open the PDF again from the library to bring it back.'),
    h('a', { class: 'btn primary', href: '#/' }, 'Back to the library')));
}

// The strip that says, in plain words, what was checked automatically.
function checkStrip(summary, { published = false } = {}) {
  const items = [];
  const q = summary?.quotes;
  if (q && q.total) {
    const good = q.found === q.total;
    items.push(h('li', { class: good ? 'ok' : 'warn' }, good
      ? `${q.found} of ${q.total} quoted passages were found on the pages they name`
      : `${q.found} of ${q.total} quoted passages were found where they say they are${q.missing ? `; ${q.missing} could not be found in the PDF` : ''}${q.moved ? `; ${q.moved} are on another page` : ''}`));
  } else if (!published) items.push(h('li', { class: 'idle' }, 'Quotes not checked yet: open the PDF in this browser to check them'));
  if (summary?.baseline === 'consistent') items.push(h('li', { class: 'ok' }, published ? 'The registered numbers can be re-run on this computer' : "The paper's numbers reproduce on this computer"));
  else if (summary?.baseline === 'mismatch') items.push(h('li', { class: 'warn' }, "Some of the paper's numbers do not reproduce yet"));
  return h('ul', {
    class: 'play-check', 'data-testid': 'preview-check',
    'data-quotes-found': q ? String(q.found) : '', 'data-quotes-total': q ? String(q.total) : '', 'data-baseline': summary?.baseline ?? '',
  }, items);
}

// The shared layout. spec must be final (validated).
function playLayout(root, ctx, { spec, kind, id, header, summary, footer }) {
  let session = null;
  let tour = null;
  let lab = null;
  const tourHolder = h('div', { class: 'play-tour' });
  const labHolder = h('div', { class: 'play-lab' });
  const fileInput = h('input', {
    type: 'file', accept: 'application/pdf,.pdf', class: 'file', 'data-testid': 'preview-pdf-file',
    onchange: async () => {
      const f = fileInput.files[0];
      fileInput.value = '';
      if (!f) return;
      try {
        const next = await keepPaper(f);
        session?.pdf.close();
        session = next;
        paperNote.textContent = session.sha256 === spec.paper?.sha256 ? 'This is the PDF the work was made from. Its pages now appear in the show.' : 'This PDF is not the edition the work cites, so its pages cannot be shown.';
        tour?.refresh();
      } catch (e) { paperNote.textContent = e.message; }
    },
  });
  const paperNote = h('span', { class: 'play-paper-note', 'aria-live': 'polite' });
  const paperLine = spec.paper ? h('p', { class: 'play-paper', hidden: true }, 'The pages of the paper appear in the show when its PDF is in this browser. ',
    h('label', { class: 'link-like' }, 'Choose the PDF', fileInput), ' ', paperNote) : null;

  root.classList.add('lp-play');
  root.append(
    h('article', { class: 'play', 'data-testid': 'preview', 'data-kind': kind, 'data-valid': 'true', 'data-id': id },
      h('header', { class: 'play-head' },
        h('a', { class: 'play-back', href: '#/' }, '← Library'),
        ...header,
        summary ? checkStrip(summary, { published: kind === 'version' }) : null,
        paperLine),
      tourHolder, labHolder,
      h('footer', { class: 'play-foot' }, footer)));

  lab = createLab({ spec });
  labHolder.append(lab.el);
  if (spec.tour?.scenes?.length) {
    tour = createTour({
      spec, getPaper: () => session, byline: kind === 'draft' ? 'A living version drafted from your PDF' : header.byline ?? '',
      onChoosePaper: () => { if (paperLine) { paperLine.hidden = false; fileInput.click(); } },
      onHandoff: (inputs) => {
        lab.setInputs(inputs);
        lab.el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        lab.el.classList.remove('flash');
        void lab.el.offsetWidth;
        lab.el.classList.add('flash');
        lab.el.querySelector('input[type="range"]')?.focus({ preventScroll: true });
      },
    });
    tourHolder.append(tour.el);
  }

  (async () => {
    if (!spec.paper?.sha256) return;
    try { session = await findPaper(spec.paper.sha256); } catch { session = null; }
    if (!root.isConnected) { session?.pdf.close(); return; }
    if (session) tour?.refresh();
    else if (paperLine) paperLine.hidden = false;
  })();

  ctx.onDispose(() => { tour?.destroy(); lab?.destroy(); session?.pdf.close(); });
  return { getSession: () => session };
}

export async function renderPreview(root, draftId, ctx) {
  const draft = await store.get('drafts', draftId);
  if (!draft) { notFound(root, 'living version'); return; }
  const { spec, errors } = finalizeSpec(structuredClone(draft.spec));
  const ai = draft.meta?.ai ?? null;
  const studio = h('a', { class: 'btn', href: `#/edit/${draft.id}`, 'data-testid': 'preview-studio' }, 'Edit in the studio');
  const instant = spec.paper?.sha256 ? h('a', { class: 'btn ghost', href: `#/paper/${spec.paper.sha256}`, 'data-testid': 'preview-instant' }, 'Instant read of this PDF') : null;
  if (errors.length) {
    root.append(h('section', { class: 'card play-fix', 'data-testid': 'preview', 'data-kind': 'draft', 'data-valid': 'false' },
      h('a', { class: 'play-back', href: '#/' }, '← Library'),
      h('h1', null, draft.spec.title || 'This draft needs fixing before it can play'),
      h('p', null, `The draft has ${errors.length} problem${errors.length === 1 ? '' : 's'} to fix before the show can play. The studio shows each one on its field.`),
      h('ul', { class: 'play-errors', 'data-testid': 'preview-errors' }, errors.slice(0, 8).map((e) => h('li', null, h('code', null, e.path), ' ', e.message))),
      h('div', { class: 'row wrap' }, studio, instant)));
    return;
  }
  // Check again here when the PDF is available, so the strip says what is true on this computer.
  let summary = ai?.check ?? null;
  try {
    const session = spec.paper?.sha256 ? await findPaper(spec.paper.sha256) : null;
    if (session) {
      const { checkDraftSpec, checkSummary } = await import('../core/draft-check.js');
      summary = checkSummary(await checkDraftSpec(draft.spec, { pageCount: session.pages, getPageText: (n) => session.pdf.text(n) }));
      session.pdf.close();
    }
  } catch { /* the strip falls back to what was stored with the draft */ }
  if (!root.isConnected) return;
  const fit = ai?.fit?.reason ? h('p', { class: 'play-fit' }, ai.fit.reason) : null;
  playLayout(root, ctx, {
    spec, kind: 'draft', id: draft.id, summary,
    header: [
      h('p', { class: 'play-kicker' }, ai ? `Living version · drafted by ${ai.origin} on ${fmtDate(ai.at)} · not reviewed by a person yet` : 'Living version · draft'),
      h('h1', null, spec.title), fit,
    ],
    footer: [studio, instant, h('a', { class: 'btn ghost', href: '#/' }, 'Library')],
  });
}

export async function renderPlay(root, versionId, ctx) {
  const version = await store.get('versions', versionId);
  if (!version) { notFound(root, 'work'); return; }
  const spec = version.body.spec;
  const name = version.body.publisher?.name ?? '';
  const byline = `A living paper by ${name} · generation ${version.body.generation}`;
  const header = [
    h('p', { class: 'play-kicker' }, `By ${name} (a self-declared name) · generation ${version.body.generation} · published ${fmtDate(version.body.publishedAt)}`),
    h('h1', null, spec.title),
  ];
  header.byline = byline;
  // The registered numbers are re-run here; the quotes were checked against the PDF when it was published.
  const qc = spec.paper?.quoteCheck;
  let baseline = 'not-run';
  try {
    const { checkDraftSpec } = await import('../core/draft-check.js');
    baseline = (await checkDraftSpec(spec)).baseline.status;
  } catch { /* the strip then says nothing about the numbers */ }
  if (!root.isConnected) return;
  playLayout(root, ctx, {
    spec, kind: 'version', id: version.id,
    summary: { baseline, quotes: qc ? { total: qc.total, found: qc.found, moved: 0, missing: qc.total - qc.found } : null },
    header,
    footer: [
      h('a', { class: 'btn', href: `#/v/${version.id}`, 'data-testid': 'preview-workbench' }, 'Evidence, versions and sharing'),
      spec.paper?.sha256 ? h('a', { class: 'btn ghost', href: `#/paper/${spec.paper.sha256}`, 'data-testid': 'preview-instant' }, 'Instant read of the PDF') : null,
      h('a', { class: 'btn ghost', href: '#/' }, 'Library'),
    ],
  });
}
