// 版本线与两版本比较：谁在哪一代改了什么。
import { h, badge, fmtDate } from './dom.js';
import * as store from '../store.js';
import * as svc from '../services.js';
import { diffSpecs, conditionsText, baselineInputs, outputsText, labelOf, ROLES, VERIFY_STATUS } from '../core/model.js';

const KIND = { added: ['新增', 'ok'], removed: ['删除', 'bad'], changed: ['改动', 'warn'], same: ['未改', ''] };

function diffList(items) {
  return h('table', { class: 'data', 'data-testid': 'diff-table' },
    h('thead', null, h('tr', null, ['部分', '变化', '内容'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', null, items.map((i) => h('tr', { 'data-section': i.section, 'data-kind': i.kind },
      h('td', null, i.section), h('td', null, badge(KIND[i.kind]?.[0] ?? i.kind, KIND[i.kind]?.[1] ?? '')), h('td', null, i.text),
    ))),
  );
}

export async function renderLineage(root, versionId, ctx) {
  let chain;
  try { chain = await svc.lineage(versionId); } catch (e) {
    root.append(h('section', { class: 'card' }, h('h1', null, '找不到这条作品线'), h('p', null, e.message), h('a', { class: 'btn', href: '#/' }, '回到书架')));
    return;
  }
  const { verifications, findings } = await svc.recordsFor(chain.map((v) => v.id));
  const children = await svc.childrenOf(versionId);
  const card = (v, prev) => {
    const s = v.body.spec;
    const mine = svc.latestVerification(verifications, v.id);
    return h('article', { class: `gen${v.id === versionId ? ' current' : ''}`, 'data-testid': `gen-${v.body.generation}` },
      h('header', { class: 'row wrap' }, badge(`第 ${v.body.generation} 代`, 'q'), h('strong', { 'data-testid': `gen-name-${v.body.generation}` }, v.body.publisher.name), badge(labelOf(ROLES, v.body.role, '发行者')),
        h('span', { class: 'hint' }, `${fmtDate(v.body.publishedAt)} · `), h('code', { 'data-testid': `gen-id-${v.body.generation}` }, v.id)),
      v.body.branch ? h('blockquote', { class: 'statement' }, v.body.branch.statement) : null,
      h('p', null, '做了什么：', v.body.contribution || (v.body.parentId ? '发行了这一代。' : '创作并发行了第一代。')),
      h('p', null, '基线条件：', h('span', { 'data-testid': `gen-baseline-${v.body.generation}` }, conditionsText(s, baselineInputs(s))), '　登记结果：', outputsText(s, s.baseline.expected, Object.keys(s.baseline.expected ?? {}))),
      h('p', { class: 'hint' }, mine ? `本机独立重跑：${labelOf(VERIFY_STATUS, mine.body.status)}（${mine.body.verifier.name}，${fmtDate(mine.body.verifiedAt)}）` : '本机尚未独立重跑这一代。',
        `　这一代上的发现或质疑：${findings.filter((f) => f.body.versionId === v.id).length} 条。`),
      h('div', { class: 'row wrap' },
        h('a', { class: 'btn', href: `#/v/${v.id}` }, '打开这一代'),
        prev ? h('a', { class: 'btn', href: `#/diff/${prev.id}/${v.id}`, 'data-testid': `diff-${v.body.generation}` }, `与第 ${prev.body.generation} 代比较`) : null,
      ),
    );
  };
  root.append(
    h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, '版本线'),
      h('h1', null, chain[chain.length - 1].body.spec.title),
      h('p', { class: 'hint' }, `从第一代到当前共 ${chain.length} 代。每一代都是只读快照；修改只会产生带父版本的新一代。`),
      h('div', { class: 'gens', 'data-testid': 'lineage' }, chain.map((v, i) => card(v, i ? chain[i - 1] : null))),
      children.length ? [h('h2', null, '本机已知的下一代'), h('ul', { class: 'versions' }, children.map((c) => h('li', null, h('a', { href: `#/v/${c.id}` }, `第 ${c.body.generation} 代 · ${c.body.publisher.name}`), c.body.branch ? ` “${c.body.branch.statement}”` : '')))] : null,
      h('a', { class: 'btn ghost', href: `#/v/${versionId}` }, '回到作品'),
    ),
  );
  void ctx;
}

export async function renderDiff(root, aId, bId) {
  const [a, b] = await Promise.all([store.get('versions', aId), store.get('versions', bId)]);
  if (!a || !b) {
    root.append(h('section', { class: 'card' }, h('h1', null, '无法比较'), h('p', null, '本机缺少其中一个版本。'), h('a', { class: 'btn', href: '#/' }, '回到书架')));
    return;
  }
  const head = (v) => `第 ${v.body.generation} 代 · ${v.body.publisher.name} · ${v.id}`;
  root.append(h('section', { class: 'card' },
    h('p', { class: 'eyebrow' }, '两版本比较'),
    h('h1', null, b.body.spec.title),
    h('dl', { class: 'facts' },
      h('dt', null, '原版本'), h('dd', null, h('a', { href: `#/v/${a.id}` }, head(a)), `　基线 ${conditionsText(a.body.spec, baselineInputs(a.body.spec))}`),
      h('dt', null, '新版本'), h('dd', null, h('a', { href: `#/v/${b.id}` }, head(b)), `　基线 ${conditionsText(b.body.spec, baselineInputs(b.body.spec))}`),
      b.body.change?.note ? h('dt', null, '发行者的说明') : null, b.body.change?.note ? h('dd', null, b.body.change.note) : null,
    ),
    h('p', { class: 'hint' }, '下表由本机对两份快照逐项比较得出：参数与基线、主张范围、假设、公式与程序各自改了什么，没改的也明说。'),
    h('div', { class: 'scroll' }, diffList(diffSpecs(a.body.spec, b.body.spec))),
    h('a', { class: 'btn ghost', href: `#/v/${b.id}` }, '回到新版本'),
  ));
}
