// The page of a paper machine: several papers joined into one chain that answers a question none of
// them answers alone. The reader guesses, watches the numbers roll from paper to paper, turns the
// knobs, pulls a paper out to see what it carried, and opens the page behind every number.
import { h, clear } from './dom.js';
import * as store from '../store.js';
import { machineURL } from '../hosting.js';
import { findPaper, keepPaper, pageView } from './paper.js';
import { countTo, burst, shake, pop, reducedMotion } from './fx.js';
import { checkMachine, runMachine, partSpecsFrom, machineControls, sensitivity, lineOf, stepEvidence, checkMachineQuotes } from '../core/machine.js';

const COLORS = ['var(--cat-1)', 'var(--cat-2)', 'var(--cat-3)', 'var(--cat-4)', 'var(--cat-5)', 'var(--cat-6)'];
const SHORT = { 'euro cents': '¢', '€ct/kWh': '¢/kWh' };
export const shortUnit = (u = '') => (u.startsWith('%') ? '%' : SHORT[u] ?? u);

// Two decimals below ten, one below a hundred: enough to tell 0.15 from 3.18 without false precision.
export function machineNumber(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '?';
  if (Number.isInteger(v)) return String(v);
  const a = Math.abs(v);
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2);
}

export async function renderMachine(root, id, ctx) {
  root.classList.add('mx-root');
  const res = await fetch(machineURL(id), { cache: 'no-store' });
  if (!res.ok) {
    root.append(h('section', { class: 'card' }, h('h1', null, 'This machine is not here'),
      h('p', null, 'The server keeps paper machines in papers/machines. This one could not be found.'), h('a', { class: 'btn', href: '#/' }, 'Back to the library')));
    return;
  }
  const { machine, drafts } = await res.json();
  const { specs, problems } = partSpecsFrom(machine, drafts);
  const check = checkMachine(machine, specs);
  if (problems.length || !check.ok) {
    root.append(h('section', { class: 'card', 'data-testid': 'mx-invalid' }, h('h1', null, machine.title || 'A paper machine'),
      h('p', { class: 'alert bad' }, 'This machine does not pass its check, so it is not played.'),
      h('ul', null, [...problems, ...check.errors.map((e) => `${e.path}: ${e.message}`)].slice(0, 12).map((p) => h('li', null, p)))));
    return;
  }

  const parts = machine.parts.map((p, i) => ({ ...p, color: COLORS[i % COLORS.length] }));
  const partOf = (key) => parts.find((p) => p.key === key);
  const stepOf = (sid) => machine.steps.find((s) => s.id === sid);
  const unitOf = (s) => (s.kind === 'paper' ? specs[s.part]?.outputs.find((o) => o.name === s.output)?.unit ?? '' : s.unit ?? '');
  const controls = machineControls(machine, specs);
  const state = { values: {}, pulled: new Set(), revealed: new Set(), run: null, here: new Set() };
  const disposers = [];
  ctx.onDispose?.(() => { for (const fn of disposers.splice(0)) fn(); });

  for (const p of parts) if (await store.get('papers', p.sha256)) state.here.add(p.key);

  // ---------- the top: the question and the papers it joins ----------
  const checkEl = h('p', { class: 'mx-check', 'data-testid': 'mx-check' });
  const chips = parts.map((p) => {
    const pull = h('button', { type: 'button', class: 'mx-pull', 'data-testid': `mx-pull-${p.key}`, 'aria-pressed': 'false', onclick: () => togglePart(p.key) }, 'Pull out');
    const el = h('li', { class: 'mx-part', 'data-testid': `mx-part-${p.key}`, 'data-state': 'in', 'data-pdf': state.here.has(p.key) ? 'here' : 'missing', style: `--part:${p.color}` },
      h('span', { class: 'mx-part-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'mx-part-text' }, h('strong', null, p.cite), h('span', null, p.role)),
      pull);
    return { key: p.key, el, pull };
  });
  const top = h('header', { class: 'mx-top' },
    h('p', { class: 'mx-kicker' }, `Paper machine · ${parts.length} papers joined`),
    h('h1', null, machine.title),
    h('p', { class: 'mx-question' }, machine.question),
    h('p', { class: 'mx-intro' }, machine.intro),
    h('ul', { class: 'mx-parts', 'aria-label': 'The papers in this machine' }, chips.map((c) => c.el)),
    checkEl);

  // ---------- one act per answer ----------
  const shown = new Set();
  const acts = machine.answers.map((a, ai) => {
    const line = lineOf(machine, a.id);
    const knobs = line.controls.filter((n) => !shown.has(n));
    for (const n of knobs) shown.add(n);
    return buildAct(a, ai, line, knobs);
  });

  function buildAct(answer, ai, line, knobNames) {
    const depth = new Map();
    for (const sid of line.steps) {
      const s = stepOf(sid);
      const deps = s.kind === 'bridge' ? depsOf(s).filter((d) => line.steps.includes(d)) : [];
      depth.set(sid, deps.length ? 1 + Math.max(...deps.map((d) => depth.get(d))) : 0);
    }
    const cols = Math.max(...depth.values()) + 1;
    const stations = new Map(line.steps.map((sid) => [sid, station(stepOf(sid), line)]));
    stations.get(answer.step)?.el.classList.add('is-final');
    const colEls = Array.from({ length: cols }, (_, c) => h('div', { class: 'mx-col' }, line.steps.filter((sid) => depth.get(sid) === c).map((sid) => stations.get(sid).el)));
    const lineEl = h('div', { class: 'mx-line', 'data-testid': `mx-line-${answer.id}`, style: `--cols:${cols}`, 'data-flows': '0' }, colEls);
    const witnesses = line.witnesses.map((wid) => station(stepOf(wid), line));
    const edges = [];
    for (const sid of line.steps) {
      const s = stepOf(sid);
      if (s.kind === 'bridge') for (const d of depsOf(s)) if (stations.has(d)) edges.push({ from: d, to: sid });
    }
    const pipes = h('div', { class: 'mx-pipes', 'aria-hidden': 'true' });
    const bed = h('div', { class: 'mx-bed' }, pipes, lineEl, witnesses.length ? h('div', { class: 'mx-witnesses' }, witnesses.map((w) => w.el)) : null);

    const resultValue = h('span', { class: 'mx-result-value', 'data-testid': `mx-result-value-${answer.id}` }, '?');
    const verdict = h('p', { class: 'mx-verdict' });
    const feedback = h('p', { class: 'mx-feedback', 'data-testid': `mx-feedback-${answer.id}`, role: 'status', 'aria-live': 'polite' });
    const final = stepOf(answer.step);
    const result = h('div', { class: 'mx-result', 'data-testid': `mx-result-${answer.id}`, 'data-state': 'hidden' },
      h('p', { class: 'mx-result-label' }, final.label),
      h('p', { class: 'mx-result-big' }, resultValue, h('small', null, ' ' + shortUnit(unitOf(final)))),
      verdict, feedback);

    let guessed = null;
    const choices = answer.options.map((o, i) => h('button', { type: 'button', class: 'mx-choice', 'data-testid': `mx-guess-${answer.id}-${i}`, onclick: () => choose(i) },
      h('span', { class: 'mx-choice-key', 'aria-hidden': 'true' }, String.fromCharCode(65 + i)), h('span', null, o.label)));
    const skip = h('button', { type: 'button', class: 'mx-skip', 'data-testid': `mx-skip-${answer.id}`, onclick: () => choose(null) }, 'Just show me');
    const guessEl = h('div', { class: 'mx-guess' }, h('p', { class: 'mx-guess-q' }, 'Take a guess first.'), h('div', { class: 'mx-choices' }, choices), skip);

    const knobEls = knobNames.map((n) => knob(controls.find((c) => c.name === n)));
    const mattersEl = h('div', { class: 'mx-matters', 'data-testid': `mx-matters-${answer.id}` });
    const el = h('section', { class: 'mx-act', 'data-testid': `mx-answer-${answer.id}`, 'data-state': 'guessing', 'aria-labelledby': `mx-q-${answer.id}` },
      h('h2', { class: 'mx-act-q', id: `mx-q-${answer.id}` }, h('span', { class: 'mx-act-n' }, String(ai + 1)), answer.question),
      guessEl, bed, result,
      h('div', { class: 'mx-tune', hidden: true }, knobEls.length ? h('div', { class: 'mx-knobs' }, h('h3', null, 'Turn the knobs'), knobEls.map((k) => k.el)) : null, mattersEl));

    async function choose(i) {
      if (el.dataset.state !== 'guessing') return;
      guessed = i;
      el.dataset.state = 'revealing';
      choices.forEach((c, j) => { c.disabled = true; if (j === i) c.classList.add('picked'); });
      skip.hidden = true;
      await reveal();
      state.revealed.add(answer.id);
      el.dataset.state = 'revealed';
      el.querySelector('.mx-tune').hidden = false;
      const run = state.run.answers[answer.id];
      const truth = run.option;
      if (i !== null && truth) {
        const hit = answer.options[i] === truth;
        feedback.textContent = `You guessed "${answer.options[i].label}". The chain says: "${truth.label}".`;
        feedback.dataset.hit = String(hit);
        feedback.className = `mx-feedback ${hit ? 'hit' : 'miss'}`;
        if (hit) { pop(result); burst(result); } else shake(result);
      }
      refresh(new Set());
    }

    async function reveal() {
      const order = [...Array(cols).keys()];
      const pause = reducedMotion() ? 0 : 650;
      for (const c of order) {
        for (const sid of line.steps.filter((x) => depth.get(x) === c)) stations.get(sid).light();
        flow(edges.filter((e) => depth.get(e.from) === c));
        if (pause) await new Promise((r) => setTimeout(r, pause));
      }
      for (const w of witnesses) w.light();
      setResult(true);
    }

    function setResult(animate) {
      const r = state.run.answers[answer.id];
      if (!state.revealed.has(answer.id) && !animate) return;
      result.dataset.state = r.state;
      result.dataset.value = r.value === null ? '' : String(r.value);
      if (r.value === null) {
        resultValue.textContent = '?';
        delete resultValue.dataset.value;
        const who = r.missing.map((k) => partOf(k)?.cite).filter(Boolean).join(' and ');
        verdict.textContent = `Can't say without ${who || 'a missing step'}. Put it back, or find ${r.missing.map((k) => partOf(k)?.fills).filter(Boolean).join(', or ')}.`;
      } else {
        countTo(resultValue, r.value, { format: machineNumber });
        verdict.textContent = r.option ? r.option.label : '';
      }
    }

    function draw() { drawPipes(bed, pipes, stations, edges, witnesses, final.id); }

    function flow(list) {
      if (reducedMotion()) return;
      for (const e of list) {
        const path = pipes.querySelector(`[data-from="${e.from}"][data-to="${e.to}"]`);
        if (!path || path.dataset.state !== 'live') continue;
        for (let k = 0; k < 3; k++) {
          const m = h('i', { class: 'mx-marble', style: `offset-path: path('${path.dataset.d}')` });
          pipes.append(m);
          const anim = m.animate([{ offsetDistance: '0%', opacity: 0 }, { opacity: 1, offset: 0.12 }, { offsetDistance: '100%', opacity: 1 }], { duration: 900, delay: k * 140, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'both' });
          anim.onfinish = () => m.remove();
        }
        lineEl.dataset.flows = String(Number(lineEl.dataset.flows) + 1);
      }
    }

    // after a change: recount the numbers that moved and roll marbles from them
    function refresh(changedSteps) {
      for (const [sid, st] of stations) st.set(state.run.steps[sid]);
      for (const w of witnesses) w.set(state.run.steps[w.id]);
      if (state.revealed.has(answer.id)) {
        setResult(false);
        draw();
        flow(edges.filter((e) => changedSteps.has(e.from)));
        drawMatters();
      } else draw();
    }

    function drawMatters() {
      const rows = sensitivity(machine, specs, state.values, answer.id);
      const matters = rows.filter((r) => r.matters);
      const max = Math.max(1e-12, ...matters.map((r) => r.swing));
      const idle = rows.filter((r) => !r.matters);
      clear(mattersEl).append(h('h3', null, 'Which knob matters most?'),
        h('ul', { class: 'mx-bars' }, matters.map((r) => h('li', { class: `mx-bar kind-${r.kind}`, 'data-testid': `mx-matters-${answer.id}-${r.name}`, 'data-swing': String(r.swing) },
          h('span', { class: 'mx-bar-label' }, r.label),
          h('span', { class: 'mx-bar-track' }, h('i', { style: `--w:${(100 * r.swing) / max}%` })),
          h('span', { class: 'mx-bar-range' }, r.low === null ? '—' : `${machineNumber(r.low)} to ${machineNumber(r.high)} ${shortUnit(unitOf(final))}`)))),
        idle.length ? h('p', { class: 'mx-idle' }, `Does not move this answer: ${idle.map((r) => r.label.toLowerCase()).join(', ')}.`) : null);
    }

    return { answer, el, stations, witnesses, refresh, draw, line };
  }

  // A station on the line: one step, in the colour of the paper it comes from.
  function station(s, line) {
    const part = partOf(s.part ?? s.source?.part);
    const kind = s.kind;
    const value = h('span', { class: 'mx-st-value', 'data-testid': `mx-value-${s.id}` }, kind === 'witness' ? '' : '?');
    const note = h('p', { class: 'mx-st-note' });
    const tag = h('span', { class: 'mx-st-tag' });
    const src = h('button', { type: 'button', class: 'mx-st-src', 'data-testid': `mx-source-${s.id}` });
    const joins = kind === 'bridge' && line.parts.length > 1;
    const el = h('article', {
      class: `mx-st kind-${kind}`, 'data-testid': `mx-step-${s.id}`, 'data-state': 'hidden', 'data-part': s.part ?? '',
      style: part && kind !== 'bridge' ? `--part:${part.color}` : '',
    },
    h('header', { class: 'mx-st-top' }, tag),
    h('p', { class: 'mx-st-label' }, kind === 'witness' ? s.finding : s.label),
    kind === 'witness' ? h('p', { class: 'mx-st-reading' }, s.reading) : h('p', { class: 'mx-st-num' }, value, h('span', { class: 'mx-st-unit' }, shortUnit(unitOf(s)))),
    note, src);
    let lit = false;
    function set(st) {
      el.dataset.state = st.state;
      el.classList.toggle('lit', lit);
      const missingCites = (st.missing ?? []).map((k) => partOf(k)?.cite).filter(Boolean);
      if (st.state === 'gap') {
        tag.textContent = 'Pulled out';
        note.textContent = `${part?.cite} carried this. To fill it: ${part?.fills}.`;
        src.textContent = 'Put it back';
        src.onclick = () => togglePart(part.key);
      } else {
        tag.textContent = kind === 'bridge' ? (joins ? 'Assumption · joins two papers' : 'Assumption') : kind === 'witness' ? `Second opinion · ${part?.cite}` : part?.cite ?? '';
        note.textContent = st.state === 'unknown' ? `Unknown without ${missingCites.join(' and ')}.` : st.state === 'error' ? `No number: ${st.message ?? 'the formula gives none here'}.` : (s.note ?? (kind === 'bridge' ? 'What it assumes is one click away.' : ''));
        const ev = kind === 'bridge' && !s.source ? null : stepEvidence(machine, specs, s, st.inputs);
        src.textContent = kind === 'bridge' ? 'What it assumes' : ev ? `Page ${ev.page} ↗` : 'Source';
        src.onclick = () => openSource(s);
      }
      if (kind === 'witness') return;
      if (!lit || typeof st.value !== 'number') {
        value.textContent = st.state === 'gap' ? '—' : '?';
        delete value.dataset.value;
        delete el.dataset.value;
        return;
      }
      el.dataset.value = String(st.value);
      countTo(value, st.value, { format: machineNumber });
    }
    return {
      id: s.id, el, set,
      light() {
        lit = true;
        set(state.run.steps[s.id]);
        if (!reducedMotion()) el.animate?.([{ transform: 'scale(.94)', opacity: 0.6 }, { transform: 'scale(1.04)', opacity: 1 }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.3,1.4,.5,1)' });
      },
    };
  }

  // A knob: the named values of a paper's parameter, or a slider for an assumption.
  function knob(c) {
    const part = partOf(c.part);
    const valueText = h('span', { class: 'mx-knob-value', 'data-testid': `mx-knob-value-${c.name}` });
    let input;
    const set = (v) => { state.values[c.name] = v; showValue(); update(); };
    const showValue = () => {
      const v = state.values[c.name] ?? c.baseline;
      valueText.textContent = c.choices ? c.choices[v - c.min] ?? String(v) : `${machineNumber(v)} ${c.unit}`.trim();
      if (input?.tagName === 'SELECT') input.value = String(v);
      else if (input) input.value = String(v);
    };
    if (c.choices) {
      input = h('select', { class: 'mx-select', 'data-testid': `mx-knob-${c.name}`, 'aria-label': c.label, onchange: () => set(Number(input.value)) },
        c.values.map((v) => h('option', { value: String(v) }, c.choices[v - c.min] ?? String(v))));
    } else {
      input = h('input', { type: 'range', class: 'mx-range', min: String(c.min), max: String(c.max), step: String(c.step), 'data-testid': `mx-knob-${c.name}`, 'aria-label': c.label, oninput: () => set(Number(input.value)) });
    }
    const el = h('div', { class: `mx-knob kind-${c.kind}`, style: part ? `--part:${part.color}` : '' },
      h('p', { class: 'mx-knob-top' }, h('span', { class: 'mx-knob-tag' }, c.kind === 'assumption' ? 'Your assumption' : `From ${part?.cite}`), valueText),
      h('label', { class: 'mx-knob-label' }, c.label, input),
      c.kind === 'assumption' ? h('p', { class: 'mx-knob-note' }, c.note) : null);
    showValue();
    return { el };
  }

  // ---------- the rest of the page ----------
  const openEl = h('section', { class: 'mx-open', 'data-testid': 'mx-open' }, h('h2', null, 'Still open'),
    h('p', { class: 'hint' }, 'No paper in this machine answers these. Each one is a reason to add a paper.'),
    h('ul', null, (machine.open ?? []).map((o) => h('li', null, h('strong', null, o.question), ' ', h('span', null, `Would need: ${o.fills.charAt(0).toLowerCase()}${o.fills.slice(1)}`)))));

  const pdfInput = h('input', { type: 'file', accept: '.pdf,application/pdf', multiple: true, class: 'file', 'data-testid': 'mx-add-pdf' });
  const addStatus = h('p', { class: 'hint', role: 'status', 'data-testid': 'mx-add-status' });
  pdfInput.addEventListener('change', async () => {
    const files = [...pdfInput.files];
    pdfInput.value = '';
    let added = 0; let other = 0;
    for (const f of files) {
      try {
        const session = await keepPaper(f);
        await session.pdf.close();
        if (parts.some((p) => p.sha256 === session.sha256)) added += 1; else other += 1;
      } catch (e) { other += 1; }
    }
    addStatus.textContent = `${added} of the machine's papers added${other ? `; ${other} other file(s) kept in your library but not part of this machine` : ''}.`;
    for (const p of parts) if (await store.get('papers', p.sha256)) state.here.add(p.key);
    drawPapers();
    runQuoteCheck();
  });
  const papersList = h('ul', { class: 'mx-paper-list' });
  function drawPapers() {
    clear(papersList).append(...parts.map((p) => h('li', { style: `--part:${p.color}`, 'data-testid': `mx-paper-${p.key}`, 'data-pdf': state.here.has(p.key) ? 'here' : 'missing' },
      h('span', { class: 'mx-part-dot', 'aria-hidden': 'true' }),
      h('div', null, h('strong', null, p.cite), h('span', { class: 'mx-paper-title' }, p.title), h('span', { class: 'hint' }, p.place)),
      state.here.has(p.key) ? h('a', { class: 'link', href: `#/paper/${p.sha256}` }, 'Read it alone') : h('span', { class: 'mx-missing' }, 'PDF not on this computer'))));
    for (const c of chips) c.el.dataset.pdf = state.here.has(c.key) ? 'here' : 'missing';
  }
  drawPapers();
  const papersEl = h('section', { class: 'mx-papers' }, h('h2', null, 'The papers'), papersList,
    h('label', { class: 'btn' }, 'Add the PDFs from your computer', pdfInput),
    h('p', { class: 'hint' }, 'The numbers come from the living versions kept with this machine. The PDFs, read on this computer only, show the pages and let this page check every quote.'),
    addStatus);

  if (id === 'forecast-battery') {
    top.append(h('a', { class: 'btn', href: '#/trader' }, 'Play One-Minute Battery Trader'));
  }
  root.append(top, ...acts.map((a) => a.el), openEl, papersEl);

  // ---------- running ----------
  let last = null;
  function update() {
    state.run = runMachine(machine, specs, state.values, { pulled: [...state.pulled] });
    const changed = new Set(Object.keys(state.run.steps).filter((sid) => !last || last.steps[sid]?.value !== state.run.steps[sid].value || last.steps[sid]?.state !== state.run.steps[sid].state));
    last = state.run;
    root.dataset.pulled = [...state.pulled].join(',');
    for (const a of acts) a.refresh(changed);
  }

  function togglePart(key) {
    const chip = chips.find((c) => c.key === key);
    if (state.pulled.has(key)) state.pulled.delete(key); else state.pulled.add(key);
    const out = state.pulled.has(key);
    chip.el.dataset.state = out ? 'out' : 'in';
    chip.pull.textContent = out ? 'Put back' : 'Pull out';
    chip.pull.setAttribute('aria-pressed', String(out));
    update();
    for (const a of acts) for (const st of [...a.stations.values(), ...a.witnesses]) {
      if (stepOf(st.id)?.part !== key && stepOf(st.id)?.source?.part !== key) continue;
      if (out) shake(st.el); else pop(st.el);
    }
  }

  // ---------- the source behind a number ----------
  let drawer = null;
  async function openSource(s) {
    drawer?.close();
    const run = state.run.steps[s.id];
    const ev = s.kind === 'bridge' && !s.source ? null : stepEvidence(machine, specs, s, run?.inputs);
    const part = ev ? partOf(ev.part) : null;
    const body = h('div', { class: 'mx-drawer-body' });
    const closeBtn = h('button', { type: 'button', class: 'btn', 'data-testid': 'mx-drawer-close', onclick: () => close() }, 'Close');
    const panel = h('div', { class: 'mx-drawer-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': s.label },
      h('header', { class: 'mx-drawer-head' }, h('div', null, h('p', { class: 'mx-kicker' }, s.kind === 'bridge' ? 'An assumption' : part?.cite ?? ''), h('h2', null, s.kind === 'witness' ? s.label : s.label)), closeBtn),
      body);
    const el = h('div', { class: 'mx-drawer', 'data-testid': 'mx-drawer', onclick: (e) => { if (e.target === el) close(); } }, panel);
    if (s.kind === 'bridge') {
      body.append(h('p', { class: 'mx-assumes', 'data-testid': 'mx-assumes' }, s.assumption),
        h('p', { class: 'hint' }, `Formula: ${s.expr}`));
      if (ev) body.append(h('p', { class: 'hint' }, `What the papers say that bears on it: ${partOf(ev.part)?.cite}, page ${ev.page}.`));
    } else if (s.kind === 'paper') {
      const val = run?.value;
      body.append(h('p', null, typeof val === 'number' ? `${s.label} ${machineNumber(val)} ${shortUnit(unitOf(s))}.` : 'This step has no number right now.', ' ',
        h('span', { class: 'hint' }, `Computed by the living version of ${part?.cite}${ev?.locator ? `; ${ev.locator}` : ''}.`)));
    } else {
      body.append(h('p', null, s.finding), h('p', { class: 'mx-assumes' }, s.reading));
    }
    if ((s.also ?? []).length) {
      body.append(h('div', { class: 'mx-also' }, s.also.map((q) => h('blockquote', { class: 'mx-quote small' }, `"${q.quote}"`, h('cite', null, ` ${partOf(q.part ?? s.source?.part ?? s.part)?.cite}, page ${q.page}`)))));
    }
    let session = null;
    let view = null;
    if (ev && part) {
      if (ev.quote) body.append(h('blockquote', { class: 'mx-quote', 'data-testid': 'mx-drawer-quote' }, `"${ev.quote}"`, h('cite', null, ` ${part.cite}, page ${ev.page}`)));
      session = await findPaper(part.sha256).catch(() => null);
      if (session) {
        const w = Math.min(620, innerWidth - 48);
        view = pageView(session, ev.page, { quote: ev.quote, width: w, height: Math.round(Math.min(innerHeight * 0.55, w * 0.9)) });
        body.append(view.el, h('a', { class: 'link', href: `#/paper/${part.sha256}`, onclick: () => close() }, 'Read the whole paper'));
      } else {
        body.append(h('p', { class: 'alert stop', 'data-testid': 'mx-drawer-nopdf' }, `The PDF of ${part.cite} is not on this computer, so the page cannot be shown. Add it under "The papers" at the end of this page.`));
      }
    }
    document.body.append(el);
    closeBtn.focus();
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    function close() {
      document.removeEventListener('keydown', onKey);
      view?.destroy();
      session?.pdf.close();
      el.remove();
      drawer = null;
    }
    drawer = { close };
  }
  disposers.push(() => drawer?.close());

  // ---------- the check: every number recomputed, every quote looked up in the PDFs that are here ----------
  async function runQuoteCheck() {
    const promised = Object.keys(machine.expected ?? {}).length;
    checkEl.dataset.ok = 'true';
    checkEl.dataset.numbers = String(promised);
    const sessions = new Map();
    try {
      const r = await checkMachineQuotes(machine, async (key, n) => {
        if (!state.here.has(key)) return null;
        if (!sessions.has(key)) sessions.set(key, await findPaper(partOf(key).sha256));
        const s = sessions.get(key);
        return s ? s.pdf.text(n) : null;
      });
      checkEl.dataset.quotesFound = String(r.found);
      checkEl.dataset.quotesTotal = String(r.total);
      checkEl.dataset.quotesNoPdf = String(r.noPdf);
      const checked = r.total - r.noPdf;
      checkEl.textContent = `Checked here: ${promised} numbers recomputed from the papers' living versions · `
        + (checked ? `${r.found} of ${checked} quotes found on their pages` : 'quotes not checked yet: add the PDFs at the end of this page')
        + (checked && r.noPdf ? ` (${r.noPdf} more wait for their PDF)` : '') + (r.moved + r.missing ? ` · ${r.moved + r.missing} not where they should be` : '') + '.';
      if (r.moved + r.missing) checkEl.dataset.ok = 'false';
    } finally {
      for (const s of sessions.values()) await s?.pdf.close();
    }
  }

  // pipes are drawn from where the stations really are, so they follow any layout
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { for (const a of acts) a.draw(); }) : null;
  for (const a of acts) ro?.observe(a.el);
  disposers.push(() => ro?.disconnect());

  update();
  runQuoteCheck();
}

function depsOf(s) {
  const out = new Set();
  const re = /[\p{L}_][\p{L}\p{N}_]*/gu;
  for (const m of String(s.expr ?? '').matchAll(re)) out.add(m[0]);
  return [...out];
}

// Curved pipes between stations: left to right when the next station is beside, top to bottom when
// it is below (on a phone). Each path keeps its geometry in data-d for the marbles that roll along it.
function drawPipes(bed, pipes, stations, edges, witnesses, finalId) {
  for (const old of pipes.querySelectorAll('svg')) old.remove();
  const box = bed.getBoundingClientRect();
  if (!box.width) return;
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = document.createElementNS(NS, 'svg');
  svgEl.setAttribute('width', String(box.width));
  svgEl.setAttribute('height', String(box.height));
  svgEl.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  const rel = (el) => { const r = el.getBoundingClientRect(); return { l: r.left - box.left, r: r.right - box.left, t: r.top - box.top, b: r.bottom - box.top, cx: (r.left + r.right) / 2 - box.left, cy: (r.top + r.bottom) / 2 - box.top }; };
  const add = (d, attrs) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
    svgEl.append(p);
    return p;
  };
  for (const e of edges) {
    const a = rel(stations.get(e.from).el);
    const b = rel(stations.get(e.to).el);
    let d;
    // stations standing between the two ends (a pipe that skips a column) are passed underneath
    const between = [...stations.values()].map((s) => rel(s.el)).filter((r) => r.l > a.r + 2 && r.r < b.l - 2);
    if (b.l >= a.r - 4 && between.length) {
      const x1 = a.r; const y1 = a.cy; const x2 = b.l; const y2 = b.cy;
      const low = Math.min(box.height - 8, Math.max(...between.map((r) => r.b)) + 22);
      const xa = (a.r + Math.min(...between.map((r) => r.l))) / 2;
      const xb = (b.l + Math.max(...between.map((r) => r.r))) / 2;
      d = `M ${x1} ${y1} C ${xa} ${y1}, ${xa} ${low}, ${xa + 20} ${low} L ${xb - 20} ${low} C ${xb} ${low}, ${xb} ${y2}, ${x2} ${y2}`;
    } else if (b.l >= a.r - 4) {
      const x1 = a.r; const y1 = a.cy; const x2 = b.l; const y2 = b.cy; const k = Math.max(24, (x2 - x1) / 2);
      d = `M ${x1} ${y1} C ${x1 + k} ${y1}, ${x2 - k} ${y2}, ${x2} ${y2}`;
    } else {
      const below = [...stations.values()].map((s) => rel(s.el)).filter((r) => r.t > a.b + 2 && r.b < b.t - 2);
      if (below.length) {
        // on a phone: down the right-hand gutter, past the stations in between
        const xg = Math.min(box.width - 5, Math.max(a.r, b.r, ...below.map((r) => r.r)) + 9);
        d = `M ${a.r} ${a.cy} C ${xg} ${a.cy}, ${xg} ${a.cy}, ${xg} ${a.cy + 24} L ${xg} ${b.cy - 24} C ${xg} ${b.cy}, ${xg} ${b.cy}, ${b.r} ${b.cy}`;
      } else {
        const x1 = a.cx; const y1 = a.b; const x2 = b.cx; const y2 = b.t; const k = Math.max(18, (y2 - y1) / 2);
        d = `M ${x1} ${y1} C ${x1} ${y1 + k}, ${x2} ${y2 - k}, ${x2} ${y2}`;
      }
    }
    const from = stations.get(e.from).el.dataset.state;
    const live = from === 'paper' || from === 'assumption';
    add(d, { class: 'mx-pipe-bed' });
    const p = add(d, { class: `mx-pipe ${live ? 'live' : 'broken'}`, 'data-from': e.from, 'data-to': e.to, 'data-state': live ? 'live' : 'broken' });
    p.dataset.d = d;
  }
  const fin = stations.get(finalId);
  for (const w of witnesses) {
    if (!fin) break;
    const a = rel(w.el);
    const b = rel(fin.el);
    const d = `M ${a.cx} ${a.t} C ${a.cx} ${a.t - 30}, ${b.cx} ${b.b + 30}, ${b.cx} ${b.b}`;
    add(d, { class: `mx-pipe witness ${w.el.dataset.state === 'gap' ? 'broken' : ''}`, 'data-from': w.id, 'data-to': finalId, 'data-state': w.el.dataset.state === 'gap' ? 'broken' : 'witness' });
  }
  pipes.prepend(svgEl);
}
