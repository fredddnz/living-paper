// A mini power-market chart for the trader game: what forecasts A and B said about three hours and,
// once revealed, what those hours actually settled at. Before the reveal, the settled prices of hours 2
// and 3 never enter the page: not as text, not as an attribute, and not through the axis range.
// The chart is laid out again at the width it is shown at, so lines and text stay crisp on a phone.
// The same numbers are in a small table under the chart, which also serves as its legend.
import { h, svg } from './dom.js';
import { fmtNum } from '../core/model.js';
import { reducedMotion } from './fx.js';

const HOURS = [0, 1, 2];
const NAMES = { a: 'Forecast A', b: 'Forecast B', actual: 'Settlement' };
// The settled line starts drawing once the axis has made room, and takes DRAW_MS
// (the same 1000ms as .tc-draw in trader-chart.css).
const DRAW_AT = 280;
const DRAW_MS = 1000;
// every effect, the hour-1 ripple included, has played by then
const SETTLE_MS = 4000;
let seq = 0;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const three = (list) => HOURS.map((i) => num(Array.isArray(list) ? list[i] : undefined));
const fmt = (v) => (v == null ? '—' : fmtNum(Number(v.toFixed(2))));
const px = (n) => Number(n.toFixed(2));
const cls = (...names) => names.filter(Boolean).join(' ') || null;
const fitWidth = (w) => Math.round(Math.min(960, Math.max(280, w || 0)));
const diamond = (x, y, s) => `M${px(x)} ${px(y - s)}L${px(x + s)} ${px(y)}L${px(x)} ${px(y + s)}L${px(x - s)} ${px(y)}Z`;

function niceStep(raw) {
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.999) ?? 10 * mag;
}

// A rounded value range that holds every value with a little air above and below. Equal values get a
// band around them; a range that stays on one side of zero is not padded across it.
function domain(values, count) {
  const ok = values.filter((v) => v != null);
  const magnitude = Math.max(0, ...ok.map(Math.abs));
  const scale = magnitude > 1e150 || (magnitude > 0 && magnitude < 1e-100) ? magnitude : 1;
  let lo = ok.length ? Math.min(...ok) / scale : 0;
  let hi = ok.length ? Math.max(...ok) / scale : 1;
  if (hi - lo <= Math.max(Math.abs(lo), Math.abs(hi)) * 1e-10) {
    const pad = Math.max(Math.abs(lo) * 0.1, 1);
    lo -= pad;
    hi += pad;
  } else {
    const pad = (hi - lo) * 0.08;
    lo = lo >= 0 ? Math.max(0, lo - pad) : lo - pad;
    hi = hi <= 0 ? Math.min(0, hi + pad) : hi + pad;
  }
  const step = niceStep((hi - lo) / count);
  const start = Math.floor(lo / step + 1e-9);
  const end = Math.ceil(hi / step - 1e-9);
  const ticks = [];
  for (let i = 0; i <= end - start; i++) {
    const tick = Number(((start + i) * step).toPrecision(12)) * scale;
    if (Number.isFinite(tick) && ticks.at(-1) !== tick) ticks.push(tick);
  }
  return { lo: start * step, hi: end * step, scale, ticks };
}

function summary({ title, unit, a, b, actual, revealed, pick, sell }) {
  const list = (vals) => vals.map((v, i) => `hour ${i + 1} ${fmt(v)}`).join(', ');
  const parts = [`${title ? `${title}. ` : ''}Forecast A: ${list(a)}. Forecast B: ${list(b)}.`];
  if (revealed) parts.push(`Settlement: ${list(actual)}.`);
  else parts.push(`${actual[0] != null ? `Hour 1 settled at ${fmt(actual[0])}. ` : ''}Hours 2 and 3 are hidden until the reveal.`);
  if (unit) parts.push(`Prices in ${unit}.`);
  if (pick) parts.push(`Your pick: forecast ${pick === 1 ? 'A' : 'B'}.`);
  if (sell) parts.push(revealed && actual[sell - 1] != null ? `Sold at hour ${sell} for ${fmt(actual[sell - 1])}.` : `You sell at hour ${sell}.`);
  return parts.join(' ');
}

function drawChart(ctx, width, animate) {
  const { a, b, actual, revealed, pick, sell } = ctx;
  const W = fitWidth(width);
  const compact = W < 460;
  const H = compact ? 236 : 276;
  const count = compact ? 3 : 4;
  const before = domain([...a, ...b, actual[0]], count);
  const range = revealed ? domain([...a, ...b, ...actual], count) : before;
  const labels = range.ticks.map(fmtNum);
  const M = { l: Math.max(34, 12 + 7 * Math.max(...labels.map((t) => t.length))), r: 10, t: 32, b: 30 };
  const plotW = W - M.l - M.r;
  const plotH = H - M.t - M.b;
  const col = plotW / HOURS.length;
  const X = (i) => M.l + col * (i + 0.5);
  const toY = (d) => (v) => M.t + ((d.hi - v / d.scale) / (d.hi - d.lo)) * plotH;
  const Y = toY(range);
  const Y0 = toY(before);
  const rescaled = revealed && (range.lo !== before.lo || range.hi !== before.hi);
  const morph = animate && rescaled && before.scale === range.scale && (range.hi - range.lo) / (before.hi - before.lo) < 100;
  const series = { a, b };
  // the picked forecast is drawn on top; with no pick, B lies over A
  const top = pick === 1 ? 'a' : 'b';
  const bottom = top === 'a' ? 'b' : 'a';
  const role = (key) => (pick ? (pick === (key === 'a' ? 1 : 2) ? 'is-picked' : 'is-other') : null);
  const close = (u, v) => u != null && v != null && Math.abs(Y(u) - Y(v)) < 3;
  const s = sell ? sell - 1 : -1;

  const pathOf = (vals) => {
    let d = '';
    let pen = false;
    vals.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${px(X(i))} ${px(Y(v))}`;
      pen = true;
    });
    return d;
  };
  // A forecast point moves from where the axis had it before the reveal, when the reveal widened the axis.
  const slide = (v, ...kids) => (morph && v != null
    ? svg('g', { class: 'tc-slide', style: `--tc-dy:${px(Y0(v) - Y(v))}px` }, ...kids)
    : kids);

  const line = (key) => {
    const d = pathOf(series[key]);
    return d ? svg('path', { d, class: cls('tc-line', `tc-${key}`, role(key)), 'data-series': key, 'vector-effect': 'non-scaling-stroke' }) : null;
  };
  // where the two forecasts run on top of each other, the lower one shows as a wide edge around the upper
  const casings = [0, 1].filter((i) => close(a[i], b[i]) && close(a[i + 1], b[i + 1])).map((i) => svg('path', {
    d: `M${px(X(i))} ${px(Y(series[bottom][i]))}L${px(X(i + 1))} ${px(Y(series[bottom][i + 1]))}`,
    class: cls('tc-casing', `tc-${bottom}`, role(bottom)), 'vector-effect': 'non-scaling-stroke',
  }));
  // A is a circle and B a diamond; on a tie the lower one is drawn large and the upper one small inside it
  const marker = (key, i) => {
    const v = series[key][i];
    if (v == null) return null;
    const tie = close(a[i], b[i]);
    const size = !tie ? 'normal' : key === bottom ? 'big' : 'small';
    const c = cls('tc-mark', `tc-${key}`, role(key));
    const shape = key === 'a'
      ? svg('circle', { cx: px(X(i)), cy: px(Y(v)), r: { normal: 4.6, big: 7.4, small: 3.4 }[size], class: c, 'data-series': key })
      : svg('path', { d: diamond(X(i), Y(v), { normal: 5.8, big: 8.4, small: 4.4 }[size]), class: c, 'data-series': key });
    return slide(v, shape);
  };

  // letters at the end of each forecast; two that would touch are pushed apart, A above
  const ends = ['a', 'b'].map((key) => {
    const i = series[key].findLastIndex((v) => v != null);
    return i < 0 ? null : { key, i, v: series[key][i], y: Y(series[key][i]) + 4 };
  }).filter(Boolean);
  if (ends.length === 2 && ends[0].i === ends[1].i && Math.abs(ends[0].y - ends[1].y) < 13) {
    const [up, down] = ends[0].y <= ends[1].y ? ends : [ends[1], ends[0]];
    const mid = (up.y + down.y) / 2;
    up.y = mid - 6.5;
    down.y = mid + 6.5;
  }
  const endLabels = ends.map((e) => slide(e.v, svg('text', {
    x: px(X(e.i) + 12), y: px(Math.min(Math.max(e.y, M.t + 9), M.t + plotH + 2)), class: cls('tc-end', `tc-${e.key}`, role(e.key)),
  }, e.key.toUpperCase())));

  // the settled line draws in from hour 1; each settled point appears as the line reaches it
  const reach = [0, 0, 0];
  let total = 0;
  for (const i of [1, 2]) {
    if (actual[i] != null && actual[i - 1] != null) total += Math.hypot(X(i) - X(i - 1), Y(actual[i]) - Y(actual[i - 1]));
    reach[i] = total;
  }
  const delay = (i) => Math.round(DRAW_AT + (total ? reach[i] / total : i / 2) * DRAW_MS);
  const wait = (ms) => (animate ? `--tc-delay:${ms}ms` : null);
  const drawId = `${ctx.uid}-draw`;
  const settled = revealed ? pathOf(actual) : '';
  const settledDots = revealed ? HOURS.filter((i) => actual[i] != null).map((i) => svg('circle', {
    cx: px(X(i)), cy: px(Y(actual[i])), r: 3.8, class: cls('tc-dot', animate && 'tc-pop'), 'data-series': 'actual', style: wait(delay(i)),
  })) : null;

  // hour 1 has already settled, so it is shown before the reveal as the price now
  const now = !revealed && actual[0] != null ? [
    animate ? svg('circle', { cx: px(X(0)), cy: px(Y(actual[0])), r: 4.5, class: 'tc-halo' }) : null,
    svg('circle', { cx: px(X(0)), cy: px(Y(actual[0])), r: 4.5, class: 'tc-now', 'data-role': 'now' }),
    svg('text', { x: px(X(0) - 13), y: px(Y(actual[0]) + 4), 'text-anchor': 'end', class: 'tc-now-label' }, 'Now'),
  ] : null;

  let sold = null;
  if (revealed && s >= 0 && actual[s] != null) {
    const cx = px(X(s));
    const cy = Y(actual[s]);
    const at = delay(s) + 80;
    // the price goes above or below the ring, on the side with more room
    const others = [a[s], b[s]].filter((v) => v != null).map(Y);
    const room = (y) => Math.min(y - M.t, M.t + plotH - y, ...others.map((o) => Math.abs(o - y)));
    const above = cy - 22;
    const below = cy + 22;
    const y = Math.min(Math.max((room(above) >= room(below) ? above : below) + 4, M.t + 10), M.t + plotH - 3);
    sold = [
      animate ? svg('circle', { cx, cy: px(cy), r: 10, class: 'tc-echo', style: wait(at) }) : null,
      svg('circle', { cx, cy: px(cy), r: 10, class: cls('tc-sold-ring', animate && 'tc-pop'), 'data-role': 'sold', style: wait(at) }),
      svg('text', { x: cx, y: px(y), 'text-anchor': 'middle', class: cls('tc-sold-value', animate && 'tc-fade'), style: wait(at + 120) }, fmt(actual[s])),
    ];
  }

  const k = (range.hi - range.lo) / (before.hi - before.lo);
  const c = M.t + ((before.hi - range.hi) * plotH) / (before.hi - before.lo) - M.t * k;
  const el = svg('svg', { class: 'tc-svg', viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': ctx.summary },
    animate && settled ? svg('defs', null, svg('mask', { id: drawId, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H },
      svg('path', { d: settled, class: 'tc-draw', pathLength: 1, fill: 'none', stroke: '#fff', 'stroke-width': 14, 'stroke-linejoin': 'round', style: wait(DRAW_AT) }),
    )) : null,
    s >= 0 ? [
      svg('rect', { x: px(X(s) - col / 2 + 3), y: M.t - 4, width: px(col - 6), height: plotH + 4, rx: 8, class: 'tc-band' }),
      svg('text', { x: px(X(s)), y: M.t - 11, 'text-anchor': 'middle', class: 'tc-band-label' }, revealed ? 'Sold' : 'You sell'),
    ] : null,
    svg('g', { class: cls('tc-grid', morph && 'tc-regrid') }, range.ticks.map((t, n) => {
      const y = Math.round(Y(t)) + 0.5;
      return [
        svg('line', { x1: M.l, x2: W - M.r, y1: y, y2: y, class: t === 0 ? 'tc-zero' : null }),
        svg('text', { x: M.l - 8, y: px(Y(t) + 4), 'text-anchor': 'end', class: 'tc-tick' }, labels[n]),
      ];
    })),
    svg('line', { x1: M.l, x2: W - M.r, y1: Math.round(M.t + plotH) + 0.5, y2: Math.round(M.t + plotH) + 0.5, class: 'tc-base' }),
    svg('text', { x: 0, y: 12, class: 'tc-caption' }, ctx.unit ? `Price (${ctx.unit})` : 'Price'),
    HOURS.map((i) => svg('text', { x: px(X(i)), y: M.t + plotH + 20, 'text-anchor': 'middle', class: cls('tc-hour', i === s && 'is-sell') }, `Hour ${i + 1}`)),
    svg('g', morph ? { class: 'tc-morph', style: `--tc-from:translate(0px,${px(c)}px) scale(1,${k.toFixed(5)})` } : null,
      line(bottom), casings, line(top)),
    settled ? svg('path', { d: settled, class: 'tc-line tc-actual', 'data-series': 'actual', mask: animate ? `url(#${drawId})` : null }) : null,
    HOURS.map((i) => marker(bottom, i)),
    HOURS.map((i) => marker(top, i)),
    endLabels,
    settledDots,
    now,
    sold,
  );
  return { el, width: W, rescaled };
}

function swatch(key) {
  const mark = key === 'a' ? svg('circle', { cx: 13, cy: 6, r: 3.6, class: 'tc-mark tc-a' })
    : key === 'b' ? svg('path', { d: diamond(13, 6, 4.4), class: 'tc-mark tc-b' })
      : svg('circle', { cx: 13, cy: 6, r: 3, class: 'tc-dot' });
  return svg('svg', { class: 'tc-key', viewBox: '0 0 26 12', width: 26, height: 12, 'aria-hidden': 'true', focusable: 'false' },
    svg('line', { x1: 1, x2: 25, y1: 6, y2: 6, class: `tc-line tc-${key}` }), mark);
}

function valueTable(ctx, animate) {
  const { a, b, actual, revealed, pick, sell, title, unit } = ctx;
  const sellCls = (i) => (sell === i + 1 ? 'is-sell' : null);
  const name = (key) => h('span', { class: 'tc-name' }, swatch(key), NAMES[key]);
  const forecast = (key, n) => h('tr', { 'data-series': key, class: pick === n ? 'is-picked' : null },
    h('th', { scope: 'row' }, name(key), pick === n ? h('span', { class: `tc-tag tc-pick-${key}` }, 'Your pick') : null),
    HOURS.map((i) => h('td', { class: sellCls(i) }, fmt((key === 'a' ? a : b)[i]))),
  );
  const settlement = h('tr', { 'data-series': revealed ? 'actual' : 'pending' },
    h('th', { scope: 'row' }, name('actual')),
    HOURS.map((i) => {
      if (revealed || i === 0) {
        const fresh = revealed && animate && i > 0;
        return h('td', { class: cls(sellCls(i), fresh && 'tc-appear'), style: fresh ? `--tc-delay:${DRAW_AT + (i / 2) * DRAW_MS}ms` : null }, fmt(actual[i]));
      }
      return h('td', { class: cls(sellCls(i), 'tc-hidden') },
        h('span', { 'aria-hidden': 'true' }, '?'), h('span', { class: 'tc-sr' }, 'Hidden until the reveal'));
    }),
  );
  return h('table', { class: 'tc-table' },
    h('caption', { class: 'tc-sr' }, `Prices by hour${unit ? ` in ${unit}` : ''}${title ? ` for ${title}` : ''}`),
    h('thead', null, h('tr', null,
      h('th', { scope: 'col' }, h('span', { class: 'tc-sr' }, 'Series')),
      HOURS.map((i) => h('th', { scope: 'col', class: sellCls(i) }, `Hour ${i + 1}`,
        sell === i + 1 ? h('span', { class: 'tc-tag tc-sell-tag' }, revealed ? 'Sold' : 'You sell') : null)),
    )),
    h('tbody', null, forecast('a', 1), forecast('b', 2), settlement),
  );
}

// market: { title, actual: [3], a: [3], b: [3], unit? }; picked: null, 1 (A) or 2 (B); sellHour: 2 or 3.
export function renderTraderChart(market, { picked = null, revealed = false, sellHour = null } = {}) {
  const shown = Boolean(revealed);
  const pick = [1, 2].includes(Number(picked)) ? Number(picked) : null;
  const sell = [1, 2, 3].includes(Number(sellHour)) ? Number(sellHour) : null;
  const ctx = {
    uid: `tc${++seq}`,
    title: typeof market?.title === 'string' ? market.title.trim() : '',
    unit: typeof market?.unit === 'string' ? market.unit.trim() : '',
    a: three(market?.a),
    b: three(market?.b),
    // the settled prices of hours 2 and 3 are not even read before the reveal
    actual: shown ? three(market?.actual) : [num(Array.isArray(market?.actual) ? market.actual[0] : undefined), null, null],
    revealed: shown,
    pick,
    sell,
  };
  ctx.summary = summary(ctx);
  const animate = !reducedMotion();
  const root = h('figure', {
    class: cls('tc', animate && 'tc-anim'), 'data-testid': 'trader-chart', 'data-revealed': String(shown),
    'data-picked': pick ? String(pick) : null, 'data-sell-hour': sell ? String(sell) : null,
  });
  let chart = drawChart(ctx, 600, animate);
  const mark = () => { if (chart.rescaled) root.dataset.rescaled = 'true'; else delete root.dataset.rescaled; };
  mark();
  root.append(chart.el, valueTable(ctx, animate));

  // Lay the chart out again at the width it is given. While the effects are still playing, only a large
  // change does that (a scrollbar appearing should not cut the reveal short), and the rest waits until
  // they have played. Only the first layout animates.
  if (typeof ResizeObserver === 'function') {
    let firstAt = 0;
    let latest = 0;
    const relayout = (keep) => {
      if (latest < 1 || Math.abs(fitWidth(latest) - chart.width) <= 0.5) return;
      if (!keep) root.classList.remove('tc-anim');
      const next = drawChart(ctx, latest, keep);
      chart.el.replaceWith(next.el);
      chart = next;
      mark();
    };
    new ResizeObserver(([entry]) => {
      latest = entry.contentRect.width;
      if (latest < 1 || !root.isConnected) return;
      const off = Math.abs(fitWidth(latest) - chart.width);
      if (!firstAt) {
        firstAt = performance.now();
        if (!animate) relayout(false);
        else {
          if (off > 24) relayout(true);
          setTimeout(() => relayout(false), SETTLE_MS);
        }
      } else if (performance.now() - firstAt >= SETTLE_MS || off > 24) relayout(false);
    }).observe(root);
  }
  return root;
}
