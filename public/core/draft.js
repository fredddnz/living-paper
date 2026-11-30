// Drafting a living paper from a research paper with an AI model.
// This module holds what both ends need: the instructions, the output schema, the conversion of a
// draft into an editable spec, and the check of every quoted excerpt against the text of the PDF.
// A draft is a proposal. Nothing here publishes anything: the author reviews it in the studio.
import { RUNNER, FUNCTION_NAMES } from './expr.js';

export const DRAFT_FORMAT = 'living-paper/draft';
export const DRAFT_VERSION = 2;
export const DEFAULT_DRAFT_MODEL = 'claude-opus-5-5';

const str = { type: 'string' };
const num = { type: 'number' };
const int = { type: 'integer' };
const bool = { type: 'boolean' };
const obj = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const list = (items) => ({ type: 'array', items });
const pairNum = obj({ name: str, value: num });
const pairText = obj({ name: str, value: str });

// The shape the model must return. Maps are written as lists of { name, value } pairs because every
// object in a structured output has a fixed set of keys.
export const DRAFT_SCHEMA = obj({
  title: str,
  question: str,
  intro: str,
  sources: list(obj({
    id: str,
    kind: { type: 'string', enum: ['original-research', 'worked-example', 'teaching-variant'] },
    title: str, authors: str, year: str, url: str, locator: str,
    excerpt: str, excerpt_page: int, excerpt_note: str,
  })),
  assumptions: list(obj({ id: str, text: str })),
  parameters: list(obj({
    name: str, label: str, unit: str,
    kind: { type: 'string', enum: ['real', 'integer'] },
    min: num, max: num, step: num, baseline: num, note: str,
    assumption_ids: list(str),
    choices: list(str),
  })),
  outputs: list(obj({ name: str, label: str, unit: str, expr: str, primary: bool, note: str, assumption_ids: list(str) })),
  comparison: obj({ output: str, positive: str, negative: str, zero: str }),
  claims: list(obj({
    id: str, text: str,
    quantifier: { type: 'string', enum: ['instance', 'exists', 'forall'] },
    predicate: str,
    provenance: { type: 'string', enum: ['source', 'adapter'] },
    author: str, scope: str, source_id: str,
    quote: str, quote_page: int, locator: str,
    at: list(pairNum), expected: list(pairText),
  })),
  baseline_expected: list(pairText),
  checkpoints: list(obj({ id: str, label: str, source_id: str, inputs: list(pairNum), expected: list(pairText) })),
  tolerance_abs: num,
  challenge: str,
  guess_prompt: str,
  guess_options: list(obj({ label: str, when: str })),
  derivation: str,
  license_note: str,
  visuals: list(obj({
    id: str,
    kind: { type: 'string', enum: ['bars', 'race', 'dots', 'gauge', 'balance', 'parts', 'steps'] },
    title: str, unit: str,
    items: list(obj({ label: str, value: str, icon: str, note: str })),
    value: str, min: str, max: str, total: int,
    better: { type: 'string', enum: ['lower', 'higher', ''] },
    highlight: str, filled_label: str, empty_label: str, icon: str,
  })),
  tour: list(obj({
    kind: { type: 'string', enum: ['title', 'page', 'set', 'sweep', 'claim', 'ask', 'handoff'] },
    narration: str,
    page: int, quote: str,
    inputs: list(pairNum),
    param: str, from: num, to: num, seconds: num,
    claim_id: str,
    view: str,
  })),
  fit: obj({ mode: { type: 'string', enum: ['model', 'data', 'none'] }, reason: str }),
  notes_for_author: list(str),
});

export const DRAFT_INSTRUCTIONS = `You are drafting a "living paper": an animated, interactive and checkable version of the attached research paper. A reader watches a short narrated show, makes a guess, sees the real page of the paper with the quoted words highlighted, and then moves sliders and watches every number and picture recompute on their own computer.

Who uses the draft. A human author reviews it before publishing, and the application checks it automatically: every quoted excerpt is searched in the text of the page you name, every registered number is recomputed from your formulas, the guess must have exactly one true answer, and every picture must draw. A quote that is not in the paper, or a formula that does not reproduce a number the paper prints, is caught and sent back to you. An honest gap, stated in notes_for_author, is far more useful than a confident guess. Never invent a formula, a number or a quote.

Step 1: decide how this paper can come alive, and say so in fit.
- "model": the paper states a closed-form relation (a law, a model equation, a cost formula, a bound, a rule of thumb). Its inputs become the parameters; the result becomes an output. Choose the relation at the heart of the paper. Sums over years can often be written in closed form, for example the present value of a constant yearly amount A over n years at rate i is A * (1 - (1 + i)^(-n)) / i.
- "data": the paper reports measured or simulated results for a few conditions, groups, methods, scenarios or time points (most empirical papers, and most comparisons of methods). Then the condition is one whole-number parameter whose values are named in "choices" (for example ["Placebo", "Low dose", "High dose"] with min 1, max 3, step 1), and each output looks its value up with nested if, for example if(g == 1, 12, if(g == 2, 31, 34)). Derived quantities (a difference, a ratio, a percentage change, the gap to the best method) are formulas over those outputs. Every looked-up number must be printed in the paper; give its table or figure in the locators and quote it where you can. Nothing is interpolated between conditions. A paper can be both: a model whose results the paper also reports for named cases.
- "none": the paper has nothing numeric a reader could explore (an essay, a policy text, a review without numbers, pure theory without formulas). Say so in fit.reason, fill the text fields as well as you can and keep the lists short. The application will then offer only the plain reading.
fit.reason is one or two sentences a reader will see: what the living version lets them explore.

Step 2: tell the story (tour). Six to ten scenes, in the order a great lecturer would use:
1. "title": a hook a curious teenager would care about, in one or two sentences.
2. "page": show the page where the paper states the problem or the result, with a short quote from that page.
3. "ask": ask the reader to guess before revealing (needs guess options, exactly one of which is true at the conditions of that moment).
4. "set": reveal the answer with a picture (give the scene's view the id of the picture).
5. "page": go back to the paper's own words for the result.
6. "sweep" (model) or a "sweep" over the named groups (data, from the first to the last group): change something and say what to watch.
7. "claim": test one of the claims live.
8. "handoff": hand over with one concrete challenge the reader can do with the sliders.
narration is what the narrator says: spoken English, second person, concrete nouns, short sentences, at most 45 words per scene, no symbols or abbreviations a voice cannot read (write "megawatt hours", not "MWh"; "eight percent", not "8%"). Fill only the fields a scene kind uses and leave the others empty, zero or an empty list. view is the id of a picture, "auto" (the first picture), "chart" (a curve of the outputs against the parameter of a sweep) or "tiles" (numbers only).

Step 3: choose one to three pictures (visuals) that make the result visible at a glance. Every number in a picture is a formula over parameter and output names, written in the restricted language below.
- "race": who is faster, cheaper or better; better is "lower" for times, costs and errors (the smaller value finishes first) and "higher" for speeds and scores. Two to four items.
- "bars": compare one to six quantities side by side. In data mode, set highlight to the group parameter (for example "g") so the bar of the current group lights up.
- "dots": a share, a probability or "so many in a hundred": value is a formula, total is the number of dots (usually 100), filled_label and empty_label say what a filled and an empty dot mean.
- "gauge": one quantity inside a meaningful range (value, min and max are formulas).
- "balance": exactly two quantities weighed against each other (costs against savings, energy in against energy out).
- "parts": a breakdown that adds up to a whole (where the cost goes, where the time goes).
- "steps": two to seven stages of the method or the study, each with a short note; no formulas.
An icon is a single emoji a reader understands at once, or an empty string. Titles are short questions or statements a reader understands without the paper ("Which storage is cheapest per kilowatt hour?").

Step 4: the fields.
- title, question, intro: written for a curious non-specialist. The question is what the reader will explore, and it should be answerable by moving a slider.
- sources: S1 is the attached paper itself, kind "original-research", with the title, authors and year printed in it, and a DOI or link only if the paper prints one. Add another source only when the paper takes a formula from a reference it cites. Use kind "teaching-variant" (id S9, authors "The work author") for values that you recompute and that the paper does not print.
- excerpt, quote: copy character for character from the paper, at most 25 words each, from running text rather than from tables, equations or headers (their text layer is often scrambled). Give the page where the words appear, counted from the first page of the PDF file (the first page is 1), not the printed page number. Use an empty string and page 0 when you have no exact wording; never paraphrase inside a quote. locator is the human-readable place: section, equation, figure or table number, and the printed page.
- assumptions: A1, A2, … Each is one condition the formulas depend on, in a full sentence.
- parameters: one to three. Each has a variable name, a label, a unit, a range in which the paper's model or data hold, and a baseline at which the paper states a result. step is 0 for a continuous parameter. choices is an empty list unless the values are named (data mode).
- outputs: formulas listed so that each one uses only parameters and outputs listed before it. Mark the quantities a reader cares about as primary and the intermediate ones as not primary.
- comparison: if the work compares two situations, name the output that is their difference and say in a few words what a positive, a negative and a zero value mean. Otherwise leave all four strings empty.
- claims: C1, C2, … Each is one sentence that a run can test, with a test expression that is true when the sentence holds. quantifier says how far the sentence reaches: "instance" for one example (then fill "at" with the parameter values and "expected" with the numbers the paper prints for it), "exists" for "there is a case where", "forall" for "for every allowed input". provenance is "source" when the paper says it and "adapter" when it is your paraphrase or inference; say which in scope.
- baseline_expected: the output values at the baseline. checkpoints: K1, K2, … further conditions with expected values (in data mode: one checkpoint per named group). Use only numbers the paper prints, or numbers that follow exactly from its formula; say which in the label. An expected value may be a constant expression such as "16/7".
- tolerance_abs: the absolute tolerance for comparing recomputed values with expected ones, for example 1e-9 for exact formulas, or half a unit in the last digit the paper prints.
- challenge: one question that sends the reader to move a slider. guess_prompt and guess_options: two to four options, each with a test expression that is true when that option describes the result at the conditions of the ask scene; exactly one must be true there.
- derivation: a short derivation or reading guide a reader can follow. license_note: who holds the rights to the paper, and that this work carries only short excerpts and locators.
- notes_for_author: every place where you were unsure, every value you recomputed instead of reading it in the paper, and what the author should check by eye.

The restricted formula language (${RUNNER.language} version ${RUNNER.version}). Numbers; the names of parameters and of outputs listed earlier; + - * / ^ and parentheses; the comparisons < <= > >= == != ; the words and, or, not; and only these functions: ${FUNCTION_NAMES.join(', ')}. near(a, b, tolerance) is true when a and b differ by at most the tolerance, and if(condition, a, b) picks a value. There is no trigonometry, no constant such as pi, no summation, no assignment and no loop. A name uses letters, digits and underscores and does not start with a digit. An output is a number; a test expression is a comparison.

Return one JSON object that follows the schema and nothing else.`;

// The kit for an assistant that is not called through this application: the same instructions and schema as one file.
export function draftingKit({ fileName = 'the attached PDF', pages = null } = {}) {
  return [
    '# Living Paper drafting kit',
    '',
    `Give this file and the paper (${fileName}${pages ? `, ${pages} pages` : ''}) to an AI assistant that can read PDFs.`,
    'Save its answer as a .json file and load it with "Import a draft file" in the Living Paper studio.',
    'The studio then checks every quoted excerpt against the PDF and every formula against the expected values.',
    '',
    '## Instructions for the assistant',
    '',
    DRAFT_INSTRUCTIONS,
    '',
    '## JSON schema of the answer',
    '',
    '```json',
    JSON.stringify(DRAFT_SCHEMA, null, 1),
    '```',
    '',
  ].join('\n');
}

// Tolerant reading of a draft that may arrive wrapped in prose or a code fence.
export function parseDraft(text) {
  if (text && typeof text === 'object') return checkDraftShape(text);
  const s = String(text ?? '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object was found in the draft');
  let value;
  try {
    value = JSON.parse(s.slice(start, end + 1));
  } catch (e) {
    throw new Error(`The draft is not valid JSON (${e.message})`);
  }
  return checkDraftShape(value);
}

function checkDraftShape(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('The draft must be a JSON object');
  const lists = ['sources', 'assumptions', 'parameters', 'outputs', 'claims', 'baseline_expected', 'checkpoints', 'guess_options', 'tour', 'notes_for_author'];
  const missing = ['title', 'question', ...lists].filter((k) => !(k in d));
  if (missing.length) throw new Error(`The draft is missing: ${missing.join(', ')}. It does not follow the Living Paper draft schema.`);
  for (const k of lists) if (!Array.isArray(d[k])) throw new Error(`"${k}" in the draft must be a list`);
  return d;
}

const text = (v) => (v == null ? '' : String(v).trim());
// a page number as typed in a form or stored in a spec
const pageOf = (v) => { const n = Number(text(v)); return text(v) !== '' && Number.isInteger(n) && n >= 1 ? n : null; };
const pairs = (items) => {
  const out = {};
  for (const x of Array.isArray(items) ? items : []) if (x && text(x.name)) out[text(x.name)] = typeof x.value === 'number' ? x.value : text(x.value);
  return out;
};
const page = (n) => (Number.isInteger(n) && n >= 1 ? { page: n } : {});

// Turns a draft into the editable spec the studio works on. paperFile is { fileName, sha256, pages } or null.
export function draftToSpec(draft, paperFile = null) {
  const d = parseDraft(draft);
  const sources = d.sources.map((s) => {
    const p = page(s.excerpt_page);
    return {
      id: text(s.id), kind: text(s.kind), title: text(s.title), authors: text(s.authors), year: text(s.year), url: text(s.url),
      locator: text(s.locator), excerpt: text(s.excerpt), excerptNote: text(s.excerpt_note), ...(p.page ? { excerptPage: p.page } : {}),
    };
  });
  const spec = {
    title: text(d.title), question: text(d.question), intro: text(d.intro), view: 'generic',
    sources,
    assumptions: d.assumptions.map((a) => ({ id: text(a.id), text: text(a.text) })),
    parameters: d.parameters.map((p) => ({
      name: text(p.name), label: text(p.label), unit: text(p.unit), kind: text(p.kind) || 'real',
      min: p.min, max: p.max, step: typeof p.step === 'number' && p.step > 0 ? p.step : '', baseline: p.baseline,
      note: text(p.note), assumptionIds: Array.isArray(p.assumption_ids) ? p.assumption_ids.map(text) : [],
      ...(Array.isArray(p.choices) && p.choices.some((c) => text(c)) ? { choices: p.choices.map(text) } : {}),
    })),
    outputs: d.outputs.map((o) => ({
      name: text(o.name), label: text(o.label), unit: text(o.unit), expr: text(o.expr), primary: o.primary !== false,
      note: text(o.note), assumptionIds: Array.isArray(o.assumption_ids) ? o.assumption_ids.map(text) : [],
    })),
    comparison: { output: text(d.comparison?.output), positive: text(d.comparison?.positive), negative: text(d.comparison?.negative), zero: text(d.comparison?.zero) },
    claims: d.claims.map((c) => {
      const p = page(c.quote_page);
      return {
        id: text(c.id), text: text(c.text), quantifier: text(c.quantifier), predicate: text(c.predicate), provenance: text(c.provenance) || 'adapter',
        author: text(c.author), scope: text(c.scope), sourceId: text(c.source_id), quote: text(c.quote), locator: text(c.locator),
        ...(p.page ? { quotePage: p.page } : {}),
        at: pairs(c.at), expectedText: Object.fromEntries(Object.entries(pairs(c.expected)).map(([k, v]) => [k, String(v)])),
      };
    }),
    baseline: { evidenceType: 'model-derivation', expected: {}, expectedText: Object.fromEntries(Object.entries(pairs(d.baseline_expected)).map(([k, v]) => [k, String(v)])) },
    checkpoints: d.checkpoints.map((k) => ({
      id: text(k.id), label: text(k.label), sourceId: text(k.source_id), inputs: pairs(k.inputs),
      expectedText: Object.fromEntries(Object.entries(pairs(k.expected)).map(([n, v]) => [n, String(v)])),
    })),
    tolerance: { abs: typeof d.tolerance_abs === 'number' && d.tolerance_abs >= 0 ? String(d.tolerance_abs) : '1e-9' },
    challenge: {
      prompt: text(d.challenge), guessPrompt: text(d.guess_prompt),
      guessOptions: d.guess_options.map((g) => ({ label: text(g.label), when: text(g.when) })),
    },
    derivation: text(d.derivation), license: text(d.license_note),
    runner: { ...RUNNER },
    tour: {
      scenes: d.tour.map((t, i) => {
        const sc = { id: `T${i + 1}`, kind: text(t.kind), narration: text(t.narration) };
        if (sc.kind === 'page') { sc.page = Number.isInteger(t.page) && t.page >= 1 ? t.page : ''; sc.quote = text(t.quote); }
        if (sc.kind === 'set') { sc.inputs = pairs(t.inputs); sc.view = text(t.view) || 'auto'; }
        if (sc.kind === 'sweep') { sc.param = text(t.param); sc.from = t.from; sc.to = t.to; sc.seconds = typeof t.seconds === 'number' && t.seconds > 0 ? t.seconds : 6; sc.view = text(t.view) || 'auto'; }
        if (sc.kind === 'claim') sc.claimId = text(t.claim_id);
        return sc;
      }),
    },
  };
  const visuals = (Array.isArray(d.visuals) ? d.visuals : []).map(visualOf).filter(Boolean);
  if (visuals.length) spec.visuals = visuals;
  if (paperFile?.sha256) {
    const own = sources.find((s) => s.kind === 'original-research') ?? sources[0];
    spec.paper = { sourceId: own?.id ?? '', fileName: text(paperFile.fileName), sha256: paperFile.sha256, pages: paperFile.pages, printedPageOffset: 0 };
  }
  return { spec, notes: d.notes_for_author.map(text).filter(Boolean), fit: fitOf(d.fit) };
}

// The honest answer to: can this paper be brought to life, and how?
export function fitOf(fit) {
  const mode = text(fit?.mode);
  return { mode: ['model', 'data', 'none'].includes(mode) ? mode : 'model', reason: text(fit?.reason) };
}

// A picture as the model wrote it (flat, every key present) to a picture as a work stores it.
function visualOf(v) {
  if (!v || typeof v !== 'object') return null;
  const out = { id: text(v.id), kind: text(v.kind), title: text(v.title), unit: text(v.unit) };
  const items = (Array.isArray(v.items) ? v.items : []).map((it) => {
    const item = { label: text(it?.label) };
    if (out.kind !== 'steps') item.value = text(it?.value);
    if (text(it?.icon)) item.icon = text(it.icon);
    if (text(it?.note)) item.note = text(it.note);
    return item;
  });
  if (['bars', 'race', 'balance', 'parts', 'steps'].includes(out.kind)) out.items = items;
  if (out.kind === 'bars' && text(v.highlight)) out.highlight = text(v.highlight);
  if (out.kind === 'race') out.better = text(v.better) === 'higher' ? 'higher' : 'lower';
  if (out.kind === 'dots') {
    out.value = text(v.value);
    out.total = Number.isInteger(v.total) && v.total > 0 ? v.total : 100;
    if (text(v.icon)) out.icon = text(v.icon);
    out.filledLabel = text(v.filled_label);
    out.emptyLabel = text(v.empty_label);
  }
  if (out.kind === 'gauge') { out.value = text(v.value); out.min = text(v.min); out.max = text(v.max); }
  return out;
}

// ---------- checking quotes against the text of the PDF ----------

// A PDF may split a word across lines or encode a ligature as one character. Keep operators,
// signs, powers, percentages and decimal marks. Offsets let the viewer highlight the same match.
export function normalizeForMatch(value, offsets) {
  const text = String(value ?? '').replace(/(?<=\p{L})[-‐](?=[^\S\r\n]*[\r\n]\s*\p{L})/gu, ' ');
  let result = '';
  for (const { 0: glyph, index } of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const mathematicalScript = /[⁰¹²³⁴-⁹₀-₉]/u.test(glyph);
    let token = mathematicalScript ? glyph : glyph.normalize('NFKC').toLowerCase();
    if (token === '−' || token === '‐' || token === '‑' || token === '–') token = '-';
    if (token === '.' || token === ',') {
      // A full stop after a word may precede a numbered section on the next line.
      if (token === '.' && /\p{L}/u.test(text[index - 1] || '') && /^\s/u.test(text.slice(index + glyph.length))) continue;
      const beforeDigit = /^\s*\p{Nd}/u.test(text.slice(index + glyph.length));
      if (!beforeDigit || (token === ',' && !/\p{Nd}/u.test(text[index - 1] || ''))) continue;
    } else if (!/[\p{L}\p{M}\p{N}\p{Sm}\p{Sc}%‰‱°/·*_^()[\]{}-]/u.test(token)) continue;
    result += token;
    if (offsets) for (let i = 0; i < token.length; i++) offsets.push(index);
  }
  return result;
}

// A quote beginning or ending inside a number can silently change its sign, scale or unit.
export function quoteMatchIndex(page, quote) {
  if (!quote) return -1;
  let at = page.indexOf(quote);
  while (at >= 0) {
    const leadingFragment = /^\p{N}/u.test(quote) && /[\p{N}.,+\-±]/u.test(page[at - 1] || '');
    const trailingFragment = /\p{N}$/u.test(quote) && /[\p{N}.,%‰‱°]/u.test(page[at + quote.length] || '');
    if (!leadingFragment && !trailingFragment) return at;
    at = page.indexOf(quote, at + 1);
  }
  return -1;
}

// Every excerpt in a spec that claims to be wording from the paper.
export function quoteTargets(spec) {
  const out = [];
  (spec.sources ?? []).forEach((s, i) => {
    if (text(s.excerpt) && (!spec.paper?.sourceId || s.id === spec.paper.sourceId)) {
      out.push({ path: `sources.${i}.excerpt`, pagePath: `sources.${i}.excerptPage`, label: `Excerpt of source ${s.id}`, quote: text(s.excerpt), page: pageOf(s.excerptPage) });
    }
  });
  (spec.claims ?? []).forEach((c, i) => {
    if (text(c.quote) && (!spec.paper?.sourceId || !c.sourceId || c.sourceId === spec.paper.sourceId)) {
      out.push({ path: `claims.${i}.quote`, pagePath: `claims.${i}.quotePage`, label: `Source wording of claim ${c.id}`, quote: text(c.quote), page: pageOf(c.quotePage) });
    }
  });
  (spec.tour?.scenes ?? []).forEach((sc, i) => {
    if (sc.kind === 'page' && text(sc.quote)) {
      out.push({ path: `tour.scenes.${i}.quote`, pagePath: `tour.scenes.${i}.page`, label: `Highlight in tour scene ${sc.id}`, quote: text(sc.quote), page: pageOf(sc.page) });
    }
  });
  return out;
}

// getPageText(n) returns the text of page n (1-based). Each target ends as:
//   found   - the words are on the page that was given
//   moved   - the words are in the paper, but on another page (or no page was given)
//   missing - the words are not in the text of the PDF
//   short   - too short to search for reliably
export async function checkQuotes(spec, pageCount, getPageText) {
  const cache = new Map();
  const pageNorm = async (n) => {
    if (!cache.has(n)) cache.set(n, normalizeForMatch(await getPageText(n)));
    return cache.get(n);
  };
  const items = [];
  for (const t of quoteTargets(spec)) {
    const q = normalizeForMatch(t.quote);
    if (q.length < 12) { items.push({ ...t, status: 'short', foundPage: null }); continue; }
    if (t.page && t.page <= pageCount && quoteMatchIndex(await pageNorm(t.page), q) >= 0) { items.push({ ...t, status: 'found', foundPage: t.page }); continue; }
    let hit = null;
    for (let n = 1; n <= pageCount && !hit; n++) if (quoteMatchIndex(await pageNorm(n), q) >= 0) hit = n;
    items.push({ ...t, status: hit ? 'moved' : 'missing', foundPage: hit });
  }
  const count = (s) => items.filter((i) => i.status === s).length;
  return { items, total: items.length, found: count('found'), moved: count('moved'), missing: count('missing'), short: count('short') };
}
