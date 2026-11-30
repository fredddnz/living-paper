// The automatic check of a drafted living paper, run before anyone watches it.
// Pure: it runs in the browser and in the Node server (which uses it to ask a model for repairs).
//
// It answers four questions in plain sentences:
//   1. Is the work complete and well formed?                      (finalizeSpec)
//   2. Do the formulas give the numbers the paper prints?         (baseline, checkpoints, instance claims)
//   3. Are the quoted words really on the pages they name?        (checkQuotes, when page text is given)
//   4. Will the show play?   (one true guess option, every picture draws, every scene stays in the domain)
import { finalizeSpec, execute, baselineInputs, verifyTargets, overallStatus, evalPredicate, rawNum } from './model.js';
import { inputsAfter } from './tour.js';
import { visualFrame } from './visuals.js';
import { checkQuotes, draftToSpec } from './draft.js';

function targetsOf(spec) {
  const targets = [{ target: { type: 'baseline', id: 'baseline', label: 'The baseline' }, inputs: baselineInputs(spec), expected: spec.baseline.expected }];
  for (const k of spec.checkpoints) targets.push({ target: { type: 'checkpoint', id: k.id, label: `Checkpoint ${k.id}` }, inputs: k.inputs, expected: k.expected });
  for (const c of spec.claims) {
    if (c.quantifier === 'instance' && c.expected && Object.keys(c.expected).length) {
      targets.push({ target: { type: 'claim', id: c.id, label: `Claim ${c.id}` }, inputs: c.at, expected: c.expected });
    }
  }
  return targets;
}

export async function checkDraftSpec(draftSpec, { pageCount = 0, getPageText = null } = {}) {
  const { spec, errors } = finalizeSpec(structuredClone(draftSpec ?? {}));
  const problems = errors.map((e) => `${e.path}: ${e.message}`);
  if (errors.length) {
    return { spec, errors, baseline: { status: 'not-run', items: [] }, quotes: null, problems, ok: false };
  }

  const items = verifyTargets(spec, targetsOf(spec));
  const status = overallStatus(items);
  for (const it of items) {
    if (it.status === 'consistent') continue;
    if (!it.comparisons.length) { problems.push(`${it.target.label} gives no result: ${it.message}`); continue; }
    for (const c of it.comparisons.filter((x) => !x.pass)) {
      problems.push(`${it.target.label} expects ${c.name} = ${rawNum(c.recorded)} but the formula gives ${c.recomputed === null ? 'no value' : rawNum(c.recomputed)} (tolerance ${rawNum(c.tolerance)}).`);
    }
  }

  let quotes = null;
  if (typeof getPageText === 'function' && pageCount > 0) {
    const r = await checkQuotes(spec, pageCount, getPageText);
    quotes = r;
    for (const q of r.items) {
      if (q.status === 'moved') problems.push(`The quote in ${q.path} was not found on page ${q.page ?? '(none given)'}; it is on page ${q.foundPage}.`);
      if (q.status === 'missing') problems.push(`The quote in ${q.path} is not in the text of the PDF: "${q.quote.slice(0, 90)}". Copy the words exactly or leave the quote empty.`);
    }
  }

  // the show: the guess, the pictures and the conditions of every scene
  const base = execute(spec, baselineInputs(spec), { trace: false });
  for (const v of spec.visuals ?? []) {
    if (!visualFrame(v, base).ok) problems.push(`Picture ${v.id} cannot be drawn at the baseline: one of its formulas gives no number there.`);
  }
  const scenes = spec.tour?.scenes ?? [];
  scenes.forEach((sc, i) => {
    const inputs = inputsAfter(spec.tour, i, baselineInputs(spec));
    const run = execute(spec, inputs, { trace: false });
    if (run.status !== 'ok') problems.push(`After tour scene ${sc.id} the conditions give no result: ${run.domainErrors?.[0]?.message ?? run.error?.message ?? run.status}`);
    if (sc.kind === 'ask') {
      const before = execute(spec, inputsAfter(spec.tour, i - 1, baselineInputs(spec)), { trace: false });
      const truths = spec.challenge.guessOptions.filter((o) => { try { return before.status === 'ok' && evalPredicate(spec, o.when, before); } catch { return false; } });
      if (truths.length !== 1) problems.push(`At the guess in tour scene ${sc.id}, ${truths.length} guess options are true; exactly one must be.`);
    }
  });

  return { spec, errors, baseline: { status, items }, quotes, problems, ok: problems.length === 0 };
}

// Converts a draft (as a model wrote it) and checks it. paperFile is { fileName, sha256, pages } or null.
export async function checkDraft(draft, { paperFile = null, pageCount = 0, getPageText = null } = {}) {
  const { spec, notes } = draftToSpec(draft, paperFile);
  const fit = draft?.fit && typeof draft.fit === 'object' ? { mode: String(draft.fit.mode ?? ''), reason: String(draft.fit.reason ?? '') } : null;
  const result = await checkDraftSpec(spec, { pageCount: pageCount || paperFile?.pages || 0, getPageText });
  return { ...result, draftSpec: spec, notes, fit };
}

// A summary small enough to store with a draft and show on its page.
export function checkSummary(result) {
  return {
    errors: result.errors.length,
    baseline: result.baseline.status,
    quotes: result.quotes ? { total: result.quotes.total, found: result.quotes.found, moved: result.quotes.moved, missing: result.quotes.missing } : null,
    problems: result.problems.slice(0, 12),
  };
}
