// 入口：路由与页眉。
import { h, clear, askText } from './ui/dom.js';
import * as svc from './services.js';
import { renderHome } from './ui/home.js';
import { renderReader } from './ui/reader.js';
import { renderEditor } from './ui/editor.js';
import { renderLineage, renderDiff } from './ui/lineage.js';
import { renderDesk } from './ui/desk.js';

const app = document.getElementById('app');
const identityEl = document.getElementById('identity');
let token = 0;

const ROUTES = [
  [/^#\/v\/([\w-]+)$/, (view, m, ctx) => renderReader(view, m[1], ctx)],
  [/^#\/edit\/([\w-]+)$/, (view, m, ctx) => renderEditor(view, m[1], ctx)],
  [/^#\/lineage\/([\w-]+)$/, (view, m, ctx) => renderLineage(view, m[1], ctx)],
  [/^#\/diff\/([\w-]+)\/([\w-]+)$/, (view, m) => renderDiff(view, m[1], m[2])],
  [/^#\/desk(?:\/([\w-]+))?$/, (view, m, ctx) => renderDesk(view, m[1] ?? null, ctx)],
  [/^#?\/?$/, (view, m, ctx) => renderHome(view, ctx)],
];

async function render() {
  const mine = ++token;
  const hash = location.hash || '#/';
  document.documentElement.dataset.route = '';
  const view = h('div', { class: 'view-root' });
  const ctx = {
    navigate: (to) => { if (location.hash === to) render(); else location.hash = to; },
    rerender: render,
  };
  clear(app).append(view);
  window.scrollTo(0, 0);
  try {
    const route = ROUTES.find(([re]) => re.test(hash));
    if (!route) view.append(h('section', { class: 'card' }, h('h1', null, '没有这个页面'), h('a', { class: 'btn', href: '#/' }, '回到书架')));
    else await route[1](view, route[0].exec(hash), ctx);
  } catch (e) {
    console.error(e);
    view.append(h('section', { class: 'card' }, h('h1', null, '这个页面出错了'), h('p', { class: 'alert bad', role: 'alert' }, String(e?.message ?? e)), h('a', { class: 'btn', href: '#/' }, '回到书架')));
  }
  if (mine === token) document.documentElement.dataset.route = hash;
}

async function renderIdentity() {
  const name = await svc.getName();
  clear(identityEl).append(
    h('button', {
      type: 'button', class: 'identity', 'data-testid': 'identity',
      title: '显示名由你自填，本程序不验证身份',
      onclick: async () => {
        const next = await askText({ title: '设置显示名', label: '显示名', value: name, hint: '显示名是自填的，未经验证。它只用于之后的新记录；已经发行的版本、发现和复验记录保留当时的署名。' });
        if (next) await svc.setName(next);
      },
    }, name ? `显示名：${name}（自填）` : '设置显示名（自填）'),
  );
  identityEl.dataset.name = name;
}

document.addEventListener('identity-changed', renderIdentity);
window.addEventListener('hashchange', render);
renderIdentity();
render();
