// A paper machine: several living papers joined into one chain that answers a question none of them
// answers alone. Pure: it runs in the browser, in the Node server and in the tests.
//
// A machine has
//   parts     the papers, each with the SHA-256 of its PDF and, when it has one, its living version
//   controls  the knobs: a parameter of one part ("forecasting model"), or an assumption of the
//             machine's own ("full charges per day"), which is always shown as an assumption
//   steps     in order, each one of
//               paper    a number one living version computes, with the page it comes from
//               bridge   a formula over earlier steps and controls; it is where papers meet, so it must
//                        say in words what it assumes
//               witness  a finding of another paper that points the same way (or not), quoted, no number
//   answers   the questions the chain answers, each with a guess whose options are judged by the chain
//   open      questions no paper here answers
//
// Pulling a paper out turns its steps into gaps. Every step that needs a gap becomes unknown, and every
// other step keeps its number, so a reader sees exactly what that paper carried.
import { parse, evaluate, dependencies, isIdentifier, ExprError } from './expr.js';
import { execute, baselineInputs, checkDomain, gridOf, finalizeSpec } from './model.js';
import { normalizeForMatch, quoteMatchIndex, draftToSpec } from './draft.js';

export const MACHINE_FORMAT = 'living-paper/machine';
export const MACHINE_VERSION = 1;
export const MAX_PAPERS = 10;
const KEY = /^[a-z][a-z0-9-]{0,31}$/;
const SHA = /^[0-9a-f]{64}$/;
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const pageNo = (n) => (Number.isInteger(n) && n >= 1 ? n : null);

// The living versions of the parts, as drafts (the way they are kept in papers/living), made into
// checked specs bound to the PDF each part names. Returns { specs: { key: spec }, problems: [...] }.
export function partSpecsFrom(machine, drafts = {}) {
  const specs = {};
  const problems = [];
  for (const p of machine?.parts ?? []) {
    if (!drafts[p.key]) continue;
    try {
      const { spec: draftSpec } = draftToSpec(drafts[p.key], { fileName: p.title, sha256: p.sha256, pages: p.pages });
      const { spec, errors } = finalizeSpec(draftSpec);
      if (errors.length) problems.push(`The living version of ${p.key} has ${errors.length} problem(s): ${errors[0].path}: ${errors[0].message}`);
      else specs[p.key] = spec;
    } catch (e) {
      problems.push(`The living version of ${p.key} cannot be read: ${e.message}`);
    }
  }
  return { specs, problems };
}

// ---------- checking a machine ----------

// partSpecs: { key: finalized spec } for every part that has a living version.
// Returns the machine as given (untouched), the problems found, and the parsed formulas.
export function checkMachine(machine, partSpecs = {}) {
  const errors = [];
  const err = (path, message) => errors.push({ path, message });
  const m = machine && typeof machine === 'object' ? machine : {};
  if (m.format !== MACHINE_FORMAT) err('format', `A machine file says "format": "${MACHINE_FORMAT}"`);
  if (m.version !== MACHINE_VERSION) err('version', `This program reads machine version ${MACHINE_VERSION}`);
  if (!KEY.test(String(m.id ?? ''))) err('id', 'The id is lower-case letters, digits and dashes, at most 32 characters');
  for (const f of ['title', 'question', 'intro']) if (!text(m[f])) err(f, `The machine needs a ${f}`);

  const parts = Array.isArray(m.parts) ? m.parts : [];
  if (parts.length < 2) err('parts', 'A machine joins at least two papers');
  if (parts.length > MAX_PAPERS) err('parts', `A machine joins at most ${MAX_PAPERS} papers`);
  const partKeys = new Set();
  parts.forEach((p, i) => {
    const at = `parts.${i}`;
    if (!KEY.test(String(p?.key ?? ''))) err(`${at}.key`, 'Each paper has a short key: lower-case letters, digits and dashes');
    else if (partKeys.has(p.key)) err(`${at}.key`, `The key "${p.key}" is used twice`);
    else partKeys.add(p.key);
    if (!SHA.test(String(p?.sha256 ?? ''))) err(`${at}.sha256`, 'Each paper names its PDF by SHA-256 (64 hexadecimal digits)');
    if (!pageNo(p?.pages)) err(`${at}.pages`, 'Each paper gives its number of pages');
    for (const f of ['cite', 'title', 'role', 'fills']) if (!text(p?.[f])) err(`${at}.${f}`, `Each paper needs "${f}"`);
    if (text(p?.living) && !partSpecs[p.key]) err(`${at}.living`, `The living version "${p.living}" of ${p.key} could not be read`);
  });
  if (new Set(parts.map((p) => p?.sha256)).size !== parts.length) err('parts', 'Two parts name the same PDF');

  const names = new Set();
  const controls = Array.isArray(m.controls) ? m.controls : [];
  controls.forEach((c, i) => {
    const at = `controls.${i}`;
    if (!isIdentifier(c?.name)) { err(`${at}.name`, 'A control name is a plain identifier such as "cycles"'); return; }
    if (names.has(c.name)) err(`${at}.name`, `The name "${c.name}" is used twice`);
    names.add(c.name);
    if (!text(c.label)) err(`${at}.label`, 'Each control needs a label');
    if (c.part !== undefined) {
      const spec = partSpecs[c.part];
      const p = spec?.parameters?.find((x) => x.name === c.param);
      if (!partKeys.has(c.part)) err(`${at}.part`, `No part has the key "${c.part}"`);
      else if (!spec) err(`${at}.part`, `The part "${c.part}" has no living version to take a parameter from`);
      else if (!p) err(`${at}.param`, `The living version of ${c.part} has no parameter "${c.param}"`);
      else if (!checkValue(spec, p, c.baseline)) err(`${at}.baseline`, `The baseline ${c.baseline} is outside the domain of ${c.part}.${c.param}`);
    } else {
      if (!text(c.note)) err(`${at}.note`, 'An assumption must say in words what it assumes');
      const ok = [c.min, c.max, c.step, c.baseline].every((v) => typeof v === 'number' && Number.isFinite(v));
      if (!ok || !(c.min < c.max) || !(c.step > 0)) err(at, 'An assumption needs numbers min < max and a step above zero');
      else if (c.baseline < c.min || c.baseline > c.max) err(`${at}.baseline`, 'The baseline lies outside min and max');
    }
  });

  const asts = new Map();
  const steps = Array.isArray(m.steps) ? m.steps : [];
  const known = new Set(names);
  const stepIds = new Set();
  steps.forEach((s, i) => {
    const at = `steps.${i}`;
    if (!isIdentifier(s?.id)) { err(`${at}.id`, 'A step id is a plain identifier such as "cost"'); return; }
    if (known.has(s.id) || stepIds.has(s.id)) err(`${at}.id`, `The name "${s.id}" is used twice`);
    stepIds.add(s.id);
    if (!text(s.label)) err(`${at}.label`, 'Each step needs a label');
    const srcPart = s.source?.part ?? s.part;
    if (s.source !== undefined) {
      if (!partKeys.has(srcPart)) err(`${at}.source.part`, 'A source names the part it quotes');
      checkSource(s.source, parts.find((p) => p.key === srcPart), `${at}.source`, err);
    }
    for (const [j, q] of (Array.isArray(s.also) ? s.also : []).entries()) checkSource(q, parts.find((p) => p.key === (q?.part ?? srcPart)), `${at}.also.${j}`, err);
    if (s.kind === 'paper') {
      const spec = partSpecs[s.part];
      if (!partKeys.has(s.part)) err(`${at}.part`, `No part has the key "${s.part}"`);
      else if (!spec) err(`${at}.part`, `A paper step needs a living version of ${s.part} to compute with`);
      else {
        if (!spec.outputs.some((o) => o.name === s.output)) err(`${at}.output`, `The living version of ${s.part} has no output "${s.output}"`);
        const inputs = s.inputs && typeof s.inputs === 'object' ? s.inputs : {};
        for (const [param, v] of Object.entries(inputs)) {
          if (!spec.parameters.some((p) => p.name === param)) err(`${at}.inputs.${param}`, `${s.part} has no parameter "${param}"`);
          if (typeof v === 'string') {
            const c = controls.find((x) => x.name === v);
            if (!c) err(`${at}.inputs.${param}`, `No control is called "${v}"`);
            else if (c.part !== s.part || c.param !== param) err(`${at}.inputs.${param}`, `The control "${v}" belongs to ${c.part ?? 'the machine'}.${c.param ?? ''}, not ${s.part}.${param}`);
          } else if (typeof v !== 'number') err(`${at}.inputs.${param}`, 'An input is a control name or a number');
        }
      }
    } else if (s.kind === 'bridge') {
      if (!text(s.unit)) err(`${at}.unit`, 'A bridge says the unit of its result');
      if (!text(s.assumption)) err(`${at}.assumption`, 'A bridge joins numbers that no single paper joins, so it must say what it assumes');
      try {
        const ast = parse(String(s.expr ?? ''));
        for (const d of dependencies(ast)) if (!known.has(d)) err(`${at}.expr`, `"${d}" is not an earlier step or a control`);
        asts.set(s.id, ast);
      } catch (e) {
        err(`${at}.expr`, `The formula cannot be read: ${e.message}`);
      }
    } else if (s.kind === 'witness') {
      if (!partKeys.has(s.part)) err(`${at}.part`, `No part has the key "${s.part}"`);
      if (!text(s.finding)) err(`${at}.finding`, 'A witness says what the other paper found');
      if (!text(s.reading)) err(`${at}.reading`, 'A witness says how this machine reads it (the same way, or against)');
      if (!text(s.source?.quote)) err(`${at}.source`, 'A witness quotes the paper');
    } else {
      err(`${at}.kind`, 'A step is a "paper", a "bridge" or a "witness"');
    }
    known.add(s.id);
  });
  // a witness carries no number, so no formula may use it
  for (const s of steps) if (s?.kind === 'bridge' && asts.has(s.id)) {
    for (const d of dependencies(asts.get(s.id))) if (steps.some((w) => w.id === d && w.kind === 'witness')) err(`steps.${steps.indexOf(s)}.expr`, `"${d}" is a witness and has no number`);
  }

  const answers = Array.isArray(m.answers) ? m.answers : [];
  if (!answers.length) err('answers', 'A machine answers at least one question');
  const base = errors.length ? null : runMachine(m, partSpecs, {});
  answers.forEach((a, i) => {
    const at = `answers.${i}`;
    if (!KEY.test(String(a?.id ?? ''))) err(`${at}.id`, 'Each answer has a short id');
    if (!text(a?.question)) err(`${at}.question`, 'Each answer asks a question');
    const step = steps.find((s) => s.id === a?.step);
    if (!step || step.kind === 'witness') err(`${at}.step`, 'An answer is the number of a paper or bridge step');
    for (const w of a?.witnesses ?? []) if (!steps.some((s) => s.id === w && s.kind === 'witness')) err(`${at}.witnesses`, `"${w}" is not a witness step`);
    const options = Array.isArray(a?.options) ? a.options : [];
    if (options.length < 2) err(`${at}.options`, 'A guess has at least two options');
    options.forEach((o, j) => {
      if (!text(o?.label)) err(`${at}.options.${j}.label`, 'Each option needs a label');
      try {
        for (const d of dependencies(parse(String(o?.when ?? '')))) if (!known.has(d)) err(`${at}.options.${j}.when`, `"${d}" is not a step or a control`);
      } catch (e) { err(`${at}.options.${j}.when`, `The test cannot be read: ${e.message}`); }
    });
    if (base && step && !errors.length) {
      const truths = options.filter((o) => optionHolds(o, base));
      if (truths.length !== 1) err(`${at}.options`, `At the baseline ${truths.length} options are true; exactly one must be`);
    }
  });

  (Array.isArray(m.open) ? m.open : []).forEach((o, i) => {
    if (!text(o?.question) || !text(o?.fills)) err(`open.${i}`, 'An open question says what is not known and what kind of study would answer it');
  });

  // numbers the machine promises at its baseline, recomputed here
  if (base) for (const [id, want] of Object.entries(m.expected ?? {})) {
    const got = base.steps[id]?.value;
    const tol = typeof m.tolerance === 'number' ? m.tolerance : 1e-6;
    if (typeof got !== 'number') err(`expected.${id}`, `The step ${id} gives no number at the baseline`);
    else if (Math.abs(got - Number(want)) > tol) err(`expected.${id}`, `The step ${id} is expected to be ${want} but the chain gives ${got}`);
  }
  return { errors, ok: errors.length === 0, baseline: base };
}

function checkSource(src, part, path, err) {
  if (!src || typeof src !== 'object') { err(path, 'A source is { page, quote, locator }'); return; }
  if (!pageNo(src.page)) err(`${path}.page`, 'A source names a page, counted from the first page of the PDF');
  else if (part && src.page > part.pages) err(`${path}.page`, `Page ${src.page} is past the last page of ${part.key}`);
}

function checkValue(spec, p, v) {
  if (typeof v !== 'number') return false;
  const inputs = { ...baselineInputs(spec), [p.name]: v };
  return !checkDomain(spec, inputs).some((e) => e.name === p.name);
}

// ---------- the knobs ----------

// Every control, resolved against the living version it belongs to.
export function machineControls(machine, partSpecs = {}) {
  return (machine.controls ?? []).map((c) => {
    if (c.part === undefined) {
      return { name: c.name, label: c.label, kind: 'assumption', unit: c.unit ?? '', min: c.min, max: c.max, step: c.step, baseline: c.baseline, note: c.note, values: grid(c.min, c.max, c.step) };
    }
    const p = partSpecs[c.part]?.parameters?.find((x) => x.name === c.param);
    return {
      name: c.name, label: c.label, kind: 'paper', part: c.part, param: c.param, unit: p?.unit ?? '',
      min: p?.min, max: p?.max, step: p?.step, baseline: c.baseline ?? p?.baseline, note: c.note ?? p?.note ?? '',
      choices: p?.choices, values: p ? (gridOf(p) ?? grid(p.min, p.max, (p.max - p.min) / 40)) : [],
    };
  });
}

function grid(min, max, step) {
  const out = [];
  const n = Math.round((max - min) / step);
  for (let i = 0; i <= n && i <= 400; i++) out.push(Number((min + i * step).toFixed(10)));
  return out;
}

export function baselineControls(machine, partSpecs = {}) {
  return Object.fromEntries(machineControls(machine, partSpecs).map((c) => [c.name, c.baseline]));
}

// ---------- running the chain ----------

// values: { controlName: number } (missing ones take the baseline). pulled: part keys taken out.
export function runMachine(machine, partSpecs = {}, values = {}, { pulled = [] } = {}) {
  const out = new Set(pulled);
  const controls = { ...baselineControls(machine, partSpecs), ...pick(values) };
  const env = new Map(Object.entries(controls));
  const steps = {};
  for (const s of machine.steps ?? []) {
    if (s.kind === 'witness') {
      steps[s.id] = { value: null, state: out.has(s.part) ? 'gap' : 'witness', missing: out.has(s.part) ? [s.part] : [], part: s.part };
      continue;
    }
    if (s.kind === 'paper') {
      if (out.has(s.part)) { steps[s.id] = { value: null, state: 'gap', missing: [s.part], part: s.part }; continue; }
      const spec = partSpecs[s.part];
      const inputs = partInputs(s, spec, controls);
      const run = spec ? execute(spec, inputs, { trace: false }) : { status: 'no-spec' };
      const value = run.status === 'ok' ? run.outputs[s.output] : null;
      steps[s.id] = typeof value === 'number'
        ? { value, state: 'paper', missing: [], part: s.part, inputs }
        : { value: null, state: 'error', missing: [], part: s.part, inputs, message: run.error?.message ?? run.domainErrors?.[0]?.message ?? run.status };
      if (typeof value === 'number') env.set(s.id, value);
      continue;
    }
    // a bridge
    let ast;
    try { ast = parse(String(s.expr ?? '')); } catch (e) { steps[s.id] = { value: null, state: 'error', missing: [], message: e.message }; continue; }
    const deps = [...dependencies(ast)];
    const missing = [...new Set(deps.flatMap((d) => steps[d]?.missing ?? []))];
    if (deps.some((d) => steps[d] && typeof steps[d].value !== 'number')) {
      steps[s.id] = { value: null, state: missing.length ? 'unknown' : 'error', missing };
      continue;
    }
    try {
      const value = evaluate(ast, env);
      if (typeof value !== 'number') throw new ExprError('the formula does not give a number');
      steps[s.id] = { value, state: 'assumption', missing: [] };
      env.set(s.id, value);
    } catch (e) {
      steps[s.id] = { value: null, state: 'error', missing: [], message: e.message };
    }
  }
  const answers = {};
  for (const a of machine.answers ?? []) {
    const st = steps[a.step];
    const option = typeof st?.value === 'number' ? (a.options ?? []).find((o) => optionHolds(o, { steps, controls })) ?? null : null;
    answers[a.id] = { value: st?.value ?? null, state: typeof st?.value === 'number' ? 'answered' : 'unknown', missing: st?.missing ?? [], option };
  }
  return { controls, steps, answers, pulled: [...out] };
}

const pick = (values) => Object.fromEntries(Object.entries(values ?? {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)));

function partInputs(step, spec, controls) {
  const inputs = spec ? baselineInputs(spec) : {};
  for (const [param, v] of Object.entries(step.inputs ?? {})) inputs[param] = typeof v === 'string' ? controls[v] : v;
  return inputs;
}

function optionHolds(option, run) {
  try {
    const env = new Map(Object.entries(run.controls ?? {}));
    for (const [id, st] of Object.entries(run.steps ?? {})) if (typeof st.value === 'number') env.set(id, st.value);
    return evaluate(parse(String(option.when ?? '')), env) === true;
  } catch {
    return false;
  }
}

// The step ids each answer rests on, in the order of the chain, and which controls and parts reach it.
export function lineOf(machine, answerId) {
  const a = (machine.answers ?? []).find((x) => x.id === answerId);
  if (!a) return { steps: [], controls: [], parts: [], witnesses: [] };
  const byId = new Map((machine.steps ?? []).map((s) => [s.id, s]));
  const need = new Set();
  const controls = new Set();
  const visit = (id) => {
    const s = byId.get(id);
    if (!s) { if ((machine.controls ?? []).some((c) => c.name === id)) controls.add(id); return; }
    if (need.has(id)) return;
    need.add(id);
    if (s.kind === 'bridge') { try { for (const d of dependencies(parse(String(s.expr)))) visit(d); } catch { /* reported by checkMachine */ } }
    if (s.kind === 'paper') for (const v of Object.values(s.inputs ?? {})) if (typeof v === 'string') controls.add(v);
  };
  visit(a.step);
  const steps = (machine.steps ?? []).filter((s) => need.has(s.id)).map((s) => s.id);
  const parts = [...new Set(steps.map((id) => byId.get(id).part).filter(Boolean))];
  const order = (machine.controls ?? []).map((c) => c.name);
  return { steps, controls: order.filter((n) => controls.has(n)), parts, witnesses: [...(a.witnesses ?? [])] };
}

// Which knob moves an answer most: each control swept over its values with the others held.
export function sensitivity(machine, partSpecs, values, answerId) {
  const line = lineOf(machine, answerId);
  const base = runMachine(machine, partSpecs, values);
  return machineControls(machine, partSpecs).map((c) => {
    if (!line.controls.includes(c.name)) return { name: c.name, label: c.label, kind: c.kind, matters: false, low: null, high: null, swing: 0 };
    const samples = sampleOf(c.values, 25);
    let low = null; let high = null; let lowAt = null; let highAt = null;
    for (const v of samples) {
      const r = runMachine(machine, partSpecs, { ...base.controls, [c.name]: v }).answers[answerId];
      if (typeof r?.value !== 'number') continue;
      if (low === null || r.value < low) { low = r.value; lowAt = v; }
      if (high === null || r.value > high) { high = r.value; highAt = v; }
    }
    return { name: c.name, label: c.label, kind: c.kind, matters: true, low, high, lowAt, highAt, swing: low === null ? 0 : high - low };
  }).sort((a, b) => b.swing - a.swing);
}

function sampleOf(values, n) {
  if (values.length <= n) return values;
  const out = [];
  for (let i = 0; i < n; i++) out.push(values[Math.round((i * (values.length - 1)) / (n - 1))]);
  return [...new Set(out)];
}

// ---------- where a number comes from ----------

// The page a step points to under the current settings: its own source when it has a quote; else the
// part's claim made at exactly these inputs; else its own page; else the part's main excerpt.
export function stepEvidence(machine, partSpecs, step, partInputsNow = null) {
  const part = (machine.parts ?? []).find((p) => p.key === (step.source?.part ?? step.part));
  if (!part) return null;
  const own = step.source ?? null;
  if (text(own?.quote)) return { part: part.key, page: own.page, quote: own.quote, locator: text(own.locator) };
  const spec = partSpecs[part.key];
  if (spec && step.kind === 'paper' && partInputsNow) {
    const claim = (spec.claims ?? []).find((c) => text(c.quote) && c.quotePage && Object.keys(c.at ?? {}).length
      && Object.entries(c.at).every(([k, v]) => partInputsNow[k] === v));
    if (claim) return { part: part.key, page: claim.quotePage, quote: claim.quote, locator: text(claim.locator), claim: claim.id };
  }
  if (pageNo(own?.page)) return { part: part.key, page: own.page, quote: '', locator: text(own?.locator) };
  const src = spec?.sources?.find((s) => s.kind === 'original-research') ?? spec?.sources?.[0];
  if (src?.excerpt && src.excerptPage) return { part: part.key, page: src.excerptPage, quote: src.excerpt, locator: text(src.locator) };
  return { part: part.key, page: 1, quote: '', locator: '' };
}

// Every quote the machine itself carries (the parts' own quotes are checked with their living versions).
export function machineQuoteTargets(machine) {
  const out = [];
  (machine.steps ?? []).forEach((s, i) => {
    const part = s.source?.part ?? s.part;
    if (text(s.source?.quote)) out.push({ path: `steps.${i}.source`, part, page: s.source.page, quote: s.source.quote });
    (s.also ?? []).forEach((q, j) => { if (text(q?.quote)) out.push({ path: `steps.${i}.also.${j}`, part: q.part ?? part, page: q.page, quote: q.quote }); });
  });
  return out;
}

// getPageText(partKey, n) returns the text of page n of that part's PDF, or null when the PDF is not here.
export async function checkMachineQuotes(machine, getPageText) {
  const items = [];
  for (const t of machineQuoteTargets(machine)) {
    const part = (machine.parts ?? []).find((p) => p.key === t.part);
    const q = normalizeForMatch(t.quote);
    const pageText = await getPageText(t.part, t.page);
    if (pageText === null || pageText === undefined) { items.push({ ...t, status: 'no-pdf', foundPage: null }); continue; }
    if (quoteMatchIndex(normalizeForMatch(pageText), q) >= 0) { items.push({ ...t, status: 'found', foundPage: t.page }); continue; }
    let hit = null;
    for (let n = 1; n <= (part?.pages ?? 0) && !hit; n++) {
      const other = await getPageText(t.part, n);
      if (other && quoteMatchIndex(normalizeForMatch(other), q) >= 0) hit = n;
    }
    items.push({ ...t, status: hit ? 'moved' : 'missing', foundPage: hit });
  }
  const count = (s) => items.filter((i) => i.status === s).length;
  return { items, total: items.length, found: count('found'), moved: count('moved'), missing: count('missing'), noPdf: count('no-pdf') };
}

// Machines that join papers from a set of PDFs, best first.
export function machinesFor(list, sha256s) {
  const have = new Set(sha256s);
  return list
    .map((m) => ({ machine: m, here: m.parts.filter((p) => have.has(p.sha256)).map((p) => p.key), total: m.parts.length }))
    .filter((x) => x.here.length >= 2)
    .sort((a, b) => b.here.length / b.total - a.here.length / a.total || b.here.length - a.here.length);
}
