// Entry point: routing and the page header.
import { h, clear, askText } from './ui/dom.js';
import * as svc from './services.js';
import { renderHome } from './ui/home.js';
import { renderReader } from './ui/reader.js';
import { renderEditor } from './ui/editor.js';
import { renderLineage, renderDiff } from './ui/lineage.js';
import { renderDesk } from './ui/desk.js';
import * as store from './store.js';
import { PROTOCOL } from './ui/football-common.js';

const app = document.getElementById('app');
const identityEl = document.getElementById('identity');
let token = 0;
let dispose = [];

async function openVersion(view, id, ctx) {
  const version = await store.get('versions', id);
  if (version?.body.spec?.trader?.v === 1) {
    return (await import('./ui/battery-trader.js')).renderTrader(view, version, ctx);
  }
  return version?.body.spec?.protocol === PROTOCOL
    ? (await import('./ui/football-work.js')).renderFootballWork(view, id, ctx)
    : renderReader(view, id, ctx);
}

const ROUTES = [
  [/^#\/roads$/, async (view, m, ctx) => {
    const index = await fetch('./samples/index.json');
    if (!index.ok) throw new Error('Could not load the sample list.');
    const sample = (await index.json()).find(s => /^add-a-road-to-the-city-[\w.-]+\.lpaper\.json$/.test(s.file));
    if (!sample) throw new Error('Road experiment unavailable.');
    const response = await fetch('./samples/' + sample.file);
    if (!response.ok) throw new Error('Could not load the road experiment.');
    const { log } = await svc.importPackageText(await response.text(), sample.file);
    if (!log.head) throw new Error('The sample could not be verified.');
    if (view.isConnected) return (await import('./ui/preview.js')).renderPlay(view, log.head, ctx);
  }],
  [/^#\/trader$/, async (view, m, ctx) => (await import('./ui/battery-trader.js')).renderTrader(view, null, ctx)],
  [/^#\/evidence\/([\w-]+)$/, async (view, m, ctx) => {
    const version = await store.get('versions', m[1]);
    return version?.body.spec?.trader ? renderReader(view, m[1], ctx) : openVersion(view, m[1], ctx);
  }],
  [/^#\/paper\/([a-f0-9]{64})$/, async (view, m, ctx) => (await import('./ui/story.js')).renderPaperStory(view, m[1], ctx)],
  // a drafted paper that has not been published: the show and the live lab, straight from the draft
  [/^#\/preview\/([\w-]+)$/, async (view, m, ctx) => (await import('./ui/preview.js')).renderPreview(view, m[1], ctx)],
  // a published work as a show: the tour and the live lab first, the workbench one link away
  [/^#\/play\/([\w-]+)$/, async (view, m, ctx) => {
    const version = await store.get('versions', m[1]);
    if (version?.body.spec?.protocol === PROTOCOL || version?.body.spec?.trader?.v === 1) return openVersion(view, m[1], ctx);
    return (await import('./ui/preview.js')).renderPlay(view, m[1], ctx);
  }],
  // several papers joined into one chain, and the shelf of papers opened together
  [/^#\/machine\/([a-z][a-z0-9-]{0,31})$/, async (view, m, ctx) => (await import('./ui/machine.js')).renderMachine(view, m[1], ctx)],
  [/^#\/shelf\/([0-9a-f,]{12,800})$/, async (view, m, ctx) => (await import('./ui/shelf.js')).renderShelf(view, m[1], ctx)],
  [/^#\/football$/, async (view, m, ctx) => (await import('./ui/football-studio.js')).openFootballEdition(view, ctx)],
  [/^#\/football\/new$/, async (view, m, ctx) => (await import('./ui/football-studio.js')).renderFootballStudio(view, ctx)],
  [/^#\/v\/([\w-]+)$/, (view, m, ctx) => openVersion(view, m[1], ctx)],
  [/^#\/edit\/([\w-]+)$/, (view, m, ctx) => renderEditor(view, m[1], ctx)],
  [/^#\/lineage\/([\w-]+)$/, (view, m) => renderLineage(view, m[1])],
  [/^#\/diff\/([\w-]+)\/([\w-]+)$/, (view, m) => renderDiff(view, m[1], m[2])],
  [/^#\/desk(?:\/([\w-]+))?$/, (view, m) => renderDesk(view, m[1] ?? null)],
  [/^#?\/?$/, (view, m, ctx) => renderHome(view, ctx)],
];

async function render() {
  const mine = ++token;
  for (const fn of dispose.splice(0)) fn();
  const hash = location.hash || '#/';
  document.documentElement.dataset.route = '';
  const view = h('div', { class: 'view-root' });
  const ctx = {
    navigate: (to) => { if (location.hash === to) render(); else location.hash = to; },
    rerender: render,
    onDispose: (fn) => { if (mine === token) dispose.push(fn); else fn(); },
  };
  clear(app).append(view);
  window.scrollTo(0, 0);
  try {
    const route = ROUTES.find(([re]) => re.test(hash));
    if (!route) view.append(h('section', { class: 'card' }, h('h1', null, 'Page not found'), h('a', { class: 'btn', href: '#/' }, 'Back to the library')));
    else await route[1](view, route[0].exec(hash), ctx);
  } catch (e) {
    console.error(e);
    view.append(h('section', { class: 'card' }, h('h1', null, 'This page ran into an error'), h('p', { class: 'alert bad', role: 'alert' }, String(e?.message ?? e)), h('a', { class: 'btn', href: '#/' }, 'Back to the library')));
  }
  if (mine === token) document.documentElement.dataset.route = hash;
}

async function renderIdentity() {
  const name = await svc.getName();
  clear(identityEl).append(
    h('button', {
      type: 'button', class: 'identity', 'data-testid': 'identity',
      title: 'A display name is self-declared; this program does not verify identity',
      onclick: async () => {
        const next = await askText({ title: 'Set your display name', label: 'Display name', value: name, hint: 'A display name is self-declared and not verified. It is only used for new records from now on. Versions, findings and verification records that were already published keep the byline they had.' });
        if (next) await svc.setName(next);
      },
    }, name ? `Byline · ${name}` : 'Set byline'),
  );
  identityEl.dataset.name = name;
}

document.addEventListener('identity-changed', renderIdentity);
window.addEventListener('hashchange', render);
renderIdentity();
render();
