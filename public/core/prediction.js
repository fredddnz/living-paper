function linesOf(items) {
  const valid = items.filter(i => i && i.str && i.str.trim() !== '');
  if (!valid.length) return [];
  valid.sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  let current = null;
  for (const item of valid) {
    if (!current || Math.abs(item.y - current.y) > 4) {
      current = { y: item.y, items: [item] };
      rows.push(current);
    } else {
      current.items.push(item);
    }
  }
  return rows.map(row => {
    row.items.sort((a, b) => a.x - b.x);
    return {
      items: row.items,
      y: row.items[0].y,
      text: row.items.map(i => i.str.trim()).join(' ')
    };
  });
}

export function compilePrediction(evidence, selection = null) {
  const pages = evidence.pages || [];
  const examinedPages = pages.slice(0, 32).map(p => p.page);

  const fail = (reason, fallback = 'guided-reader') => ({ ok: false, reason, fallback, examinedPages });

  if (evidence.encrypted) return fail('encrypted', 'file-error');
  if (evidence.invalid) return fail('invalid-file', 'file-error');

  const lang = evidence.language;
  if (lang && !/^en(?:-|$)/i.test(lang)) return fail('unsupported-language','page-tour');

  const reasons = [];

  for (const page of pages.slice(0, 32)) {
    const lines = linesOf(page.items);
    let tableCount = 0;
    for (let i = 0; i < lines.length && tableCount < 8; i++) {
      if (/^Table\s+\d+/i.test(lines[i].text)) {
        tableCount++;
        const table = parseTable(lines, i, page.page);
        if (table && typeof table === 'object') {
          return compare(table, selection, examinedPages);
        }
        if (typeof table === 'string') {
          reasons.push(table);
        }
      }
    }
  }

  const allText = pages.slice(0, 32).flatMap(p => p.items.map(i => (i.str || '').trim())).join(' ');
  if (!allText.trim()) return fail('no-text', 'page-tour');

  const classify = (text) => {
    const lower = text.toLowerCase();
    const clinicalRegex = /(?<!heat )\b(patient|clinical|treatment)\b/i;
    if (clinicalRegex.test(lower)) {
      return 'clinical-decision';
    }
    if (/confidence interval/.test(lower)) return 'interval';
    if (/associated|survey|cross-sectional/.test(lower)) return 'unsupported-causal-claim';
    if (/formula|\b[a-z]\s*=\s*[-+\d.(a-z]/i.test(lower)) return 'unverified-domain';
    return null;
  };

  const proseReason = classify(allText);
  if (proseReason) reasons.push(proseReason);

  const priority = ['clinical-decision', 'interval', 'unsupported-causal-claim', 'unverified-domain', 'ambiguous-row', 'unit-conflict', 'missing-denominator', 'condition-mismatch', 'missing-pair'];
  let finalReason = 'missing-pair';
  for (const p of priority) {
    if (reasons.includes(p)) {
      finalReason = p;
      break;
    }
  }

  return fail(finalReason);
}

function compare(table, selection, examinedPages) {
  const { page, caption, heading, metric, unit, rows } = table;

  const conditions = [...new Set(rows.map(r => r.split))];

  let condition = selection;
  if (!condition) {
    condition = conditions.includes('Test') ? 'Test' : conditions[0];
  }

  const selectedRows = rows.filter(r => r.split === condition);

  if (selectedRows.length !== 2) {
    return {
      ok: false,
      reason: 'condition-mismatch',
      fallback: 'guided-reader',
      examinedPages
    };
  }

  const sorted = [...selectedRows].sort((a, b) => a.method < b.method ? -1 : 1);
  const [first, second] = sorted;

  const left = first.micro / 1e6;
  const right = second.micro / 1e6;

  const orderedLabels = [first.method, second.method];
  const options = [first.method, second.method, 'Same'];

  let answer;
  if (left === right) {
    answer = 'Same';
  } else if (left < right) {
    answer = first.method;
  } else {
    answer = second.method;
  }

  const gapMicro = Math.abs(first.micro - second.micro);
  const gapValue = gapMicro / 1e6;
  const gapStr = String(gapValue);
  const gap = unit === '%' ? `${gapStr} percentage points` : `${gapStr} ${unit}`;

  const anchors = sorted.map(row => {
    const minX = Math.min(...row.items.map(i => i.x));
    const minY = Math.min(...row.items.map(i => i.y));
    const maxX = Math.max(...row.items.map(i => i.x + i.w));
    const maxY = Math.max(...row.items.map(i => i.y + i.h));
    return {
      page,
      caption,
      heading,
      row: row.items.map(it => it.str).join(' '),
      printed: row.printed,
      box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
    };
  });

  return {
    ok: true,
    question: {
      metric,
      unit,
      condition,
      operation: 'lower',
      orderedLabels,
      options
    },
    solution: {
      left,
      right,
      answer,
      gap
    },
    anchors,
    conditions,
    examinedPages
  };
}

function parseTable(lines, index, page) {
  if (!lines || !lines[index]) return 'missing-pair';
  const caption = lines[index].text;
  if (/patient|treatment|clinical/i.test(caption)) return 'clinical-decision';

  const headingLine = lines[index + 1];
  if (!headingLine || !headingLine.items || headingLine.items.length !== 3) return 'missing-pair';

  if (headingLine.y - lines[index].y > 64) return 'missing-pair';
  const [hSplit, hMethod, hMetric] = headingLine.items;
  const metricMatch = hMetric.str.trim().match(/^(MAE|Signed mean error|Error rate)\s*\((kWh|%|ms|W|km|s|m|kg)\)$/i);
  if (!metricMatch) return 'missing-pair';
  const metric = metricMatch[1];
  const unit = metricMatch[2];

  if (/^Cohort$/i.test(hSplit.str.trim())) return 'condition-mismatch';

  if (hSplit.str.trim() !== 'Split' || hMethod.str.trim() !== 'Method') return 'missing-pair';

  const metricLower = metric.toLowerCase();
  const unitLower = unit.toLowerCase();
  const captionLower = caption.toLowerCase();

  if (metricLower === 'error rate' && unitLower !== '%') {
    return 'unit-conflict';
  }

  const isMAE = captionLower.includes('mean absolute error') || captionLower.includes('mae');
  const isSME = captionLower.includes('signed mean error');
  const isErrorRate = captionLower.includes('error rate');

  if (isMAE && metricLower !== 'mean absolute error' && metricLower !== 'mae') {
    return 'condition-mismatch';
  }
  if (isSME && metricLower !== 'signed mean error') {
    return 'condition-mismatch';
  }
  if (isErrorRate && metricLower !== 'error rate') {
    return 'condition-mismatch';
  }

  if (captionLower.includes('95% ci') || captionLower.includes('confidence interval') || captionLower.includes('lower bound') || captionLower.includes('upper bound')) {
    return 'interval';
  }

  const unitWords = ['kWh', 'kW', 'kg', 'ms', 'km'];
  for (const match of caption.matchAll(new RegExp(`\\b(${unitWords.join('|')})\\b`, 'g'))) {
    if (match[1] !== unit) return 'unit-conflict';
  }
  if (!/\bsame\s+[1-9]\d*\s+[a-z]/i.test(caption)) return 'missing-denominator';
  const conflictPhrases = ['not the same', 'versus', 'instead of', 'compared with'];
  const hasConflictPhrase = conflictPhrases.some(p => captionLower.includes(p));
  const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const distinctMonths = new Set(monthNames.filter(m => captionLower.includes(m)));

  if (hasConflictPhrase || distinctMonths.size > 1) return 'condition-mismatch';

  if (/different|respectively|separate groups|other homes/i.test(caption)) return 'condition-mismatch';

  const rows = [];
  let i = index + 2;

  if (hSplit.x >= hMethod.x || hMethod.x >= hMetric.x) return 'ambiguous-row';

  while (i < lines.length) {
    const line = lines[i];
    if (!line.items || line.items.length === 0) break;
    if (line.y - lines[i-1].y > 44 || line.text.startsWith('Table ')) break; else if (line.items.length !== 3 || rows.length >= 32) return 'ambiguous-row';

    const [rSplit, rMethod, rValue] = line.items;
    const splitText = rSplit.str.trim();
    const methodText = rMethod.str.trim();
    const valueText = rValue.str.trim();

    if (Math.abs(rSplit.x - hSplit.x) > 12 || Math.abs(rMethod.x - hMethod.x) > 12 || Math.abs(rValue.x - hMetric.x) > 12) return 'ambiguous-row';
    if (rSplit.x + rSplit.w > rMethod.x || rMethod.x + rMethod.w > rValue.x) return 'ambiguous-row';

    const spoilerRegex = /\b(winner|loser|best|worst|higher|lower|win|same)\b/i;
    if (spoilerRegex.test(methodText + ' ' + splitText)) {
      return 'ambiguous-row';
    }
    if (!/^[a-zA-Z0-9\s\-]+$/.test(splitText) || !/^[a-zA-Z0-9\s\-]+$/.test(methodText)) return 'ambiguous-row';
    if (splitText.length > 36 || methodText.length > 36) return 'ambiguous-row';
    if (!/^[a-zA-Z]/.test(splitText) || !/^[a-zA-Z]/.test(methodText)) return 'ambiguous-row';

    const combinedLabels = (methodText + ' ' + splitText).toLowerCase();
    const ambiguousWords = ['lose', 'lost', 'wins', 'winning', 'winner', 'superior', 'inferior', 'outperforms', 'lowest', 'highest', 'better', 'worse', 'beats', 'smaller', 'larger', 'equal', 'tie', 'best', 'worst'];
    const hasAmbiguousWord = ambiguousWords.some(word => {
      const regex = new RegExp(`\\b${word}\\b`, 'i');
      return regex.test(combinedLabels);
    });

    if (hasAmbiguousWord) {
      return 'ambiguous-row';
    }

    const valMatch = valueText.match(/^([+-]?\d{1,8})(?:\.(\d{1,6}))?\s*([a-zA-Z%]+)?$/);
    if (!valMatch) return 'ambiguous-row';
    const sign = valMatch[1].startsWith('-') ? -1 : 1;
    const intPart = valMatch[1].replace(/^[+-]/, '');
    const decPart = valMatch[2] || '';
    const suffix = valMatch[3];

    if (suffix && suffix !== unit) return 'unit-conflict';
    if (sign < 0 && !metric.startsWith('Signed')) return 'ambiguous-row';

    const paddedDec = (decPart + '000000').slice(0, 6);
    const micro = sign * parseInt(intPart + paddedDec, 10);

    if (unit === '%' && Math.abs(micro) > 100000000) return 'ambiguous-row';

    if (rows.some(r => r.split === splitText && r.method === methodText)) return 'ambiguous-row';

    rows.push({
      split: splitText,
      method: methodText,
      printed: valueText,
      micro: micro,
      items: line.items
    });
    i++;
  }

  if (rows.length > 32) return 'ambiguous-row';

  const methods = [...new Set(rows.map(r => r.method))];
  if (methods.length !== 2) return 'missing-pair';

  if (methods.length > 0) {
    const methodNames = methods.map(m => m.toLowerCase());
    const uniqueNames = new Set(methodNames);
    if (uniqueNames.size < methodNames.length) {
      return 'ambiguous-row';
    }
  }

  const splits = [...new Set(rows.map(r => r.split))];
  for (const s of splits) {
    const count = rows.filter(r => r.split === s).length;
    if (count !== 2) return 'condition-mismatch';
  }

  return { page, caption, heading: headingLine.text, metric, unit, rows };
}
