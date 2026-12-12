import assert from 'node:assert/strict';
import { compare } from '../src/model.mjs';
let checks = 0;
for (let event = 0; event < 3; event++)
  for (let demand = 8000; demand <= 22000; demand += 1000)
    for (let shift = 0; shift <= 60; shift += 5)
      for (const adaptive of [true, false]) {
        const all = compare({ demand, shift, event, adaptive });
        for (const r of all) {
          assert.equal(
            r.used.reduce((a, b) => a + b),
            demand,
          );
          assert.equal(
            r.snap.reduce((k, s) => k + s.served, 0),
            demand,
          );
          assert.equal(
            r.arrivals.filter(([at]) => at <= 90).reduce((z, a) => z + a[1], 0),
            r.onTime,
          );
          assert.ok(r.snap.every((s) => s.q.every((n) => n >= 0)));
          assert.ok(r.extra <= 6 && r.snap.at(-1).q.every((n) => !n));
          checks++;
        }
        assert.equal(all[0].used[0], all[2].used[0] + all[2].used[3]);
        assert.equal(all[0].used[0] + all[0].used[1], all[3].used[0] + all[3].used[1]);
      }
console.log(checks, 'scenario runs passed accounting checks');
for (const event of [0, 1, 2])
  console.log(
    event,
    compare({ event }).map((r) => [r.onTime, r.p95, +r.mean.toFixed(2), r.extra, r.used]),
  );
