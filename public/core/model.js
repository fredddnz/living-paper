// Work specifications: validation, execution, verdicts against claims, domain enumeration,
// comparison for verification, and version diffs.
// Everything here is a pure function shared by the browser and the Node tests.
import { parse, evaluate, format, dependencies, inferType, ExprError, RUNNER, isIdentifier, numberText } from './expr.js';
import { finalizePaper, finalizeTour } from './tour.js';
import { finalizeVisuals, visualIds } from './visuals.js';

export const EVIDENCE_TYPES = { 'model-derivation': 'Model derivation / deterministic computation' };
export const QUANTIFIERS = { instance: 'This instance', exists: 'There exists a case', forall: 'For all inputs in the domain' };
export const SOURCE_KINDS = {
  'uploaded-document': 'Uploaded source document',
  'original-research': 'Original research',
  'worked-example': 'Textbook or tutorial example or formula',
  'teaching-variant': 'Teaching variant of this work (recomputed with the model, not in the source)',
};
export const PROVENANCE = {
  source: "The original authors' statement",
  adapter: "The work author's paraphrase or inference",
  reader: 'Reader conjecture',
};
export const VIEWS = {
  generic: 'Generic view (parameters, output table, comparison curve)',
  'braess-network': 'Road-network comparison (built in, for the first work)',
};
export const ROLES = { author: 'Work author', reviser: 'Reviser', brancher: 'Branch author', challenger: 'Challenger', verifier: 'Verifier' };

// Only own keys count: values such as "constructor" or "toString" from an outside file are never accepted.
export const own = (table, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
export const labelOf = (table, key, fallback = '(unknown)') => (own(table, key) ? table[key] : fallback);

export function isRunnerSupported(runner) {
  return !!runner && runner.language === RUNNER.language && runner.version === RUNNER.version;
}
export function runnerText(runner) {
  return runner ? `${runner.language} v${runner.version}` : '(not declared)';
}

export function blankSpec() {
  return {
    title: '', question: '', intro: '', view: 'generic',
    sources: [], assumptions: [], parameters: [], outputs: [],
    comparison: { output: '', positive: '', negative: '', zero: '' },
    claims: [],
    baseline: { expectedText: {}, expected: {}, evidenceType: 'model-derivation' },
    checkpoints: [],
    tolerance: { abs: '1e-9' },
    challenge: { prompt: '', guessPrompt: '', guessOptions: [] },
    derivation: '', license: '',
    runner: { ...RUNNER },
  };
}

export function nextId(list, prefix) {
  let max = 0;
  for (const item of list ?? []) {
    const m = new RegExp(`^${prefix}(\\d+)$`).exec(item?.id ?? '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${max + 1}`;
}

// ---------- numbers and display ----------

const NUM_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export function toNumber(x) {
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x !== 'string') return null;
  const s = x.trim().replace(/−/g, '-').replace(/,/g, '');
  if (!NUM_RE.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

// An expected value may be written as a constant expression such as 16/7.
export function parseConstant(x) {
  const direct = toNumber(x);
  if (direct !== null) return direct;
  if (typeof x !== 'string') throw new ExprError('A numeric value is needed');
  const v = evaluate(parse(x), new Map());
  if (typeof v !== 'number') throw new ExprError('A numeric value is needed, not a true/false value');
  return v;
}

const minus = (s) => s.replace(/^-/, '−');

// Rounding for display only. Storage and comparison always use the unrounded value.
export function fmtNum(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  if (Number.isInteger(v)) return minus(String(v));
  return minus(String(Number(v.toFixed(4))));
}
export function isRounded(v) {
  return typeof v === 'number' && Number.isFinite(v) && !Number.isInteger(v) && Number(v.toFixed(4)) !== v;
}
export function rawNum(v) {
  return typeof v === 'number' ? numberText(v) : '—';
}
export function withUnit(v, unit) {
  return `${isRounded(v) ? '≈ ' : ''}${fmtNum(v)}${unit ? ` ${unit}` : ''}`;
}

// ---------- domain ----------

export function gridOf(p) {
  const step = p.step ?? (p.kind === 'integer' ? 1 : null);
  if (!step) return null;
  const n = Math.round((p.max - p.min) / step);
  if (n > 100000) return null;
  return Array.from({ length: n + 1 }, (_, k) => (k === n ? p.max : Number((p.min + k * step).toPrecision(12))));
}

export function domainText(p) {
  const unit = p.unit ? ` ${p.unit}` : '';
  if (p.step) {
    const n = Math.round((p.max - p.min) / p.step) + 1;
    if (n <= 3) return `${gridOf(p).map(numberText).join(', ')}${unit}`;
    return `${numberText(p.min)}, ${numberText(Number((p.min + p.step).toPrecision(12)))}, …, ${numberText(p.max)}${unit} (step ${numberText(p.step)}, ${n} values)`;
  }
  return `any ${p.kind === 'integer' ? 'whole number' : 'real number'} from ${numberText(p.min)} to ${numberText(p.max)}${unit}`;
}

export function checkDomain(spec, inputs) {
  const problems = [];
  for (const p of spec.parameters) {
    const v = inputs?.[p.name];
    const allowed = `This work only allows ${p.name} to be ${domainText(p)}.`;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      problems.push({ name: p.name, message: `${p.name} (${p.label}) needs a numeric value. ${allowed}` });
      continue;
    }
    const shown = `${p.name} = ${numberText(v)}`;
    if (v < p.min || v > p.max) {
      problems.push({ name: p.name, message: `${shown} is outside the domain. ${allowed}` });
    } else if (p.kind === 'integer' && !Number.isInteger(v)) {
      problems.push({ name: p.name, message: `${shown} is not a whole number. ${allowed}` });
    } else if (p.step) {
      const k = (v - p.min) / p.step;
      if (Math.abs(k - Math.round(k)) > 1e-9) problems.push({ name: p.name, message: `${shown} is not one of the allowed values. ${allowed}` });
    }
  }
  return problems;
}

export function baselineInputs(spec) {
  const out = {};
  for (const p of spec.parameters) out[p.name] = p.baseline;
  return out;
}

export function inputsEqual(spec, a, b) {
  return spec.parameters.every((p) => a?.[p.name] === b?.[p.name]);
}

// The name of a value of a parameter whose values are named (the groups of a study, for example), or null.
export function valueLabel(p, v) {
  if (!Array.isArray(p?.choices) || !Number.isInteger(v)) return null;
  return p.choices[v - p.min] ?? null;
}

export function conditionsText(spec, inputs) {
  return spec.parameters
    .map((p) => {
      const name = valueLabel(p, inputs?.[p.name]);
      return `${p.name} = ${fmtNum(inputs?.[p.name])}${p.unit ? ` ${p.unit}` : ''}${name ? ` (${name})` : ''}`;
    })
    .join(', ');
}

export function outputsText(spec, outputs, names = null) {
  const list = spec.outputs.filter((o) => (names ? names.includes(o.name) : o.primary !== false));
  return list.map((o) => `${o.name} = ${withUnit(outputs?.[o.name], o.unit)}`).join(', ');
}

// ---------- validate and finalise ----------

const exprMessage = (e) => (e instanceof ExprError ? e.message + (e.pos != null ? ` (near character ${e.pos + 1})` : '') : String(e?.message ?? e));

const NAME_RULE = 'A variable name may use letters, digits and underscores, must not start with a digit, and must not be a reserved word (and, or, not, min, if, …)';

export function finalizeSpec(draft) {
  const errors = [];
  const err = (path, message) => errors.push({ path, message });
  const s = structuredClone(draft ?? {});
  const text = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
  const arr = (v) => (Array.isArray(v) ? v : []);

  for (const k of ['title', 'question', 'intro', 'derivation', 'license']) s[k] = text(s[k]);
  if (!s.title) err('title', 'Give the work a title');
  if (!s.question) err('question', 'Write the opening question');
  if (!own(VIEWS, s.view)) s.view = 'generic';
  s.runner = s.runner && typeof s.runner === 'object' ? s.runner : { ...RUNNER };
  if (!isRunnerSupported(s.runner)) err('runner', `Runner ${runnerText(s.runner)} is not supported; this program only executes ${runnerText(RUNNER)}`);

  // sources
  s.sources = arr(s.sources);
  const sourceIds = new Set();
  s.sources.forEach((src, i) => {
    for (const k of ['id', 'title', 'authors', 'year', 'url', 'locator', 'excerpt', 'excerptNote']) src[k] = text(src[k]);
    if (!src.id || sourceIds.has(src.id)) err(`sources.${i}.id`, 'Source id is missing or duplicated');
    sourceIds.add(src.id);
    if (!own(SOURCE_KINDS, src.kind)) err(`sources.${i}.kind`, 'Choose the kind of source');
    if (!src.title) err(`sources.${i}.title`, 'Enter the title of the source');
    if (!src.authors) err(`sources.${i}.authors`, 'Enter the authors');
    if (src.url && !/^https?:\/\//i.test(src.url)) err(`sources.${i}.url`, 'A link must start with http:// or https://');
  });
  if (!s.sources.length) err('sources', 'Register at least one source so readers can get back to where the claim comes from');

  // assumptions
  s.assumptions = arr(s.assumptions);
  const assumptionIds = new Set();
  s.assumptions.forEach((a, i) => {
    a.id = text(a.id);
    a.text = text(a.text);
    if (!a.id || assumptionIds.has(a.id)) err(`assumptions.${i}.id`, 'Assumption id is missing or duplicated');
    assumptionIds.add(a.id);
    if (!a.text) err(`assumptions.${i}.text`, 'Write out this assumption');
  });
  const checkAssumptionRefs = (list, path) => {
    for (const id of arr(list)) if (!assumptionIds.has(id)) err(path, `Refers to assumption ${id}, which does not exist`);
  };

  // parameters
  s.parameters = arr(s.parameters);
  const types = new Map();
  const paramOk = new Map();
  if (!s.parameters.length) err('parameters', 'At least one adjustable parameter is needed');
  s.parameters.forEach((p, i) => {
    const at = `parameters.${i}`;
    p.name = text(p.name); p.label = text(p.label); p.unit = text(p.unit); p.note = text(p.note);
    p.assumptionIds = arr(p.assumptionIds);
    let ok = true;
    if (!isIdentifier(p.name)) { err(`${at}.name`, NAME_RULE); ok = false; }
    else if (types.has(p.name)) { err(`${at}.name`, `The variable name "${p.name}" is used twice`); ok = false; }
    else types.set(p.name, 'number');
    if (!p.label) err(`${at}.label`, 'Enter a display name');
    if (p.kind !== 'integer' && p.kind !== 'real') { err(`${at}.kind`, 'Choose whole number or real number'); ok = false; }
    for (const k of ['min', 'max', 'baseline']) {
      const v = toNumber(p[k]);
      if (v === null) { err(`${at}.${k}`, 'A numeric value is needed'); ok = false; } else p[k] = v;
    }
    if (text(p.step) === '') p.step = null;
    else {
      const v = toNumber(p.step);
      if (v === null || v <= 0) { err(`${at}.step`, 'The step must be a positive number, or left empty for no step'); ok = false; } else p.step = v;
    }
    if (ok && !(p.min < p.max)) { err(`${at}.max`, 'The maximum must be greater than the minimum'); ok = false; }
    if (ok && p.kind === 'integer' && (!Number.isInteger(p.min) || !Number.isInteger(p.max) || (p.step && !Number.isInteger(p.step)))) {
      err(`${at}.kind`, 'For a whole-number parameter the minimum, maximum and step must all be whole numbers'); ok = false;
    }
    if (ok && p.step) {
      const k = (p.max - p.min) / p.step;
      if (Math.abs(k - Math.round(k)) > 1e-9) { err(`${at}.step`, 'The step must divide the range (maximum − minimum) exactly'); ok = false; }
    }
    if (ok) {
      const bad = checkDomain({ parameters: [p] }, { [p.name]: p.baseline });
      if (bad.length) { err(`${at}.baseline`, `The baseline value is not in the domain: ${domainText(p)}`); ok = false; }
    }
    // Optional names for the values of a whole-number parameter, in order from the minimum:
    // the groups of a study, the rows of a table. A parameter without names keeps no "choices" key.
    if (Array.isArray(p.choices) && p.choices.length) {
      p.choices = p.choices.map(text);
      if (p.kind !== 'integer' || (p.step && p.step !== 1)) err(`${at}.choices`, 'Named values need a whole-number parameter with step 1');
      else if (ok && p.choices.length !== p.max - p.min + 1) err(`${at}.choices`, `Name each of the ${p.max - p.min + 1} allowed values, in order from the minimum`);
      else if (p.choices.some((c) => !c || c.length > 60)) err(`${at}.choices`, 'Each name must be 1 to 60 characters long');
    } else delete p.choices;
    checkAssumptionRefs(p.assumptionIds, `${at}.assumptionIds`);
    paramOk.set(p.name, ok);
  });
  const paramsValid = s.parameters.length > 0 && [...paramOk.values()].every(Boolean) && paramOk.size === s.parameters.length;

  // outputs and formulas
  s.outputs = arr(s.outputs);
  const outputNames = [];
  if (!s.outputs.length) err('outputs', 'At least one output computed by a formula is needed');
  s.outputs.forEach((o, i) => {
    const at = `outputs.${i}`;
    o.name = text(o.name); o.label = text(o.label); o.unit = text(o.unit); o.note = text(o.note); o.expr = text(o.expr);
    o.assumptionIds = arr(o.assumptionIds);
    o.primary = o.primary !== false;
    let nameOk = true;
    if (!isIdentifier(o.name)) { err(`${at}.name`, NAME_RULE); nameOk = false; }
    else if (types.has(o.name)) { err(`${at}.name`, `The variable name "${o.name}" is already used by a parameter or another output`); nameOk = false; }
    if (!o.label) err(`${at}.label`, 'Enter a display name');
    if (!o.expr) err(`${at}.expr`, 'Enter the formula');
    else {
      try {
        const ast = parse(o.expr);
        for (const dep of dependencies(ast)) {
          if (!types.has(dep)) throw new ExprError(`Uses the variable "${dep}", which is not defined yet (a formula can only use parameters and outputs listed before it)`);
        }
        if (inferType(ast, (n) => types.get(n)) !== 'number') throw new ExprError('An output must be a number; put true/false tests in the test expression of a claim');
      } catch (e) {
        err(`${at}.expr`, exprMessage(e));
      }
    }
    if (nameOk) { types.set(o.name, 'number'); outputNames.push(o.name); }
    checkAssumptionRefs(o.assumptionIds, `${at}.assumptionIds`);
  });

  const checkPredicate = (src, path) => {
    if (!text(src)) { err(path, 'Enter a test expression, for example delta > 0'); return; }
    try {
      const ast = parse(src);
      if (inferType(ast, (n) => types.get(n)) !== 'boolean') throw new ExprError('A test expression must be a comparison or logic expression that is true or false');
    } catch (e) {
      err(path, exprMessage(e));
    }
  };

  const readInputs = (map, path) => {
    const out = {};
    let ok = true;
    for (const p of s.parameters) {
      const v = toNumber(map?.[p.name]);
      if (v === null) { err(`${path}.${p.name}`, 'A numeric value is needed'); ok = false; } else out[p.name] = v;
    }
    if (ok && paramsValid) {
      for (const bad of checkDomain(s, out)) { err(`${path}.${bad.name}`, bad.message); ok = false; }
    }
    return out;
  };

  const readExpected = (textMap, numMap, path) => {
    const expected = {};
    const expectedText = {};
    for (const name of outputNames) {
      const raw = textMap?.[name] ?? (numMap?.[name] != null ? numberText(numMap[name]) : '');
      if (text(raw) === '') continue;
      try {
        expected[name] = parseConstant(typeof raw === 'number' ? raw : text(raw));
        expectedText[name] = text(raw);
      } catch (e) {
        err(`${path}.${name}`, `An expected value must be a number or a constant expression such as 16/7: ${exprMessage(e)}`);
      }
    }
    return { expected, expectedText };
  };

  // comparison quantity (optional)
  const cmp = s.comparison;
  if (!cmp || !text(cmp.output)) s.comparison = null;
  else {
    cmp.output = text(cmp.output); cmp.positive = text(cmp.positive); cmp.negative = text(cmp.negative); cmp.zero = text(cmp.zero);
    if (!outputNames.includes(cmp.output)) err('comparison.output', 'The comparison quantity must be one of the outputs defined above');
  }

  // claims
  s.claims = arr(s.claims);
  const claimIds = new Set();
  if (!s.claims.length) err('claims', 'Write at least one claim that can be tested');
  s.claims.forEach((c, i) => {
    const at = `claims.${i}`;
    for (const k of ['id', 'text', 'predicate', 'quote', 'locator', 'author', 'scope']) c[k] = text(c[k]);
    c.sourceId = text(c.sourceId) || null;
    if (!c.id || claimIds.has(c.id)) err(`${at}.id`, 'Claim id is missing or duplicated');
    claimIds.add(c.id);
    if (!c.text) err(`${at}.text`, 'Write the claim');
    if (!own(QUANTIFIERS, c.quantifier)) err(`${at}.quantifier`, 'Choose how far this sentence reaches');
    if (!own(PROVENANCE, c.provenance)) err(`${at}.provenance`, 'Say whose statement this is');
    if (c.sourceId && !sourceIds.has(c.sourceId)) err(`${at}.sourceId`, 'Refers to a source that does not exist');
    checkPredicate(c.predicate, `${at}.predicate`);
    if (c.quantifier === 'instance') {
      c.at = readInputs(c.at, `${at}.at`);
      const e = readExpected(c.expectedText, c.expected, `${at}.expected`);
      c.expected = e.expected; c.expectedText = e.expectedText;
    } else {
      c.at = null; c.expected = null; c.expectedText = null;
    }
  });

  // baseline
  s.baseline = s.baseline && typeof s.baseline === 'object' ? s.baseline : {};
  if (!own(EVIDENCE_TYPES, s.baseline.evidenceType)) s.baseline.evidenceType = 'model-derivation';
  {
    const e = readExpected(s.baseline.expectedText, s.baseline.expected, 'baseline.expected');
    s.baseline.expected = e.expected; s.baseline.expectedText = e.expectedText;
    if (outputNames.length && !Object.keys(e.expected).length && !errors.some((x) => x.path.startsWith('baseline.expected'))) {
      err('baseline.expected', 'Register the expected baseline value of at least one output, so a re-run has something to compare against');
    }
  }

  // checkpoints
  s.checkpoints = arr(s.checkpoints);
  const cpIds = new Set();
  s.checkpoints.forEach((k, i) => {
    const at = `checkpoints.${i}`;
    k.id = text(k.id); k.label = text(k.label); k.sourceId = text(k.sourceId) || null;
    if (!k.id || cpIds.has(k.id)) err(`${at}.id`, 'Checkpoint id is missing or duplicated');
    cpIds.add(k.id);
    if (k.sourceId && !sourceIds.has(k.sourceId)) err(`${at}.sourceId`, 'Refers to a source that does not exist');
    k.inputs = readInputs(k.inputs, `${at}.inputs`);
    const e = readExpected(k.expectedText, k.expected, `${at}.expected`);
    k.expected = e.expected; k.expectedText = e.expectedText;
    if (!Object.keys(e.expected).length && !errors.some((x) => x.path.startsWith(`${at}.expected`))) {
      err(`${at}.expected`, 'A checkpoint needs at least one expected value');
    }
  });

  // tolerance
  s.tolerance = s.tolerance && typeof s.tolerance === 'object' ? s.tolerance : {};
  {
    const v = toNumber(s.tolerance.abs);
    if (v === null || v < 0) err('tolerance.abs', 'The absolute tolerance must be a number that is not negative, for example 1e-9');
    else s.tolerance.abs = v;
  }

  // challenge
  s.challenge = s.challenge && typeof s.challenge === 'object' ? s.challenge : {};
  s.challenge.prompt = text(s.challenge.prompt);
  s.challenge.guessPrompt = text(s.challenge.guessPrompt);
  s.challenge.guessOptions = arr(s.challenge.guessOptions);
  if (!s.challenge.prompt) err('challenge.prompt', 'Leave the reader a challenge');
  s.challenge.guessOptions.forEach((g, i) => {
    g.label = text(g.label); g.when = text(g.when);
    if (!g.label) err(`challenge.guessOptions.${i}.label`, 'Enter the text of this option');
    checkPredicate(g.when, `challenge.guessOptions.${i}.when`);
  });

  // the bound paper (PDF), the animated pictures and the guided tour; all three are optional
  finalizePaper(s, err, { sourceIds, toNumber });
  finalizeVisuals(s, err, { names: types, toNumber });
  finalizeTour(s, err, { sourceIds, claimIds, toNumber, checkDomain, visualIds: visualIds(s) });

  return { spec: s, errors };
}

// ---------- execution ----------

const compiledCache = new WeakMap();

function compile(spec) {
  let c = compiledCache.get(spec);
  if (c) return c;
  c = { outputs: spec.outputs.map((o) => ({ name: o.name, ast: parse(o.expr) })), predicates: new Map() };
  compiledCache.set(spec, c);
  return c;
}

function predicateAst(spec, src) {
  const c = compile(spec);
  let ast = c.predicates.get(src);
  if (!ast) { ast = parse(src); c.predicates.set(src, ast); }
  return ast;
}

// One real execution on this machine. Returns unrounded outputs and a step-by-step trace.
export function execute(spec, inputs, { trace = true } = {}) {
  const result = {
    inputs: {}, status: 'ok', outputs: {}, units: {}, trace: [], domainErrors: [], error: null,
    evidenceType: spec.baseline?.evidenceType ?? 'model-derivation',
    runner: { ...(spec.runner ?? {}) },
  };
  for (const p of spec.parameters ?? []) {
    result.inputs[p.name] = typeof inputs?.[p.name] === 'number' ? inputs[p.name] : null;
    result.units[p.name] = p.unit ?? '';
  }
  for (const o of spec.outputs ?? []) result.units[o.name] = o.unit ?? '';

  if (!isRunnerSupported(spec.runner)) {
    result.status = 'unsupported-runner';
    result.error = { message: `Runner ${runnerText(spec.runner)} is not supported; this program only executes ${runnerText(RUNNER)}` };
    return result;
  }
  result.domainErrors = checkDomain(spec, inputs);
  if (result.domainErrors.length) { result.status = 'out-of-domain'; return result; }

  let compiled;
  try {
    compiled = compile(spec);
  } catch (e) {
    result.status = 'exec-error';
    result.error = { message: `An expression cannot be executed: ${exprMessage(e)}` };
    return result;
  }
  const env = new Map(Object.entries(result.inputs));
  for (const o of compiled.outputs) {
    try {
      const value = evaluate(o.ast, env);
      if (typeof value !== 'number') throw new ExprError('the output is not a number');
      if (trace) result.trace.push({ name: o.name, expr: format(o.ast), substituted: format(o.ast, env), value });
      env.set(o.name, value);
      result.outputs[o.name] = value;
    } catch (e) {
      result.status = 'exec-error';
      result.error = { output: o.name, message: `Error while computing ${o.name}: ${exprMessage(e)}` };
      result.outputs = {};
      return result;
    }
  }
  return result;
}

export function evalPredicate(spec, src, result) {
  const env = new Map([...Object.entries(result.inputs), ...Object.entries(result.outputs)]);
  const v = evaluate(predicateAst(spec, src), env);
  if (typeof v !== 'boolean') throw new ExprError('the test expression did not give a true/false value');
  return v;
}

// ---------- comparison and verdicts ----------

export function compareOutputs(spec, expected, actual) {
  const tol = spec.tolerance?.abs ?? 0;
  return Object.keys(expected ?? {}).map((name) => {
    const recorded = expected[name];
    const recomputed = typeof actual?.[name] === 'number' ? actual[name] : null;
    const absDiff = recomputed === null ? null : Math.abs(recomputed - recorded);
    return {
      name,
      unit: spec.outputs.find((o) => o.name === name)?.unit ?? '',
      recorded, recomputed, absDiff, tolerance: tol,
      pass: absDiff !== null && absDiff <= tol,
    };
  });
}

export function comparisonState(spec, outputs) {
  const c = spec.comparison;
  if (!c || typeof outputs?.[c.output] !== 'number') return null;
  const value = outputs[c.output];
  const tol = spec.tolerance?.abs ?? 0;
  const sign = Math.abs(value) <= tol ? 0 : value > 0 ? 1 : -1;
  const label = sign === 0 ? c.zero || 'exact tie' : sign > 0 ? c.positive || `${c.output} is positive` : c.negative || `${c.output} is negative`;
  const unit = spec.outputs.find((o) => o.name === c.output)?.unit ?? '';
  return { sign, label, value, name: c.output, text: `${label} (${c.output} = ${withUnit(value, unit)})` };
}

export function judgeClaim(spec, claim, result) {
  const base = { claimId: claim.id, quantifier: claim.quantifier };
  if (result.status === 'out-of-domain') {
    return { ...base, code: 'out-of-domain', tone: 'stop', label: 'No verdict', text: `The input is outside the domain, so no verdict is given. ${result.domainErrors.map((e) => e.message).join(' ')}` };
  }
  if (result.status !== 'ok') {
    return { ...base, code: result.status, tone: 'stop', label: 'Cannot judge', text: `This run produced no result (${result.error?.message ?? result.status}), so it cannot be judged.` };
  }
  let holds;
  try {
    holds = evalPredicate(spec, claim.predicate, result);
  } catch (e) {
    return { ...base, code: 'exec-error', tone: 'stop', label: 'Cannot judge', text: `The test expression cannot be evaluated: ${exprMessage(e)}` };
  }
  const conds = conditionsText(spec, result.inputs);
  const cmp = comparisonState(spec, result.outputs);
  const tol = spec.tolerance?.abs ?? 0;
  const pred = `the test expression ${claim.predicate}`;

  if (claim.quantifier === 'instance') {
    if (inputsEqual(spec, claim.at, result.inputs)) {
      const comparisons = compareOutputs(spec, claim.expected ?? {}, result.outputs);
      const names = comparisons.map((c) => c.name);
      if (comparisons.every((c) => c.pass) && holds) {
        return {
          ...base, code: 'reproduced', tone: 'ok', label: 'Reproduced as stated', comparisons,
          text: `At ${conds} this machine computed ${outputsText(spec, result.outputs, names.length ? names : null)}, which matches the values registered for this sentence within the tolerance ${numberText(tol)}.`,
        };
      }
      const exp = comparisons.map((c) => `${c.name} = ${rawNum(c.recorded)}`).join(', ') || `${pred} to be true`;
      const act = comparisons.map((c) => `${c.name} = ${rawNum(c.recomputed)}`).join(', ') || `${pred} is ${holds ? 'true' : 'false'}`;
      return {
        ...base, code: 'baseline-mismatch', tone: 'bad', label: 'Baseline does not reproduce', comparisons,
        text: `At ${conds}, expected ${exp}; computed ${act}. Both sets of values are kept so the difference can be investigated.`,
      };
    }
    const head = `This run does not test this sentence: it only speaks about ${conditionsText(spec, claim.at)}.`;
    const ref = execute(spec, claim.at, { trace: false });
    const refCmp = ref.status === 'ok' ? comparisonState(spec, ref.outputs) : null;
    if (cmp && refCmp) {
      if (cmp.sign === 0) {
        return { ...base, code: 'changed-tie', tone: 'finding', label: 'Conditions changed · exact tie', text: `${head} Relative to that baseline, at ${conds} the result is: ${cmp.text}; at the baseline it was: ${refCmp.text}.` };
      }
      if (cmp.sign !== refCmp.sign) {
        return { ...base, code: 'changed-reversed', tone: 'finding', label: 'Conditions changed · direction reversed', text: `${head} Relative to that baseline, changing the conditions to ${conds} reverses the direction: ${cmp.text}; at the baseline it was: ${refCmp.text}.` };
      }
      return { ...base, code: 'changed-same', tone: 'neutral', label: 'Conditions changed · same direction', text: `${head} Relative to that baseline, at ${conds} the direction is unchanged: ${cmp.text}.` };
    }
    return { ...base, code: 'changed', tone: 'neutral', label: 'Conditions changed', text: `${head} At the new conditions ${conds}, ${pred} is ${holds ? 'true' : 'false'}.` };
  }

  if (claim.quantifier === 'exists') {
    if (holds) {
      return { ...base, code: 'witness', tone: 'ok', label: 'Holds here · a witness', text: `${conds} is one case for "there exists": ${pred} is true${cmp ? ` (${cmp.label})` : ''}.` };
    }
    let known = '';
    const b = execute(spec, baselineInputs(spec), { trace: false });
    try {
      if (b.status === 'ok' && evalPredicate(spec, claim.predicate, b)) known = ` The registered example still stands: ${conditionsText(spec, b.inputs)}.`;
    } catch { /* nothing to add when the test cannot be evaluated at the baseline */ }
    return {
      ...base, code: 'not-here', tone: 'neutral', label: 'Does not hold here · not a refutation',
      text: `At ${conds}, ${pred} is false${cmp ? ` (${cmp.label})` : ''}. An existence claim only needs one case, so one failing point does not refute it.${known}`,
    };
  }

  if (holds) {
    return { ...base, code: 'holds-here', tone: 'neutral', label: 'Holds here · not a proof', text: `At ${conds}, ${pred} is true, but a single input point cannot prove a claim about all inputs in the domain. For a domain-wide conclusion, enumerate the whole domain or give a derivation.` };
  }
  return {
    ...base, code: 'counterexample', tone: 'finding', label: 'Counterexample in the domain',
    text: `${conds} is an allowed input, yet ${pred} is false (${cmp ? cmp.text : outputsText(spec, result.outputs)}). One counterexample is enough to refute a claim about all inputs in the domain.`,
  };
}

export function judgeAll(spec, result, extraClaims = []) {
  return [...spec.claims, ...extraClaims].map((c) => ({ claim: c, verdict: judgeClaim(spec, c, result) }));
}

// ---------- domain enumeration and sampling ----------

export function enumerateDomain(spec, cap = 5000) {
  const grids = [];
  for (const p of spec.parameters) {
    const g = gridOf(p);
    if (!g) return { enumerable: false, reason: `parameter ${p.name} (${p.label}) is continuous with no step, so its values cannot be listed one by one` };
    grids.push(g);
  }
  const count = grids.reduce((n, g) => n * g.length, 1);
  if (count > cap) return { enumerable: false, reason: `the domain has ${count} points, more than the enumeration limit of ${cap}` };
  const names = spec.parameters.map((p) => p.name);
  const points = [];
  const walk = (i, inputs) => {
    if (i === names.length) {
      const r = execute(spec, inputs, { trace: false });
      points.push({ inputs: { ...inputs }, status: r.status, outputs: r.outputs });
      return;
    }
    for (const v of grids[i]) walk(i + 1, { ...inputs, [names[i]]: v });
  };
  walk(0, {});
  return { enumerable: true, count, paramNames: names, points };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function analyzeEnumeration(spec, en, claim = null) {
  if (!en.enumerable) return { text: en.reason, segments: null, tally: null, conclusion: null };
  const domain = spec.parameters.map((p) => `${p.name}: ${domainText(p)}`).join('; ');
  const parts = [`Full enumeration of the domain (${domain}): ${plural(en.count, 'point')}.`];
  let segments = null;
  if (spec.comparison && spec.parameters.length === 1) {
    const p = spec.parameters[0];
    segments = [];
    for (const pt of en.points) {
      const st = pt.status === 'ok' ? comparisonState(spec, pt.outputs) : null;
      const sign = st ? st.sign : null;
      const last = segments[segments.length - 1];
      if (last && last.sign === sign) { last.to = pt.inputs[p.name]; last.count++; }
      else segments.push({ sign, label: st ? st.label : 'no result', from: pt.inputs[p.name], to: pt.inputs[p.name], count: 1 });
    }
    parts.push(` ${segments.map((s) => `${p.name} = ${fmtNum(s.from)}${s.count > 1 ? `…${fmtNum(s.to)}` : ''}: ${s.label} (${plural(s.count, 'point')})`).join('; ')}.`);
  }
  let tally = null;
  let conclusion = null;
  if (claim) {
    tally = { holds: 0, fails: 0, errors: 0, firstFail: null, firstHold: null };
    for (const pt of en.points) {
      if (pt.status !== 'ok') { tally.errors++; continue; }
      let ok;
      try { ok = evalPredicate(spec, claim.predicate, pt); } catch { tally.errors++; continue; }
      if (ok) { tally.holds++; tally.firstHold ??= pt.inputs; } else { tally.fails++; tally.firstFail ??= pt.inputs; }
    }
    parts.push(` The test expression ${claim.predicate} is true at ${plural(tally.holds, 'point')} and false at ${tally.fails}.`);
    if (claim.quantifier === 'forall') {
      conclusion = tally.fails === 0 && tally.errors === 0
        ? 'holds on the whole domain (supported by full enumeration)'
        : `does not hold on the domain: ${plural(tally.fails, 'counterexample')}, for example ${conditionsText(spec, tally.firstFail ?? {})}`;
    } else if (claim.quantifier === 'exists') {
      conclusion = tally.holds > 0
        ? `holds: ${plural(tally.holds, 'witness', 'witnesses')} in the domain, for example ${conditionsText(spec, tally.firstHold)}`
        : 'no case was found anywhere in the domain';
    } else {
      conclusion = 'this sentence is about one example, so enumeration does not change its verdict';
    }
    parts.push(` For this claim (${labelOf(QUANTIFIERS, claim.quantifier)}): ${conclusion}.`);
  }
  return { text: parts.join(''), segments, tally, conclusion };
}

// Compact enumeration record saved inside a finding, so a third person can recompute it point by point.
export function enumerationRecord(spec, en) {
  const outs = spec.outputs.filter((o) => o.primary !== false).map((o) => o.name);
  return {
    params: en.paramNames,
    outputs: outs,
    rows: en.points.map((pt) => [...en.paramNames.map((n) => pt.inputs[n]), ...outs.map((n) => pt.outputs[n] ?? null)]),
  };
}

export function sweep(spec, inputs, paramName, maxSamples = 81) {
  const p = spec.parameters.find((x) => x.name === paramName);
  if (!p) return [];
  let xs = gridOf(p);
  if (!xs || xs.length > 400) {
    xs = Array.from({ length: maxSamples }, (_, k) => p.min + ((p.max - p.min) * k) / (maxSamples - 1));
    if (p.kind === 'integer') xs = [...new Set(xs.map(Math.round))];
  }
  return xs.map((x) => {
    const r = execute(spec, { ...inputs, [paramName]: x }, { trace: false });
    return { x, ok: r.status === 'ok', outputs: r.outputs };
  });
}

// ---------- independent verification (the pure computing part) ----------

// targets: [{ target: { type, id, label }, inputs, expected, recordedStatus }]
export function verifyTargets(spec, targets) {
  return targets.map((t) => {
    const r = execute(spec, t.inputs);
    const item = { target: t.target, inputs: r.inputs, recorded: t.expected ?? {}, recordedStatus: t.recordedStatus ?? 'ok', recomputed: r.outputs, result: r, comparisons: [], status: 'consistent', message: '' };
    if (r.status === 'unsupported-runner' || r.status === 'exec-error') {
      item.status = r.status;
      item.message = r.error?.message ?? '';
    } else if (r.status === 'out-of-domain') {
      item.status = item.recordedStatus === 'out-of-domain' ? 'consistent' : 'out-of-domain';
      item.message = r.domainErrors.map((e) => e.message).join(' ');
    } else if (item.recordedStatus !== 'ok') {
      item.status = 'mismatch';
      item.message = `The publisher recorded the status "${item.recordedStatus}", but this machine computed a result`;
    } else {
      item.comparisons = compareOutputs(spec, t.expected ?? {}, r.outputs);
      if (!item.comparisons.every((c) => c.pass)) item.status = 'mismatch';
    }
    return item;
  });
}

export function overallStatus(items) {
  for (const s of ['unsupported-runner', 'exec-error', 'mismatch', 'out-of-domain']) {
    if (items.some((i) => i.status === s)) return s;
  }
  return 'consistent';
}

export const VERIFY_STATUS = {
  consistent: 'Re-run consistent',
  mismatch: 'Re-run does not match',
  'exec-error': 'Expression cannot be executed',
  'out-of-domain': 'Input outside the domain',
  'unsupported-runner': 'Unsupported runner version',
  'integrity-failed': 'Integrity check failed',
};

// ---------- version diff ----------

export function diffSpecs(a, b) {
  const items = [];
  const add = (section, kind, text) => items.push({ section, kind, text });
  const byKey = (list, key) => new Map((list ?? []).map((x) => [x[key], x]));
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

  // baseline inputs and parameter definitions
  const pa = byKey(a.parameters, 'name');
  const pb = byKey(b.parameters, 'name');
  for (const [name, p] of pb) {
    const q = pa.get(name);
    if (!q) { add('Parameters', 'added', `Added parameter ${name} (${p.label}); values: ${domainText(p)}; baseline ${fmtNum(p.baseline)}`); continue; }
    if (q.baseline !== p.baseline) add('Baseline conditions', 'changed', `${name} (${p.label}): ${fmtNum(q.baseline)} → ${fmtNum(p.baseline)}${p.unit ? ` ${p.unit}` : ''}`);
    if (domainText(q) !== domainText(p) || q.kind !== p.kind) add('Parameters', 'changed', `Domain of ${name}: ${domainText(q)} → ${domainText(p)}`);
    if (q.label !== p.label || q.unit !== p.unit) add('Parameters', 'changed', `Label or unit of ${name}: ${q.label} (${q.unit || 'no unit'}) → ${p.label} (${p.unit || 'no unit'})`);
  }
  for (const [name, q] of pa) if (!pb.has(name)) add('Parameters', 'removed', `Removed parameter ${name} (${q.label})`);
  if (!items.some((i) => i.section === 'Baseline conditions')) add('Baseline conditions', 'same', 'Baseline inputs unchanged');

  // claims
  const ca = byKey(a.claims, 'id');
  const cb = byKey(b.claims, 'id');
  let claimChanged = false;
  for (const [id, c] of cb) {
    const q = ca.get(id);
    if (!q) { claimChanged = true; add('Claims', 'added', `Added claim ${id} (${labelOf(QUANTIFIERS, c.quantifier)}; ${labelOf(PROVENANCE, c.provenance)}${c.author ? `; ${c.author}` : ''}): ${c.text} Test expression: ${c.predicate}`); continue; }
    const ch = [];
    if (q.text !== c.text) ch.push(`wording changed to "${c.text}"`);
    if (q.quantifier !== c.quantifier) ch.push(`reach: ${labelOf(QUANTIFIERS, q.quantifier)} → ${labelOf(QUANTIFIERS, c.quantifier)}`);
    if (q.predicate !== c.predicate) ch.push(`test expression: ${q.predicate} → ${c.predicate}`);
    if (!same(q.at, c.at)) ch.push('the instance it refers to changed');
    if (!same(q.expected, c.expected)) ch.push('registered values changed');
    if (q.scope !== c.scope) ch.push('stated conditions changed');
    if (ch.length) { claimChanged = true; add('Claims', 'changed', `Claim ${id}: ${ch.join('; ')}`); }
  }
  for (const [id, q] of ca) if (!cb.has(id)) { claimChanged = true; add('Claims', 'removed', `Removed claim ${id}: ${q.text}`); }
  if (!claimChanged) add('Claims', 'same', `Claims unchanged (${b.claims.length} identical)`);

  // assumptions
  const aa = byKey(a.assumptions, 'id');
  const ab = byKey(b.assumptions, 'id');
  let assumptionChanged = false;
  for (const [id, x] of ab) {
    const q = aa.get(id);
    if (!q) { assumptionChanged = true; add('Assumptions', 'added', `Added assumption ${id}: ${x.text}`); }
    else if (q.text !== x.text) { assumptionChanged = true; add('Assumptions', 'changed', `Assumption ${id} changed to: ${x.text}`); }
  }
  for (const [id, q] of aa) if (!ab.has(id)) { assumptionChanged = true; add('Assumptions', 'removed', `Removed assumption ${id}: ${q.text}`); }
  if (!assumptionChanged) add('Assumptions', 'same', `Assumptions unchanged (${b.assumptions.length})`);

  // formulas and program
  const oa = byKey(a.outputs, 'name');
  const ob = byKey(b.outputs, 'name');
  let programChanged = false;
  for (const [name, o] of ob) {
    const q = oa.get(name);
    if (!q) { programChanged = true; add('Formulas and program', 'added', `Added output ${name} = ${o.expr}`); }
    else if (q.expr !== o.expr) { programChanged = true; add('Formulas and program', 'changed', `Formula of ${name}: ${q.expr} → ${o.expr}`); }
    else if (q.unit !== o.unit || q.label !== o.label) { programChanged = true; add('Formulas and program', 'changed', `Label or unit of ${name} changed`); }
  }
  for (const [name, q] of oa) if (!ob.has(name)) { programChanged = true; add('Formulas and program', 'removed', `Removed output ${name} = ${q.expr}`); }
  if (!same(a.runner, b.runner)) { programChanged = true; add('Formulas and program', 'changed', `Runner: ${runnerText(a.runner)} → ${runnerText(b.runner)}`); }
  if ((a.tolerance?.abs ?? null) !== (b.tolerance?.abs ?? null)) { programChanged = true; add('Formulas and program', 'changed', `Absolute tolerance: ${rawNum(a.tolerance?.abs)} → ${rawNum(b.tolerance?.abs)}`); }
  if (!same(a.comparison, b.comparison)) { programChanged = true; add('Formulas and program', 'changed', 'Definition of the comparison quantity changed'); }
  if (!programChanged) add('Formulas and program', 'same', `Formulas and program unchanged (${b.outputs.length} expressions identical, runner ${runnerText(b.runner)})`);

  // registered results
  if (!same(a.baseline?.expected, b.baseline?.expected)) {
    const fmtExp = (e) => Object.entries(e ?? {}).map(([k, v]) => `${k} = ${fmtNum(v)}`).join(', ') || '(none)';
    add('Registered results', 'changed', `Baseline expected values: ${fmtExp(a.baseline?.expected)} → ${fmtExp(b.baseline?.expected)}`);
  }
  if (!same(a.checkpoints, b.checkpoints)) add('Registered results', 'changed', `Checkpoints: ${a.checkpoints?.length ?? 0} → ${b.checkpoints?.length ?? 0} (content changed)`);

  // sources and wording
  if (!same(a.sources, b.sources)) add('Sources', 'changed', 'Source records changed');
  else add('Sources', 'same', `Sources unchanged (${b.sources.length})`);
  const words = [];
  if (a.title !== b.title) words.push(`title changed to "${b.title}"`);
  if (a.question !== b.question) words.push('opening question changed');
  if (!same(a.challenge, b.challenge)) words.push('challenge changed');
  if (a.intro !== b.intro || a.derivation !== b.derivation || a.license !== b.license) words.push('intro, derivation or licence note changed');
  if (a.view !== b.view) words.push('view changed');
  if (words.length) add('Text', 'changed', words.join('; '));

  // paper binding and guided tour
  if (a.paper || b.paper) {
    if ((a.paper?.sha256 ?? null) !== (b.paper?.sha256 ?? null)) add('Paper and tour', 'changed', b.paper ? `Bound paper file: ${b.paper.fileName || 'a PDF'} (digest ${b.paper.sha256.slice(0, 12)}…)` : 'The paper file is no longer bound');
    else if (a.paper.sourceId !== b.paper.sourceId || a.paper.printedPageOffset !== b.paper.printedPageOffset || a.paper.fileName !== b.paper.fileName) add('Paper and tour', 'changed', 'The edition metadata or printed page mapping changed');
    else add('Paper and tour', 'same', 'Bound paper file unchanged');
  }
  if (a.tour || b.tour) {
    if (!same(a.tour ?? null, b.tour ?? null)) add('Paper and tour', 'changed', `Guided tour: ${a.tour?.scenes.length ?? 0} → ${b.tour?.scenes.length ?? 0} scenes (content changed)`);
    else add('Paper and tour', 'same', `Guided tour unchanged (${b.tour.scenes.length} scenes)`);
  }
  if (a.visuals || b.visuals) {
    if (!same(a.visuals ?? null, b.visuals ?? null)) add('Paper and tour', 'changed', `Animated pictures: ${a.visuals?.length ?? 0} → ${b.visuals?.length ?? 0} (content changed)`);
    else add('Paper and tour', 'same', `Animated pictures unchanged (${b.visuals.length})`);
  }
  return items;
}
