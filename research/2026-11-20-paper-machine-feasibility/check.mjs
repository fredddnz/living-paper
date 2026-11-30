// Run from any directory. Optional arguments are local copies of the four example PDFs.
// Prints aggregate evidence to stdout. It does not change a work or call a model.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { listMachines, loadMachine } from '../../server/machine-route.mjs';
import { checkMachine, checkMachineQuotes, machinesFor, partSpecsFrom, runMachine } from '../../public/core/machine.js';
import { readPdf } from '../../tests/pdftext.mjs';

const catalog = await listMachines();
const { machine, drafts } = await loadMachine('forecast-battery');
const { specs, problems } = partSpecsFrom(machine, drafts);
assert.deepEqual(problems, []);
assert.equal(checkMachine(machine, specs).ok, true);
const baseline = runMachine(machine, specs);
const withoutForecast = runMachine(machine, specs, {}, { pulled: ['kapoor'] });
const restored = runMachine(machine, specs);
assert.equal(withoutForecast.answers.forecast.state, 'unknown');
assert.equal(withoutForecast.answers.pays.value, baseline.answers.pays.value);
assert.deepEqual(restored.steps, baseline.steps);

// Change only the printed unit of a percentage formula in memory.
const changed = structuredClone(machine);
const bridge = changed.steps.find(step => step.id === 'extra');
assert.equal(bridge.unit, '%');
bridge.unit = 'minutes';
const checked = checkMachine(changed, specs);
assert.equal(checked.ok, true);
assert.equal(checked.baseline.steps.extra.value, baseline.steps.extra.value);

const byHash = new Map(machine.parts.map(part => [part.sha256, part.key]));
const pdfs = new Map();
for (const filename of process.argv.slice(2)) {
  const pdf = await readPdf(filename);
  const key = byHash.get(pdf.sha256);
  if (key) pdfs.set(key, pdf);
}
let quoteCounts = null;
if (process.argv.length > 2) {
  assert.equal(pdfs.size, machine.parts.length, 'Supply all four PDFs from the prepared example');
  const page = (part, n) => pdfs.get(part)?.pages[n - 1] ?? null;
  const before = await checkMachineQuotes(machine, page);
  const after = await checkMachineQuotes(changed, page);
  assert.ok(before.total > 0 && before.found === before.total);
  assert.deepEqual(after, before);
  quoteCounts = { checked: before.total, originalFound: before.found, alteredFound: after.found };
}

const emptyAnswerCheck = checkMachine({ ...machine, answers: [] }, specs);
assert.ok(emptyAnswerCheck.errors.some(error => error.path === 'answers'));
const novel = Array.from({ length: 10 }, (_, i) =>
  createHash('sha256').update('unseen-study-' + i).digest('hex'));
const matches = [2, 5, 10].map(size => ({
  unseenFingerprints: size, curatedMatches: machinesFor(catalog, novel.slice(0, size)).length
}));
const selected = [machine.parts[0].sha256, machine.parts[1].sha256, novel[0]];
const partial = machinesFor(catalog, selected).find(match => match.machine.id === machine.id);
assert.equal(partial.here.length, 2);
const result = {
  preparedMachines: catalog.length, parts: machine.parts.length, runnableParts: Object.keys(specs).length,
  baselineConditionalProfitUpliftPercent: baseline.steps.extra.value,
  baselineConditionalCostRecoveryPercent: baseline.steps.share.value,
  afterForecastSourceRemoval: {
    forecastAnswer: withoutForecast.answers.forecast.state,
    costRecoveryPercent: withoutForecast.answers.pays.value,
    restorationReproducesEveryStep: true
  },
  corruptedDisplayUnit: { original: '%', altered: bridge.unit, structuralGateAccepted: checked.ok, quoteCounts },
  zeroNumericAnswersAccepted: emptyAnswerCheck.ok, catalogLookup: matches,
  twoKnownAndOneUnseen: {
    selected: selected.length, selectedPapersInTemplate: partial.here.length,
    papersInTemplate: partial.total, unselectedPapersInTemplate: partial.total - partial.here.length
  }
};
console.log(JSON.stringify(result, null, 2));
