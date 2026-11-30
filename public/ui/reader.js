// The reader view: everything about one read-only release. The challenge, the verdicts, the evidence,
// publishing a finding, re-running independently, the records and the bylines.
import { h, clear, badge, fmtDate, downloadText, toast, safeLink, scrollToId, plural } from './dom.js';
import * as store from '../store.js';
import * as svc from '../services.js';
import { createExperiment } from './experiment.js';
import { renderChart } from './chart.js';
import { verificationPanel } from './verifyview.js';
import {
  execute, judgeClaim, baselineInputs, conditionsText, outputsText, evalPredicate, finalizeSpec, isRunnerSupported,
  runnerText, domainText, enumerateDomain, analyzeEnumeration, enumerationRecord, nextId, rawNum, fmtNum, labelOf,
  QUANTIFIERS, PROVENANCE, SOURCE_KINDS, EVIDENCE_TYPES, ROLES, VERIFY_STATUS,
} from '../core/model.js';
import { parse, inferType, ExprError, RUNNER } from '../core/expr.js';
import { makeFinding, makeChildVersion, branchSpec, changedInputsText, findingForBranch } from '../core/records.js';
import { pageLabel } from '../core/tour.js';
import { createTour } from './tour.js';
import { findPaper, keepPaper, paperBar, paperViewer, paperState } from './paper.js';

const FINDING_BADGE = { observation: 'Observed result', domain: 'Domain-wide conclusion', question: 'Untested question' };
const FINDING_PHRASE = { observation: 'an observed result', domain: 'a conclusion about the whole domain', question: 'an untested question' };
const RUN_PURPOSE = { explore: 'exploring', baseline: 'baseline', verify: 're-run for verification' };
const RUN_STATUS = { ok: 'computed', 'out-of-domain': 'outside the domain', 'exec-error': 'execution error', 'unsupported-runner': 'runner not supported' };

export async function renderReader(root, versionId, ctx) {
  const version = await store.get('versions', versionId);
  if (!version) {
    root.append(h('section', { class: 'card' }, h('h1', null, 'This version is not on this machine'),
      h('p', null, 'It may not have been imported into this browser yet. Go back to the library and use "Import a work file" to open the file you were sent.'),
      h('a', { class: 'btn', href: '#/' }, 'Back to the library')));
    return;
  }
  const spec = version.body.spec;
  let chain;
  try { chain = await svc.lineage(versionId); } catch { chain = [version]; }
  const chainIds = chain.map((v) => v.id);
  const parent = chain.length > 1 ? chain[chain.length - 2] : null;
  let records = await svc.recordsFor(chainIds);

  let runnable = isRunnerSupported(spec?.runner);
  let notRunnableReason = runnable ? '' : `runner ${runnerText(spec?.runner)} is not supported; this program only executes ${runnerText(RUNNER)}`;
  if (runnable) {
    const { errors } = finalizeSpec(spec);
    if (errors.length) { runnable = false; notRunnableReason = `the work content cannot be executed: ${errors[0].message}`; }
  }

  const wb = (await store.get('workbench', versionId)) ?? { id: versionId, inputs: null, conjectures: [], revealed: false };
  const saveWb = () => store.put('workbench', wb);
  const hasGuess = (spec.challenge?.guessOptions?.length ?? 0) > 0;
  const stageNow = () => (runnable && hasGuess && !parent && !wb.revealed ? 'guess' : 'explore');
  const pub = { type: 'observation', claimId: null, statement: '', explanation: '', name: await svc.getName(), supports: null, error: '' };
  let currentRun = null;
  let currentRunResult = null;
  let enumeration = null;
  let chartParam = spec.parameters?.[0]?.name;

  // the paper this work is tied to, if the reader has the PDF in this browser
  let paper = null;
  if (spec.paper) {
    try { paper = await findPaper(wb.paperId || spec.paper.sha256); } catch { paper = null; }
  }
  let tour = null;
  let viewer = null;
  const tourEl = h('div');
  const paperEl = h('div');
  let fileRequest = 0;

  const bannerEl = h('div');
  const editionEl = h('div', { class: 'edition-tools' });
  const verifyEl = h('div', { id: 'verify-slot' });
  const exportEl = h('div');
  const branchEl = h('div');
  const belowEl = h('div', { class: 'below' });
  const publishEl = h('div');

  const exp = createExperiment({
    spec, inputs: wb.inputs ?? baselineInputs(spec), stage: stageNow(), runnable, notRunnableReason,
    onRun: async (inputs) => {
      const result = execute(spec, inputs);
      currentRun = await svc.saveRun(version.id, result, 'explore');
      currentRunResult = result;
      if (result.status === 'ok') { wb.inputs = result.inputs; await saveWb(); }
      exp.setResult(result);
      await reload();
    },
    onReveal: async (choice) => {
      const result = execute(spec, baselineInputs(spec));
      currentRun = await svc.saveRun(version.id, result, 'baseline');
      currentRunResult = result;
      let feedback = null;
      if (result.status === 'ok') {
        const opts = spec.challenge.guessOptions;
        const actual = opts.findIndex((o) => { try { return evalPredicate(spec, o.when, result); } catch { return false; } });
        const shown = outputsText(spec, result.outputs);
        const actualText = actual >= 0 ? `"${opts[actual].label}"` : '(no option matches the result)';
        feedback = choice === null
          ? { hit: null, text: `This machine computed: ${actualText} — ${shown}.` }
          : { hit: choice === actual, text: `You guessed "${opts[choice].label}". This machine computed: ${actualText} — ${shown}.` };
      }
      wb.revealed = true;
      wb.inputs = result.inputs;
      await saveWb();
      exp.setStage('explore', feedback);
      exp.setResult(result);
      await reload();
    },
  });
  exp.setResult(execute(spec, exp.getInputs()));

  async function reload() {
    records = await svc.recordsFor(chainIds);
    renderBanner();
    renderBelow();
  }

  // Every block fails on its own: if one part of an outside work cannot be shown, the rest of the page still works.
  const safe = (fn) => {
    try { return fn(); } catch (e) { return h('section', { class: 'card' }, h('p', { class: 'alert bad' }, `This part cannot be displayed: ${e.message}`)); }
  };

  // ---------- the paper and the guided tour ----------

  async function choosePaper(file) {
    const request = ++fileRequest;
    let selected;
    try {
      selected = await keepPaper(file);
    } catch (e) {
      toast(e.message);
      return;
    }
    if (request !== fileRequest) { await selected.pdf.close(); return; }
    const previous = paper;
    paper = selected;
    wb.paperId = paper.sha256;
    await saveWb();
    toast(paperState(spec, paper) === 'same' ? 'This is the same file the author used.' : 'This file differs from the one the author used.');
    renderBanner();
    renderPaper();
    tour?.refresh();
    renderBelow();
    await previous?.pdf.close();
  }

  function renderPaper() {
    clear(paperEl);
    viewer?.destroy();
    viewer = null;
    if (!spec.paper) return;
    const card = h('section', { class: 'card paper-card', id: 'paper' }, paperBar({ spec, session: paper, onFile: choosePaper }));
    if (paper) {
      const matching = paperState(spec, paper) === 'same';
      viewer = paperViewer({ spec: matching ? spec : { paper: null }, session: paper });
      const pages = h('details', { id: 'paper-pages', 'data-testid': 'paper-pages' }, h('summary', null, 'Browse the pages of the paper'), viewer.el);
      pages.addEventListener('toggle', () => { if (pages.open) viewer?.showFirst(); });
      card.append(pages);
    }
    paperEl.append(card);
  }

  async function showOnPage(page, quote) {
    if (!viewer) return;
    document.getElementById('paper-pages').open = true;
    scrollToId('paper');
    await viewer.show(page, quote);
  }

  function renderTour() {
    clear(tourEl);
    tour?.destroy();
    tour = null;
    if (!runnable || !spec.tour?.scenes?.length) return;
    tour = createTour({
      spec,
      getPaper: () => paper,
      byline: `A living paper by ${version.body.publisher?.name ?? ''} · generation ${version.body.generation}`,
      onChoosePaper: () => scrollToId('paper'),
      // the viewer takes over with the conditions of the scene they stopped in
      onHandoff: async (inputs) => {
        wb.revealed = true;
        exp.setInputs(inputs);
        exp.setStage('explore');
        const result = execute(spec, inputs);
        currentRun = await svc.saveRun(version.id, result, 'explore');
        currentRunResult = result;
        if (result.status === 'ok') wb.inputs = result.inputs;
        await saveWb();
        exp.setResult(result);
        await reload();
        scrollToId('experiment');
      },
    });
    tourEl.append(tour.el);
  }

  // ---------- top: version, origin, actions ----------

  function renderBanner() {
    clear(bannerEl);
    clear(editionEl);
    const b = version.body;
    const last = svc.latestVerification(records.verifications, version.id);
    const verifiedText = last ? `Latest independent re-run on this machine: ${labelOf(VERIFY_STATUS, last.body.status)} (${fmtDate(last.body.verifiedAt)}, ${last.body.verifier.name}).` : '';
    const origin = version.local?.origin === 'imported'
      ? h('p', { class: 'origin imported', 'data-testid': 'origin' }, `Imported from the file "${version.local.fileName ?? ''}" (${fmtDate(version.local.at)}). `,
        last ? verifiedText : 'The results registered in it are the publisher\'s records and have not been verified on this machine yet. Click "Re-run independently" to recompute them on your own computer.')
      : h('p', { class: 'origin', 'data-testid': 'origin' }, `Published on this machine on ${fmtDate(b.publishedAt)}. `, verifiedText);
    bannerEl.append(h('header', { class: 'card banner edition-heading' },
      h('p', { class: 'eyebrow' }, h('span', { 'data-testid': 'version-generation' }, `Generation ${b.generation}`), ' · read-only release · ', labelOf(EVIDENCE_TYPES, spec.baseline?.evidenceType, 'evidence type not declared')),
      h('h1', { 'data-testid': 'work-title' }, spec.title),
      h('p', { class: 'meta' }, `${labelOf(ROLES, b.role, 'Publisher')}: `, h('strong', { 'data-testid': 'publisher-name' }, b.publisher?.name ?? ''), ' (self-declared display name, not verified) · version ', h('code', { 'data-testid': 'version-id' }, version.id)),
      paper && paper.sha256 === spec.paper?.sha256 ? h('a', { class: 'story-library', href: '#/paper/' + paper.sha256 }, 'Explore the PDF story →') : null,
    ));
    editionEl.append(h('section', { class: 'card' },
      origin,
      h('nav', { class: 'chips', 'aria-label': 'Lineage', 'data-testid': 'lineage-chips' }, chain.map((v, i) => [
        i ? h('span', { class: 'arrow', 'aria-hidden': 'true' }, '→') : null,
        h('a', { class: `chip${v.id === version.id ? ' current' : ''}`, href: `#/v/${v.id}`, 'data-testid': `lineage-chip-${v.body.generation}` }, `Gen ${v.body.generation} · ${v.body.publisher?.name ?? ''}`),
      ])),
      h('div', { class: 'row wrap actions' },
        h('button', { type: 'button', class: 'btn primary', 'data-testid': 'verify', onclick: doVerify }, 'Re-run independently'),
        h('button', { type: 'button', class: 'btn', 'data-testid': 'export', onclick: doExport }, 'Share work file'),
        parent ? h('a', { class: 'btn', href: `#/diff/${parent.id}/${version.id}`, 'data-testid': 'compare-parent' }, 'Compare with parent') : null,
        h('a', { class: 'btn', href: `#/lineage/${version.id}`, 'data-testid': 'open-lineage' }, 'Lineage'),
        h('button', { type: 'button', class: 'btn', 'data-testid': 'revise', onclick: revise }, 'Revise this version (in the studio)'),
        h('a', { class: 'btn ghost', href: `#/desk/${version.id}`, 'data-testid': 'open-desk' }, "Teacher's review desk"),
      ),
      runnable ? null : h('p', { class: 'alert bad', role: 'alert', 'data-testid': 'not-runnable-banner' }, `This version can be read, but it cannot be run or verified on this machine: ${notRunnableReason}.`),
    ));
  }

  async function doVerify() {
    const name = await svc.ensureName('A verification record carries your byline');
    if (!name) return;
    const { record } = await svc.runVerification(version, name);
    await reload();
    clear(verifyEl).append(verificationPanel(record.body, spec, { fresh: true, id: record.id }));
    scrollToId('verify-slot');
  }

  async function doExport() {
    const { fileName, text, pkg, chain: exported } = await svc.exportVersion(version.id);
    downloadText(fileName, text);
    const count = (t) => pkg.records.filter((r) => r.type === t).length;
    clear(exportEl).append(h('section', { class: 'card export', 'data-testid': 'export-panel' },
      h('h2', null, 'The work file is ready'),
      h('p', null, 'File name: ', h('code', { 'data-testid': 'export-file' }, fileName), ' (handed to the browser as a download)'),
      h('p', null, `It carries ${plural(exported.length, 'generation')} of this lineage (${exported.map((v) => v.body.publisher.name).join(' → ')}), ${plural(count('run'), 'run')}, ${plural(count('finding'), 'finding or question', 'findings or questions')}, ${plural(count('verification'), 'verification record')}, and the executable expressions.`),
      h('h3', null, 'How the recipient opens it'),
      h('ol', null,
        h('li', null, 'Start Living Paper on their own computer (npm start) and open the page in a browser.'),
        h('li', null, 'In the library, click "Import a work file" and choose this file.'),
        h('li', null, 'After importing they can see the byline and contribution of every generation, click "Re-run independently" to recompute on their own computer and compare with the publisher\'s records, or change a condition and publish the next generation under their own name.'),
      ),
      h('p', { class: 'hint' }, 'The content digests in the file only check that the file is complete and that its references match. They do not prove who the author is.'),
    ));
  }

  async function revise() {
    const draft = { id: `draft-${Date.now()}`, parentVersionId: version.id, spec: structuredClone(spec), meta: { contribution: '', changeNote: '' }, updatedAt: svc.now() };
    await store.put('drafts', draft);
    ctx.navigate(`#/edit/${draft.id}`);
  }

  // ---------- branch card: who changed what on the parent work ----------

  function renderBranch() {
    clear(branchEl);
    if (!parent) return;
    const b = version.body;
    const parentLink = h('a', { href: `#/v/${parent.id}`, 'data-testid': 'parent-link' }, `"${parent.body.spec.title}", generation ${parent.body.generation} · ${parent.body.publisher.name}`);
    const changes = (b.change?.items ?? []).filter((i) => i.kind !== 'same');
    if (b.branch) {
      const finding = findingForBranch(version, records.findings);
      const hasResult = b.branch.type !== 'question';
      branchEl.append(h('section', { class: 'card branch', 'data-testid': 'branch-card' },
        h('p', { class: 'eyebrow' }, `A branch ${b.publisher.name} published on the parent work · `, badge(labelOf(FINDING_BADGE, b.branch.type, 'Finding'), b.branch.type === 'question' ? 'warn' : 'q')),
        h('blockquote', { class: 'statement', 'data-testid': 'branch-statement' }, b.branch.statement),
        h('dl', { class: 'facts' },
          h('dt', null, 'Conditions changed'),
          h('dd', { 'data-testid': 'branch-changes' }, changedInputsText(spec, b.branch.fromInputs, b.branch.toInputs)),
          hasResult ? h('dt', null, "Publisher's recorded result") : null,
          hasResult ? h('dd', { 'data-testid': 'branch-recorded' }, outputsText(spec, spec.baseline.expected), ' ', badge("publisher's record", 'warn'), ' Click "Re-run independently" to check it on this machine.') : null,
          finding ? h('dt', null, 'Claim addressed and observation') : null,
          finding ? h('dd', null, finding.body.observation) : null,
          finding?.body.explanation ? h('dt', null, 'Explanation') : null,
          finding?.body.explanation ? h('dd', null, badge("author's conjecture", 'warn'), ' ', finding.body.explanation.text) : null,
          h('dt', null, 'Parent work'),
          h('dd', null, parentLink),
        ),
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', class: 'btn primary', 'data-testid': 'branch-verify', onclick: doVerify }, 'Re-run independently'),
          h('button', { type: 'button', class: 'btn', 'data-testid': 'branch-continue', onclick: () => { scrollToId('experiment'); document.querySelector('.controls input.num')?.focus(); } }, 'Change a condition and keep exploring'),
        ),
      ));
    } else {
      branchEl.append(h('section', { class: 'card branch', 'data-testid': 'branch-card' },
        h('p', { class: 'eyebrow' }, `${b.publisher.name}'s revision of the parent version`),
        b.change?.note ? h('blockquote', { class: 'statement' }, b.change.note) : null,
        h('ul', null, changes.length ? changes.map((i) => h('li', null, `${i.section}: ${i.text}`)) : h('li', null, 'The content is identical to the parent version.')),
        h('p', null, 'Parent work: ', parentLink),
      ));
    }
  }

  // ---------- verdicts: each claim speaks for itself ----------

  const pendingClaims = () => wb.conjectures;
  const allClaims = () => [...spec.claims, ...pendingClaims()];

  function judgmentsSection() {
    const res = exp.getResult();
    const pendingIds = new Set(pendingClaims().map((c) => c.id));
    const cards = allClaims().map((c) => {
      const v = judgeClaim(spec, c, res);
      const pending = pendingIds.has(c.id);
      return h('article', { class: `judgment tone-${v.tone}`, 'data-testid': `judgment-${c.id}`, 'data-code': v.code },
        h('header', { class: 'row wrap' }, badge(c.id), badge(labelOf(QUANTIFIERS, c.quantifier), 'q'), badge(labelOf(PROVENANCE, c.provenance)),
          c.author && !pending ? h('span', { class: 'hint' }, c.author) : null,
          pending ? badge('not published yet; it is signed and released with your finding', 'warn') : null),
        h('p', { class: 'claim-text' }, c.text),
        h('p', { class: 'verdict', 'data-testid': `verdict-${c.id}` }, h('strong', null, v.label), ' — ', v.text),
        h('div', { class: 'row wrap' },
          pending ? null : h('button', { type: 'button', class: 'link', onclick: () => scrollToId(`claim-${c.id}`) }, 'Source wording and where to find it'),
          h('button', { type: 'button', class: 'link', onclick: () => scrollToId('formulas') }, 'The expressions actually executed'),
          pending ? h('button', { type: 'button', class: 'link', onclick: async () => { wb.conjectures = wb.conjectures.filter((x) => x.id !== c.id); await saveWb(); renderBelow(); } }, 'Withdraw this conjecture') : null,
        ),
      );
    });
    return h('section', { class: 'card', id: 'judgments' },
      h('h2', null, 'Verdicts: what this run says about each claim'),
      h('p', { class: 'hint' }, res?.status === 'ok' ? `Based on the run this machine just computed: ${conditionsText(spec, res.inputs)}.` : 'There is no valid computed result at the moment.',
        exp.isStale() ? ' The conditions were changed but not recomputed yet, so the verdicts below still refer to the previous run.' : ''),
      cards,
      conjectureForm(),
    );
  }

  function conjectureForm() {
    const cmp = spec.comparison;
    const text = h('textarea', { rows: 2, 'data-testid': 'conj-text', placeholder: 'For example: across the whole adjustable domain of this model, adding the road always makes everyone strictly slower.' });
    const quant = h('select', { 'data-testid': 'conj-quantifier', value: 'forall' },
      h('option', { value: 'forall' }, QUANTIFIERS.forall),
      h('option', { value: 'exists' }, QUANTIFIERS.exists),
    );
    const pred = h('input', { type: 'text', 'data-testid': 'conj-predicate', placeholder: cmp ? `${cmp.output} > 0` : 'for example S < 8', autocomplete: 'off' });
    const error = h('p', { class: 'field-error', role: 'alert', 'data-testid': 'conj-error' });
    const names = [...spec.parameters.map((p) => p.name), ...spec.outputs.map((o) => o.name)];
    const presets = cmp ? [[`${cmp.output} > 0`, cmp.positive], [`${cmp.output} < 0`, cmp.negative], [`${cmp.output} == 0`, cmp.zero]].filter((x) => x[1]) : [];
    const add = async () => {
      error.textContent = '';
      if (!text.value.trim()) { error.textContent = 'Write your conjecture first.'; return; }
      try {
        const ast = parse(pred.value);
        if (inferType(ast, (n) => (names.includes(n) ? 'number' : undefined)) !== 'boolean') throw new ExprError('a test expression must be a comparison or logic expression that is true or false');
      } catch (e) {
        error.textContent = `The test expression has a problem: ${e.message}`;
        return;
      }
      wb.conjectures.push({
        id: nextId(allClaims(), 'C'), text: text.value.trim(), quantifier: quant.value, predicate: pred.value.trim(),
        provenance: 'reader', author: '', scope: quant.value === 'forall' ? 'The whole adjustable domain of this model.' : 'Somewhere in the adjustable domain of this model.',
        sourceId: null, quote: '', locator: '', at: null, expected: null, expectedText: null,
      });
      await saveWb();
      renderBelow();
    };
    return h('details', { class: 'conj', 'data-testid': 'conj-details' },
      h('summary', null, "+ I have a conjecture (add a claim of my own, kept apart from the original authors' words)"),
      h('label', null, 'My conjecture', text),
      h('label', null, 'How far this sentence reaches', quant),
      h('label', null, 'Test expression (when does this sentence count as true)', pred),
      presets.length ? h('div', { class: 'row wrap' }, h('span', { class: 'hint' }, 'Common:'), presets.map(([src, label]) => h('button', { type: 'button', class: 'btn tiny', onclick: () => { pred.value = src; } }, `${src} — ${label}`))) : null,
      h('p', { class: 'hint' }, `Write the test expression as a comparison using the variables of this work. Available variables: ${names.join(', ')}.`),
      error,
      h('button', { type: 'button', class: 'btn', 'data-testid': 'conj-add', onclick: add }, 'Add to the verdicts'),
    );
  }

  // ---------- evidence: sources, claims, assumptions, formulas, derivation ----------

  function evidenceSection() {
    const res = exp.getResult();
    const trace = new Map((res?.trace ?? []).map((t) => [t.name, t]));
    const usedBy = (id) => [...spec.parameters, ...spec.outputs].filter((x) => (x.assumptionIds ?? []).includes(id)).map((x) => x.name);
    const sourceOf = (id) => spec.sources.find((s) => s.id === id);
    return h('section', { class: 'card', id: 'evidence' },
      h('h2', null, 'Evidence: from the result back to the source'),

      h('h3', null, 'Claims, source wording and where to find it'),
      spec.claims.map((c) => {
        const src = sourceOf(c.sourceId);
        return h('article', { class: 'claim', id: `claim-${c.id}`, 'data-testid': `claim-${c.id}` },
          h('header', { class: 'row wrap' }, badge(c.id), badge(labelOf(QUANTIFIERS, c.quantifier), 'q'), badge(labelOf(PROVENANCE, c.provenance)), c.author ? h('span', { class: 'hint' }, c.author) : null),
          h('p', { class: 'claim-text' }, c.text),
          h('dl', { class: 'facts' },
            c.scope ? h('dt', null, 'Stated conditions') : null, c.scope ? h('dd', null, c.scope) : null,
            c.quantifier === 'instance' ? h('dt', null, 'The instance it refers to') : null,
            c.quantifier === 'instance' ? h('dd', null, conditionsText(spec, c.at), Object.keys(c.expected ?? {}).length ? `; registered values: ${outputsText(spec, c.expected, Object.keys(c.expected))}` : '') : null,
            h('dt', null, 'Test expression'), h('dd', null, h('code', null, c.predicate)),
            c.quote ? h('dt', null, 'Source wording (short excerpt saved with this version)') : null,
            c.quote ? h('dd', null, h('q', { 'data-testid': `quote-${c.id}` }, c.quote)) : null,
            src || c.locator ? h('dt', null, 'Where to find it') : null,
            src || c.locator ? h('dd', { 'data-testid': `locator-${c.id}` }, c.locator || src?.locator || '', src ? [' — ', h('button', { type: 'button', class: 'link', onclick: () => scrollToId(`source-${src.id}`) }, `source ${src.id}`)] : null,
              c.quotePage && spec.paper ? h('span', { class: 'hint' }, ` ${pageLabel(spec.paper, c.quotePage)} `) : null,
              c.quotePage && paperState(spec, paper) === 'same' && (!c.sourceId || c.sourceId === spec.paper.sourceId) ? h('button', { type: 'button', class: 'link', 'data-testid': `show-page-${c.id}`, onclick: () => showOnPage(c.quotePage, c.quote) }, 'Show on the page') : null) : null,
          ),
        );
      }),

      h('h3', null, 'Sources'),
      spec.sources.map((s) => h('article', { class: 'source', id: `source-${s.id}`, 'data-testid': `source-${s.id}` },
        h('header', { class: 'row wrap' }, badge(s.id), badge(labelOf(SOURCE_KINDS, s.kind), s.kind === 'teaching-variant' ? 'warn' : 'q')),
        h('p', null, h('strong', null, s.title)),
        h('p', null, [s.authors, s.year].filter(Boolean).join(', ')),
        s.locator ? h('p', null, 'Where to find it: ', s.locator) : null,
        s.excerpt ? h('p', null, 'Excerpt: ', h('q', null, s.excerpt),
          s.excerptPage && spec.paper ? h('span', { class: 'hint' }, ` ${pageLabel(spec.paper, s.excerptPage)} `) : null,
          s.excerptPage && paperState(spec, paper) === 'same' && s.id === spec.paper?.sourceId ? h('button', { type: 'button', class: 'link', 'data-testid': `show-page-${s.id}`, onclick: () => showOnPage(s.excerptPage, s.excerpt) }, 'Show on the page') : null)
          : h('p', { class: 'hint' }, 'This source carries no original wording with the work.'),
        s.excerptNote ? h('p', { class: 'hint' }, s.excerptNote) : null,
        s.url ? h('p', null, safeLink(s.url, 'Open the source link')) : null,
      )),

      h('h3', null, 'Assumptions'),
      h('ul', { class: 'assumptions' }, spec.assumptions.map((a) => h('li', { id: `assumption-${a.id}` }, badge(a.id), ' ', a.text,
        usedBy(a.id).length ? h('span', { class: 'hint' }, ` Used by: ${usedBy(a.id).join(', ')}.`) : null))),

      h('h3', { id: 'formulas' }, 'Formulas: definition, values substituted in this run, and the unrounded result'),
      h('p', { class: 'hint' }, res?.status === 'ok' ? `Inputs of this run: ${conditionsText(spec, res.inputs)}. "Substituted in this run" is the expression the interpreter actually executed.` : 'There is no valid result at the moment; only the definitions are listed below.'),
      h('div', { class: 'scroll' }, h('table', { class: 'data formulas', 'data-testid': 'formulas-table' },
        h('thead', null, h('tr', null, ['Quantity', 'Meaning', 'Definition (normalised)', 'Substituted in this run', 'Result (unrounded)', 'Unit', 'Assumptions it relies on'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, spec.outputs.map((o) => {
          const t = trace.get(o.name);
          return h('tr', { id: `formula-${o.name}`, 'data-testid': `formula-${o.name}` },
            h('th', { scope: 'row' }, o.name),
            h('td', null, o.label, o.note ? h('div', { class: 'hint' }, o.note) : null),
            h('td', null, h('code', { class: 'expr' }, `${o.name} = ${t?.expr ?? o.expr}`)),
            h('td', null, t ? h('code', { class: 'subst' }, t.substituted) : '—'),
            h('td', { class: 'numcell raw' }, t ? rawNum(t.value) : '—'),
            h('td', null, o.unit),
            h('td', null, (o.assumptionIds ?? []).map((id) => h('button', { type: 'button', class: 'link', onclick: () => scrollToId(`assumption-${id}`) }, id))),
          );
        })),
      )),

      spec.derivation ? [h('h3', null, 'Short derivation'), h('p', { class: 'pre' }, spec.derivation)] : null,

      h('h3', null, 'Domain, tolerance and program'),
      h('dl', { class: 'facts' },
        spec.parameters.map((p) => [h('dt', null, `${p.name} (${p.label})`), h('dd', null, `Allowed values: ${domainText(p)}. Baseline: ${fmtNum(p.baseline)}.${p.note ? ` ${p.note}` : ''}`)]),
        h('dt', null, 'Registered baseline result'), h('dd', null, outputsText(spec, spec.baseline.expected, Object.keys(spec.baseline.expected ?? {})) || '(none)'),
        h('dt', null, 'Checkpoints'), h('dd', null, spec.checkpoints.length ? spec.checkpoints.map((k) => h('div', null, `${k.id}${k.label ? ` (${k.label})` : ''}: ${conditionsText(spec, k.inputs)} → ${Object.entries(k.expected).map(([n, v]) => `${n} = ${k.expectedText?.[n] && k.expectedText[n] !== rawNum(v) ? `${k.expectedText[n]} = ` : ''}${rawNum(v)}`).join(', ')}`)) : '(none)'),
        h('dt', null, 'Absolute tolerance'), h('dd', null, rawNum(spec.tolerance?.abs)),
        h('dt', null, 'Evidence type'), h('dd', null, labelOf(EVIDENCE_TYPES, spec.baseline?.evidenceType)),
        spec.paper ? h('dt', null, 'Paper file') : null,
        spec.paper ? h('dd', { 'data-testid': 'paper-facts' }, `${spec.paper.fileName || 'PDF'} · ${spec.paper.pages} pages · SHA-256 ${spec.paper.sha256.slice(0, 16)}…`,
          spec.paper.quoteCheck ? ` · when it was published, ${spec.paper.quoteCheck.found} of ${spec.paper.quoteCheck.total} quoted excerpts were found in this file` : ' · the quoted excerpts were not checked against the file at publication',
          spec.paper.draftOrigin ? ' · draft source: ' + spec.paper.draftOrigin : '') : null,
        h('dt', null, 'Program'), h('dd', null, `Restricted expressions, ${runnerText(spec.runner)}: only numbers, named variables, arithmetic, comparisons and logic are interpreted. No arbitrary code, loops or network calls are executed.`),
      ),
      spec.license ? [h('h3', null, 'Sources and adaptation licence'), h('p', null, spec.license)] : null,
    );
  }

  // ---------- comparison curve and full enumeration ----------

  function chartSection() {
    const res = exp.getResult();
    const inputs = res?.status === 'ok' ? res.inputs : baselineInputs(spec);
    const body = h('div');
    const draw = () => clear(body).append(renderChart(spec, inputs, chartParam));
    draw();
    const enumBox = h('div', { 'data-testid': 'enum-box' });
    const showEnum = () => {
      clear(enumBox);
      if (!enumeration) return;
      if (!enumeration.enumerable) { enumBox.append(h('p', { class: 'alert stop' }, `The domain cannot be enumerated: ${enumeration.reason}. An observation at a single input point can still be saved.`)); return; }
      const a = analyzeEnumeration(spec, enumeration);
      const outs = spec.outputs.filter((o) => o.primary !== false);
      enumBox.append(
        h('p', { 'data-testid': 'enum-summary' }, a.text),
        h('ul', null, allClaims().map((c) => h('li', { 'data-testid': `enum-claim-${c.id}` }, badge(c.id), ' ', badge(labelOf(QUANTIFIERS, c.quantifier), 'q'), ` ${analyzeEnumeration(spec, enumeration, c).conclusion}.`))),
        enumeration.count <= 80 ? h('details', null, h('summary', null, `Show all ${enumeration.count} points`),
          h('div', { class: 'scroll' }, h('table', { class: 'data' },
            h('thead', null, h('tr', null, [...enumeration.paramNames, ...outs.map((o) => `${o.name}${o.unit ? ` (${o.unit})` : ''}`)].map((t) => h('th', { scope: 'col' }, t)))),
            h('tbody', null, enumeration.points.map((pt) => h('tr', null,
              enumeration.paramNames.map((n) => h('td', { class: 'numcell' }, fmtNum(pt.inputs[n]))),
              outs.map((o) => h('td', { class: 'numcell' }, fmtNum(pt.outputs[o.name]))),
            ))),
          ))) : null,
      );
    };
    showEnum();
    return h('section', { class: 'card', id: 'curve' },
      h('h2', null, 'Comparison curve and full enumeration'),
      spec.parameters.length > 1 ? h('label', { class: 'inline' }, 'Horizontal axis ', h('select', { value: chartParam, onchange: (e) => { chartParam = e.target.value; draw(); } }, spec.parameters.map((p) => h('option', { value: p.name }, `${p.label} (${p.name})`)))) : null,
      body,
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn', 'data-testid': 'enumerate', disabled: !runnable, onclick: () => { enumeration = enumerateDomain(spec); showEnum(); renderPublish(); } }, 'Enumerate the whole domain'),
        h('span', { class: 'hint' }, 'To say where the turning point lies on the whole given domain, you need a full enumeration or a derivation to back it up. A single-point observation only speaks about that point.'),
      ),
      enumBox,
    );
  }

  // ---------- publish my finding ----------

  function observationPreview(target) {
    const res = exp.getResult();
    if (!target) return '';
    const head = `About claim ${target.id} "${target.text}" (${labelOf(QUANTIFIERS, target.quantifier)})`;
    if (pub.type === 'question') return `${head}: a question is raised with no reproducible run attached yet. It is untested.`;
    if (pub.type === 'domain') {
      if (!enumeration?.enumerable) return `${head}: click "Enumerate the whole domain" above first.`;
      return `${head}: ${analyzeEnumeration(spec, enumeration, target).text}`;
    }
    if (!res || res.status !== 'ok' || exp.isStale()) return `${head}: recompute first to get a valid result.`;
    const v = judgeClaim(spec, target, res);
    return `${head}: at ${conditionsText(spec, res.inputs)}, observed ${outputsText(spec, res.outputs)}. ${v.label}: ${v.text}`;
  }

  function canEnumerate() {
    if (enumeration) return enumeration;
    for (const p of spec.parameters) if (!p.step && p.kind !== 'integer') return { enumerable: false, reason: `${p.name} is continuous, so its values cannot be listed one by one` };
    return { enumerable: true };
  }

  function renderPublish() {
    clear(publishEl);
    if (!runnable) return;
    const claims = allClaims();
    if (!claims.some((c) => c.id === pub.claimId)) pub.claimId = claims[claims.length - 1]?.id ?? null;
    const target = claims.find((c) => c.id === pub.claimId);
    const preview = h('p', { class: 'observation', 'data-testid': 'pub-observation' }, observationPreview(target));
    const refresh = () => { preview.textContent = observationPreview(allClaims().find((c) => c.id === pub.claimId)); };
    const en = canEnumerate();
    const radio = (value, label, disabled, why) => h('label', { class: 'radio' },
      h('input', { type: 'radio', name: 'pub-type', value, checked: pub.type === value, disabled, 'data-testid': `pub-type-${value}`, onchange: () => { pub.type = value; if (value === 'domain' && !enumeration) enumeration = enumerateDomain(spec); refresh(); } }),
      ` ${label}`, disabled && why ? h('span', { class: 'hint' }, ` (${why})`) : null);
    const supported = pub.supports ? records.findings.find((f) => f.id === pub.supports) : null;
    publishEl.append(h('section', { class: 'card publish', id: 'publish' },
      h('h2', null, 'Publish my finding'),
      h('p', { class: 'hint' }, 'Publishing creates a new generation under your name. It remembers the parent version, the conditions you changed, your question and this run. A reversed result, an exact tie, a failed verification or just a question are all worth saving. The parent version is never modified.'),
      supported ? h('p', { class: 'alert info' }, `This finding supplies evidence for the explanation of "${supported.body.statement}". `, h('button', { type: 'button', class: 'link', onclick: () => { pub.supports = null; renderPublish(); } }, 'Remove the link')) : null,
      h('fieldset', null, h('legend', null, 'What I am publishing'),
        radio('observation', 'A result I observed (with this run attached)'),
        radio('domain', 'A conclusion about the whole domain (with a full enumeration attached)', !en.enumerable, en.reason),
        radio('question', 'Only a question (marked "untested")'),
      ),
      h('label', null, 'Which claim is this about', h('select', { 'data-testid': 'pub-claim', value: pub.claimId ?? '', onchange: (e) => { pub.claimId = e.target.value; refresh(); } },
        claims.map((c) => h('option', { value: c.id }, `${c.id} (${labelOf(QUANTIFIERS, c.quantifier)}; ${labelOf(PROVENANCE, c.provenance)}) ${c.text.slice(0, 70)}`)))),
      h('label', null, 'My question or finding', h('textarea', { rows: 2, 'data-testid': 'pub-statement', value: pub.statement, placeholder: 'For example: I found the point where the shortcut turns from helpful to harmful', oninput: (e) => { pub.statement = e.target.value; } })),
      h('p', { class: 'hint' }, 'The sentence below is generated by the program from this run and is saved with the finding:'),
      preview,
      h('label', null, 'My explanation (optional; it will be marked "author\'s conjecture", and evidence can be added later)', h('textarea', { rows: 2, 'data-testid': 'pub-explanation', value: pub.explanation, oninput: (e) => { pub.explanation = e.target.value; } })),
      h('label', null, 'Byline (display name; self-declared, not verified)', h('input', { type: 'text', 'data-testid': 'pub-name', value: pub.name, autocomplete: 'off', oninput: (e) => { pub.name = e.target.value; } })),
      h('p', { class: 'field-error', role: 'alert', 'data-testid': 'pub-error' }, pub.error),
      h('button', { type: 'button', class: 'btn primary', 'data-testid': 'publish-finding', onclick: publish }, 'Sign and publish a new generation'),
    ));
  }

  async function publish() {
    const fail = (msg) => { pub.error = msg; renderPublish(); scrollToId('publish'); };
    pub.error = '';
    const name = pub.name.trim();
    const statement = pub.statement.trim();
    if (!statement) return fail('Write your question or finding.');
    if (!name) return fail('Sign it: enter a display name.');
    const conjectures = pendingClaims().map((c) => ({ ...c, author: name }));
    const claims = [...spec.claims, ...conjectures];
    const target = claims.find((c) => c.id === pub.claimId) ?? claims[0];
    const res = exp.getResult();
    const fresh = res && res.status === 'ok' && !exp.isStale();
    let inputs = null;
    let outputs = null;
    let runId = null;
    let enumRecord = null;
    let judgments = [];
    if (pub.type === 'observation' && !fresh) return fail('Click "Recompute" first to get a valid result before publishing an observation. If it is only a question, choose "Only a question".');
    if (pub.type !== 'question' && fresh) {
      if (!currentRun || currentRunResult !== res) { currentRun = await svc.saveRun(version.id, res, 'explore'); currentRunResult = res; }
      inputs = res.inputs; outputs = res.outputs; runId = currentRun.id;
    }
    if (pub.type === 'observation') {
      judgments = claims.map((c) => { const v = judgeClaim(spec, c, res); return { claimId: c.id, claimText: c.text, quantifier: c.quantifier, code: v.code, label: v.label, text: v.text }; });
    } else if (pub.type === 'domain') {
      if (!enumeration) enumeration = enumerateDomain(spec);
      if (!enumeration.enumerable) return fail(`The domain cannot be enumerated: ${enumeration.reason}.`);
      enumRecord = enumerationRecord(spec, enumeration);
      judgments = claims.map((c) => ({ claimId: c.id, claimText: c.text, quantifier: c.quantifier, code: 'enumeration', label: 'Full enumeration', text: `Full enumeration of ${enumeration.count} points: ${analyzeEnumeration(spec, enumeration, c).conclusion}.` }));
    }
    const observation = observationPreview(target);
    const at = svc.now();
    const finding = await makeFinding({
      versionId: version.id, claimId: target.id, type: pub.type, statement, inputs, runId, observation, judgments,
      explanation: pub.explanation.trim() || null, enumeration: enumRecord, supports: pub.supports, name, now: at,
    });
    const built = branchSpec(spec, { inputs, outputs, conjectures });
    if (built.errors.length) return fail(`The new generation cannot be created: ${built.errors[0].message}`);
    const from = baselineInputs(spec);
    const contribution = [
      changedInputsText(spec, from, inputs ?? from),
      `published ${labelOf(FINDING_PHRASE, pub.type, 'a finding')}: "${statement}"`,
      conjectures.length ? `proposed conjecture ${conjectures.map((c) => c.id).join(', ')}` : null,
    ].filter(Boolean).join('; ');
    const child = await makeChildVersion({
      parent: version, spec: built.spec, name, role: 'brancher', contribution: `${contribution}.`, changeNote: statement,
      branch: { type: pub.type, statement, findingId: finding.id, claimId: target.id, fromInputs: from, toInputs: inputs ?? from }, now: at,
    });
    await svc.saveRecord(finding, { origin: 'local', at });
    await svc.saveRecord(child, { origin: 'local', at });
    if (!(await svc.getName())) await svc.setName(name);
    wb.conjectures = [];
    await saveWb();
    toast(`Published generation ${child.body.generation} under the name ${name}`);
    ctx.navigate(`#/v/${child.id}`);
  }

  // ---------- records: runs, findings and questions, verifications ----------

  function recordsSection() {
    const genOf = new Map(chain.map((v) => [v.id, v.body.generation]));
    const specOf = new Map(chain.map((v) => [v.id, v.body.spec]));
    const runs = records.runs.filter((r) => r.body.versionId === version.id).sort((a, b) => (a.body.executedAt < b.body.executedAt ? 1 : -1));
    const findings = [...records.findings].sort((a, b) => (a.body.createdAt < b.body.createdAt ? 1 : -1));
    const verifs = [...records.verifications].sort((a, b) => (a.body.verifiedAt < b.body.verifiedAt ? 1 : -1));
    return h('section', { class: 'card', id: 'records' },
      h('h2', null, 'Records'),
      h('h3', null, `Runs on this version (${runs.length})`),
      runs.length ? h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'runs-table' },
        h('thead', null, h('tr', null, ['Time', 'Run by', 'Origin', 'Purpose', 'Conditions', 'Status', 'Main outputs'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, runs.slice(0, 40).map((r) => h('tr', { 'data-origin': r.local?.origin, 'data-status': r.body.status },
          h('td', null, fmtDate(r.body.executedAt)),
          h('td', null, r.body.executedBy?.name ?? ''),
          h('td', null, r.local?.origin === 'imported' ? badge("publisher's record (came with the file)", 'warn') : badge('run on this machine', 'ok')),
          h('td', null, labelOf(RUN_PURPOSE, r.body.purpose, '')),
          h('td', null, conditionsText(spec, r.body.inputs)),
          h('td', null, labelOf(RUN_STATUS, r.body.status)),
          h('td', null, r.body.status === 'ok' ? outputsText(spec, r.body.outputs) : (r.body.domainErrors?.[0]?.message ?? r.body.error?.message ?? '')),
        ))),
      )) : h('p', { class: 'hint' }, 'No runs yet. Every "Recompute" and every "Re-run independently" leaves one.'),

      h('h3', null, `Findings and questions along this lineage (${findings.length})`),
      findings.length ? findings.map((f) => h('article', { class: 'finding', 'data-testid': 'finding', 'data-type': f.body.type },
        h('header', { class: 'row wrap' }, badge(labelOf(FINDING_BADGE, f.body.type), f.body.type === 'question' ? 'warn' : 'q'),
          h('span', { class: 'hint' }, `${f.body.author.name} · ${fmtDate(f.body.createdAt)} · made on generation ${genOf.get(f.body.versionId) ?? '?'}`)),
        h('p', { class: 'claim-text' }, f.body.statement),
        h('p', null, f.body.observation),
        f.body.judgments?.length ? h('details', null, h('summary', null, 'Verdict for each claim'), h('ul', null, f.body.judgments.map((j) => h('li', null, badge(j.claimId), ` ${j.label}: ${j.text}`)))) : null,
        f.body.enumeration ? h('p', { class: 'hint' }, `A full enumeration is attached: ${f.body.enumeration.rows.length} points that can be recomputed one by one.`) : null,
        f.body.supports ? h('p', { class: 'hint' }, `This finding supplies evidence for the explanation in ${f.body.supports.slice(0, 12)}….`) : null,
        f.body.explanation ? h('p', null, badge("author's conjecture", 'warn'), ` ${f.body.explanation.text} `,
          runnable ? h('button', { type: 'button', class: 'link', 'data-testid': 'add-evidence', onclick: () => { pub.supports = f.id; renderPublish(); scrollToId('publish'); } }, 'Add evidence for this explanation') : null) : null,
      )) : h('p', { class: 'hint' }, 'No one has published a finding or a question yet.'),

      h('h3', null, `Verification records (${verifs.length})`),
      verifs.length ? verifs.map((v) => h('details', { class: 'verif', 'data-testid': 'verification', 'data-status': v.body.status },
        h('summary', null, badge(labelOf(VERIFY_STATUS, v.body.status), v.body.status === 'consistent' ? 'ok' : 'bad'),
          ` ${v.body.verifier.name} re-ran generation ${genOf.get(v.body.versionId) ?? '?'} independently · ${fmtDate(v.body.verifiedAt)}`,
          v.local?.origin === 'imported' ? " · came with the file (verified in the sender's environment)" : ' · on this machine'),
        verificationPanel(v.body, specOf.get(v.body.versionId) ?? spec, { fresh: false, id: v.id }),
      )) : h('p', { class: 'hint' }, 'No verification records yet.'),
    );
  }

  // ---------- bylines and contributions ----------

  function creditsSection() {
    const rows = [];
    for (const s of spec.sources) {
      if (s.kind === 'teaching-variant') continue;
      rows.push([s.kind === 'original-research' ? 'Original paper author' : 'Textbook or tutorial author', s.authors, `${s.kind === 'original-research' ? 'Stated the original result' : 'Gave the example or formula this work uses'}: ${s.title}${s.year ? ` (${s.year})` : ''}`, `Source ${s.id}`]);
    }
    for (const v of chain) {
      rows.push([labelOf(ROLES, v.body.role, 'Publisher'), `${v.body.publisher.name} (self-declared)`, v.body.contribution || (v.body.parentId ? 'Published this generation.' : 'Created and published generation 1.'), h('a', { href: `#/v/${v.id}` }, `Generation ${v.body.generation} ${v.id.slice(0, 12)}…`)]);
    }
    const genOf = new Map(chain.map((v) => [v.id, v.body.generation]));
    for (const v of records.verifications) {
      rows.push(['Verifier', `${v.body.verifier.name} (self-declared)`, `Re-ran generation ${genOf.get(v.body.versionId)} independently: ${labelOf(VERIFY_STATUS, v.body.status)} (${fmtDate(v.body.verifiedAt)})`, `Record ${v.id.slice(0, 12)}…`]);
    }
    return h('section', { class: 'card', id: 'credits' },
      h('h2', null, 'Bylines and contributions'),
      h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'credits' },
        h('thead', null, h('tr', null, ['Role', 'Byline', 'What they did', 'Reference'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, rows.map((r) => h('tr', { 'data-role': r[0] }, r.map((c) => h('td', null, c))))),
      )),
      h('p', { class: 'hint' }, 'In this first version a byline is a self-declared display name stored with each record. Changing your display name later does not rewrite bylines that were already published.'),
    );
  }

  function renderBelow() {
    clear(belowEl);
    renderBranch();
    if (stageNow() === 'guess') {
      belowEl.append(h('p', { class: 'hint center' }, 'Guess first, or just try it. After that you can see the verdict for each claim, the source evidence, the formulas and the records.'));
      return;
    }
    belowEl.append(safe(judgmentsSection), safe(evidenceSection), safe(chartSection), publishEl, safe(recordsSection), safe(creditsSection));
    renderPublish();
  }

  renderBanner();
  renderTour();
  renderPaper();
  root.append(bannerEl, branchEl, tourEl, exp.el, paperEl, editionEl, verifyEl, exportEl, belowEl);
  renderBelow();
  ctx.onDispose?.(() => { fileRequest++; tour?.destroy(); viewer?.destroy(); paper?.pdf.close(); });
}
