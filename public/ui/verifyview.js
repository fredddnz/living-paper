// The comparison panel for an independent re-run: the publisher's record next to the value computed here.
import { h, badge, fmtDate } from './dom.js';
import { conditionsText, rawNum, labelOf, VERIFY_STATUS } from '../core/model.js';

const ITEM_STATUS = {
  consistent: 'match', mismatch: 'mismatch', 'exec-error': 'cannot execute', 'out-of-domain': 'outside the domain', 'unsupported-runner': 'runner not supported',
};

export function verificationHeadline(body) {
  if (body.status === 'mismatch' && body.items.some((i) => i.target.type === 'baseline' && i.status === 'mismatch')) return 'Baseline does not reproduce';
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
        h('td', { colspan: 5 }, it.message || (it.status === 'consistent' ? "The publisher's recorded status matches this machine (no result either way)" : '')),
        h('td', { class: 'verdict' }, badge(labelOf(ITEM_STATUS, it.status), it.status === 'consistent' ? 'ok' : 'bad')),
      ));
      continue;
    }
    it.comparisons.forEach((c, k) => rows.push(h('tr', { 'data-target': it.target.type, 'data-target-id': it.target.id, 'data-output': c.name, 'data-pass': String(c.pass) },
      k === 0 ? h('td', { rowspan: it.comparisons.length }, it.target.label) : null,
      k === 0 ? h('td', { rowspan: it.comparisons.length }, conds(it.inputs)) : null,
      h('td', null, `${c.name}${c.unit ? ` (${c.unit})` : ''}`),
      h('td', { class: 'numcell rec' }, rawNum(c.recorded)),
      h('td', { class: 'numcell mine' }, c.recomputed === null ? '—' : rawNum(c.recomputed)),
      h('td', { class: 'numcell' }, c.absDiff === null ? '—' : rawNum(c.absDiff)),
      h('td', { class: 'numcell tol' }, rawNum(c.tolerance)),
      h('td', { class: 'verdict' }, badge(c.pass ? 'match' : 'mismatch', c.pass ? 'ok' : 'bad')),
    )));
  }
  const enumBad = enumItems.filter((i) => i.status !== 'consistent');
  return h('section', { class: `card verify ${ok ? 'ok' : 'bad'}`, 'data-testid': fresh ? 'verify-panel' : 'verify-record', 'data-status': body.status, 'data-record': id },
    h('h2', { 'data-testid': fresh ? 'verify-headline' : null }, fresh ? 'Independent re-run: ' : '', verificationHeadline(body)),
    body.message ? h('p', { class: 'alert bad', role: 'alert' }, body.message) : null,
    h('p', null,
      body.integrity?.ok ? 'The content check of the locked version passed.' : 'The content check of the locked version failed.',
      ok ? " Every item recomputed on this machine matches the publisher's record within the registered tolerance."
        : body.items.length ? ' The table puts the two sets of values side by side. The publisher\'s earlier "success" mark is not carried over; what counts is this re-run on this machine.' : ''),
    rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'data verify-table', 'data-testid': fresh ? 'verify-table' : null },
      h('thead', null, h('tr', null, ['Item', 'Conditions (actual inputs)', 'Output', "Publisher's record", 'Computed here just now', 'Difference', 'Tolerance', 'Result'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, rows),
    )) : null,
    enumItems.length ? h('p', { 'data-testid': 'verify-enum' }, `Enumeration points carried with findings: ${enumItems.length} in total, ${enumItems.length - enumBad.length} match, ${enumBad.length} do not.`) : null,
    h('p', { class: 'hint' }, `The comparison uses unrounded values and the absolute tolerance registered by the work${body.toleranceAbs != null ? ` (${rawNum(body.toleranceAbs)})` : ''}; display rounding only affects the screen. Verifier: ${body.verifier.name} (self-declared display name) · ${fmtDate(body.verifiedAt)}. Clicking "Re-run independently" again creates new runs and a new verification record; this one is kept.`),
  );
}
