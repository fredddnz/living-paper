import { read } from './read.mjs';
import fs from 'node:fs';
const S = (40075016.69 / 16384) * Math.cos((36.83 * Math.PI) / 180);
const water = [],
  ways = [],
  blocks = [],
  seen = new Set();
let seed = 38;
function rand() {
  return (seed = (seed * 16807) % 2147483647) / 2147483647;
}
function area(p) {
  let v = 0;
  for (let i = 0; i < p.length - 2; i += 2) v += p[i] * p[i + 3] - p[i + 1] * p[i + 2];
  return v / 2;
}
for (let x = 16143; x <= 16146; x++)
  for (let y = 9996; y <= 9999; y++) {
    const L = read(x, y);
    for (const name of ['water', 'transportation', 'building']) {
      const layer = L[name];
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i),
          pr = f.properties,
          k = pr.class;
        if (
          name === 'transportation' &&
          (f.type !== 2 ||
            !['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'].includes(k) ||
            pr.brunnel === 'tunnel')
        )
          continue;
        for (let line of f.loadGeometry()) {
          let p = line.flatMap((t) => [
            Math.round(S * (x - 16145 + t.x / f.extent)),
            Math.round(S * (y - 9997 + t.y / f.extent)),
          ]);
          if (name === 'water') {
            if (Math.abs(area(p)) > 25) water.push([x - 16145, y - 9997, p]);
            continue;
          }
          if (name === 'transportation') {
            ways.push([
              ['minor', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'].indexOf(k),
              pr.brunnel === 'bridge' ? 1 : 0,
              p,
            ]);
            continue;
          }
          let a = area(p);
          if (a < 68 || p.length < 8) continue;
          let xx = p.filter((_, k) => !(k % 2)),
            zz = p.filter((_, k) => k % 2),
            cx = (Math.max(...xx) + Math.min(...xx)) / 2,
            cz = (Math.max(...zz) + Math.min(...zz)) / 2;
          let hash = [cx, cz, a].join();
          if (seen.has(hash)) continue;
          seen.add(hash);
          let h = pr.render_height || 6;
          if (h > 300) console.log('tower', cx, cz);
          const d = Math.hypot(cx - 1250, cz - 2300);
          if (h > 240 || (d > 1700 && h < 20 && a < 220) || (d > 3100 && h < 16 && a < 390)) continue;
          if (h <= 6) h = Math.round(h + rand() * (d < 780 ? 21 : 6));
          blocks.push([h, Math.round(cx), Math.round(cz), p.slice(0, -2)]);
        }
      }
    }
  }
console.log(S, blocks.length, water.length, ways.length);
fs.writeFileSync('src/harbour.json', JSON.stringify({ S, water, ways, blocks }));
