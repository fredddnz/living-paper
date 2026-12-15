import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilePrediction } from '../public/core/prediction.js';

const spec = JSON.parse(await import('node:fs').then(fs => fs.promises.readFile(new URL('../docs/superpowers/specs/prediction-cases.v1.json', import.meta.url), 'utf8')));
const { base, cases, fallback } = spec;

function renderRows(rows) {
  const items = [];
  rows.forEach((r, ri) => r.forEach((c, ci) => items.push({ str: c, x: 30 + ci * 200, y: 30 + ri * 22, w: 8 * c.length, h: 12 })));
  return items;
}

function buildEvidence(ov = {}) {
  const page = ov.page ?? base.page;
  const caption = ov.caption ?? base.caption;
  const columns = ov.columns ?? base.columns;
  const rows = ov.rows ?? base.rows;
  const items = [{ str: caption, x: 30, y: 10, w: 8 * caption.length, h: 12 }, ...renderRows([columns, ...rows])];
  const ev = { pages: [{ page, items }] };
  if (ov.documentLanguage) ev.language = ov.documentLanguage;
  if (ov.encrypted) { ev.pages = []; ev.encrypted = true; }
  if (ov.invalid) ev.invalid = true;
  if (ov.imageOnly) { ev.pages = [{ page, items: [] }]; }
  if (ov.text) { ev.pages = [{ page, items: [{ str: ov.text, x: 30, y: 30, w: 8 * ov.text.length, h: 12 }] }]; }
  return ev;
}

for(const c of cases) test(c.id, async()=>{
  const candidate = compilePrediction(buildEvidence(c.replaceDocument?c:c.override),c.action);
  let result=candidate;
  if(c.peerAction){
    const {makeInvitation,checkInvitation}=await import('../public/core/prediction-invite.js');
      const sha = 'a'.repeat(64);
      const fragment = new URL(await makeInvitation('https://example.org/demo/', sha, candidate)).hash;

      let testSha = sha;
      let testFragment = fragment;

      if (c.peerAction === 'different-pdf-same-name') {
        testSha = 'b'.repeat(64);
      } else if (c.peerAction === 'change-question-fingerprint') {
        testFragment = fragment.slice(0, -1) + (fragment.slice(-1) === 'a' ? 'b' : 'a');
      } else if (c.peerAction === 'unknown-protocol-version') {
        testFragment = fragment.replace('/1/', '/2/');
      } else if (c.peerAction === 'matching-file-new-profile') {
        // use same sha + fragment
      }

      result = await checkInvitation(testFragment, testSha, candidate);
  }
  assert.equal(result.ok,!c.expect.refuse);
  if(c.expect.refuse){
    assert.equal(result.reason,c.expect.refuse);
    assert.equal(result.fallback,fallback[c.expect.refuse]??fallback.default);
    return;
  }
  for(const k of ['answer','left','right','gap']){
    if(c.expect[k]!==undefined) assert.equal(candidate.solution[k],c.expect[k]);
  }
  if(c.expect.page) assert.equal(candidate.anchors[0].page,c.expect.page);
  assert.notEqual(candidate.anchors[0].box.y,candidate.anchors[1].box.y);
  assert.ok(!('answer' in candidate.question));
});

test('shifted header', async () => {
  const ev = buildEvidence({});
  ev.pages[0].items[3].x += 40;
  const candidate = compilePrediction(ev);
  assert.strictEqual(candidate.ok, false);
});

test('unrelated strings and decimals', async () => {
  const ev = buildEvidence({
    rows: [
      ['Test', 'Pine', '1.111'],
      ['Test', 'Elm', '1.115']
    ]
  });
  const candidate = compilePrediction(ev);
  assert.equal(candidate.question.orderedLabels[0], 'Elm'); assert.equal(candidate.solution.left, 1.115); assert.equal(candidate.solution.right, 1.111);
  assert.strictEqual(candidate.solution.gap, '0.004 kWh');
});

test('refuse unit-conflict for MAE in kg', () => {
  const result = compilePrediction(buildEvidence({ caption: 'Table 1. MAE in kg for the same 10 stores.' }));
  assert.strictEqual(result.ok, false);
});

test('refuse unit-conflict for Error rate without %', () => {
  const result = compilePrediction(buildEvidence({ caption: 'Table 1. Error rate for the same 70 images.' }));
  assert.strictEqual(result.ok, false);
});

test('refuse condition-mismatch for multiple months', () => {
  const result = compilePrediction(buildEvidence({ caption: 'Table 1. MAE for the same 80 homes in May and June respectively.' }));
  assert.strictEqual(result.ok, false);
});

test('refuse interval for confidence interval', () => {
  const result = compilePrediction(buildEvidence({ caption: 'Table 1. MAE confidence interval for the same 15 cities.' }));
  assert.strictEqual(result.ok, false);
});

test('reject ambiguous row with beats', () => {
  const result = compilePrediction(buildEvidence({ rows: [['Test', 'Alpha beats Beta', '1'], ['Test', 'Other', '2']] }));
  assert.strictEqual(result.ok, false);
});

test('unseen names and values', () => {
  const n = Math.floor(Math.random() * 900) + 100;
  const label1 = 'Fir' + n;
  const label2 = 'Ash' + n;
  const value1 = (n / 1000).toFixed(3);
  const value2 = ((n + 2) / 1000).toFixed(3);
  const rows = [['Test', label1, value1], ['Test', label2, value2]];
  const candidate = compilePrediction(buildEvidence({ rows }));
  assert.equal(candidate.solution.answer, label1);
  assert.equal(candidate.solution.gap, '0.002 kWh');
});

test('header unit beats missing denominator', () => {
  assert.equal(compilePrediction(buildEvidence({ caption: 'Table 2. MAE (kW).' })).reason, 'unit-conflict');
});
