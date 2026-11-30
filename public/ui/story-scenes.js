import { h, clear } from './dom.js';
import { evaluate, parse } from '../core/expr.js';
import { pageView } from './paper.js';

const num = (n) => Number(n.toPrecision(6)).toString();
const button = (label, fn, id) => h('button', { type: 'button', class: 'story-choice', 'data-testid': id, onclick: fn }, label);
const excerpt = (text) => h('blockquote', { class: 'story-excerpt', lang: '' }, text);
const hint = (text) => h('p', { class: 'story-hint' }, text);
const safeValue = (ast, inputs) => { try { return evaluate(ast, inputs); } catch { return null; } };

function passage(root, sc, session, signal) {
  const print = h('div', { class: 'story-print' });
  root.append(h('div', { class: 'story-passage' }, h('div', null,
    h('p', { class: 'story-kicker' }, sc.kind === 'opening' ? 'In the authors’ words' : 'From the paper'),
    excerpt(sc.quote)), h('figure', { class: 'story-proof' }, print, h('figcaption', null, 'Original page ' + sc.page))));
  let view;
  let last = 0;
  const observer = new ResizeObserver(() => {
    const w = print.clientWidth;
    if (signal.aborted || w < 1 || w === last) return;
    last = w;
    view?.destroy();
    view = pageView(session, sc.page, { quote: sc.quote, width: w, height: Math.round(Math.min(265, w * .72)) });
    clear(print).append(view.el);
  });
  observer.observe(print);
  signal.addEventListener('abort', () => { observer.disconnect(); view?.destroy(); }, { once: true });
}

function comparison(root, sc) {
  const answers = ['Lower', 'The same', 'Higher'];
  const correct = Math.sign(sc.second - sc.first) + 1;
  const result = h('div', { 'aria-live': 'polite' });
  const unit = (text) => text.replace('−', '-') + (sc.unit === '%' ? '' : ' ') + sc.unit;
  const first = unit(sc.firstText), second = unit(sc.secondText);
  const choices = h('div', { class: 'story-choices' });
  const plot = h('div', { class: 'story-change' });
  const size = Math.max(Math.abs(sc.first), Math.abs(sc.second), 1e-300);
  const a = sc.first / size, b = sc.second / size, lo = Math.min(0, a, b), hi = Math.max(0, a, b);
  const position = (v) => (hi === lo ? 50 : 5 + 90 * (v - lo) / (hi - lo)) + '%';
  const reveal = (i) => {
    choices.querySelectorAll('button').forEach((b, j) => { b.setAttribute('aria-pressed', String(i === j)); });
    const track = h('div', { class: 'story-travel', 'aria-hidden': 'true',
      style: '--from:' + position(a) + ';--to:' + position(b) + ';--zero:' + position(0) },
      h('i', { class: 'travel-zero' }), h('i', { class: 'travel-start' }), h('i', { class: 'travel-end' }),
      h('i', { class: 'travel-dot', 'data-testid': 'story-travel-dot' }));
    clear(plot).append(track, h('div', { class: 'story-endpoints' },
      h('span', null, 'First ', h('strong', null, first)), h('span', { 'aria-hidden': 'true' }, '→'), h('span', null, 'Second ', h('strong', null, second))));
    clear(result).append(h('strong', { 'data-testid': 'story-feedback' }, (i === correct ? 'You called it. ' : '') + 'The second value is ' + answers[correct].toLowerCase() + '.'),
      excerpt(sc.quote));
  };
  answers.forEach((a, i) => choices.append(button(a, () => reveal(i), 'story-guess-' + i)));
  const direction = /\b(?:increas\w*|decreas\w*|ris(?:e[sd]?|ing|en)|rose|fall(?:s|en|ing)?|fell|declin\w*|drop\w*|grew|grow\w*|doubl\w*|halv\w*|higher|lower|unchanged|constant)\b|增加|上升|降低|减少|下降|持平/iu;
  const clue = sc.prefix.split(direction, 1)[0].replace(/\bfrom\s*$/i, '').trim();
  root.append(h('p', { class: 'story-kicker' }, 'Make a prediction'), h('h2', null, 'The first value is ' + first + '. What comes next?'),
    clue.length > 10 ? hint(clue + '…') : null, choices, plot, result);
}

function tableScene(root, sc) {
  const value = h('output', { class: 'story-number', 'data-testid': 'story-observation' });
  const conditions = h('div', { class: 'story-conditions' });
  const bars = h('div', { class: 'story-observations', 'aria-hidden': 'true' });
  const scale = Math.max(1e-12, ...sc.values.map(Math.abs));
  const hasNegative = sc.values.some((v) => v < 0);
  for (const v of sc.values) {
    const size = Math.max(1, Math.abs(v) / scale * (hasNegative ? 48 : 96)) + '%';
    bars.append(h('span', null, h('i', { style: 'height:' + size + ';' + (v < 0 ? 'top:50%' : 'bottom:' + (hasNegative ? '50%' : '0')) })));
  }
  const input = h('input', { type: 'range', min: 0, max: sc.rows.length - 1, step: 1, value: 0, 'aria-label': 'Reported row', 'data-testid': 'story-row', oninput: update });
  function update() {
    const k = Number(input.value);
    input.setAttribute('aria-valuetext', 'Row ' + (k + 1) + ' of ' + sc.rows.length);
    value.textContent = sc.rows[k].at(-1);
    clear(conditions).append(...sc.columns.slice(0, -1).map((name, j) => h('span', null, name + ' ', h('b', null, sc.rows[k][j]))));
    [...bars.children].forEach((b, i) => b.classList.toggle('active', i === k));
  }
  root.append(h('p', { class: 'story-kicker' }, sc.quote), h('h2', null, sc.columns.at(-1)), value, conditions, bars,
    h('label', { class: 'story-slider' }, 'Choose a reported row', input));
  update();
}

function equation(root, sc, signal, edit) {
  const ast = parse(sc.expr), inputs = { ...sc.initial };
  let active = sc.variables[0], frame = 0;
  const sliders = new Map();
  const output = h('output', { class: 'story-number', 'data-testid': 'story-output' });
  const equationLine = h('p', { class: 'story-formula' }, sc.quote);
  const graph = h('canvas', { class: 'story-graph', role: 'img', 'aria-label': 'Output along the selected input range' });
  const replay = button('Animate input', animate, 'story-animate');
  const fields = h('div', { class: 'story-inputs' });
  const printed = h('p', { class: 'story-hint', 'data-testid': 'story-printed' });
  for (const name of sc.variables) {
    const { min, max, values } = sc.controls[name];
    const label = h('output', null, num(inputs[name]));
    const title = sc.labels?.[name] ?? name;
    const input = h('input', { type: 'range', min: values ? 0 : min, max: values ? values.length - 1 : max, step: values ? 1 : .05, 'aria-label': title, 'data-testid': 'story-input-' + name,
      oninput: () => { stop(); active = name; inputs[name] = values ? values[Number(input.value)] : Number(input.value); update(); } });
    sliders.set(name, { label, input });
    fields.append(h('label', { class: 'story-slider' }, h('span', null, title, label), input));
  }
  function update() {
    const val = safeValue(ast, inputs);
    output.textContent = val === null ? 'Undefined' : num(val);
    output.dataset.value = val === null ? '' : String(val);
    for (const [key, item] of sliders) {
      item.label.textContent = num(inputs[key]);
      item.input.value = sc.controls[key].values?.indexOf(inputs[key]) ?? inputs[key];
      item.input.setAttribute('aria-valuetext', num(inputs[key]));
    }
    const row = sc.observations?.find((r) => sc.variables.every((v) => r.inputs[v] === inputs[v]));
    printed.textContent = row ? 'Printed on page ' + row.page + ' · ' + sc.output + ' = ' + row.expectedText : '';
    const w = Math.max(200, Math.round(graph.clientWidth || 450)), height = 145, d = Math.min(2, devicePixelRatio || 1);
    if (graph.width !== Math.round(w * d) || graph.height !== Math.round(height * d)) { graph.width = Math.round(w * d); graph.height = Math.round(height * d); }
    const g = graph.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, height);
    const range = sc.controls[active];
    const inputAt = (fraction) => range.min + (range.max - range.min) * fraction;
    const values = Array.from({ length: 73 }, (_, i) => safeValue(ast, { ...inputs, [active]: inputAt(i / 72) }));
    const finite = values.filter((v) => v !== null);
    if (val !== null) finite.push(val);
    if (!finite.length) return;
    const lo = Math.min(...finite), hi = Math.max(...finite);
    const y = (v) => hi === lo ? 68 : 114 - (v - lo) / (hi - lo) * 102;
    const x = (v) => 12 + (w - 24) * (v - range.min) / (range.max - range.min);
    g.strokeStyle = '#c9d6ca'; g.lineWidth = 1;
    for (const level of [12, 62, 114]) { g.beginPath(); g.moveTo(12, level); g.lineTo(w - 12, level); g.stroke(); }
    g.beginPath(); g.strokeStyle = '#146449'; g.lineWidth = 3;
    let started = false;
    values.forEach((v, i) => {
      if (v === null) { started = false; return; }
      const pos = x(inputAt(i / 72));
      if (started) g.lineTo(pos, y(v)); else g.moveTo(pos, y(v));
      started = true;
    });
    g.stroke();
    if (val !== null) {
      g.beginPath(); g.arc(x(inputs[active]), y(val), 6.5, 0, Math.PI * 2); g.fillStyle = '#ed9950'; g.fill(); g.stroke();
    }
    g.font = '12px system-ui'; g.fillStyle = '#304e43';
    g.fillText(num(range.min), 8, 139); g.fillText(active, w / 2, 139);
    g.textAlign = 'right'; g.fillText(num(range.max), w - 8, 139); g.textAlign = 'left';
    g.fillText(num(hi), 12, 11); g.fillText(num(lo), 12, 112);
  }
  function stop() {
    cancelAnimationFrame(frame); frame = 0;
    replay.textContent = 'Animate input'; replay.setAttribute('aria-pressed', 'false');
  }
  function animate() {
    if (frame) { stop(); return; }
    replay.textContent = 'Stop animation'; replay.setAttribute('aria-pressed', 'true');
    const start = performance.now();
    const advance = (now) => {
      if (signal.aborted) return;
      const t = Math.min(1, (now - start) / 4800);
      const range = sc.controls[active];
      inputs[active] = range.values ? range.values[Math.round(t * (range.values.length - 1))] : Math.round((range.min + (range.max - range.min) * t) * 20) / 20;
      update();
      if (t < 1) frame = requestAnimationFrame(advance); else stop();
    };
    frame = requestAnimationFrame(advance);
  }
  root.append(h('div', { class: 'story-lab' }, h('div', null, h('p', { class: 'story-kicker' }, 'Equation from page ' + sc.page),
    equationLine, h('p', { class: 'story-output-label' }, sc.labels?.[sc.output] ?? sc.output), output, printed, fields, replay),
    h('div', { class: 'story-plot' }, graph)), hint(sc.observations ? 'Input values come from the reported table. The curve evaluates the printed equation between them.' : 'Slide an input to recompute the printed expression. The exploration ranges are illustrative.'),
    h('button', { type: 'button', class: 'link', 'data-testid': 'story-model-draft', onclick: edit }, 'Edit this experiment in the studio →'));
  const observer = new ResizeObserver(update); observer.observe(graph);
  root.addEventListener('story-pause', stop, { signal });
  signal.addEventListener('abort', () => { stop(); observer.disconnect(); }, { once: true });
  update();
}

function sequence(root, sc, source, signal) {
  let step = 0, timer = 0, playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rail = h('div', { class: 'method-rail', role: 'group', 'aria-label': 'Method steps' });
  const text = h('blockquote', { class: 'story-excerpt', 'data-testid': 'method-passage' });
  const play = button('', () => { playing = !playing; if (playing && step === sc.steps.length - 1) step = 0; draw(); }, 'method-play');
  sc.steps.forEach((s, i) => rail.append(button(String(i + 1), () => { playing = false; step = i; draw(); }, 'method-step-' + i)));
  function draw() {
    clearTimeout(timer);
    const p = sc.steps[step];
    source(p.page, p.quote); text.textContent = p.quote;
    [...rail.children].forEach((b, i) => { b.setAttribute('aria-label', 'Step ' + (i + 1)); b.setAttribute('aria-pressed', String(i === step)); });
    rail.style.setProperty('--progress', 100 * step / (sc.steps.length - 1) + '%');
    play.textContent = playing ? 'Pause the method' : 'Play the method';
    if (playing) timer = setTimeout(() => { if (step < sc.steps.length - 1) step++; else playing = false; draw(); }, Math.max(3000, p.quote.length * 65));
  }
  root.append(h('p', { class: 'story-kicker' }, 'The authors’ sequence'), h('h2', null, 'Watch the method unfold'), rail, text, play);
  root.addEventListener('story-pause', () => { playing = false; draw(); }, { signal });
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  draw();
}

function recall(root, sc) {
  const at = sc.quote.indexOf(sc.answer);
  const gap = h('mark', { class: 'story-gap' }, '…');
  const feedback = h('p', { 'aria-live': 'polite', 'data-testid': 'story-feedback' });
  const choices = h('div', { class: 'story-choices' });
  sc.choices.forEach((word, i) => choices.append(button(word, () => {
    const hit = word === sc.answer;
    choices.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    gap.textContent = hit ? sc.answer : '…';
    feedback.textContent = hit ? 'Exactly. That is the word on page ' + sc.page + '.' : 'Try another word, or check the original page.';
    root.dataset.correct = String(hit);
  }, 'story-answer-' + i)));
  root.append(h('p', { class: 'story-kicker' }, 'Recall the finding'), h('h2', null, 'Which word completes the passage?'),
    h('blockquote', { class: 'story-excerpt' }, sc.quote.slice(0, at), gap, sc.quote.slice(at + sc.answer.length)), choices, feedback);
}

function explore(root, sc, story, source) {
  const select = h('select', { 'aria-label': 'Term to explore', 'data-testid': 'story-term', onchange: () => { index = current().counts.findIndex(Boolean); draw(); } },
    sc.terms.map((t, i) => h('option', { value: i }, t.word)));
  const current = () => sc.terms[Number(select.value)];
  let index = current().counts.findIndex(Boolean);
  const bars = h('div', { class: 'story-heat' });
  const quote = h('blockquote', { class: 'story-excerpt small' });
  const count = h('p', { class: 'story-count', 'data-testid': 'story-count' });
  const slider = h('input', { type: 'range', min: 0, max: story.sampled.length - 1, step: 1, 'aria-label': 'Sampled page', 'data-testid': 'story-term-page', oninput: () => { index = Number(slider.value); draw(); } });
  function draw() {
    const term = current(), page = story.sampled[index], hits = term.counts[index];
    const scale = Math.max(...term.counts, 1);
    const snippet = term.examples[page] || '';
    count.textContent = 'Page ' + page + ' · ' + hits + (hits === 1 ? ' mention' : ' mentions') + ' in selected passages';
    slider.value = index; slider.setAttribute('aria-valuetext', 'Page ' + page);
    clear(bars).append(...term.counts.map((v, i) => h('span', { class: i === index ? 'active' : '', style: 'height:' + (8 + 90 * v / scale) + '%' })));
    quote.textContent = snippet || 'This term does not appear in the selected passages on this page.';
    source(page, snippet);
  }
  root.append(h('p', { class: 'story-kicker' }, 'Explore the text'), h('h2', null, 'Follow an idea through the paper'),
    h('label', { class: 'story-term-label' }, 'Trace ', select), bars, h('label', { class: 'story-slider' }, 'Scrub through the pages', slider), count, quote);
  draw();
}

function lens(root, session, signal, source) {
  let generation = 0, task;
  const canvas = h('canvas');
  const windowEl = h('div', { class: 'story-lens', 'data-testid': 'story-lens' }, canvas);
  const label = h('p', { class: 'story-count' });
  const zoom = h('input', { type: 'range', min: 1, max: 4, step: .1, value: 1.4, 'data-testid': 'lens-zoom', 'aria-label': 'Magnification', oninput: () => { stop(); position(); } });
  const page = h('input', { type: 'range', min: 1, max: session.pages, value: 1, step: 1, 'aria-label': 'PDF page', 'data-testid': 'lens-page', oninput: () => { stop(); render(); } });
  let x = 50, y = 50, timer = 0;
  const play = button('Scan the page', () => {
    if (timer) { stop(); return; }
    x = 50; y = 0; zoom.value = Math.max(Number(zoom.value), 1.8); position();
    play.textContent = 'Pause scan'; play.setAttribute('aria-pressed', 'true');
    timer = setInterval(() => {
      y += 50; position();
      if (y >= 100) stop();
    }, 1600);
  }, 'lens-play');
  function stop() {
    clearInterval(timer); timer = 0;
    play.textContent = 'Scan the page'; play.setAttribute('aria-pressed', 'false');
  }
  function position() {
    canvas.style.transformOrigin = x + '% ' + y + '%';
    canvas.style.transform = 'scale(' + zoom.value + ')';
    label.textContent = 'Page ' + page.value + ' of ' + session.pages + ' · ' + Number(zoom.value).toFixed(1) + '×';
  }
  windowEl.addEventListener('pointerdown', (e) => {
    stop();
    const b = windowEl.getBoundingClientRect();
    x = 100 * (e.clientX - b.left) / b.width; y = 100 * (e.clientY - b.top) / b.height;
    position();
  });
  const positions = h('div', { class: 'story-choices' }, ['Top', 'Middle', 'Bottom'].map((name, i) =>
    button(name, () => { stop(); x = 50; y = i * 50; position(); })));
  async function render() {
    const mine = ++generation, n = Number(page.value);
    task?.cancel(); delete canvas.dataset.rendered;
    source(n, ''); position();
    // A fresh canvas lets rapid scrubbing cancel one render while another starts.
    const target = h('canvas');
    try {
      const next = await session.pdf.render(n, target, Math.min(1100, Math.max(650, windowEl.clientWidth || 700)));
      if (signal.aborted || mine !== generation) { next.cancel(); return; }
      task = next; await task.done;
      if (signal.aborted || mine !== generation) return;
      canvas.width = target.width; canvas.height = target.height;
      canvas.getContext('2d').drawImage(target, 0, 0);
      canvas.dataset.rendered = 'true';
    } catch (e) { if (!signal.aborted && mine === generation) label.textContent = 'Could not draw this page. ' + e.message; }
  }
  root.append(h('h2', null, 'Look closer at the original'), hint('Tap a detail to center the lens, then adjust its magnification.'), windowEl,
    h('div', { class: 'story-choices' }, play, label), h('div', { class: 'story-inputs' }, h('label', { class: 'story-slider' }, 'Magnification', zoom),
      session.pages > 1 ? h('label', { class: 'story-slider' }, 'Turn the page', page) : null), positions);
  stop();
  root.addEventListener('story-pause', stop, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }, { signal });
  signal.addEventListener('abort', () => { stop(); task?.cancel(); }, { once: true });
  render();
}

export function mountScene(root, sc, story, session, signal, source, edit) {
  root.dataset.kind = sc.kind;
  delete root.dataset.correct;
  if (sc.kind === 'equation') equation(root, sc, signal, edit);
  else if (sc.kind === 'sequence') sequence(root, sc, source, signal);
  else if (sc.kind === 'comparison') comparison(root, sc);
  else if (sc.kind === 'table') tableScene(root, sc);
  else if (sc.kind === 'recall') recall(root, sc);
  else if (sc.kind === 'explore') explore(root, sc, story, source);
  else if (sc.kind === 'image') lens(root, session, signal, source);
  else passage(root, sc, session, signal);
}
