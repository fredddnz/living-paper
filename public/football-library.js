// Browser actions for the WX0015 release -> reader finding -> fresh A replay -> locked B/C relay.
// Only public records pass into the existing shelf. A receipt or pending lock in this profile's
// workbench is never part of a .lpaper.json package. A byline is self-declared.
import * as store from './store.js';
import { checkRecord } from './core/pkg.js';
import { isOpenedClip } from './core/football.js';
import { scoreClip } from './core/wx0015-natural-gaps-v1.js';
import {
  DEFAULT_RULE, PROTOCOL, requireFootball as must, ruleOf, bindingOf, publicText, predictionKind, same, nonce, ref,
  publicResult, compareReplay, makeFootballVersion, makeRepeatLock, validateRepeatLock, distinctBinding,
  footballSideRecords, validateFootballGraph, isFootballRecord,
} from './core/football-records.js';

const browserRepo = { get: store.get, all: store.all, put: store.put, commit: store.commitSealed };
const receiptKey = v => PROTOCOL + ':local-replay:' + v.id;
const now = () => new Date().toISOString();
const lockView = l => ({ ...l, clip: l.binding.clip, selection: l.selection });

// Dependency injection is only for storage (e.g. two isolated local test profiles); callers cannot
// replace the scorer, invent a verified binding or submit a finished result in place of computation.
export function createFootballLibrary(repo = browserRepo) {
  async function load(versionId) {
    let v = await repo.get('versions', versionId);
    must(v && isFootballRecord(v), 'Open a registered football work first.');
    const history = [], ids = new Set();
    while (v) {
      must(!ids.has(v.id), 'Invalid version cycle.');
      ids.add(v.id); history.unshift(v);
      if (!v.body.parentId) break;
      v = await repo.get('versions', v.body.parentId);
      must(v, 'A sealed parent version is missing.');
    }
    const lists = await Promise.all(['runs','findings','verifications'].map(k => repo.all(k)));
    const others = lists.flat().filter(r => ids.has(r.body.versionId));
    for (const r of [...history, ...others]) must((await checkRecord(r)).ok, 'A local record no longer matches its content digest.');
    return { ...await validateFootballGraph(history, others), others };
  }

  function source(opened, expected) {
    must(isOpenedClip(opened), 'Please bind a verified local source file before computing.');
    const b = bindingOf(opened.binding);
    must(!expected || same(b, expected), 'The selected source binding differs from the signed clip, roles or frame mapping.');
    return b;
  }
  async function compute(opened, rule, frame, autoSample = false) {
    const allRule = { minGap: 1, maxGap: Math.max(1, opened.binding.mapping.length), maxStep: null, quantifier: rule.quantifier };
    const population = scoreClip(opened.data, allRule);
    const scored = same(rule, allRule) ? population : scoreClip(opened.data, rule);
    return publicResult(scored, population, rule, frame, { autoSample });
  }
  async function save(ctx, version, extras = [], consume = null) {
    const side = await footballSideRecords(version);
    await validateFootballGraph([...(ctx?.history ?? []), version], [...(ctx?.others ?? []), ...side]);
    await repo.commit([version, ...side], typeof extras === 'function' ? extras(side) : extras, consume);
    return { version, run: side.find(r => r.type === 'run') ?? null, finding: side.find(r => r.type === 'finding') ?? null,
      verification: side.find(r => r.type === 'verification') ?? null, status: version.body.football.status ?? null };
  }
  async function activeReplay(ctx, actingName = null) {
    if (!['replay','repeat'].includes(ctx.version.body.football.stage) || !ctx.replayVersion || ctx.replayVerification?.body.status !== 'consistent') return false;
    const receipt = await repo.get('workbench', receiptKey(ctx.replayVersion));
    return !!receipt && receipt.kind === 'wx0015-local-replay' && same(receipt.version, ref(ctx.replayVersion)) &&
      same(receipt.verification, ref(ctx.replayVerification)) && receipt.name === ctx.replayVerification.body.verifier.name &&
      (!actingName || actingName === receipt.name);
  }
  async function getFootballState(versionId) {
    const ctx = await load(versionId);
    const { version, finding, findingVersion, history, run, verification } = ctx;
    const s = version.body.spec, f = version.body.football, lock = f.stage === 'repeat' ? f.lock : null;
    const name = (await repo.get('settings', 'identity'))?.name;
    const mayRepeat = await activeReplay(ctx, name);
    const pending = mayRepeat ? (await repo.all('workbench')).filter(w => w.kind === 'wx0015-repeat-intent' && w.pending && w.lock.parent.id === version.id) : [];
    return {
      version, stage: f.stage, history, rule: s.rule, binding: lock?.binding ?? s.binding, sourceBinding: s.binding,
      finding, run, verification, result: f.result ?? null, recorded: findingVersion?.body.football.result ?? null,
      status: f.status ?? null, mayRepeat, locks: pending.map(w => lockView(w.lock)), lock,
      selection: lock?.selection ?? null, lockedAt: lock?.lockedAt ?? null, scope: finding?.body.scope ?? '',
      conjecture: finding?.body.conjecture ?? '', choice: finding?.body.choice ?? null,
    };
  }
  async function publishWork({ opened, name, rule = DEFAULT_RULE, title, question }) {
    const binding = source(opened);
    const version = await makeFootballVersion({ binding, rule: ruleOf(rule), title, question, name, at: now(), football: { stage: 'work' } });
    await save(null, version);
    return version;
  }
  async function publishFinding({ versionId, opened, name, rule, frame = null, scope, conjecture, choice }) {
    const ctx = await load(versionId), parent = ctx.version;
    must(parent.body.football.stage === 'work', 'Publish a new reader finding from an author release.');
    const binding = source(opened, parent.body.spec.binding), challenge = ruleOf(rule ?? parent.body.spec.rule);
    must(frame === null || (Number.isSafeInteger(frame) && frame > 0 && frame <= binding.mapping.length), 'Select a valid 1-based example frame.');
    const result = await compute(opened, challenge, frame, frame === null);
    must(frame === null || result.sample, 'The selected example is not a source-eligible natural gap frame.');
    const fallback = result.sample ? 'Observed frame ' + result.sample.frame + ' on ' + binding.clip + '; the condition was searched across this clip only.' :
      'Searched the complete signed condition on ' + binding.clip + '; there was insufficient eligible evidence.';
    const football = { stage: 'finding', result, scope: publicText(scope?.trim() || fallback, 600, 'scope'),
      conjecture: publicText(conjecture ?? '', 600, 'conjecture', true), choice: predictionKind(choice) };
    return save(ctx, await makeFootballVersion({ parent, name, rule: challenge, at: now(), football }));
  }
  async function replayA({ versionId, opened, name }) {
    const ctx = await load(versionId), parent = ctx.version;
    must(ctx.finding, 'Open a signed reader finding before independently replaying A.');
    source(opened, ctx.findingVersion.body.spec.binding);
    const expected = ctx.findingVersion.body.football.result;
    const result = await compute(opened, ctx.findingVersion.body.spec.rule, expected.sample?.frame ?? null);
    const status = compareReplay(expected, result);
    const football = { stage: 'replay', status, targetFinding: ref(ctx.finding), nonce: nonce(), result };
    const version = await makeFootballVersion({ parent, name, at: now(), football });
    return save(ctx, version, side => status === 'consistent' ? [{
      id: receiptKey(version), kind: 'wx0015-local-replay', version: ref(version), verification: ref(side.find(r => r.type === 'verification')),
      name: version.body.publisher.name,
    }] : []);
  }
  async function lockRepeat({ versionId, opened, name, selection, rule }) {
    const ctx = await load(versionId), parent = ctx.version, by = publicText(name, 100, 'display name');
    must(await activeReplay(ctx, by), 'This verifier must first complete a successful local replay of the original signed finding; imported replay marks cannot unlock a retest.');
    const binding = source(opened);
    distinctBinding(binding, ctx.history);
    must(rule === undefined || same(rule, parent.body.spec.rule), 'The retest rule must exactly match the signed challenge.');
    const intents = await repo.all('workbench');
    const prior = intents.find(w => w.kind === 'wx0015-repeat-intent' && w.pending && w.lock.parent.id === parent.id &&
      w.lock.lockedBy.name === by && w.lock.selection === selection && same(w.lock.binding, binding));
    if (prior) return lockView(prior.lock); // Keep an actual preregistration, even if another branch subsequently exposed B.
    if (selection === 'preselected') {
      const published = await repo.all('versions');
      const seen = published.some(v => {
        const act = v.body.football;
        if (v.body.spec?.protocol !== PROTOCOL || !act?.result) return false;
        const scored = act.stage === 'repeat' ? act.lock.binding : v.body.spec.binding;
        return scored.clip.toLowerCase() === binding.clip.toLowerCase() || scored.roles.media === binding.roles.media;
      });
      must(!seen, 'This profile already holds a signed score for that target. Choose selection after inspection (post-hoc).');
    }
    // This is deliberately the only pre-reveal operation for B: no scoreClip call occurs here.
    const lock = await makeRepeatLock({ version: parent, finding: ctx.finding, replayVerification: ctx.replayVerification,
      binding, rule: parent.body.spec.rule, selection, name: by, at: now() });
    await repo.put('workbench', { id: lock.id, kind: 'wx0015-repeat-intent', lock, pending: true });
    return lockView(lock);
  }
  async function publishRepeat({ lockId, opened, name }) {
    const row = await repo.get('workbench', lockId);
    must(row?.kind === 'wx0015-repeat-intent' && row.pending && row.lock.id === lockId, 'A pending local repeat lock is required; this lock is missing or already used.');
    const lock = row.lock, by = publicText(name, 100, 'display name');
    const ctx = await load(lock.parent.id), parent = ctx.version;
    must(await activeReplay(ctx, by), 'A successful local replay by this verifier is required before scoring the locked clip.');
    await validateRepeatLock(lock, { parent, finding: ctx.finding, replayVerification: ctx.replayVerification, history: ctx.history, name: by });
    source(opened, lock.binding);
    const result = await compute(opened, lock.rule, null, true);
    const football = { stage: 'repeat', status: result.outcome, targetFinding: ref(ctx.finding), lock, result };
    const version = await makeFootballVersion({ parent, name: by, at: now(), football });
    return save(ctx, version, [{ ...row, pending: false, consumedBy: ref(version) }], lock.id);
  }
  // Independently checking someone's published B is not a new transfer or an A replay. It
  // neither writes records nor creates a local permission to preregister another source.
  async function checkPublishedRetest({ versionId, opened }) {
    const { version } = await load(versionId), f = version.body.football;
    must(f.stage === 'repeat', 'Open a published cross-clip retest to check its signed result.');
    source(opened, f.lock.binding);
    const result = await compute(opened, f.lock.rule, f.result.sample?.frame ?? null);
    return { status: compareReplay(f.result, result), result };
  }
  return { publishWork, publishFinding, replayA, lockRepeat, publishRepeat, getFootballState, checkPublishedRetest };
}

export const { publishWork, publishFinding, replayA, lockRepeat, publishRepeat, getFootballState, checkPublishedRetest } = createFootballLibrary();
