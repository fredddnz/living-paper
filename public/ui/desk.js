// The teacher's review desk: send one version to the whole class, take in all the branch files students
// hand back at once, re-run every one of them independently against the same locked version, and export a class summary.
import { h, clear, badge, fmtDate, downloadText, toast, plural } from './dom.js';
import * as store from '../store.js';
import * as svc from '../services.js';
import { importReportPanel } from './home.js';
import { verificationHeadline } from './verifyview.js';
import { diffSpecs, conditionsText, baselineInputs, outputsText, labelOf, ROLES, QUANTIFIERS } from '../core/model.js';
import { changedInputsText, findingForBranch } from '../core/records.js';
import { slugOf } from '../core/pkg.js';
import { PROTOCOL } from './football-common.js';

const TYPE = { observation: 'Observed result', domain: 'Domain-wide conclusion', question: 'Untested question' };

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

export async function renderDesk(root, baseId) {
  if (!baseId) {
    const versions = (await store.all('versions')).sort((a, b) => (a.body.publishedAt < b.body.publishedAt ? 1 : -1));
    root.append(h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, "Teacher's review desk"),
      h('h1', null, 'Send one experiment to the whole class, then check every returned branch against the same version'),
      h('p', null, 'First pick a published version as the assignment version. Students change conditions on it and publish under their own names. You take in all the files they hand back at once, and this machine recomputes each one and compares it with what the student registered.'),
      versions.length ? h('ul', { class: 'versions', 'data-testid': 'desk-choose' }, versions.map((v) => h('li', null,
        h('a', { href: v.body.spec.protocol === PROTOCOL ? `#/v/${v.id}` : `#/desk/${v.id}`, 'data-testid': `desk-pick-${v.id}` }, `"${v.body.spec.title}", generation ${v.body.generation}`),
        ` · ${labelOf(ROLES, v.body.role, 'Publisher')} ${v.body.publisher.name} · ${fmtDate(v.body.publishedAt)}`,
      ))) : h('p', { class: 'hint' }, 'There is no work in the library yet. Publish or import one first, then come back here.'),
      h('a', { class: 'btn ghost', href: '#/' }, 'Back to the library'),
    ));
    return;
  }

  const base = await store.get('versions', baseId);
  if (!base) {
    root.append(h('section', { class: 'card' }, h('h1', null, 'This version is not on this machine'), h('a', { class: 'btn', href: '#/desk' }, 'Choose again')));
    return;
  }
  const spec = base.body.spec;
  if (spec.protocol === PROTOCOL) {
    root.append(h('section', { class: 'card' }, h('h1', null, spec.title),
      h('p', null, 'Independent football replays require the local case file. Open the signed work to supply it.'),
      h('a', { class: 'btn primary', href: '#/v/'+baseId }, 'Open the empirical work')));
    return;
  }
  const batchEl = h('div', { 'aria-live': 'polite' });
  const tableEl = h('div');
  const summaryEl = h('div');
  const batch = { logs: [] };

  async function rows() {
    const kids = await descendantsOf(base);
    const { verifications } = await svc.recordsFor(kids.map((v) => v.id));
    const findings = await store.all('findings');
    return kids.map((v) => {
      const b = v.body;
      const finding = findingForBranch(v, findings);
      const last = svc.latestVerification(verifications, v.id);
      const programChanged = diffSpecs(spec, b.spec).some((i) => i.section === 'Formulas and program' && i.kind !== 'same');
      const claim = b.branch ? b.spec.claims.find((c) => c.id === b.branch.claimId) : null;
      return {
        version: v,
        student: b.publisher.name,
        generation: b.generation,
        changes: changedInputsText(b.spec, baselineInputs(spec), baselineInputs(b.spec)),
        statement: b.branch?.statement ?? b.change?.note ?? '',
        type: b.branch ? labelOf(TYPE, b.branch.type, 'Finding') : 'Revision',
        claim: claim ? `${claim.id} (${labelOf(QUANTIFIERS, claim.quantifier)})` : '',
        recorded: outputsText(b.spec, b.spec.baseline.expected, Object.keys(b.spec.baseline.expected ?? {})),
        programChanged,
        explanation: finding?.body.explanation?.text ?? '',
        status: last ? last.body.status : 'unverified',
        headline: last ? verificationHeadline(last.body) : 'Not re-run yet',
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
    clear(summaryEl).append(h('div', { class: 'tiles compact', 'data-testid': 'desk-summary' },
      [['Branches received', list.length, 'total'], ['Re-run consistent', count('consistent'), 'consistent'], ['Mismatch or cannot execute', bad, 'bad'], ['Not re-run yet', count('unverified'), 'unverified'], ['This batch: failed the content check', failedFiles, 'failed-files'], ['This batch: not based on this version', foreign, 'foreign']]
        .map(([label, n, key]) => h('div', { class: 'tile', 'data-testid': `desk-count-${key}`, 'data-count': n }, h('span', { class: 'tile-label' }, label), h('span', { class: 'tile-value' }, String(n)))),
    ));
    clear(tableEl);
    if (!list.length) {
      tableEl.append(h('p', { class: 'hint' }, 'No branch based on this version has been received yet.'));
      return;
    }
    tableEl.append(h('div', { class: 'scroll' }, h('table', { class: 'data', 'data-testid': 'desk-table' },
      h('thead', null, h('tr', null, ['Student (self-declared byline)', 'Gen', 'Conditions changed', 'Question or finding', 'Type', 'Claim addressed', "Student's registered result", 'Formulas / program', 'Re-run on this machine', ''].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, list.map((r) => h('tr', { 'data-student': r.student, 'data-status': r.status },
        h('td', null, h('strong', null, r.student)),
        h('td', null, String(r.generation)),
        h('td', null, r.changes),
        h('td', null, r.statement, r.explanation ? h('div', { class: 'hint' }, `Explanation (author's conjecture): ${r.explanation}`) : null),
        h('td', null, r.type),
        h('td', null, r.claim),
        h('td', null, r.recorded),
        h('td', null, r.programChanged ? badge('changed formulas or program', 'warn') : badge('same as the assignment version', 'ok')),
        h('td', { class: 'verdict' }, badge(r.headline, r.status === 'consistent' ? 'ok' : r.status === 'unverified' ? '' : 'bad'), r.verifiedAt ? h('div', { class: 'hint' }, fmtDate(r.verifiedAt)) : null),
        h('td', null, h('a', { href: `#/v/${r.version.id}` }, 'Open')),
      ))),
    )));
  }

  async function verifyAll() {
    const name = await svc.ensureName('Every record of a batch re-run carries your byline');
    if (!name) return;
    const kids = await descendantsOf(base);
    for (const v of kids) await svc.runVerification(v, name);
    toast(`Re-ran ${plural(kids.length, 'branch', 'branches')} independently on this machine`);
    await draw();
  }

  async function takeFiles(files) {
    const name = await svc.ensureName('Every record of a batch re-run carries your byline');
    if (!name) return;
    clear(batchEl);
    for (const file of files) {
      const { log } = await svc.importPackageText(await file.text(), file.name);
      batch.logs.push(log);
      const based = log.status === 'ok' && log.lineage.some((x) => x.id === base.id);
      if (log.status !== 'ok') batchEl.append(importReportPanel(log, { testid: 'desk-file-result' }));
      else if (!based) batchEl.append(h('div', { class: 'alert stop', 'data-testid': 'desk-file-result', 'data-status': 'foreign' }, h('strong', null, 'Not based on this assignment version'), ` · file: ${log.fileName}. It was imported into the library, but none of its ancestors is version ${base.id}, so it is not counted in this review.`));
      else {
        const head = await store.get('versions', log.head);
        if (head && head.id !== base.id) await svc.runVerification(head, name);
      }
    }
    if (!batchEl.childNodes.length) batchEl.append(h('p', { class: 'alert ok', 'data-testid': 'desk-batch-ok' }, `All ${plural(files.length, 'file')} in this batch passed the content check and were re-run independently on this machine, one by one.`));
    await draw();
  }

  async function exportCsv() {
    const list = await rows();
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Student byline (self-declared)', 'Generation', 'Version id', 'Conditions changed', 'Question or finding', 'Type', 'Claim addressed', "Student's registered result", 'Formulas or program changed', 'Re-run on this machine', 'Re-run time', 'Source file'];
    const lines = [header.map(esc).join(',')];
    for (const r of list) {
      lines.push([r.student, r.generation, r.version.id, r.changes, r.statement, r.type, r.claim, r.recorded, r.programChanged ? 'yes' : 'no', r.headline, r.verifiedAt ? fmtDate(r.verifiedAt) : '', r.file].map(esc).join(','));
    }
    const fileName = `class-summary.${slugOf(spec.title, 30)}.${base.id.slice(4, 12)}.csv`;
    downloadText(fileName, `﻿${lines.join('\r\n')}\r\n`, 'text/csv');
    clear(batchEl).append(h('p', { class: 'alert ok', 'data-testid': 'desk-csv' }, 'The class summary was handed to the browser as a download: ', h('code', { 'data-testid': 'desk-csv-file' }, fileName)));
  }

  const fileInput = h('input', { type: 'file', accept: '.json,.lpaper,application/json', multiple: true, class: 'file', 'data-testid': 'desk-files', onchange: async () => { await takeFiles([...fileInput.files]); fileInput.value = ''; } });

  root.append(
    h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, "Teacher's review desk"),
      h('h1', null, `"${spec.title}", generation ${base.body.generation}`),
      h('p', { class: 'meta' }, 'Assignment version ', h('code', { 'data-testid': 'desk-base-id' }, base.id), ` · ${labelOf(ROLES, base.body.role, 'Publisher')} ${base.body.publisher.name} · baseline ${conditionsText(spec, baselineInputs(spec))}`),
      h('ol', { class: 'steps' },
        h('li', null, h('strong', null, 'Send to the class. '), 'Give students the work file of this version. ',
          h('button', { type: 'button', class: 'btn', 'data-testid': 'desk-export', onclick: async () => { const { fileName, text } = await svc.exportVersion(base.id); downloadText(fileName, text); toast(`Created ${fileName}`); } }, 'Download the assignment file')),
        h('li', null, h('strong', null, 'Collect the branches. '), 'Students change conditions, publish under their own names, export, and hand the file back. Select all the files at once: ',
          h('label', { class: 'btn primary' }, 'Take in the returned files', fileInput)),
        h('li', null, h('strong', null, 'Check against the same version. '), 'Every file is checked for content integrity and confirmed to descend from this assignment version. Then the result the student registered is recomputed on this machine. ',
          h('button', { type: 'button', class: 'btn', 'data-testid': 'desk-verify-all', onclick: verifyAll }, 'Re-run all again')),
        h('li', null, h('strong', null, 'Summary. '),
          h('button', { type: 'button', class: 'btn', 'data-testid': 'desk-export-csv', onclick: exportCsv }, 'Download the class summary (CSV)')),
      ),
      batchEl,
    ),
    h('section', { class: 'card' }, h('h2', null, 'Class portfolio'), summaryEl, tableEl,
      h('p', { class: 'hint' }, '"Student\'s registered result" is the publisher\'s record. "Re-run on this machine" is the conclusion after this computer recomputed it just now. When they disagree, the success mark in the student\'s file is not carried over.')),
    h('a', { class: 'btn ghost', href: `#/v/${base.id}` }, 'Back to the work'),
  );
  await draw();
}
