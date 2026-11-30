// A very small DOM toolkit. All outside text enters the page through text nodes; HTML is never concatenated.
const PROP_KEYS = new Set(['value', 'checked', 'disabled', 'selected', 'open', 'hidden', 'multiple']);
const SVG_NS = 'http://www.w3.org/2000/svg';

function build(el, props, children) {
  let pendingValue;
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') pendingValue = v;
    else if (PROP_KEYS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  children.forEach(add);
  if (pendingValue !== undefined) el.value = pendingValue;
  return el;
}

export const h = (tag, props, ...children) => build(document.createElement(tag), props, children);
export const svg = (tag, props, ...children) => build(document.createElementNS(SVG_NS, tag), props, children);

export function clear(el) {
  el.replaceChildren();
  return el;
}

// Append children, skipping null and false (Element.append would print the word "null").
export function addAll(el, ...children) {
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c);
  return el;
}

export function fmtDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function downloadText(fileName, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function toast(message, tone = 'info') {
  let box = document.getElementById('toasts');
  if (!box) {
    box = h('div', { id: 'toasts', 'aria-live': 'polite' });
    document.body.append(box);
  }
  const t = h('div', { class: `toast ${tone}`, role: 'status' }, message);
  box.append(t);
  setTimeout(() => t.remove(), 4500);
}

// Only http(s) links become clickable; anything else is shown as plain text.
export function safeLink(url, text) {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text ?? url);
  }
  return url ? h('span', null, text ?? url) : null;
}

export function askText({ title, label, value = '', hint = '', confirm = 'OK' }) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'text', value, 'data-testid': 'ask-input', 'aria-label': label });
    const done = (v) => { dialog.close(); dialog.remove(); resolve(v); };
    const dialog = h('dialog', { class: 'modal', 'data-testid': 'ask-dialog' },
      h('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (v) done(v); } },
        h('h3', null, title),
        h('label', null, label, input),
        hint ? h('p', { class: 'hint' }, hint) : null,
        h('div', { class: 'row end' },
          h('button', { type: 'button', class: 'btn ghost', onclick: () => done(null) }, 'Cancel'),
          h('button', { type: 'submit', class: 'btn primary', 'data-testid': 'ask-ok' }, confirm),
        ),
      ),
    );
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    document.body.append(dialog);
    dialog.showModal();
    input.focus();
  });
}

export function scrollToId(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (el.tagName === 'DETAILS') el.open = true;
  const d = el.closest('details');
  if (d) d.open = true;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1600);
}

export const badge = (text, tone = '') => h('span', { class: `badge ${tone}` }, text);

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
