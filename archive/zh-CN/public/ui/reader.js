// 读者视图：一个只读发行版本的全部体验——挑战、判定、依据、发表发现、独立重跑、记录与署名。
import { h, clear, badge, fmtDate, downloadText, toast, safeLink, scrollToId } from './dom.js';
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
import { makeFinding, makeChildVersion, branchSpec, changedInputsText } from '../core/records.js';

const FINDING_TYPES = { observation: '观察到的结果', domain: '关于整个定义域的结论', question: '待检验的疑问' };
const RUN_PURPOSE = { explore: '探索', baseline: '基线', verify: '复验重算' };
const RUN_STATUS = { ok: '已算出', 'out-of-domain': '超出定义域', 'exec-error': '执行出错', 'unsupported-runner': '运行器不支持' };

export async function renderReader(root, versionId, ctx) {
  const version = await store.get('versions', versionId);
  if (!version) {
    root.append(h('section', { class: 'card' }, h('h1', null, '本机没有这个版本'),
      h('p', null, '它可能还没有导入到这个浏览器。回到书架，用“导入作品文件”打开对方发来的文件。'),
      h('a', { class: 'btn', href: '#/' }, '回到书架')));
    return;
  }
  const spec = version.body.spec;
  let chain;
  try { chain = await svc.lineage(versionId); } catch { chain = [version]; }
  const chainIds = chain.map((v) => v.id);
  const parent = chain.length > 1 ? chain[chain.length - 2] : null;
  let records = await svc.recordsFor(chainIds);

  let runnable = isRunnerSupported(spec?.runner);
  let notRunnableReason = runnable ? '' : `运行器 ${runnerText(spec?.runner)} 不受支持，本程序只执行 ${runnerText(RUNNER)}`;
  if (runnable) {
    const { errors } = finalizeSpec(spec);
    if (errors.length) { runnable = false; notRunnableReason = `作品内容无法执行：${errors[0].message}`; }
  }

  const wb = (await store.get('workbench', versionId)) ?? { id: versionId, inputs: null, conjectures: [], revealed: false };
  const saveWb = () => store.put('workbench', wb);
  const hasGuess = (spec.challenge?.guessOptions?.length ?? 0) > 0;
  const stage0 = runnable && hasGuess && !parent && !wb.revealed ? 'guess' : 'explore';
  const pub = { type: 'observation', claimId: null, statement: '', explanation: '', name: await svc.getName(), supports: null, error: '' };
  let currentRun = null;
  let currentRunResult = null;
  let enumeration = null;
  let chartParam = spec.parameters?.[0]?.name;

  const bannerEl = h('div');
  const verifyEl = h('div', { id: 'verify-slot' });
  const exportEl = h('div');
  const branchEl = h('div');
  const belowEl = h('div', { class: 'below' });

  const exp = createExperiment({
    spec, inputs: wb.inputs ?? baselineInputs(spec), stage: stage0, runnable, notRunnableReason,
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
        const actualText = actual >= 0 ? `“${opts[actual].label}”` : '（没有选项与结果相符）';
        feedback = choice === null
          ? { hit: null, text: `本机算得：${actualText}——${shown}。` }
          : { hit: choice === actual, text: `你猜“${opts[choice].label}”。本机算得：${actualText}——${shown}。` };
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

  // 每个区块单独容错：外来作品的某一部分无法显示时，不拖垮整页
  const safe = (fn) => {
    try { return fn(); } catch (e) { return h('section', { class: 'card' }, h('p', { class: 'alert bad' }, `这部分内容无法显示：${e.message}`)); }
  };

  // ---------- 顶部：版本、来历、动作 ----------

  function renderBanner() {
    clear(bannerEl);
    const b = version.body;
    const last = svc.latestVerification(records.verifications, version.id);
    const verifiedText = last ? `本机最近一次独立重跑：${labelOf(VERIFY_STATUS, last.body.status)}（${fmtDate(last.body.verifiedAt)}，${last.body.verifier.name}）。` : '';
    const origin = version.local?.origin === 'imported'
      ? h('p', { class: 'origin imported', 'data-testid': 'origin' }, `导入自文件「${version.local.fileName ?? ''}」（${fmtDate(version.local.at)}）。`,
        last ? verifiedText : '其中登记的结果都是发行者记录，尚未经本机复验——点“独立重跑”在你的电脑上重算。')
      : h('p', { class: 'origin', 'data-testid': 'origin' }, `本机发行于 ${fmtDate(b.publishedAt)}。`, verifiedText);
    bannerEl.append(h('header', { class: 'card banner' },
      h('p', { class: 'eyebrow' }, h('span', { 'data-testid': 'version-generation' }, `第 ${b.generation} 代`), ' · 只读发行版 · ', labelOf(EVIDENCE_TYPES, spec.baseline?.evidenceType, '证据类型未声明')),
      h('h1', { 'data-testid': 'work-title' }, spec.title),
      h('p', { class: 'meta' }, `${labelOf(ROLES, b.role, '发行者')}：`, h('strong', { 'data-testid': 'publisher-name' }, b.publisher?.name ?? ''), '（自填显示名，未经验证）　版本 ', h('code', { 'data-testid': 'version-id' }, version.id)),
      origin,
      h('nav', { class: 'chips', 'aria-label': '作品线', 'data-testid': 'lineage-chips' }, chain.map((v, i) => [
        i ? h('span', { class: 'arrow', 'aria-hidden': 'true' }, '→') : null,
        h('a', { class: `chip${v.id === version.id ? ' current' : ''}`, href: `#/v/${v.id}`, 'data-testid': `lineage-chip-${v.body.generation}` }, `第 ${v.body.generation} 代 · ${v.body.publisher?.name ?? ''}`),
      ])),
      h('div', { class: 'row wrap actions' },
        h('button', { type: 'button', class: 'btn primary', 'data-testid': 'verify', onclick: doVerify }, '独立重跑'),
        h('button', { type: 'button', class: 'btn', 'data-testid': 'export', onclick: doExport }, '分享作品文件'),
        parent ? h('a', { class: 'btn', href: `#/diff/${parent.id}/${version.id}`, 'data-testid': 'compare-parent' }, '与父版本比较') : null,
        h('a', { class: 'btn', href: `#/lineage/${version.id}`, 'data-testid': 'open-lineage' }, '版本线'),
        h('button', { type: 'button', class: 'btn', 'data-testid': 'revise', onclick: revise }, '修订此版本（进创作器）'),
        h('a', { class: 'btn ghost', href: `#/desk/${version.id}`, 'data-testid': 'open-desk' }, '教师复核台'),
      ),
      runnable ? null : h('p', { class: 'alert bad', role: 'alert', 'data-testid': 'not-runnable-banner' }, `这个版本可以阅读，但在本机不能运行或复验：${notRunnableReason}。`),
    ));
  }

  async function doVerify() {
    const name = await svc.ensureName('复验记录会留下你的署名');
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
      h('h2', null, '作品文件已生成'),
      h('p', null, '文件名：', h('code', { 'data-testid': 'export-file' }, fileName), '（已交给浏览器下载）'),
      h('p', null, `里面带着这条作品线的 ${exported.length} 代版本（${exported.map((v) => v.body.publisher.name).join(' → ')}）、${count('run')} 次运行、${count('finding')} 条发现或质疑、${count('verification')} 条复验记录，以及可执行的表达式。`),
      h('h3', null, '收件人的打开方法'),
      h('ol', null,
        h('li', null, '在自己的电脑上启动活的论文（npm start），用浏览器打开页面。'),
        h('li', null, '在书架点“导入作品文件”，选择这个文件。'),
        h('li', null, '导入后能看到每一代的署名和贡献；点“独立重跑”在自己的电脑上重算并与发行者记录对照，也可以改一个条件，署名发行下一代。'),
      ),
      h('p', { class: 'hint' }, '文件里的内容摘要只用来检查文件是否完整、引用是否对得上，不证明作者身份。'),
    ));
  }

  async function revise() {
    const draft = { id: `draft-${Date.now()}`, parentVersionId: version.id, spec: structuredClone(spec), meta: { contribution: '', changeNote: '' }, updatedAt: svc.now() };
    await store.put('drafts', draft);
    ctx.navigate(`#/edit/${draft.id}`);
  }

  // ---------- 分支说明：谁在父作品上改了什么 ----------

  function renderBranch() {
    clear(branchEl);
    if (!parent) return;
    const b = version.body;
    const parentLink = h('a', { href: `#/v/${parent.id}`, 'data-testid': 'parent-link' }, `《${parent.body.spec.title}》第 ${parent.body.generation} 代 · ${parent.body.publisher.name}`);
    const changes = (b.change?.items ?? []).filter((i) => i.kind !== 'same');
    if (b.branch) {
      const finding = records.findings.find((f) => f.id === b.branch.findingId);
      const hasResult = b.branch.type !== 'question';
      branchEl.append(h('section', { class: 'card branch', 'data-testid': 'branch-card' },
        h('p', { class: 'eyebrow' }, `${b.publisher.name} 在父作品上发表的分支 · `, badge(labelOf(FINDING_TYPES, b.branch.type, '发现'), b.branch.type === 'question' ? 'warn' : 'q')),
        h('blockquote', { class: 'statement', 'data-testid': 'branch-statement' }, b.branch.statement),
        h('dl', { class: 'facts' },
          h('dt', null, '改过的条件'),
          h('dd', { 'data-testid': 'branch-changes' }, changedInputsText(spec, b.branch.fromInputs, b.branch.toInputs)),
          hasResult ? h('dt', null, '发行者记录的结果') : null,
          hasResult ? h('dd', { 'data-testid': 'branch-recorded' }, outputsText(spec, spec.baseline.expected), '　', badge('发行者记录', 'warn'), ' 点“独立重跑”在本机核对') : null,
          finding ? h('dt', null, '针对的主张与观察') : null,
          finding ? h('dd', null, finding.body.observation) : null,
          finding?.body.explanation ? h('dt', null, '解释') : null,
          finding?.body.explanation ? h('dd', null, badge('作者猜想', 'warn'), ' ', finding.body.explanation.text) : null,
          h('dt', null, '父作品'),
          h('dd', null, parentLink),
        ),
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', class: 'btn primary', 'data-testid': 'branch-verify', onclick: doVerify }, '独立重跑'),
          h('button', { type: 'button', class: 'btn', 'data-testid': 'branch-continue', onclick: () => { scrollToId('experiment'); document.querySelector('.controls input.num')?.focus(); } }, '改一个条件继续试'),
        ),
      ));
    } else {
      branchEl.append(h('section', { class: 'card branch', 'data-testid': 'branch-card' },
        h('p', { class: 'eyebrow' }, `${b.publisher.name} 对父版本的修订`),
        b.change?.note ? h('blockquote', { class: 'statement' }, b.change.note) : null,
        h('ul', null, changes.length ? changes.map((i) => h('li', null, `${i.section}：${i.text}`)) : h('li', null, '内容与父版本相同。')),
        h('p', null, '父作品：', parentLink),
      ));
    }
  }

  // ---------- 判定：每条主张各说各的 ----------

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
          pending ? badge('尚未发行，发表发现时随新一代署名', 'warn') : null),
        h('p', { class: 'claim-text' }, c.text),
        h('p', { class: 'verdict', 'data-testid': `verdict-${c.id}` }, h('strong', null, v.label), '　', v.text),
        h('div', { class: 'row wrap' },
          pending ? null : h('button', { type: 'button', class: 'link', onclick: () => scrollToId(`claim-${c.id}`) }, '原文与定位'),
          h('button', { type: 'button', class: 'link', onclick: () => scrollToId('formulas') }, '本次实际执行的算式'),
          pending ? h('button', { type: 'button', class: 'link', onclick: async () => { wb.conjectures = wb.conjectures.filter((x) => x.id !== c.id); await saveWb(); renderBelow(); } }, '撤回这条猜想') : null,
        ),
      );
    });
    return h('section', { class: 'card', id: 'judgments' },
      h('h2', null, '判定：这次运行对每条主张说明了什么'),
      h('p', { class: 'hint' }, res?.status === 'ok' ? `依据本机刚算的这一次：${conditionsText(spec, res.inputs)}。` : '当前没有有效的计算结果。',
        exp.isStale() ? ' 条件已改但尚未重新计算，下面的判定仍针对上一次计算。' : ''),
      cards,
      conjectureForm(),
    );
  }

  function conjectureForm() {
    const cmp = spec.comparison;
    const text = h('textarea', { rows: 2, 'data-testid': 'conj-text', placeholder: '例如：在此模型的整个可调域，加路总会严格变慢。' });
    const quant = h('select', { 'data-testid': 'conj-quantifier', value: 'forall' },
      h('option', { value: 'forall' }, '对域内所有输入'),
      h('option', { value: 'exists' }, '存在某种情形'),
    );
    const pred = h('input', { type: 'text', 'data-testid': 'conj-predicate', placeholder: cmp ? `${cmp.output} > 0` : '例如 S < 8', autocomplete: 'off' });
    const error = h('p', { class: 'field-error', role: 'alert', 'data-testid': 'conj-error' });
    const names = [...spec.parameters.map((p) => p.name), ...spec.outputs.map((o) => o.name)];
    const presets = cmp ? [[`${cmp.output} > 0`, cmp.positive], [`${cmp.output} < 0`, cmp.negative], [`${cmp.output} == 0`, cmp.zero]].filter((x) => x[1]) : [];
    const add = async () => {
      error.textContent = '';
      if (!text.value.trim()) { error.textContent = '请先写下你的猜想。'; return; }
      try {
        const ast = parse(pred.value);
        if (inferType(ast, (n) => (names.includes(n) ? 'number' : undefined)) !== 'boolean') throw new ExprError('判定式必须是比较或逻辑式，结果为真或假');
      } catch (e) {
        error.textContent = `判定式有问题：${e.message}`;
        return;
      }
      wb.conjectures.push({
        id: nextId(allClaims(), 'C'), text: text.value.trim(), quantifier: quant.value, predicate: pred.value.trim(),
        provenance: 'reader', author: '', scope: quant.value === 'forall' ? '本模型的整个可调域' : '本模型可调域内的某处',
        sourceId: null, quote: '', locator: '', at: null, expected: null, expectedText: null,
      });
      await saveWb();
      renderBelow();
    };
    return h('details', { class: 'conj', 'data-testid': 'conj-details' },
      h('summary', null, '＋ 我有一个猜想（另提一条新主张，和原作者的话分开记）'),
      h('label', null, '我的猜想', text),
      h('label', null, '这句话的适用范围', quant),
      h('label', null, '判定式（什么情况算这句话成立）', pred),
      presets.length ? h('div', { class: 'row wrap' }, h('span', { class: 'hint' }, '常用：'), presets.map(([src, label]) => h('button', { type: 'button', class: 'btn tiny', onclick: () => { pred.value = src; } }, `${src}　${label}`))) : null,
      h('p', { class: 'hint' }, `判定式用作品里的变量写成比较。可用变量：${names.join('、')}。`),
      error,
      h('button', { type: 'button', class: 'btn', 'data-testid': 'conj-add', onclick: add }, '加入判定'),
    );
  }

  // ---------- 依据：来源、主张、假设、算式、推导 ----------

  function evidenceSection() {
    const res = exp.getResult();
    const trace = new Map((res?.trace ?? []).map((t) => [t.name, t]));
    const usedBy = (id) => [...spec.parameters, ...spec.outputs].filter((x) => (x.assumptionIds ?? []).includes(id)).map((x) => x.name);
    const sourceOf = (id) => spec.sources.find((s) => s.id === id);
    return h('section', { class: 'card', id: 'evidence' },
      h('h2', null, '依据：从结果回到原文'),

      h('h3', null, '主张、原句与定位'),
      spec.claims.map((c) => {
        const src = sourceOf(c.sourceId);
        return h('article', { class: 'claim', id: `claim-${c.id}`, 'data-testid': `claim-${c.id}` },
          h('header', { class: 'row wrap' }, badge(c.id), badge(labelOf(QUANTIFIERS, c.quantifier), 'q'), badge(labelOf(PROVENANCE, c.provenance)), c.author ? h('span', { class: 'hint' }, c.author) : null),
          h('p', { class: 'claim-text' }, c.text),
          h('dl', { class: 'facts' },
            c.scope ? h('dt', null, '适用条件') : null, c.scope ? h('dd', null, c.scope) : null,
            c.quantifier === 'instance' ? h('dt', null, '所指的这一例') : null,
            c.quantifier === 'instance' ? h('dd', null, conditionsText(spec, c.at), Object.keys(c.expected ?? {}).length ? `；登记的数值：${outputsText(spec, c.expected, Object.keys(c.expected))}` : '') : null,
            h('dt', null, '判定式'), h('dd', null, h('code', null, c.predicate)),
            c.quote ? h('dt', null, '原句（随版本保存的短摘）') : null,
            c.quote ? h('dd', null, h('q', { lang: 'en', 'data-testid': `quote-${c.id}` }, c.quote)) : null,
            src || c.locator ? h('dt', null, '原文定位') : null,
            src || c.locator ? h('dd', { 'data-testid': `locator-${c.id}` }, c.locator || src?.locator || '', src ? [' —— ', h('button', { type: 'button', class: 'link', onclick: () => scrollToId(`source-${src.id}`) }, `来源 ${src.id}`)] : null) : null,
          ),
        );
      }),

      h('h3', null, '来源'),
      spec.sources.map((s) => h('article', { class: 'source', id: `source-${s.id}`, 'data-testid': `source-${s.id}` },
        h('header', { class: 'row wrap' }, badge(s.id), badge(labelOf(SOURCE_KINDS, s.kind), s.kind === 'teaching-variant' ? 'warn' : 'q')),
        h('p', null, h('strong', null, s.title)),
        h('p', null, [s.authors, s.year].filter(Boolean).join('，')),
        s.locator ? h('p', null, '定位：', s.locator) : null,
        s.excerpt ? h('p', null, '短摘：', h('q', { lang: 'en' }, s.excerpt)) : h('p', { class: 'hint' }, '这条来源没有随作品携带原句。'),
        s.excerptNote ? h('p', { class: 'hint' }, s.excerptNote) : null,
        s.url ? h('p', null, safeLink(s.url, '打开原文链接')) : null,
      )),

      h('h3', null, '假设'),
      h('ul', { class: 'assumptions' }, spec.assumptions.map((a) => h('li', { id: `assumption-${a.id}` }, badge(a.id), ' ', a.text,
        usedBy(a.id).length ? h('span', { class: 'hint' }, `　用到它的量：${usedBy(a.id).join('、')}`) : null))),

      h('h3', { id: 'formulas' }, '算式：定义、本次代入与未舍入的结果'),
      h('p', { class: 'hint' }, res?.status === 'ok' ? `本次输入：${conditionsText(spec, res.inputs)}。“本次代入”是解释器实际执行的表达式。` : '当前没有有效结果，下面只列出定义。'),
      h('div', { class: 'scroll' }, h('table', { class: 'data formulas', 'data-testid': 'formulas-table' },
        h('thead', null, h('tr', null, ['量', '含义', '定义（规范化）', '本次代入', '结果（未舍入）', '单位', '依赖的假设'].map((t) => h('th', { scope: 'col' }, t)))),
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

      spec.derivation ? [h('h3', null, '简短推导'), h('p', { class: 'pre' }, spec.derivation)] : null,

      h('h3', null, '定义域、容差与程序'),
      h('dl', { class: 'facts' },
        spec.parameters.map((p) => [h('dt', null, `${p.name}（${p.label}）`), h('dd', null, `取 ${domainText(p)}；基线 ${fmtNum(p.baseline)}${p.note ? `。${p.note}` : ''}`)]),
        h('dt', null, '登记的基线结果'), h('dd', null, outputsText(spec, spec.baseline.expected, Object.keys(spec.baseline.expected ?? {})) || '（无）'),
        h('dt', null, '检查点'), h('dd', null, spec.checkpoints.length ? spec.checkpoints.map((k) => h('div', null, `${k.id}${k.label ? `（${k.label}）` : ''}：${conditionsText(spec, k.inputs)} → ${Object.entries(k.expected).map(([n, v]) => `${n} = ${k.expectedText?.[n] && k.expectedText[n] !== rawNum(v) ? `${k.expectedText[n]} = ` : ''}${rawNum(v)}`).join('，')}`)) : '（无）'),
        h('dt', null, '绝对容差'), h('dd', null, rawNum(spec.tolerance?.abs)),
        h('dt', null, '证据类型'), h('dd', null, labelOf(EVIDENCE_TYPES, spec.baseline?.evidenceType)),
        h('dt', null, '程序'), h('dd', null, `受限表达式 ${runnerText(spec.runner)}：只解释数字、命名变量、算术、比较与逻辑；不执行任意代码、循环或网络调用。`),
      ),
      spec.license ? [h('h3', null, '来源与改编许可'), h('p', null, spec.license)] : null,
    );
  }

  // ---------- 对照曲线与完整枚举 ----------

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
      if (!enumeration.enumerable) { enumBox.append(h('p', { class: 'alert stop' }, `无法完整枚举：${enumeration.reason}。单个输入点的观察仍然可以保存。`)); return; }
      const a = analyzeEnumeration(spec, enumeration);
      enumBox.append(
        h('p', { 'data-testid': 'enum-summary' }, a.text),
        h('ul', null, allClaims().map((c) => h('li', { 'data-testid': `enum-claim-${c.id}` }, badge(c.id), ' ', badge(labelOf(QUANTIFIERS, c.quantifier), 'q'), ` ${analyzeEnumeration(spec, enumeration, c).conclusion}。`))),
        enumeration.count <= 80 ? h('details', null, h('summary', null, `展开全部 ${enumeration.count} 个点`),
          h('div', { class: 'scroll' }, h('table', { class: 'data' },
            h('thead', null, h('tr', null, [...enumeration.paramNames, ...spec.outputs.filter((o) => o.primary !== false).map((o) => `${o.name}（${o.unit}）`)].map((t) => h('th', { scope: 'col' }, t)))),
            h('tbody', null, enumeration.points.map((pt) => h('tr', null,
              enumeration.paramNames.map((n) => h('td', { class: 'numcell' }, fmtNum(pt.inputs[n]))),
              spec.outputs.filter((o) => o.primary !== false).map((o) => h('td', { class: 'numcell' }, fmtNum(pt.outputs[o.name]))),
            ))),
          ))) : null,
      );
    };
    showEnum();
    return h('section', { class: 'card', id: 'curve' },
      h('h2', null, '对照曲线与完整枚举'),
      spec.parameters.length > 1 ? h('label', { class: 'inline' }, '横轴参数 ', h('select', { value: chartParam, onchange: (e) => { chartParam = e.target.value; draw(); } }, spec.parameters.map((p) => h('option', { value: p.name }, `${p.label}（${p.name}）`)))) : null,
      body,
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn', 'data-testid': 'enumerate', disabled: !runnable, onclick: () => { enumeration = enumerateDomain(spec); showEnum(); renderPublish(); } }, '完整枚举定义域'),
        h('span', { class: 'hint' }, '要说“整个给定域的分界在哪里”，需要完整枚举或推导来支持；单点观察只说明那一个点。'),
      ),
      enumBox,
    );
  }

  // ---------- 发表我的发现 ----------

  const publishEl = h('div');

  function observationPreview(target) {
    const res = exp.getResult();
    if (!target) return '';
    const head = `对主张 ${target.id}「${target.text}」（${labelOf(QUANTIFIERS, target.quantifier)}）`;
    if (pub.type === 'question') return `${head}提出疑问，尚未附可复现的运行——待检验。`;
    if (pub.type === 'domain') {
      if (!enumeration?.enumerable) return `${head}：请先点上面的“完整枚举定义域”。`;
      return `${head}：${analyzeEnumeration(spec, enumeration, target).text}`;
    }
    if (!res || res.status !== 'ok' || exp.isStale()) return `${head}：请先重新计算，得到一组有效结果。`;
    return `${head}，在 ${conditionsText(spec, res.inputs)} 下，观察到 ${outputsText(spec, res.outputs)}。${judgeClaim(spec, target, res).text}`;
  }

  function renderPublish() {
    clear(publishEl);
    if (!runnable) return;
    const claims = allClaims();
    if (!claims.some((c) => c.id === pub.claimId)) pub.claimId = claims[claims.length - 1]?.id ?? null;
    const target = claims.find((c) => c.id === pub.claimId);
    const preview = h('p', { class: 'observation', 'data-testid': 'pub-observation' }, observationPreview(target));
    const refresh = () => { preview.textContent = observationPreview(allClaims().find((c) => c.id === pub.claimId)); };
    const canEnum = enumerateDomainCheap();
    const radio = (value, label, disabled, why) => h('label', { class: 'radio' },
      h('input', { type: 'radio', name: 'pub-type', value, checked: pub.type === value, disabled, 'data-testid': `pub-type-${value}`, onchange: () => { pub.type = value; if (value === 'domain' && !enumeration) enumeration = enumerateDomain(spec); refresh(); } }),
      ` ${label}`, disabled && why ? h('span', { class: 'hint' }, `（${why}）`) : null);
    const supported = pub.supports ? records.findings.find((f) => f.id === pub.supports) : null;
    publishEl.append(h('section', { class: 'card publish', id: 'publish' },
      h('h2', null, '发表我的发现'),
      h('p', { class: 'hint' }, '发表会生成带你署名的新一代：它记住父版本、你改的条件、你的问题和这次运行。结果翻转、恰好持平、复验失败，或者只有疑问，都值得保存。父版本不会被改动。'),
      supported ? h('p', { class: 'alert info' }, `这次发表是为「${supported.body.statement}」的解释补充证据。 `, h('button', { type: 'button', class: 'link', onclick: () => { pub.supports = null; renderPublish(); } }, '取消关联')) : null,
      h('fieldset', null, h('legend', null, '我要发表的是'),
        radio('observation', '我观察到的结果（附本次运行）'),
        radio('domain', '关于整个定义域的结论（附完整枚举）', !canEnum.enumerable, canEnum.reason),
        radio('question', '只是一个疑问（标为“待检验”）'),
      ),
      h('label', null, '针对哪条主张', h('select', { 'data-testid': 'pub-claim', value: pub.claimId ?? '', onchange: (e) => { pub.claimId = e.target.value; refresh(); } },
        claims.map((c) => h('option', { value: c.id }, `${c.id}（${labelOf(QUANTIFIERS, c.quantifier)}，${labelOf(PROVENANCE, c.provenance)}）${c.text.slice(0, 40)}`)))),
      h('label', null, '我的问题或发现', h('textarea', { rows: 2, 'data-testid': 'pub-statement', value: pub.statement, placeholder: '例如：我找到了捷径从有益变成有害的分界', oninput: (e) => { pub.statement = e.target.value; } })),
      h('p', { class: 'hint' }, '下面这句由程序根据本次运行生成，会随发现一起保存：'),
      preview,
      h('label', null, '我的解释（可选；会标为“作者猜想”，以后可以补证据）', h('textarea', { rows: 2, 'data-testid': 'pub-explanation', value: pub.explanation, oninput: (e) => { pub.explanation = e.target.value; } })),
      h('label', null, '署名（显示名，自填，未经验证）', h('input', { type: 'text', 'data-testid': 'pub-name', value: pub.name, autocomplete: 'off', oninput: (e) => { pub.name = e.target.value; } })),
      h('p', { class: 'field-error', role: 'alert', 'data-testid': 'pub-error' }, pub.error),
      h('button', { type: 'button', class: 'btn primary', 'data-testid': 'publish-finding', onclick: publish }, '署名并发行新一代'),
    ));
  }

  function enumerateDomainCheap() {
    if (enumeration) return enumeration;
    for (const p of spec.parameters) if (!p.step && p.kind !== 'integer') return { enumerable: false, reason: `${p.name} 是连续量，无法逐点枚举` };
    return { enumerable: true };
  }

  async function publish() {
    const fail = (msg) => { pub.error = msg; renderPublish(); scrollToId('publish'); };
    pub.error = '';
    const name = pub.name.trim();
    const statement = pub.statement.trim();
    if (!statement) return fail('请写下你的问题或发现。');
    if (!name) return fail('请署名：填一个显示名。');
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
    if (pub.type === 'observation' && !fresh) return fail('请先点“重新计算”，得到一组有效结果再发表观察；如果只是疑问，可以改选“只是一个疑问”。');
    if (pub.type !== 'question' && fresh) {
      if (!currentRun || currentRunResult !== res) { currentRun = await svc.saveRun(version.id, res, 'explore'); currentRunResult = res; }
      inputs = res.inputs; outputs = res.outputs; runId = currentRun.id;
    }
    if (pub.type === 'observation') {
      judgments = claims.map((c) => { const v = judgeClaim(spec, c, res); return { claimId: c.id, claimText: c.text, quantifier: c.quantifier, code: v.code, label: v.label, text: v.text }; });
    } else if (pub.type === 'domain') {
      if (!enumeration) enumeration = enumerateDomain(spec);
      if (!enumeration.enumerable) return fail(`无法完整枚举：${enumeration.reason}。`);
      enumRecord = enumerationRecord(spec, enumeration);
      judgments = claims.map((c) => ({ claimId: c.id, claimText: c.text, quantifier: c.quantifier, code: 'enumeration', label: '完整枚举', text: `完整枚举 ${enumeration.count} 个点：${analyzeEnumeration(spec, enumeration, c).conclusion}。` }));
    }
    const observation = observationPreview(target);
    const at = svc.now();
    const finding = await makeFinding({
      versionId: version.id, claimId: target.id, type: pub.type, statement, inputs, runId, observation, judgments,
      explanation: pub.explanation.trim() || null, enumeration: enumRecord, supports: pub.supports, name, now: at,
    });
    const built = branchSpec(spec, { inputs, outputs, conjectures });
    if (built.errors.length) return fail(`无法生成新一代：${built.errors[0].message}`);
    const from = baselineInputs(spec);
    const contribution = [
      changedInputsText(spec, from, inputs ?? from),
      `发表${labelOf(FINDING_TYPES, pub.type)}：“${statement}”`,
      conjectures.length ? `提出猜想 ${conjectures.map((c) => c.id).join('、')}` : null,
    ].filter(Boolean).join('；');
    const child = await makeChildVersion({
      parent: version, spec: built.spec, name, role: 'brancher', contribution: `${contribution}。`, changeNote: statement,
      branch: { type: pub.type, statement, findingId: finding.id, claimId: target.id, fromInputs: from, toInputs: inputs ?? from }, now: at,
    });
    await svc.saveRecord(finding, { origin: 'local', at });
    await svc.saveRecord(child, { origin: 'local', at });
    if (!(await svc.getName())) await svc.setName(name);
    wb.conjectures = [];
    await saveWb();
    toast(`已发行第 ${child.body.generation} 代，署名 ${name}`);
    ctx.navigate(`#/v/${child.id}`);
  }

  // ---------- 记录：运行、发现与质疑、复验 ----------

  function recordsSection() {
    const genOf = new Map(chain.map((v) => [v.id, v.body.generation]));
    const specOf = new Map(chain.map((v) => [v.id, v.body.spec]));
    const runs = records.runs.filter((r) => r.body.versionId === version.id).sort((a, b) => (a.body.executedAt < b.body.executedAt ? 1 : -1));
    const findings = [...records.findings].sort((a, b) => (a.body.createdAt < b.body.createdAt ? 1 : -1));
    const verifs = [...records.verifications].sort((a, b) => (a.body.verifiedAt < b.body.verifiedAt ? 1 : -1));
    return h('section', { class: 'card', id: 'records' },
      h('h2', null, '记录'),
      h('h3', null, `这一版本上的运行（${runs.length}）`),
      runs.length ? h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'runs-table' },
        h('thead', null, h('tr', null, ['时间', '执行者', '出处', '用途', '条件', '状态', '主要输出'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, runs.slice(0, 40).map((r) => h('tr', { 'data-origin': r.local?.origin, 'data-status': r.body.status },
          h('td', null, fmtDate(r.body.executedAt)),
          h('td', null, r.body.executedBy?.name ?? ''),
          h('td', null, r.local?.origin === 'imported' ? badge('发行者记录（随文件带来）', 'warn') : badge('本机执行', 'ok')),
          h('td', null, labelOf(RUN_PURPOSE, r.body.purpose, '')),
          h('td', null, conditionsText(spec, r.body.inputs)),
          h('td', null, labelOf(RUN_STATUS, r.body.status)),
          h('td', null, r.body.status === 'ok' ? outputsText(spec, r.body.outputs) : (r.body.domainErrors?.[0]?.message ?? r.body.error?.message ?? '')),
        ))),
      )) : h('p', { class: 'hint' }, '还没有运行记录。每次“重新计算”和“独立重跑”都会留下一条。'),

      h('h3', null, `作品线上的发现与质疑（${findings.length}）`),
      findings.length ? findings.map((f) => h('article', { class: 'finding', 'data-testid': 'finding', 'data-type': f.body.type },
        h('header', { class: 'row wrap' }, badge(labelOf(FINDING_TYPES, f.body.type), f.body.type === 'question' ? 'warn' : 'q'),
          h('span', { class: 'hint' }, `${f.body.author.name} · ${fmtDate(f.body.createdAt)} · 做在第 ${genOf.get(f.body.versionId) ?? '?'} 代上`)),
        h('p', { class: 'claim-text' }, f.body.statement),
        h('p', null, f.body.observation),
        f.body.judgments?.length ? h('details', null, h('summary', null, '对每条主张的判定'), h('ul', null, f.body.judgments.map((j) => h('li', null, badge(j.claimId), ` ${j.label}：${j.text}`)))) : null,
        f.body.enumeration ? h('p', { class: 'hint' }, `附完整枚举：${f.body.enumeration.rows.length} 个点，可被逐点复算。`) : null,
        f.body.supports ? h('p', { class: 'hint' }, `这条发现是为 ${f.body.supports.slice(0, 12)}… 的解释补充的证据。`) : null,
        f.body.explanation ? h('p', null, badge('作者猜想', 'warn'), ` ${f.body.explanation.text}　`,
          runnable ? h('button', { type: 'button', class: 'link', 'data-testid': 'add-evidence', onclick: () => { pub.supports = f.id; renderPublish(); scrollToId('publish'); } }, '为这条解释补证据') : null) : null,
      )) : h('p', { class: 'hint' }, '还没有人发表发现或质疑。'),

      h('h3', null, `复验记录（${verifs.length}）`),
      verifs.length ? verifs.map((v) => h('details', { class: 'verif', 'data-testid': 'verification', 'data-status': v.body.status },
        h('summary', null, badge(labelOf(VERIFY_STATUS, v.body.status), v.body.status === 'consistent' ? 'ok' : 'bad'),
          ` ${v.body.verifier.name} 独立重跑第 ${genOf.get(v.body.versionId) ?? '?'} 代 · ${fmtDate(v.body.verifiedAt)}`,
          v.local?.origin === 'imported' ? ' · 随文件带来（对方环境里的复验）' : ' · 本机'),
        verificationPanel(v.body, specOf.get(v.body.versionId) ?? spec, { fresh: false, id: v.id }),
      )) : h('p', { class: 'hint' }, '还没有复验记录。'),
    );
  }

  // ---------- 署名与贡献 ----------

  function creditsSection() {
    const rows = [];
    for (const s of spec.sources) {
      if (s.kind === 'teaching-variant') continue;
      rows.push([s.kind === 'original-research' ? '原论文作者' : '教材／教程作者', s.authors, `${s.kind === 'original-research' ? '提出原始结论' : '给出本作品采用的算例或公式'}：${s.title}${s.year ? `（${s.year}）` : ''}`, `来源 ${s.id}`]);
    }
    for (const v of chain) {
      rows.push([labelOf(ROLES, v.body.role, '发行者'), `${v.body.publisher.name}（自填）`, v.body.contribution || (v.body.parentId ? '发行了这一代' : '创作并发行了第一代'), h('a', { href: `#/v/${v.id}` }, `第 ${v.body.generation} 代 ${v.id.slice(0, 12)}…`)]);
    }
    const genOf = new Map(chain.map((v) => [v.id, v.body.generation]));
    for (const v of records.verifications) {
      rows.push(['复验者', `${v.body.verifier.name}（自填）`, `独立重跑第 ${genOf.get(v.body.versionId)} 代：${labelOf(VERIFY_STATUS, v.body.status)}（${fmtDate(v.body.verifiedAt)}）`, `记录 ${v.id.slice(0, 12)}…`]);
    }
    return h('section', { class: 'card', id: 'credits' },
      h('h2', null, '署名与贡献'),
      h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'credits' },
        h('thead', null, h('tr', null, ['角色', '署名', '做了什么', '出处'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, rows.map((r) => h('tr', { 'data-role': r[0] }, r.map((c) => h('td', null, c))))),
      )),
      h('p', { class: 'hint' }, '首版的署名是自填显示名，随记录保存；之后修改显示名不会改写已发行的署名。'),
    );
  }

  function renderBelow() {
    clear(belowEl);
    renderBranch();
    if (exp.getResult() && stageNow() === 'guess') {
      belowEl.append(h('p', { class: 'hint center' }, '先猜，或者直接试。之后可以看每条主张的判定、原文依据、算式和记录。'));
      return;
    }
    belowEl.append(safe(judgmentsSection), safe(evidenceSection), safe(chartSection), publishEl, safe(recordsSection), safe(creditsSection));
    renderPublish();
  }
  const stageNow = () => (runnable && hasGuess && !parent && !wb.revealed ? 'guess' : 'explore');

  renderBanner();
  root.append(bannerEl, verifyEl, exportEl, branchEl, exp.el, belowEl);
  renderBelow();
}
