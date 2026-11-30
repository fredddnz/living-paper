// 受限表达式语言 lp-expr v1
// 只有：数字、已命名的变量、算术、比较、逻辑、少数白名单函数。
// 没有：赋值、循环、成员访问、字符串、任意 JavaScript、网络或命令。
// 外部作品里的"程序"只会被这个解释器读取；解释器从不调用 eval / Function。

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

const ALIASES = Object.assign(Object.create(null), {
  '×': '*', '·': '*', '÷': '/', '−': '-', '–': '-',
  '≤': '<=', '≥': '>=', '≠': '!=', '（': '(', '）': ')', '，': ',',
});

const KEYWORDS = new Set(['and', 'or', 'not', 'true', 'false']);

function finite(v, pos) {
  if (!Number.isFinite(v)) throw new ExprError('计算结果不是有限数（除以零、溢出或无定义）', pos);
  return v;
}

const FUNCS = Object.assign(Object.create(null), {
  min: { min: 2, max: Infinity, args: 'number', ret: 'number', fn: (...a) => Math.min(...a) },
  max: { min: 2, max: Infinity, args: 'number', ret: 'number', fn: (...a) => Math.max(...a) },
  abs: { min: 1, max: 1, args: 'number', ret: 'number', fn: Math.abs },
  sqrt: {
    min: 1, max: 1, args: 'number', ret: 'number',
    fn: (x) => { if (x < 0) throw new ExprError('sqrt 的参数不能为负'); return Math.sqrt(x); },
  },
  floor: { min: 1, max: 1, args: 'number', ret: 'number', fn: Math.floor },
  ceil: { min: 1, max: 1, args: 'number', ret: 'number', fn: Math.ceil },
  round: { min: 1, max: 1, args: 'number', ret: 'number', fn: Math.round },
  exp: { min: 1, max: 1, args: 'number', ret: 'number', fn: Math.exp },
  ln: {
    min: 1, max: 1, args: 'number', ret: 'number',
    fn: (x) => { if (x <= 0) throw new ExprError('ln 的参数必须为正'); return Math.log(x); },
  },
  log10: {
    min: 1, max: 1, args: 'number', ret: 'number',
    fn: (x) => { if (x <= 0) throw new ExprError('log10 的参数必须为正'); return Math.log10(x); },
  },
  // near(a, b, tol)：|a − b| ≤ tol
  near: { min: 3, max: 3, args: 'number', ret: 'boolean', fn: (a, b, tol) => Math.abs(a - b) <= tol },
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
  if (typeof src !== 'string') throw new ExprError('表达式必须是文本');
  if (!src.trim()) throw new ExprError('表达式是空的');
  if (src.length > MAX_EXPR_LENGTH) throw new ExprError(`表达式太长（上限 ${MAX_EXPR_LENGTH} 个字符）`);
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
    if (ch === '=') throw new ExprError('单个 = 不是合法运算：比较请写 ==，本格式不支持赋值', i);
    throw new ExprError(
      `不认识的字符“${ch}”。这里只解释受限算式：数字、已定义的变量、+ - * / ^、比较和 and / or / not`,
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
    if (++depth > MAX_DEPTH) throw new ExprError('表达式嵌套太深');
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
        throw new ExprError('不能连写比较（如 a < b < c），请用 and 连接两个比较', next.pos);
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
    if (!t) throw new ExprError('表达式在这里中断了，后面还缺内容', endPos);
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
        if (!isOp(')')) throw new ExprError(`函数 ${t.value}( 缺少右括号`, peek() ? peek().pos : endPos);
        p++;
        depth--;
        if (t.value !== 'if' && !FUNCS[t.value]) {
          throw new ExprError(`不支持函数“${t.value}”。可用函数：${FUNCTION_NAMES.join('、')}`, t.pos);
        }
        const spec = t.value === 'if' ? { min: 3, max: 3 } : FUNCS[t.value];
        if (args.length < spec.min || args.length > spec.max) {
          throw new ExprError(`函数 ${t.value} 的参数个数不对`, t.pos);
        }
        return { t: 'call', name: t.value, args, pos: t.pos };
      }
      if (FUNCS[t.value] || t.value === 'if') throw new ExprError(`“${t.value}”是函数名，后面要跟括号`, t.pos);
      return { t: 'var', name: t.value, pos: t.pos };
    }
    if (t.type === 'op' && t.value === '(') {
      p++;
      enter();
      const e = parseOr();
      depth--;
      if (!isOp(')')) throw new ExprError('缺少右括号', peek() ? peek().pos : endPos);
      p++;
      return e;
    }
    throw new ExprError(`这里不该出现“${t.value}”`, t.pos);
  }

  const ast = parseOr();
  if (p < tokens.length) {
    const t = tokens[p];
    const prev = tokens[p - 1];
    if ((t.type === 'id' || t.type === 'num' || (t.type === 'op' && t.value === '(')) && prev) {
      throw new ExprError(`“${t.raw ?? t.value}”前面缺少运算符（乘法要写出 *，例如 2*N）`, t.pos);
    }
    throw new ExprError(`多出了无法解释的内容“${t.raw ?? t.value}”`, t.pos);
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
  if (typeof v !== 'number') throw new ExprError('这里需要数值，却得到了真假值', pos);
  return v;
}
function needBool(v, pos) {
  if (typeof v !== 'boolean') throw new ExprError('这里需要真假值（比较或逻辑），却得到了数值', pos);
  return v;
}

export function evaluate(ast, env) {
  switch (ast.t) {
    case 'num': return ast.v;
    case 'bool': return ast.v;
    case 'var':
      if (!envHas(env, ast.name)) throw new ExprError(`变量“${ast.name}”没有定义`, ast.pos);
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
          if (b === 0) throw new ExprError('除以零', ast.pos);
          return finite(a / b, ast.pos);
        case '^': return finite(Math.pow(a, b), ast.pos);
        case '<': return a < b;
        case '<=': return a <= b;
        case '>': return a > b;
        case '>=': return a >= b;
        case '==': return a === b;
        case '!=': return a !== b;
        default: throw new ExprError(`未知运算 ${ast.op}`, ast.pos);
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
      throw new ExprError('无法解释的语法节点');
  }
}

// 静态类型检查：typeOfVar(name) 返回 'number' | 'boolean' | undefined
export function inferType(ast, typeOfVar) {
  switch (ast.t) {
    case 'num': return 'number';
    case 'bool': return 'boolean';
    case 'var': {
      const ty = typeOfVar(ast.name);
      if (!ty) throw new ExprError(`变量“${ast.name}”没有定义`, ast.pos);
      return ty;
    }
    case 'un': {
      const ty = inferType(ast.a, typeOfVar);
      if (ast.op === '-') {
        if (ty !== 'number') throw new ExprError('负号只能用于数值', ast.pos);
        return 'number';
      }
      if (ty !== 'boolean') throw new ExprError('not 只能用于比较或逻辑的结果', ast.pos);
      return 'boolean';
    }
    case 'bin': {
      const ta = inferType(ast.a, typeOfVar);
      const tb = inferType(ast.b, typeOfVar);
      if (ast.op === 'and' || ast.op === 'or') {
        if (ta !== 'boolean' || tb !== 'boolean') throw new ExprError(`${ast.op} 两侧都必须是比较或逻辑的结果`, ast.pos);
        return 'boolean';
      }
      if (ta !== 'number' || tb !== 'number') throw new ExprError(`运算 ${ast.op} 两侧都必须是数值`, ast.pos);
      return CMP_OPS.has(ast.op) ? 'boolean' : 'number';
    }
    case 'call': {
      if (ast.name === 'if') {
        if (inferType(ast.args[0], typeOfVar) !== 'boolean') throw new ExprError('if 的第一个参数必须是条件', ast.pos);
        const t1 = inferType(ast.args[1], typeOfVar);
        const t2 = inferType(ast.args[2], typeOfVar);
        if (t1 !== t2) throw new ExprError('if 的两个结果必须同为数值或同为真假值', ast.pos);
        return t1;
      }
      for (const a of ast.args) {
        if (inferType(a, typeOfVar) !== 'number') throw new ExprError(`函数 ${ast.name} 的参数必须是数值`, ast.pos);
      }
      return FUNCS[ast.name].ret;
    }
    default:
      throw new ExprError('无法解释的语法节点');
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

// 规范化输出。传入 subst（Map 或对象）时，把变量替换成本次实际取值。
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
