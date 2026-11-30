// 教师复核台：把一个版本发给全班，一次收回学生交回的分支文件，用同一锁定版本批量独立重跑，导出班级汇总。
import { h, clear, badge, fmtDate, downloadText, toast } from './dom.js';
import * as store from '../store.js';
import * as svc from '../services.js';
import { importReportPanel } from './home.js';
import { verificationHeadline } from './verifyview.js';
import { diffSpecs, conditionsText, baselineInputs, outputsText, labelOf, ROLES, QUANTIFIERS } from '../core/model.js';
import { changedInputsText } from '../core/records.js';

const TYPE = { observation: '观察到的结果', domain: '全域结论', question: '待检验的疑问' };

async function descendantsOf(base) {
  const all = await store.all('versions');
  const byId = new Map(all.map((v) => [v.id, v]));
  const out = [];
  for (const v of all) {
    if (v.id === base.id || v.body.workId !== base.body.workId || v.body.generation <= base.body.generation) continue;
    let cur = v;
    while (cur && cur.id !== base.id) cur = byId.get(cur.body.parentId);
    if (cur) out.push(v);
  }
  return out.sort((a, b) => (a.body.publishedAt < b.body.publishedAt ? -1 : 1));
}

export async function renderDesk(root, baseId, ctx) {
  if (!baseId) {
    const versions = (await store.all('versions')).sort((a, b) => (a.body.publishedAt < b.body.publishedAt ? 1 : -1));
    root.append(h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, '教师复核台'),
      h('h1', null, '把一个实验发给整班，再用同一版本复核每个人交回的分支'),
      h('p', null, '先选一个已发行的版本作为“作业版本”。学生在它上面改条件、署名发表；你把他们交回的文件一次收进来，本机逐份重算并与学生登记的结果对照。'),
      versions.length ? h('ul', { class: 'versions', 'data-testid': 'desk-choose' }, versions.map((v) => h('li', null,
        h('a', { href: `#/desk/${v.id}`, 'data-testid': `desk-pick-${v.id}` }, `《${v.body.spec.title}》第 ${v.body.generation} 代`),
        ` · ${labelOf(ROLES, v.body.role, '发行者')} ${v.body.publisher.name} · ${fmtDate(v.body.publishedAt)}`,
      ))) : h('p', { class: 'hint' }, '书架上还没有作品。先发行或导入一件作品，再回到这里。'),
      h('a', { class: 'btn ghost', href: '#/' }, '回到书架'),
    ));
    return;
  }

  const base = await store.get('versions', baseId);
  if (!base) {
    root.append(h('section', { class: 'card' }, h('h1', null, '本机没有这个版本'), h('a', { class: 'btn', href: '#/desk' }, '重新选择')));
    return;
  }
  const spec = base.body.spec;
  const batchEl = h('div', { 'aria-live': 'polite' });
  const tableEl = h('div');
  const summaryEl = h('div');
  const batch = { logs: [] };

  async function rows() {
    const kids = await descendantsOf(base);
    const { findings, verifications } = await svc.recordsFor(kids.map((v) => v.id).concat(base.id));
    const findingsAll = await store.all('findings');
    return kids.map((v) => {
      const b = v.body;
      const finding = b.branch ? (findings.find((f) => f.id === b.branch.findingId) ?? findingsAll.find((f) => f.id === b.branch.findingId)) : null;
      const last = svc.latestVerification(verifications, v.id);
      const programChanged = diffSpecs(spec, b.spec).some((i) => i.section === '公式与程序' && i.kind !== 'same');
      const claim = b.branch ? b.spec.claims.find((c) => c.id === b.branch.claimId) : null;
      return {
        version: v,
        student: b.publisher.name,
        generation: b.generation,
        changes: changedInputsText(b.spec, baselineInputs(spec), baselineInputs(b.spec)),
        conditions: conditionsText(b.spec, baselineInputs(b.spec)),
        statement: b.branch?.statement ?? b.change?.note ?? '',
        type: b.branch ? labelOf(TYPE, b.branch.type, '发现') : '修订',
        claim: claim ? `${claim.id}（${labelOf(QUANTIFIERS, claim.quantifier)}）` : '',
        recorded: outputsText(b.spec, b.spec.baseline.expected, Object.keys(b.spec.baseline.expected ?? {})),
        programChanged,
        explanation: finding?.body.explanation?.text ?? '',
        status: last ? last.body.status : 'unverified',
        headline: last ? verificationHeadline(last.body) : '尚未复验',
        verifiedAt: last?.body.verifiedAt ?? '',
        file: v.local?.fileName ?? '',
      };
    });
  }

  async function draw() {
    const list = await rows();
    const count = (s) => list.filter((r) => r.status === s).length;
    const bad = list.filter((r) => r.status !== 'consistent' && r.status !== 'unverified').length;
    const failedFiles = batch.logs.filter((l) => l.status !== 'ok').length;
    const foreign = batch.logs.filter((l) => l.status === 'ok' && !l.lineage.some((x) => x.id === base.id)).length;
    clear(summaryEl).append(h('div', { class: 'tiles', 'data-testid': 'desk-summary' },
      [['收到的分支', list.length, 'total'], ['复验一致', count('consistent'), 'consistent'], ['复验不一致或无法执行', bad, 'bad'], ['尚未复验', count('unverified'), 'unverified'], ['本批文件校验失败', failedFiles, 'failed-files'], ['本批不基于这个版本', foreign, 'foreign']]
        .map(([label, n, key]) => h('div', { class: 'tile', 'data-testid': `desk-count-${key}`, 'data-count': n }, h('span', { class: 'tile-label' }, label), h('span', { class: 'tile-value' }, String(n)))),
    ));
    clear(tableEl);
    if (!list.length) {
      tableEl.append(h('p', { class: 'hint' }, '还没有收到基于这个版本的分支。'));
      return;
    }
    tableEl.append(h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'desk-table' },
      h('thead', null, h('tr', null, ['学生（自填署名）', '代', '改过的条件', '问题或发现', '类型', '针对主张', '学生登记的结果', '公式／程序', '本机复验', ''].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, list.map((r) => h('tr', { 'data-student': r.student, 'data-status': r.status },
        h('td', null, h('strong', null, r.student)),
        h('td', null, `第 ${r.generation} 代`),
        h('td', null, r.changes),
        h('td', null, r.statement, r.explanation ? h('div', { class: 'hint' }, `解释（作者猜想）：${r.explanation}`) : null),
        h('td', null, r.type),
        h('td', null, r.claim),
        h('td', null, r.recorded),
        h('td', null, r.programChanged ? badge('改了公式或程序', 'warn') : badge('与作业版本相同', 'ok')),
        h('td', { class: 'verdict' }, badge(r.headline, r.status === 'consistent' ? 'ok' : r.status === 'unverified' ? '' : 'bad'), r.verifiedAt ? h('div', { class: 'hint' }, fmtDate(r.verifiedAt)) : null),
        h('td', null, h('a', { href: `#/v/${r.version.id}` }, '打开')),
      ))),
    )));
  }

  async function verifyAll() {
    const name = await svc.ensureName('批量复验的每条记录都会留下你的署名');
    if (!name) return;
    const kids = await descendantsOf(base);
    for (const v of kids) await svc.runVerification(v, name);
    toast(`已在本机独立重跑 ${kids.length} 份分支`);
    await draw();
  }

  async function takeFiles(files) {
    const name = await svc.ensureName('批量复验的每条记录都会留下你的署名');
    if (!name) return;
    clear(batchEl);
    for (const file of files) {
      const { log } = await svc.importPackageText(await file.text(), file.name);
      batch.logs.push(log);
      const based = log.status === 'ok' && log.lineage.some((x) => x.id === base.id);
      if (log.status !== 'ok') batchEl.append(importReportPanel(log, { testid: 'desk-file-result' }));
      else if (!based) batchEl.append(h('div', { class: 'alert stop', 'data-testid': 'desk-file-result', 'data-status': 'foreign' }, h('strong', null, '不是基于这个作业版本'), `　文件：${log.fileName}。它已导入书架，但它的祖先里没有版本 ${base.id}，不计入本次复核。`));
      else {
        const head = await store.get('versions', log.head);
        if (head && head.id !== base.id) await svc.runVerification(head, name);
      }
    }
    if (!batchEl.childNodes.length) batchEl.append(h('p', { class: 'alert ok', 'data-testid': 'desk-batch-ok' }, `本批 ${files.length} 个文件全部通过内容校验，并已在本机逐份独立重跑。`));
    await draw();
  }

  async function exportCsv() {
    const list = await rows();
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['学生署名（自填）', '代', '版本标识', '改过的条件', '问题或发现', '类型', '针对主张', '学生登记的结果', '公式或程序是否改动', '本机复验结论', '复验时间', '来源文件'];
    const lines = [header.map(esc).join(',')];
    for (const r of list) {
      lines.push([r.student, r.generation, r.version.id, r.changes, r.statement, r.type, r.claim, r.recorded, r.programChanged ? '是' : '否', r.headline, r.verifiedAt, r.file].map(esc).join(','));
    }
    const fileName = `班级汇总.${spec.title.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 20)}.${base.id.slice(4, 12)}.csv`;
    downloadText(fileName, `﻿${lines.join('\r\n')}\r\n`, 'text/csv');
    clear(batchEl).append(h('p', { class: 'alert ok', 'data-testid': 'desk-csv' }, '班级汇总已交给浏览器下载：', h('code', { 'data-testid': 'desk-csv-file' }, fileName)));
  }

  const fileInput = h('input', { type: 'file', accept: '.json,.lpaper,application/json', multiple: true, class: 'file', 'data-testid': 'desk-files', onchange: async () => { await takeFiles([...fileInput.files]); fileInput.value = ''; } });

  root.append(
    h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, '教师复核台'),
      h('h1', null, `《${spec.title}》第 ${base.body.generation} 代`),
      h('p', { class: 'meta' }, `作业版本 `, h('code', { 'data-testid': 'desk-base-id' }, base.id), ` · ${labelOf(ROLES, base.body.role, '发行者')} ${base.body.publisher.name} · 基线 ${conditionsText(spec, baselineInputs(spec))}`),
      h('ol', { class: 'steps' },
        h('li', null, h('strong', null, '发给全班　'), '把这个版本的作品文件发给学生。',
          h('button', { type: 'button', class: 'btn', 'data-testid': 'desk-export', onclick: async () => { const { fileName, text } = await svc.exportVersion(base.id); downloadText(fileName, text); toast(`已生成 ${fileName}`); } }, '下载作业文件')),
        h('li', null, h('strong', null, '收回分支　'), '学生各自改条件、署名发表后导出文件交回。一次选中全部文件：',
          h('label', { class: 'btn primary' }, '收进学生交回的文件', fileInput)),
        h('li', null, h('strong', null, '同版本复核　'), '收进来的每一份都会校验内容、确认祖先里有这个作业版本，然后在本机重算学生登记的结果。',
          h('button', { type: 'button', class: 'btn', 'data-testid': 'desk-verify-all', onclick: verifyAll }, '全部重新独立重跑')),
        h('li', null, h('strong', null, '汇总　'),
          h('button', { type: 'button', class: 'btn', 'data-testid': 'desk-export-csv', onclick: exportCsv }, '下载班级汇总（CSV）')),
      ),
      batchEl,
    ),
    h('section', { class: 'card' }, h('h2', null, '班级作品集'), summaryEl, tableEl,
      h('p', { class: 'hint' }, '“学生登记的结果”是发行者记录；“本机复验”是这台电脑刚刚重算后的结论。两者不一致时不沿用学生文件里的成功标记。')),
    h('a', { class: 'btn ghost', href: `#/v/${base.id}` }, '回到作品'),
  );
  await draw();
  void ctx;
}
