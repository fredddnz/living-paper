// Generic comparison curve: the main outputs as one parameter changes.
// Every point is computed on this machine with the formulas of the work.
import { h, svg } from './dom.js';
import { sweep, fmtNum, gridOf } from '../core/model.js';

const COLORS = ['#1f6f8b', '#c2410c', '#6d28d9', '#15803d'];
const W = 680;
const H = 280;
const M = { l: 56, r: 18, t: 30, b: 42 };

function niceTicks(lo, hi, n = 5) {
  if (lo === hi) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(lo / step) * step;
  const ticks = [];
  for (let v = start; v <= hi + step * 0.5; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

export function renderChart(spec, inputs, paramName) {
  const p = spec.parameters.find((x) => x.name === paramName);
  const primary = spec.outputs.filter((o) => o.primary !== false);
  if (!p || !primary.length) return h('p', { class: 'hint' }, 'There is nothing to plot.');
  const unit = primary[0].unit;
  const series = primary.filter((o) => o.unit === unit).slice(0, COLORS.length);
  const points = sweep(spec, inputs, paramName);
  const data = points.filter((d) => d.ok);
  if (data.length < 2) return h('p', { class: 'hint' }, 'A curve cannot be computed at the current conditions (another parameter may be outside the domain).');

  const ys = data.flatMap((d) => series.map((s) => d.outputs[s.name]));
  const yTicks = niceTicks(Math.min(...ys, 0), Math.max(...ys));
  const yLo = yTicks[0];
  const yHi = yTicks[yTicks.length - 1];
  const X = (x) => M.l + ((x - p.min) / (p.max - p.min)) * (W - M.l - M.r);
  const Y = (y) => H - M.b - ((y - yLo) / (yHi - yLo)) * (H - M.t - M.b);
  // round ticks inside the range, plus the two ends; a round tick too close to an end is dropped
  const gap = (p.max - p.min) * 0.07;
  const xTicks = [p.min, ...niceTicks(p.min, p.max).filter((t) => t > p.min + gap && t < p.max - gap), p.max];

  const cur = inputs?.[paramName];
  const showCur = typeof cur === 'number' && cur >= p.min && cur <= p.max;
  const curPoint = showCur ? data.find((d) => d.x === cur)?.outputs ?? null : null;

  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `${series.map((s) => s.name).join(', ')} as ${p.label} changes` },
    yTicks.map((t) => svg('g', null,
      svg('line', { x1: M.l, x2: W - M.r, y1: Y(t), y2: Y(t), stroke: t === 0 ? '#52606d' : '#e4e7eb', 'stroke-width': t === 0 ? 1.2 : 1 }),
      svg('text', { x: M.l - 8, y: Y(t) + 4, 'text-anchor': 'end', class: 'tick' }, fmtNum(t)),
    )),
    xTicks.map((t) => svg('g', null,
      svg('line', { x1: X(t), x2: X(t), y1: H - M.b, y2: H - M.b + 5, stroke: '#52606d' }),
      svg('text', { x: X(t), y: H - M.b + 18, 'text-anchor': 'middle', class: 'tick' }, fmtNum(t)),
    )),
    svg('text', { x: (W + M.l - M.r) / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }, `${p.label} (${p.name}${p.unit ? `, ${p.unit}` : ''})`),
    svg('text', { x: M.l - 8, y: 14, 'text-anchor': 'end', class: 'axis' }, unit || ''),
    series.map((s, i) => svg('polyline', {
      fill: 'none', stroke: COLORS[i], 'stroke-width': 2.4, 'stroke-linejoin': 'round',
      points: data.map((d) => `${X(d.x).toFixed(1)},${Y(d.outputs[s.name]).toFixed(1)}`).join(' '),
    })),
    showCur ? svg('line', { x1: X(cur), x2: X(cur), y1: M.t, y2: H - M.b, stroke: '#1f2933', 'stroke-dasharray': '4 4' }) : null,
    curPoint ? series.map((s, i) => svg('circle', { cx: X(cur), cy: Y(curPoint[s.name]), r: 4.5, fill: COLORS[i], stroke: '#fff', 'stroke-width': 1.5 })) : null,
  );

  const grid = gridOf(p);
  const sampled = !grid || grid.length > 400;
  return h('div', { class: 'chart-wrap' },
    h('div', { class: 'legend' }, series.map((s, i) => h('span', { class: 'legend-item' }, h('i', { style: `background:${COLORS[i]}` }), `${s.name} — ${s.label}`))),
    chart,
    h('p', { class: 'hint' }, `${data.length} points on the curve, each computed on this machine with the formulas of the work${sampled ? '; a continuous parameter is sampled at equal steps for display only, which is not a full enumeration' : ''}. The dashed line marks the current conditions.`),
  );
}
