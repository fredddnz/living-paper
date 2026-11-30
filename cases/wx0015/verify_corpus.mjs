// Re-score all licensed normalized inputs in the browser's actual scientific
// engine. The exporter streams in memory; only aggregate counts reach stdout.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { openAsBlob } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openClip, scoreClip, scorePaper } from '../../public/core/football.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({ options: {
  inventory: { type: 'string', default: path.join(here, 'case_audit.json') },
  ledger: { type: 'string', default: path.join(here, 'gap_ledger.csv') },
  private: { type: 'string', default: path.join(here, 'local') },
  python: { type: 'string', default: process.env.WX_CASE_PYTHON || (process.platform === 'win32' ? 'python' : 'python3') },
} });
const audit = JSON.parse(await readFile(values.inventory, 'utf8'));
const lines = (await readFile(values.ledger, 'utf8')).trim().split(/\r?\n/);
const columns = lines.shift().split(',');
const oracle = new Map();
for (const line of lines) {
  const fields = line.split(',');
  const row = Object.fromEntries(columns.map((name, i) => [name, i < 2 ? fields[i] : Number(fields[i])]));
  const key = [row.split, row.clip, row.left, row.right].join('/');
  assert(!oracle.has(key), 'Duplicate gap in reference ledger.');
  oracle.set(key, row);
}

const anyLength = { minGap: 1, maxGap: Number.MAX_SAFE_INTEGER, maxStep: null, quantifier: 'exists' };
const short = { ...anyLength, maxGap: 3 };
const single = { ...anyLength, maxGap: 1 };
const lowStep = { ...single, maxStep: 20 };
const paperTotals = {}, gapTotals = {}, clipCounts = {}, slowTotals = {}, fastTotals = {};
const seenClips = new Set(), sourceDigests = new Set(), clips = new Map();
let matchedGaps = 0, matchedFrames = 0;

function add(target, split, counts) {
  target[split] ??= {};
  for (const [key, value] of Object.entries(counts)) target[split][key] = (target[split][key] || 0) + value;
}

const normalizer = spawn(values.python, ['-B', '-X', 'utf8', path.join(here, 'prepare_case.py'), '--corpus', '--inventory', values.inventory], {
  windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
});
const completed = new Promise((resolve, reject) => {
  normalizer.on('error', reject);
  normalizer.on('close', status => status === 0 ? resolve() : reject(new Error('Local normalization failed with exit ' + status)));
});
// Attach a handler before reading so a spawn failure cannot become unhandled.
completed.catch(() => {});
try {
  for await (const message of createInterface({ input: normalizer.stdout, crlfDelay: Infinity })) {
    const data = JSON.parse(message);
    const { split, clip, roles } = data;
    assert(!seenClips.has(clip), 'A clip appeared twice or across splits.');
    seenClips.add(clip);
    const record = audit.splits[split].clips[clip];
    assert.equal(roles.labels, record.label_sha256, clip + ' original annotation hash');
    for (const [role, suffix] of Object.entries({ reference: 'reference', raw: 'YOLO26s_coordinates', full: 'BR-26s-Full_coordinates' })) {
      assert.equal(roles[role], audit.files[split + '_' + suffix + '.csv'], clip + ' ' + role + ' source digest');
      sourceDigests.add(roles[role]);
    }
    const paper = scorePaper(data), all = scoreClip(data, anyLength), filtered = scoreClip(data, short);
    assert.equal(paper.n, record.paper_ref_rows, clip + ' paper rows');
    assert.equal(data.frames.filter(row => row.raw).length, record.raw_finite);
    assert.equal(data.frames.filter(row => !Object.hasOwn(row, 'raw')).length, record.raw_frame_states_unknown);
    assert.deepEqual(all.summary, record.eligible, clip + ' full population');
    assert.deepEqual(filtered.summary, record.short_1_3, clip + ' short condition');
    assert.deepEqual(all.excluded, record.excluded_runs, clip + ' excluded maximal runs');
    const slow = scoreClip(data, lowStep).summary;
    const one = scoreClip(data, single).summary;
    const fast = Object.fromEntries(Object.entries(one).map(([key, value]) => [key, value - slow[key]]));
    assert.deepEqual(slow, record.single_gap_chord.at_most_20_px_per_step, clip + ' lower chord slice');
    assert.deepEqual(fast, record.single_gap_chord.above_20_px_per_step, clip + ' upper chord slice');
    for (const gap of all.gaps) {
      const key = [split, clip, gap.left, gap.right].join('/');
      const expected = oracle.get(key);
      assert(expected, 'Unexpected gap ' + key);
      for (const field of ['gap_frames', 'both', 'full_only', 'linear_only', 'neither', 'full_minus_linear_hits']) {
        assert.equal(gap[field], expected[field], key + ' ' + field);
      }
      assert(Math.abs(gap.anchor_displacement_px - expected.anchor_displacement_px) < 1e-8, key + ' raw chord distance');
      assert.equal(gap.frames.length, expected.gap_frames);
      oracle.delete(key);
      matchedGaps++;
      matchedFrames += gap.frames.length;
    }
    if (['SNGS-021', 'SNGS-117', 'SNGS-118'].includes(clip)) clips.set(clip, { split, roles, summary: filtered.summary });
    clipCounts[split] = (clipCounts[split] || 0) + 1;
    add(paperTotals, split, paper);
    add(gapTotals, split, all.summary);
    add(slowTotals, split, slow);
    add(fastTotals, split, fast);
  }
  await completed;
} finally {
  if (normalizer.exitCode === null) normalizer.kill();
}
assert.equal(oracle.size, 0, 'Reference gaps unaccounted for');
assert.equal(sourceDigests.size, 6);
assert.deepEqual(clipCounts, { development: 10, external46: 46 });
assert.deepEqual(paperTotals, { development: { n: 7236, yolo: 3760, full: 5692 }, external46: { n: 31623, yolo: 17429, full: 19931 } });
assert.deepEqual([matchedGaps, matchedFrames], [1675, 3518]);
for (const [split, record] of Object.entries(audit.splits)) {
  assert.deepEqual(paperTotals[split], record.paper_counts);
  assert.deepEqual(gapTotals[split], record.eligible);
  assert.deepEqual(slowTotals[split], record.single_gap_chord.at_most_20_px_per_step);
  assert.deepEqual(fastTotals[split], record.single_gap_chord.above_20_px_per_step);
}

const expectedFiles = {
  'SNGS-021': ['be23796e419dd33150d3d58834b402b0540d28d01c11787ceb430fe9eb614253',
    [[208, 207, 209, 119.367433, 12.933613, 'linear_only'], [481, 480, 482, 2.983036, 179.894741, 'full_only']]],
  'SNGS-117': ['0d002c25e538584b91d5bd3383ad93381ad03b7c90ea227f4fc3547e2752254c',
    [[24, 23, 25, 0.984067, 6.654370, 'both'], [289, 288, 290, 2.644739, 48.772068, 'full_only']]],
  'SNGS-118': ['a92d1312dca2431a0eba1a1cb5769b03a5b44666efe0e73dd60a96cf722d3ed1',
    [[341, 340, 342, 748.246060, 13.812663, 'linear_only']]],
};
const playable = {};
for (const [clip, [digest, examples]] of Object.entries(expectedFiles)) {
  const file = await openAsBlob(path.join(values.private, clip + '.wxclip'));
  const { binding, data, media } = await openClip(file);
  const expected = clips.get(clip);
  assert.equal(binding.digest, digest, clip + ' complete file binding');
  assert.equal(binding.clip, clip);
  assert.equal(binding.split, expected.split);
  const { media: mediaDigest, ...roles } = binding.roles;
  assert.deepEqual(roles, expected.roles, clip + ' same sources as full corpus pass');
  assert.deepEqual([media.width, media.height, media.length, media.fps], [1920, 1080, 750, 25]);
  const result = scoreClip(data, short);
  assert.deepEqual(result.summary, expected.summary);
  for (const [frame, left, right, fullError, linearError, verdict] of examples) {
    const gap = result.gaps.find(candidate => candidate.left === left && candidate.right === right);
    assert(gap, clip + ' witness gap missing');
    const row = gap.frames.find(candidate => candidate.frame === frame);
    assert.equal(row.verdict, verdict);
    assert(Math.abs(row.full_error_px - fullError) < 0.00001, clip + ' Full frame ' + frame);
    assert(Math.abs(row.linear_error_px - linearError) < 0.00001, clip + ' line frame ' + frame);
  }
  playable[clip] = { digest, mediaDigest, bytes: file.size, exampleFrames: examples.map(row => row[0]), summary: result.summary };
}
console.log(JSON.stringify({ protocol: audit.protocol, clipCounts, csvBindings: sourceDigests.size, matchedGaps, matchedFrames,
  paperTotals, gapTotals, exploratorySingleAtMost20: slowTotals, exploratorySingleAbove20: fastTotals, playable }, null, 2));
