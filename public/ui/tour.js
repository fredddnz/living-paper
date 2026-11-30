// The guided tour: a narrated show that plays like a video and can be interrupted at any second.
// Nothing here is pre-recorded. Every number and every picture is computed on this machine while the
// tour plays, by the same interpreter the reader uses afterwards, and the viewer can take the controls
// with the conditions of the moment they stopped at.
import { h, clear, badge } from './dom.js';
import {
  execute, baselineInputs, evalPredicate, judgeClaim, conditionsText, outputsText, fmtNum, isRounded, rawNum, labelOf,
  QUANTIFIERS, PROVENANCE,
} from '../core/model.js';
import { sceneMs, sceneWaits, narrationMs, tourLengthText, inputsBefore, sweepValue, pageLabel, SCENE_KINDS } from '../core/tour.js';
import { visualById, defaultVisual } from '../core/visuals.js';
import { renderNetwork, canRenderNetwork } from './network.js';
import { renderChart } from './chart.js';
import { pageView } from './paper.js';
import { mountVisual } from './visuals.js';
import { burst, shake, pop, countTo, reducedMotion } from './fx.js';

const SPEEDS = [1, 1.5, 2, 4];
const BUILT_IN_VIEWS = new Set(['network', 'chart', 'tiles']);
const shown = (v) => `${isRounded(v) ? '≈ ' : ''}${fmtNum(v)}`;

export function createTour({ spec, getPaper, onHandoff, onChoosePaper, byline = '' }) {
  const scenes = spec.tour.scenes;
  const baseline = baselineInputs(spec);
  const readingOnly = !onHandoff;
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const localVoice = () => canSpeak && window.speechSynthesis.getVoices().filter((v) => v.localService).sort((a, b) => Number(b.lang.startsWith('en')) - Number(a.lang.startsWith('en')))[0];
  const state = {
    index: -1, playing: false, ended: false, speed: 1, voice: !!localVoice(), elapsed: 0, last: 0, raf: 0,
    inputs: { ...baseline }, shown: null, speaking: false, guess: null, view: null, block: null, extra: [], words: [], spokenTo: -1, right: 0, asked: 0,
  };

  const stage = h('div', { class: 'tour-stage', 'data-testid': 'tour-stage' });
  const caption = h('p', { class: 'tour-caption', 'data-testid': 'tour-caption', 'aria-live': 'polite' });
  const dots = h('div', { class: 'tour-dots', role: 'group', 'aria-label': 'Scenes' },
    scenes.map((sc, k) => h('button', {
      type: 'button', class: 'tour-dot', 'data-testid': 'tour-dot-' + k,
      'aria-label': 'Scene ' + (k + 1) + ', ' + labelOf(SCENE_KINDS, sc.kind),
      title: `${k + 1}. ${labelOf(SCENE_KINDS, sc.kind)}`, onclick: () => show(k),
    }, h('i', { class: 'tour-dot-fill' }))));
  const counter = h('span', { class: 'tour-counter', 'data-testid': 'tour-counter' });
  const playBtn = h('button', { type: 'button', class: 'tour-btn tour-play', 'data-testid': 'tour-play', onclick: () => togglePlay() }, 'Play');
  const prevBtn = h('button', { type: 'button', class: 'tour-btn', 'data-testid': 'tour-prev', 'aria-label': 'Back', onclick: () => step(-1) }, 'Back');
  const nextBtn = h('button', { type: 'button', class: 'tour-btn', 'data-testid': 'tour-next', 'aria-label': 'Next', onclick: () => step(1) }, 'Next');
  const speedSel = h('select', { class: 'tour-select', 'data-testid': 'tour-speed', 'aria-label': 'Playback speed', value: '1', onchange: () => { state.speed = Number(speedSel.value) || 1; } },
    SPEEDS.map((s) => h('option', { value: String(s) }, `${s}×`)));
  const voiceBox = h('input', { type: 'checkbox', checked: state.voice, disabled: !localVoice(), 'data-testid': 'tour-voice', onchange: () => { state.voice = voiceBox.checked; if (!state.voice) hush(); else if (state.playing) speak(scene().narration); } });
  const voiceLabel = h('label', { class: 'tour-toggle' }, voiceBox, ' Voice');
  function updateVoices() {
    voiceBox.disabled = !localVoice();
    if (voiceBox.disabled) { state.voice = false; voiceBox.checked = false; }
    voiceLabel.title = voiceBox.disabled ? 'Captions only. No local speech voice is available in this browser.' : 'Read aloud with a voice installed on this computer.';
  }
  updateVoices();
  if (canSpeak) window.speechSynthesis.addEventListener('voiceschanged', updateVoices);
  const fullBtn = h('button', {
    type: 'button', class: 'tour-btn tour-icon', 'data-testid': 'tour-fullscreen', title: 'Full screen (F)', 'aria-label': 'Full screen',
    hidden: typeof document === 'undefined' || !document.fullscreenEnabled, onclick: () => toggleFullscreen(),
  }, '⛶');
  const takeBtn = h('button', { type: 'button', class: 'tour-btn tour-take', 'data-testid': 'tour-take', onclick: () => handoff() }, 'Take the controls');
  const controls = h('div', { class: 'tour-controls' },
    h('div', { class: 'tour-transport' }, prevBtn, playBtn, nextBtn, counter),
    h('div', { class: 'tour-options' }, h('label', { class: 'tour-toggle' }, 'Speed ', speedSel), voiceLabel, fullBtn, readingOnly ? null : takeBtn));
  const el = h('section', { class: 'card tour', id: 'tour', 'data-testid': 'tour', 'data-state': 'poster', 'data-scene': '-1' },
    h('p', { class: 'tour-eyebrow' }, `${readingOnly ? 'Selected PDF pages' : 'Guided tour'} · ${scenes.length} scenes · ${tourLengthText(spec.tour)}`),
    stage, caption, dots, controls);

  // ---------- speech and captions ----------

  function hush() {
    if (state.speaking && canSpeak) { try { window.speechSynthesis.cancel(); } catch { /* already stopped */ } }
    state.speaking = false;
    state.utterance = null;
  }
  function speak(text) {
    hush();
    const voice = state.voice && localVoice();
    if (!voice || !text) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = Math.min(2, Math.max(0.8, state.speed));
      state.utterance = u;
      u.onend = u.onerror = () => { if (state.utterance === u) state.speaking = false; };
      // the caption follows the voice when the browser reports where it is
      u.onboundary = (e) => { if (state.utterance === u && e.name === 'word') state.spokenTo = e.charIndex; };
      state.spokenTo = -1;
      state.speaking = true;
      window.speechSynthesis.resume();
      window.speechSynthesis.speak(u);
    } catch { state.speaking = false; }
  }
  // The whole narration is in the caption from the first frame; the words light up as it is spoken.
  function setCaption(text) {
    const words = String(text ?? '').split(/(\s+)/).filter(Boolean);
    let at = 0;
    state.words = [];
    clear(caption);
    for (const w of words) {
      if (/^\s+$/.test(w)) { caption.append(w); at += w.length; continue; }
      const span = h('span', { class: 'tw' }, w);
      span.dataset.at = String(at);
      at += w.length;
      caption.append(span);
      state.words.push(span);
    }
  }
  function revealWords(fraction) {
    const all = !state.playing || reducedMotion();
    const byVoice = state.speaking && state.spokenTo >= 0;
    state.words.forEach((w, i) => {
      const on = all || (byVoice ? Number(w.dataset.at) <= state.spokenTo : i < Math.ceil(state.words.length * fraction));
      w.classList.toggle('on', on);
    });
  }

  // ---------- what a scene shows ----------

  const scene = () => scenes[state.index];
  const nextSweepParam = () => scenes.slice(Math.max(0, state.index)).find((s) => s.kind === 'sweep')?.param ?? spec.parameters[0]?.name;

  function tilesBox() {
    const box = h('div', { class: 'tour-numbers tiles' });
    const items = new Map();
    for (const o of spec.outputs.filter((x) => x.primary !== false)) {
      const value = h('span', { class: 'tile-value-n' });
      const tile = h('div', { class: 'tile', 'data-testid': `tour-out-${o.name}` },
        h('span', { class: 'tile-label' }, o.label),
        h('span', { class: 'tile-value' }, value, h('small', null, o.unit ? ` ${o.unit}` : '')));
      items.set(o.name, { tile, value });
      box.append(tile);
    }
    return {
      el: box,
      set(result, { quick = false } = {}) {
        for (const [name, { tile, value }] of items) {
          const v = result?.outputs?.[name];
          tile.dataset.raw = rawNum(v);
          if (typeof v !== 'number') { value.textContent = '—'; delete value.dataset.value; continue; }
          countTo(value, v, { ms: quick ? 0 : 650, format: shown });
        }
      },
    };
  }

  // The result of one set of conditions: a picture (or the network, or the curve), the conditions and
  // the main numbers. update() is called again and again during a sweep without rebuilding anything.
  function resultView(view, param) {
    const visual = !BUILT_IN_VIEWS.has(view) ? (visualById(spec, view) ?? (view === 'auto' || !view ? defaultVisual(spec) : null)) : null;
    const network = spec.view === 'braess-network';
    const mode = visual ? 'visual' : view === 'tiles' ? 'tiles' : view === 'chart' ? 'chart' : network ? 'network' : 'chart';
    const conditions = h('p', { class: 'tour-conditions', 'data-testid': 'tour-conditions' });
    const pictureBox = h('div', { class: 'tour-picture' });
    const sideBox = h('div', { class: 'tour-side' });
    const warning = h('p', { class: 'alert stop', hidden: true });
    const numbers = tilesBox();
    const withCurve = mode === 'visual' && param && view === 'auto' && (stage.clientWidth || 900) > 760 && spec.outputs.length > 0;
    const row = h('div', { class: `tour-visual-row${withCurve ? ' two' : ''}` }, pictureBox, withCurve ? sideBox : null);
    const wrap = h('div', { class: `tour-result mode-${mode}` }, conditions, mode === 'tiles' ? null : row, numbers.el, warning);
    const picture = visual ? mountVisual(pictureBox, spec, visual.id) : null;
    return {
      el: wrap,
      update(inputs, { quick = false } = {}) {
        const result = execute(spec, inputs, { trace: false });
        conditions.replaceChildren('Conditions: ', h('strong', null, conditionsText(spec, inputs)));
        warning.hidden = result.status === 'ok';
        if (result.status !== 'ok') warning.textContent = result.domainErrors[0]?.message ?? result.error?.message ?? 'No result at these conditions.';
        if (picture) picture.update(result, { animate: true });
        else if (mode === 'network' && result.status === 'ok' && canRenderNetwork(result)) clear(pictureBox).append(renderNetwork(spec, result, { reveal: true }));
        else if (mode === 'chart' && result.status === 'ok') clear(pictureBox).append(renderChart(spec, inputs, param ?? nextSweepParam()));
        if (withCurve && result.status === 'ok') clear(sideBox).append(renderChart(spec, inputs, param));
        numbers.set(result.status === 'ok' ? result : null, { quick });
        return result;
      },
      destroy() { picture?.destroy(); },
    };
  }

  function claimBlock(claim) {
    const result = execute(spec, state.inputs, { trace: false });
    const v = judgeClaim(spec, claim, result);
    const numbers = tilesBox();
    numbers.set(result.status === 'ok' ? result : null);
    const stamp = h('div', { class: `tour-stamp tone-${v.tone}`, 'aria-hidden': 'true' }, v.label);
    return h('div', { class: 'tour-claim' },
      h('article', { class: `judgment tone-${v.tone}`, 'data-testid': 'tour-claim', 'data-code': v.code },
        h('header', { class: 'row wrap' }, badge(claim.id), badge(labelOf(QUANTIFIERS, claim.quantifier), 'q'), badge(labelOf(PROVENANCE, claim.provenance)), claim.author ? h('span', { class: 'hint' }, claim.author) : null),
        h('p', { class: 'claim-text' }, claim.text),
        claim.quote ? h('p', { class: 'tour-claim-quote' }, 'In the paper: ', h('q', null, claim.quote), claim.locator ? h('span', { class: 'hint' }, ` ${claim.locator}`) : null) : null,
        h('p', { class: 'verdict' }, h('strong', null, v.label), ' — ', v.text),
        stamp),
      h('p', { class: 'tour-conditions' }, 'Conditions: ', h('strong', null, conditionsText(spec, state.inputs))),
      result.status === 'ok' ? numbers.el : null);
  }

  function pageBlock(sc) {
    const session = getPaper?.();
    const src = spec.sources.find((s) => s.id === spec.paper?.sourceId);
    if (!session || session.sha256 !== spec.paper?.sha256) {
      return h('div', { class: 'tour-page-fallback', 'data-testid': 'tour-page-fallback' },
        h('p', { class: 'tour-kicker' }, `From the paper · ${pageLabel(spec.paper, sc.page)}`),
        sc.quote ? h('blockquote', { class: 'tour-quote' }, sc.quote) : h('p', null, 'This scene shows a page of the paper.'),
        h('p', { class: 'hint' }, session ? 'This PDF differs from the cited edition. Choose the matching file to see the source page.' : 'Choose your copy of the PDF to see this passage on the page.', src ? ' ' + src.title : ''),
        onChoosePaper ? h('button', { type: 'button', class: 'tour-btn', onclick: () => { pause(); onChoosePaper(); } }, 'Choose the PDF') : null);
    }
    const style = getComputedStyle(stage);
    const width = Math.min(980, (stage.clientWidth || 900) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    state.view = pageView(session, sc.page, { quote: sc.quote, width, height: Math.round(Math.min(width * 0.56, 520)) });
    const note = h('p', { class: 'tour-page-note' }, pageLabel(spec.paper, sc.page));
    const view = state.view;
    view.ready.then(({ found }) => {
      if (state.view !== view || !sc.quote) return;
      note.append(found ? ' · highlighted passage' : ' · no matching passage found on this page');
    });
    return h('div', { class: 'tour-page' }, view.el, note);
  }

  function computedOption(result) {
    const opts = spec.challenge.guessOptions;
    return result.status === 'ok' ? opts.findIndex((o) => { try { return evalPredicate(spec, o.when, result); } catch { return false; } }) : -1;
  }

  function askBlock() {
    const opts = spec.challenge.guessOptions;
    const before = execute(spec, state.inputs, { trace: false });
    const box = h('div', { class: 'tour-ask' }, h('p', { class: 'tour-kicker' }, 'Your guess'),
      h('h3', { class: 'tour-ask-q' }, spec.challenge.guessPrompt || 'What do you think happens?'));
    if (state.guess === null) {
      if (spec.view === 'braess-network' && canRenderNetwork(before)) box.append(h('div', { class: 'tour-ask-picture' }, renderNetwork(spec, before, { reveal: false })));
      box.append(h('div', { class: 'tour-choices', style: `--n:${opts.length}` },
        opts.map((o, i) => h('button', { type: 'button', class: 'tour-choice', 'data-testid': `tour-guess-${i}`, onclick: () => answer(i) },
          h('span', { class: 'tour-choice-key', 'aria-hidden': 'true' }, String.fromCharCode(65 + i)), h('span', null, o.label)))),
      h('button', { type: 'button', class: 'tour-skip', 'data-testid': 'tour-guess-skip', onclick: () => answer(-1) }, 'Skip the guess'));
      return box;
    }
    const actual = computedOption(before);
    const computed = actual >= 0 ? `"${opts[actual].label}"` : '(no option matches the result)';
    const hit = state.guess >= 0 ? state.guess === actual : null;
    const feedback = h('p', { class: `guess-feedback tour-feedback ${hit === true ? 'hit' : hit === false ? 'miss' : ''}`, 'data-testid': 'tour-guess-feedback' },
      hit === true ? h('strong', null, 'You called it. ') : hit === false ? h('strong', null, 'Not quite. ') : null,
      state.guess >= 0 ? `You guessed "${opts[state.guess].label}". ` : '', `This machine computes: ${computed} — ${outputsText(spec, before.outputs)}.`);
    const reveal = h('div', { class: 'tour-reveal' });
    box.append(feedback, reveal, h('button', { type: 'button', class: 'tour-btn tour-play', 'data-testid': 'tour-continue', onclick: () => { state.playing = true; step(1); } }, 'Continue'));
    const visual = defaultVisual(spec);
    if (visual && before.status === 'ok') {
      const picture = mountVisual(reveal, spec, visual.id);
      state.extra.push(picture);
      requestAnimationFrame(() => picture.update(before));
    } else if (spec.view === 'braess-network' && canRenderNetwork(before)) reveal.append(renderNetwork(spec, before, { reveal: true }));
    queueMicrotask(() => {
      if (hit === true) { burst(stage); pop(feedback); } else if (hit === false) { shake(feedback); stage.dataset.fx = 'shake'; }
    });
    return box;
  }

  function titleBlock() {
    const src = spec.sources.find((s) => s.id === spec.paper?.sourceId) ?? spec.sources[0];
    return h('div', { class: 'tour-title' },
      h('p', { class: 'tour-kicker' }, 'A living paper'),
      h('h2', null, spec.title),
      spec.question && spec.question !== spec.title ? h('p', { class: 'tour-title-q' }, spec.question) : null,
      src ? h('p', { class: 'tour-title-src' }, 'Based on ', h('em', null, src.title), src.authors ? `, ${src.authors}` : '', src.year ? ` (${src.year})` : '') : null,
      byline ? h('p', { class: 'tour-title-by' }, byline) : null);
  }

  function clearStage() {
    state.view?.destroy();
    state.view = null;
    state.block?.destroy();
    state.block = null;
    for (const x of state.extra.splice(0)) x.destroy?.();
    delete stage.dataset.fx;
    clear(stage);
  }

  function drawStage() {
    clearStage();
    stage.dataset.kind = state.index < 0 ? 'poster' : state.ended ? 'ended' : scene().kind;
    const sceneEl = h('div', { class: 'tour-scene' });
    stage.append(sceneEl);
    if (state.index < 0) {
      const visual = defaultVisual(spec);
      const thumb = visual && !readingOnly ? h('div', { class: 'tour-poster-picture', 'aria-hidden': 'true' }) : null;
      sceneEl.append(h('div', { class: 'tour-poster' },
        thumb,
        h('p', { class: 'tour-kicker' }, readingOnly ? 'From your PDF' : 'Watch, guess, then try it yourself'),
        h('h2', null, readingOnly ? 'Read selected pages' : spec.question || spec.title),
        h('p', { class: 'tour-poster-meta' }, readingOnly ? 'Passages selected from your PDF. Open the page viewer to read in full.' : `${scenes.length} scenes · ${tourLengthText(spec.tour)} · every number is computed live`),
        h('button', { type: 'button', class: 'tour-big', 'data-testid': 'tour-start', onclick: () => start() },
          h('span', { class: 'tour-big-icon', 'aria-hidden': 'true' }, '▶'), readingOnly ? 'Play page excerpts' : 'Play the guided tour')));
      if (thumb) {
        const picture = mountVisual(thumb, spec, visual.id, { compact: true });
        state.extra.push(picture);
        picture.update(execute(spec, baseline, { trace: false }), { animate: false });
      }
      return;
    }
    if (state.ended) {
      sceneEl.append(h('div', { class: 'tour-poster tour-end' },
        h('p', { class: 'tour-kicker' }, readingOnly ? 'The end' : 'Your turn'),
        h('p', { class: 'tour-statement' }, readingOnly ? 'End of the selected pages' : spec.challenge.prompt),
        state.asked ? h('p', { class: 'tour-poster-meta' }, state.right ? 'You guessed right.' : 'The result surprised you. That is the point of checking.') : null,
        h('div', { class: 'tour-end-actions' },
          readingOnly ? null : h('button', { type: 'button', class: 'tour-big', 'data-testid': 'tour-handoff', onclick: () => handoff() }, 'Take the controls'),
          h('button', { type: 'button', class: 'tour-btn', 'data-testid': 'tour-replay', onclick: () => start() }, 'Play again'))));
      return;
    }
    const sc = scene();
    if (sc.kind === 'title') sceneEl.append(titleBlock());
    else if (sc.kind === 'page') sceneEl.append(pageBlock(sc));
    else if (sc.kind === 'set') {
      state.inputs = { ...state.inputs, ...sc.inputs };
      state.block = resultView(sc.view, null);
      sceneEl.append(state.block.el);
      state.block.update(state.inputs);
    } else if (sc.kind === 'sweep') {
      state.shown = sc.from;
      state.block = resultView(sc.view, sc.param);
      sceneEl.append(state.block.el);
      state.block.update({ ...state.inputs, [sc.param]: sc.from });
    } else if (sc.kind === 'claim') sceneEl.append(claimBlock(spec.claims.find((c) => c.id === sc.claimId)));
    else if (sc.kind === 'ask') sceneEl.append(askBlock());
    else if (sc.kind === 'handoff') {
      sceneEl.append(h('div', { class: 'tour-poster tour-end' },
        h('p', { class: 'tour-kicker' }, 'Your turn'),
        h('p', { class: 'tour-statement' }, spec.challenge.prompt),
        h('button', { type: 'button', class: 'tour-big', 'data-testid': 'tour-handoff', onclick: () => handoff() }, 'Take the controls')));
    }
  }

  function drawProgress() {
    const i = state.index;
    Array.from(dots.children).forEach((button, k) => {
      const current = k === i && !state.ended;
      button.classList.toggle('current', current);
      button.classList.toggle('seen', k < i || state.ended);
      button.setAttribute('aria-current', current ? 'step' : 'false');
      const fill = button.firstChild;
      const part = current ? Math.min(1, state.elapsed / (sceneWaits(scene()) ? narrationMs(scene().narration) : sceneMs(scene()))) : k < i || state.ended ? 1 : 0;
      fill.style.width = `${(part * 100).toFixed(1)}%`;
    });
  }

  function drawChrome() {
    const i = state.index;
    el.dataset.scene = String(i);
    el.dataset.state = i < 0 ? 'poster' : state.ended ? 'ended' : state.playing ? (sceneWaits(scene()) && state.elapsed >= narrationMs(scene().narration) ? 'waiting' : 'playing') : 'paused';
    if (i < 0 || state.ended) { clear(caption); state.words = []; }
    counter.textContent = i < 0 ? '' : `Scene ${Math.min(i + 1, scenes.length)} of ${scenes.length}`;
    playBtn.textContent = state.playing ? 'Pause' : i < 0 || state.ended ? 'Play' : 'Resume';
    playBtn.classList.toggle('is-playing', state.playing);
    prevBtn.disabled = i <= 0;
    nextBtn.disabled = i < 0 || state.ended;
    controls.hidden = i < 0;
    revealWords(i >= 0 && !state.ended ? state.elapsed / (narrationMs(scene().narration) * 0.9) : 1);
    drawProgress();
  }

  // ---------- playing ----------

  function show(i) {
    cancelAnimationFrame(state.raf);
    hush();
    state.index = i;
    state.ended = false;
    state.elapsed = 0;
    state.guess = null;
    state.inputs = inputsBefore(spec.tour, i, baseline);
    setCaption(scene().narration);
    drawStage();
    drawChrome();
    if (state.playing) { speak(scene().narration); run(); }
  }

  function run() {
    cancelAnimationFrame(state.raf);
    state.last = performance.now();
    const tick = (now) => {
      if (!state.playing || state.index < 0 || state.ended) return;
      state.elapsed += (now - state.last) * state.speed;
      state.last = now;
      const sc = scene();
      if (sc.kind === 'sweep' && state.block) {
        const param = spec.parameters.find((p) => p.name === sc.param);
        const value = sweepValue(param, sc.from, sc.to, state.elapsed / (sc.seconds * 1000));
        if (value !== state.shown) {
          state.shown = value;
          state.block.update({ ...state.inputs, [sc.param]: value }, { quick: true });
        }
      }
      revealWords(state.elapsed / (narrationMs(sc.narration) * 0.9));
      drawProgress();
      const limit = sceneMs(sc);
      if (sceneWaits(sc)) {
        if (state.elapsed >= narrationMs(sc.narration)) { drawChrome(); return; } // wait for the viewer
      } else if (state.elapsed >= limit && (!state.speaking || state.elapsed >= limit * 1.8)) {
        if (sc.kind === 'sweep') state.inputs = { ...state.inputs, [sc.param]: sc.to };
        step(1);
        return;
      }
      state.raf = requestAnimationFrame(tick);
    };
    state.raf = requestAnimationFrame(tick);
  }

  function start() {
    state.playing = true;
    state.right = 0;
    state.asked = 0;
    show(0);
  }
  function pause() {
    state.playing = false;
    cancelAnimationFrame(state.raf);
    if (canSpeak && state.speaking) { try { window.speechSynthesis.pause(); } catch { /* already stopped */ } }
    drawChrome();
  }
  function togglePlay() {
    if (state.index < 0 || state.ended) return start();
    if (state.playing) return pause();
    state.playing = true;
    if (canSpeak && window.speechSynthesis.paused) { try { window.speechSynthesis.resume(); } catch { /* start again below */ } } else speak(scene().narration);
    drawChrome();
    run();
  }
  function step(delta) {
    const i = state.index + delta;
    if (i < 0) return;
    if (i >= scenes.length) return finish();
    show(i);
  }
  function finish() {
    cancelAnimationFrame(state.raf);
    hush();
    state.playing = false;
    state.ended = true;
    state.inputs = inputsBefore(spec.tour, scenes.length, baseline);
    drawStage();
    drawChrome();
  }
  function answer(i) {
    state.guess = i;
    state.playing = false;
    cancelAnimationFrame(state.raf);
    if (i >= 0) {
      state.asked += 1;
      if (i === computedOption(execute(spec, state.inputs, { trace: false }))) state.right += 1;
    }
    drawStage();
    drawChrome();
  }
  // The conditions the viewer sees at this moment, including a sweep that is half way.
  function currentInputs() {
    if (state.index >= 0 && !state.ended && scene().kind === 'sweep' && state.shown !== null) return { ...state.inputs, [scene().param]: state.shown };
    return { ...state.inputs };
  }
  function handoff() {
    const inputs = currentInputs();
    pause();
    hush();
    if (document.fullscreenElement === el) document.exitFullscreen?.().catch(() => {});
    onHandoff?.(inputs);
  }
  function toggleFullscreen() {
    if (document.fullscreenElement === el) document.exitFullscreen?.().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  }
  const onFullscreen = () => el.classList.toggle('is-fullscreen', document.fullscreenElement === el);
  document.addEventListener('fullscreenchange', onFullscreen);

  el.addEventListener('keydown', (e) => {
    if (/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName) || state.index < 0) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleFullscreen(); }
  });
  el.tabIndex = -1;

  drawStage();
  drawChrome();
  return {
    el,
    refresh: () => { if (state.index >= 0 && !state.ended && scene().kind === 'page') { drawStage(); } },
    destroy() {
      state.playing = false;
      cancelAnimationFrame(state.raf);
      hush();
      if (canSpeak) window.speechSynthesis.removeEventListener('voiceschanged', updateVoices);
      document.removeEventListener('fullscreenchange', onFullscreen);
      clearStage();
    },
  };
}
