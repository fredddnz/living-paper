// "Bring this paper to life": the card that turns the instant read of any PDF into a living version,
// a narrated show with pictures and sliders bound to the paper's own numbers.
// A model drafts it; this card picks the route that works on this computer, shows honest progress,
// checks the draft against the PDF and opens the show. Nothing is published.
import { h, clear, downloadText, toast } from './dom.js';
import * as store from '../store.js';
import * as svc from '../services.js';
import { staticSite } from '../hosting.js';
import { draftingKit, parseDraft } from '../core/draft.js';
import { checkDraft, checkSummary } from '../core/draft-check.js';

const MAX_PAGES = 80;
const STAGES = ['Reading the pages', 'Finding the central result', 'Building the model and the pictures', 'Checking every quote against the PDF', 'Rehearsing the show'];
export const liveDraftId = (sha256) => 'draft-live-' + sha256;

export function enlivenCard({ session, ctx, title = '' }) {
  const status = h('p', { class: 'enliven-status', 'data-testid': 'enliven-status', 'aria-live': 'polite' });
  const body = h('div', { class: 'enliven-body' });
  const el = h('section', { class: 'enliven', 'data-testid': 'enliven', 'data-state': 'checking', 'aria-label': 'Bring this paper to life' },
    h('div', { class: 'enliven-art', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('span', null, '▶')), body, status);
  let destroyed = false;
  let timers = [];
  let abort = null;
  let pageTexts = null;
  let engines = [];
  let confirmReplace = false;

  const setState = (s) => { el.dataset.state = s; };
  const clearTimers = () => { timers.forEach((t) => { clearTimeout(t); clearInterval(t); }); timers = []; };
  const say = (text) => { status.textContent = text; };

  async function texts() {
    if (pageTexts) return pageTexts;
    const count = Math.min(session.pages, MAX_PAGES);
    const out = [];
    for (let n = 1; n <= count; n++) {
      if (destroyed) throw new Error('stopped');
      if (count > 6) say(`Reading page ${n} of ${count}…`);
      try { out.push(await session.pdf.text(n)); } catch { out.push(''); }
    }
    say(session.pages > MAX_PAGES ? `Only the first ${MAX_PAGES} of ${session.pages} pages are sent.` : '');
    pageTexts = out;
    return out;
  }

  // ---------- what exists already ----------

  async function existing() {
    const draft = await store.get('drafts', liveDraftId(session.sha256));
    if (draft) return { href: '#/preview/' + draft.id, label: 'Play the living version', what: draft.meta?.ai?.origin ? `Drafted by ${draft.meta.ai.origin}` : 'Drafted earlier' };
    const versions = (await store.all('versions')).filter((v) => v.body.spec?.paper?.sha256 === session.sha256);
    const parents = new Set(versions.map((v) => v.body.parentId));
    const head = versions.find((v) => !parents.has(v.id));
    if (head) return { href: '#/play/' + head.id, label: 'Play the published living paper', what: `Published by ${head.body.publisher?.name ?? 'someone'}` };
    return null;
  }

  // ---------- states ----------

  function showReady(found) {
    setState('ready');
    clear(body).append(
      h('p', { class: 'enliven-kicker' }, 'Living version'),
      h('h2', null, 'This paper already has a living version'),
      h('p', null, `${found.what}. Watch the show, make a guess, then move the sliders yourself.`),
      h('div', { class: 'enliven-actions' },
        h('a', { class: 'enliven-go', href: found.href, 'data-testid': 'enliven-play' }, h('span', { class: 'enliven-go-icon', 'aria-hidden': 'true' }, '▶'), found.label),
        found.href.startsWith('#/preview/') ? h('button', { type: 'button', class: 'enliven-link', 'data-testid': 'enliven-again', onclick: () => { confirmReplace = true; showOffer(); } }, 'Draft it again') : null));
  }

  // A draft is already waiting: one the project keeps for this exact PDF, or one an agent wrote earlier.
  function showPrepared(ready) {
    setState('prepared');
    const kept = ready.source === 'library';
    clear(body).append(
      h('p', { class: 'enliven-kicker' }, 'Living version'),
      h('h2', null, kept ? 'A living version of this paper is ready' : 'Your agent’s draft is ready'),
      h('p', null, kept ? 'A coding agent prepared it from this exact PDF, and it is kept with this project. It is checked against your copy before it plays.' : 'It is checked against your PDF before it plays.'),
      h('div', { class: 'enliven-actions' },
        h('button', { type: 'button', class: 'enliven-go', 'data-testid': 'enliven-use', onclick: () => useDraft(ready.draft, { origin: kept ? 'a coding agent (kept with this project)' : 'your coding agent', engine: 'inbox' }) },
          h('span', { class: 'enliven-go-icon', 'aria-hidden': 'true' }, '▶'), 'Play the living version'),
        h('button', { type: 'button', class: 'enliven-link', onclick: () => showOffer() }, 'Draft it again instead')));
  }

  function routeButtons({ primary }) {
    const usable = engines.filter((e) => e.available && e.id !== 'inbox');
    return h('div', { class: 'enliven-actions' },
      primary && usable.length ? h('button', { type: 'button', class: 'enliven-go', 'data-testid': 'enliven-go', onclick: () => go(usable[0].id) },
        h('span', { class: 'enliven-go-icon', 'aria-hidden': 'true' }, '✦'), 'Bring it to life') : null,
      h('button', { type: 'button', class: primary && usable.length ? 'enliven-alt' : 'enliven-go', 'data-testid': 'enliven-inbox', onclick: () => sendToInbox() },
        primary && usable.length ? null : h('span', { class: 'enliven-go-icon', 'aria-hidden': 'true' }, '✦'), 'Hand it to my coding agent'),
      usable.length > 1 ? h('button', { type: 'button', class: 'enliven-link', onclick: () => go(usable[1].id) }, `Use ${usable[1].label} instead`) : null);
  }
  function manualRoute() {
    const file = h('input', { type: 'file', accept: '.json,application/json', class: 'file', 'data-testid': 'enliven-file', onchange: async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      try { await useDraft(parseDraft(await f.text()), { origin: 'an imported draft file', engine: 'file' }); } catch (e) { fail(`This file is not a usable draft: ${e.message}`); }
    } });
    return h('details', { class: 'enliven-manual', open: staticSite },
      h('summary', null, staticSite ? 'Use a drafting kit' : 'Use any chat assistant instead'),
      h('ol', null,
        h('li', null, h('button', { type: 'button', class: 'enliven-link', 'data-testid': 'enliven-kit', onclick: () => { downloadText('living-paper-drafting-kit.md', draftingKit({ fileName: session.fileName, pages: session.pages }), 'text/markdown'); toast('The drafting kit was handed to the browser as a download'); } }, 'Download the drafting kit'),
          ' and give it to the assistant together with the PDF.'),
        h('li', null, 'Save its answer as a .json file, then ', h('label', { class: 'enliven-link' }, 'choose the answer file', file), '.')));
  }

  function showOffer() {
    if (staticSite) {
      setState('manual');
      clear(body).append(h('h2', null, 'Build a living version'),
        h('p', null, 'Open your draft here to check its quotes and calculations against the paper in your browser.'), manualRoute());
      return;
    }
    const usable = engines.filter((e) => e.available && e.id !== 'inbox');
    setState(usable.length ? 'offer' : 'manual');
    const where = usable[0]?.id === 'api' ? 'The PDF goes to Anthropic through the API key of this server.'
      : usable[0]?.id === 'claude-cli' ? 'The text of the PDF goes to Claude through the Claude Code program on this computer.'
        : 'No model is connected to this server, so let the coding agent you already use draft it: it reads the PDF from a folder on this computer.';
    clear(body).append(...[
      h('p', { class: 'enliven-kicker' }, confirmReplace ? 'Draft it again' : 'Make it a living paper'),
      h('h2', null, 'Bring this paper to life'),
      h('p', null, 'Claude reads the paper and builds a narrated show with animated pictures and sliders tied to the paper’s own numbers. Every quote is then checked against your PDF and every number recomputed here before you watch it.'),
      h('p', { class: 'enliven-fine' }, where, usable.length ? ' It usually takes one to three minutes.' : ''),
      confirmReplace ? h('p', { class: 'enliven-fine warn' }, 'This replaces the living version you have now.') : null,
      routeButtons({ primary: true }),
      manualRoute(),
    ].filter(Boolean));
  }

  function showWorking(engine) {
    setState('working');
    const started = Date.now();
    const list = h('ol', { class: 'enliven-stages' }, STAGES.map((s) => h('li', null, s)));
    const clock = h('span', { class: 'enliven-clock' }, '0:00');
    const cancel = h('button', { type: 'button', class: 'enliven-link', onclick: () => { abort?.abort(); } }, 'Cancel');
    clear(body).append(h('p', { class: 'enliven-kicker' }, engine === 'claude-cli' ? 'Claude Code is drafting' : 'Claude is drafting'),
      h('h2', null, 'Bringing the paper to life…'), list, h('p', { class: 'enliven-fine' }, 'Elapsed ', clock, ' · ', cancel));
    let k = 0;
    const mark = () => [...list.children].forEach((li, i) => { li.className = i < k ? 'done' : i === k ? 'now' : ''; });
    mark();
    // The stages advance with time, but the last one waits for the real answer.
    timers.push(setInterval(() => {
      const s = Math.round((Date.now() - started) / 1000);
      clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      const next = Math.min(STAGES.length - 1, Math.floor(s / 18));
      if (next !== k) { k = next; mark(); }
    }, 1000));
  }

  function fail(message) {
    clearTimers();
    setState('failed');
    clear(body).append(h('p', { class: 'enliven-kicker' }, 'That did not work'), h('h2', null, 'The paper could not be brought to life this time'),
      h('p', { class: 'enliven-problem' }, message), ...(staticSite ? [] : [routeButtons({ primary: true })]), manualRoute());
  }

  // ---------- routes ----------

  async function go(engine) {
    clearTimers();
    abort = new AbortController();
    showWorking(engine);
    try {
      const pages = await texts();
      const res = await svc.requestDraft({ fileName: session.fileName, buffer: engine === 'api' ? session.buffer : null, pageTexts: pages, engine, signal: abort.signal });
      await useDraft(res.draft, { origin: res.model || 'Claude', engine: res.engine || engine, repairs: res.repairs ?? 0 });
    } catch (e) {
      if (destroyed) return;
      if (e?.name === 'AbortError') { clearTimers(); showOffer(); say('Cancelled.'); return; }
      fail(e.message);
    }
  }

  async function sendToInbox() {
    clearTimers();
    setState('waiting');
    clear(body).append(h('p', { class: 'enliven-kicker' }, 'Your coding agent'), h('h2', null, 'Getting the paper ready for your agent…'));
    let sent;
    try {
      sent = await svc.inboxSend({ fileName: session.fileName, sha256: session.sha256, buffer: session.buffer, pageTexts: await texts() });
    } catch (e) { if (!destroyed) fail(e.message); return; }
    if (destroyed) return;
    const prompt = h('code', { class: 'enliven-prompt', 'data-testid': 'enliven-prompt' }, sent.prompt);
    const copy = h('button', { type: 'button', class: 'enliven-alt', onclick: async () => {
      try { await navigator.clipboard.writeText(sent.prompt); copy.textContent = 'Copied'; } catch { getSelection().selectAllChildren(prompt); copy.textContent = 'Selected: press Ctrl+C'; }
    } }, 'Copy');
    const waiting = h('p', { class: 'enliven-fine' }, h('span', { class: 'enliven-spinner', 'aria-hidden': 'true' }), ' Waiting for the draft. This page carries on by itself when it arrives.');
    clear(body).append(
      h('p', { class: 'enliven-kicker' }, 'Your coding agent'),
      h('h2', null, 'Give your agent this one line'),
      h('p', null, `The PDF, its page texts and the instructions are in the folder ${sent.folder} of this project. Paste this into Claude Code, Codex or any agent that is open in this project:`),
      h('div', { class: 'enliven-copy' }, prompt, copy),
      waiting,
      h('button', { type: 'button', class: 'enliven-link', onclick: () => { clearTimers(); showOffer(); } }, 'Choose another way'));
    timers.push(setInterval(async () => {
      try {
        const r = await svc.inboxPoll(session.sha256);
        if (r.status === 'ready' && !destroyed) { clearTimers(); await useDraft(r.draft, { origin: 'your coding agent', engine: 'inbox' }); }
        else if (r.problem) waiting.lastChild.textContent = ` ${r.problem}`;
      } catch { /* the next poll tries again */ }
    }, 3000));
  }

  async function useDraft(draft, { origin, engine, repairs = 0 }) {
    clearTimers();
    say('Checking the draft against your PDF…');
    const pages = await texts();
    const result = await checkDraft(draft, { paperFile: { fileName: session.fileName, sha256: session.sha256, pages: session.pages }, pageCount: pages.length, getPageText: (n) => pages[n - 1] ?? '' });
    if (destroyed) return;
    if (result.fit?.mode === 'none') {
      setState('nofit');
      say('');
      clear(body).append(h('p', { class: 'enliven-kicker' }, 'Nothing to animate'), h('h2', null, 'This paper has no numbers to bring to life'),
        h('p', null, result.fit.reason || 'Claude found no formula or reported result that a reader could explore.'),
        h('p', { class: 'enliven-fine' }, 'The instant read above still works for every page.'));
      return;
    }
    const id = liveDraftId(session.sha256);
    const now = new Date().toISOString();
    await store.put('drafts', {
      id, spec: result.draftSpec, parentVersionId: null, updatedAt: now,
      meta: { from: 'paper', contribution: '', changeNote: '', ai: { origin, engine, at: now, notes: result.notes, repairs, fit: result.fit, check: checkSummary(result) } },
    });
    say('');
    if (!destroyed) ctx.navigate('#/preview/' + id);
  }

  // ---------- start ----------

  (async () => {
    try {
      const found = await existing();
      if (destroyed) return;
      const st = await svc.draftStatus();
      engines = st?.engines ?? [{ id: 'inbox', label: 'A coding agent', available: true }];
      if (destroyed) return;
      if (found) { showReady(found); return; }
      const waiting = await svc.inboxPoll(session.sha256).catch(() => null);
      if (destroyed) return;
      if (waiting?.status === 'ready') showPrepared(waiting); else showOffer();
    } catch (e) { if (!destroyed) fail(e.message); }
  })();
  void title;

  return { el, destroy() { destroyed = true; clearTimers(); abort?.abort(); } };
}
