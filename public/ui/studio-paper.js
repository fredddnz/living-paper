// Studio: start from a paper. Bind the PDF, let an AI model draft the work, check every quoted
// excerpt against the text of the PDF, and edit the guided tour.
// An AI draft is a proposal. It fills the form; the author still has to make the baseline
// reproduce and sign the version.
import { h, clear, badge, toast, downloadText, fmtDate, addAll } from './dom.js';
import * as svc from '../services.js';
import { staticSite } from '../hosting.js';
import { nextId, labelOf, blankSpec } from '../core/model.js';
import { isIdentifier } from '../core/expr.js';
import { readingScenes } from '../core/reading.js';
import { SCENE_KINDS, TOUR_VIEWS, pageLabel, tourLengthText } from '../core/tour.js';
import { draftToSpec, parseDraft, checkQuotes, draftingKit } from '../core/draft.js';
import { findPaper, keepPaper, paperViewer, paperBinding, acceptPdfDrop } from './paper.js';
import { createTour } from './tour.js';

const STATUS = { found: ['found on the page', 'ok'], moved: ['found on another page', 'warn'], missing: ['not found in the PDF', 'bad'], short: ['too short to search for', ''] };

const setPath = (obj, path, value) => {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
  o[keys[keys.length - 1]] = value;
};

export async function createPaperStudio({ draft, spec, changed, rebuild, field, errorSlot }) {
  let session = null;
  try { session = spec.paper?.sha256 ? await findPaper(spec.paper.sha256) : null; } catch { session = null; }
  let check = null;
  let status = null; // { text, tone }
  let confirmReplace = false;
  let viewer = null;
  let busy = false;
  let disposed = false;
  let revision = 0;
  let fileRequest = 0;
  let checkRun = 0;
  let reading = null;
  let preview = null;
  const api = await svc.draftStatus();

  const hasContent = () => !!(String(spec.title ?? '').trim() || spec.outputs.length || spec.claims.length);
  const say = (text, tone = 'info') => { if (!disposed) { status = { text, tone }; rebuild(); } };

  async function prepareReading() {
    reading?.destroy();
    reading = null;
    if (!session || hasContent()) return;
    const selected = session;
    const pages = await readingScenes(selected.pages, (n) => selected.pdf.text(n));
    if (disposed || session !== selected || hasContent()) return;
    const local = { ...blankSpec(), title: selected.fileName, paper: paperBinding(selected), tour: { scenes: pages } };
    reading = createTour({ spec: local, getPaper: () => selected });
  }
  await prepareReading();

  async function choosePdf(file) {
    const request = ++fileRequest;
    let selected;
    try {
      selected = await keepPaper(file);
    } catch (e) {
      say(e.message, 'bad');
      return;
    }
    if (disposed || request !== fileRequest) { await selected.pdf.close(); return; }
    const previous = session;
    session = selected;
    spec.paper = { ...paperBinding(session), sourceId: spec.paper?.sourceId ?? spec.sources.find((s) => s.kind === 'original-research')?.id ?? '', printedPageOffset: session.sha256 === spec.paper?.sha256 ? spec.paper.printedPageOffset : 0 };
    check = null;
    status = null;
    changed();
    await prepareReading();
    await previous?.pdf.close();
    if (disposed || request !== fileRequest) return;
    rebuild();
  }

  function applyDraft(draftObject, origin) {
    const { spec: next, notes } = draftToSpec(draftObject, { fileName: session.fileName, sha256: session.sha256, pages: session.pages });
    for (const k of Object.keys(spec)) delete spec[k];
    Object.assign(spec, next);
    reading?.destroy();
    reading = null;
    draft.meta.ai = { origin, at: svc.now(), notes };
    confirmReplace = false;
    changed();
    say(`The draft is in the form below. It is a proposal by ${origin}: check every claim, formula and number against the paper before you publish.`, 'ok');
    runCheck();
  }

  function guardReplace() {
    if (!hasContent() || confirmReplace) return true;
    confirmReplace = true;
    say('A draft replaces everything that is in the form now. Click again to go ahead.', 'stop');
    return false;
  }

  async function draftWithModel() {
    if (busy || !session || !guardReplace()) return;
    const started = revision;
    busy = true;
    say('Sending the PDF to the model and waiting for the draft. A full draft usually takes one to three minutes.', 'info');
    try {
      const res = await svc.requestDraft({ fileName: session.fileName, buffer: session.buffer });
      busy = false;
      if (disposed) return;
      if (started !== revision) { say('The paper or form changed during drafting. Your current edits were kept.'); return; }
      applyDraft(res.draft, res.model);
    } catch (e) {
      busy = false;
      say(e.message, 'bad');
    }
  }

  async function importDraft(file) {
    if (!session || !guardReplace()) return;
    const started = revision;
    try {
      const parsed = parseDraft(await file.text());
      if (disposed || revision !== started) return;
      applyDraft(parsed, 'an imported draft file');
    } catch (e) {
      say(`This file is not a usable draft: ${e.message}`, 'bad');
    }
  }

  async function runCheck() {
    if (!session) return;
    const run = ++checkRun;
    const selected = session;
    try {
      const result = await checkQuotes(spec, selected.pages, (n) => selected.pdf.text(n));
      if (!disposed && run === checkRun) { check = result; rebuild(); }
    } catch (e) {
      if (!disposed && run === checkRun) say('Could not check the PDF text. ' + e.message, 'bad');
    }
  }

  function checkList() {
    if (!check) return null;
    const summary = check.total === 0 ? 'There are no excerpts to check yet.' : [
      `Matched on the cited page: ${check.found} of ${check.total}.`,
      check.moved && `Found on a different page: ${check.moved}.`,
      check.missing && `Missing from the PDF text: ${check.missing}.`,
      check.short && `Too short to verify: ${check.short}.`,
    ].filter(Boolean).join(' ');
    const holder = h('div');
    return h('div', { 'data-testid': 'quote-check', 'data-total': check.total, 'data-found': check.found, 'data-moved': check.moved, 'data-missing': check.missing },
      h('p', { class: `alert ${check.missing ? 'bad' : check.moved || check.short ? 'stop' : 'ok'}`, 'data-testid': 'quote-summary' }, summary),
      h('ul', { class: 'quote-check' }, check.items.map((it) => h('li', { 'data-path': it.path, 'data-status': it.status },
        badge(STATUS[it.status][0], STATUS[it.status][1]), ' ', h('strong', null, it.label), it.page ? h('span', { class: 'hint' }, ` · named page: ${it.page}`) : h('span', { class: 'hint' }, ' · no page named'),
        h('div', null, h('q', null, it.quote)),
        h('div', { class: 'row wrap' },
          it.status === 'moved' ? h('button', { type: 'button', class: 'btn tiny', 'data-testid': 'use-page', onclick: () => { setPath(spec, it.pagePath, it.foundPage); changed(); runCheck(); } }, `Use page ${it.foundPage}`) : null,
          it.foundPage ? h('button', { type: 'button', class: 'btn tiny', onclick: async () => {
            viewer?.destroy();
            viewer = paperViewer({ spec, session });
            clear(holder).append(viewer.el);
            await viewer.show(it.foundPage, it.quote);
          } }, `Show page ${it.foundPage}`) : null,
          it.status === 'missing' ? h('span', { class: 'hint' }, 'Correct the wording from the paper, or delete the quote. A text layer can miss formulas and scanned pages; check those by eye.') : null),
      ))),
      holder,
    );
  }

  function paperSection() {
    const pdfInput = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'file', 'data-testid': 'studio-paper-file', onchange: async () => { const f = pdfInput.files[0]; pdfInput.value = ''; if (f) await choosePdf(f); } });
    const draftInput = h('input', { type: 'file', accept: '.json,application/json,.txt,.md', class: 'file', 'data-testid': 'draft-file', onchange: async () => { const f = draftInput.files[0]; draftInput.value = ''; if (f) await importDraft(f); } });
    const p = spec.paper;
    const section = h('section', { class: 'card paper-card', id: 'sec-paper' },
      h('h2', null, 'Start from a paper (PDF)'),
      h('p', { class: 'hint' }, 'Drop a PDF here or choose a file. Reading, playback and quote checks run on this computer.'),
    );
    acceptPdfDrop(section, choosePdf, (msg) => say(msg, 'bad'));
    if (!p) {
      section.append(h('label', { class: 'btn primary' }, 'Choose the PDF', pdfInput));
      if (status) section.append(h('p', { class: `alert ${status.tone}`, 'data-testid': 'draft-status' }, status.text));
      return section;
    }
    addAll(section,
      h('p', { 'data-testid': 'studio-paper-facts' }, h('strong', null, p.fileName || 'PDF'), ` · ${p.pages} pages · SHA-256 ${String(p.sha256).slice(0, 16)}… `,
        session ? badge('open in this browser', 'ok') : badge('recorded, but the file is not in this browser', 'warn'),
        ' ', h('label', { class: 'btn tiny' }, session ? 'Choose another PDF' : 'Choose the PDF again', pdfInput),
        ' ', h('button', { type: 'button', class: 'link danger', onclick: () => { fileRequest++; reading?.destroy(); reading = null; viewer?.destroy(); session?.pdf.close(); delete spec.paper; session = null; check = null; changed(); rebuild(); } }, 'Remove the paper')),
      reading?.el,
      session ? (() => {
        const selected = session;
        const details = h('details', { 'data-testid': 'studio-pages' }, h('summary', null, 'Browse the pages of the PDF'));
        details.addEventListener('toggle', () => {
          if (details.open && !details.querySelector('.paper-viewer')) {
            viewer?.destroy();
            viewer = paperViewer({ spec, session: selected });
            details.append(viewer.el);
            viewer.showFirst();
          }
        });
        return details;
      })() : null,
      errorSlot('paper.sha256'), errorSlot('paper.pages'),
      h('div', { class: 'grid' },
        field('paper.sourceId', 'Which source this file is', { options: [['', '(choose after adding sources)'], ...spec.sources.map((s) => [s.id, `${s.id} ${String(s.title ?? '').slice(0, 40)}`])] }),
        field('paper.printedPageOffset', 'Printed page number of the first PDF page, minus 1', { hint: 'For example 228 when the first page of the file is printed page 229. Leave 0 when the file starts at page 1.' }),
      ),

      h('h3', null, 'Let a model draft the work from this paper'),
      h('p', { class: 'hint' }, 'The model reads the PDF and proposes every field of this form, including a guided tour. Nothing is published: you check the draft against the paper, make the baseline reproduce, and sign it.'),
      h('div', { class: 'row wrap' },
        staticSite ? null : h('button', { type: 'button', class: 'btn primary', 'data-testid': 'draft-ai', disabled: !session || busy, onclick: draftWithModel }, busy ? 'Drafting…' : 'Draft with Claude'),
        h('button', { type: 'button', class: 'btn', 'data-testid': 'draft-kit', onclick: () => { downloadText('living-paper-drafting-kit.md', draftingKit({ fileName: p.fileName, pages: p.pages }), 'text/markdown'); toast('The drafting kit was handed to the browser as a download'); } }, 'Download the drafting kit'),
        h('label', { class: `btn${session ? '' : ' disabled'}` }, 'Import a draft file', draftInput),
      ),
      h('p', { class: 'hint', 'data-testid': 'draft-how' }, staticSite ? 'The demo checks imported drafts in your browser. The local Node app also supports direct model drafting.' : 'Draft with Claude sends the full PDF to Anthropic and uses the server account’s API credit. You can also import a draft file or fill in the experiment yourself.', api?.credential === 'not found in the environment' ? ' No API key is set in the server environment.' : ''),
      status ? h('p', { class: `alert ${status.tone}`, 'data-testid': 'draft-status', role: status.tone === 'bad' ? 'alert' : 'status' }, status.text) : null,
      draft.meta.ai ? h('div', { class: 'ai-note', 'data-testid': 'ai-note' },
        h('p', null, h('strong', null, `Drafted by ${draft.meta.ai.origin} on ${fmtDate(draft.meta.ai.at)}.`), ' What the model asked you to check:'),
        draft.meta.ai.notes?.length ? h('ul', null, draft.meta.ai.notes.map((n) => h('li', null, n))) : h('p', { class: 'hint' }, 'It left no notes.')) : null,

      h('h3', null, 'Check the quoted excerpts against the PDF'),
      h('p', { class: 'hint' }, 'Every excerpt that claims to be wording from the paper is searched in the text of the page it names. This catches invented or misremembered quotes, whoever wrote them.'),
      h('button', { type: 'button', class: 'btn', 'data-testid': 'check-quotes', disabled: !session, onclick: runCheck }, 'Check the quotes now'),
      checkList(),
    );
    return section;
  }

  let viewOptions = (builtIn) => builtIn;
  function tourSection() {
    const scenes = spec.tour.scenes;
    const paramOptions = [['', '(choose)'], ...spec.parameters.map((p) => [p.name, `${p.name} — ${p.label}`])];
    const claimOptions = [['', '(choose)'], ...spec.claims.map((c) => [c.id, `${c.id} ${String(c.text ?? '').slice(0, 50)}`])];
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= scenes.length) return; [scenes[i], scenes[j]] = [scenes[j], scenes[i]]; changed(); rebuild(); };
    return h('section', { class: 'card', id: 'sec-tour' },
      h('h2', null, 'Guided tour'),
      h('p', { class: 'hint' }, 'A tour is a spoken walkthrough made of scenes. It plays like a video, but every number is computed live and the viewer can take the controls at any moment. ',
        scenes.length ? `This one has ${scenes.length} scenes, ${tourLengthText(spec.tour)}.` : 'Optional.'),
      errorSlot('tour'),
      spec.tour.initialInputs ? h('div', { class: 'row wrap' }, 'This tour opens with the original author’s conditions.',
        h('button', { type: 'button', class: 'link', onclick: () => { delete spec.tour.initialInputs; changed(); rebuild(); } }, 'Use this version’s baseline'), errorSlot('tour.initialInputs')) : null,
      scenes.map((sc, i) => {
        const at = `tour.scenes.${i}`;
        return h('fieldset', { class: 'item scene', 'data-item': at },
          h('legend', null, `Scene ${i + 1} · ${labelOf(SCENE_KINDS, sc.kind, 'choose what it shows')}`),
          h('div', { class: 'grid' },
            field(`${at}.kind`, 'What it shows', { options: Object.entries(SCENE_KINDS), rebuildOnChange: true }),
            sc.kind === 'page' ? field(`${at}.page`, 'Page of the PDF (the first page is 1)', { hint: spec.paper && Number.isInteger(Number(sc.page)) && Number(sc.page) >= 1 ? pageLabel(spec.paper, Number(sc.page)) : '' }) : null,
            sc.kind === 'sweep' ? field(`${at}.param`, 'Parameter to sweep', { options: paramOptions }) : null,
            sc.kind === 'sweep' ? field(`${at}.from`, 'From') : null,
            sc.kind === 'sweep' ? field(`${at}.to`, 'To') : null,
            sc.kind === 'sweep' ? field(`${at}.seconds`, 'Seconds', { placeholder: '6' }) : null,
            sc.kind === 'claim' ? field(`${at}.claimId`, 'Claim', { options: claimOptions }) : null,
            ...(sc.kind === 'set' ? spec.parameters.filter((p) => isIdentifier(p.name)).map((p) => field(`${at}.inputs.${p.name}`, `Set ${p.name} to`, { placeholder: 'leave empty to keep the current value' })) : []),
            sc.kind === 'set' || sc.kind === 'sweep' ? field(`${at}.view`, 'Picture', { options: viewOptions(Object.entries(TOUR_VIEWS)) }) : null,
            field(`${at}.narration`, 'What the narrator says', { wide: true, rows: 2 }),
            sc.kind === 'page' ? field(`${at}.quote`, 'Words to highlight on that page (copied from the paper; optional)', { wide: true }) : null,
          ),
          h('div', { class: 'row wrap' },
            h('button', { type: 'button', class: 'link', disabled: i === 0, onclick: () => move(i, -1) }, 'Move up'),
            h('button', { type: 'button', class: 'link', disabled: i === scenes.length - 1, onclick: () => move(i, 1) }, 'Move down'),
            h('button', { type: 'button', class: 'link danger', 'data-remove': at, onclick: () => { scenes.splice(i, 1); changed(); rebuild(); } }, 'Remove this scene')),
        );
      }),
      h('button', { type: 'button', class: 'btn', 'data-add': 'scenes', onclick: () => { scenes.push({ id: nextId(scenes, 'T'), kind: 'title', narration: '' }); changed(); rebuild(); } }, '+ Add a scene'),
    );
  }

  return {
    paperSection,
    tourSection,
    setViewOptions(fn) { viewOptions = fn; },
    changed() {
      revision++;
      checkRun++;
      check = null;
      document.querySelector('[data-testid="quote-check"]')?.remove();
    },
    clearPreview() { preview?.destroy(); preview = null; },
    destroy() {
      disposed = true;
      fileRequest++;
      preview?.destroy();
      reading?.destroy();
      viewer?.destroy();
      session?.pdf.close();
    },
    // the tour as the reader will see it, for the preview
    previewTour(finalSpec, onHandoff) {
      if (!finalSpec.tour?.scenes?.length) return null;
      preview = createTour({ spec: finalSpec, getPaper: () => session, byline: 'Preview', onHandoff });
      return preview.el;
    },
    // Record, in the version being sealed, how the quotes fared against the bound file.
    async beforePublish(finalSpec) {
      if (finalSpec.paper) {
        finalSpec.paper.quoteCheck = null;
        if (draft.meta.ai?.origin) finalSpec.paper.draftOrigin = String(draft.meta.ai.origin).slice(0, 160);
      }
      if (finalSpec.paper && session && session.sha256 === finalSpec.paper.sha256) {
        const r = await checkQuotes(finalSpec, session.pages, (n) => session.pdf.text(n));
        finalSpec.paper.quoteCheck = { checkedAt: svc.now(), total: r.total, found: r.found };
      }
      return finalSpec;
    },
  };
}
