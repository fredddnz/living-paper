import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeInvitation, checkInvitation } from '../public/core/prediction-invite.js';

const H = 'a'.repeat(64), G = 'b'.repeat(64);
const cand = () => ({
  anchors: [{ page: 6, caption: 'Table 1', heading: 'Results', row: '12 34 56', printed: '12', box: { x: 10, y: 20, w: 30, h: 5 } }],
  question: { metric: 'Yield', unit: 'kg', condition: 'Wet', operation: 'lower', orderedLabels: ['A', 'B'], options: ['10', '20', 'Same'] },
  solution: { left: '10', right: '20', answer: 'A', gap: '10' },
  conditions: ['Wet'],
  examinedPages: [6]
});
const frag = async (c = cand()) => { const u = await makeInvitation('https://x/', H, c); return u.slice(u.indexOf('#')); };

test('normalizes base url', async () => {
  const u = await makeInvitation('https://x.app/sub/index.html?a=1&b=2#top', H, cand());
  assert.equal(u.slice(0, u.indexOf('#')), 'https://x.app/sub/index.html');
  assert.match(u, /#predict\/1\/a{64}\/[0-9a-f]{64}$/);
});

test('exact match passes', async () => {
  const f = await frag();
  assert.equal((await checkInvitation(f, H, cand())).ok, true);
});

test('rejects file, question, checksum, version, shape mismatches', async () => {
  const f = await frag();
  const [, v, fs, qs] = f.split('/');
  const bad = 'c'.repeat(64);
  assert.notEqual((await checkInvitation(f, G, cand())).ok, true);
  const c = cand(); c.question.metric = 'Mass';
  assert.notEqual((await checkInvitation(f, H, c)).ok, true);
  assert.notEqual((await checkInvitation(`#predict/${v}/${bad}/${qs}`, H, cand())).ok, true);
  assert.notEqual((await checkInvitation(`#predict/${v}/${fs}/${bad}`, H, cand())).ok, true);
  assert.notEqual((await checkInvitation(f.replace('/1/', '/2/'), H, cand())).ok, true);
  assert.notEqual((await checkInvitation(f + '/9', H, cand())).ok, true);
});

test('missing candidate refuses', async () => {
  const f = await frag();
  assert.notEqual((await checkInvitation(f, H, null)).ok, true);
  await assert.rejects(() => makeInvitation('https://x/', H, null));
});
