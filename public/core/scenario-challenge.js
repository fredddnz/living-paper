import { baselineInputs, conditionsText, execute, finalizeSpec, isRunnerSupported, judgeAll, outputsText } from './model.js';
import { checkRecord, RECORD_VERSION } from './pkg.js';
import { branchSpec, makeChildVersion, makeFinding, makeRun } from './records.js';

function requiredText(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Enter a ${field}.`);
  return value.trim();
}

function checkedSpec({ spec, errors }, label) {
  if (errors.length) throw new Error(`Invalid ${label} at ${errors[0].path}. ${errors[0].message}`);
  return spec;
}

async function readParentSpec(parent) {
  if (parent?.type !== 'version') throw new Error('A sealed parent version is required.');
  const integrity = await checkRecord(parent);
  if (!integrity.ok) throw new Error(`Parent integrity check failed. ${integrity.reason}.`);
  const { formatVersion, workId, generation, parentId, publisher, spec } = parent.body;
  if (formatVersion !== RECORD_VERSION) throw new Error('Unsupported parent record format.');
  if (typeof workId !== 'string' || !workId.trim()) throw new Error('The parent needs a work ID.');
  if (!Number.isSafeInteger(generation) || generation < 1 || generation === Number.MAX_SAFE_INTEGER) {
    throw new Error('The parent has an invalid generation.');
  }
  const validLink = generation === 1
    ? parentId === null
    : typeof parentId === 'string' && /^lpv-[0-9a-f]{16}$/.test(parentId) && parentId !== parent.id;
  if (!validLink) throw new Error('The parent has an invalid ancestor ID for its generation.');
  requiredText(publisher?.name, 'parent publisher name');
  if (!isRunnerSupported(spec?.runner)) throw new Error('The parent must declare a supported lp-expr runner.');
  return checkedSpec(finalizeSpec(spec), 'parent spec');
}

function chosenInputs(spec, inputs) {
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) throw new Error('Provide the scenario inputs by parameter name.');
  const names = new Set(spec.parameters.map(p => p.name));
  for (const name of Object.keys(inputs)) {
    if (!names.has(name)) throw new Error(`Unknown scenario input "${name}".`);
  }
  // Only supplied values go to execute(), which checks each required number and its domain.
  return Object.assign(Object.create(null), inputs);
}

export async function createScenarioChallenge({ parent, spec, inputs, name, statement, claimId: target, now = new Date().toISOString() }) {
  const byline = requiredText(name, 'display name');
  const message = requiredText(statement, 'statement');
  const locked = structuredClone(parent);
  const scenario = checkedSpec(finalizeSpec(spec), 'scenario spec');
  const chosen = chosenInputs(scenario, inputs);
  const parentSpec = await readParentSpec(locked);

  const result = execute(scenario, chosen);
  if (result.status !== 'ok') {
    throw new Error(result.domainErrors[0]?.message ?? result.error?.message ?? 'The scenario calculation failed.');
  }
  for (const output of scenario.outputs) {
    if (!Number.isFinite(result.outputs[output.name])) throw new Error(`The calculation did not produce output "${output.name}".`);
  }
  const childSpec = checkedSpec(branchSpec(scenario, result), 'scenario spec');
  const claimId = target ?? (childSpec.claims.length === 1 ? childSpec.claims[0].id : null);
  if (claimId !== null && !childSpec.claims.some(c => c.id === claimId)) throw new Error(`Unknown claim "${claimId}".`);
  // The new formulas belong to the child. Both evidence records reference its sealed ID,
  // so embedding the finding's own ID in the child would create a content-digest cycle.
  const version = await makeChildVersion({
    parent: locked, spec: childSpec, role: 'challenger', name: byline, now,
    contribution: message, changeNote: message,
    branch: {
      type: 'observation', statement: message, claimId, findingId: null,
      fromInputs: baselineInputs(parentSpec), toInputs: { ...result.inputs },
    },
  });
  const run = await makeRun({ versionId: version.id, result, name: byline, purpose: 'baseline', now });
  const judgments = judgeAll(childSpec, result).map(({ claim, verdict }) => ({
    claimId: claim.id, claimText: claim.text, quantifier: claim.quantifier,
    code: verdict.code, label: verdict.label, text: verdict.text,
  }));
  const finding = await makeFinding({
    versionId: version.id, runId: run.id, claimId, type: 'observation', statement: message,
    inputs: { ...result.inputs }, name: byline, now, judgments,
    observation: `At ${conditionsText(childSpec, result.inputs)}, observed ${outputsText(childSpec, result.outputs, Object.keys(result.outputs))}.`,
  });
  return { version, run, finding };
}
