import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { compare } from '../src/model.mjs';
const answer = JSON.parse(readFileSync('morning/answer.json', 'utf8'));
const out = ['cityDriverUptakePct,baseOnTime,connectionsOnTime,roadOnTime,busOnTime,busMinusRoad'];
let crossover;
for (let x = 0; x <= 250; x++) {
  const shift = x / 10;
  const cases = compare({ shift });
  const [ref, a, b, c] = cases.map((r) => r.onTime);
  assert.deepEqual([ref, a, b], [12785, 12990, 13842]);
  assert.ok(cases.every((r) => r.used.reduce((a, b) => a + b) === 14000));
  if (shift === 25) {
    assert.equal(c - b, 44);
    assert.equal(answer.choice, 'C');
  }
  if (shift === answer.lowerUptake) {
    assert.equal(shift, 5);
    assert.equal(c - b, -633);
    assert.equal(answer.predictionAtLowerUptake, 'B');
  }
  if (c > b && crossover === undefined) crossover = shift;
  if (crossover !== undefined) assert(c > b);
  out.push([shift, ref, a, b, c, c - b].join(','));
}
assert.equal(crossover, 20);
mkdirSync('out/morning', { recursive: true });
writeFileSync('out/morning/sensitivity.csv', out.join('\n') + '\n');
console.log('Checked 251 settings. First higher bus score at ' + crossover + '% on the sampled grid.');
const vision = JSON.parse(readFileSync('morning/vision.json', 'utf8'));
import { run } from '../src/model.mjs';
const sample = [
  'toBusPct,toFerryPct,reference,road,bus,combined,combinedMinusRoad,cars,busPassengers,ferryPassengers,reserves',
];
for (const shift of [5, 25])
  for (let extraFerryShare = 0; extraFerryShare <= 15; extraFerryShare++) {
    const p = run(3, { shift, pulse: { ...vision, extraFerryShare } });
    const [base, , road, bus] = compare({ shift });
    assert.equal(
      p.used.reduce((s, n) => s + n),
      14000,
    );
    assert.equal(p.used[1], bus.used[1]);
    assert.equal(p.used[2] - bus.used[2], bus.used[0] - p.used[0]);
    if (shift === 5 && extraFerryShare === 12) {
      assert.equal(p.onTime, 13834);
      assert.equal(p.onTime - road.onTime, -8);
    }
    sample.push(
      [
        shift,
        extraFerryShare,
        base.onTime,
        road.onTime,
        bus.onTime,
        p.onTime,
        p.onTime - road.onTime,
        ...p.used.slice(0, 3),
        p.extra,
      ].join(','),
    );
  }
writeFileSync('out/morning/pulse.csv', sample.join('\n') + '\n');
console.log('32 paired ferry runs verified.');
