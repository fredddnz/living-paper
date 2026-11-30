// 由界面动作生成各类封存记录：发行版本、运行、发现／质疑、复验。
// 显示名是自填的（selfDeclared），封存后随记录保存，之后改显示名不会改写历史署名。
import { sealRecord } from './pkg.js';
import { diffSpecs, finalizeSpec, conditionsText, fmtNum } from './model.js';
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

// 读者改了条件并发表发现时，子版本的规格：基线换成读者的条件与本次算得的结果，并带上读者新提的猜想。
export function branchSpec(parentSpec, { inputs = null, outputs = null, conjectures = [] }) {
  const draft = structuredClone(parentSpec);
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
    .map((p) => `把 ${p.label}（${p.name}）从 ${fmtNum(from?.[p.name])} 改为 ${fmtNum(to?.[p.name])}${p.unit ? ` ${p.unit}` : ''}`);
  return parts.length ? parts.join('，') : `沿用父版本的条件（${conditionsText(spec, to)}）`;
}
