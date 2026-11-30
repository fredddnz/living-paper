// 书架：本机的作品线、草稿、样作，以及作品文件的导入。
import { h, clear, badge, fmtDate, toast } from './dom.js';
import * as store from '../store.js';
import * as svc from '../services.js';
import { blankSpec, labelOf, ROLES } from '../core/model.js';
import { braessTemplate } from '../core/templates.js';

const IMPORT_TONE = { ok: 'ok', 'not-json': 'bad', 'unsupported-format': 'bad', 'integrity-failed': 'bad', 'broken-reference': 'bad' };

export function importReportPanel(log, { testid = 'import-result' } = {}) {
  const ok = log.status === 'ok';
  return h('div', { class: `alert ${ok ? (log.problems.length ? 'stop' : 'ok') : 'bad'}`, role: ok ? 'status' : 'alert', 'data-testid': testid, 'data-status': log.status },
    h('p', null, h('strong', null, log.title), `　文件：${log.fileName}`),
    log.problems.length ? h('ul', null, log.problems.map((p) => h('li', null, p))) : null,
    ok ? h('p', null, `读到 ${log.counts.versions} 代版本：`, log.lineage.map((v) => `第 ${v.generation} 代 ${v.name}`).join(' → '),
      `；${log.counts.runs} 次运行、${log.counts.findings} 条发现或质疑、${log.counts.verifications} 条复验记录。这些都是发行者记录，要在本机核对请打开后点“独立重跑”。`) : null,
    ok ? h('a', { class: 'btn primary', href: `#/v/${log.head}`, 'data-testid': 'open-imported' }, '打开这件作品') : null,
  );
}

export async function renderHome(root, ctx) {
  const [versions, drafts, imports] = await Promise.all([store.all('versions'), store.all('drafts'), store.all('imports')]);
  const hasChild = new Set(versions.map((v) => v.body.parentId).filter(Boolean));
  const works = new Map();
  for (const v of versions) {
    if (!works.has(v.body.workId)) works.set(v.body.workId, []);
    works.get(v.body.workId).push(v);
  }

  const resultEl = h('div', { 'aria-live': 'polite' });
  async function importFiles(files) {
    clear(resultEl);
    let last = null;
    for (const file of files) {
      const { log } = await svc.importPackageText(await file.text(), file.name);
      resultEl.append(importReportPanel(log));
      last = log;
    }
    if (last?.status === 'ok' && files.length === 1) toast('导入完成，可以打开作品');
    await drawShelf();
  }

  const fileInput = h('input', { type: 'file', accept: '.json,.lpaper,application/json', multiple: true, 'data-testid': 'import-file', class: 'file', onchange: async () => { await importFiles([...fileInput.files]); fileInput.value = ''; } });
  const drop = h('div', { class: 'drop', 'data-testid': 'import-drop' },
    h('p', null, h('strong', null, '导入作品文件'), '　把对方发来的 .lpaper.json 文件拖到这里，或者'),
    h('label', { class: 'btn' }, '选择文件', fileInput),
    h('p', { class: 'hint' }, '导入只读取并校验文件，不执行其中任何代码；表达式之后只由受限解释器读取。'),
  );
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); await importFiles([...e.dataTransfer.files]); });

  async function newDraft(spec, tag) {
    const draft = { id: `draft-${Date.now()}`, parentVersionId: null, spec, meta: { contribution: '', changeNote: '', from: tag }, updatedAt: svc.now() };
    await store.put('drafts', draft);
    ctx.navigate(`#/edit/${draft.id}`);
  }

  const shelfEl = h('div');
  async function drawShelf() {
    const vs = await store.all('versions');
    const kids = new Set(vs.map((v) => v.body.parentId).filter(Boolean));
    const byWork = new Map();
    for (const v of vs) { if (!byWork.has(v.body.workId)) byWork.set(v.body.workId, []); byWork.get(v.body.workId).push(v); }
    clear(shelfEl);
    if (!byWork.size) {
      shelfEl.append(h('p', { class: 'hint', 'data-testid': 'shelf-empty' }, '书架还是空的：这个浏览器里没有任何作品。可以打开下面的样作、导入别人发来的作品文件，或者自己创作一件。'));
      return;
    }
    for (const list of byWork.values()) {
      list.sort((a, b) => a.body.generation - b.body.generation || (a.body.publishedAt < b.body.publishedAt ? -1 : 1));
      const rootV = list[0];
      shelfEl.append(h('article', { class: 'work', 'data-testid': 'work' },
        h('h3', null, list[list.length - 1].body.spec.title),
        h('p', { class: 'hint' }, rootV.body.spec.question),
        h('ul', { class: 'versions' }, list.map((v) => h('li', null,
          h('a', { href: `#/v/${v.id}`, 'data-testid': `open-${v.id}`, class: 'version-link' }, `第 ${v.body.generation} 代`),
          ` ${labelOf(ROLES, v.body.role, '发行者')} ${v.body.publisher?.name ?? ''} · ${fmtDate(v.body.publishedAt)} `,
          v.local?.origin === 'imported' ? badge('导入', 'warn') : badge('本机发行', 'ok'),
          kids.has(v.id) ? null : badge('最新一代', 'q'),
          v.body.branch ? h('span', { class: 'hint' }, `　“${v.body.branch.statement}”`) : null,
        ))),
      ));
    }
  }
  await drawShelf();

  // 样作：由服务器随源码提供的两件可导入作品（与手动导入走同一条路径）
  const samplesEl = h('div', { class: 'samples' });
  try {
    const res = await fetch('/samples/index.json', { cache: 'no-store' });
    if (res.ok) {
      const list = await res.json();
      for (const [i, s] of list.entries()) {
        samplesEl.append(h('article', { class: 'sample' },
          h('h3', null, s.title),
          h('p', null, s.question),
          h('p', { class: 'hint' }, s.note ?? ''),
          h('button', {
            type: 'button', class: 'btn primary', 'data-testid': `sample-open-${i}`,
            onclick: async () => {
              const text = await (await fetch(`/samples/${encodeURIComponent(s.file)}`, { cache: 'no-store' })).text();
              const { log } = await svc.importPackageText(text, s.file);
              if (log.status === 'ok') ctx.navigate(`#/v/${log.head}`);
              else clear(resultEl).append(importReportPanel(log));
            },
          }, '打开这件样作'),
        ));
      }
    }
  } catch { /* 没有样作目录时书架照常可用 */ }

  root.append(...[
    h('section', { class: 'card hero' },
      h('p', { class: 'eyebrow' }, '活的论文'),
      h('h1', null, '发布一个有出处的主张，让别人改条件、署名、再交给下一个人'),
      h('p', null, '每件作品围绕一个能被检验的主张：读者先猜、再改条件、在自己的电脑上真算一遍，然后把发现署名发行成新一代。拿到文件的人可以独立重跑、质疑、再创作。'),
    ),
    samplesEl.childNodes.length ? h('section', { class: 'card' }, h('h2', null, '从一件样作开始'), samplesEl) : null,
    h('section', { class: 'card' }, h('h2', null, '我的书架'), shelfEl),
    h('section', { class: 'card' }, h('h2', null, '收到别人的作品'), drop, resultEl),
    h('section', { class: 'card' },
      h('h2', null, '创作'),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn primary', 'data-testid': 'new-blank', onclick: () => newDraft(blankSpec(), 'blank') }, '从空白新建作品'),
        h('button', { type: 'button', class: 'btn', 'data-testid': 'new-template', onclick: () => newDraft(braessTemplate(), 'braess-template') }, '从首例模板新建（交通实验）'),
        h('a', { class: 'btn ghost', href: '#/desk', 'data-testid': 'nav-desk-home' }, '教师复核台'),
      ),
      drafts.length ? h('ul', { class: 'versions' }, drafts.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).map((d) => h('li', null,
        h('a', { href: `#/edit/${d.id}`, 'data-testid': 'draft-link' }, d.spec.title || '（未命名草稿）'),
        ` · 草稿，可修改 · ${fmtDate(d.updatedAt)}${d.parentVersionId ? ' · 修订自已发行版本' : ''} `,
        h('button', { type: 'button', class: 'link', onclick: async () => { await store.del('drafts', d.id); ctx.rerender(); } }, '删除草稿'),
      ))) : h('p', { class: 'hint' }, '没有草稿。草稿可以反复修改；发行后的版本只读，修改会产生带父版本的新版本。'),
    ),
    imports.length ? h('section', { class: 'card' },
      h('h2', null, '导入记录'),
      h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'import-log' },
        h('thead', null, h('tr', null, ['时间', '文件', '状态', '说明'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, imports.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 30).map((l) => h('tr', { 'data-status': l.status },
          h('td', null, fmtDate(l.at)), h('td', null, l.fileName),
          h('td', null, badge(l.title, IMPORT_TONE[l.status] ?? 'bad')),
          h('td', null, l.status === 'ok' ? h('a', { href: `#/v/${l.head}` }, `${l.counts.versions} 代：${l.lineage.map((v) => v.name).join(' → ')}`) : (l.problems[0] ?? '')),
        ))),
      )),
    ) : null,
  ].filter(Boolean));
  void works; void hasChild;
}
