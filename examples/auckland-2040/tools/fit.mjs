// Fit a small interpretable policy tree to simulated outcomes, not real commuters.
import { compare } from '../src/model.mjs';
import fs from 'node:fs';
const decide = ({ demand, event, shift, adaptive }) => {
  let scores = compare({ demand, event, shift, adaptive }).map((r) => r.onTime);
  let best = Math.max(...scores);
  return { x: [demand, event, shift, +adaptive], scores, best, y: scores.indexOf(best) };
};
const train = [],
  test = [];
for (const adaptive of [true, false])
  for (let event = 0; event <= 2; event++) {
    for (let demand = 8000; demand <= 22000; demand += 500)
      for (let shift = 0; shift <= 60; shift += 5) {
        const row = decide({ demand, event, shift, adaptive });
        train.push(row);
        if (demand < 22000 && shift < 60)
          test.push(decide({ demand: demand + 250, event, shift: shift + 2.5, adaptive }));
      }
  }
function tree(rows, depth = 0) {
  const counts = [0, 0, 0, 0];
  for (const r of rows) counts[r.y]++;
  const mode = counts.indexOf(Math.max(...counts));
  if (counts[mode] === rows.length || depth === 13) return mode;
  let split,
    loss = Infinity;
  for (let j = 0; j < 4; j++) {
    let sorted = rows.slice().sort((a, b) => a.x[j] - b.x[j]),
      left = [0, 0, 0, 0];
    for (let i = 1; i < sorted.length; i++) {
      left[sorted[i - 1].y]++;
      if (sorted[i].x[j] === sorted[i - 1].x[j]) continue;
      const score = -left.reduce(
        (s, n, k) => s + (n * n) / i + (counts[k] - n) ** 2 / (rows.length - i),
        0,
      );
      if (score < loss) {
        loss = score;
        split = [j, (sorted[i - 1].x[j] + sorted[i].x[j]) / 2];
      }
    }
  }
  if (!split) return mode;
  const [j, v] = split;
  return [
    j,
    v,
    tree(
      rows.filter((r) => r.x[j] < v),
      depth + 1,
    ),
    tree(
      rows.filter((r) => r.x[j] >= v),
      depth + 1,
    ),
  ];
}
const policy = tree(train);
function infer(x) {
  let t = policy;
  while (Array.isArray(t)) t = t[x[t[0]] < t[1] ? 2 : 3];
  return t;
}
const report = {
  training: train.length,
  heldOut: test.length,
  optimal: test.filter((r) => r.scores[infer(r.x)] === r.best).length,
  largestShortfall: Math.max(...test.map((r) => r.best - r.scores[infer(r.x)])),
};
console.log(
  report,
  [0, 1, 2].map((event) => infer([14000, event, 25, 1])),
);
fs.writeFileSync('src/policy.json', JSON.stringify({ report, policy }));
