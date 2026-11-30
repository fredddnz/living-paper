// 独立复验的对照面板："发行者记录"与"我刚刚算得"逐项并列。
import { h, badge, fmtDate } from './dom.js';
import { conditionsText, rawNum, labelOf, VERIFY_STATUS } from '../core/model.js';

const ITEM_STATUS = {
  consistent: '一致', mismatch: '不一致', 'exec-error': '无法执行', 'out-of-domain': '超出定义域', 'unsupported-runner': '运行器不支持',
};

export function verificationHeadline(body) {
  if (body.status === 'mismatch' && body.items.some((i) => i.target.type === 'baseline' && i.status === 'mismatch')) return '基线复验不一致';
  return labelOf(VERIFY_STATUS, body.status);
}

export function verificationPanel(body, spec, { fresh, id = '' }) {
  const ok = body.status === 'consistent';
  const plain = body.items.filter((i) => i.target.type !== 'enumeration');
  const enumItems = body.items.filter((i) => i.target.type === 'enumeration');
  const conds = (inputs) => { try { return conditionsText(spec, inputs); } catch { return JSON.stringify(inputs); } };
  const rows = [];
  for (const it of plain) {
    if (!it.comparisons.length) {
      rows.push(h('tr', { 'data-target': it.target.type, 'data-target-id': it.target.id, 'data-status': it.status },
        h('td', null, it.target.label), h('td', null, conds(it.inputs)),
        h('td', { colspan: 5 }, it.message || (it.status === 'consistent' ? '发行者记录的状态与本机一致（同样没有结果）' : '')),
        h('td', { class: 'verdict' }, badge(labelOf(ITEM_STATUS, it.status), it.status === 'consistent' ? 'ok' : 'bad')),
      ));
      continue;
    }
    it.comparisons.forEach((c, k) => rows.push(h('tr', { 'data-target': it.target.type, 'data-target-id': it.target.id, 'data-output': c.name, 'data-pass': String(c.pass) },
      k === 0 ? h('td', { rowspan: it.comparisons.length }, it.target.label) : null,
      k === 0 ? h('td', { rowspan: it.comparisons.length }, conds(it.inputs)) : null,
      h('td', null, `${c.name}${c.unit ? `（${c.unit}）` : ''}`),
      h('td', { class: 'numcell rec' }, rawNum(c.recorded)),
      h('td', { class: 'numcell mine' }, c.recomputed === null ? '—' : rawNum(c.recomputed)),
      h('td', { class: 'numcell' }, c.absDiff === null ? '—' : rawNum(c.absDiff)),
      h('td', { class: 'numcell' }, rawNum(c.tolerance)),
      h('td', { class: 'verdict' }, badge(c.pass ? '一致' : '不一致', c.pass ? 'ok' : 'bad')),
    )));
  }
  const enumBad = enumItems.filter((i) => i.status !== 'consistent');
  return h('section', { class: `card verify ${ok ? 'ok' : 'bad'}`, 'data-testid': fresh ? 'verify-panel' : 'verify-record', 'data-status': body.status, 'data-record': id },
    h('h2', { 'data-testid': fresh ? 'verify-headline' : null }, fresh ? '独立重跑结果：' : '', verificationHeadline(body)),
    body.message ? h('p', { class: 'alert bad', role: 'alert' }, body.message) : null,
    h('p', null,
      body.integrity?.ok ? '锁定版本的内容校验通过。' : '锁定版本的内容校验未通过。',
      ok ? ' 本机重算的每一项都与发行者记录在登记容差内一致。' : body.items.length ? ' 下表并列两组数值；发行者原来的“成功”标记不被沿用，以本机这次重算为准。' : ''),
    rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'data verify-table', 'data-testid': fresh ? 'verify-table' : null },
      h('thead', null, h('tr', null, ['对象', '条件（实际输入）', '输出', '发行者记录', '我刚刚算得', '差值', '容差', '结果'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, rows),
    )) : null,
    enumItems.length ? h('p', { 'data-testid': 'verify-enum' }, `随发现带来的枚举点共 ${enumItems.length} 个：${enumItems.length - enumBad.length} 个一致，${enumBad.length} 个不一致。`) : null,
    h('p', { class: 'hint' }, `比较使用未舍入的原值和作品登记的绝对容差${body.toleranceAbs != null ? ` ${rawNum(body.toleranceAbs)}` : ''}；显示舍入只影响界面。复验者：${body.verifier.name}（自填显示名） · ${fmtDate(body.verifiedAt)}。再点一次“独立重跑”会生成新的运行和新的复验记录，这一条仍会保留。`),
  );
}
