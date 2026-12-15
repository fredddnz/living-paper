import test from 'node:test';
import assert from 'node:assert/strict';
import { filmPlan } from '../public/core/film.js';

test('Films preserve original page references and never promote reported values to equations', () => {
  const opening = {kind:'opening', quote:'Source sentence.', page:2};
  const table = {kind:'table', quote:'Table 1', page:5};
  const plan = filmPlan({pages:9, scenes:[opening, {kind:'sequence', steps:[opening, {page:3, quote:'Second step.'}]}, table, {kind:'explore'}]});
  assert.deepEqual(plan.frames.map(f=>f.page), [2,3,5]);
  assert.equal(plan.mode, 'Reported data');
  assert.equal(plan.frames.at(-1).scene, table);
});

test('Only an extracted equation enables the equation shortcut', () => {
  const model = {kind:'equation', page:4, quote:'y = 2x'};
  const plan = filmPlan({pages:4, scenes:[{kind:'opening', quote:'A question.', page:1}, model]});
  assert.equal(plan.mode, 'Equation available');
  assert.equal(plan.equation, 1);
});

test('Image-only films have bounded, ordered page stops and no invented excerpts', () => {
  for (const pages of [1,3,10,450]) {
    const {mode,frames} = filmPlan({pages, scenes:[{kind:'image',page:1,quote:''}]});
    assert.equal(mode,'Page tour');
    assert.equal(frames.length,Math.min(pages,10));
    assert.equal(frames.at(-1).page,pages);
    assert.ok(frames.every((f,i)=>!f.quote && (!i || frames[i-1].page < f.page)));
  }
});
