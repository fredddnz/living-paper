// Restricted expression language lp-expr v1.
// It has: numbers, named variables, arithmetic, comparisons, logic and a short whitelist of functions.
// It does not have: assignment, loops, member access, strings, arbitrary JavaScript, network access or commands.
// The "program" inside an imported work is only ever read by this interpreter, which never calls eval or Function.

export const RUNNER = Object.freeze({ language: 'lp-expr', version: 1 });
export const MAX_EXPR_LENGTH = 400;
const MAX_DEPTH = 40;

export class ExprError extends Error {
  constructor(message, pos = null) {
    super(message);
    this.name = 'ExprError';
    this.pos = pos;
  }
}

// Typographic aliases people paste from papers or type on other keyboards.
const ALIASES = Object.assign(Object.create(null), {
  '×': '*', '·': '*', '÷': '/', '−': '-', '–': '-',
  '≤': '<=', '≥': '>=', '≠': '!=',
  '\uFF08': '(', '\uFF09': ')', '\uFF0C': ',', // full-width parentheses and comma
});

const KEYWORDS = new Set(['and', 'or', 'not', 'true', 'false']);

function finite(v, pos) {
  if (!Number.isFinite(v)) throw new ExprError('The result is not a finite number (division by zero, overflow, or undefined)', pos);
  return v;
}

// A null-prototype table: names such as "toString" or "constructor" are never mistaken for functions.
const FUNCS = Object.assign(Object.create(null), {
  min: { min: 2, max: Infinity, ret: 'number', fn: (...a) => Math.min(...a) },
  max: { min: 2, max: Infinity, ret: 'number', fn: (...a) => Math.max(...a) },
  abs: { min: 1, max: 1, ret: 'number', fn: Math.abs },
  sqrt: {
    min: 1, max: 1, ret: 'number',
    fn: (x) => { if (x < 0) throw new ExprError('sqrt needs a non-negative argument'); return Math.sqrt(x); },
  },
  floor: { min: 1, max: 1, ret: 'number', fn: Math.floor },
  ceil: { min: 1, max: 1, ret: 'number', fn: Math.ceil },
  round: { min: 1, max: 1, ret: 'number', fn: Math.round },
  exp: { min: 1, max: 1, ret: 'number', fn: Math.exp },
  ln: {
    min: 1, max: 1, ret: 'number',
    fn: (x) => { if (x <= 0) throw new ExprError('ln needs a positive argument'); return Math.log(x); },
  },
  log10: {
    min: 1, max: 1, ret: 'number',
    fn: (x) => { if (x <= 0) throw new ExprError('log10 needs a positive argument'); return Math.log10(x); },
  },
  // near(a, b, tol): |a − b| ≤ tol
  near: { min: 3, max: 3, ret: 'boolean', fn: (a, b, tol) => Math.abs(a - b) <= tol },
});

export const FUNCTION_NAMES = Object.freeze([...Object.keys(FUNCS), 'if']);
export const RESERVED = new Set([...KEYWORDS, ...FUNCTION_NAMES]);

const RE_NUM = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const RE_ID = /[\p{L}_][\p{L}\p{N}_]*/uy;
const RE_OP = /<=|>=|==|!=|&&|\|\||[-+*/^()<>,!]/y;

export function isIdentifier(name) {
  return typeof name === 'string' && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) && !RESERVED.has(name);
}

function tokenize(src) {
  if (typeof src !== 'string') throw new ExprError('An expression must be text');
  if (!src.trim()) throw new ExprError('The expression is empty');
  if (src.length > MAX_EXPR_LENGTH) throw new ExprError(`The expression is too long (limit: ${MAX_EXPR_LENGTH} characters)`);
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ALIASES[ch]) { tokens.push({ type: 'op', value: ALIASES[ch], pos: i }); i++; continue; }
    RE_NUM.lastIndex = i;
    let m = RE_NUM.exec(src);
    if (m) {
      tokens.push({ type: 'num', value: Number(m[0]), raw: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    RE_ID.lastIndex = i;
    m = RE_ID.exec(src);
    if (m) {
      const word = m[0];
      if (word === 'and' || word === 'or' || word === 'not') tokens.push({ type: 'op', value: word, pos: i });
      else if (word === 'true' || word === 'false') tokens.push({ type: 'bool', value: word === 'true', pos: i });
      else tokens.push({ type: 'id', value: word, pos: i });
      i += word.length;
      continue;
    }
    RE_OP.lastIndex = i;
    m = RE_OP.exec(src);
    if (m) {
      let op = m[0];
      if (op === '&&') op = 'and';
      else if (op === '||') op = 'or';
      else if (op === '!') op = 'not';
      tokens.push({ type: 'op', value: op, pos: i });
      i += m[0].length;
      continue;
    }
    if (ch === '=') throw new ExprError('A single "=" is not allowed: write "==" to compare; assignment is not supported', i);
    throw new ExprError(
      `Unrecognised character "${ch}". Only restricted formulas are interpreted: numbers, defined variables, + - * / ^, comparisons, and "and" / "or" / "not"`,
      i,
    );
  }
  return tokens;
}

const CMP_OPS = new Set(['<', '<=', '>', '>=', '==', '!=']);

export function parse(src) {
  const tokens = tokenize(src);
  let p = 0;
  let depth = 0;
  const peek = () => tokens[p];
  const isOp = (v) => tokens[p] && tokens[p].type === 'op' && tokens[p].value === v;
  const endPos = src.length;

  function enter() {
    if (++depth > MAX_DEPTH) throw new ExprError('The expression is nested too deeply');
  }
  function parseOr() {
    let a = parseAnd();
    while (isOp('or')) { const t = tokens[p++]; a = { t: 'bin', op: 'or', a, b: parseAnd(), pos: t.pos }; }
    return a;
  }
  function parseAnd() {
    let a = parseNot();
    while (isOp('and')) { const t = tokens[p++]; a = { t: 'bin', op: 'and', a, b: parseNot(), pos: t.pos }; }
    return a;
  }
  function parseNot() {
    if (isOp('not')) {
      const t = tokens[p++];
      enter();
      const a = parseNot();
      depth--;
      return { t: 'un', op: 'not', a, pos: t.pos };
    }
    return parseCmp();
  }
  function parseCmp() {
    const a = parseAdd();
    const t = peek();
    if (t && t.type === 'op' && CMP_OPS.has(t.value)) {
      p++;
      const b = parseAdd();
      const next = peek();
      if (next && next.type === 'op' && CMP_OPS.has(next.value)) {
        throw new ExprError('Comparisons cannot be chained (a < b < c); join two comparisons with "and"', next.pos);
      }
      return { t: 'bin', op: t.value, a, b, pos: t.pos };
    }
    return a;
  }
  function parseAdd() {
    let a = parseMul();
    while (isOp('+') || isOp('-')) { const t = tokens[p++]; a = { t: 'bin', op: t.value, a, b: parseMul(), pos: t.pos }; }
    return a;
  }
  function parseMul() {
    let a = parseUnary();
    while (isOp('*') || isOp('/')) { const t = tokens[p++]; a = { t: 'bin', op: t.value, a, b: parseUnary(), pos: t.pos }; }
    return a;
  }
  function parseUnary() {
    if (isOp('-')) {
      const t = tokens[p++];
      enter();
      const a = parseUnary();
      depth--;
      return { t: 'un', op: '-', a, pos: t.pos };
    }
    if (isOp('+')) { p++; return parseUnary(); }
    return parsePow();
  }
  function parsePow() {
    const a = parseAtom();
    if (isOp('^')) {
      const t = tokens[p++];
      enter();
      const b = parseUnary();
      depth--;
      return { t: 'bin', op: '^', a, b, pos: t.pos };
    }
    return a;
  }
  function parseAtom() {
    const t = peek();
    if (!t) throw new ExprError('The expression stops here; something is missing', endPos);
    if (t.type === 'num') { p++; return { t: 'num', v: t.value, raw: t.raw, pos: t.pos }; }
    if (t.type === 'bool') { p++; return { t: 'bool', v: t.value, pos: t.pos }; }
    if (t.type === 'id') {
      p++;
      if (isOp('(')) {
        p++;
        enter();
        const args = [];
        if (!isOp(')')) {
          args.push(parseOr());
          while (isOp(',')) { p++; args.push(parseOr()); }
        }
        if (!isOp(')')) throw new ExprError(`Function ${t.value}( is missing its closing parenthesis`, peek() ? peek().pos : endPos);
        p++;
        depth--;
        if (t.value !== 'if' && !FUNCS[t.value]) {
          throw new ExprError(`Unsupported function "${t.value}". Available functions: ${FUNCTION_NAMES.join(', ')}`, t.pos);
        }
        const spec = t.value === 'if' ? { min: 3, max: 3 } : FUNCS[t.value];
        if (args.length < spec.min || args.length > spec.max) {
          throw new ExprError(`Wrong number of arguments for ${t.value}`, t.pos);
        }
        return { t: 'call', name: t.value, args, pos: t.pos };
      }
      if (FUNCS[t.value] || t.value === 'if') throw new ExprError(`"${t.value}" is a function name and must be followed by parentheses`, t.pos);
      return { t: 'var', name: t.value, pos: t.pos };
    }
    if (t.type === 'op' && t.value === '(') {
      p++;
      enter();
      const e = parseOr();
      depth--;
      if (!isOp(')')) throw new ExprError('Missing closing parenthesis', peek() ? peek().pos : endPos);
      p++;
      return e;
    }
    throw new ExprError(`Unexpected "${t.value}" here`, t.pos);
  }

  const ast = parseOr();
  if (p < tokens.length) {
    const t = tokens[p];
    const prev = tokens[p - 1];
    if ((t.type === 'id' || t.type === 'num' || (t.type === 'op' && t.value === '(')) && prev) {
      throw new ExprError(`Missing operator before "${t.raw ?? t.value}" (write multiplication explicitly, for example 2*N)`, t.pos);
    }
    throw new ExprError(`Unexpected extra content "${t.raw ?? t.value}"`, t.pos);
  }
  return ast;
}

function envHas(env, name) {
  return env instanceof Map ? env.has(name) : Object.prototype.hasOwnProperty.call(env, name);
}
function envGet(env, name) {
  return env instanceof Map ? env.get(name) : env[name];
}

function needNumber(v, pos) {
  if (typeof v !== 'number') throw new ExprError('A number is needed here, but this is a true/false value', pos);
  return v;
}
function needBool(v, pos) {
  if (typeof v !== 'boolean') throw new ExprError('A true/false value (a comparison or logic) is needed here, but this is a number', pos);
  return v;
}

export function evaluate(ast, env) {
  switch (ast.t) {
    case 'num': return ast.v;
    case 'bool': return ast.v;
    case 'var':
      if (!envHas(env, ast.name)) throw new ExprError(`Variable "${ast.name}" is not defined`, ast.pos);
      return envGet(env, ast.name);
    case 'un':
      if (ast.op === '-') return finite(-needNumber(evaluate(ast.a, env), ast.pos), ast.pos);
      return !needBool(evaluate(ast.a, env), ast.pos);
    case 'bin': {
      if (ast.op === 'and') return needBool(evaluate(ast.a, env), ast.pos) && needBool(evaluate(ast.b, env), ast.pos);
      if (ast.op === 'or') return needBool(evaluate(ast.a, env), ast.pos) || needBool(evaluate(ast.b, env), ast.pos);
      const a = needNumber(evaluate(ast.a, env), ast.pos);
      const b = needNumber(evaluate(ast.b, env), ast.pos);
      switch (ast.op) {
        case '+': return finite(a + b, ast.pos);
        case '-': return finite(a - b, ast.pos);
        case '*': return finite(a * b, ast.pos);
        case '/':
          if (b === 0) throw new ExprError('Division by zero', ast.pos);
          return finite(a / b, ast.pos);
        case '^': return finite(Math.pow(a, b), ast.pos);
        case '<': return a < b;
        case '<=': return a <= b;
        case '>': return a > b;
        case '>=': return a >= b;
        case '==': return a === b;
        case '!=': return a !== b;
        default: throw new ExprError(`Unknown operator ${ast.op}`, ast.pos);
      }
    }
    case 'call': {
      if (ast.name === 'if') {
        const c = needBool(evaluate(ast.args[0], env), ast.pos);
        return evaluate(c ? ast.args[1] : ast.args[2], env);
      }
      const f = FUNCS[ast.name];
      const args = ast.args.map((x) => needNumber(evaluate(x, env), ast.pos));
      const v = f.fn(...args);
      return typeof v === 'number' ? finite(v, ast.pos) : v;
    }
    default:
      throw new ExprError('Cannot interpret this syntax node');
  }
}

// Static type check. typeOfVar(name) returns 'number' | 'boolean' | undefined.
export function inferType(ast, typeOfVar) {
  switch (ast.t) {
    case 'num': return 'number';
    case 'bool': return 'boolean';
    case 'var': {
      const ty = typeOfVar(ast.name);
      if (!ty) throw new ExprError(`Variable "${ast.name}" is not defined`, ast.pos);
      return ty;
    }
    case 'un': {
      const ty = inferType(ast.a, typeOfVar);
      if (ast.op === '-') {
        if (ty !== 'number') throw new ExprError('A minus sign can only be applied to a number', ast.pos);
        return 'number';
      }
      if (ty !== 'boolean') throw new ExprError('"not" can only be applied to a comparison or logic result', ast.pos);
      return 'boolean';
    }
    case 'bin': {
      const ta = inferType(ast.a, typeOfVar);
      const tb = inferType(ast.b, typeOfVar);
      if (ast.op === 'and' || ast.op === 'or') {
        if (ta !== 'boolean' || tb !== 'boolean') throw new ExprError(`Both sides of "${ast.op}" must be comparisons or logic results`, ast.pos);
        return 'boolean';
      }
      if (ta !== 'number' || tb !== 'number') throw new ExprError(`Both sides of ${ast.op} must be numbers`, ast.pos);
      return CMP_OPS.has(ast.op) ? 'boolean' : 'number';
    }
    case 'call': {
      if (ast.name === 'if') {
        if (inferType(ast.args[0], typeOfVar) !== 'boolean') throw new ExprError('The first argument of if must be a condition', ast.pos);
        const t1 = inferType(ast.args[1], typeOfVar);
        const t2 = inferType(ast.args[2], typeOfVar);
        if (t1 !== t2) throw new ExprError('The two results of if must both be numbers or both be true/false values', ast.pos);
        return t1;
      }
      for (const a of ast.args) {
        if (inferType(a, typeOfVar) !== 'number') throw new ExprError(`The arguments of ${ast.name} must be numbers`, ast.pos);
      }
      return FUNCS[ast.name].ret;
    }
    default:
      throw new ExprError('Cannot interpret this syntax node');
  }
}

export function dependencies(ast, out = new Set()) {
  switch (ast.t) {
    case 'var': out.add(ast.name); break;
    case 'un': dependencies(ast.a, out); break;
    case 'bin': dependencies(ast.a, out); dependencies(ast.b, out); break;
    case 'call': ast.args.forEach((a) => dependencies(a, out)); break;
    default: break;
  }
  return out;
}

const PREC = { or: 1, and: 2, '<': 4, '<=': 4, '>': 4, '>=': 4, '==': 4, '!=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '^': 8 };

export function numberText(v) {
  return Object.is(v, -0) ? '0' : String(v);
}

// Normalised text of an expression. With subst (a Map or object), variables are replaced by the values actually used.
export function format(ast, subst = null) {
  return fmt(ast, 0, subst);
}

function fmt(n, parentPrec, subst) {
  switch (n.t) {
    case 'num': return n.raw ?? numberText(n.v);
    case 'bool': return n.v ? 'true' : 'false';
    case 'var': {
      if (subst && envHas(subst, n.name)) {
        const v = envGet(subst, n.name);
        if (typeof v === 'number') return v < 0 ? `(${numberText(v)})` : numberText(v);
        return String(v);
      }
      return n.name;
    }
    case 'un': {
      if (n.op === '-') {
        const s = `-${fmt(n.a, 7, subst)}`;
        return parentPrec > 7 ? `(${s})` : s;
      }
      const s = `not ${fmt(n.a, 3, subst)}`;
      return parentPrec > 3 ? `(${s})` : s;
    }
    case 'bin': {
      const p = PREC[n.op];
      let left;
      let right;
      if (n.op === '^') { left = fmt(n.a, p + 1, subst); right = fmt(n.b, p, subst); }
      else if (p === 4) { left = fmt(n.a, p + 1, subst); right = fmt(n.b, p + 1, subst); }
      else { left = fmt(n.a, p, subst); right = fmt(n.b, p + 1, subst); }
      const s = n.op === '^' ? `${left}^${right}` : `${left} ${n.op} ${right}`;
      return p < parentPrec ? `(${s})` : s;
    }
    case 'call':
      return `${n.name}(${n.args.map((a) => fmt(a, 0, subst)).join(', ')})`;
    default:
      return '?';
  }
}
