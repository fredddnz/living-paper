// The live lab: the reader moves a slider and everything follows at once. The picture, the main
// numbers and the verdict on every claim are recomputed on this machine for every position of the
// slider. There is no "Recompute" button and the sliders cannot leave the domain of the work.
import { h, clear } from './dom.js';
import { execute, baselineInputs, judgeAll, fmtNum, isRounded, rawNum, valueLabel, gridOf } from '../core/model.js';
import { renderChart } from './chart.js';
import { renderNetwork, canRenderNetwork } from './network.js';
import { mountVisual } from './visuals.js';
import { countTo, pop, reducedMotion } from './fx.js';

const shown = (v) => `${isRounded(v) ? '≈ ' : ''}${fmtNum(v)}`;
const valueText = (p, v) => {
  const name = valueLabel(p, v);
  return name ?? `${fmtNum(v)}${p.unit ? (p.unit === '%' ? '%' : ` ${p.unit}`) : ''}`;
};
// what one step of a slider is: the allowed grid, whole numbers, or a fine step over the range
const sliderStep = (p) => p.step ?? (p.kind === 'integer' ? 1 : Number(((p.max - p.min) / 200).toPrecision(3)));
const snap = (p, v) => {
  const grid = gridOf(p);
  if (grid) return grid.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best), grid[0]);
  const step = sliderStep(p);
  return Number(Math.min(p.max, Math.max(p.min, p.min + Math.round((v - p.min) / step) * step)).toPrecision(12));
};

export function createLab({ spec, inputs = null }) {
  const start = { ...baselineInputs(spec), ...(inputs ?? {}) };
  const state = { inputs: { ...start }, lastParam: spec.parameters[0]?.name, view: null, sweep: 0, codes: new Map() };
  const pictures = spec.visuals ?? [];
  const network = spec.view === 'braess-network';
  const views = [...pictures.map((v) => ({ id: v.id, label: v.title || 'Picture' })), ...(network ? [{ id: 'network', label: 'Road network' }] : []), { id: 'chart', label: 'Curve' }];
  state.view = views[0].id;

  // ---------- controls ----------
  const sliders = new Map();
  const controls = h('div', { class: 'lab-controls' }, spec.parameters.map((p) => {
    const value = h('output', { class: 'lab-value', 'data-testid': `lab-value-${p.name}` });
    const input = h('input', {
      type: 'range', min: p.min, max: p.max, step: sliderStep(p), 'data-testid': `lab-slider-${p.name}`, 'aria-label': p.label,
      oninput: () => { stopSweep(); set(p.name, snap(p, Number(input.value))); },
    });
    const play = h('button', { type: 'button', class: 'lab-sweep', 'data-testid': `lab-sweep-${p.name}`, 'aria-label': `Sweep ${p.label} from its lowest to its highest value`, title: 'Sweep this value', onclick: () => sweep(p) }, '▶');
    sliders.set(p.name, { input, value, play });
    return h('div', { class: 'lab-param' },
      h('div', { class: 'lab-param-head' }, h('span', { class: 'lab-param-label' }, p.label), value),
      h('div', { class: 'lab-param-row' }, play, input),
      h('div', { class: 'lab-param-ends', 'aria-hidden': 'true' }, h('span', null, valueText(p, p.min)), h('span', null, valueText(p, p.max))));
  }));
  const reset = h('button', { type: 'button', class: 'tour-btn', 'data-testid': 'lab-reset', onclick: () => { stopSweep(); state.inputs = { ...baselineInputs(spec) }; refresh(); } }, "Back to the paper's values");

  // ---------- picture ----------
  const tabs = views.length > 1 ? h('div', { class: 'lab-tabs', role: 'tablist', 'aria-label': 'Picture' }, views.map((v) => h('button', {
    type: 'button', role: 'tab', class: 'lab-tab', 'data-testid': `lab-view-${v.id}`, 'aria-selected': String(v.id === state.view),
    onclick: () => { state.view = v.id; drawView(); refresh({ animate: false }); },
  }, v.label))) : null;
  const viewBox = h('div', { class: 'lab-view' });
  let picture = null;
  function drawView() {
    picture?.destroy();
    picture = null;
    clear(viewBox);
    tabs?.querySelectorAll('[role="tab"]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.testid === `lab-view-${state.view}`)));
    if (pictures.some((v) => v.id === state.view)) picture = mountVisual(viewBox, spec, state.view);
  }

  // ---------- numbers and claims ----------
  const outs = new Map();
  const numbers = h('div', { class: 'lab-numbers' }, spec.outputs.filter((o) => o.primary !== false).map((o) => {
    const value = h('span', { class: 'lab-number-value' });
    const box = h('div', { class: 'lab-number', 'data-testid': `lab-out-${o.name}` }, h('span', { class: 'lab-number-label' }, o.label), h('span', { class: 'lab-number-line' }, value, h('small', null, o.unit ? ` ${o.unit}` : '')));
    outs.set(o.name, { box, value });
    return box;
  }));
  const chips = new Map();
  const claims = spec.claims.length ? h('ul', { class: 'lab-claims', 'aria-label': 'What the claims say at these values' }, spec.claims.map((c) => {
    const verdict = h('span', { class: 'lab-claim-verdict' });
    const chip = h('li', { class: 'lab-claim', 'data-testid': `lab-claim-${c.id}`, title: c.text }, h('span', { class: 'lab-claim-id' }, c.id), h('span', { class: 'lab-claim-text' }, c.text), verdict);
    chips.set(c.id, { chip, verdict });
    return chip;
  })) : null;
  const status = h('p', { class: 'lab-status', 'aria-live': 'polite' });

  const el = h('section', { class: 'card lab', id: 'lab', 'data-testid': 'lab' },
    h('div', { class: 'lab-head' }, h('div', null, h('p', { class: 'tour-kicker' }, 'Try it yourself'), h('h2', null, spec.question || spec.title)), reset),
    h('div', { class: 'lab-grid' },
      h('div', { class: 'lab-left' }, controls, numbers),
      h('div', { class: 'lab-right' }, tabs, viewBox)),
    status, claims);

  function set(name, value) {
    state.inputs = { ...state.inputs, [name]: value };
    state.lastParam = name;
    refresh({ quick: true });
  }

  function refresh({ animate = true, quick = false } = {}) {
    for (const p of spec.parameters) {
      const s = sliders.get(p.name);
      const v = state.inputs[p.name];
      if (document.activeElement !== s.input || !quick) s.input.value = String(v);
      s.value.textContent = valueText(p, v);
      s.value.classList.toggle('named', valueLabel(p, v) !== null);
      s.input.setAttribute('aria-valuetext', valueText(p, v));
    }
    const result = execute(spec, state.inputs, { trace: false });
    status.textContent = result.status === 'ok' ? '' : (result.domainErrors?.[0]?.message ?? result.error?.message ?? 'No result at these values.');
    if (picture) picture.update(result, { animate });
    else if (state.view === 'network' && result.status === 'ok' && canRenderNetwork(result)) clear(viewBox).append(renderNetwork(spec, result, { reveal: true }));
    else if (state.view === 'chart' && result.status === 'ok') clear(viewBox).append(renderChart(spec, state.inputs, state.lastParam));
    for (const [name, { box, value }] of outs) {
      const v = result.status === 'ok' ? result.outputs[name] : null;
      box.dataset.raw = rawNum(v);
      if (typeof v !== 'number') { value.textContent = '—'; delete value.dataset.value; } else countTo(value, v, { ms: quick || !animate ? 0 : 500, format: shown });
    }
    for (const { claim, verdict } of judgeAll(spec, result)) {
      const c = chips.get(claim.id);
      if (!c) continue;
      const before = state.codes.get(claim.id);
      c.chip.dataset.code = verdict.code;
      c.chip.dataset.tone = verdict.tone;
      c.verdict.textContent = verdict.label;
      if (before && before !== verdict.code && !reducedMotion()) pop(c.chip);
      state.codes.set(claim.id, verdict.code);
    }
    return result;
  }

  // Sweeps one value from its lowest to its highest value and back, then stops where it started.
  function sweep(p) {
    if (state.sweep) { stopSweep(); return; }
    const s = sliders.get(p.name);
    const from = state.inputs[p.name];
    const t0 = performance.now();
    const ms = reducedMotion() ? 2400 : 6000;
    s.play.textContent = '■';
    s.play.setAttribute('aria-pressed', 'true');
    el.dataset.sweeping = p.name;
    const tick = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      const there = t < 0.5 ? t * 2 : 2 - t * 2;
      const v = t >= 1 ? from : snap(p, p.min + (p.max - p.min) * there);
      if (v !== state.inputs[p.name]) set(p.name, v);
      if (t >= 1) { stopSweep(); return; }
      state.sweep = requestAnimationFrame(tick);
    };
    state.sweep = requestAnimationFrame(tick);
  }
  function stopSweep() {
    cancelAnimationFrame(state.sweep);
    state.sweep = 0;
    delete el.dataset.sweeping;
    for (const { play } of sliders.values()) { play.textContent = '▶'; play.setAttribute('aria-pressed', 'false'); }
  }

  drawView();
  refresh({ animate: false });
  return {
    el,
    setInputs(next) {
      stopSweep();
      state.inputs = { ...state.inputs, ...next };
      refresh();
    },
    getInputs: () => ({ ...state.inputs }),
    destroy() { stopSweep(); picture?.destroy(); },
  };
}
