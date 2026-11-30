import { h, clear } from './dom.js';
import { findPaper, paperBinding, paperViewer } from './paper.js';
import { mountScene } from './story-scenes.js';
import { equationDraft, paperStory } from '../core/reading.js';
import { blankSpec } from '../core/model.js';
import * as store from '../store.js';

const names = {
  opening: 'Opening passage', method: 'The approach', sequence: 'Watch the method', finding: 'The finding', comparison: 'Predict the change',
  equation: 'Try the equation', table: 'Explore the results', recall: 'Word hunt', explore: 'Trace a term', image: 'Page lens',
};
const timed = new Set(['opening', 'method', 'finding']);

export async function renderPaperStory(root, digest, ctx) {
  const lifetime = new AbortController();
  let sceneLife, session, timer, viewer, blobUrl, utterance;
  const loading = h('p', { role: 'status', class: 'story-loading' }, 'Opening your PDF…');
  root.append(loading);
  const synth = window.speechSynthesis;
  function silence() { if (utterance) synth?.cancel(); utterance = null; }
  ctx.onDispose(() => {
    lifetime.abort(); sceneLife?.abort(); clearTimeout(timer); silence(); viewer?.destroy();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    session?.pdf.close();
  });
  session = await findPaper(digest);
  if (lifetime.signal.aborted) { session?.pdf.close(); return; }
  if (!session) {
    clear(root).append(h('section', { class: 'card' }, h('h1', null, 'Open this PDF on this device'),
      h('p', null, 'Choose your copy to build its reading story.'), h('a', { class: 'btn primary', href: '#/' }, 'Choose a PDF')));
    return;
  }
  let story;
  try {
    story = await paperStory({ fileName: session.fileName, pages: session.pages,
      ...await session.pdf.metadata().catch(() => ({})), getText: (n) => session.pdf.text(n), signal: lifetime.signal,
      onProgress: (i, count) => { loading.textContent = 'Reading your PDF · ' + i + ' of ' + count + ' pages'; } });
  } catch (e) {
    if (lifetime.signal.aborted) return;
    // A file can render even when one of its embedded text layers fails.
    story = { title: session.fileName, pages: session.pages, sampled: [], scenes: [{ kind: 'image', page: 1, quote: '' }] };
  }
  if (lifetime.signal.aborted) return;
  clear(root);
  const player = h('article', { class: 'lp-story', 'data-testid': 'paper-story' });
  const stage = h('section', { class: 'story-stage', 'data-testid': 'story-stage', 'aria-label': 'Current scene' });
  const back = h('button', { type: 'button', class: 'story-back', 'aria-label': 'Previous scene', 'data-testid': 'story-back', onclick: () => show(index - 1) }, '←');
  const play = h('button', { type: 'button', class: 'story-play', 'data-testid': 'story-play', onclick: toggle });
  const next = h('button', { type: 'button', class: 'btn primary story-next', 'data-testid': 'story-next', onclick: () => show((index + 1) % story.scenes.length) });
  const sound = h('button', { type: 'button', class: 'story-tool', 'data-testid': 'story-voice', 'aria-pressed': 'false', onclick: () => {
    voiced = !voiced; sound.setAttribute('aria-pressed', String(voiced)); sound.textContent = voiced ? 'Voice on' : 'Voice off';
    if (voiced) speak(); else silence();
  } }, 'Voice off');
  const sourceButton = h('button', { type: 'button', class: 'story-tool', 'data-testid': 'story-source', onclick: openSource });
  const original = h('a', { class: 'btn', target: '_blank', rel: 'noopener' }, 'Open full PDF');
  const sourceBody = h('div');
  const dialog = h('dialog', { class: 'story-dialog', 'aria-label': 'Original paper', 'data-testid': 'story-dialog',
    onclose: () => { viewer?.destroy(); viewer = null; clear(sourceBody); sourceButton.focus(); } },
    h('div', { class: 'story-dialog-head' }, h('strong', null, 'Original paper'), original,
      h('button', { type: 'button', class: 'btn', 'data-testid': 'source-close', onclick: () => dialog.close() }, 'Close')), sourceBody);
  const tracks = h('nav', { class: 'story-chapters', 'aria-label': 'Story scenes' });
  const count = h('span', { class: 'story-counter', 'data-testid': 'story-position' });
  const scenes = story.scenes;
  const enlivenHolder = h('div', { 'data-testid': 'story-enliven' });
  let index = 0, page = 1, quote = '', auto = !matchMedia('(prefers-reduced-motion: reduce)').matches, voiced = false;
  let sourceOpen = false;
  function voice() {
    const available = synth?.getVoices().filter((v) => v.localService) || [];
    const lang = /\p{Script=Han}/u.test(quote) ? 'zh' : 'en';
    return available.find((v) => v.lang.startsWith(lang)) ?? available[0];
  }
  function voicesChanged() { sound.disabled = !voice(); sound.title = sound.disabled ? 'No local voice is installed in this browser.' : 'Read aloud using a voice on this device.'; }
  voicesChanged();
  synth?.addEventListener('voiceschanged', voicesChanged, { signal: lifetime.signal });
  function speak() {
    silence();
    if (!voiced || !voice()) return;
    const sc = scenes[index];
    const text = sc.kind === 'recall' ? 'Which word completes the passage?' : sc.kind === 'comparison' ? 'Predict whether the second value is higher, lower, or the same.' : quote || names[sc.kind];
    utterance = new SpeechSynthesisUtterance(text); utterance.voice = voice(); utterance.lang = utterance.voice.lang;
    synth.speak(utterance);
  }
  function source(n, text) { page = n; quote = text; sourceButton.textContent = 'Read page ' + n + ' ↗'; }
  function chrome() {
    const running = auto && timed.has(scenes[index].kind) && !sourceOpen;
    player.dataset.state = running ? 'playing' : timed.has(scenes[index].kind) ? 'paused' : 'interactive';
    play.hidden = !timed.has(scenes[index].kind);
    play.textContent = running ? 'Pause' : 'Play'; play.setAttribute('aria-pressed', String(running));
    count.textContent = (index + 1) + ' / ' + scenes.length;
    back.disabled = index === 0; next.textContent = index === scenes.length - 1 ? 'Start again ↺' : 'Next scene →';
    [...tracks.children].forEach((b, i) => b.setAttribute('aria-current', i === index ? 'step' : 'false'));
  }
  function schedule() {
    clearTimeout(timer); chrome();
    if (player.dataset.state !== 'playing' || index === scenes.length - 1) return;
    const delay = Math.max(9500, Math.min(35000, (scenes[index].quote?.length || 60) * 78));
    timer = setTimeout(() => show(index + 1), delay);
  }
  function toggle() { auto = !auto; if (auto) speak(); else silence(); schedule(); }
  function show(i) {
    if (i < 0 || i >= scenes.length) return;
    clearTimeout(timer); sceneLife?.abort(); sceneLife = new AbortController(); silence();
    index = i; const sc = scenes[i];
    source(sc.page, sc.quote); clear(stage);
    mountScene(stage, sc, story, session, sceneLife.signal, source, () => edit(true));
    player.dataset.scene = sc.kind; speak(); schedule();
  }
  function openSource() {
    auto = false; sourceOpen = true; silence(); schedule();
    stage.dispatchEvent(new Event('story-pause'));
    blobUrl ??= URL.createObjectURL(new Blob([session.buffer], { type: 'application/pdf' })); original.href = blobUrl;
    viewer?.destroy(); viewer = paperViewer({ spec: { paper: paperBinding(session) }, session });
    clear(sourceBody).append(viewer.el); dialog.showModal();
    viewer.show(page, quote, scenes[index].kind === 'equation' ? 3 : undefined);
  }
  dialog.addEventListener('close', () => { sourceOpen = false; chrome(); });
  let opening = false;
  async function edit(useEquation = false) {
    if (opening) return;
    opening = true;
    try {
      const drafts = (await store.all('drafts')).filter((d) => d.spec.paper?.sha256 === digest).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const id = (useEquation ? 'draft-equation-' : 'draft-paper-') + digest;
      let draft = useEquation ? drafts.find((d) => d.id === id) : drafts[0];
      if (!draft) {
        const binding = paperBinding(session);
        const spec = useEquation ? equationDraft(story, binding) : blankSpec();
        spec.paper ??= binding;
        draft = { id, spec, parentVersionId: null, meta: { from: 'paper', contribution: '', changeNote: '' }, updatedAt: new Date().toISOString() };
        await store.put('drafts', draft);
      }
      if (!lifetime.signal.aborted) ctx.navigate('#/edit/' + draft.id);
    } finally { opening = false; }
  }
  scenes.forEach((sc, i) => tracks.append(h('button', { type: 'button', class: 'story-chapter', 'data-testid': 'story-scene-' + sc.kind, onclick: () => show(i) }, names[sc.kind])));
  player.append(h('header', { class: 'story-heading' }, h('a', { href: '#/', class: 'story-library' }, '← Library'),
    h('h1', null, story.title), h('p', { class: 'story-hint' }, session.pages + (session.pages === 1 ? ' page' : ' pages') + ' · ' + scenes.length + (scenes.length === 1 ? ' scene' : ' scenes') +
      (story.sampled.length && story.sampled.length < session.pages ? ' · ' + story.sampled.length + ' pages examined' : ''))),
    tracks, stage, h('div', { class: 'story-controls' }, h('div', { class: 'story-tools' }, sourceButton, sound),
      h('div', { class: 'story-transport' }, count, back, play, next)), enlivenHolder, dialog,
    h('footer', { class: 'story-end' }, h('a', { href: '#/' }, 'Open another PDF'),
      h('button', { type: 'button', class: 'link', 'data-testid': 'story-author', onclick: () => edit() }, 'Open author studio')));
  root.append(player); show(0);
  // The way from this instant read to a living version: a narrated show with pictures and sliders.
  import('./enliven.js').then(({ enlivenCard }) => {
    if (lifetime.signal.aborted) return;
    const card = enlivenCard({ session, ctx, title: story.title });
    enlivenHolder.append(card.el);
    lifetime.signal.addEventListener('abort', () => card.destroy(), { once: true });
  }).catch(() => { /* the instant read works without it */ });
}
