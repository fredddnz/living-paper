// The experiment interaction: guess the result → change a condition → compute for real.
// The reader view and the studio preview share this one component.
import { h, clear, scrollToId } from './dom.js';
import { toNumber, domainText, conditionsText, withUnit, rawNum, fmtNum, isRounded } from '../core/model.js';
import { renderNetwork, canRenderNetwork } from './network.js';

export function createExperiment({ spec, inputs, stage, runnable = true, notRunnableReason = '', onRun, onReveal, preview = false }) {
  const state = { inputs: { ...inputs }, stage, result: null, stale: false, feedback: null };
  const hookEl = h('div', { class: 'hook' });
  const viewEl = h('div', { class: 'view' });
  const controlsEl = h('div', { class: 'controls' });
  const resultsEl = h('div', { class: 'results', 'aria-live': 'polite' });
  const el = h('section', { class: 'card experiment', id: 'experiment' }, hookEl, viewEl, controlsEl, resultsEl);

  function renderHook() {
    clear(hookEl);
    hookEl.append(h('h2', { class: 'question', 'data-testid': 'question' }, spec.question));
    if (spec.intro) hookEl.append(h('p', { class: 'intro' }, spec.intro));
    if (state.stage === 'guess') {
      hookEl.append(h('div', { class: 'guess' },
        h('p', { class: 'guess-prompt' }, spec.challenge.guessPrompt || 'Take a guess before you look:'),
        h('div', { class: 'row wrap' },
          spec.challenge.guessOptions.map((o, i) => h('button', { type: 'button', class: 'btn guess-btn', 'data-testid': `guess-${i}`, disabled: !runnable, onclick: () => onReveal?.(i) }, o.label)),
          h('button', { type: 'button', class: 'btn ghost', 'data-testid': 'guess-skip', disabled: !runnable, onclick: () => onReveal?.(null) }, 'Skip the guess, just try it'),
        ),
      ));
    } else {
      if (state.feedback) hookEl.append(h('p', { class: `guess-feedback ${state.feedback.hit === true ? 'hit' : state.feedback.hit === false ? 'miss' : ''}`, 'data-testid': 'guess-feedback' }, state.feedback.text));
      hookEl.append(h('p', { class: 'challenge', 'data-testid': 'challenge' }, h('strong', null, 'Challenge '), spec.challenge.prompt));
    }
  }

  const staleNote = h('p', { class: 'stale-note', hidden: true, 'data-testid': 'stale-note' });

  function markStale() {
    state.stale = true;
    resultsEl.classList.add('stale');
    viewEl.classList.add('stale');
    staleNote.hidden = false;
    staleNote.textContent = state.result
      ? `Conditions changed but not recomputed yet. What you see is still the result for ${conditionsText(spec, state.result.inputs)}.`
      : 'Conditions changed; nothing has been computed yet.';
  }

  function recompute() {
    if (!runnable) return;
    onRun?.({ ...state.inputs });
  }

  function renderControls() {
    clear(controlsEl);
    if (state.stage !== 'explore') return;
    if (!runnable) {
      controlsEl.append(h('p', { class: 'alert bad', role: 'alert', 'data-testid': 'not-runnable' }, `This version cannot run on this machine: ${notRunnableReason}.`));
      return;
    }
    for (const p of spec.parameters) {
      const sliderStep = p.step ?? (p.kind === 'integer' ? 1 : (p.max - p.min) / 100);
      const current = state.inputs[p.name];
      const inRange = typeof current === 'number' && current >= p.min && current <= p.max;
      const number = h('input', {
        type: 'text', inputmode: 'decimal', class: 'num', id: `input-${p.name}`, 'data-testid': `input-${p.name}`,
        value: typeof current === 'number' ? String(current) : '', autocomplete: 'off',
        'aria-label': `${p.label}: type a value`,
        oninput: () => {
          const v = toNumber(number.value);
          state.inputs[p.name] = v;
          if (v !== null && v >= p.min && v <= p.max) slider.value = String(v);
          markStale();
        },
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); recompute(); } },
      });
      const slider = h('input', {
        type: 'range', min: p.min, max: p.max, step: sliderStep, value: inRange ? current : p.baseline,
        'data-testid': `slider-${p.name}`, 'aria-label': `${p.label}: adjust with the left and right arrow keys`,
        oninput: () => {
          const v = Number(slider.value);
          state.inputs[p.name] = v;
          number.value = String(v);
          markStale();
        },
      });
      controlsEl.append(h('div', { class: 'param' },
        h('label', { for: `input-${p.name}`, class: 'param-label' }, h('strong', null, p.label), ` ${p.name}`),
        slider,
        h('span', { class: 'num-wrap' }, number, p.unit ? h('span', { class: 'unit' }, p.unit) : null),
        h('span', { class: 'hint domain-hint' }, `Allowed values: ${domainText(p)}`),
      ));
    }
    controlsEl.append(h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn primary', 'data-testid': 'recompute', onclick: recompute }, 'Recompute'),
      h('span', { class: 'hint' }, 'or press Enter in a value box'),
    ), staleNote);
  }

  function renderResults() {
    clear(viewEl);
    clear(resultsEl);
    resultsEl.classList.toggle('stale', state.stale);
    viewEl.classList.toggle('stale', state.stale);
    const r = state.result;
    if (spec.view === 'braess-network' && canRenderNetwork(r)) {
      viewEl.append(renderNetwork(spec, r, { reveal: state.stage === 'explore' }));
    }
    if (!r || state.stage === 'guess') return;
    if (r.status === 'out-of-domain') {
      resultsEl.append(h('div', { class: 'alert stop', role: 'alert', 'data-testid': 'domain-error' },
        h('strong', null, 'The input is outside the domain. Nothing was computed and no verdict is given.'),
        h('ul', null, r.domainErrors.map((e) => h('li', null, e.message))),
      ));
      return;
    }
    if (r.status !== 'ok') {
      resultsEl.append(h('div', { class: 'alert bad', role: 'alert', 'data-testid': 'exec-error' }, h('strong', null, 'This run produced no result.'), ` ${r.error?.message ?? r.status}`));
      return;
    }
    const primary = spec.outputs.filter((o) => o.primary !== false);
    resultsEl.append(
      h('div', { class: 'tiles' }, primary.map((o) => h('div', { class: 'tile', 'data-testid': `out-${o.name}`, 'data-raw': rawNum(r.outputs[o.name]) },
        h('span', { class: 'tile-label' }, o.label),
        h('span', { class: 'tile-value' }, `${isRounded(r.outputs[o.name]) ? '≈ ' : ''}${fmtNum(r.outputs[o.name])}`, h('small', null, ` ${o.unit}`)),
      ))),
      h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'results-table' },
        h('caption', null, `${preview ? 'Preview' : 'Computed on this machine just now'} · conditions: ${conditionsText(spec, r.inputs)}`),
        h('thead', null, h('tr', null, ['Quantity', 'Meaning', 'Value (displayed)', 'Unit', 'Unrounded value'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, spec.outputs.map((o) => h('tr', { class: o.primary !== false ? 'primary' : 'minor', 'data-output': o.name },
          h('th', { scope: 'row' }, preview ? o.name : h('button', { type: 'button', class: 'link', title: 'Show the formula, the assumptions and the expression actually executed for this quantity', onclick: () => scrollToId(`formula-${o.name}`) }, o.name)),
          h('td', null, o.label),
          h('td', { class: 'numcell' }, withUnit(r.outputs[o.name], '')),
          h('td', null, o.unit),
          h('td', { class: 'numcell raw' }, rawNum(r.outputs[o.name])),
        ))),
      )),
      h('p', { class: 'hint' }, 'Displayed values keep at most 4 decimals. That only affects the screen: saving, comparing and verifying all use the unrounded values.'),
    );
  }

  function renderAll() {
    renderHook();
    renderControls();
    renderResults();
  }
  renderAll();

  return {
    el,
    getInputs: () => ({ ...state.inputs }),
    getResult: () => state.result,
    isStale: () => state.stale,
    setResult(result) {
      state.result = result;
      state.stale = false;
      staleNote.hidden = true;
      renderResults();
    },
    setStage(stage, feedback = null) {
      state.stage = stage;
      state.feedback = feedback;
      renderAll();
    },
    setInputs(inputs) {
      state.inputs = { ...inputs };
      renderControls();
    },
  };
}
