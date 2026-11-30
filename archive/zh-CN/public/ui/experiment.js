// 实验交互：猜结果 → 改条件 → 真计算。读者视图与创作器预览共用这一个组件。
import { h, clear, scrollToId } from './dom.js';
import { toNumber, domainText, conditionsText, withUnit, rawNum, fmtNum, isRounded } from '../core/model.js';
import { renderNetwork, canRenderNetwork } from './network.js';

export function createExperiment({ spec, inputs, stage, runnable = true, notRunnableReason = '', onRun, onReveal, preview = false }) {
  const state = { inputs: { ...inputs }, stage, result: null, stale: false, feedback: null, sourceLabel: '本机刚刚算得' };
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
        h('p', { class: 'guess-prompt' }, spec.challenge.guessPrompt || '先猜一猜，再看结果：'),
        h('div', { class: 'row wrap' },
          spec.challenge.guessOptions.map((o, i) => h('button', { type: 'button', class: 'btn guess-btn', 'data-testid': `guess-${i}`, disabled: !runnable, onclick: () => onReveal?.(i) }, o.label)),
          h('button', { type: 'button', class: 'btn ghost', 'data-testid': 'guess-skip', disabled: !runnable, onclick: () => onReveal?.(null) }, '不猜，直接试'),
        ),
      ));
    } else {
      if (state.feedback) hookEl.append(h('p', { class: `guess-feedback ${state.feedback.hit ? 'hit' : 'miss'}`, 'data-testid': 'guess-feedback' }, state.feedback.text));
      hookEl.append(h('p', { class: 'challenge', 'data-testid': 'challenge' }, h('strong', null, '挑战　'), spec.challenge.prompt));
    }
  }

  const staleNote = h('p', { class: 'stale-note', hidden: true, 'data-testid': 'stale-note' });

  function markStale() {
    state.stale = true;
    resultsEl.classList.add('stale');
    viewEl.classList.add('stale');
    staleNote.hidden = false;
    staleNote.textContent = state.result ? `条件已改，尚未重新计算——下面仍是 ${conditionsText(spec, state.result.inputs)} 的结果。` : '条件已改，尚未计算。';
  }

  function recompute() {
    if (!runnable) return;
    onRun?.({ ...state.inputs });
  }

  function renderControls() {
    clear(controlsEl);
    if (state.stage !== 'explore') return;
    if (!runnable) {
      controlsEl.append(h('p', { class: 'alert bad', role: 'alert', 'data-testid': 'not-runnable' }, `这个版本在本机不能运行：${notRunnableReason}`));
      return;
    }
    for (const p of spec.parameters) {
      const sliderStep = p.step ?? (p.kind === 'integer' ? 1 : (p.max - p.min) / 100);
      const current = state.inputs[p.name];
      const inRange = typeof current === 'number' && current >= p.min && current <= p.max;
      const number = h('input', {
        type: 'text', inputmode: 'decimal', class: 'num', id: `input-${p.name}`, 'data-testid': `input-${p.name}`,
        value: typeof current === 'number' ? String(current) : '', autocomplete: 'off',
        'aria-label': `${p.label}，直接输入数值`,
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
        'data-testid': `slider-${p.name}`, 'aria-label': `${p.label}，用左右方向键调整`,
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
        h('span', { class: 'hint domain-hint' }, `允许取值：${domainText(p)}`),
      ));
    }
    controlsEl.append(h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn primary', 'data-testid': 'recompute', onclick: recompute }, '重新计算'),
      h('span', { class: 'hint' }, '也可以在数值框里按回车'),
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
        h('strong', null, '输入超出定义域，没有计算，也不做判定。'),
        h('ul', null, r.domainErrors.map((e) => h('li', null, e.message))),
      ));
      return;
    }
    if (r.status !== 'ok') {
      resultsEl.append(h('div', { class: 'alert bad', role: 'alert', 'data-testid': 'exec-error' }, h('strong', null, '这次没有算出结果。'), ` ${r.error?.message ?? r.status}`));
      return;
    }
    const primary = spec.outputs.filter((o) => o.primary !== false);
    resultsEl.append(
      h('div', { class: 'tiles' }, primary.map((o) => h('div', { class: 'tile', 'data-testid': `out-${o.name}`, 'data-raw': rawNum(r.outputs[o.name]) },
        h('span', { class: 'tile-label' }, o.label),
        h('span', { class: 'tile-value' }, `${isRounded(r.outputs[o.name]) ? '≈ ' : ''}${fmtNum(r.outputs[o.name])}`, h('small', null, ` ${o.unit}`)),
      ))),
      h('table', { class: 'data', 'data-testid': 'results-table' },
        h('caption', null, `${preview ? '预览' : state.sourceLabel}　条件：${conditionsText(spec, r.inputs)}`),
        h('thead', null, h('tr', null, ['量', '含义', '值（显示）', '单位', '未舍入的原值'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, spec.outputs.map((o) => h('tr', { class: o.primary !== false ? 'primary' : 'minor', 'data-output': o.name },
          h('th', { scope: 'row' }, preview ? o.name : h('button', { type: 'button', class: 'link', title: '看这个量的公式、假设和实际执行的表达式', onclick: () => scrollToId(`formula-${o.name}`) }, o.name)),
          h('td', null, o.label),
          h('td', { class: 'numcell' }, withUnit(r.outputs[o.name], '')),
          h('td', null, o.unit),
          h('td', { class: 'numcell raw' }, rawNum(r.outputs[o.name])),
        ))),
      ),
      h('p', { class: 'hint' }, '显示值最多保留 4 位小数，只影响界面；保存、比较和复验都用未舍入的原值。'),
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
    setResult(result, { sourceLabel } = {}) {
      state.result = result;
      state.stale = false;
      if (sourceLabel) state.sourceLabel = sourceLabel;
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
