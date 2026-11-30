// Animated pictures bound to the model of a work. Pure functions, no DOM.
//
// A picture never carries code. It names one kind of drawing and gives expressions in the
// restricted language, over the parameters and outputs of the work. The drawing code is part of
// this application; every number a picture shows is computed live by the same interpreter as the
// rest of the work, so a picture can be re-run and checked exactly like a result table.
import { parse, evaluate, dependencies, inferType, ExprError } from './expr.js';

export const VISUAL_KINDS = {
  bars: 'Bars: compare a few quantities',
  race: 'Race: which one finishes first',
  dots: 'Dots: so many out of a hundred',
  gauge: 'Gauge: one quantity on a scale',
  balance: 'Balance: two quantities weighed against each other',
  parts: 'Parts of a whole',
  steps: 'Steps: how the method goes',
};
export const RACE_BETTER = {
  lower: 'The smaller value finishes first (times, costs)',
  higher: 'The larger value gets further (speeds, scores)',
};
export const MAX_VISUALS = 6;
// how many items each kind takes: [fewest, most]
export const ITEM_LIMITS = { bars: [1, 6], race: [2, 4], balance: [2, 2], parts: [2, 6], steps: [2, 7] };
const TEXT_LIMITS = { title: 90, unit: 24, label: 48, note: 200, icon: 16 };

const own = (table, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
const text = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const clip = (v, max) => text(v).slice(0, max);
// an icon is a short piece of text, normally one emoji; control characters and markup are dropped
const icon = (v) => clip(v, TEXT_LIMITS.icon).replace(/[\u0000-\u001f<>&"']/g, '');

const exprMessage = (e) => (e instanceof ExprError ? e.message : String(e?.message ?? e));

// Normalises spec.visuals. A work without pictures keeps no "visuals" key at all, so a work
// published before pictures existed passes through unchanged.
// names: the variable names a picture may use (parameters and outputs), as a Map or a Set.
export function finalizeVisuals(s, err, { names, toNumber }) {
  const raw = Array.isArray(s.visuals) ? s.visuals : [];
  if (!raw.length) { delete s.visuals; return; }
  if (raw.length > MAX_VISUALS) err('visuals', `A work can have at most ${MAX_VISUALS} pictures`);
  const ids = new Set();
  const number = (src, path, { required = true } = {}) => {
    const value = typeof src === 'number' ? String(src) : text(src);
    if (!value) { if (required) err(path, 'Enter a number or a formula over the parameters and outputs'); return ''; }
    try {
      const ast = parse(value);
      for (const dep of dependencies(ast)) if (!names.has(dep)) throw new ExprError(`Uses "${dep}", which is not a parameter or an output of this work`);
      if (inferType(ast, () => 'number') !== 'number') throw new ExprError('A picture needs a number here, not a true/false test');
    } catch (e) {
      err(path, exprMessage(e));
    }
    return value;
  };

  s.visuals = raw.map((v, i) => {
    const at = `visuals.${i}`;
    const out = { id: text(v?.id), kind: text(v?.kind), title: clip(v?.title, TEXT_LIMITS.title), unit: clip(v?.unit, TEXT_LIMITS.unit) };
    if (!out.id || ids.has(out.id)) err(`${at}.id`, 'Picture id is missing or duplicated');
    ids.add(out.id);
    if (!own(VISUAL_KINDS, out.kind)) { err(`${at}.kind`, 'Choose what kind of picture this is'); return out; }

    if (own(ITEM_LIMITS, out.kind)) {
      const [fewest, most] = ITEM_LIMITS[out.kind];
      const items = Array.isArray(v.items) ? v.items : [];
      if (items.length < fewest || items.length > most) {
        err(`${at}.items`, fewest === most ? `This picture needs exactly ${fewest} items` : `This picture needs ${fewest} to ${most} items`);
      }
      out.items = items.map((it, k) => {
        const item = { label: clip(it?.label, TEXT_LIMITS.label) };
        if (!item.label) err(`${at}.items.${k}.label`, 'Give this item a short label');
        if (out.kind === 'steps') item.note = clip(it?.note, TEXT_LIMITS.note);
        else item.value = number(it?.value, `${at}.items.${k}.value`);
        const ic = icon(it?.icon);
        if (ic) item.icon = ic;
        if (out.kind !== 'steps' && text(it?.note)) item.note = clip(it.note, TEXT_LIMITS.note);
        return item;
      });
    }
    if (out.kind === 'bars' && text(v.highlight)) out.highlight = number(v.highlight, `${at}.highlight`);
    if (out.kind === 'race') {
      out.better = own(RACE_BETTER, text(v.better)) ? text(v.better) : 'lower';
    }
    if (out.kind === 'dots') {
      out.value = number(v.value, `${at}.value`);
      const total = text(v.total) === '' ? 100 : toNumber(v.total);
      if (!Number.isInteger(total) || total < 10 || total > 400) err(`${at}.total`, 'The number of dots must be a whole number from 10 to 400');
      out.total = total;
      const ic = icon(v.icon);
      if (ic) out.icon = ic;
      out.filledLabel = clip(v.filledLabel, TEXT_LIMITS.label);
      out.emptyLabel = clip(v.emptyLabel, TEXT_LIMITS.label);
    }
    if (out.kind === 'gauge') {
      out.value = number(v.value, `${at}.value`);
      out.min = number(v.min, `${at}.min`);
      out.max = number(v.max, `${at}.max`);
    }
    return out;
  });
}

export const visualIds = (spec) => new Set((spec?.visuals ?? []).map((v) => v.id));
export const visualById = (spec, id) => (spec?.visuals ?? []).find((v) => v.id === id) ?? null;
export const defaultVisual = (spec) => spec?.visuals?.[0] ?? null;

const asts = new Map();
function astOf(src) {
  let ast = asts.get(src);
  if (!ast) {
    ast = parse(src);
    if (asts.size > 400) asts.clear();
    asts.set(src, ast);
  }
  return ast;
}

// What a picture shows for one run: plain numbers, ready to draw.
//   result: what execute() returned. A run that produced no result gives ok: false and null values.
export function visualFrame(visual, result) {
  const ok = result?.status === 'ok';
  const env = ok ? new Map([...Object.entries(result.inputs), ...Object.entries(result.outputs)]) : null;
  const num = (src) => {
    if (!ok || !text(src)) return null;
    try {
      const v = evaluate(astOf(text(src)), env);
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    } catch {
      return null;
    }
  };
  const frame = { id: visual.id, kind: visual.kind, title: visual.title ?? '', unit: visual.unit ?? '', ok };
  if (visual.items) {
    frame.items = visual.items.map((it) => ({ label: it.label, icon: it.icon ?? '', note: it.note ?? '', value: visual.kind === 'steps' ? null : num(it.value) }));
    if (visual.kind !== 'steps' && frame.items.some((it) => it.value === null)) frame.ok = false;
  }
  if (visual.kind === 'bars') {
    const h = num(visual.highlight);
    frame.highlight = h !== null && Number.isInteger(h) && h >= 1 && h <= frame.items.length ? h - 1 : null;
  }
  if (visual.kind === 'race') frame.better = visual.better ?? 'lower';
  if (visual.kind === 'dots') {
    const v = num(visual.value);
    frame.total = visual.total ?? 100;
    frame.value = v === null ? null : Math.min(frame.total, Math.max(0, Math.round(v)));
    frame.exact = v;
    frame.icon = visual.icon ?? '';
    frame.filledLabel = visual.filledLabel ?? '';
    frame.emptyLabel = visual.emptyLabel ?? '';
    if (v === null) frame.ok = false;
  }
  if (visual.kind === 'gauge') {
    frame.value = num(visual.value);
    frame.min = num(visual.min);
    frame.max = num(visual.max);
    if (frame.value === null || frame.min === null || frame.max === null || !(frame.max > frame.min)) frame.ok = false;
  }
  return frame;
}

// The numbers of a frame in drawing order: used for assertions and for tweening between frames.
export function frameValues(frame) {
  if (frame.kind === 'steps') return [];
  if (frame.items) return frame.items.map((it) => it.value);
  return [frame.value];
}

const show = (v) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'no value';
  const rounded = Number.isInteger(v) ? v : Number(v.toFixed(Math.abs(v) >= 100 ? 1 : Math.abs(v) >= 1 ? 2 : 4));
  return String(rounded).replace(/^-/, '−');
};

// A sentence that says what the picture shows, for readers who cannot see it.
export function describeFrame(frame) {
  const unit = frame.unit ? ` ${frame.unit}` : '';
  const head = frame.title ? `${frame.title}. ` : '';
  if (!frame.ok && frame.kind !== 'steps') return `${head}No result at these conditions.`;
  if (frame.kind === 'steps') return `${head}${frame.items.map((it, i) => `Step ${i + 1}: ${it.label}${it.note ? ` (${it.note})` : ''}`).join('. ')}.`;
  if (frame.kind === 'dots') {
    return `${head}${frame.value} of ${frame.total}${frame.filledLabel ? ` ${frame.filledLabel}` : ''}${frame.emptyLabel ? `; ${frame.total - frame.value} ${frame.emptyLabel}` : ''}.`;
  }
  if (frame.kind === 'gauge') return `${head}${show(frame.value)}${unit} on a scale from ${show(frame.min)} to ${show(frame.max)}.`;
  const list = frame.items.map((it) => `${it.label} ${show(it.value)}${unit}`).join('; ');
  if (frame.kind === 'race') {
    const order = raceOrder(frame);
    const lead = order.length > 1 && frame.items[order[0]].value === frame.items[order[1]].value ? 'A tie at the front' : `${frame.items[order[0]].label} finishes first`;
    return `${head}${list}. ${lead}.`;
  }
  if (frame.kind === 'balance') {
    const [a, b] = frame.items;
    const tilt = a.value === b.value ? 'The two sides balance' : `${(a.value > b.value ? a : b).label} is heavier`;
    return `${head}${list}. ${tilt}.`;
  }
  if (frame.kind === 'parts') {
    const whole = frame.items.reduce((sum, it) => sum + Math.max(0, it.value), 0);
    return `${head}${frame.items.map((it) => `${it.label} ${show(it.value)}${unit}${whole > 0 ? ` (${Math.round((100 * Math.max(0, it.value)) / whole)}%)` : ''}`).join('; ')}.`;
  }
  return `${head}${list}.`;
}

// The finishing order of a race, best first, as item indexes. Equal values keep their listed order.
export function raceOrder(frame) {
  const sign = frame.better === 'higher' ? -1 : 1;
  return frame.items.map((it, i) => i).sort((a, b) => sign * (frame.items[a].value - frame.items[b].value) || a - b);
}
