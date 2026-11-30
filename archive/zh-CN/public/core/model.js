// 作品规格（spec）的校验、执行、对主张的判定、定义域枚举、复验对照、版本差异。
// 全部是纯函数：浏览器与 Node 测试共用同一份代码。
import { parse, evaluate, format, dependencies, inferType, ExprError, RUNNER, isIdentifier, numberText } from './expr.js';

export const EVIDENCE_TYPES = { 'model-derivation': '模型推导／确定性计算' };
export const QUANTIFIERS = { instance: '此例', exists: '存在某种情形', forall: '对域内所有输入' };
export const SOURCE_KINDS = {
  'original-research': '原始研究',
  'worked-example': '教材／教程给出的算例或公式',
  'teaching-variant': '本作品的教学变体（依模型重算，非原文）',
};
export const PROVENANCE = {
  source: '原作者的表述',
  adapter: '作品作者的转述／推论',
  reader: '读者猜想',
};
export const VIEWS = {
  generic: '通用视图（参数、输出表、对照曲线）',
  'braess-network': '路网对照（内置，首例专用）',
};
export const ROLES = { author: '作品作者', reviser: '改编者', brancher: '分支作者' };

// 只认对象自身的键：外部文件里的 'constructor'、'toString' 之类不会被当成合法取值。
export const own = (table, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
export const labelOf = (table, key, fallback = '（未知）') => (own(table, key) ? table[key] : fallback);

export function isRunnerSupported(runner) {
  return !!runner && runner.language === RUNNER.language && runner.version === RUNNER.version;
}
export function runnerText(runner) {
  return runner ? `${runner.language} v${runner.version}` : '（未声明）';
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

// ---------- 数字与显示 ----------

const NUM_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export function toNumber(x) {
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x !== 'string') return null;
  const s = x.trim().replace(/−/g, '-').replace(/[,，]/g, '');
  if (!NUM_RE.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

// 期望值可以写成常数算式（如 16/7）
export function parseConstant(x) {
  const direct = toNumber(x);
  if (direct !== null) return direct;
  if (typeof x !== 'string') throw new ExprError('需要一个数值');
  const v = evaluate(parse(x), new Map());
  if (typeof v !== 'number') throw new ExprError('需要一个数值，不是真假值');
  return v;
}

const minus = (s) => s.replace(/^-/, '−');

// 界面显示用的舍入；比较与存储始终使用未舍入的原值。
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

// ---------- 定义域 ----------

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
    if (n <= 3) return `${gridOf(p).map(numberText).join('、')}${unit}`;
    return `${numberText(p.min)}、${numberText(Number((p.min + p.step).toPrecision(12)))}、…、${numberText(p.max)}${unit}（步长 ${numberText(p.step)}，共 ${n} 个取值）`;
  }
  return `${numberText(p.min)} 到 ${numberText(p.max)} 之间的${p.kind === 'integer' ? '整数' : '实数'}${unit}`;
}

export function checkDomain(spec, inputs) {
  const problems = [];
  for (const p of spec.parameters) {
    const v = inputs?.[p.name];
    const allowed = `本作品只允许 ${p.name} 取 ${domainText(p)}`;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      problems.push({ name: p.name, message: `${p.name}（${p.label}）需要一个数值。${allowed}` });
      continue;
    }
    const shown = `${p.name} = ${numberText(v)}`;
    if (v < p.min || v > p.max) {
      problems.push({ name: p.name, message: `${shown} 超出定义域：${allowed}` });
    } else if (p.kind === 'integer' && !Number.isInteger(v)) {
      problems.push({ name: p.name, message: `${shown} 不是整数：${allowed}` });
    } else if (p.step) {
      const k = (v - p.min) / p.step;
      if (Math.abs(k - Math.round(k)) > 1e-9) problems.push({ name: p.name, message: `${shown} 不在允许的取值点上：${allowed}` });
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

export function conditionsText(spec, inputs) {
  return spec.parameters
    .map((p) => `${p.name} = ${fmtNum(inputs?.[p.name])}${p.unit ? ` ${p.unit}` : ''}`)
    .join('，');
}

export function outputsText(spec, outputs, names = null) {
  const list = spec.outputs.filter((o) => (names ? names.includes(o.name) : o.primary !== false));
  return list.map((o) => `${o.name} = ${withUnit(outputs?.[o.name], o.unit)}`).join('，');
}

// ---------- 校验并定稿 ----------

const exprMessage = (e) => (e instanceof ExprError ? e.message + (e.pos != null ? `（第 ${e.pos + 1} 个字符附近）` : '') : String(e?.message ?? e));

export function finalizeSpec(draft) {
  const errors = [];
  const err = (path, message) => errors.push({ path, message });
  const s = structuredClone(draft ?? {});
  const text = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
  const arr = (v) => (Array.isArray(v) ? v : []);

  for (const k of ['title', 'question', 'intro', 'derivation', 'license']) s[k] = text(s[k]);
  if (!s.title) err('title', '请填写作品标题');
  if (!s.question) err('question', '请填写开场问题');
  if (!own(VIEWS, s.view)) s.view = 'generic';
  s.runner = s.runner && typeof s.runner === 'object' ? s.runner : { ...RUNNER };
  if (!isRunnerSupported(s.runner)) err('runner', `运行器 ${runnerText(s.runner)} 不受支持，本程序只执行 ${runnerText(RUNNER)}`);

  // 来源
  s.sources = arr(s.sources);
  const sourceIds = new Set();
  s.sources.forEach((src, i) => {
    for (const k of ['id', 'title', 'authors', 'year', 'url', 'locator', 'excerpt', 'excerptNote']) src[k] = text(src[k]);
    if (!src.id || sourceIds.has(src.id)) err(`sources.${i}.id`, '来源标识缺失或重复');
    sourceIds.add(src.id);
    if (!own(SOURCE_KINDS, src.kind)) err(`sources.${i}.kind`, '请选择来源类型');
    if (!src.title) err(`sources.${i}.title`, '请填写原文题名');
    if (!src.authors) err(`sources.${i}.authors`, '请填写作者');
    if (src.url && !/^https?:\/\//i.test(src.url)) err(`sources.${i}.url`, '链接需以 http:// 或 https:// 开头');
  });
  if (!s.sources.length) err('sources', '至少登记一条来源，读者才能回到出处');

  // 假设
  s.assumptions = arr(s.assumptions);
  const assumptionIds = new Set();
  s.assumptions.forEach((a, i) => {
    a.id = text(a.id);
    a.text = text(a.text);
    if (!a.id || assumptionIds.has(a.id)) err(`assumptions.${i}.id`, '假设标识缺失或重复');
    assumptionIds.add(a.id);
    if (!a.text) err(`assumptions.${i}.text`, '请写出这条假设');
  });
  const checkAssumptionRefs = (list, path) => {
    for (const id of arr(list)) if (!assumptionIds.has(id)) err(path, `引用了不存在的假设 ${id}`);
  };

  // 参数
  s.parameters = arr(s.parameters);
  const types = new Map();
  const paramOk = new Map();
  if (!s.parameters.length) err('parameters', '至少需要一个可调参数');
  s.parameters.forEach((p, i) => {
    const at = `parameters.${i}`;
    p.name = text(p.name); p.label = text(p.label); p.unit = text(p.unit); p.note = text(p.note);
    p.assumptionIds = arr(p.assumptionIds);
    let ok = true;
    if (!isIdentifier(p.name)) { err(`${at}.name`, '变量名只能用字母、汉字、数字和下划线，不能以数字开头，也不能是保留字（and、or、not、min、if 等）'); ok = false; }
    else if (types.has(p.name)) { err(`${at}.name`, `变量名“${p.name}”重复了`); ok = false; }
    else types.set(p.name, 'number');
    if (!p.label) err(`${at}.label`, '请填写显示名');
    if (p.kind !== 'integer' && p.kind !== 'real') { err(`${at}.kind`, '请选择整数或实数'); ok = false; }
    for (const k of ['min', 'max', 'baseline']) {
      const v = toNumber(p[k]);
      if (v === null) { err(`${at}.${k}`, '需要一个数值'); ok = false; } else p[k] = v;
    }
    if (text(p.step) === '') p.step = null;
    else {
      const v = toNumber(p.step);
      if (v === null || v <= 0) { err(`${at}.step`, '步长需要是正数，或留空表示不设步长'); ok = false; } else p.step = v;
    }
    if (ok && !(p.min < p.max)) { err(`${at}.max`, '最大值必须大于最小值'); ok = false; }
    if (ok && p.kind === 'integer' && (!Number.isInteger(p.min) || !Number.isInteger(p.max) || (p.step && !Number.isInteger(p.step)))) {
      err(`${at}.kind`, '整数参数的最小值、最大值和步长都必须是整数'); ok = false;
    }
    if (ok && p.step) {
      const k = (p.max - p.min) / p.step;
      if (Math.abs(k - Math.round(k)) > 1e-9) { err(`${at}.step`, '步长要能整除取值范围（最大值 − 最小值）'); ok = false; }
    }
    if (ok) {
      const bad = checkDomain({ parameters: [p] }, { [p.name]: p.baseline });
      if (bad.length) { err(`${at}.baseline`, `基线值不在定义域内：${domainText(p)}`); ok = false; }
    }
    checkAssumptionRefs(p.assumptionIds, `${at}.assumptionIds`);
    paramOk.set(p.name, ok);
  });
  const paramsValid = s.parameters.length > 0 && [...paramOk.values()].every(Boolean) && paramOk.size === s.parameters.length;

  // 输出与公式
  s.outputs = arr(s.outputs);
  const outputNames = [];
  if (!s.outputs.length) err('outputs', '至少需要一个由公式算出的输出');
  s.outputs.forEach((o, i) => {
    const at = `outputs.${i}`;
    o.name = text(o.name); o.label = text(o.label); o.unit = text(o.unit); o.note = text(o.note); o.expr = text(o.expr);
    o.assumptionIds = arr(o.assumptionIds);
    o.primary = o.primary !== false;
    let nameOk = true;
    if (!isIdentifier(o.name)) { err(`${at}.name`, '变量名只能用字母、汉字、数字和下划线，不能以数字开头，也不能是保留字'); nameOk = false; }
    else if (types.has(o.name)) { err(`${at}.name`, `变量名“${o.name}”与已有的参数或输出重复`); nameOk = false; }
    if (!o.label) err(`${at}.label`, '请填写显示名');
    if (!o.expr) err(`${at}.expr`, '请填写公式');
    else {
      try {
        const ast = parse(o.expr);
        for (const dep of dependencies(ast)) {
          if (!types.has(dep)) throw new ExprError(`用到了尚未定义的变量“${dep}”（只能引用参数和排在前面的输出）`);
        }
        if (inferType(ast, (n) => types.get(n)) !== 'number') throw new ExprError('输出必须是数值；真假判断请写在主张的判定式里');
      } catch (e) {
        err(`${at}.expr`, exprMessage(e));
      }
    }
    if (nameOk) { types.set(o.name, 'number'); outputNames.push(o.name); }
    checkAssumptionRefs(o.assumptionIds, `${at}.assumptionIds`);
  });

  const checkPredicate = (src, path) => {
    if (!text(src)) { err(path, '请填写判定式，例如 Δ > 0'); return; }
    try {
      const ast = parse(src);
      if (inferType(ast, (n) => types.get(n)) !== 'boolean') throw new ExprError('判定式必须是比较或逻辑式，结果为真或假');
    } catch (e) {
      err(path, exprMessage(e));
    }
  };

  const readInputs = (map, path) => {
    const out = {};
    let ok = true;
    for (const p of s.parameters) {
      const v = toNumber(map?.[p.name]);
      if (v === null) { err(`${path}.${p.name}`, '需要一个数值'); ok = false; } else out[p.name] = v;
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
        err(`${path}.${name}`, `期望值需要是数字或常数算式（如 16/7）：${exprMessage(e)}`);
      }
    }
    return { expected, expectedText };
  };

  // 对照量（可选）
  const cmp = s.comparison;
  if (!cmp || !text(cmp.output)) s.comparison = null;
  else {
    cmp.output = text(cmp.output); cmp.positive = text(cmp.positive); cmp.negative = text(cmp.negative); cmp.zero = text(cmp.zero);
    if (!outputNames.includes(cmp.output)) err('comparison.output', '对照量必须是上面定义的某个输出');
  }

  // 主张
  s.claims = arr(s.claims);
  const claimIds = new Set();
  if (!s.claims.length) err('claims', '至少写出一条能被检验的主张');
  s.claims.forEach((c, i) => {
    const at = `claims.${i}`;
    for (const k of ['id', 'text', 'predicate', 'quote', 'locator', 'author', 'scope']) c[k] = text(c[k]);
    c.sourceId = text(c.sourceId) || null;
    if (!c.id || claimIds.has(c.id)) err(`${at}.id`, '主张标识缺失或重复');
    claimIds.add(c.id);
    if (!c.text) err(`${at}.text`, '请写出主张（中文转述）');
    if (!own(QUANTIFIERS, c.quantifier)) err(`${at}.quantifier`, '请选择这句话的适用范围');
    if (!own(PROVENANCE, c.provenance)) err(`${at}.provenance`, '请标明这句话是谁的表述');
    if (c.sourceId && !sourceIds.has(c.sourceId)) err(`${at}.sourceId`, '引用了不存在的来源');
    checkPredicate(c.predicate, `${at}.predicate`);
    if (c.quantifier === 'instance') {
      c.at = readInputs(c.at, `${at}.at`);
      const e = readExpected(c.expectedText, c.expected, `${at}.expected`);
      c.expected = e.expected; c.expectedText = e.expectedText;
    } else {
      c.at = null; c.expected = null; c.expectedText = null;
    }
  });

  // 基线
  s.baseline = s.baseline && typeof s.baseline === 'object' ? s.baseline : {};
  if (!own(EVIDENCE_TYPES, s.baseline.evidenceType)) s.baseline.evidenceType = 'model-derivation';
  {
    const e = readExpected(s.baseline.expectedText, s.baseline.expected, 'baseline.expected');
    s.baseline.expected = e.expected; s.baseline.expectedText = e.expectedText;
    if (outputNames.length && !Object.keys(e.expected).length && !errors.some((x) => x.path.startsWith('baseline.expected'))) {
      err('baseline.expected', '请至少为一个输出登记基线的期望值，复验才有对照');
    }
  }

  // 检查点
  s.checkpoints = arr(s.checkpoints);
  const cpIds = new Set();
  s.checkpoints.forEach((k, i) => {
    const at = `checkpoints.${i}`;
    k.id = text(k.id); k.label = text(k.label); k.sourceId = text(k.sourceId) || null;
    if (!k.id || cpIds.has(k.id)) err(`${at}.id`, '检查点标识缺失或重复');
    cpIds.add(k.id);
    if (k.sourceId && !sourceIds.has(k.sourceId)) err(`${at}.sourceId`, '引用了不存在的来源');
    k.inputs = readInputs(k.inputs, `${at}.inputs`);
    const e = readExpected(k.expectedText, k.expected, `${at}.expected`);
    k.expected = e.expected; k.expectedText = e.expectedText;
    if (!Object.keys(e.expected).length && !errors.some((x) => x.path.startsWith(`${at}.expected`))) {
      err(`${at}.expected`, '检查点至少要登记一个期望值');
    }
  });

  // 容差
  s.tolerance = s.tolerance && typeof s.tolerance === 'object' ? s.tolerance : {};
  {
    const v = toNumber(s.tolerance.abs);
    if (v === null || v < 0) err('tolerance.abs', '绝对容差需要是不小于 0 的数，例如 1e-9');
    else s.tolerance.abs = v;
  }

  // 挑战
  s.challenge = s.challenge && typeof s.challenge === 'object' ? s.challenge : {};
  s.challenge.prompt = text(s.challenge.prompt);
  s.challenge.guessPrompt = text(s.challenge.guessPrompt);
  s.challenge.guessOptions = arr(s.challenge.guessOptions);
  if (!s.challenge.prompt) err('challenge.prompt', '请给读者留一道挑战题');
  s.challenge.guessOptions.forEach((g, i) => {
    g.label = text(g.label); g.when = text(g.when);
    if (!g.label) err(`challenge.guessOptions.${i}.label`, '请填写选项文字');
    checkPredicate(g.when, `challenge.guessOptions.${i}.when`);
  });

  return { spec: s, errors };
}

// ---------- 执行 ----------

const compiledCache = new WeakMap();

function compile(spec) {
  let c = compiledCache.get(spec);
  if (c) return c;
  c = {
    outputs: spec.outputs.map((o) => ({ name: o.name, ast: parse(o.expr) })),
    claims: new Map(),
    guess: [],
  };
  compiledCache.set(spec, c);
  return c;
}

function predicateAst(spec, src) {
  const c = compile(spec);
  let ast = c.claims.get(src);
  if (!ast) { ast = parse(src); c.claims.set(src, ast); }
  return ast;
}

// 在本机真实执行一次。返回未舍入的输出与逐条执行轨迹。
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
    result.error = { message: `运行器 ${runnerText(spec.runner)} 不受支持，本程序只执行 ${runnerText(RUNNER)}` };
    return result;
  }
  result.domainErrors = checkDomain(spec, inputs);
  if (result.domainErrors.length) { result.status = 'out-of-domain'; return result; }

  let compiled;
  try {
    compiled = compile(spec);
  } catch (e) {
    result.status = 'exec-error';
    result.error = { message: `表达式无法执行：${exprMessage(e)}` };
    return result;
  }
  const env = new Map(Object.entries(result.inputs));
  for (const o of compiled.outputs) {
    try {
      const value = evaluate(o.ast, env);
      if (typeof value !== 'number') throw new ExprError('输出不是数值');
      if (trace) result.trace.push({ name: o.name, expr: format(o.ast), substituted: format(o.ast, env), value });
      env.set(o.name, value);
      result.outputs[o.name] = value;
    } catch (e) {
      result.status = 'exec-error';
      result.error = { output: o.name, message: `计算 ${o.name} 时出错：${exprMessage(e)}` };
      result.outputs = {};
      return result;
    }
  }
  return result;
}

export function evalPredicate(spec, src, result) {
  const env = new Map([...Object.entries(result.inputs), ...Object.entries(result.outputs)]);
  const v = evaluate(predicateAst(spec, src), env);
  if (typeof v !== 'boolean') throw new ExprError('判定式的结果不是真假值');
  return v;
}

// ---------- 对照与判定 ----------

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
  const label = sign === 0 ? c.zero || '持平' : sign > 0 ? c.positive || `${c.output} 为正` : c.negative || `${c.output} 为负`;
  const unit = spec.outputs.find((o) => o.name === c.output)?.unit ?? '';
  return { sign, label, value, name: c.output, text: `${label}（${c.output} = ${withUnit(value, unit)}）` };
}

export function judgeClaim(spec, claim, result) {
  const base = { claimId: claim.id, quantifier: claim.quantifier };
  if (result.status === 'out-of-domain') {
    return { ...base, code: 'out-of-domain', tone: 'stop', label: '已停止判定', text: `输入超出定义域，已停止判定。${result.domainErrors.map((e) => e.message).join('；')}` };
  }
  if (result.status !== 'ok') {
    return { ...base, code: result.status, tone: 'stop', label: '无法判定', text: `这次运行没有得到结果（${result.error?.message ?? result.status}），无法判定。` };
  }
  let holds;
  try {
    holds = evalPredicate(spec, claim.predicate, result);
  } catch (e) {
    return { ...base, code: 'exec-error', tone: 'stop', label: '无法判定', text: `判定式无法执行：${exprMessage(e)}` };
  }
  const conds = conditionsText(spec, result.inputs);
  const cmp = comparisonState(spec, result.outputs);
  const tol = spec.tolerance?.abs ?? 0;
  const pred = `判定式 ${claim.predicate}`;

  if (claim.quantifier === 'instance') {
    if (inputsEqual(spec, claim.at, result.inputs)) {
      const comparisons = compareOutputs(spec, claim.expected ?? {}, result.outputs);
      const names = comparisons.map((c) => c.name);
      if (comparisons.every((c) => c.pass) && holds) {
        return {
          ...base, code: 'reproduced', tone: 'ok', label: '原样复现', comparisons,
          text: `原样复现：在 ${conds} 下算得 ${outputsText(spec, result.outputs, names.length ? names : null)}，与这句话登记的数值在容差 ${numberText(tol)} 内一致。`,
        };
      }
      const exp = comparisons.map((c) => `${c.name} = ${rawNum(c.recorded)}`).join('，') || `${pred} 为真`;
      const act = comparisons.map((c) => `${c.name} = ${rawNum(c.recomputed)}`).join('，') || `${pred} 为${holds ? '真' : '假'}`;
      return {
        ...base, code: 'baseline-mismatch', tone: 'bad', label: '基线复验不一致', comparisons,
        text: `基线复验不一致：在 ${conds} 下，期望 ${exp}；实测 ${act}。两组数值都已保留，供排查。`,
      };
    }
    const head = `这次运行没有检验这句话——它说的只是 ${conditionsText(spec, claim.at)} 这一例。`;
    const ref = execute(spec, claim.at, { trace: false });
    const refCmp = ref.status === 'ok' ? comparisonState(spec, ref.outputs) : null;
    if (cmp && refCmp) {
      if (cmp.sign === 0) {
        return { ...base, code: 'changed-tie', tone: 'finding', label: '条件已改 · 恰好持平', text: `${head}相对这个基线，条件改为 ${conds} 后${cmp.text}；基线处是${refCmp.text}。` };
      }
      if (cmp.sign !== refCmp.sign) {
        return { ...base, code: 'changed-reversed', tone: 'finding', label: '条件已改 · 方向反转', text: `${head}相对这个基线，条件改为 ${conds} 后方向反转：${cmp.text}；基线处是${refCmp.text}。` };
      }
      return { ...base, code: 'changed-same', tone: 'neutral', label: '条件已改 · 方向不变', text: `${head}相对这个基线，条件改为 ${conds} 后方向不变：${cmp.text}。` };
    }
    return { ...base, code: 'changed', tone: 'neutral', label: '条件已改', text: `${head}在新条件 ${conds} 下，同一${pred} 为${holds ? '真' : '假'}。` };
  }

  if (claim.quantifier === 'exists') {
    if (holds) {
      return { ...base, code: 'witness', tone: 'ok', label: '此处成立 · 提供一例', text: `此处成立：${conds} 就是“存在某种情形”的一例（${pred} 为真${cmp ? `，${cmp.label}` : ''}）。` };
    }
    let known = '';
    const b = execute(spec, baselineInputs(spec), { trace: false });
    try {
      if (b.status === 'ok' && evalPredicate(spec, claim.predicate, b)) known = `已登记的例子仍然有效：${conditionsText(spec, b.inputs)}。`;
    } catch { /* 判定式在基线处不可用时不补充 */ }
    return {
      ...base, code: 'not-here', tone: 'neutral', label: '此处不成立 · 不构成否定',
      text: `此处不成立：在 ${conds} 下${pred} 为假${cmp ? `（${cmp.label}）` : ''}。存在性主张只要求某一处成立，不会因为这一处不成立而被否定。${known}`,
    };
  }

  if (holds) {
    return { ...base, code: 'holds-here', tone: 'neutral', label: '此处成立 · 不构成证明', text: `此处成立（${conds}），但一个输入点不能证明“对域内所有输入”都成立。要下全域结论，请完整枚举定义域或给出推导。` };
  }
  return {
    ...base, code: 'counterexample', tone: 'finding', label: '域内反例',
    text: `域内反例：${conds} 在允许范围内，${pred} 却为假（${cmp ? cmp.text : outputsText(spec, result.outputs)}）。一个反例就足以否定“对域内所有输入”的说法。`,
  };
}

export function judgeAll(spec, result, extraClaims = []) {
  return [...spec.claims, ...extraClaims].map((c) => ({ claim: c, verdict: judgeClaim(spec, c, result) }));
}

// ---------- 定义域枚举与取样 ----------

export function enumerateDomain(spec, cap = 5000) {
  const grids = [];
  for (const p of spec.parameters) {
    const g = gridOf(p);
    if (!g) return { enumerable: false, reason: `参数 ${p.name}（${p.label}）是没有步长的连续量，无法逐点枚举` };
    grids.push(g);
  }
  const count = grids.reduce((n, g) => n * g.length, 1);
  if (count > cap) return { enumerable: false, reason: `定义域共有 ${count} 个取值点，超过了逐点枚举的上限 ${cap}` };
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

export function analyzeEnumeration(spec, en, claim = null) {
  if (!en.enumerable) return { text: en.reason, segments: null, tally: null, conclusion: null };
  const domain = spec.parameters.map((p) => `${p.name} 取 ${domainText(p)}`).join('；');
  const parts = [`完整枚举定义域（${domain}），共 ${en.count} 个点。`];
  let segments = null;
  if (spec.comparison && spec.parameters.length === 1) {
    const p = spec.parameters[0];
    segments = [];
    for (const pt of en.points) {
      const st = pt.status === 'ok' ? comparisonState(spec, pt.outputs) : null;
      const sign = st ? st.sign : null;
      const last = segments[segments.length - 1];
      if (last && last.sign === sign) { last.to = pt.inputs[p.name]; last.count++; }
      else segments.push({ sign, label: st ? st.label : '无结果', from: pt.inputs[p.name], to: pt.inputs[p.name], count: 1 });
    }
    parts.push(
      `${segments.map((s) => `${p.name} = ${fmtNum(s.from)}${s.count > 1 ? `…${fmtNum(s.to)}` : ''}：${s.label}（${s.count} 点）`).join('；')}。`,
    );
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
    parts.push(`判定式 ${claim.predicate} 在 ${tally.holds} 个点为真、${tally.fails} 个点为假。`);
    if (claim.quantifier === 'forall') {
      conclusion = tally.fails === 0 && tally.errors === 0
        ? '在整个定义域上成立（由完整枚举支持）'
        : `在定义域内不成立：有 ${tally.fails} 个反例，例如 ${conditionsText(spec, tally.firstFail ?? {})}`;
    } else if (claim.quantifier === 'exists') {
      conclusion = tally.holds > 0
        ? `成立：定义域内有 ${tally.holds} 个见证，例如 ${conditionsText(spec, tally.firstHold)}`
        : '在整个定义域上找不到任何一例';
    } else {
      conclusion = '这句话只说一个例子，枚举不改变对它的判定';
    }
    parts.push(`对这条主张（${labelOf(QUANTIFIERS, claim.quantifier)}）：${conclusion}。`);
  }
  return { text: parts.join(''), segments, tally, conclusion };
}

// 保存到发现里的紧凑枚举记录（可被第三人逐点复算）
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

// ---------- 独立复验（纯计算部分） ----------

// targets: [{ target:{type,id,label}, inputs, expected, recordedStatus }]
export function verifyTargets(spec, targets) {
  return targets.map((t) => {
    const r = execute(spec, t.inputs);
    const item = { target: t.target, inputs: r.inputs, recorded: t.expected ?? {}, recordedStatus: t.recordedStatus ?? 'ok', recomputed: r.outputs, result: r, comparisons: [], status: 'consistent', message: '' };
    if (r.status === 'unsupported-runner' || r.status === 'exec-error') {
      item.status = r.status;
      item.message = r.error?.message ?? '';
    } else if (r.status === 'out-of-domain') {
      item.status = item.recordedStatus === 'out-of-domain' ? 'consistent' : 'out-of-domain';
      item.message = r.domainErrors.map((e) => e.message).join('；');
    } else if (item.recordedStatus !== 'ok') {
      item.status = 'mismatch';
      item.message = `发行者记录的状态是“${item.recordedStatus}”，本机却算出了结果`;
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
  consistent: '复验一致',
  mismatch: '复验不一致',
  'exec-error': '表达式无法执行',
  'out-of-domain': '输入超出定义域',
  'unsupported-runner': '运行器版本不支持',
  'integrity-failed': '内容校验失败',
};

// ---------- 版本差异 ----------

export function diffSpecs(a, b) {
  const items = [];
  const add = (section, kind, text) => items.push({ section, kind, text });
  const byKey = (list, key) => new Map((list ?? []).map((x) => [x[key], x]));
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

  // 基线输入与参数定义
  const pa = byKey(a.parameters, 'name');
  const pb = byKey(b.parameters, 'name');
  for (const [name, p] of pb) {
    const q = pa.get(name);
    if (!q) { add('参数', 'added', `新增参数 ${name}（${p.label}），取值 ${domainText(p)}，基线 ${fmtNum(p.baseline)}`); continue; }
    if (q.baseline !== p.baseline) add('基线条件', 'changed', `${name}（${p.label}）：${fmtNum(q.baseline)} → ${fmtNum(p.baseline)}${p.unit ? ` ${p.unit}` : ''}`);
    if (domainText(q) !== domainText(p) || q.kind !== p.kind) add('参数', 'changed', `${name} 的定义域：${domainText(q)} → ${domainText(p)}`);
    if (q.label !== p.label || q.unit !== p.unit) add('参数', 'changed', `${name} 的显示名或单位：${q.label}（${q.unit || '无单位'}）→ ${p.label}（${p.unit || '无单位'}）`);
  }
  for (const [name, q] of pa) if (!pb.has(name)) add('参数', 'removed', `删除参数 ${name}（${q.label}）`);
  if (!items.some((i) => i.section === '基线条件')) add('基线条件', 'same', '基线输入未改动');

  // 主张
  const ca = byKey(a.claims, 'id');
  const cb = byKey(b.claims, 'id');
  let claimChanged = false;
  for (const [id, c] of cb) {
    const q = ca.get(id);
    if (!q) { claimChanged = true; add('主张', 'added', `新增主张 ${id}（${labelOf(QUANTIFIERS, c.quantifier)}，${labelOf(PROVENANCE, c.provenance)}${c.author ? `，${c.author}` : ''}）：${c.text}　判定式 ${c.predicate}`); continue; }
    const ch = [];
    if (q.text !== c.text) ch.push(`表述改为“${c.text}”`);
    if (q.quantifier !== c.quantifier) ch.push(`适用范围：${labelOf(QUANTIFIERS, q.quantifier)} → ${labelOf(QUANTIFIERS, c.quantifier)}`);
    if (q.predicate !== c.predicate) ch.push(`判定式：${q.predicate} → ${c.predicate}`);
    if (!same(q.at, c.at)) ch.push('所指条件已改');
    if (!same(q.expected, c.expected)) ch.push('登记的数值已改');
    if (q.scope !== c.scope) ch.push('适用条件说明已改');
    if (ch.length) { claimChanged = true; add('主张', 'changed', `主张 ${id}：${ch.join('；')}`); }
  }
  for (const [id, q] of ca) if (!cb.has(id)) { claimChanged = true; add('主张', 'removed', `删除主张 ${id}：${q.text}`); }
  if (!claimChanged) add('主张', 'same', `主张范围未改动（${b.claims.length} 条逐字相同）`);

  // 假设
  const aa = byKey(a.assumptions, 'id');
  const ab = byKey(b.assumptions, 'id');
  let assumptionChanged = false;
  for (const [id, x] of ab) {
    const q = aa.get(id);
    if (!q) { assumptionChanged = true; add('假设', 'added', `新增假设 ${id}：${x.text}`); }
    else if (q.text !== x.text) { assumptionChanged = true; add('假设', 'changed', `假设 ${id} 改为：${x.text}`); }
  }
  for (const [id, q] of aa) if (!ab.has(id)) { assumptionChanged = true; add('假设', 'removed', `删除假设 ${id}：${q.text}`); }
  if (!assumptionChanged) add('假设', 'same', `假设未改动（${b.assumptions.length} 条）`);

  // 公式与程序
  const oa = byKey(a.outputs, 'name');
  const ob = byKey(b.outputs, 'name');
  let programChanged = false;
  for (const [name, o] of ob) {
    const q = oa.get(name);
    if (!q) { programChanged = true; add('公式与程序', 'added', `新增输出 ${name} = ${o.expr}`); }
    else if (q.expr !== o.expr) { programChanged = true; add('公式与程序', 'changed', `${name} 的公式：${q.expr} → ${o.expr}`); }
    else if (q.unit !== o.unit || q.label !== o.label) { programChanged = true; add('公式与程序', 'changed', `${name} 的显示名或单位已改`); }
  }
  for (const [name, q] of oa) if (!ob.has(name)) { programChanged = true; add('公式与程序', 'removed', `删除输出 ${name} = ${q.expr}`); }
  if (!same(a.runner, b.runner)) { programChanged = true; add('公式与程序', 'changed', `运行器：${runnerText(a.runner)} → ${runnerText(b.runner)}`); }
  if ((a.tolerance?.abs ?? null) !== (b.tolerance?.abs ?? null)) { programChanged = true; add('公式与程序', 'changed', `绝对容差：${rawNum(a.tolerance?.abs)} → ${rawNum(b.tolerance?.abs)}`); }
  if (!same(a.comparison, b.comparison)) { programChanged = true; add('公式与程序', 'changed', '对照量的定义已改'); }
  if (!programChanged) add('公式与程序', 'same', `公式与程序未改动（${b.outputs.length} 条表达式逐字相同，运行器 ${runnerText(b.runner)}）`);

  // 登记的结果
  if (!same(a.baseline?.expected, b.baseline?.expected)) {
    const fmtExp = (e) => Object.entries(e ?? {}).map(([k, v]) => `${k} = ${fmtNum(v)}`).join('，') || '（无）';
    add('登记的结果', 'changed', `基线期望值：${fmtExp(a.baseline?.expected)} → ${fmtExp(b.baseline?.expected)}`);
  }
  if (!same(a.checkpoints, b.checkpoints)) add('登记的结果', 'changed', `检查点：${a.checkpoints?.length ?? 0} 个 → ${b.checkpoints?.length ?? 0} 个（内容有改动）`);

  // 来源与文字
  if (!same(a.sources, b.sources)) add('来源', 'changed', '来源登记有改动');
  else add('来源', 'same', `来源未改动（${b.sources.length} 条）`);
  const words = [];
  if (a.title !== b.title) words.push(`标题改为《${b.title}》`);
  if (a.question !== b.question) words.push('开场问题已改');
  if (!same(a.challenge, b.challenge)) words.push('挑战题已改');
  if (a.intro !== b.intro || a.derivation !== b.derivation || a.license !== b.license) words.push('导语、推导或许可说明已改');
  if (a.view !== b.view) words.push('展示视图已改');
  if (words.length) add('文字', 'changed', words.join('；'));
  return items;
}
