// The two sample works shipped in samples/ must stay importable, and must reproduce with the current core.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPackage, verifyVersion } from '../public/core/pkg.js';

const SAMPLES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'samples');
const index = JSON.parse(await fs.readFile(path.join(SAMPLES, 'index.json'), 'utf8'));

test('samples/index.json lists the two shipped works', () => {
  assert.equal(index.length, 2);
  for (const s of index) {
    assert.ok(s.file.endsWith('.lpaper.json'));
    assert.ok(s.title && s.question);
  }
});

for (const s of index) {
  test(`shipped sample "${s.title}" passes the integrity check and reproduces on this machine`, async () => {
    const report = await readPackage(await fs.readFile(path.join(SAMPLES, s.file), 'utf8'));
    assert.equal(report.ok, true, report.problems?.join(' '));
    assert.equal(report.notRunnable.length, 0);
    assert.equal(report.head.body.spec.title, s.title);
    assert.equal(report.head.body.generation, 1);

    // recompute the baseline, every checkpoint and every earlier run carried in the file
    const runs = report.records.filter((r) => r.type === 'run' && r.body.purpose !== 'verify');
    const rep = await verifyVersion(report.head, { runs });
    assert.equal(rep.status, 'consistent');
    assert.ok(rep.items.length >= 3, 'a baseline and at least two checkpoints');
    assert.ok(rep.items.every((i) => i.status === 'consistent'));

    const baseline = rep.items.find((i) => i.target.type === 'baseline').recomputed;
    if ('T_new' in baseline) {
      assert.deepEqual([baseline.T_old, baseline.T_new, baseline.delta], [65, 80, 15]);
      const { paper, tour } = report.head.body.spec;
      assert.equal(s.paperSha256, paper.sha256);
      assert.equal(tour.scenes.length, 9);
      assert.deepEqual(tour.scenes.filter((sc) => sc.kind === 'page').map((sc) => sc.page), [2, 4]);
      assert.deepEqual([paper.quoteCheck.found, paper.quoteCheck.total], [4, 4]);
    }
    if ('S' in baseline) assert.equal(baseline.S, 8);
  });
}
