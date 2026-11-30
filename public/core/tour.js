// The paper binding and the guided tour: validation, timing and state. Pure functions, no DOM.
//
// A tour is a list of scenes stored in the sealed spec. A scene never carries code: it refers to
// parameters, claims and sources by name, and every number shown while it plays is computed live
// by the same interpreter the reader uses.

export const SCENE_KINDS = {
  title: 'Title card',
  page: 'Show a page of the paper',
  set: 'Set conditions and show the result',
  sweep: 'Sweep a parameter (animation)',
  claim: 'Show a claim and its live verdict',
  ask: 'Ask the viewer to guess',
  handoff: 'Hand the controls to the viewer',
};
export const TOUR_VIEWS = { auto: 'Automatic', network: 'Road network', chart: 'Curve', tiles: 'Numbers only' };
export const MAX_SCENES = 40;
export const MAX_NARRATION = 700;

const has = (table, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
const text = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const pageNumber = (v, toNumber) => {
  if (text(v) === '') return null;
  const n = toNumber(v);
  return Number.isInteger(n) && n >= 1 ? n : NaN;
};

// Normalises spec.paper and the page hints on sources and claims. Absent values stay absent, so a spec
// published before papers and tours existed is not changed by passing through here.
export function finalizePaper(s, err, { sourceIds, toNumber }) {
  for (const [i, src] of (s.sources ?? []).entries()) {
    const n = pageNumber(src.excerptPage, toNumber);
    if (Number.isNaN(n)) err(`sources.${i}.excerptPage`, 'The page must be a whole number counted from the first page of the PDF');
    if (n === null || Number.isNaN(n)) delete src.excerptPage; else src.excerptPage = n;
  }
  for (const [i, c] of (s.claims ?? []).entries()) {
    const n = pageNumber(c.quotePage, toNumber);
    if (Number.isNaN(n)) err(`claims.${i}.quotePage`, 'The page must be a whole number counted from the first page of the PDF');
    if (n === null || Number.isNaN(n)) delete c.quotePage; else c.quotePage = n;
  }
  const p = s.paper;
  if (!p || typeof p !== 'object' || !text(p.sha256)) { delete s.paper; return; }
  const paper = {
    sourceId: text(p.sourceId) || null,
    fileName: text(p.fileName),
    sha256: text(p.sha256).toLowerCase(),
    pages: toNumber(p.pages),
    printedPageOffset: text(p.printedPageOffset) === '' ? 0 : toNumber(p.printedPageOffset),
    quoteCheck: p.quoteCheck && typeof p.quoteCheck === 'object'
      ? { checkedAt: text(p.quoteCheck.checkedAt), total: toNumber(p.quoteCheck.total) ?? 0, found: toNumber(p.quoteCheck.found) ?? 0 }
      : null,
  };
  if (!/^[0-9a-f]{64}$/.test(paper.sha256)) err('paper.sha256', 'The paper digest must be a SHA-256 value (64 hexadecimal digits)');
  if (!Number.isInteger(paper.pages) || paper.pages < 1) err('paper.pages', 'The page count of the paper must be a whole number of at least 1');
  if (!Number.isInteger(paper.printedPageOffset)) err('paper.printedPageOffset', 'The printed-page offset must be a whole number (0 if the PDF starts at page 1)');
  if (paper.sourceId && !sourceIds.has(paper.sourceId)) err('paper.sourceId', 'The paper points at a source that does not exist');
  s.sources.forEach((source, i) => {
    if (source.id === paper.sourceId && source.excerptPage > paper.pages) err('sources.' + i + '.excerptPage', 'This page is outside the bound PDF.');
  });
  s.claims.forEach((claim, i) => {
    if (claim.sourceId === paper.sourceId && claim.quotePage > paper.pages) err('claims.' + i + '.quotePage', 'This page is outside the bound PDF.');
  });
  if (typeof p.draftOrigin === 'string' && p.draftOrigin.trim()) paper.draftOrigin = p.draftOrigin.trim().slice(0, 160);
  s.paper = paper;
}

// Normalises spec.tour. A tour without scenes is removed.
export function finalizeTour(s, err, { sourceIds, claimIds, toNumber, checkDomain, visualIds = new Set() }) {
  const scenes = Array.isArray(s.tour?.scenes) ? s.tour.scenes : [];
  if (!scenes.length) { delete s.tour; return; }
  if (scenes.length > MAX_SCENES) err('tour', `A tour can have at most ${MAX_SCENES} scenes`);
  const params = new Map((s.parameters ?? []).map((p) => [p.name, p]));
  const ids = new Set();
  const inDomain = (p, v) => checkDomain({ parameters: [p] }, { [p.name]: v });
  const out = [];
  scenes.forEach((raw, i) => {
    const at = `tour.scenes.${i}`;
    const sc = { id: text(raw.id), kind: text(raw.kind), narration: text(raw.narration) };
    if (!sc.id || ids.has(sc.id)) err(`${at}.id`, 'Scene id is missing or duplicated');
    ids.add(sc.id);
    if (!has(SCENE_KINDS, sc.kind)) { err(`${at}.kind`, 'Choose what this scene shows'); out.push(sc); return; }
    if (!sc.narration) err(`${at}.narration`, 'Write what the narrator says in this scene');
    else if (sc.narration.length > MAX_NARRATION) err(`${at}.narration`, `Keep the narration under ${MAX_NARRATION} characters; split long explanations into two scenes`);

    if (sc.kind === 'page') {
      if (!s.paper) err(`${at}.page`, 'Bind the paper PDF first, or remove this scene');
      const n = pageNumber(raw.page, toNumber);
      if (n === null || Number.isNaN(n)) err(`${at}.page`, 'Enter the page to show, counted from the first page of the PDF');
      else if (s.paper && Number.isInteger(s.paper.pages) && n > s.paper.pages) err(`${at}.page`, `The paper only has ${s.paper.pages} pages`);
      sc.page = Number.isNaN(n) ? null : n;
      sc.quote = text(raw.quote);
      if (sc.quote.length > 400) err(`${at}.quote`, 'Keep the highlighted excerpt short (under 400 characters)');
    }
    if (sc.kind === 'set' || sc.kind === 'sweep') {
      // a built-in view, or the id of one of the animated pictures of this work
      const view = text(raw.view);
      if (has(TOUR_VIEWS, view) || visualIds.has(view)) sc.view = view;
      else {
        if (/^V\d+$/.test(view)) err(`${at}.view`, `This scene points at picture ${view}, which does not exist`);
        sc.view = 'auto';
      }
    }
    if (sc.kind === 'set') {
      sc.inputs = {};
      for (const [name, value] of Object.entries(raw.inputs ?? {})) {
        if (text(value) === '') continue;
        const p = params.get(name);
        const v = toNumber(value);
        if (!p) { err(`${at}.inputs.${name}`, `There is no parameter called ${name}`); continue; }
        if (v === null) { err(`${at}.inputs.${name}`, 'A numeric value is needed'); continue; }
        const bad = inDomain(p, v);
        if (bad.length) err(`${at}.inputs.${name}`, bad[0].message);
        sc.inputs[name] = v;
      }
    }
    if (sc.kind === 'sweep') {
      sc.param = text(raw.param);
      const p = params.get(sc.param);
      if (!p) err(`${at}.param`, 'Choose the parameter to sweep');
      for (const k of ['from', 'to']) {
        const v = toNumber(raw[k]);
        if (v === null) { err(`${at}.${k}`, 'A numeric value is needed'); sc[k] = null; continue; }
        if (p) { const bad = inDomain(p, v); if (bad.length) err(`${at}.${k}`, bad[0].message); }
        sc[k] = v;
      }
      if (sc.from !== null && sc.from === sc.to) err(`${at}.to`, 'The sweep must end at a different value from where it starts');
      const secs = text(raw.seconds) === '' ? 6 : toNumber(raw.seconds);
      if (secs === null || secs < 1 || secs > 30) err(`${at}.seconds`, 'The sweep takes between 1 and 30 seconds');
      sc.seconds = secs;
    }
    if (sc.kind === 'claim') {
      sc.claimId = text(raw.claimId);
      if (!claimIds.has(sc.claimId)) err(`${at}.claimId`, 'Choose the claim this scene shows');
    }
    if (sc.kind === 'ask' && (s.challenge?.guessOptions?.length ?? 0) < 2) {
      err(`${at}.kind`, 'A guess scene needs at least two guess options under "Challenge and guesses"');
    }
    out.push(sc);
  });
  const initial = s.tour.initialInputs;
  s.tour = { scenes: out };
  if (initial && typeof initial === 'object') {
    const values = {};
    for (const p of s.parameters) values[p.name] = toNumber(initial[p.name] ?? p.baseline);
    for (const problem of checkDomain(s, values)) err('tour.initialInputs', problem.message);
    s.tour.initialInputs = values;
  }
  void sourceIds;
}

// ---------- timing ----------

const wordCount = (s) => (String(s ?? '').trim().match(/\S+/g) ?? []).length;

// How long the narration takes to read aloud at normal speed, in milliseconds.
export function narrationMs(narration) {
  return Math.max(2200, wordCount(narration) * 330 + 800);
}

// The length of a scene at normal speed. Guess and hand-off scenes wait for the viewer instead.
export function sceneMs(scene) {
  const read = narrationMs(scene.narration);
  if (scene.kind === 'sweep') return Math.max(read, (scene.seconds ?? 6) * 1000 + 600);
  if (scene.kind === 'page') return read + 1400;
  return read;
}
export const sceneWaits = (scene) => scene.kind === 'ask' || scene.kind === 'handoff';

export function tourSeconds(tour) {
  return Math.round((tour?.scenes ?? []).reduce((ms, sc) => ms + sceneMs(sc), 0) / 1000);
}
export function tourLengthText(tour) {
  const s = tourSeconds(tour);
  if (s < 55) return `about ${Math.max(10, Math.round(s / 10) * 10)} seconds`;
  const m = Math.round(s / 60);
  return `about ${m} minute${m === 1 ? '' : 's'}`;
}

// ---------- state ----------

// The inputs in force when scene `index` starts: the baseline, changed by every earlier set and sweep scene.
export function inputsBefore(tour, index, baseline) {
  const inputs = { ...baseline, ...tour?.initialInputs };
  for (const sc of (tour?.scenes ?? []).slice(0, index)) {
    if (sc.kind === 'set') Object.assign(inputs, sc.inputs);
    if (sc.kind === 'sweep' && sc.param) inputs[sc.param] = sc.to;
  }
  return inputs;
}
export function inputsAfter(tour, index, baseline) {
  return inputsBefore(tour, index + 1, baseline);
}

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);

// The value of a swept parameter at progress t in [0, 1], snapped to the values the parameter allows.
export function sweepValue(param, from, to, t) {
  const clamped = Math.min(1, Math.max(0, t));
  if (clamped >= 1) return to;
  const raw = from + (to - from) * ease(clamped);
  const step = param.step ?? (param.kind === 'integer' ? 1 : null);
  if (!step) return Number(raw.toPrecision(6));
  const snapped = param.min + Math.round((raw - param.min) / step) * step;
  return Number(Math.min(param.max, Math.max(param.min, snapped)).toPrecision(12));
}

// The label shown for a page of the PDF: the printed page number when the paper declares an offset.
export function pageLabel(paper, page) {
  if (!paper || !Number.isInteger(page)) return '';
  const offset = paper.printedPageOffset ?? 0;
  return offset ? `p. ${page + offset} (page ${page} of the PDF)` : `page ${page} of the PDF`;
}
