import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const verify = fileURLToPath(new URL('../verify.mjs', import.meta.url));
const simulated = JSON.parse(execFileSync(process.execPath, [verify], { encoding: 'utf8' }));
const displayed = JSON.parse(readFileSync(new URL('./src/results.json', import.meta.url)));
assert.deepEqual(displayed, simulated, 'The film no longer matches the traffic model');
const [heavy, light, tie] = displayed;
assert.equal(heavy.cars, light.cars * 2);
assert.equal(tie.cars, (heavy.cars + light.cars) / 2);
assert.equal(tie.closed, tie.open);
assert.deepEqual(
  displayed.map((r) => r.choice),
  ['CLOSE', 'OPEN', 'TIE'],
);
console.log('Verified both policies over 40 volumes and all three displayed cases.');
