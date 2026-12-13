// The paper behind a work: binding a PDF on this computer, checking that it is the file the author
// used, and showing a page with the quoted words highlighted.
// Reading and checking a PDF here are local. A work carries its digest, excerpts and page numbers.
import { h, clear, badge, safeLink } from './dom.js';
import * as store from '../store.js';
import { openPdf, sha256Hex } from './pdf.js';
import { pageLabel } from '../core/tour.js';

const isPdf = (buffer) => new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(5, buffer.byteLength))) === '%PDF-';

export async function openPaper(buffer, fileName) {
  if (!isPdf(buffer)) throw new Error('This file is not a PDF.');
  const [sha256, pdf] = await Promise.all([sha256Hex(buffer), openPdf(buffer)]);
  return { sha256, fileName, size: buffer.byteLength, pages: pdf.pages, pdf, buffer };
}

// Keeps the chosen file in this browser, keyed by its digest, and opens it.
export async function keepPaper(file) {
  const buffer = await file.arrayBuffer();
  const session = await openPaper(buffer, file.name);
  try {
    await store.put('papers', {
      id: session.sha256, fileName: file.name, size: buffer.byteLength, pages: session.pages,
      blob: new Blob([buffer], { type: 'application/pdf' }), addedAt: new Date().toISOString(),
    });
  } catch (e) {
    await session.pdf.close();
    throw e;
  }
  return session;
}

export async function findPaper(sha256) {
  if (!sha256) return null;
  const rec = await store.get('papers', sha256);
  if (!rec) return null;
  return openPaper(await rec.blob.arrayBuffer(), rec.fileName);
}

export const paperState = (spec, session) => (!session ? 'none' : session.sha256 === spec.paper?.sha256 ? 'same' : 'different');

export function paperBinding(session) {
  return { fileName: session.fileName, sha256: session.sha256, pages: session.pages, printedPageOffset: 0 };
}

export function acceptPdfDrop(el, receive, onError) {
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('over');
    if (e.dataTransfer.files.length === 1) receive(e.dataTransfer.files[0]);
    else onError('Choose one PDF at a time.');
  });
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// One page of the PDF in a fixed-size window. When a quote is given and found on the page, its
// words are highlighted and the view glides from the whole page to those words.
export function pageView(session, pageNumber, { quote = '', width, height, animate = true, focus = true, minLength } = {}) {
  const sheet = h('div', { class: 'pv-sheet' });
  const el = h('div', {
    class: 'pv', style: `width:${width}px;height:${height}px`, 'data-testid': 'page-view', 'data-page': pageNumber,
    'data-highlight': 'pending', 'data-camera': 'overview', role: 'img', 'aria-label': `Page ${pageNumber} of the paper`,
  }, sheet);
  let task = null;
  let focusTimer;
  let cancelled = false;
  const ready = (async () => {
    const layout = await session.pdf.layout(pageNumber);
    if (cancelled) return { found: false };
    const canvas = h('canvas', { class: 'pv-canvas' });
    sheet.append(canvas);
    task = await session.pdf.render(pageNumber, canvas, Math.max(width * 1.15, 640));
    if (cancelled) { task.cancel(); return { found: false }; }
    const k = task.scale; // page units to sheet pixels
    const sheetW = layout.width * k;
    const sheetH = layout.height * k;
    sheet.style.width = `${sheetW}px`;
    sheet.style.height = `${sheetH}px`;
    const fit = Math.min(width / sheetW, height / sheetH);
    sheet.style.transform = `translate(${(width - sheetW * fit) / 2}px, ${(height - sheetH * fit) / 2}px) scale(${fit})`;
    await task.done;
    if (cancelled) return { found: false };
    const boxes = quote ? await session.pdf.quoteBoxes(pageNumber, quote, minLength) : null;
    if (cancelled) return { found: false };
    el.dataset.highlight = boxes ? 'found' : quote ? 'missing' : 'none';
    if (boxes && !cancelled) {
      el.setAttribute('aria-label', `Page ${pageNumber} of the paper, highlighting: ${quote}`);
      for (const b of boxes) sheet.append(h('div', { class: 'pv-mark', style: `left:${b.x * k}px;top:${b.y * k}px;width:${b.w * k}px;height:${b.h * k}px` }));
      if (!focus) return { found: true };
      const left = Math.min(...boxes.map((b) => b.x));
      const right = Math.max(...boxes.map((b) => b.x + b.w));
      const top = Math.min(...boxes.map((b) => b.y));
      const bottom = Math.max(...boxes.map((b) => b.y + b.h));
      const zoom = Math.min(1, (width - 16) / Math.max(1, (right - left) * k), (height - 12) / Math.max(1, (bottom - top) * k));
      const tx = clamp(width / 2 - ((left + right) / 2) * k * zoom, Math.min(0, width - sheetW * zoom), Math.max(0, width - sheetW * zoom));
      const ty = clamp(height / 2 - ((top + bottom) / 2) * k * zoom, Math.min(0, height - sheetH * zoom), Math.max(0, height - sheetH * zoom));
      const zoomed = `translate(${tx}px, ${ty}px) scale(${zoom})`;
      if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        focusTimer = setTimeout(async () => {
          if (cancelled) return;
          el.dataset.camera = 'focusing';
          sheet.classList.add('pv-moving');
          sheet.style.transform = zoomed;
          await Promise.allSettled(sheet.getAnimations().map((animation) => animation.finished));
          if (!cancelled) el.dataset.camera = 'focused';
        }, 450);
      } else {
        sheet.style.transform = zoomed;
        el.dataset.camera = 'focused';
      }
    }
    return { found: !!boxes };
  })().catch((e) => {
    if (!cancelled) {
      el.dataset.highlight = 'error';
      el.append(h('p', { class: 'alert bad' }, `This page could not be drawn: ${e.message}`));
    }
    return { found: false };
  });
  return { el, ready, destroy() { cancelled = true; clearTimeout(focusTimer); task?.cancel(); } };
}

// The line that says which paper a work is tied to, and whether the reader has it on this computer.
export function paperBar({ spec, session, onFile }) {
  const src = spec.sources?.find((s) => s.id === spec.paper?.sourceId);
  const state = paperState(spec, session);
  const input = h('input', {
    type: 'file', accept: 'application/pdf,.pdf', class: 'file', 'data-testid': 'paper-file',
    onchange: async () => { const f = input.files[0]; input.value = ''; if (f) await onFile(f); },
  });
  const choose = (label) => h('label', { class: 'btn' }, label, input);
  const title = src ? `${src.title}${src.authors ? ` — ${src.authors}` : ''}` : spec.paper?.fileName || 'the paper';
  return h('div', { class: `paper-bar state-${state}`, 'data-testid': 'paper-bar', 'data-state': state },
    h('p', null, h('strong', null, 'The paper: '), title, src?.url ? [' · ', safeLink(src.url, 'where to get it')] : null),
    state === 'none' ? h('p', null,
      'Download the PDF yourself, then choose it here. The tour and the claims will then show the page each one points at, with the quoted words highlighted. ',
      choose('Choose the PDF'),
      h('span', { class: 'hint' }, ' The file stays on this computer.')) : null,
    state === 'same' ? h('p', null, badge('the same file the author used', 'ok'), ` ${session.fileName} · ${session.pages} pages · the digest matches the one recorded in this version. `, choose('Choose another file')) : null,
    state === 'different' ? h('p', null, badge('a different file from the one the author used', 'warn'),
      ` ${session.fileName} · ${session.pages} pages. You can browse this file. The tour needs the matching edition to show a cited passage. `, choose('Choose another file')) : null,
  );
}

// A small reader for the bound PDF: one page at a time, with an optional highlight.
export function paperViewer({ spec, session }) {
  const stage = h('div', { class: 'pv-holder' });
  const label = h('span', { class: 'hint', 'data-testid': 'viewer-label' });
  const el = h('div', { class: 'paper-viewer', 'data-testid': 'paper-viewer' });
  let page = 1;
  let view = null;
  const show = async (n, quote = '', minLength) => {
    page = clamp(Math.round(n) || 1, 1, session.pages);
    view?.destroy();
    const width = Math.min(el.clientWidth || 880, 960);
    view = pageView(session, page, { quote, width, height: Math.round(width * 0.66), minLength });
    clear(stage).append(view.el);
    label.textContent = `${pageLabel(spec.paper, page)} of ${session.pages}`;
    previous.disabled = page === 1;
    next.disabled = page === session.pages;
    const current = view;
    const result = await current.ready;
    if (quote && current === view) label.textContent += result.found ? ' · highlighted passage' : ' · no matching passage found';
    return result;
  };
  const previous = h('button', { type: 'button', class: 'btn tiny', 'data-testid': 'viewer-prev', onclick: () => show(page - 1) }, 'Previous page');
  const next = h('button', { type: 'button', class: 'btn tiny', 'data-testid': 'viewer-next', onclick: () => show(page + 1) }, 'Next page');
  el.append(
    h('div', { class: 'row wrap' }, previous, next, label),
    stage,
  );
  return { el, show, showFirst: () => { if (!view) return show(1); }, destroy: () => { view?.destroy(); view = null; } };
}
