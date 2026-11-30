import { printedEquation, reportedPair, reportedTable } from './story-evidence.js';
import { blankSpec } from './model.js';
import { evaluate, parse } from './expr.js';

// Build a local first reading from the words and expressions printed in the PDF.
// Sampling bounds the work even for a full journal issue. The page viewer can open every page.
const sentenceBreaks = new Intl.Segmenter('en', { granularity: 'sentence' });

function pageExcerpt(text) {
  const flat = text.replace(/(?<=\p{L})[-‐][^\S\r\n]*[\r\n]\s*(?=\p{L})/gu, '').replace(/\s+/g, ' ').trim();
  for (const { segment } of sentenceBreaks.segment(flat)) {
    const words = segment.trim();
    if (words.length >= 30 && words.length <= 180 && /\p{L}{2}/u.test(words)) return words;
  }
  // A page with a missing sentence boundary can still supply a literal excerpt.
  const cut = flat.slice(0, 170).replace(/\s+\S*$/, '').trim();
  return cut.length >= 24 && /\p{L}{2}/u.test(cut) ? cut : '';
}

export async function readingScenes(pageCount, getText) {
  const count = Math.min(4, pageCount);
  const scenes = [];
  for (let i = 0; i < count; i++) {
    const page = 1 + Math.round(i * (pageCount - 1) / Math.max(1, count - 1));
    const quote = pageExcerpt(await getText(page));
    scenes.push({
      id: 'T' + (i + 1), kind: 'page', page, quote,
      narration: quote || 'Page ' + page + '. Inspect the page image for this passage.',
    });
  }
  return scenes;
}

const headings = [
  ['opening', /^(abstract|introduction|background|summary|motivation|摘要|引言|研究背景)$/i],
  ['method', /^(materials and methods|methods?(?:ology)?|experimental (?:setup|design)|study design|approach|方法|研究方法)$/i],
  ['finding', /^(results?(?: and discussion)?|findings|discussion|conclusions?|结果|结论|讨论)$/i],
];
const segmentWords = new Intl.Segmenter(undefined, { granularity: 'word' });
const stopWords = new Set(('about above after again also among approach article abstract below between both could data described describes different discussion during each effect effects figure findings first following found from further given have here higher however into lower made many measured method methods model more most much only other outcomes over paper participants perform present presented previous proposed purpose reported reports research result results second several should showed shows significant some study studies such table than that their them then there these they this those through under used uses using very were what when where whether which while will with within without would years').split(' '));
const clean = (s) => s.replace(/(?<=\p{L})[-‐][^\S\r\n]*[\r\n]\s*(?=\p{L})/gu, '').replace(/\s+/g, ' ').trim();
const referenceLine = /^(?:\d+[.)]?\s*)?(?:references|bibliography|literature cited|参考文献)\s*[:.]?$/i;
const noise = /^(?:https?:|doi:|copyright|arxiv:|©|keywords\b|key words\b|\[\d+\]\s)/i;

function sectionsOnPage(raw, section, title, firstPage) {
  const passages = [], equations = [];
  let buffer = [], inReferences = false;
  function flush() {
    const text = clean(buffer.join('\n'));
    buffer = [];
    for (const { segment } of sentenceBreaks.segment(text)) {
      const quote = segment.trim();
      if (quote.length >= 16 && quote.length <= 480 && /\p{L}{2}/u.test(quote) && !noise.test(quote)) passages.push({ section, quote });
    }
  }
  const lines = raw.replace(/\r/g, '').split('\n');
  const abstract = firstPage ? lines.findIndex((l) => /^\s*(?:abstract|摘要)(?:[.:：。—–\s]|$)/i.test(l)) : -1;
  for (let index = Math.max(0, abstract); index < lines.length; index++) {
    const row = lines[index];
    let line = row.trim();
    if (!line) { flush(); continue; }
    if (referenceLine.test(line)) { flush(); inReferences = true; break; }
    const inline = line.match(/^(abstract|methods?|results?|discussion|conclusions?|摘要|方法|结果|结论)[.:：。—–]\s*(.+)$/i);
    if (inline) {
      flush();
      section = headings.find(([, re]) => re.test(inline[1]))?.[0] || '';
      line = inline[2];
    }
    const label = line.replace(/^(?:\d+(?:\.\d+)*[.)]?|[IVX]+\.)\s+/i, '').replace(/[:.。]$/, '');
    const heading = headings.find(([, pattern]) => pattern.test(label));
    if (heading) { flush(); section = heading[0]; continue; }
    if (line === title || /^\d+$/.test(line) || noise.test(line)) { flush(); continue; }
    const next = lines[index + 1]?.trim() || '';
    const continued = /^[+\-−*/÷×^=∫∑√]|^[\p{L}\d]\s*[-+*/^]/u.test(next);
    const equation = !continued && line.includes('=') && printedEquation(line);
    if (equation) { flush(); equations.push(equation); continue; }
    buffer.push(line);
  }
  flush();
  return { passages, equations, section, inReferences };
}

function words(text) {
  const result = [];
  for (const { segment, isWordLike } of segmentWords.segment(text)) {
    if (!isWordLike || !/^\p{L}[\p{L}\p{M}-]*$/u.test(segment)) continue;
    const lower = segment.toLowerCase();
    const min = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(segment) ? 2 : 4;
    if (lower.length >= min && lower.length <= 28 && !stopWords.has(lower)) result.push(segment);
  }
  return result;
}

function termMap(passages, sampled) {
  const byWord = new Map(), slots = new Map(sampled.map((p, i) => [p, i]));
  for (const p of passages) {
    for (const spelling of words(p.quote)) {
      const word = spelling.toLowerCase();
      if (!byWord.has(word)) byWord.set(word, { word, counts: Array(sampled.length).fill(0), examples: {}, total: 0, coverage: 0 });
      const term = byWord.get(word), index = slots.get(p.page);
      if (term.counts[index]++ === 0) { term.coverage++; term.examples[p.page] = p.quote; }
      term.total++;
    }
  }
  return [...byWord.values()].sort((a, b) => b.coverage - a.coverage || b.total - a.total || b.word.length - a.word.length).slice(0, 6);
}

function quiz(passage, terms, passages) {
  const ownWords = [...new Set(words(passage.quote))];
  const answer = ownWords.find((w) => terms.some((t) => t.word === w.toLowerCase())) ?? ownWords[0];
  if (!answer) return null;
  const choices = [], seen = new Set([answer.toLowerCase()]);
  const candidates = [...terms.map((t) => t.word), ...passages.slice(0, 15).flatMap((p) => words(p.quote))];
  for (const candidate of candidates) {
    if (seen.has(candidate.toLowerCase())) continue;
    choices.push(candidate); seen.add(candidate.toLowerCase());
    if (choices.length === 2) break;
  }
  if (!choices.length) return null;
  choices.splice(passage.page % (choices.length + 1), 0, answer);
  return { ...passage, kind: 'recall', answer, choices };
}

function titleFromPage(raw) {
  const lines = raw.split('\n').map((s) => s.trim());
  const chapter = /^chapter\s+(?:\d+|[ivxlcdm]+)$/i;
  const isTitle = (s) => s.length >= 6 && s.length <= 165 && !noise.test(s) && !chapter.test(s) &&
    !/[.!?。]$/.test(s) && !headings.some(([, re]) => re.test(s));
  const start = lines.findIndex(isTitle);
  if (start < 0) return '';
  if (lines.slice(0, start).some((s) => chapter.test(s))) {
    const next = lines.slice(start, start + 5);
    const end = next.findIndex((s, i) => i > 0 && (!s || /^(?:by |from the book |abstract\b|摘要)/i.test(s)));
    if (end > 0 && next.slice(0, end).join(' ').length <= 200) return next.slice(0, end).join(' ');
  }
  return lines[start];
}

// A reading sequence for any local edition. Read all ordinary articles and a spread of up to
// 32 pages for long issues. The source viewer remains available for every page.
export async function paperStory({ fileName, pages, getText, title: metadataTitle, author = '', onProgress, signal }) {
  const count = Math.min(32, pages);
  const sampled = Array.from({ length: count }, (_, i) => count === pages || i < 4 ? i + 1 :
    5 + Math.round((i - 4) * (pages - 5) / (count - 5)));
  const passages = [], equations = [], tables = [], scanned = [];
  const meta = String(metadataTitle || '').trim();
  let title = meta.length >= 5 && meta.length <= 200 && !/\.pdf$|^untitled$|^https?:|^Microsoft Word/i.test(meta) ? meta : '';
  let section = '', inReferences = false;
  for (const [i, page] of sampled.entries()) {
    signal?.throwIfAborted();
    if (inReferences) break;
    onProgress?.(i + 1, count);
    let raw;
    try { raw = (await getText(page)).slice(0, 100000); }
    catch {
      signal?.throwIfAborted();
      section = '';
      continue;
    }
    signal?.throwIfAborted();
    scanned.push(page);
    if (i === 0 && !title) title = titleFromPage(raw);
    if (i && page !== sampled[i - 1] + 1) section = '';
    const part = sectionsOnPage(raw, section, title, page === 1);
    const lines = raw.split('\n'), refs = lines.findIndex((l) => referenceLine.test(l.trim()));
    const table = reportedTable(refs < 0 ? lines : lines.slice(0, refs));
    if (table) tables.push({ ...table, page });
    section = part.section; inReferences = part.inReferences;
    passages.push(...part.passages.map((p) => ({ ...p, page })));
    equations.push(...part.equations.map((e) => ({ ...e, page })));
  }
  const selected = [];
  function pick(sectionName, cue) {
    return passages.filter((p) => !selected.some((s) => s.quote === p.quote)).map((p) => ({
      p, score: (p.section === sectionName ? 4 : 0) + (cue.test(p.quote) ? 5 : 0) + (p.quote.length <= 240 ? 1 : 0),
    })).sort((a, b) => b.score - a.score)[0];
  }
  const opening = pick('opening', /\b(?:aim|examine|explain|investigate|stud[yies]+|we ask|we explore|we introduce)\b|研究|探讨/i);
  if (opening) selected.push({ ...opening.p, kind: 'opening' });
  const method = pick('method', /\b(?:interviewed|measured|sampled|trained|collected|compared|randomized|simulated|participants)\b|访谈|测量|实验/i);
  const sequence = orderedSteps(passages);
  if (sequence) selected.push({ kind: 'sequence', page: sequence[0].page, quote: sequence[0].quote, steps: sequence });
  else if (method?.score >= 4) selected.push({ ...method.p, kind: 'method' });
  const ranked = [...passages].sort((a, b) => Number(b.section === 'finding') - Number(a.section === 'finding'));
  const pair = ranked.map((p) => { const v = reportedPair(p.quote); return v ? { ...v, page: p.page, kind: 'comparison' } : null; }).find(Boolean);
  if (pair) selected.push(pair);
  if (tables.length) selected.push({ ...tables[0], kind: 'table' });
  if (equations.length) {
    const model = { ...equations[0], kind: 'equation' };
    const matched = tables.map((t) => matchColumns(model, t)).find(Boolean);
    if (matched) {
      model.observations = matched.rows;
      model.labels = matched.labels;
      model.initial = { ...matched.rows[0].inputs };
    }
    model.controls = Object.fromEntries(model.variables.map((v) => {
      const values = [...new Set((model.observations || []).map((row) => row.inputs[v]))].sort((a, b) => a - b);
      if (values.length > 1) return [v, { min: values[0], max: values.at(-1), values }];
      return [v, { min: Math.min(0, model.initial[v] - 1), max: Math.max(10, model.initial[v] + 1) }];
    }));
    selected.push(model);
  }
  const terms = termMap(passages, scanned);
  if (!pair && !tables.length && !equations.length && passages.length) {
    const finding = pick('finding', /\b(?:found|identified|suggest|observed|described|demonstrate|showed|revealed)\b|发现|表明/i)?.p ?? passages.at(-1);
    const question = quiz(finding, terms, passages);
    if (question) selected.push(question);
    else if (!selected.some((s) => s.quote === finding.quote)) selected.push({ ...finding, kind: 'finding' });
  }
  if (terms.length) selected.push({ kind: 'explore', terms, page: passages[0].page, quote: '' });
  if (!selected.length) selected.push({ kind: 'image', page: 1, quote: '' });
  title ||= fileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
  return { title, author, pages, sampled: scanned, scenes: selected };
}

function orderedSteps(passages) {
  for (const [i, first] of passages.entries()) {
    if (!/^(?:first(?:ly)?\b|首先)/i.test(first.quote)) continue;
    const steps = [first];
    for (const p of passages.slice(i + 1, i + 5)) {
      if (p.section !== first.section || p.page - steps.at(-1).page > 1 ||
          !/^(?:next|then|second(?:ly)?|third(?:ly)?|finally)\b|^(?:其次|然后|最后)/i.test(p.quote)) break;
      steps.push(p);
    }
    if (steps.length >= 2) return steps;
  }
  return null;
}

function matchColumns(model, table) {
  const symbols = table.columns.map((s) => s.match(/(?:^|[\s(])([\p{L}][\p{L}\d_]*)\)?$/u)?.[1]);
  const names = [...model.variables, model.output];
  if (symbols.length !== names.length || names.some((name) => symbols.filter((s) => s === name).length !== 1)) return null;
  const rows = [];
  for (const row of table.rows) {
    if (!row.every((s) => /^[−+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s))) return null;
    const cell = (name) => row[symbols.indexOf(name)].replace('−', '-');
    const inputs = Object.fromEntries(model.variables.map((v) => [v, Number(cell(v))]));
    if (!Object.values(inputs).every(Number.isFinite) || !Number.isFinite(Number(cell(model.output)))) return null;
    rows.push({ page: table.page, inputs, expectedText: cell(model.output) });
  }
  return { rows, labels: Object.fromEntries(names.map((v) => [v, table.columns[symbols.indexOf(v)]])) };
}

export function equationDraft(story, binding) {
  const m = story.scenes.find((s) => s.kind === 'equation');
  if (!m) return null;
  const spec = blankSpec(), rows = m.observations || [], symbol = m.output;
  const baseline = rows[0]?.expectedText ?? String(evaluate(parse(m.expr), m.initial));
  const place = 'PDF page ' + m.page;
  spec.title = story.title;
  spec.question = 'How does ' + symbol + ' respond to a change in ' + m.variables.join(', ') + '?';
  spec.sources = [{ id: 'S1', kind: 'uploaded-document', title: story.title, authors: story.author, locator: place, excerpt: m.quote, excerptPage: m.page }];
  spec.paper = { ...binding, sourceId: 'S1', draftOrigin: 'Local equation extraction' };
  spec.assumptions = [{ id: 'A1', text: 'This adaptation evaluates the displayed expression. Review the meaning, units and admissible range of each input against the original paper.' }];
  spec.parameters = m.variables.map((v) => ({ name: v, label: m.labels?.[v] ?? v, kind: 'real', min: m.controls[v].min, max: m.controls[v].max, baseline: m.initial[v],
    note: m.controls[v].values ? 'Exploration interval spans the printed input values.' : 'Illustrative exploration interval. Review before publishing.', assumptionIds: ['A1'] }));
  spec.outputs = [{ name: symbol, label: m.labels?.[symbol] ?? symbol, expr: m.expr, primary: true, assumptionIds: ['A1'] }];
  spec.baseline.expectedText = { [symbol]: baseline };
  if (rows.length) {
    // One package uses one absolute tolerance. Use the finest displayed precision across its rows.
    const halfUnits = rows.map(({ expectedText }) => {
      const [mantissa, exponent] = expectedText.toLowerCase().split('e');
      return 0.5 * 10 ** (Number(exponent || 0) - (mantissa.split('.')[1]?.length || 0));
    });
    spec.tolerance.abs = String(Math.min(...halfUnits));
  }
  spec.checkpoints = rows.slice(1).map((r, i) => ({ id: 'K' + (i + 1), label: 'Printed row ' + (i + 2) + ', PDF page ' + r.page,
    sourceId: 'S1', inputs: r.inputs, expectedText: { [symbol]: r.expectedText } }));
  const scope = rows.length ? 'Compare the model output with the value printed on PDF page ' + rows[0].page + '.' :
    'This baseline is a local evaluation at illustrative inputs.';
  spec.claims = [{ id: 'C1', text: scope, quantifier: 'instance', provenance: 'adapter', author: 'Local equation adaptation',
    sourceId: 'S1', predicate: 'near(' + symbol + ', ' + baseline + ', ' + spec.tolerance.abs + ')',
    at: { ...m.initial }, expectedText: { ...spec.baseline.expectedText }, locator: place, scope }];
  spec.challenge.prompt = 'Change one input, recompute ' + symbol + ' and record what you observe.';
  spec.derivation = m.quote + '\n' + scope;
  spec.tour = { scenes: [
    { id: 'T1', kind: 'page', page: m.page, quote: m.quote, narration: 'Find the expression on this page of the paper.' },
    { id: 'T2', kind: 'set', inputs: { ...m.initial }, narration: 'These inputs give the baseline shown here.' },
    { id: 'T3', kind: 'handoff', narration: spec.challenge.prompt },
  ] };
  return spec;
}
