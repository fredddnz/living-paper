// Only turn a complete printed expression or two explicitly paired quantities into numeric controls.
import { dependencies, evaluate, inferType, isIdentifier, parse } from './expr.js';

export function printedEquation(line) {
  const quote = line.trim();
  const eq = quote.replace(/[.。]\s+\(\d+[a-z]?\)\s*[.]?$/i, '')
    .replace(/\s+\(eq\.?\s*\d+[a-z]?\)\s*[.]?$/i, '').replace(/[.。]\s*$/, '').trim()
    .match(/^(?:.*?\b(?:given by|defined as|we use|we obtain)\s+)?([\p{L}][\p{L}\d_]{0,15})\s*=\s*(.{1,220})$/u);
  if (!eq || !isIdentifier(eq[1])) return null;
  const expr = eq[2].replace(/[−–]/g, '-').replace(/[×·⋅]/g, '*').replace(/÷/g, '/')
    .replace(/²/g, '^2').replace(/³/g, '^3').replace(/(?<![\p{L}\d_])(\d+(?:\.\d+)?)(?=[\p{L}(])/gu, (v, _, at, src) =>
      /^[eE][+-]?\d/.test(src.slice(at + v.length)) ? v : v + '*');
  try {
    const ast = parse(expr);
    const variables = [...dependencies(ast)];
    if (!variables.length || variables.length > 3 || variables.includes(eq[1]) ||
        variables.some((v) => v.length > 12 || /^(?:inf|nan|pi|π|e)$/i.test(v)) ||
        inferType(ast, () => 'number') !== 'number') return null;
    const initial = Object.fromEntries(variables.map((v) => [v, 1]));
    // Find a finite illustrative starting point. Preserve domain errors during subsequent exploration.
    let valid = false;
    for (const x of [1, 2, 0.5, 0, -1]) {
      for (const [i, v] of variables.entries()) initial[v] = i ? 1 : x;
      try { evaluate(ast, initial); valid = true; break; } catch { /* try another starting point */ }
    }
    return valid ? { output: eq[1], expr, variables, initial: { ...initial }, quote } : null;
  } catch { return null; }
}

const number = '[+−-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const unit = '%|‰|°\\s*[CF]|[µμuncmkMG]?(?:Hz|Pa|W|J|V|A|mol|m|g|s|L)(?![\\p{L}])|percentage points?|percent|milliseconds?|seconds?|minutes?|hours?|days?|weeks?|months?|years?|centimetres?|centimeters?|meters?|metres?|grams?|points?|participants?|patients?|samples?|trials?|cases?|pixels?|degrees?';
const pair = new RegExp('(?<![\\p{L}\\d.,+−-])(' + number + ')\\s*(' + unit + ')?\\s*(?:to\\b|versus\\b|vs\\.?\\s|→|至|到)\\s*(' + number + ')\\s*(' + unit + ')?(?![\\p{L}\\d])', 'iu');
const canonicalUnit = (s) => s.replace(/\s+/g, ' ').trim().replace(/^percent$/i, '%').replace(/(?<=[a-z]{3})s$/i, '').replace(/μ/g, 'µ');

export function reportedPair(quote) {
  if (/\b(?:confidence interval|credible interval|CI|references)\b/i.test(quote)) return null;
  const hit = pair.exec(quote);
  if (!hit || (!hit[2] && !hit[4])) return null;
  const a = canonicalUnit(hit[2] || ''), b = canonicalUnit(hit[4] || '');
  if (a && b && a !== b) return null;
  if (!hit[4] && /^\s+[A-Za-zµμ°%]/.test(quote.slice(hit.index + hit[0].trimEnd().length))) return null;
  if (/^[º°]|\s*[/⁻^]/u.test(quote.slice(hit.index + hit[0].length).trimStart().slice(0, 1))) return null;
  const first = Number(hit[1].replace('−', '-')), second = Number(hit[3].replace('−', '-'));
  if (![first, second].every(Number.isFinite)) return null;
  return { first, second, firstText: hit[1], secondText: hit[3], unit: hit[4] || hit[2], prefix: quote.slice(0, hit.index).trim(), quote };
}

// Read a rectangular printed table only when a caption, column labels and numeric cells survive
// extraction. Keep the original row strings so choosing a row always lands on a reported observation.
export function reportedTable(lines) {
  const cells = (line) => line.trim().split(/\s*\|\s*|\t+|\s{2,}/).filter(Boolean);
  const numeric = new RegExp('^' + number + '%?$');
  for (const [i, text] of lines.entries()) {
    if (!/^(?:table\s+\d+|表\s*\d+)/i.test(text.trim())) continue;
    const columns = cells(lines[i + 1] || '');
    if (columns.length < 2 || columns.length > 9 || columns.some((s) => !/\p{L}/u.test(s) || s.length > 55)) continue;
    const rows = [];
    for (const line of lines.slice(i + 2, i + 34)) {
      const row = cells(line);
      if (row.length !== columns.length || row.some((s) => s.length > 65) || !numeric.test(row.at(-1))) break;
      rows.push(row);
    }
    if (rows.length < 2 || rows.some((r) => r.at(-1).endsWith('%') !== rows[0].at(-1).endsWith('%'))) continue;
    const values = rows.map((r) => Number(r.at(-1).replace('−', '-').replace('%', '')));
    if (values.every(Number.isFinite)) return { columns, rows, values, quote: text.trim() };
  }
  return null;
}
