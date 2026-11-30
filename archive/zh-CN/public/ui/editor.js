// 创作器：从空白（或模板、或某个已发行版本）录入一件作品，预览读者看到的挑战，运行基线，发行固定版本。
// 所有内容都经表单录入；公式与判定式的错误显示在对应字段下面。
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

const SECTION_LABEL = {
  title: '作品 · 标题', question: '作品 · 开场问题', sources: '来源', assumptions: '假设', parameters: '可调参数', outputs: '输出与公式',
  comparison: '对照量', claims: '主张', baseline: '基线', checkpoints: '检查点', tolerance: '容差', challenge: '挑战', runner: '程序',
};
function pathLabel(path) {
  const [head, idx] = path.split('.');
  const base = SECTION_LABEL[head] ?? head;
  return /^\d+$/.test(idx ?? '') ? `${base} 第 ${Number(idx) + 1} 项` : base;
}

const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (o[keys[i]] == null || typeof o[keys[i]] !== 'object') o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}

export async function renderEditor(root, draftId, ctx) {
  const draft = await store.get('drafts', draftId);
  if (!draft) {
    root.append(h('section', { class: 'card' }, h('h1', null, '找不到这份草稿'), h('p', null, '它可能已经发行或被删除。'), h('a', { class: 'btn', href: '#/' }, '回到书架')));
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

  function changed() {
    draft.updatedAt = svc.now();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.put('drafts', draft), 250);
    clearTimeout(sideTimer);
    sideTimer = setTimeout(refreshSide, 200);
  }

  // ---------- 字段 ----------

  function control(path, { rows, options, placeholder, rebuildOnChange } = {}) {
    const target = path.startsWith('meta.') ? draft : spec;
    const raw = getPath(target, path);
    const value = raw == null ? '' : String(raw);
    const attrs = { 'data-field': path, placeholder, autocomplete: 'off', spellcheck: 'false' };
    let el;
    if (options) el = h('select', { ...attrs, value }, options.map(([v, t]) => h('option', { value: v }, t)));
    else if (rows) el = h('textarea', { ...attrs, rows, value });
    else el = h('input', { ...attrs, type: 'text', value });
    // 下拉框显示的选项与草稿里的值不一致时（例如空值），以界面为准，避免“看着选了、其实没选”
    if (options && el.value !== value) setPath(target, path, el.value);
    const isMeta = path.startsWith('meta.');
    el.addEventListener(options ? 'change' : 'input', () => {
      setPath(target, path, el.value);
      if (isMeta) { draft.updatedAt = svc.now(); clearTimeout(saveTimer); saveTimer = setTimeout(() => store.put('drafts', draft), 250); } else changed();
    });
    if (rebuildOnChange) el.addEventListener('change', () => rebuild());
    inputs.set(path, el);
    return el;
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
    if (!spec.assumptions.length) return h('p', { class: 'hint wide' }, `${label}：先在“假设”里添加条目，这里才能勾选。`);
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
        h('button', { type: 'button', class: 'link danger', 'data-remove': `${key}.${i}`, onclick: () => { spec[key].splice(i, 1); changed(); rebuild(); } }, '删除这一项'),
      )),
      h('button', { type: 'button', class: 'btn', 'data-add': key, onclick: () => { spec[key].push(make()); changed(); rebuild(); } }, addLabel),
    );
  }

  const paramNames = () => spec.parameters.map((p) => String(p.name ?? '').trim()).filter(isIdentifier);
  const outputNames = () => spec.outputs.map((o) => String(o.name ?? '').trim()).filter(isIdentifier);
  const sourceOptions = () => [['', '（不指向来源）'], ...spec.sources.map((s) => [s.id, `${s.id} ${String(s.title ?? '').slice(0, 30)}`])];

  const inputFields = (base) => paramNames().map((n) => field(`${base}.${n}`, `${n} 取值`, { placeholder: '数值' }));
  const expectedFields = (base, hint) => outputNames().map((n) => field(`${base}.${n}`, `${n} 的期望值`, { placeholder: '数字或常数算式，可留空', hint }));

  // ---------- 表单 ----------

  // 重建表单时，正在编辑的输入框被移除会再触发一次 change；用标志挡住重入（内容早已在 input 事件里写进草稿）。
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
    formEl.append(
      h('section', { class: 'card', id: 'sec-work' },
        h('h2', null, '作品'),
        h('div', { class: 'grid' },
          field('title', '作品标题', { wide: true, placeholder: '例如：给程序加八个核，能快八倍吗？' }),
          field('question', '开场问题（读者第一眼看到的那句话）', { wide: true }),
          field('intro', '导语（可选）', { wide: true, rows: 2 }),
          field('view', '展示视图', { options: Object.entries(VIEWS) }),
        ),
      ),

      listSection({
        key: 'sources', title: '来源', addLabel: '＋ 添加来源',
        hint: '原始研究、教材或教程的算例、以及你自己重算的教学变体要分开登记。没有再分发权的文献，只带必要的短摘和定位。',
        make: () => ({ id: nextId(spec.sources, 'S'), kind: 'original-research', title: '', authors: '', year: '', url: '', locator: '', excerpt: '', excerptNote: '' }),
        legend: (s) => `来源 ${s.id}`,
        row: (s, i) => [
          field(`sources.${i}.kind`, '类型', { options: Object.entries(SOURCE_KINDS) }),
          field(`sources.${i}.year`, '年份'),
          field(`sources.${i}.title`, '原文题名', { wide: true }),
          field(`sources.${i}.authors`, '作者'),
          field(`sources.${i}.url`, '链接', { placeholder: 'https://' }),
          field(`sources.${i}.locator`, '定位（页／节／图号）', { wide: true }),
          field(`sources.${i}.excerpt`, '原文短摘（原句；没有核对过原文就留空）', { wide: true, rows: 2 }),
          field(`sources.${i}.excerptNote`, '短摘说明（出处、授权、与本作品记号的对应）', { wide: true, rows: 2 }),
        ],
      }),

      listSection({
        key: 'assumptions', title: '关键假设', addLabel: '＋ 添加假设',
        hint: '每条假设有稳定标识（A1、A2…），删除其它条目不会重新编号；参数和公式可以勾选它依赖哪几条。',
        make: () => ({ id: nextId(spec.assumptions, 'A'), text: '' }),
        legend: (a) => `假设 ${a.id}`,
        row: (a, i) => [field(`assumptions.${i}.text`, '内容', { wide: true, rows: 2 })],
      }),

      listSection({
        key: 'parameters', title: '可调参数', addLabel: '＋ 添加参数',
        hint: '读者能改的量。超出取值范围的输入会被拒绝并显示允许范围。',
        make: () => ({ name: '', label: '', unit: '', kind: 'real', min: '', max: '', step: '', baseline: '', assumptionIds: [], note: '' }),
        legend: (p, i) => `参数 ${p.name || i + 1}`,
        row: (p, i) => [
          field(`parameters.${i}.name`, '变量名', { rebuildOnChange: true, placeholder: '如 s、p、N' }),
          field(`parameters.${i}.label`, '显示名'),
          field(`parameters.${i}.unit`, '单位（可留空）'),
          field(`parameters.${i}.kind`, '类型', { options: [['real', '实数'], ['integer', '整数']] }),
          field(`parameters.${i}.min`, '最小值'),
          field(`parameters.${i}.max`, '最大值'),
          field(`parameters.${i}.step`, '步长（可留空）', { hint: '留空：实数连续取值，整数逐一取值' }),
          field(`parameters.${i}.baseline`, '基线值'),
          field(`parameters.${i}.note`, '说明（可选）', { wide: true }),
          checks(`parameters.${i}.assumptionIds`, '依赖的假设'),
        ],
      }),

      listSection({
        key: 'outputs', title: '输出与公式', addLabel: '＋ 添加输出',
        hint: `公式只能用参数和排在前面的输出，加上 + - * / ^、括号和函数 ${FUNCTION_NAMES.join('、')}。写不了任意代码、循环或网络调用。`,
        make: () => ({ name: '', label: '', unit: '', expr: '', assumptionIds: [], note: '', primary: true }),
        legend: (o, i) => `输出 ${o.name || i + 1}`,
        row: (o, i) => [
          field(`outputs.${i}.name`, '变量名', { rebuildOnChange: true }),
          field(`outputs.${i}.label`, '显示名'),
          field(`outputs.${i}.unit`, '单位'),
          field(`outputs.${i}.primary`, '在结果里', { options: [['true', '作为主要结果'], ['false', '作为中间量']] }),
          field(`outputs.${i}.expr`, '公式', { wide: true, placeholder: '例如 1 / (s + (1 - s)/p)' }),
          field(`outputs.${i}.note`, '推导说明（可选）', { wide: true }),
          checks(`outputs.${i}.assumptionIds`, '依赖的假设'),
        ],
      }),

      h('section', { class: 'card', id: 'sec-comparison' },
        h('h2', null, '对照量（可选）'),
        h('p', { class: 'hint' }, '如果作品在比较“改之前”和“改之后”，选一个差值型输出：程序会据此说“方向反转”“恰好持平”。不需要就留空。'),
        h('div', { class: 'grid' },
          field('comparison.output', '对照量', { options: [['', '（不设对照量）'], ...outputNames().map((n) => [n, n])] }),
          field('comparison.positive', '正值意味着'),
          field('comparison.negative', '负值意味着'),
          field('comparison.zero', '为零意味着'),
        ),
      ),

      listSection({
        key: 'claims', title: '能被检验的主张', addLabel: '＋ 添加主张',
        hint: '每句话都要说清适用范围：只说一个例子、说存在某种情形、还是说域内所有输入。原作者的话和你自己的转述、推论分开标注。',
        make: () => ({ id: nextId(spec.claims, 'C'), text: '', quantifier: 'instance', predicate: '', provenance: 'adapter', author: '', scope: '', sourceId: '', quote: '', locator: '', at: {}, expectedText: {} }),
        legend: (c) => `主张 ${c.id}`,
        row: (c, i) => [
          field(`claims.${i}.text`, '主张（中文表述）', { wide: true, rows: 2 }),
          field(`claims.${i}.quantifier`, '适用范围', { options: Object.entries(QUANTIFIERS), rebuildOnChange: true }),
          field(`claims.${i}.provenance`, '这是谁的话', { options: Object.entries(PROVENANCE) }),
          field(`claims.${i}.predicate`, '判定式（什么情况算成立）', { placeholder: '例如 S == 8 或 Δ > 0' }),
          field(`claims.${i}.author`, '表述者'),
          field(`claims.${i}.scope`, '适用条件（文字说明）', { wide: true }),
          field(`claims.${i}.sourceId`, '指向的来源', { options: sourceOptions() }),
          field(`claims.${i}.locator`, '原文定位'),
          field(`claims.${i}.quote`, '原句（可留空）', { wide: true }),
          ...(c.quantifier === 'instance' ? [
            h('p', { class: 'hint wide' }, '这一例的条件和数值：'),
            ...inputFields(`claims.${i}.at`),
            ...expectedFields(`claims.${i}.expectedText`),
          ] : []),
        ],
      }),

      h('section', { class: 'card', id: 'sec-baseline' },
        h('h2', null, '基线、检查点与容差'),
        h('p', { class: 'hint' }, `基线输入就是各参数的“基线值”：${paramNames().length ? spec.parameters.filter((p) => isIdentifier(String(p.name ?? '').trim())).map((p) => `${p.name} = ${p.baseline ?? ''}`).join('，') : '（先添加参数）'}。在这里登记你期望的输出；发行前要在本机跑通。`),
        errorSlot('baseline.expected'),
        h('div', { class: 'grid' },
          ...expectedFields('baseline.expectedText'),
          field('baseline.evidenceType', '证据类型', { options: Object.entries(EVIDENCE_TYPES), hint: '首批只有这一种：它是公式计算，不是硬件或实地测量。' }),
          field('tolerance.abs', '绝对容差', { placeholder: '1e-9' }),
        ),
      ),

      listSection({
        key: 'checkpoints', title: '检查点（其它登记了期望值的条件）', addLabel: '＋ 添加检查点',
        hint: '第三人独立重跑时，基线和每个检查点都会被重算并与这里登记的数值对照。',
        make: () => ({ id: nextId(spec.checkpoints, 'K'), label: '', sourceId: '', inputs: {}, expectedText: {} }),
        legend: (k) => `检查点 ${k.id}`,
        row: (k, i) => [
          field(`checkpoints.${i}.label`, '名称（可选）'),
          field(`checkpoints.${i}.sourceId`, '数值出处', { options: sourceOptions() }),
          ...inputFields(`checkpoints.${i}.inputs`),
          ...expectedFields(`checkpoints.${i}.expectedText`),
          errorSlot(`checkpoints.${i}.expected`),
        ],
      }),

      h('section', { class: 'card', id: 'sec-challenge' },
        h('h2', null, '挑战与猜测'),
        h('div', { class: 'grid' },
          field('challenge.prompt', '留给读者的挑战题', { wide: true, rows: 2 }),
          field('challenge.guessPrompt', '“先猜一猜”的提示（可选）', { wide: true }),
        ),
        h('p', { class: 'hint' }, '猜测选项（可选）：每个选项配一个条件，程序用基线的真实结果判断读者猜中没有。'),
        spec.challenge.guessOptions.map((g, i) => h('fieldset', { class: 'item' },
          h('legend', null, `选项 ${i + 1}`),
          h('div', { class: 'grid' },
            field(`challenge.guessOptions.${i}.label`, '选项文字'),
            field(`challenge.guessOptions.${i}.when`, '什么结果算它对', { placeholder: '例如 S < 8' }),
          ),
          h('button', { type: 'button', class: 'link danger', onclick: () => { spec.challenge.guessOptions.splice(i, 1); changed(); rebuild(); } }, '删除这一项'),
        )),
        h('button', { type: 'button', class: 'btn', 'data-add': 'guessOptions', onclick: () => { spec.challenge.guessOptions.push({ label: '', when: '' }); changed(); rebuild(); } }, '＋ 添加猜测选项'),
      ),

      h('section', { class: 'card', id: 'sec-text' },
        h('h2', null, '推导与许可'),
        h('div', { class: 'grid' },
          field('derivation', '简短推导（读者可展开）', { wide: true, rows: 4 }),
          field('license', '来源及改编许可说明', { wide: true, rows: 3 }),
        ),
      ),
    );
    window.scrollTo(0, y);
    refreshSide();
  }

  // ---------- 校验、预览、发行 ----------

  function refreshSide() {
    if (typeof spec.outputs.forEach === 'function') spec.outputs.forEach((o) => { if (typeof o.primary === 'string') o.primary = o.primary !== 'false'; });
    const { spec: finalSpec, errors } = finalizeSpec(spec);
    const byPath = new Map();
    for (const e of errors) byPath.set(e.path, [...(byPath.get(e.path) ?? []), e.message]);
    for (const [path, slot] of slots) {
      const msgs = byPath.get(path);
      slot.textContent = msgs ? msgs.join('；') : '';
      inputs.get(path)?.classList.toggle('invalid', !!msgs);
    }
    // 期望值字段的错误路径是 *.expected.X，字段路径是 *.expectedText.X
    for (const [path, msgs] of byPath) {
      const alt = path.replace('.expected.', '.expectedText.');
      if (alt !== path && slots.has(alt)) { slots.get(alt).textContent = msgs.join('；'); inputs.get(alt)?.classList.add('invalid'); }
    }
    const key = errors.length ? null : JSON.stringify(finalSpec);
    renderPreview(finalSpec, errors, key);
    renderPublish(finalSpec, errors, key);
  }

  function renderPreview(finalSpec, errors, key) {
    if (key && key === previewKey) return;
    previewKey = key;
    clear(previewEl);
    if (errors.length) {
      previewEl.append(h('p', { class: 'hint' }, `修正标出的 ${errors.length} 处之后，这里会显示读者实际看到的挑战。`));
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
        const text = `${choice === null ? '' : `你猜“${opts[choice].label}”。`}本机算得：${actual >= 0 ? `“${opts[actual].label}”` : '（没有选项与结果相符）'}——${outputsText(finalSpec, r.outputs)}。`;
        exp.setStage('explore', { hit: choice === null ? null : choice === actual, text });
        exp.setResult(r);
      },
    });
    exp.setResult(execute(finalSpec, baselineInputs(finalSpec)));
    previewEl.append(exp.el);
  }

  function baselineTable(finalSpec) {
    const targets = [{ target: { type: 'baseline', id: 'baseline', label: '基线' }, inputs: baselineInputs(finalSpec), expected: finalSpec.baseline.expected }];
    for (const k of finalSpec.checkpoints) targets.push({ target: { type: 'checkpoint', id: k.id, label: `检查点 ${k.id}${k.label ? ` · ${k.label}` : ''}` }, inputs: k.inputs, expected: k.expected });
    const items = verifyTargets(finalSpec, targets);
    const status = overallStatus(items);
    const rows = [];
    for (const it of items) {
      if (!it.comparisons.length) {
        rows.push(h('tr', { 'data-target': it.target.id }, h('td', null, it.target.label), h('td', null, conditionsText(finalSpec, it.inputs)), h('td', { colspan: 5 }, it.message), h('td', null, badge('没有结果', 'bad'))));
        continue;
      }
      it.comparisons.forEach((c, i) => rows.push(h('tr', { 'data-target': it.target.id, 'data-output': c.name, 'data-pass': String(c.pass) },
        i === 0 ? h('td', { rowspan: it.comparisons.length }, it.target.label) : null,
        i === 0 ? h('td', { rowspan: it.comparisons.length }, conditionsText(finalSpec, it.inputs)) : null,
        h('td', null, `${c.name}${c.unit ? `（${c.unit}）` : ''}`),
        h('td', { class: 'numcell rec' }, rawNum(c.recorded)),
        h('td', { class: 'numcell mine' }, c.recomputed === null ? '—' : rawNum(c.recomputed)),
        h('td', { class: 'numcell' }, c.absDiff === null ? '—' : rawNum(c.absDiff)),
        h('td', { class: 'numcell' }, rawNum(c.tolerance)),
        h('td', null, badge(c.pass ? '一致' : '不一致', c.pass ? 'ok' : 'bad')),
      )));
    }
    return {
      ok: status === 'consistent',
      el: h('div', { class: `baseline-check ${status === 'consistent' ? 'ok' : 'bad'}`, 'data-testid': 'baseline-check', 'data-status': status },
        h('p', null, h('strong', null, status === 'consistent' ? '基线和检查点都跑通了：本机算得的数值与你登记的期望值在容差内一致。' : '还不能发行：本机算得的数值与登记的期望值不一致（或算不出来）。请核对公式和期望值。')),
        h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'baseline-table' },
          h('thead', null, h('tr', null, ['对象', '条件（实际输入）', '输出', '登记的期望值', '本机算得', '差值', '容差', '结果'].map((t) => h('th', { scope: 'col' }, t)))),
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
    const nameInput = h('input', { type: 'text', value: authorName, 'data-testid': 'author-name', autocomplete: 'off', oninput: (e) => { authorName = e.target.value; publishBtn.disabled = !canPublish(); } });
    const canPublish = () => !errors.length && baselineOk && !noChange && authorName.trim().length > 0;
    const publishBtn = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'publish-version', onclick: () => publish(finalSpec) }, parent ? '署名并发行新一代' : '署名并发行第一代');
    publishBtn.disabled = !canPublish();
    publishEl.append(h('section', { class: 'card publish', id: 'sec-publish' },
      h('h2', null, '运行基线并发行'),
      errors.length ? h('div', { class: 'alert stop', 'data-testid': 'error-summary' },
        h('p', null, h('strong', null, `还有 ${errors.length} 处需要修正：`)),
        h('ul', null, errors.map((e) => h('li', null, h('button', { type: 'button', class: 'link', onclick: () => { const el = inputs.get(e.path) ?? inputs.get(e.path.replace('.expected.', '.expectedText.')); const sec = document.getElementById(`sec-${e.path.split('.')[0]}`); (el ?? sec)?.scrollIntoView({ block: 'center' }); el?.focus(); } }, pathLabel(e.path)), `：${e.message}`))),
      ) : h('p', { class: 'alert ok', 'data-testid': 'no-errors' }, '表单校验通过。'),
      h('button', { type: 'button', class: 'btn', 'data-testid': 'run-baseline', disabled: errors.length > 0, onclick: () => { checkedKey = key; renderPublish(finalSpec, errors, key); } }, '运行基线和检查点'),
      checkEl,
      noChange ? h('p', { class: 'alert stop' }, '内容与父版本完全相同，没有可发行的修改。') : null,
      h('div', { class: 'grid' },
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, '署名（显示名）'), nameInput, h('span', { class: 'hint' }, '自填，未经验证；随版本保存，之后改显示名不会改写它。')),
        field('meta.contribution', '贡献说明（我做了什么）', { wide: true, rows: 2, placeholder: parent ? '例如：把定义域扩大到 …，补了一条假设' : '例如：依教程公式创作并发行第一代' }),
        parent ? field('meta.changeNote', '这次修订的说明', { wide: true, rows: 2 }) : null,
      ),
      h('p', { class: 'hint' }, '发行后的版本是只读快照，带稳定的版本标识；以后要改，只能在它之上发行带父版本的新一代。'),
      publishBtn,
    ));
  }

  async function publish(finalSpec) {
    const name = authorName.trim();
    if (!name) return;
    const at = svc.now();
    const contribution = String(draft.meta.contribution ?? '').trim();
    const version = parent
      ? await makeChildVersion({ parent, spec: finalSpec, name, role: 'reviser', contribution: contribution || '修订了父版本。', changeNote: String(draft.meta.changeNote ?? '').trim(), now: at })
      : await makeRootVersion({ spec: finalSpec, name, contribution: contribution || '创作并发行了第一代。', now: at });
    await svc.saveRecord(version, { origin: 'local', at });
    if (!(await svc.getName())) await svc.setName(name);
    const baseline = execute(finalSpec, baselineInputs(finalSpec));
    await svc.saveRecord(await makeRun({ versionId: version.id, result: baseline, name, purpose: 'baseline', now: at }), { origin: 'local', at });
    clearTimeout(saveTimer);
    await store.del('drafts', draft.id);
    toast(`已发行第 ${version.body.generation} 代，署名 ${name}`);
    ctx.navigate(`#/v/${version.id}`);
  }

  root.append(
    h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, '创作器 · 草稿（可修改）'),
      h('h1', null, parent ? `修订《${parent.body.spec.title}》` : '创作一件作品'),
      parent
        ? h('p', null, `这份草稿修订自已发行的第 ${parent.body.generation} 代（`, h('a', { href: `#/v/${parent.id}` }, parent.id), '）。父版本只读、不会被改动；发行后产生带父版本的新一代。')
        : h('p', null, '一件作品围绕一个能被检验的主张。填完下面的表单，预览读者看到的挑战，在本机跑通基线，然后发行固定版本。草稿自动保存在这个浏览器里。'),
    ),
    formEl,
    h('section', { class: 'card' }, h('h2', null, '预览：读者实际看到的挑战'), previewEl),
    publishEl,
  );
  rebuild();
}
