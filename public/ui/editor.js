// The studio: enter a work from blank (or from the template, or from a published version), preview the
// challenge readers will see, reproduce the baseline, and publish a fixed version.
// Everything is entered through the form. Errors in formulas and test expressions appear under their field.
import { h, clear, badge, toast } from './dom.js';
import * as store from '../store.js';
import * as svc from '../services.js';
import { createExperiment } from './experiment.js';
import {
  finalizeSpec, execute, baselineInputs, verifyTargets, overallStatus, conditionsText, outputsText, evalPredicate,
  nextId, rawNum, diffSpecs, SOURCE_KINDS, QUANTIFIERS, PROVENANCE, VIEWS, EVIDENCE_TYPES,
} from '../core/model.js';
import { isIdentifier, FUNCTION_NAMES } from '../core/expr.js';
import { makeRootVersion, makeChildVersion, makeRun } from '../core/records.js';
import { createPaperStudio } from './studio-paper.js';
import { createVisualsStudio } from './studio-visuals.js';

const SECTION_LABEL = {
  title: 'Work · title', question: 'Work · opening question', sources: 'Sources', assumptions: 'Key assumptions', parameters: 'Adjustable parameters',
  outputs: 'Outputs and formulas', comparison: 'Comparison quantity', claims: 'Claims', baseline: 'Baseline', checkpoints: 'Checkpoints',
  tolerance: 'Tolerance', challenge: 'Challenge', runner: 'Program', paper: 'Paper', tour: 'Guided tour',
};
function pathLabel(path) {
  const [head, idx] = path.split('.');
  const base = SECTION_LABEL[head] ?? head;
  return /^\d+$/.test(idx ?? '') ? `${base}, item ${Number(idx) + 1}` : base;
}

const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!Object.hasOwn(o, keys[i]) || o[keys[i]] == null || typeof o[keys[i]] !== 'object') Object.defineProperty(o, keys[i], { value: {}, writable: true, enumerable: true, configurable: true });
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}

export async function renderEditor(root, draftId, ctx) {
  const draft = await store.get('drafts', draftId);
  if (!draft) {
    root.append(h('section', { class: 'card' }, h('h1', null, 'This draft cannot be found'), h('p', null, 'It may have been published or deleted.'), h('a', { class: 'btn', href: '#/' }, 'Back to the library')));
    return;
  }
  const spec = draft.spec;
  draft.meta ??= {};
  for (const k of ['sources', 'assumptions', 'parameters', 'outputs', 'claims', 'checkpoints']) spec[k] ??= [];
  spec.comparison ??= { output: '', positive: '', negative: '', zero: '' };
  spec.baseline ??= {};
  spec.baseline.expectedText ??= Object.fromEntries(Object.entries(spec.baseline.expected ?? {}).map(([k, v]) => [k, rawNum(v)]));
  spec.challenge ??= {};
  spec.challenge.guessOptions ??= [];
  spec.tolerance ??= { abs: '1e-9' };
  for (const c of spec.claims) c.expectedText ??= Object.fromEntries(Object.entries(c.expected ?? {}).map(([k, v]) => [k, rawNum(v)]));
  for (const k of spec.checkpoints) k.expectedText ??= Object.fromEntries(Object.entries(k.expected ?? {}).map(([n, v]) => [n, rawNum(v)]));
  spec.tour ??= { scenes: [] };
  spec.tour.scenes ??= [];

  const parent = draft.parentVersionId ? await store.get('versions', draft.parentVersionId) : null;
  let authorName = await svc.getName();
  let checkedKey = null;
  let saveTimer = null;
  let sideTimer = null;
  let previewKey = null;
  const inputs = new Map();
  const slots = new Map();

  const formEl = h('div', { class: 'editor-form' });
  const previewEl = h('div', { 'data-testid': 'preview' });
  const publishEl = h('div');
  // starting from a paper: the PDF, the AI draft, the quote check and the tour editor
  const paperStudio = await createPaperStudio({
    draft, spec,
    changed: () => changed(), rebuild: () => rebuild(),
    field: (...args) => field(...args), errorSlot: (p) => errorSlot(p),
  });
  let publishing = false;
  // the animated pictures; the tour editor offers them as views
  const visualsStudio = createVisualsStudio({ spec, changed: () => changed(), rebuild: () => rebuild(), field: (...args) => field(...args), errorSlot: (p) => errorSlot(p) });
  paperStudio.setViewOptions?.(visualsStudio.viewOptions);
  ctx.onDispose?.(() => { clearTimeout(sideTimer); paperStudio.destroy(); visualsStudio.destroy(); });

  function saveSoon() {
    draft.updatedAt = svc.now();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.put('drafts', draft), 250);
  }
  function changed() {
    paperStudio.changed();
    saveSoon();
    clearTimeout(sideTimer);
    sideTimer = setTimeout(refreshSide, 200);
  }

  // ---------- fields ----------

  function control(path, { rows, options, placeholder, rebuildOnChange } = {}) {
    const isMeta = path.startsWith('meta.');
    const target = isMeta ? draft : spec;
    const raw = getPath(target, path);
    const value = raw == null ? '' : String(raw);
    const attrs = { 'data-field': path, placeholder, autocomplete: 'off', spellcheck: 'false' };
    let el;
    if (options) el = h('select', { ...attrs, value }, options.map(([v, t]) => h('option', { value: v }, t)));
    else if (rows) el = h('textarea', { ...attrs, rows, value });
    else el = h('input', { ...attrs, type: 'text', value });
    // When a select shows an option that differs from the stored value (an empty value, say), the screen wins,
    // so nothing ever looks chosen without being chosen.
    if (options && el.value !== value) setPath(target, path, el.value);
    el.addEventListener(options ? 'change' : 'input', () => {
      setPath(target, path, el.value);
      // Typing a note about the release must not rebuild the publish box under the cursor.
      if (isMeta) saveSoon(); else changed();
    });
    if (rebuildOnChange) el.addEventListener('change', () => rebuild());
    inputs.set(path, el);
    return el;
  }

  // The names of the values of a whole-number parameter, one per line: the groups of a study, say.
  function choicesField(p, i) {
    const path = `parameters.${i}.choices`;
    const NL = String.fromCharCode(10);
    const area = h('textarea', { rows: 3, 'data-field': path, placeholder: ['Placebo', 'Low dose', 'High dose'].join(NL), value: (p.choices ?? []).join(NL),
      oninput: () => { const lines = area.value.split(NL).map((s) => s.trim()).filter(Boolean); if (lines.length) p.choices = lines; else delete p.choices; changed(); } });
    return h('label', { class: 'field wide' }, h('span', { class: 'field-label' }, 'Names of the values (optional, one per line)'), area,
      h('span', { class: 'hint' }, 'For a whole-number parameter: one name for each allowed value, from the minimum. Readers then see the name instead of the number.'), errorSlot(path));
  }

  function errorSlot(path) {
    const slot = h('span', { class: 'field-error', role: 'alert', 'data-error-for': path });
    slots.set(path, slot);
    return slot;
  }

  function field(path, label, opts = {}) {
    return h('label', { class: `field${opts.wide ? ' wide' : ''}` },
      h('span', { class: 'field-label' }, label),
      control(path, opts),
      opts.hint ? h('span', { class: 'hint' }, opts.hint) : null,
      errorSlot(path),
    );
  }

  function checks(path, label) {
    const list = getPath(spec, path) ?? [];
    if (!spec.assumptions.length) return h('p', { class: 'hint wide' }, `${label}: add entries under "Key assumptions" first, then you can tick them here.`);
    return h('div', { class: 'field wide' },
      h('span', { class: 'field-label' }, label),
      h('div', { class: 'row wrap' }, spec.assumptions.map((a) => h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', checked: list.includes(a.id), 'data-check': `${path}:${a.id}`,
          onchange: (e) => {
            const cur = new Set(getPath(spec, path) ?? []);
            if (e.target.checked) cur.add(a.id); else cur.delete(a.id);
            setPath(spec, path, spec.assumptions.map((x) => x.id).filter((id) => cur.has(id)));
            changed();
          },
        }), ` ${a.id}`))),
      errorSlot(path),
    );
  }

  function listSection({ key, title, hint, addLabel, make, row, legend }) {
    return h('section', { class: 'card', id: `sec-${key}` },
      h('h2', null, title),
      hint ? h('p', { class: 'hint' }, hint) : null,
      errorSlot(key),
      spec[key].map((item, i) => h('fieldset', { class: 'item', 'data-item': `${key}.${i}` },
        h('legend', null, legend(item, i)),
        h('div', { class: 'grid' }, row(item, i)),
        h('button', { type: 'button', class: 'link danger', 'data-remove': `${key}.${i}`, onclick: () => { spec[key].splice(i, 1); changed(); rebuild(); } }, 'Remove this item'),
      )),
      h('button', { type: 'button', class: 'btn', 'data-add': key, onclick: () => { spec[key].push(make()); changed(); rebuild(); } }, addLabel),
    );
  }

  const paramNames = () => spec.parameters.map((p) => String(p.name ?? '').trim()).filter(isIdentifier);
  const outputNames = () => spec.outputs.map((o) => String(o.name ?? '').trim()).filter(isIdentifier);
  const sourceOptions = () => [['', '(no source)'], ...spec.sources.map((s) => [s.id, `${s.id} ${String(s.title ?? '').slice(0, 40)}`])];

  const inputFields = (base) => paramNames().map((n) => field(`${base}.${n}`, `Value of ${n}`, { placeholder: 'a number' }));
  const expectedFields = (base) => outputNames().map((n) => field(`${base}.${n}`, `Expected value of ${n}`, { placeholder: 'a number or a constant expression; may be empty' }));

  // ---------- the form ----------

  // Rebuilding the form removes the input being edited, which fires one more change event.
  // A flag blocks the re-entry (the content was already written to the draft on the input event).
  let rebuilding = false;
  function rebuild() {
    if (rebuilding) return;
    rebuilding = true;
    try { rebuildNow(); } finally { rebuilding = false; }
  }

  function rebuildNow() {
    const y = window.scrollY;
    if (formEl.contains(document.activeElement)) document.activeElement.blur();
    inputs.clear();
    slots.clear();
    clear(formEl);
    spec.tour ??= { scenes: [] };
    formEl.append(
      paperStudio.paperSection(),

      h('section', { class: 'card', id: 'sec-work' },
        h('h2', null, 'Work'),
        h('div', { class: 'grid' },
          field('title', 'Title', { wide: true, placeholder: 'For example: Give a program eight cores: is it eight times faster?' }),
          field('question', 'Opening question (the first sentence a reader sees)', { wide: true }),
          field('intro', 'Intro (optional)', { wide: true, rows: 2 }),
          field('view', 'View', { options: Object.entries(VIEWS) }),
        ),
      ),

      listSection({
        key: 'sources', title: 'Sources', addLabel: '+ Add a source',
        hint: 'Register original research, textbook or tutorial examples, and your own recomputed teaching variants separately. For a source you may not redistribute, carry only the necessary short excerpt and where to find it.',
        make: () => ({ id: nextId(spec.sources, 'S'), kind: 'original-research', title: '', authors: '', year: '', url: '', locator: '', excerpt: '', excerptNote: '' }),
        legend: (s) => `Source ${s.id}`,
        row: (s, i) => [
          field(`sources.${i}.kind`, 'Kind', { options: Object.entries(SOURCE_KINDS) }),
          field(`sources.${i}.year`, 'Year'),
          field(`sources.${i}.title`, 'Title of the source', { wide: true }),
          field(`sources.${i}.authors`, 'Authors'),
          field(`sources.${i}.url`, 'Link', { placeholder: 'https://' }),
          field(`sources.${i}.locator`, 'Where to find it (page / section / figure)', { wide: true }),
          field(`sources.${i}.excerpt`, 'Excerpt (original wording; leave empty if you have not checked the source)', { wide: true, rows: 2 }),
          spec.paper ? field(`sources.${i}.excerptPage`, 'PDF page of this excerpt') : null,
          field(`sources.${i}.excerptNote`, 'Note on the excerpt (origin, permission, how its notation maps to this work)', { wide: true, rows: 2 }),
        ],
      }),

      listSection({
        key: 'assumptions', title: 'Key assumptions', addLabel: '+ Add an assumption',
        hint: 'Every assumption has a stable id (A1, A2, …). Removing another entry does not renumber it. Parameters and formulas can tick the ones they rely on.',
        make: () => ({ id: nextId(spec.assumptions, 'A'), text: '' }),
        legend: (a) => `Assumption ${a.id}`,
        row: (a, i) => [field(`assumptions.${i}.text`, 'Text', { wide: true, rows: 2 })],
      }),

      listSection({
        key: 'parameters', title: 'Adjustable parameters', addLabel: '+ Add a parameter',
        hint: 'The quantities a reader may change. An input outside the allowed values is refused, and the allowed range is shown.',
        make: () => ({ name: '', label: '', unit: '', kind: 'real', min: '', max: '', step: '', baseline: '', assumptionIds: [], note: '' }),
        legend: (p, i) => `Parameter ${p.name || i + 1}`,
        row: (p, i) => [
          field(`parameters.${i}.name`, 'Variable name', { rebuildOnChange: true, placeholder: 'e.g. s, p, N' }),
          field(`parameters.${i}.label`, 'Display name'),
          field(`parameters.${i}.unit`, 'Unit (optional)'),
          field(`parameters.${i}.kind`, 'Type', { options: [['real', 'Real number'], ['integer', 'Whole number']] }),
          field(`parameters.${i}.min`, 'Minimum'),
          field(`parameters.${i}.max`, 'Maximum'),
          field(`parameters.${i}.step`, 'Step (optional)', { hint: 'Empty: a real number varies continuously, a whole number goes one by one' }),
          field(`parameters.${i}.baseline`, 'Baseline value'),
          field(`parameters.${i}.note`, 'Note (optional)', { wide: true }),
          choicesField(p, i),
          checks(`parameters.${i}.assumptionIds`, 'Assumptions it relies on'),
        ],
      }),

      listSection({
        key: 'outputs', title: 'Outputs and formulas', addLabel: '+ Add an output',
        hint: `A formula may only use parameters and the outputs listed before it, plus + - * / ^, parentheses and the functions ${FUNCTION_NAMES.join(', ')}. Arbitrary code, loops and network calls cannot be written.`,
        make: () => ({ name: '', label: '', unit: '', expr: '', assumptionIds: [], note: '', primary: true }),
        legend: (o, i) => `Output ${o.name || i + 1}`,
        row: (o, i) => [
          field(`outputs.${i}.name`, 'Variable name', { rebuildOnChange: true }),
          field(`outputs.${i}.label`, 'Display name'),
          field(`outputs.${i}.unit`, 'Unit'),
          field(`outputs.${i}.primary`, 'In the results', { options: [['true', 'Show as a main result'], ['false', 'Show as an intermediate quantity']] }),
          field(`outputs.${i}.expr`, 'Formula', { wide: true, placeholder: 'For example 1 / (s + (1 - s)/p)' }),
          field(`outputs.${i}.note`, 'Derivation note (optional)', { wide: true }),
          checks(`outputs.${i}.assumptionIds`, 'Assumptions it relies on'),
        ],
      }),

      h('section', { class: 'card', id: 'sec-comparison' },
        h('h2', null, 'Comparison quantity (optional)'),
        h('p', { class: 'hint' }, 'If the work compares "before" with "after", choose an output that is a difference. The program can then say "direction reversed" or "exact tie". Leave it empty if you do not need it.'),
        h('div', { class: 'grid' },
          field('comparison.output', 'Comparison quantity', { options: [['', '(none)'], ...outputNames().map((n) => [n, n])] }),
          field('comparison.positive', 'A positive value means'),
          field('comparison.negative', 'A negative value means'),
          field('comparison.zero', 'Zero means'),
        ),
      ),

      listSection({
        key: 'claims', title: 'Claims that can be tested', addLabel: '+ Add a claim',
        hint: "Every sentence must say how far it reaches: one example, the existence of some case, or all inputs in the domain. Mark the original authors' words apart from your own paraphrase or inference.",
        make: () => ({ id: nextId(spec.claims, 'C'), text: '', quantifier: 'instance', predicate: '', provenance: 'adapter', author: '', scope: '', sourceId: '', quote: '', locator: '', at: {}, expectedText: {} }),
        legend: (c) => `Claim ${c.id}`,
        row: (c, i) => [
          field(`claims.${i}.text`, 'Claim', { wide: true, rows: 2 }),
          field(`claims.${i}.quantifier`, 'How far it reaches', { options: Object.entries(QUANTIFIERS), rebuildOnChange: true }),
          field(`claims.${i}.provenance`, 'Whose statement this is', { options: Object.entries(PROVENANCE) }),
          field(`claims.${i}.predicate`, 'Test expression (when it counts as true)', { placeholder: 'For example S == 8 or delta > 0' }),
          field(`claims.${i}.author`, 'Stated by'),
          field(`claims.${i}.scope`, 'Stated conditions (in words)', { wide: true }),
          field(`claims.${i}.sourceId`, 'Source it points to', { options: sourceOptions() }),
          field(`claims.${i}.locator`, 'Where to find it'),
          field(`claims.${i}.quote`, 'Source wording (optional)', { wide: true }),
          spec.paper ? field(`claims.${i}.quotePage`, 'PDF page of this wording') : null,
          ...(c.quantifier === 'instance' ? [
            h('p', { class: 'hint wide' }, 'Conditions and values of this one example:'),
            ...inputFields(`claims.${i}.at`),
            ...expectedFields(`claims.${i}.expectedText`),
          ] : []),
        ],
      }),

      h('section', { class: 'card', id: 'sec-baseline' },
        h('h2', null, 'Baseline, checkpoints and tolerance'),
        h('p', { class: 'hint' }, `The baseline inputs are the "baseline value" of each parameter: ${paramNames().length ? spec.parameters.filter((p) => isIdentifier(String(p.name ?? '').trim())).map((p) => `${p.name} = ${p.baseline ?? ''}`).join(', ') : '(add a parameter first)'}. Register the outputs you expect here. They must reproduce on this machine before you can publish.`),
        errorSlot('baseline.expected'),
        h('div', { class: 'grid' },
          ...expectedFields('baseline.expectedText'),
          field('baseline.evidenceType', 'Evidence type', { options: Object.entries(EVIDENCE_TYPES), hint: 'This studio publishes formula-based experiments. Use “Create a football challenge” in the library to publish an empirical work.' }),
          field('tolerance.abs', 'Absolute tolerance', { placeholder: '1e-9' }),
        ),
      ),

      listSection({
        key: 'checkpoints', title: 'Checkpoints (other conditions with registered expected values)', addLabel: '+ Add a checkpoint',
        hint: 'When a third person re-runs the work independently, the baseline and every checkpoint are recomputed and compared with the values registered here.',
        make: () => ({ id: nextId(spec.checkpoints, 'K'), label: '', sourceId: '', inputs: {}, expectedText: {} }),
        legend: (k) => `Checkpoint ${k.id}`,
        row: (k, i) => [
          field(`checkpoints.${i}.label`, 'Name (optional)'),
          field(`checkpoints.${i}.sourceId`, 'Where the values come from', { options: sourceOptions() }),
          ...inputFields(`checkpoints.${i}.inputs`),
          ...expectedFields(`checkpoints.${i}.expectedText`),
          errorSlot(`checkpoints.${i}.expected`),
        ],
      }),

      h('section', { class: 'card', id: 'sec-challenge' },
        h('h2', null, 'Challenge and guesses'),
        h('div', { class: 'grid' },
          field('challenge.prompt', 'The challenge left for the reader', { wide: true, rows: 2 }),
          field('challenge.guessPrompt', 'Prompt for "take a guess" (optional)', { wide: true }),
        ),
        h('p', { class: 'hint' }, 'Guess options (optional): give each option a condition. The program uses the real baseline result to tell readers whether they guessed right.'),
        spec.challenge.guessOptions.map((g, i) => h('fieldset', { class: 'item' },
          h('legend', null, `Option ${i + 1}`),
          h('div', { class: 'grid' },
            field(`challenge.guessOptions.${i}.label`, 'Option text'),
            field(`challenge.guessOptions.${i}.when`, 'Which result makes it right', { placeholder: 'For example S < 8' }),
          ),
          h('button', { type: 'button', class: 'link danger', onclick: () => { spec.challenge.guessOptions.splice(i, 1); changed(); rebuild(); } }, 'Remove this item'),
        )),
        h('button', { type: 'button', class: 'btn', 'data-add': 'guessOptions', onclick: () => { spec.challenge.guessOptions.push({ label: '', when: '' }); changed(); rebuild(); } }, '+ Add a guess option'),
      ),

      visualsStudio.section(),

      paperStudio.tourSection(),

      h('section', { class: 'card', id: 'sec-text' },
        h('h2', null, 'Derivation and licence'),
        h('div', { class: 'grid' },
          field('derivation', 'Short derivation (readers can read it under "Evidence")', { wide: true, rows: 4 }),
          field('license', 'Sources and adaptation licence note', { wide: true, rows: 3 }),
        ),
      ),
    );
    window.scrollTo(0, y);
    refreshSide();
  }

  // ---------- validation, preview, publishing ----------

  function refreshSide() {
    clearTimeout(sideTimer);
    for (const o of spec.outputs) if (typeof o.primary === 'string') o.primary = o.primary !== 'false';
    const { spec: finalSpec, errors } = finalizeSpec(spec);
    const byPath = new Map();
    for (const e of errors) byPath.set(e.path, [...(byPath.get(e.path) ?? []), e.message]);
    for (const [path, slot] of slots) {
      const msgs = byPath.get(path);
      slot.textContent = msgs ? msgs.join('; ') : '';
      inputs.get(path)?.classList.toggle('invalid', !!msgs);
    }
    // Errors about expected values are reported at *.expected.X while the field lives at *.expectedText.X.
    for (const [path, msgs] of byPath) {
      const alt = path.replace('.expected.', '.expectedText.');
      if (alt !== path && slots.has(alt)) { slots.get(alt).textContent = msgs.join('; '); inputs.get(alt)?.classList.add('invalid'); }
    }
    const key = errors.length ? null : JSON.stringify(finalSpec);
    renderPreview(finalSpec, errors, key);
    renderPublish(finalSpec, errors, key);
  }

  function renderPreview(finalSpec, errors, key) {
    if (key && key === previewKey) return;
    previewKey = key;
    paperStudio.clearPreview();
    clear(previewEl);
    if (errors.length) {
      previewEl.append(h('p', { class: 'hint' }, `Fix the ${errors.length} marked item${errors.length === 1 ? '' : 's'}, and the challenge readers will actually see appears here.`));
      return;
    }
    const hasGuess = finalSpec.challenge.guessOptions.length > 0;
    const exp = createExperiment({
      spec: finalSpec, inputs: baselineInputs(finalSpec), stage: hasGuess ? 'guess' : 'explore', preview: true,
      onRun: (inp) => exp.setResult(execute(finalSpec, inp)),
      onReveal: (choice) => {
        const r = execute(finalSpec, baselineInputs(finalSpec));
        const opts = finalSpec.challenge.guessOptions;
        const actual = r.status === 'ok' ? opts.findIndex((o) => { try { return evalPredicate(finalSpec, o.when, r); } catch { return false; } }) : -1;
        const text = `${choice === null ? '' : `You guessed "${opts[choice].label}". `}This machine computed: ${actual >= 0 ? `"${opts[actual].label}"` : '(no option matches the result)'} — ${outputsText(finalSpec, r.outputs)}.`;
        exp.setStage('explore', { hit: choice === null ? null : choice === actual, text });
        exp.setResult(r);
      },
    });
    exp.setResult(execute(finalSpec, baselineInputs(finalSpec)));
    const tourPreview = paperStudio.previewTour(finalSpec, (inputs) => {
      exp.setInputs(inputs);
      exp.setStage('explore');
      exp.setResult(execute(finalSpec, inputs));
      exp.el.scrollIntoView({ block: 'start' });
    });
    if (tourPreview) previewEl.append(tourPreview);
    previewEl.append(exp.el);
  }

  function baselineTable(finalSpec) {
    const targets = [{ target: { type: 'baseline', id: 'baseline', label: 'Baseline' }, inputs: baselineInputs(finalSpec), expected: finalSpec.baseline.expected }];
    for (const k of finalSpec.checkpoints) targets.push({ target: { type: 'checkpoint', id: k.id, label: `Checkpoint ${k.id}${k.label ? ` · ${k.label}` : ''}` }, inputs: k.inputs, expected: k.expected });
    const items = verifyTargets(finalSpec, targets);
    const status = overallStatus(items);
    const rows = [];
    for (const it of items) {
      if (!it.comparisons.length) {
        rows.push(h('tr', { 'data-target': it.target.id }, h('td', null, it.target.label), h('td', null, conditionsText(finalSpec, it.inputs)), h('td', { colspan: 5 }, it.message), h('td', null, badge('no result', 'bad'))));
        continue;
      }
      it.comparisons.forEach((c, i) => rows.push(h('tr', { 'data-target': it.target.id, 'data-output': c.name, 'data-pass': String(c.pass) },
        i === 0 ? h('td', { rowspan: it.comparisons.length }, it.target.label) : null,
        i === 0 ? h('td', { rowspan: it.comparisons.length }, conditionsText(finalSpec, it.inputs)) : null,
        h('td', null, `${c.name}${c.unit ? ` (${c.unit})` : ''}`),
        h('td', { class: 'numcell rec' }, rawNum(c.recorded)),
        h('td', { class: 'numcell mine' }, c.recomputed === null ? '—' : rawNum(c.recomputed)),
        h('td', { class: 'numcell' }, c.absDiff === null ? '—' : rawNum(c.absDiff)),
        h('td', { class: 'numcell tol' }, rawNum(c.tolerance)),
        h('td', null, badge(c.pass ? 'match' : 'mismatch', c.pass ? 'ok' : 'bad')),
      )));
    }
    return {
      ok: status === 'consistent',
      el: h('div', { class: `baseline-check ${status === 'consistent' ? 'ok' : 'bad'}`, 'data-testid': 'baseline-check', 'data-status': status },
        h('p', null, h('strong', null, status === 'consistent'
          ? 'The baseline and the checkpoints reproduce: the values computed on this machine match the expected values you registered, within the tolerance.'
          : 'Not ready to publish: the values computed on this machine do not match the registered expected values, or cannot be computed. Check the formulas and the expected values.')),
        h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'baseline-table' },
          h('thead', null, h('tr', null, ['Item', 'Conditions (actual inputs)', 'Output', 'Registered expected value', 'Computed here', 'Difference', 'Tolerance', 'Result'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', null, rows),
        )),
      ),
    };
  }

  function renderPublish(finalSpec, errors, key) {
    clear(publishEl);
    const checkEl = h('div');
    let baselineOk = false;
    if (key && checkedKey === key) {
      const t = baselineTable(finalSpec);
      baselineOk = t.ok;
      checkEl.append(t.el);
    }
    const noChange = parent && !errors.length && !diffSpecs(parent.body.spec, finalSpec).some((i) => i.kind !== 'same');
    const canPublish = () => !errors.length && baselineOk && !noChange && authorName.trim().length > 0;
    const publishBtn = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'publish-version', onclick: async () => {
      if (publishing) return;
      publishing = true;
      publishBtn.disabled = true;
      try { await publish(finalSpec, key); }
      catch (e) { toast(e.message, 'bad'); }
      finally { publishing = false; publishBtn.disabled = !canPublish(); }
    } }, parent ? 'Sign and publish a new generation' : 'Sign and publish generation 1');
    publishBtn.disabled = !canPublish();
    const nameInput = h('input', { type: 'text', value: authorName, 'data-testid': 'author-name', autocomplete: 'off', oninput: (e) => { authorName = e.target.value; publishBtn.disabled = !canPublish(); } });
    const focusError = (path) => {
      const el = inputs.get(path) ?? inputs.get(path.replace('.expected.', '.expectedText.'));
      const sec = document.getElementById(`sec-${path.split('.')[0]}`);
      (el ?? sec)?.scrollIntoView({ block: 'center' });
      el?.focus();
    };
    publishEl.append(h('section', { class: 'card publish', id: 'sec-publish' },
      h('h2', null, 'Run the baseline and publish'),
      errors.length ? h('div', { class: 'alert stop', 'data-testid': 'error-summary' },
        h('p', null, h('strong', null, `${errors.length} item${errors.length === 1 ? '' : 's'} still need fixing:`)),
        h('ul', null, errors.map((e) => h('li', null, h('button', { type: 'button', class: 'link', onclick: () => focusError(e.path) }, pathLabel(e.path)), ` ${e.message}`))),
      ) : h('p', { class: 'alert ok', 'data-testid': 'no-errors' }, 'The form passes validation.'),
      h('button', { type: 'button', class: 'btn', 'data-testid': 'run-baseline', disabled: errors.length > 0, onclick: () => { checkedKey = JSON.stringify(finalizeSpec(spec).spec); refreshSide(); } }, 'Run the baseline and checkpoints'),
      checkEl,
      noChange ? h('p', { class: 'alert stop' }, 'The content is identical to the parent version, so there is nothing to publish.') : null,
      h('div', { class: 'grid' },
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Byline (display name)'), nameInput, h('span', { class: 'hint' }, 'Self-declared, not verified. It is stored with the version, and changing your display name later does not rewrite it.')),
        field('meta.contribution', 'Contribution (what I did)', { wide: true, rows: 2, placeholder: parent ? 'For example: widened the domain to …, added one assumption' : 'For example: created the work from the tutorial formula and published generation 1' }),
        parent ? field('meta.changeNote', 'Note on this revision', { wide: true, rows: 2 }) : null,
      ),
      h('p', { class: 'hint' }, 'A published version is a read-only snapshot with a stable version id. To change it later you can only publish a new generation on top of it.'),
      publishBtn,
    ));
  }

  async function publish(finalSpec, checked) {
    const name = authorName.trim();
    if (!name) return;
    finalSpec = await paperStudio.beforePublish(finalSpec);
    if (!root.isConnected || JSON.stringify(finalizeSpec(spec).spec) !== checked) throw new Error('The draft changed. Check the baseline again before publishing.');
    const at = svc.now();
    const contribution = String(draft.meta.contribution ?? '').trim();
    const version = parent
      ? await makeChildVersion({ parent, spec: finalSpec, name, role: 'reviser', contribution: contribution || 'Revised the parent version.', changeNote: String(draft.meta.changeNote ?? '').trim(), now: at })
      : await makeRootVersion({ spec: finalSpec, name, contribution: contribution || 'Created and published generation 1.', now: at });
    await svc.saveRecord(version, { origin: 'local', at });
    if (!(await svc.getName())) await svc.setName(name);
    const baseline = execute(finalSpec, baselineInputs(finalSpec));
    await svc.saveRecord(await makeRun({ versionId: version.id, result: baseline, name, purpose: 'baseline', now: at }), { origin: 'local', at });
    clearTimeout(saveTimer);
    await store.del('drafts', draft.id);
    toast(`Published generation ${version.body.generation} under the name ${name}`);
    ctx.navigate(`#/v/${version.id}`);
  }

  root.append(
    h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, 'Studio · draft (editable)'),
      h('h1', null, parent ? `Revise "${parent.body.spec.title}"` : 'Create a work'),
      parent
        ? h('p', null, `This draft revises the published generation ${parent.body.generation} (`, h('a', { href: `#/v/${parent.id}` }, parent.id), '). The parent version is read-only and will not be changed; publishing creates a new generation that points to it.')
        : h('p', null, 'A work is built around one claim that can be tested. Fill in the form below, preview the challenge readers will see, reproduce the baseline on this machine, then publish a fixed version. The draft is saved automatically in this browser.'),
      h('div', { class: 'row wrap' },
        h('a', { class: 'btn primary', href: `#/preview/${draft.id}`, 'data-testid': 'studio-play' }, '▶ Play this draft as readers will see it'),
        draft.meta.ai ? h('span', { class: 'hint' }, `Drafted by ${draft.meta.ai.origin}. Check every claim against the paper before you publish.`) : null),
    ),
    formEl,
    h('section', { class: 'card' }, h('h2', null, 'Preview: the challenge readers will actually see'), previewEl),
    publishEl,
  );
  rebuild();
}
