// A gallery of every kind of picture, driven by the two example works. Open /pictures.html.
import { h } from './ui/dom.js';
import { finalizeSpec, execute, baselineInputs, valueLabel } from './core/model.js';
import { speedupSpec, dosesSpec } from './core/examples.js';
import { mountVisual } from './ui/visuals.js';

const root = document.getElementById('gallery');

for (const make of [speedupSpec, dosesSpec]) {
  const { spec } = finalizeSpec(make());
  const inputs = baselineInputs(spec);
  const pictures = [];
  const grid = h('div', { class: 'gallery' });
  const refresh = (animate = true) => { const run = execute(spec, inputs, { trace: false }); for (const p of pictures) p.update(run, { animate }); };
  const controls = h('div', { class: 'controls' }, spec.parameters.map((p) => {
    const out = h('output', null, String(valueLabel(p, inputs[p.name]) ?? inputs[p.name]));
    const step = p.step ?? (p.kind === 'integer' ? 1 : (p.max - p.min) / 100);
    const input = h('input', { type: 'range', min: p.min, max: p.max, step, value: inputs[p.name], 'data-testid': `slider-${p.name}`, 'aria-label': p.label,
      oninput: () => { inputs[p.name] = Number(input.value); out.textContent = String(valueLabel(p, inputs[p.name]) ?? inputs[p.name]); refresh(); } });
    const sweep = h('button', { type: 'button', class: 'btn tiny', 'data-testid': `sweep-${p.name}`, onclick: () => {
      const t0 = performance.now();
      const tick = (now) => {
        const t = Math.min(1, (now - t0) / 4000);
        const raw = p.min + (p.max - p.min) * t;
        inputs[p.name] = Math.min(p.max, Math.round((raw - p.min) / step) * step + p.min);
        input.value = String(inputs[p.name]);
        out.textContent = String(valueLabel(p, inputs[p.name]) ?? inputs[p.name]);
        refresh();
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } }, 'Sweep');
    return h('label', null, `${p.label} `, out, input, sweep);
  }));
  root.append(h('h2', null, spec.title), controls, grid);
  for (const v of spec.visuals) {
    const cell = h('section', { 'data-picture': v.id });
    grid.append(cell);
    pictures.push(mountVisual(cell, spec, v.id));
  }
  refresh();
}
