// Draws the animated pictures of a work (see core/visuals.js for what a picture is).
//
// mountVisual(container, spec, visualId, options) appends one <figure> to the container and returns
//   { el, update(result, { animate }), destroy() }.
// update() takes what execute() returned and moves the picture from what it shows now to the numbers
// of that run. Every number comes from visualFrame(), so a picture shows exactly what the interpreter
// computed. The figure carries what a test or another component needs to read:
//   data-testid="visual-<id>"   data-kind   data-ok="true|false"
//   data-state="moving|settled" data-values='[65,80]' (the numbers it is moving to)   aria-label (a sentence)
// and, per kind: data-order (race), data-filled (dots), data-angle (gauge), data-tilt (balance),
// data-shares (parts), data-step (steps).
import { h, clear } from './dom.js';
import { visualById, visualFrame, frameValues, describeFrame, raceOrder } from '../core/visuals.js';
import { reducedMotion } from './fx.js';

export const hasVisual = (spec, visualId) => !!visualById(spec, visualId);

const fmt = (v) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const r = Number.isInteger(v) ? v : Number(v.toFixed(a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4));
  return r.toLocaleString('en-US', { maximumFractionDigits: 4 }).replace(/^-/, '−');
};
const withUnit = (v, unit) => `${fmt(v)}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const easeOut = (t) => 1 - (1 - t) ** 3;
const overshoot = (t) => { const c = 1.6; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
const wobble = (t) => (t >= 1 ? 1 : 1 - Math.exp(-5.5 * t) * Math.cos(10 * t));

// A round number at least as large as v, so that a scale does not twitch with every value.
function niceCeil(v) {
  if (!(v > 0)) return 0;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

// One animation loop per picture. data-state is "moving" while it runs and "settled" when it ends.
function motion(el) {
  let raf = 0;
  return {
    run(tick) {
      cancelAnimationFrame(raf);
      el.dataset.state = 'moving';
      const step = (now) => {
        if (!el.isConnected) { raf = 0; return; }
        if (tick(now)) { raf = 0; el.dataset.state = 'settled'; } else raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    },
    settle() { cancelAnimationFrame(raf); raf = 0; el.dataset.state = 'settled'; },
    stop() { cancelAnimationFrame(raf); raf = 0; },
  };
}

// Moves a list of numbers from `from` to `to`; apply() receives the in-between values and, at the end,
// exactly `to`.
function tween(m, from, to, ms, ease, apply) {
  const start = performance.now();
  m.run((now) => {
    const t = Math.min(1, (now - start) / ms);
    if (t >= 1) { apply(to.slice(), 1); return true; }
    const k = ease(t);
    apply(from.map((f, i) => f + (to[i] - f) * k), t);
    return false;
  });
}

const iconEl = (icon) => (icon ? h('span', { class: 'lpv-icon', 'aria-hidden': 'true' }, icon) : null);
const emptyNote = () => h('p', { class: 'lpv-empty', hidden: true }, 'No result at these conditions');

// ---------- bars ----------

function bars({ body, el, visual }) {
  const m = motion(el);
  let shown = null;
  let top = 0;
  let bottom = 0;
  const cols = visual.items.map((it, i) => {
    const bar = h('i', { class: 'lpv-bar', style: `--c: var(--cat-${(i % 6) + 1})` });
    const value = h('span', { class: 'lpv-bar-value' });
    return {
      bar, value,
      col: h('div', { class: 'lpv-bar-col' },
        h('div', { class: 'lpv-bar-slot' }, bar, value),
        h('div', { class: 'lpv-bar-label' }, iconEl(it.icon), h('span', null, it.label))),
    };
  });
  const zero = h('i', { class: 'lpv-zero' });
  const grid = h('div', { class: 'lpv-bars', style: `--n:${cols.length}` }, cols.map((c) => c.col));
  const plot = h('div', { class: 'lpv-bars-plot' }, grid, zero);
  const empty = emptyNote();
  body.append(plot, empty);

  function paint(values, unit) {
    const span = top - bottom || 1;
    const z = -bottom / span;
    zero.style.bottom = `calc(var(--label-h) + ${z} * (100% - var(--label-h)))`;
    values.forEach((v, i) => {
      const c = cols[i];
      const size = Math.abs(v) / span;
      const base = v >= 0 ? z : z - size;
      c.bar.style.bottom = `${base * 100}%`;
      c.bar.style.height = `${Math.max(size * 100, v === 0 ? 0 : 0.6)}%`;
      c.value.classList.toggle('neg', v < 0);
      c.value.style.bottom = `${(v >= 0 ? z + size : z - size) * 100}%`;
      c.value.textContent = withUnit(v, unit);
    });
  }

  return {
    draw(frame, { animate }) {
      if (!frame.ok) { plot.hidden = true; empty.hidden = false; shown = null; m.settle(); return; }
      plot.hidden = false;
      empty.hidden = true;
      const target = frame.items.map((it) => it.value);
      top = Math.max(top, niceCeil(Math.max(0, ...target)));
      const neg = Math.max(0, ...target.map((v) => -v));
      if (neg > 0) bottom = Math.min(bottom, -niceCeil(neg));
      if (top === 0 && bottom === 0) top = 1;
      cols.forEach((c, i) => c.col.classList.toggle('hl', frame.highlight === i));
      el.classList.toggle('has-hl', frame.highlight !== null && frame.highlight !== undefined);
      const from = shown && shown.length === target.length ? shown : target.map(() => 0);
      if (!animate) { shown = target; paint(target, frame.unit); m.settle(); return; }
      tween(m, from, target, 700, easeOut, (vals) => { shown = vals; paint(vals, frame.unit); });
    },
    destroy: () => m.stop(),
  };
}

// ---------- race ----------

function race({ body, el, visual }) {
  const m = motion(el);
  let shown = null;
  const lanes = visual.items.map((it, i) => {
    const runner = h('span', { class: 'lpv-runner', style: `--c: var(--cat-${(i % 6) + 1})` }, it.icon || h('i', { class: 'lpv-dot' }));
    const value = h('span', { class: 'lpv-lane-value' });
    const medal = h('span', { class: 'lpv-medal', hidden: true, 'aria-hidden': 'true' }, '🏁');
    return {
      runner, value, medal,
      row: h('div', { class: 'lpv-lane' },
        h('span', { class: 'lpv-lane-label' }, it.label),
        h('div', { class: 'lpv-track' }, h('i', { class: 'lpv-finish', 'aria-hidden': 'true' }), runner),
        h('span', { class: 'lpv-lane-end' }, medal, value)),
    };
  });
  const lane = h('div', { class: 'lpv-lanes' }, lanes.map((l) => l.row));
  const hint = h('p', { class: 'lpv-hint' });
  const empty = emptyNote();
  body.append(lane, hint, empty);

  const place = (positions) => positions.forEach((p, i) => lanes[i].runner.style.setProperty('--p', String(clamp(p, 0, 1))));
  const label = (values, unit) => values.forEach((v, i) => { lanes[i].value.textContent = withUnit(v, unit); });

  function steady(frame) {
    const v = frame.items.map((it) => it.value);
    if (frame.better === 'higher') {
      const best = Math.max(...v);
      return v.map((x) => (best > 0 ? Math.max(0, x) / best : 0));
    }
    const best = Math.min(...v.filter((x) => x > 0));
    return v.map((x) => (x > 0 && Number.isFinite(best) ? best / x : 1));
  }
  function medals(frame, upTo = Infinity) {
    const order = raceOrder(frame);
    const bestValue = frame.items[order[0]].value;
    lanes.forEach((l, i) => { l.medal.hidden = !(frame.items[i].value === bestValue && upTo >= 0); });
  }

  return {
    draw(frame, { animate, quiet }) {
      el.dataset.order = frame.ok ? raceOrder(frame).join(',') : '';
      if (!frame.ok) { lane.hidden = true; hint.textContent = ''; empty.hidden = false; shown = null; m.settle(); return; }
      lane.hidden = false;
      empty.hidden = true;
      const values = frame.items.map((it) => it.value);
      const target = steady(frame);
      if (!animate) {
        shown = frame.better === 'higher' ? target : values.map(() => 1);
        place(shown); label(values, frame.unit); medals(frame);
        hint.textContent = frame.better === 'higher' ? 'Everyone ran for the same time.' : '';
        m.settle();
        return;
      }
      if (quiet) {
        // A real race. "lower": the values are times, so each runner arrives after a time in
        // proportion to its value. "higher": everyone runs for the same time and gets as far as its value.
        const slowest = Math.max(...values.map((v) => Math.abs(v)), 1e-12);
        const ms = frame.better === 'higher' ? values.map(() => 2400) : values.map((v) => clamp(2400 * Math.abs(v) / slowest, 350, 2400));
        const goal = frame.better === 'higher' ? target : values.map(() => 1);
        const start = performance.now();
        lanes.forEach((l) => { l.medal.hidden = true; l.value.textContent = ''; l.row.classList.remove('done'); });
        hint.textContent = frame.better === 'higher' ? 'Everyone runs for the same time.' : 'Everyone starts together.';
        const order = raceOrder(frame);
        m.run((now) => {
          const t = now - start;
          shown = goal.map((g, i) => g * easeOut(Math.min(1, t / ms[i])));
          place(shown);
          lanes.forEach((l, i) => {
            if (t >= ms[i] && !l.row.classList.contains('done')) {
              l.row.classList.add('done');
              l.value.textContent = withUnit(values[i], frame.unit);
              if (frame.items[i].value === frame.items[order[0]].value) l.medal.hidden = false;
            }
          });
          return t >= Math.max(...ms);
        });
        return;
      }
      // A stream of values (a sweep): glide to where everyone is when the leader finishes.
      hint.textContent = frame.better === 'higher' ? 'Distance covered in the same time.' : 'Where everyone is when the first one finishes.';
      const from = shown && shown.length === target.length ? shown : target.map(() => 0);
      lanes.forEach((l) => l.row.classList.add('done'));
      medals(frame);
      tween(m, from, target, 300, easeOut, (vals) => { shown = vals; place(vals); });
      label(values, frame.unit);
    },
    destroy: () => m.stop(),
  };
}

// ---------- dots ----------

function dots({ body, el, visual }) {
  const m = motion(el);
  const total = visual.total ?? 100;
  const cols = Math.ceil(Math.sqrt(total * 1.6));
  const marks = Array.from({ length: total }, () => h('span', { class: 'lpv-mark' }, visual.icon || ''));
  const grid = h('div', { class: `lpv-dots${visual.icon ? ' icons' : ''}`, style: `--cols:${cols}`, 'aria-hidden': 'true' }, marks);
  const count = h('strong', { class: 'lpv-big' });
  const rest = h('span', { class: 'lpv-rest' });
  const counter = h('p', { class: 'lpv-counter' }, count, h('span', null, ` of ${total}${visual.filledLabel ? ` ${visual.filledLabel}` : ''}`), rest);
  const empty = emptyNote();
  body.append(counter, grid, empty);
  let shown = 0;

  function paint(n) {
    const k = Math.round(n);
    marks.forEach((mk, i) => mk.classList.toggle('on', i < k));
    count.textContent = String(k);
    rest.textContent = visual.emptyLabel ? ` · ${total - k} ${visual.emptyLabel}` : '';
  }
  return {
    draw(frame, { animate }) {
      el.dataset.filled = frame.ok ? String(frame.value) : '';
      if (!frame.ok) { grid.hidden = true; counter.hidden = true; empty.hidden = false; m.settle(); return; }
      grid.hidden = false; counter.hidden = false; empty.hidden = true;
      const target = frame.value;
      if (!animate || target === shown) { shown = target; paint(target); m.settle(); return; }
      const ms = clamp(Math.abs(target - shown) * 14, 300, 900);
      tween(m, [shown], [target], ms, easeOut, ([v]) => { shown = v; paint(v); });
    },
    destroy: () => m.stop(),
  };
}

// ---------- gauge ----------

const SVG = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  for (const kid of kids) if (kid != null) node.append(kid);
  return node;
};

function gauge({ body, el }) {
  const m = motion(el);
  const cx = 130; const cy = 128; const r = 100;
  const point = (deg) => { const a = (deg * Math.PI) / 180; return [cx - r * Math.cos(a), cy - r * Math.sin(a)]; };
  const arc = (deg) => { const [x, y] = point(clamp(deg, 0.01, 180)); return `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`; };
  const fill = s('path', { class: 'lpv-gauge-fill', d: arc(0.01) });
  const needle = s('g', { class: 'lpv-needle' }, s('line', { x1: cx, y1: cy, x2: cx - r + 14, y2: cy }), s('circle', { cx, cy, r: 9 }));
  // the number sits under the dial, where the needle never passes
  const valueText = s('text', { x: cx, y: cy + 44, class: 'lpv-gauge-value', 'text-anchor': 'middle' });
  const unitText = s('text', { x: cx, y: cy + 64, class: 'lpv-gauge-unit', 'text-anchor': 'middle' });
  const minText = s('text', { x: cx - r, y: cy + 24, 'text-anchor': 'middle', class: 'lpv-gauge-end' });
  const maxText = s('text', { x: cx + r, y: cy + 24, 'text-anchor': 'middle', class: 'lpv-gauge-end' });
  const ticks = s('g', { class: 'lpv-gauge-ticks' }, ...Array.from({ length: 11 }, (_, i) => {
    const [x1, y1] = point(i * 18);
    const a = (i * 18 * Math.PI) / 180;
    return s('line', { x1, y1, x2: cx - (r - (i % 5 === 0 ? 16 : 9)) * Math.cos(a), y2: cy - (r - (i % 5 === 0 ? 16 : 9)) * Math.sin(a) });
  }));
  const svgEl = s('svg', { viewBox: '0 0 260 200', class: 'lpv-gauge', 'aria-hidden': 'true' },
    s('path', { class: 'lpv-gauge-track', d: arc(180) }), fill, ticks, needle, valueText, unitText, minText, maxText);
  const empty = emptyNote();
  body.append(svgEl, empty);
  let shownAngle = 0;
  let shownValue = null;

  function paint(angle, value, unit) {
    needle.setAttribute('transform', `rotate(${angle.toFixed(2)} ${cx} ${cy})`);
    fill.setAttribute('d', arc(angle));
    // a short unit stays with the number; a longer one gets its own line under it
    const short = !unit || unit.length <= 3;
    valueText.textContent = short ? withUnit(value, unit) : fmt(value);
    unitText.textContent = short ? '' : unit;
  }
  return {
    draw(frame, { animate }) {
      if (!frame.ok) { svgEl.style.display = 'none'; empty.hidden = false; el.dataset.angle = ''; m.settle(); return; }
      svgEl.style.display = ''; empty.hidden = true;
      const angle = clamp((180 * (frame.value - frame.min)) / (frame.max - frame.min), 0, 180);
      el.dataset.angle = String(Math.round(angle * 10) / 10);
      minText.textContent = fmt(frame.min);
      maxText.textContent = fmt(frame.max);
      const fromValue = shownValue ?? frame.min;
      if (!animate) { shownAngle = angle; shownValue = frame.value; paint(angle, frame.value, frame.unit); m.settle(); return; }
      const startAngle = shownAngle;
      tween(m, [0], [1], 900, (t) => t, (_, t) => {
        // the needle swings a little past the value and comes back; the number counts smoothly
        shownAngle = t >= 1 ? angle : startAngle + (angle - startAngle) * overshoot(t);
        shownValue = t >= 1 ? frame.value : fromValue + (frame.value - fromValue) * easeOut(t);
        paint(clamp(shownAngle, -4, 184), shownValue, frame.unit);
      });
    },
    destroy: () => m.stop(),
  };
}

// ---------- balance ----------

function balance({ body, el, visual }) {
  const m = motion(el);
  const px = 160; const py = 62; const half = 118;
  const beam = s('g', { class: 'lpv-beam' }, s('rect', { x: px - half - 6, y: py - 5, width: 2 * half + 12, height: 10, rx: 5 }));
  const pan = (side) => {
    const value = s('text', { class: 'lpv-pan-value', 'text-anchor': 'middle', y: 64 });
    const label = s('text', { class: 'lpv-pan-label', 'text-anchor': 'middle', y: 84 });
    const icon = s('text', { class: 'lpv-pan-icon', 'text-anchor': 'middle', y: 36 });
    const g = s('g', { class: `lpv-pan lpv-pan-${side}` },
      s('line', { x1: 0, y1: 0, x2: -26, y2: 34 }), s('line', { x1: 0, y1: 0, x2: 26, y2: 34 }),
      s('path', { d: 'M -40 34 Q 0 56 40 34 Z' }), icon, value, label);
    return { g, value, label, icon };
  };
  const left = pan('left');
  const right = pan('right');
  const svgEl = s('svg', { viewBox: '0 0 320 200', class: 'lpv-balance', 'aria-hidden': 'true' },
    s('path', { class: 'lpv-fulcrum', d: `M ${px} ${py} L ${px - 30} 186 L ${px + 30} 186 Z` }),
    beam, left.g, right.g, s('circle', { class: 'lpv-pivot', cx: px, cy: py, r: 7 }));
  const empty = emptyNote();
  body.append(svgEl, empty);
  visual.items.forEach((it, i) => {
    const p = i === 0 ? left : right;
    p.label.textContent = it.label;
    p.icon.textContent = it.icon || '';
  });
  let shownTilt = 0;
  let shownValues = null;

  function paint(tilt, values, unit) {
    beam.setAttribute('transform', `rotate(${tilt.toFixed(2)} ${px} ${py})`);
    const a = (tilt * Math.PI) / 180;
    const ends = [[-half, 0], [half, 0]].map(([dx]) => [px + dx * Math.cos(a), py + dx * Math.sin(a)]);
    left.g.setAttribute('transform', `translate(${ends[0][0].toFixed(2)} ${ends[0][1].toFixed(2)})`);
    right.g.setAttribute('transform', `translate(${ends[1][0].toFixed(2)} ${ends[1][1].toFixed(2)})`);
    left.value.textContent = withUnit(values[0], unit);
    right.value.textContent = withUnit(values[1], unit);
  }
  return {
    draw(frame, { animate }) {
      if (!frame.ok) { svgEl.style.display = 'none'; empty.hidden = false; el.dataset.tilt = ''; m.settle(); return; }
      svgEl.style.display = ''; empty.hidden = true;
      const [a, b] = frame.items.map((it) => it.value);
      const scale = Math.max(Math.abs(a), Math.abs(b), 1e-12);
      const tilt = a === b ? 0 : clamp((16 * (b - a)) / scale, -16, 16);
      el.dataset.tilt = String(Math.round(tilt * 10) / 10);
      left.g.classList.toggle('heavy', a > b);
      right.g.classList.toggle('heavy', b > a);
      const fromValues = shownValues ?? [0, 0];
      if (!animate) { shownTilt = tilt; shownValues = [a, b]; paint(tilt, [a, b], frame.unit); m.settle(); return; }
      const start = shownTilt;
      tween(m, [0], [1], 1300, (t) => t, ([k], t) => {
        shownTilt = t >= 1 ? tilt : start + (tilt - start) * wobble(k);
        shownValues = t >= 1 ? [a, b] : fromValues.map((f, i) => f + ([a, b][i] - f) * easeOut(Math.min(1, k * 1.6)));
        paint(shownTilt, shownValues, frame.unit);
      });
    },
    destroy: () => m.stop(),
  };
}

// ---------- parts ----------

// Percentages at a tenth of a percent that add up to exactly 100 (largest remainder).
function shares(values) {
  const v = values.map((x) => Math.max(0, x));
  const whole = v.reduce((a, b) => a + b, 0);
  if (!(whole > 0)) return v.map(() => 0);
  const raw = v.map((x) => (1000 * x) / whole);
  const floor = raw.map(Math.floor);
  let left = 1000 - floor.reduce((a, b) => a + b, 0);
  raw.map((x, i) => [x - floor[i], i]).sort((p, q) => q[0] - p[0]).forEach(([, i]) => { if (left > 0) { floor[i] += 1; left -= 1; } });
  return floor.map((x) => x / 10);
}

function parts({ body, el, visual }) {
  const m = motion(el);
  const segs = visual.items.map((it, i) => h('i', { class: 'lpv-seg', style: `--c: var(--cat-${(i % 6) + 1})` }));
  const legend = visual.items.map((it, i) => {
    const value = h('span', { class: 'lpv-leg-value' });
    const pct = h('strong', { class: 'lpv-leg-pct' });
    return { value, pct, row: h('li', null, h('i', { class: 'lpv-swatch', style: `--c: var(--cat-${(i % 6) + 1})` }), h('span', { class: 'lpv-icon', 'aria-hidden': 'true' }, it.icon || ''), h('span', { class: 'lpv-leg-label' }, it.label), value, pct) };
  });
  const barEl = h('div', { class: 'lpv-parts', 'aria-hidden': 'true' }, segs);
  const list = h('ul', { class: 'lpv-legend' }, legend.map((l) => l.row));
  const empty = emptyNote();
  body.append(barEl, list, empty);
  let shown = null;

  function paint(pcts, values, unit) {
    segs.forEach((sg, i) => { sg.style.width = `${pcts[i]}%`; });
    legend.forEach((l, i) => { l.pct.textContent = `${fmt(Math.round(pcts[i] * 10) / 10)}%`; l.value.textContent = withUnit(values[i], unit); });
  }
  return {
    draw(frame, { animate }) {
      if (!frame.ok) { barEl.hidden = true; list.hidden = true; empty.hidden = false; el.dataset.shares = ''; m.settle(); return; }
      barEl.hidden = false; list.hidden = false; empty.hidden = true;
      const values = frame.items.map((it) => it.value);
      const target = shares(values);
      el.dataset.shares = target.join(',');
      const from = shown && shown.length === target.length ? shown : target.map(() => 100 / target.length);
      if (!animate) { shown = target; paint(target, values, frame.unit); m.settle(); return; }
      tween(m, from, target, 700, easeOut, (vals) => { shown = vals; paint(vals, values, frame.unit); });
    },
    destroy: () => m.stop(),
  };
}

// ---------- steps ----------

function steps({ body, el, visual, compact }) {
  const timers = [];
  let current = 0;
  let revealed = false;
  const note = h('p', { class: 'lpv-step-note', 'aria-live': 'polite' });
  const buttons = visual.items.map((it, i) => h('button', {
    type: 'button', class: 'lpv-stop', 'data-step': String(i), 'aria-label': `Step ${i + 1}: ${it.label}`,
    onclick: () => select(i, true), onfocus: () => select(i, false),
  }, h('span', { class: 'lpv-stop-n' }, it.icon || String(i + 1)), h('span', { class: 'lpv-stop-label' }, it.label)));
  const rail = h('div', { class: 'lpv-steps', role: 'group', 'aria-label': visual.title || 'Steps', style: `--n:${buttons.length}` },
    h('i', { class: 'lpv-steps-line', 'aria-hidden': 'true' }), h('i', { class: 'lpv-steps-progress', 'aria-hidden': 'true' }), buttons);
  rail.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = clamp(current + d, 0, buttons.length - 1);
    buttons[next].focus();
    select(next, true);
  });
  body.append(rail);
  if (!compact) body.append(note);

  function select(i, user) {
    if (user) { timers.forEach(clearTimeout); timers.length = 0; buttons.forEach((b) => b.classList.add('shown')); el.dataset.state = 'settled'; }
    current = i;
    el.dataset.step = String(i);
    buttons.forEach((b, k) => { b.setAttribute('aria-current', k === i ? 'step' : 'false'); b.classList.toggle('past', k < i); });
    rail.style.setProperty('--at', buttons.length > 1 ? String(i / (buttons.length - 1)) : '0');
    const it = visual.items[i];
    note.textContent = it.note ? `${it.label}: ${it.note}` : it.label;
  }
  return {
    draw(frame, { animate }) {
      if (revealed) return;
      revealed = true;
      if (!animate) { buttons.forEach((b) => b.classList.add('shown')); select(buttons.length - 1, false); el.dataset.state = 'settled'; return; }
      el.dataset.state = 'moving';
      buttons.forEach((b, i) => timers.push(setTimeout(() => { b.classList.add('shown'); select(i, false); if (i === buttons.length - 1) el.dataset.state = 'settled'; }, 180 + i * 520)));
    },
    destroy: () => { timers.forEach(clearTimeout); },
  };
}

const PAINTERS = { bars, race, dots, gauge, balance, parts, steps };

export function mountVisual(container, spec, visualId, { compact = false } = {}) {
  const visual = visualById(spec, visualId);
  const body = h('div', { class: 'lpv-body' });
  const el = h('figure', {
    class: `lpv lpv-k-${visual?.kind ?? 'missing'}${compact ? ' lpv-compact' : ''}`, role: 'img', 'data-testid': `visual-${visualId}`,
    'data-kind': visual?.kind ?? 'missing', 'data-state': 'settled', 'data-ok': 'false', 'data-values': '[]',
  }, visual?.title ? h('figcaption', { class: 'lpv-title' }, visual.title) : null, body);
  container.append(el);
  const painter = visual && PAINTERS[visual.kind] ? PAINTERS[visual.kind]({ body, el, visual, compact }) : null;
  let last = -Infinity;

  function update(result, { animate = true } = {}) {
    if (!painter) { clear(body).append(h('p', { class: 'lpv-empty' }, 'This picture is not part of the work.')); return; }
    const frame = visualFrame(visual, result);
    el.dataset.ok = String(frame.ok);
    el.dataset.values = JSON.stringify(frameValues(frame));
    el.setAttribute('aria-label', describeFrame(frame));
    const now = performance.now();
    const quiet = now - last > 250;
    last = now;
    painter.draw(frame, { animate: animate && !reducedMotion() && el.isConnected, quiet });
  }

  return { el, update, destroy() { painter?.destroy(); el.remove(); } };
}
