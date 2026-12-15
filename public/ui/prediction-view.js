import { h } from './dom.js';
import { makeInvitation } from '../core/prediction-invite.js';

export function chart(current, revealed, allValues) {
  const min = Math.min(...allValues, 0);
  const max = Math.max(...allValues, 0);
  const span = max - min || 1;
  const pct = v => ((v - min) / span) * 100;
  const labels = current.question.orderedLabels;
  const unit = current.question.unit;
  const eyebrow = revealed ? 'Reported values' : 'Make a prediction';
  const rows = labels.map((label, i) => {
    const val = revealed ? current.solution[i === 0 ? 'left' : 'right'] : null;
    const num = revealed ? (current.anchors[i].printed.endsWith(unit) ? current.anchors[i].printed : current.anchors[i].printed + ' ' + unit) : '?';
    const bar = revealed
      ? h('i', { style: `left:${Math.min(pct(0), pct(val))}%;width:${Math.abs(pct(val) - pct(0))}%` })
      : null;
    return h('div', { class: 'pred-row' },
      h('div', { class: 'pred-line' }, h('span', null, label), h('strong', null, num)),
      h('div', { class: 'pred-track', style: revealed ? `--zero:${pct(0)}%` : null }, bar)
    );
  });
  const gap = revealed
    ? h('div', { class: 'pred-gap' }, current.solution.gap)
    : null;
  return h('div', { class: `pred-scoreboard${revealed ? '' : ' pred-neutral'}` },
    h('div', { class: 'pred-eyebrow' }, eyebrow),
    ...rows,
    gap
  );
}

export async function showSource(slot, session, current, signal) {
  const page = current.anchors[0].page;
  const canvas = h('canvas', null);
  const wrap = h('div', { class: 'pred-page' }, canvas);
  slot.replaceChildren(wrap);
  let render;
  try {
    render = await session.pdf.render(page, canvas, 720);
  } catch (e) {
    slot.replaceChildren(h('div', { class: 'pred-error' }, String(e.message || e)));
    return;
  }
  if (signal.aborted || !slot.isConnected) { render.cancel(); return; }
  signal.addEventListener('abort', () => render.cancel(), { once: true });
  const { scale, width, height } = render;
  const seen = new Set();
  for (const a of current.anchors) {
    const key = `${a.page}:${a.row}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const b = a.box;
    const mark = h('div', {
      class: 'prediction-mark',
      style: `left:${(b.x * scale / width) * 100}%;top:${(b.y * scale / height) * 100}%;width:${(b.w * scale / width) * 100}%;height:${(b.h * scale / height) * 100}%`
    });
    wrap.appendChild(mark);
  }
  const first = wrap.querySelector('.prediction-mark');
  if (first) {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    first.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  }
  try { await render.done; } catch (e) {
    if (!signal.aborted && slot.isConnected)
      slot.appendChild(h('div', { class: 'pred-error' }, String(e.message || e)));
  }
}

export async function showInvite(slot, session, current) {
  let url;
  try {
    url = await makeInvitation(location.href, session.sha256, current);
  } catch (e) {
    slot.replaceChildren(h('div', { class: 'pred-error' }, String(e.message || e)));
    return;
  }
  const input = h('input', { readonly: true, value: url, 'aria-label': 'Prediction invitation link' });
  const btn = h('button', { type: 'button' }, 'Copy');
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      btn.textContent = 'Copied';
    } catch {
      input.select();
      btn.textContent = 'Copy manually';
    }
  });
  slot.replaceChildren(
    h('div', { class: 'pred-invite' },
      h('p', { class: 'pred-warning' }, 'This link contains only file and question fingerprints. It may identify the paper. Share only with permission. The recipient needs the original file.'),
      h('div', { class: 'pred-invite-row' }, input, btn)
    )
  );
}
