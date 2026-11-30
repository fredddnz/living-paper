import test from 'node:test';
import assert from 'node:assert/strict';
import { sealRecord, buildPackage, readPackage, verifyVersion } from '../public/core/pkg.js';
import { digestOf } from '../public/core/canonical.js';
import { fixtureFile, sourceRows } from './football-fixture.mjs';
import { footballSideRecords } from '../public/core/football-records.js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const rule = { minGap: 1, maxGap: 3, maxStep: null, quantifier: 'exists' };
const storeName = { version: 'versions', run: 'runs', finding: 'findings', verification: 'verifications' };
function profile() {
  const buckets = new Map();
  const bucket = (type) => {
    if (!buckets.has(type)) buckets.set(type, new Map());
    return buckets.get(type);
  };
  return {
    get: async (type, id) => structuredClone(bucket(type).get(id)),
    all: async (type) => structuredClone([...bucket(type).values()]),
    put: async (type, value) => bucket(type).set(value.id, structuredClone(value)),
    async commit(records, flags, consume) {
      if (consume && !bucket('workbench').get(consume)?.pending) throw new Error('Lock has already been used');
      for (const r of records) bucket(storeName[r.type]).set(r.id, structuredClone({ ...r, local: { origin: 'local' } }));
      for (const f of flags) bucket('workbench').set(f.id, structuredClone(f));
    },
    async receive(pkg) {
      const report = await readPackage(JSON.stringify(pkg));
      assert.equal(report.ok, true, report.problems.join('; '));
      for (const r of report.records) {
        if (!bucket(storeName[r.type]).has(r.id)) bucket(storeName[r.type]).set(r.id, structuredClone({ ...r, local: { origin: 'imported' } }));
      }
    },
    async send(head) {
      return buildPackage({ headId: head.id, versions: await this.all('versions'), runs: await this.all('runs'),
        findings: await this.all('findings'), verifications: await this.all('verifications'),
        exportedAt: new Date().toISOString(), exportedBy: 'Fixture exporter' });
    },
  };
}
async function begin() {
  const { createFootballLibrary } = await import('../public/football-library.js');
  const { openClip } = await import('../public/core/football.js');
  const repo = profile(), lib = createFootballLibrary(repo);
  const a = await openClip(fixtureFile());
  const v1 = await lib.publishWork({ opened: a, name: 'Fixture author', rule });
  const branch = await lib.publishFinding({ versionId: v1.id, opened: a, name: 'Fixture reader', rule,
    frame: 2, scope: 'This frame only', conjecture: 'Look for another line-winning gap.' });
  const bRows = sourceRows(); bRows[1].full = [0, 0];
  const b = await openClip(fixtureFile(bRows, { clip: 'TEST-002', whiteMedia: true }));
  return { repo, lib, v1, branch, a, b, openClip, createFootballLibrary };
}

test('an empirical release missing every bound asset is rejected even when all its hashes match', async () => {
  const version = await sealRecord('version', {
    workId: 'work-fictional', parentId: null, generation: 1,
    publisher: { name: 'Fictional author', selfDeclared: true },
    spec: { title: 'Fictional unbound work', protocol: 'wx0015-natural-gaps-v1',
      runner: { language: 'wx0015-natural-gaps', version: 1 } },
  });
  const pkg = await buildPackage({ headId: version.id, versions: [version], exportedBy: 'Fixture author', exportedAt: '2026-11-17T01:00:00.000Z' });
  const report = await readPackage(JSON.stringify(pkg));
  assert.equal(report.ok, false, 'unknown-runner fallback must not accept a masquerading empirical work');
});

test('a recipient must independently bind A and replay the signed sample, then lock a distinct clip before computing B', async () => {
  const { repo, v1, branch, a, b, openClip, createFootballLibrary } = await begin();
  const portable = await repo.send(branch.version);
  assert.ok(!JSON.stringify(portable).includes('center"'));
  assert.ok(!JSON.stringify(portable).includes('left_raw'));
  assert.ok(!(await verifyVersion(v1)).items.length, 'generic math verification must never manufacture an empirical replay');
  const other = profile(); await other.receive(portable);
  const verify = createFootballLibrary(other);
  await assert.rejects(verify.lockRepeat({ versionId: branch.version.id, opened: b, name: 'Verifier', selection: 'preselected' }), /local.*replay|replay.*first/i);
  await assert.rejects(verify.replayA({ versionId: branch.version.id, opened: { ...a }, name: 'Verifier' }), /local|bind|source/i);
  await assert.rejects(verify.replayA({ versionId: branch.version.id, opened: b, name: 'Verifier' }), /binding|signed|different/i);
  const replay = await verify.replayA({ versionId: branch.version.id, opened: a, name: 'Verifier' });
  assert.equal(replay.status, 'consistent');
  assert.equal(replay.version.body.parentId, branch.version.id);
  const replayed = await verify.getFootballState(replay.version.id);
  assert.deepEqual(replayed.result, replayed.recorded);
  assert.equal(replayed.result.sample.frame, 2);
  assert.equal(replayed.result.summary.linear_hits, 1);
  assert.equal(replayed.mayRepeat, true);
  await assert.rejects(verify.lockRepeat({ versionId: replay.version.id, opened: a, name: 'Verifier', selection: 'preselected' }), /different|distinct|already/i);
  const rechristened = await openClip(fixtureFile(sourceRows(), { clip: 'DIFFERENT-ID' }));
  await assert.rejects(verify.lockRepeat({ versionId: replay.version.id, opened: rechristened, name: 'Verifier', selection: 'preselected' }), /media|different|distinct|already/i);
  await assert.rejects(verify.lockRepeat({ versionId: replay.version.id, opened: b, name: 'Someone else', selection: 'preselected' }), /byline|verifier|replay/i);
  await assert.rejects(verify.publishRepeat({ lockId: 'unregistered', opened: b, name: 'Verifier' }), /lock/i);
  const lock = await verify.lockRepeat({ versionId: replay.version.id, opened: b, name: 'Verifier', selection: 'preselected' });
  assert.equal((await verify.getFootballState(replay.version.id)).locks[0].id, lock.id);
  const otherReplay = await verify.replayA({ versionId: branch.version.id, opened: a, name: 'Verifier' });
  const beforeReveal = await verify.lockRepeat({ versionId: otherReplay.version.id, opened: b, name: 'Verifier', selection: 'preselected' });
  await assert.rejects(verify.publishRepeat({ lockId: lock.id, opened: a, name: 'Verifier' }), /lock|binding/i);
  const repeat = await verify.publishRepeat({ lockId: lock.id, opened: b, name: 'Verifier' });
  assert.equal(repeat.status, 'not-reproduced');
  assert.equal(repeat.version.body.parentId, replay.version.id);
  await assert.rejects(verify.publishRepeat({ lockId: lock.id, opened: b, name: 'Verifier' }), /lock/i);
  await assert.rejects(verify.lockRepeat({ versionId: replay.version.id, opened: b, name: 'Verifier', selection: 'preselected' }), /already|after inspection|post-hoc/i);
  assert.ok((await verify.lockRepeat({ versionId: replay.version.id, opened: b, name: 'Verifier', selection: 'post-hoc' })).id);
  const resumed = await verify.lockRepeat({ versionId: otherReplay.version.id, opened: b, name: 'Verifier', selection: 'preselected' });
  assert.equal(resumed.id, beforeReveal.id);
  assert.equal((await verify.publishRepeat({ lockId: resumed.id, opened: b, name: 'Verifier' })).status, 'not-reproduced');
  const third = profile(); await third.receive(await other.send(repeat.version));
  const thirdLib = createFootballLibrary(third);
  assert.equal((await thirdLib.getFootballState(repeat.version.id)).mayRepeat, false);
  const checkedB = await thirdLib.checkPublishedRetest({ versionId: repeat.version.id, opened: b });
  assert.equal(checkedB.status, 'consistent');
  assert.equal(checkedB.result.outcome, 'not-reproduced', 'replaying a negative B result is distinct from a negative A consistency check');
  await assert.rejects(thirdLib.checkPublishedRetest({ versionId: repeat.version.id, opened: a }), /binding|signed|different/i);
  await assert.rejects(thirdLib.checkPublishedRetest({ versionId: replay.version.id, opened: a }), /retest|repeat/i);
  assert.equal((await third.all('versions')).length, 4, 'checking a received retest must not create a generation');
  assert.equal((await third.all('workbench')).length, 0, 'checking B must not unlock a retest');
  await assert.rejects(thirdLib.lockRepeat({ versionId: repeat.version.id, opened: b, name: 'Verifier', selection: 'preselected' }), /local.*replay|replay.*first/i);
  const thirdA = await thirdLib.replayA({ versionId: repeat.version.id, opened: a, name: 'New verifier' });
  assert.equal(thirdA.version.body.parentId, repeat.version.id);
  assert.equal((await thirdLib.getFootballState(thirdA.version.id)).mayRepeat, true);
  const c = await openClip(fixtureFile(sourceRows([[0, 0], null, [0, 0], [0, 0]]), { clip: 'SNGS-118', split: 'external46' }));
  await assert.rejects(thirdLib.lockRepeat({ versionId: thirdA.version.id, opened: c, name: 'New verifier', selection: 'preselected' }), /post-hoc|after inspection/i);
  const cLock = await thirdLib.lockRepeat({ versionId: thirdA.version.id, opened: c, name: 'New verifier', selection: 'post-hoc' });
  const cRun = await thirdLib.publishRepeat({ lockId: cLock.id, opened: c, name: 'New verifier' });
  assert.equal(cRun.status, 'reproduced');
  const verified = await readPackage(JSON.stringify(await third.send(cRun.version)));
  assert.equal(verified.ok, true); assert.deepEqual(verified.counts, { versions: 6, runs: 5, findings: 1, verifications: 4 });
});

test('a filtered population of zero is a signed insufficient-evidence result, never a failed or successful replay', async () => {
  const { lib, repo, a, b, openClip, v1, branch } = await begin();
  const noGaps = await openClip(fixtureFile(sourceRows([[0, 0], [0, 0], [0, 0], [0, 0]]), { clip: 'EMPTY-004', whiteMedia: true }));
  const emptyVersion = await lib.publishWork({ opened: noGaps, name: 'Fixture author', rule });
  const empty = await lib.publishFinding({ versionId: emptyVersion.id, opened: noGaps, name: 'Reader', rule, frame: null });
  const emptyA = await lib.replayA({ versionId: empty.version.id, opened: noGaps, name: 'Verifier' });
  assert.equal(emptyA.status, 'insufficient-evidence');
  assert.equal((await lib.getFootballState(emptyA.version.id)).mayRepeat, false);
  const narrower = { ...rule, minGap: 2 };
  const none = await lib.publishFinding({ versionId: v1.id, opened: a, name: 'Reader', rule: narrower, frame: 2 });
  const state = await lib.getFootballState(none.version.id);
  assert.equal(state.result.population.gaps, 1); assert.equal(state.result.summary.gaps, 0);
  assert.equal(state.result.sample.inCondition, false);
  assert.equal((await lib.replayA({ versionId: none.version.id, opened: a, name: 'Verifier' })).status, 'insufficient-evidence');
  const replay = await lib.replayA({ versionId: branch.version.id, opened: a, name: 'Verifier' });
  const lock = await lib.lockRepeat({ versionId: replay.version.id, opened: noGaps, name: 'Verifier', selection: 'post-hoc' });
  const repeat = await lib.publishRepeat({ lockId: lock.id, opened: noGaps, name: 'Verifier' });
  assert.equal(repeat.status, 'insufficient-evidence');
  assert.equal((await readPackage(JSON.stringify(await repo.send(repeat.version)))).ok, true);
});

async function revisedVersion(original, change) {
  const body = structuredClone(original.body); change(body);
  return sealRecord('version', body);
}
async function coherentHead(rawPkg, oldHead, newHead) {
  const records = rawPkg.records.filter(r => r.id !== oldHead.id && r.body.versionId !== oldHead.id);
  records.push(newHead, ...await footballSideRecords(newHead));
  return withManifest({ ...rawPkg, head: newHead.id, records });
}
async function withManifest(pkg) {
  const manifest = pkg.records.map(r => ({ type: r.type, id: r.id, digest: r.digest }));
  return { ...pkg, manifestDigest: await digestOf({ head: pkg.head, manifest }) };
}

test('signed paper populations are distinct from the new comparison and bind the actual scoring code bytes', async () => {
  const { v1 } = await begin();
  const science = v1.body.spec.science;
  assert.deepEqual(science.paperPopulations, {
    development: { clips: 10, sourceFramesPerClip: 750, annotated: 7236, rawHits: 3760, fullHits: 5692 },
    external46: { clips: 46, sourceFramesPerClip: 750, annotated: 31623, rawHits: 17429, fullHits: 19931 },
  });
  const source = await readFile(new URL('../' + science.scoringProgram.split('#')[0], import.meta.url));
  assert.equal(createHash('sha256').update(source).digest('hex'), science.scoringProgramSha256);
});

test('a self-consistent but factually wrong A claim is retained as mismatch when actual counts, distances or selected coordinates disagree', async () => {
  const { repo, lib, openClip, createFootballLibrary } = await begin();
  const a = await openClip(fixtureFile(sourceRows([[0, 0], null, [0, 0], null, [0, 0]]), { clip: 'FAKE-GAPS' }));
  const work = await lib.publishWork({ opened: a, name: 'Fixture author' });
  const branch = await lib.publishFinding({ versionId: work.id, opened: a, name: 'Fixture reader', rule, frame: 2 });
  const good = await repo.send(branch.version);
  for (const mutation of [
    r => { r.sample.full_error_px += 1; },
    r => { r.sample.outputDigest = 'sha256-' + 'aa'.repeat(32); },
    r => { Object.assign(r.summary, { both: 1, linear_only: 1, full_hits: 1, tied_gaps: 1, linear_win_gaps: 1 }); },
  ]) {
    const wrong = await revisedVersion(branch.version, b => mutation(b.football.result));
    const other = profile(); await other.receive(await coherentHead(good, branch.version, wrong));
    const check = createFootballLibrary(other);
    const verification = await check.replayA({ versionId: wrong.id, opened: a, name: 'Independent verifier' });
    assert.equal(verification.status, 'mismatch');
    const state = await check.getFootballState(verification.version.id);
    assert.equal(state.mayRepeat, false); assert.notDeepEqual(state.recorded, state.result);
    assert.equal(state.result.summary.linear_only, 2);
    assert.equal((await readPackage(JSON.stringify(await other.send(verification.version)))).ok, true);
  }
});

test('manifest resealing cannot swap heads, parents, runs, scientific specs, locks or mathematical records into an empirical package', async () => {
  const { repo, lib, a, b, v1, branch } = await begin();
  const replay = await lib.replayA({ versionId: branch.version.id, opened: a, name: 'Verifier' });
  const before = await repo.send(replay.version);
  const rejects = async pkg => {
    const report = await readPackage(JSON.stringify(await withManifest(pkg)));
    assert.equal(report.ok, false, 'incorrect package was accepted');
  };
  await rejects({ ...before, head: v1.id });
  await rejects({ ...before, records: [...before.records, before.records.at(-1)] });
  await rejects({ ...before, records: before.records.filter(r => r.id !== branch.run.id) });
  const swap = await sealRecord('run', { ...branch.run.body, versionId: replay.version.id, versionDigest: replay.version.digest });
  await rejects({ ...before, records: before.records.map(r => r.id === replay.run.id ? swap : r) });
  const math = await sealRecord('run', { versionId: replay.version.id, runner: { language: 'lp-expr', version: 1 }, outputs: { pretend: 4 } });
  await rejects({ ...before, records: before.records.map(r => r.id === replay.run.id ? math : r) });
  for (const change of [
    b => { b.parentDigest = v1.digest; }, b => { b.spec.rule.maxGap = 2; }, b => { b.spec.science.unit = 'display pixels'; },
    b => { b.spec.binding.roles.raw = 'a'.repeat(64); },
    b => { b.football.status = 'mismatch'; b.contribution = b.branch.statement = 'Independent replay of the original finding: mismatch.'; },
    b => { b.football.result.sample.coordinates = [11, 12]; },
  ]) {
    const fake = await revisedVersion(replay.version, change);
    await rejects(await coherentHead(before, replay.version, fake));
  }
  const lock = await lib.lockRepeat({ versionId: replay.version.id, opened: b, name: 'Verifier', selection: 'preselected' });
  const result = await lib.publishRepeat({ lockId: lock.id, opened: b, name: 'Verifier' });
  const after = await repo.send(result.version);
  const fakeLock = await revisedVersion(result.version, body => { body.football.lock.rule.maxGap = 2; });
  await rejects(await coherentHead(after, result.version, fakeLock));
  const leakedFlag = { ...after, records: after.records.map((r, i) => i ? r : { ...r, local: { origin: 'local' } }) };
  await rejects(leakedFlag);
  await assert.rejects(lib.publishWork({ opened: a, name: 'C:/fake/private material', rule }), /local path/i);
  await assert.rejects(lib.publishFinding({ versionId: v1.id, opened: a, name: 'Reader', frame: 2, choice: 'coords: 120,340' }), /selection|prediction/i);
});

test('the signed verdict compares gap wins for existence and frame hits for totals', async () => {
  const { lib, openClip } = await begin();
  const rows = sourceRows([[0,0], null, [0,0], null, [100,0], null, [100,0]]);
  rows[3].full = [0,0]; rows[5].full = [0,0];
  const a = await openClip(fixtureFile(rows, { clip: 'QUANTIFIER' }));
  const v = await lib.publishWork({ opened: a, name: 'Fixture author' });
  for (const [quantifier, expected] of [['exists','reproduced'],['total','not-reproduced']]) {
    const branch = await lib.publishFinding({ versionId: v.id, opened: a, name: 'Reader', rule: { ...rule, quantifier }, frame: 2 });
    const state = await lib.getFootballState(branch.version.id);
    assert.equal(state.result.summary.linear_win_gaps, 1);
    assert.equal(state.result.summary.full_hits, 2); assert.equal(state.result.summary.linear_hits, 1);
    assert.equal(state.result.outcome, expected);
  }
});
