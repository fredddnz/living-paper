import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { openAsBlob } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fixtureFile, sha256, sourceRows } from './football-fixture.mjs';
import { isOpenedClip, openClip, scoreClip, scorePaper, validateRule } from '../public/core/football.js';

const rule = { minGap: 1, maxGap: 3, maxStep: null, quantifier: 'exists' };
async function score(rows, changes = {}) {
  const { data } = await openClip(fixtureFile(rows));
  return scoreClip(data, { ...rule, ...changes });
}

test('only verified, immutable local files can provide inputs; the binding is public-safe', async () => {
  const file = fixtureFile();
  const opened = await openClip(file);
  const { data, binding, media } = opened;
  assert.equal(isOpenedClip(opened), true);
  assert.equal(isOpenedClip({ ...opened }), false);
  assert.deepEqual(Object.keys(binding).sort(), ['clip', 'digest', 'mapping', 'roles', 'split']);
  assert.deepEqual(Object.keys(binding.roles).sort(), ['full', 'labels', 'media', 'raw', 'reference']);
  assert.equal(binding.digest, sha256(Buffer.from(await file.arrayBuffer())));
  assert.equal(sha256(Buffer.from(await media.blob.arrayBuffer())), binding.roles.media);
  assert.equal(media.frameBlob(1).type, 'image/jpeg');
  assert.throws(() => media.frameBlob(0));
  assert.throws(() => media.frameBlob(4));
  assert.throws(() => { binding.mapping.fps = 10; });
  assert.throws(() => { data.frames[1].raw = [0, 0]; });
  assert.deepEqual((await openClip(file, binding)).binding, binding);
  await assert.rejects(openClip(file, { ...binding, split: 'changed' }), /match|binding/i);
  await assert.rejects(openClip(file, { ...binding, roles: { ...binding.roles, full: '0'.repeat(64) } }), /match|binding/i);
});

test('file, media, evidence, missing roles, frame mapping, and frame counts are verified before use', async () => {
  const original = fixtureFile();
  const { binding } = await openClip(original);
  const bytes = Buffer.from(await original.arrayBuffer());
  bytes[bytes.length - 5] ^= 1;
  await assert.rejects(openClip(new Blob([bytes]), binding), /digest|match|integrity/i);
  await assert.rejects(openClip(new Blob([bytes])), /media|digest/i);
  await assert.rejects(openClip(fixtureFile(sourceRows(), { headerPatch: { evidenceSha256: 'a'.repeat(64) } })), /evidence|normalized/i);
  await assert.rejects(openClip(fixtureFile(sourceRows(), { headerPatch: { roles: { labels: 'a'.repeat(64) } } })), /media|raw|role|binding/i);
  await assert.rejects(openClip(fixtureFile(sourceRows(), { headerPatch: { roles: { ...binding.roles, labels: [binding.roles.labels] } } })), /label|role|digest/i);
  await assert.rejects(openClip(fixtureFile(sourceRows(), { headerPatch: { mapping: { ...binding.mapping, frameBase: 0 } } })), /frame|mapping/i);
  await assert.rejects(openClip(fixtureFile(sourceRows(), { headerPatch: { offsets: [0, 1, 2, 3] } })), /offset|byte|frame/i);
  await assert.rejects(openClip(new Blob(['wx'])), /clip|format|incomplete/i);
});

test('explicit licensed CSV and numbered JPEG paths round-trip, reproduce bytes, and reject another clip’s role', async t => {
  const python = [
    process.env.WX_CASE_PYTHON,
    'python3', 'python',
  ].find(command => command && spawnSync(command, ['-c', 'print("wx")'], { encoding: 'utf8', windowsHide: true }).stdout?.trim() === 'wx');
  if (!python) { t.skip('No local Python interpreter for the source converter.'); return; }
  const dir = await mkdtemp(path.join(tmpdir(), 'living-paper-wxcli-'));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(dir)), path.resolve(tmpdir()));
    assert(path.basename(dir).startsWith('living-paper-wxcli-'));
    await rm(dir, { recursive: true, force: true });
  });
  const labels = {
    info: { name: 'LAB-001', seq_length: 3, frame_rate: 25 }, categories: [{ id: 1, name: 'ball' }],
    images: [], annotations: [],
  };
  await mkdir(path.join(dir, 'img'));
  const original = await openClip(fixtureFile());
  for (let f = 1; f <= 3; f++) {
    const file_name = String(f).padStart(6, '0') + '.jpg';
    labels.images.push({ image_id: String(f), file_name, width: 1, height: 1, is_labeled: true });
    labels.annotations.push({ image_id: String(f), category_id: 1, track_id: 2, bbox_image: { x_center: 0, y_center: 0, w: 1, h: 1 } });
    await writeFile(path.join(dir, 'img', file_name), new Uint8Array(await original.media.frameBlob(f).arrayBuffer()));
  }
  const labelBytes = JSON.stringify(labels);
  const inputs = {
    'labels.json': labelBytes,
    'reference.csv': 'source_key,frame_idx,image_id,gt_x_center,gt_y_center\nLAB-001,3,3,0,0\nLAB-001,1,1,0,0\nLAB-001,2,2,0,0\n',
    'raw.csv': 'source_key,frame_idx,x,y\nLAB-001,3,0,0\nLAB-001,2,,\nLAB-001,1,0,0\n',
    'full.csv': 'source_key,frame_idx,x,y\nLAB-001,2,21,0\n',
  };
  for (const [name, content] of Object.entries(inputs)) await writeFile(path.join(dir, name), content);
  const program = fileURLToPath(new URL('../cases/wx0015/prepare_case.py', import.meta.url));
  const flags = ['-B', '-X', 'utf8', program, '--clip', 'LAB-001', '--split', 'fixture', '--media', 'img',
    '--labels', 'labels.json', '--reference', 'reference.csv', '--raw', 'raw.csv', '--full', 'full.csv', '--out', 'local'];
  const run = () => spawnSync(python, flags, { cwd: dir, windowsHide: true, encoding: 'utf8' });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const target = path.join(dir, 'local', 'LAB-001.wxclip');
  const firstBytes = await readFile(target);
  const opened = await openClip(await openAsBlob(target));
  assert.equal(opened.binding.digest, sha256(firstBytes));
  assert.equal(opened.binding.roles.labels, sha256(labelBytes));
  assert.equal(opened.binding.roles.reference, sha256(inputs['reference.csv']));
  assert.equal(opened.binding.roles.raw, sha256(inputs['raw.csv']));
  assert.equal(opened.binding.roles.full, sha256(inputs['full.csv']));
  assert.equal(scoreClip(opened.data, rule).summary.linear_only, 1);
  assert(!firstBytes.includes(Buffer.from(dir)));
  const repeat = run();
  assert.equal(repeat.status, 0, repeat.stderr);
  assert.deepEqual(await readFile(target), firstBytes);
  await writeFile(path.join(dir, 'full.csv'), inputs['full.csv'].replace(',21,0', ',12,0'));
  const revised = run();
  assert.equal(revised.status, 0, revised.stderr);
  const newFile = JSON.parse(revised.stdout);
  assert.equal(newFile.file, 'LAB-001.' + newFile.digest + '.wxclip');
  assert.deepEqual(await readFile(target), firstBytes);
  const revisedClip = await openClip(await openAsBlob(path.join(dir, 'local', newFile.file)));
  assert.equal(scoreClip(revisedClip.data, rule).summary.both, 1);
  await assert.rejects(openClip(await openAsBlob(path.join(dir, 'local', newFile.file)), opened.binding), /match|binding/i);
  await writeFile(path.join(dir, 'raw.csv'), inputs['raw.csv'].replaceAll('LAB-001', 'OTHER-001'));
  const wrong = run();
  assert.notEqual(wrong.status, 0, 'wrong clip input must be refused');
  assert.match(wrong.stderr, /raw.*LAB-001/);
  for (const directory of ['public', 'samples']) {
    const exposed = fileURLToPath(new URL('../' + directory, import.meta.url));
    const rejected = spawnSync(python, ['-B', program, '--clip', 'UNREGISTERED-FIXTURE', '--out', exposed], { encoding: 'utf8', windowsHide: true });
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /private.*public|static.*served/i);
  }
});

test('linear prediction uses only adjacent raw anchors, full precision, and inclusive 20 px', async () => {
  const rows = sourceRows([[100, 0], null, null, [160, 0]]);
  rows[0].full = rows[3].full = [-1000, -1000];
  for (const [index, reference, full] of [[1, [140, 0], [160, 0]], [2, [160.000001, 0], [180.000002, 0]]]) {
    rows[index].reference.point = rows[index].image.balls[0].center = reference;
    rows[index].full = full;
  }
  const result = await score(rows);
  const [gap] = result.gaps;
  assert.deepEqual([gap.left, gap.right, gap.left_raw, gap.right_raw, gap.step_px], [1, 4, [100, 0], [160, 0], 20]);
  assert.deepEqual(gap.frames.map(f => [f.frame, f.image_id, f.linear, f.verdict]), [[2, '2', [120, 0], 'both'], [3, '3', [140, 0], 'neither']]);
  assert.equal(gap.frames[0].linear_error_px, 20);
  assert.equal(gap.frames[0].full_error_px, 20);
  assert.equal(result.summary.tied_gaps, 1);
  assert.equal((await score(rows, { maxStep: 20 })).summary.gaps, 1);
  const empty = await score(rows, { maxStep: 19.99 });
  assert.equal(empty.summary.gaps, 0);
  assert.equal(empty.selection.filteredByStep, 1);
  assert.equal(empty.selection.eligibleFrames, 2);
});

test('a maximal run is excluded whole for inward or endpoint source failures', async () => {
  const cases = [
    ['edge_or_unknown_anchor', rows => { delete rows[0].raw; }],
    ['no_frame', rows => { rows[2].image = null; }],
    ['multiple_ball_records', rows => { rows[1].image.balls.push(rows[1].image.balls[0]); }],
    ['no_ball_reference', rows => { rows[0].image.labeled = false; }],
    ['no_paper_row', rows => { rows[1].reference = null; }],
    ['reference_image_mismatch', rows => { rows[2].reference.id = 'unrelated'; }],
    ['reference_disagrees', rows => { rows[1].reference.point = [1, 2]; }],
    ['invalid_ball_box', rows => { rows[1].image.balls[0].size[0] = 0; }],
    ['no_ball_track_id', rows => { rows[3].image.balls[0].track = null; }],
    ['ball_track_changes', rows => { rows[3].image.balls[0].track = 'different'; }],
    ['missing_full_output', rows => { delete rows[2].full; }],
  ];
  for (const [reason, mutate] of cases) {
    const rows = sourceRows([[0, 0], null, null, [1, 1]]);
    mutate(rows);
    const { gaps, excluded } = await score(rows);
    assert.equal(gaps.length, 0, reason);
    assert.equal(excluded[reason], 1, reason);
  }
  const unknown = sourceRows([[0, 0], null, null, null, [1, 1]]);
  delete unknown[2].raw;
  assert.deepEqual((await score(unknown)).excluded, { edge_or_unknown_anchor: 2 });
  assert.deepEqual((await score(sourceRows([null, [0, 0], null]))).excluded, { edge_or_unknown_anchor: 2 });
});

test('paper denominator includes original ambiguous-label rows; challenge denominator excludes them', async () => {
  const rows = sourceRows();
  rows[1].image.balls.push(rows[1].image.balls[0]);
  rows[2].reference = null;
  const { data } = await openClip(fixtureFile(rows));
  assert.deepEqual(scorePaper(data), { n: 2, yolo: 1, full: 0 });
  assert.equal(scoreClip(data, rule).summary.gaps, 0);
});

test('validated conditions preserve the quantifier, reject misleading values, and keep filtered denominator visible', async () => {
  assert.deepEqual(validateRule(rule), rule);
  for (const change of [{ minGap: 0 }, { maxGap: 1.2 }, { minGap: 4 }, { maxStep: -1 }, { maxStep: Infinity }, { quantifier: 'always' }]) {
    assert.throws(() => validateRule({ ...rule, ...change }));
  }
  assert.equal(validateRule({ ...rule, quantifier: 'total' }).quantifier, 'total');
  const rows = sourceRows([[0, 0], null, [0, 0], null, null, [0, 0]]);
  const result = await score(rows, { minGap: 2, maxGap: 2 });
  assert.equal(result.summary.gaps, 1);
  assert.equal(result.selection.eligibleGaps, 2);
  assert.equal(result.selection.filteredByLength, 1);
  assert.equal(result.summary.linear_win_gaps, 1);
});
