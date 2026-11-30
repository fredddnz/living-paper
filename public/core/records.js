// Builds the sealed records that user actions produce: releases, runs, findings and verifications.
// A display name is self-declared. It is stored with the record when sealed, so changing the display
// name later never rewrites an earlier byline.
import { sealRecord } from './pkg.js';
import { diffSpecs, finalizeSpec, conditionsText, fmtNum, baselineInputs, inputsEqual } from './model.js';
import { numberText } from './expr.js';

export const selfName = (name) => ({ name: String(name ?? '').trim(), selfDeclared: true });

export function newWorkId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  return `work-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export async function makeRootVersion({ spec, name, contribution, now, workId = newWorkId() }) {
  return sealRecord('version', {
    workId, parentId: null, generation: 1, publishedAt: now, publisher: selfName(name),
    role: 'author', contribution: contribution ?? '', change: null, branch: null, spec,
  });
}

export async function makeChildVersion({ parent, spec, name, role, contribution, changeNote = '', branch = null, now }) {
  return sealRecord('version', {
    workId: parent.body.workId, parentId: parent.id, generation: parent.body.generation + 1,
    publishedAt: now, publisher: selfName(name), role, contribution: contribution ?? '',
    change: { note: changeNote, items: diffSpecs(parent.body.spec, spec) },
    branch, spec,
  });
}

export async function makeRun({ versionId, result, name, purpose, now }) {
  return sealRecord('run', {
    versionId, purpose, inputs: result.inputs, status: result.status, outputs: result.outputs,
    units: result.units, evidenceType: result.evidenceType, runner: result.runner,
    trace: result.trace ?? [], domainErrors: result.domainErrors ?? [], error: result.error ?? null,
    executedBy: selfName(name), executedAt: now,
  });
}

export async function makeFinding({ versionId, claimId, type, statement, inputs, runId, observation, judgments, explanation, enumeration, supports, name, now }) {
  return sealRecord('finding', {
    versionId, claimId: claimId ?? null, type, statement,
    inputs: inputs ?? null, runId: runId ?? null,
    observation: observation ?? '', judgments: judgments ?? [],
    explanation: explanation ? { text: explanation, status: 'author-conjecture' } : null,
    enumeration: enumeration ?? null,
    supports: supports ?? null,
    author: selfName(name), createdAt: now,
  });
}

// Older branches link to a finding on the parent. A scenario challenge seals the child first,
// then attaches its observation and run to that exact child.
export function findingForBranch(version, findings) {
  const { branch, role, publisher, publishedAt } = version.body;
  if (!branch) return null;
  if (branch.findingId) return findings.find(f => f.id === branch.findingId) ?? null;
  if (role !== 'challenger') return null;
  return findings.find(({ body: f }) => f.versionId === version.id && f.type === branch.type &&
    f.claimId === branch.claimId && f.statement === branch.statement && f.author.name === publisher.name &&
    f.createdAt === publishedAt) ?? null;
}

export async function makeVerification({ report, name, now, environment, localRunIds = {} }) {
  return sealRecord('verification', {
    versionId: report.versionId,
    status: report.status,
    message: report.message ?? '',
    integrity: report.integrity,
    toleranceAbs: report.toleranceAbs ?? null,
    runner: report.runner ?? null,
    items: report.items.map((it) => ({
      target: it.target, inputs: it.inputs, status: it.status, message: it.message,
      recordedStatus: it.recordedStatus, recorded: it.recorded, recomputed: it.recomputed,
      comparisons: it.comparisons, localRunId: localRunIds[it.target.id] ?? null,
    })),
    verifier: selfName(name), verifiedAt: now, environment: environment ?? '',
  });
}

// The spec of the child version when a reader changes the conditions and publishes a finding:
// the baseline becomes the reader's conditions with the results computed just now, plus any new conjectures.
export function branchSpec(parentSpec, { inputs = null, outputs = null, conjectures = [] }) {
  const draft = structuredClone(parentSpec);
  if (inputs && draft.tour?.scenes?.length && !inputsEqual(parentSpec, inputs, baselineInputs(parentSpec))) {
    draft.tour.initialInputs ??= baselineInputs(parentSpec);
  }
  if (inputs) for (const p of draft.parameters) p.baseline = inputs[p.name];
  if (outputs) {
    draft.baseline.expected = { ...outputs };
    draft.baseline.expectedText = Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, numberText(v)]));
  }
  draft.claims.push(...structuredClone(conjectures));
  return finalizeSpec(draft);
}

export function changedInputsText(spec, from, to) {
  const parts = spec.parameters
    .filter((p) => from?.[p.name] !== to?.[p.name])
    .map((p) => `${p.label} (${p.name}) from ${fmtNum(from?.[p.name])} to ${fmtNum(to?.[p.name])}${p.unit ? ` ${p.unit}` : ''}`);
  return parts.length ? `Changed ${parts.join(' and ')}` : `Kept the parent's conditions (${conditionsText(spec, to)})`;
}
