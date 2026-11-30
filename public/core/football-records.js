// Portable WX0015 records contain public bindings and results; local coordinates and media
// never enter this module's record constructors. A digest seals contents, not a person's identity.
import { canonicalize, digestOf } from './canonical.js';
import { sealRecord } from './pkg.js';
import { validateRule } from './wx0015-natural-gaps-v1.js';

export const PROTOCOL = 'wx0015-natural-gaps-v1';
export const FOOTBALL_RUNNER = Object.freeze({ language: 'wx0015-natural-gaps', version: 1 });
export const DEFAULT_RULE = Object.freeze({ minGap: 1, maxGap: 3, maxStep: null, quantifier: 'exists' });
export const DEFAULT_TITLE = 'Can a straight line beat the football repair model?';
export const DEFAULT_QUESTION = 'Does a straight line win on any short, naturally missing gap on this clip?';
const SCIENCE = {
  paper: 'Computer Vision-Based Ball-Center Trajectory Reconstruction in Football Game Videos with Player Context',
  authors: 'Fucheng Zheng, Shu Su, Peter Han Joo Chong, Xue Jun Li and Arun Kumar',
  locator: 'Corrected WX0015: section 3 and equation (1), tables 1 (p. 6), 2 (p. 8) and 4 (p. 9).',
  manuscriptSha256: 'bc953efe268ab4d61ff3a7208ad44c2670b72cb13d9a023e4d8389d7f306231b',
  paperComparison: 'Raw YOLO26s vs archived BR-26s-Full on annotated frames; time-linear interpolation is a new opponent.',
  paperPopulations: {
    development: { clips: 10, sourceFramesPerClip: 750, annotated: 7236, rawHits: 3760, fullHits: 5692 },
    external46: { clips: 46, sourceFramesPerClip: 750, annotated: 31623, rawHits: 17429, fullHits: 19931 },
  },
  evidence: 'Re-scored archived predictions',
  scoringProgram: 'public/core/wx0015-natural-gaps-v1.js#scoreClip',
  scoringProgramSha256: '4115a02106ada6355c13543262cdc167a774bcd331e3712ce8bbce55c9d859bd',
  methods: ['BR-26s-Full (frozen)', 'time-linear interpolation between immediately adjacent finite raw YOLO26s endpoints'],
  unit: 'original image pixels', hit: 'Euclidean distance <= 20 px', tolerancePx: 20,
  population: 'Maximal natural detector gaps; all required inputs known, one matching ball and unchanged track throughout.',
  aggregation: 'Four frame outcomes; whole-gap Full-only minus line-only; all eligible gaps on one clip.',
};
export const footballScience = () => structuredClone(SCIENCE);
const CELLS = ['both', 'full_only', 'linear_only', 'neither'];
const COUNTS = ['gaps', 'frames', ...CELLS, 'full_hits', 'linear_hits', 'full_win_gaps', 'tied_gaps', 'linear_win_gaps'];
const DIGEST = /^[a-f0-9]{64}$/;
const SEALED = /^sha256-[a-f0-9]{64}$/;
const COUNT = (n) => Number.isSafeInteger(n) && n >= 0;
const POS = (n) => Number.isSafeInteger(n) && n > 0;
const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const bad = (what) => { throw new Error(what); };
export const requireFootball = (ok, why) => { if (!ok) bad(why); };
const must = requireFootball;
export const same = (a, b) => a !== undefined && b !== undefined && canonicalize(a) === canonicalize(b);
const keys = (x, expected, label) => {
  must(plain(x) && same(Object.keys(x).sort(), [...expected].sort()), 'Invalid or unexpected fields in ' + label + '.');
};
export const ref = (r) => ({ id: r.id, digest: r.digest });
export const nonce = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');

export function publicText(x, limit, field, optional = false) {
  must(typeof x === 'string' && x.trim().length <= limit && (optional || x.trim().length > 0), 'Invalid ' + field + ' (maximum ' + limit + ' characters).');
  // These fields are for public prose and bylines, never local path locators or embedded files.
  must(!/[\u0000-\u001f\u007f]|(?:[a-z]:[\\/]|\\\\|file:\s*\/|data:\s*(?:image|video|application)\/)|(?:^|[\s"'(])\/(?:[a-zA-Z0-9._~-]+\/)+/i.test(x), 'Remove the local path or embedded data from ' + field + '.');
  return x.trim();
}
const byline = (name) => ({ name: publicText(name, 100, 'display name'), selfDeclared: true });
const checkName = (x) => must(plain(x) && same(x, byline(x.name)), 'A self-declared byline is required.');
const checkTime = (t) => must(typeof t === 'string' && Number.isFinite(Date.parse(t)) && new Date(t).toISOString() === t, 'Invalid record time.');

export const ruleOf = validateRule;

export function predictionKind(value) {
  if (value == null || value === '') return null;
  must(['line', 'full', 'point'].includes(value), 'Invalid public prediction selection; point coordinates stay local.');
  return value;
}

// Validate, never spread unknown source fields into a portable manifest.
export function bindingOf(b) {
  keys(b, ['clip', 'split', 'digest', 'roles', 'mapping'], 'source binding');
  for (const k of ['clip', 'split']) must(typeof b[k] === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(b[k]), 'Invalid public clip or split identifier.');
  must(DIGEST.test(b.digest) && typeof b.digest === 'string', 'Invalid whole-source binding digest.');
  keys(b.roles, ['media', 'labels', 'reference', 'raw', 'full'], 'asset roles');
  for (const v of Object.values(b.roles)) must(typeof v === 'string' && DIGEST.test(v), 'Every required asset role needs an exact SHA-256 digest.');
  const m = b.mapping;
  keys(m, ['kind', 'width', 'height', 'fps', 'length', 'frameBase', 'mediaIndexBase'], 'frame mapping');
  must(['mp4', 'jpeg-sequence'].includes(m.kind) && POS(m.width) && POS(m.height) && POS(m.length) &&
    Number.isFinite(m.fps) && m.fps > 0 && m.frameBase === 1 && m.mediaIndexBase === 0, 'Invalid source frame mapping.');
  return structuredClone(b);
}

function specOf({ binding, rule, title, question }) {
  return {
    title: publicText(title ?? DEFAULT_TITLE, 180, 'work title'), question: publicText(question ?? DEFAULT_QUESTION, 400, 'challenge question'),
    protocol: PROTOCOL, runner: { ...FOOTBALL_RUNNER }, science: footballScience(),
    binding: bindingOf(binding), rule: ruleOf(rule ?? DEFAULT_RULE),
  };
}
export const isFootballRecord = (rec) => !!(rec?.body?.football || rec?.body?.protocol === PROTOCOL ||
  rec?.body?.spec?.protocol === PROTOCOL || rec?.body?.spec?.runner?.language === FOOTBALL_RUNNER.language ||
  rec?.body?.runner?.language === FOOTBALL_RUNNER.language);

const outcomeOf = (summary, rule) => !summary.gaps ? 'insufficient-evidence' :
  (rule.quantifier === 'exists' ? summary.linear_win_gaps > 0 : summary.linear_hits > summary.full_hits) ? 'reproduced' : 'not-reproduced';

// Scoring happens on real, locally resolved data in the caller. Only the selected output
// fingerprint and its distances, never the points used to compute them, cross this boundary.
export async function publicResult(scored, population, rule, frame = null, { autoSample = false } = {}) {
  const summary = Object.fromEntries(COUNTS.map(k => [k, scored.summary[k]]));
  let selected = null, group = null;
  if (autoSample) {
    group = (rule.quantifier === 'exists' && scored.gaps.find(g => g.linear_only > g.full_only)) || scored.gaps[0];
    selected = group?.frames.find(f => f.verdict === 'linear_only') ?? group?.frames[0];
  } else if (frame !== null) {
    group = population.gaps.find(g => frame > g.left && frame < g.right);
    selected = group?.frames.find(f => f.frame === frame);
  }
  let sample = null;
  if (selected) {
    const imageId = /^[A-Za-z0-9_.:-]{1,120}$/.test(selected.image_id) ? selected.image_id : await digestOf(selected.image_id);
    sample = {
      frame: selected.frame, image_id: imageId, left: group.left, right: group.right,
      full_error_px: selected.full_error_px, linear_error_px: selected.linear_error_px, verdict: selected.verdict,
      inCondition: scored.gaps.some(g => g.left === group.left && g.right === group.right),
      outputDigest: await digestOf({
        frame: selected.frame, image_id: selected.image_id, left: group.left, right: group.right,
        leftRaw: group.left_raw, rightRaw: group.right_raw, reference: selected.reference, full: selected.full, linear: selected.linear,
      }),
    };
  }
  return { summary, population: { gaps: population.summary.gaps, frames: population.summary.frames }, sample, outcome: outcomeOf(summary, rule) };
}

function validateResult(r, binding, rule) {
  keys(r, ['summary', 'population', 'sample', 'outcome'], 'portable score');
  const s = r.summary, p = r.population, one = r.sample, n = binding.mapping.length;
  keys(s, COUNTS, 'whole-clip counts'); keys(p, ['gaps', 'frames'], 'unfiltered denominator');
  must(COUNTS.every(k => COUNT(s[k])) && COUNT(p.gaps) && COUNT(p.frames) && p.gaps <= p.frames &&
    (p.gaps === 0) === (p.frames === 0) && p.frames + p.gaps + (p.gaps > 0 ? 1 : 0) <= n &&
    s.gaps <= p.gaps && s.frames <= p.frames && s.gaps * rule.minGap <= s.frames && s.frames <= s.gaps * rule.maxGap &&
    s.frames === CELLS.reduce((v, k) => v + s[k], 0) && s.full_hits === s.both + s.full_only && s.linear_hits === s.both + s.linear_only &&
    s.gaps === s.full_win_gaps + s.tied_gaps + s.linear_win_gaps && s.full_win_gaps <= s.full_only && s.linear_win_gaps <= s.linear_only,
  'Inconsistent score cells, hits, gap outcomes or denominator.');
  must(r.outcome === outcomeOf(s, rule), 'The reported conclusion does not follow the signed quantifier and scores.');
  if (one === null) return;
  keys(one, ['frame', 'image_id', 'left', 'right', 'full_error_px', 'linear_error_px', 'verdict', 'inCondition', 'outputDigest'], 'selected example');
  must(POS(one.left) && POS(one.right) && POS(one.frame) && one.left < one.frame && one.frame < one.right && one.right <= n &&
    typeof one.image_id === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(one.image_id) && typeof one.inCondition === 'boolean' &&
    [one.full_error_px, one.linear_error_px].every(x => Number.isFinite(x) && x >= 0) &&
    typeof one.outputDigest === 'string' && SEALED.test(one.outputDigest), 'Invalid selected frame, distances or output digest.');
  const full = one.full_error_px <= 20, line = one.linear_error_px <= 20;
  must(one.verdict === (full ? line ? 'both' : 'full_only' : line ? 'linear_only' : 'neither'), 'The selected frame verdict does not match its distances.');
  const gapSize = one.right - one.left - 1, inRange = gapSize >= rule.minGap && gapSize <= rule.maxGap;
  must(p.gaps > 0 && p.frames >= gapSize && (!one.inCondition || (inRange && s[one.verdict] > 0)) &&
    (rule.maxStep !== null || inRange === one.inCondition), 'Selected example conflicts with the signed condition or population.');
}

// Method arithmetic can differ in the last bit across JS engines. Counts, identity, binding
// and the output-coordinate fingerprint must match exactly. Only the reported distances use tolerance.
export function compareReplay(signed, fresh) {
  const a = signed.sample, b = fresh.sample;
  let match = same(signed.summary, fresh.summary) && same(signed.population, fresh.population) && signed.outcome === fresh.outcome;
  if (!a || !b) match &&= a === b;
  else {
    const { full_error_px: af, linear_error_px: al, ...aa } = a;
    const { full_error_px: bf, linear_error_px: bl, ...bb } = b;
    match &&= same(aa, bb) && Math.abs(af - bf) <= 0.00001 && Math.abs(al - bl) <= 0.00001;
  }
  return !match ? 'mismatch' : fresh.summary.gaps ? 'consistent' : 'insufficient-evidence';
}

function stageStatement(f) {
  switch (f.stage) {
    case 'work': return 'Registered the sources and whole-clip challenge.';
    case 'finding': return f.scope;
    case 'replay': return 'Independent replay of the original finding: ' + f.status + '.';
    case 'repeat': return 'Locked challenge on ' + f.lock.binding.clip + ': ' + f.status + '.';
    default: bad('Unknown football record stage.');
  }
}

export async function makeFootballVersion({ parent = null, binding, rule, title, question, name, at, football }) {
  const spec = parent ? { ...parent.body.spec, rule: ruleOf(rule ?? parent.body.spec.rule) } : specOf({ binding, rule, title, question });
  return sealRecord('version', {
    workId: parent?.body.workId ?? ('work-' + nonce()), parentId: parent?.id ?? null,
    parentDigest: parent?.digest ?? null, generation: parent ? parent.body.generation + 1 : 1,
    publishedAt: at, publisher: byline(name), role: !parent ? 'author' : football.stage === 'finding' ? 'brancher' : 'verifier',
    contribution: stageStatement(football), change: null, branch: parent ? { statement: stageStatement(football) } : null, spec, football,
  });
}

// The version pins the exact semantic payload. Runs then point to that sealed version. A finding
// or verification points to both. Rebuilding these deterministic references closes the whole graph
// without circular hashes or importing a caller-supplied verification flag.
export async function footballSideRecords(v) {
  const b = v.body, s = b.spec, f = b.football;
  if (f.stage === 'work') return [];
  const binding = f.stage === 'repeat' ? f.lock.binding : s.binding;
  const base = { protocol: PROTOCOL, runner: { ...FOOTBALL_RUNNER }, versionId: v.id, versionDigest: v.digest };
  const run = await sealRecord('run', {
    ...base, purpose: f.stage, bindingDigest: binding.digest, clip: binding.clip, split: binding.split,
    rule: s.rule, result: f.result, executedBy: b.publisher, executedAt: b.publishedAt,
  });
  if (f.stage === 'finding') {
    return [run, await sealRecord('finding', {
      ...base, runId: run.id, runDigest: run.digest, scope: f.scope, conjecture: f.conjecture, choice: f.choice,
      author: b.publisher, createdAt: b.publishedAt,
    })];
  }
  return [run, await sealRecord('verification', {
    ...base, runId: run.id, runDigest: run.digest, act: f.stage, status: f.status, targetFinding: f.targetFinding,
    lock: f.stage === 'repeat' ? { id: f.lock.id, digest: f.lock.digest } : null,
    verifier: b.publisher, verifiedAt: b.publishedAt,
  })];
}

export function distinctBinding(candidate, history) {
  const seen = history.map(v => v.body.football.stage === 'repeat' ? v.body.football.lock.binding : v.body.spec.binding);
  must(!seen.some(b => b.clip.toLowerCase() === candidate.clip.toLowerCase() || b.digest === candidate.digest || b.roles.media === candidate.roles.media),
    'Select a different clip with a distinct ID, source binding and media digest.');
}
export function checkSelection(selection, binding) {
  must(['preselected', 'post-hoc'].includes(selection), 'Declare whether the repeat clip was preselected or chosen after inspection.');
  if (binding.clip === 'SNGS-118' && binding.split === 'external46')
    must(selection === 'post-hoc', 'SNGS-118 was selected after inspection; mark its selection post-hoc.');
}
export async function makeRepeatLock({ version, finding, replayVerification, binding, rule, selection, name, at }) {
  checkSelection(selection, binding);
  const payload = { nonce: nonce(), parent: ref(version), targetFinding: ref(finding), replayVerification: ref(replayVerification),
    binding: bindingOf(binding), rule: ruleOf(rule), selection, lockedBy: byline(name), lockedAt: at };
  const digest = await digestOf(payload);
  return { id: 'lock-' + digest.slice(7, 23), digest, ...payload };
}

export async function validateRepeatLock(lock, { parent, finding, replayVerification, history, name }) {
  keys(lock, ['id', 'digest', 'nonce', 'parent', 'targetFinding', 'replayVerification', 'binding', 'rule', 'selection', 'lockedBy', 'lockedAt'], 'preregistered repeat');
  const { id, digest, ...payload } = lock;
  must(typeof lock.nonce === 'string' && /^[a-f0-9]{32}$/.test(lock.nonce) && digest === await digestOf(payload) &&
    id === 'lock-' + digest.slice(7, 23), 'Invalid repeat lock digest.');
  checkTime(lock.lockedAt); checkName(lock.lockedBy);
  must(lock.lockedBy.name === name && same(lock.parent, ref(parent)) && same(lock.targetFinding, ref(finding)) &&
    same(lock.replayVerification, ref(replayVerification)) && replayVerification.body.status === 'consistent' &&
    replayVerification.body.act === 'replay' && replayVerification.body.verifier.name === name && same(lock.rule, parent.body.spec.rule),
  'The repeat lock does not refer to this parent, signed finding, successful replay, verifier and exact rule.');
  bindingOf(lock.binding); checkSelection(lock.selection, lock.binding); distinctBinding(lock.binding, history);
}

// Called for imported packages AND local publications. A correctly resealed but structurally
// inconsistent act must not become a football finding or be allowed to authorize a retest.
export async function validateFootballGraph(lineage, others) {
  must(lineage.length > 0, 'The empirical work has no root.');
  const attached = new Map();
  for (const r of others) {
    if (!attached.has(r.body.versionId)) attached.set(r.body.versionId, []);
    attached.get(r.body.versionId).push(r);
  }
  let finding = null, findingVersion = null, replayVerification = null, replayVersion = null, parent = null, lastRun = null, lastVerification = null;
  const history = [];
  for (const v of lineage) {
    const b = v.body, f = b.football, s = b.spec;
    keys(b, ['kind','formatVersion','workId','parentId','parentDigest','generation','publishedAt','publisher','role','contribution','change','branch','spec','football'], 'empirical version');
    must(plain(f) && plain(s), 'Missing empirical work specification or stage.');
    must(same(s, specOf(s)), 'Invalid runner, protocol, study definition, input binding or challenge.');
    checkName(b.publisher); checkTime(b.publishedAt);
    must(typeof b.workId === 'string' && /^work-[a-f0-9]{32}$/.test(b.workId) && b.generation === history.length + 1 &&
      b.parentId === (parent?.id ?? null) && b.parentDigest === (parent?.digest ?? null) && b.change === null,
    'The empirical version does not bind its exact parent and generation.');
    must(b.contribution === stageStatement(f) && same(b.branch, parent ? { statement: stageStatement(f) } : null), 'The version byline statement does not match its empirical act.');
    if (!parent) {
      keys(f, ['stage'], 'root release');
      must(f.stage === 'work' && b.role === 'author', 'The root must be an author release.');
    } else {
      must(b.workId === parent.body.workId && same(s, { ...parent.body.spec, rule: f.stage === 'finding' ? s.rule : parent.body.spec.rule }),
        'A descendant changed the empirical source, protocol or locked rule.');
      if (f.stage === 'finding') {
        keys(f, ['stage','result','scope','conjecture','choice'], 'reader finding');
        must(parent.body.football.stage === 'work' && b.role === 'brancher', 'A reader finding must descend from its author release.');
        must(publicText(f.scope, 600, 'scope') === f.scope && publicText(f.conjecture, 600, 'conjecture', true) === f.conjecture &&
          predictionKind(f.choice) === f.choice, 'Invalid public finding text.');
        validateResult(f.result, s.binding, s.rule);
        must(!f.result.summary.gaps || f.result.sample, 'A finding with eligible evidence needs a selected example.');
      } else {
        must(finding && b.role === 'verifier' && same(f.targetFinding, ref(finding)), 'Verification must target the signed reader finding.');
        if (f.stage === 'replay') {
          keys(f, ['stage','result','status','targetFinding','nonce'], 'independent replay');
          must(typeof f.nonce === 'string' && /^[a-f0-9]{32}$/.test(f.nonce), 'A replay must identify one fresh execution.');
          validateResult(f.result, s.binding, s.rule);
          must(f.status === compareReplay(findingVersion.body.football.result, f.result), 'Replay status does not match the signed and recomputed scores or sample.');
        } else {
          keys(f, ['stage','result','status','targetFinding','lock'], 'cross-clip retest');
          must(f.stage === 'repeat' && replayVerification, 'A distinct-clip retest must follow a successful independent replay.');
          await validateRepeatLock(f.lock, { parent, finding, replayVerification, history, name: b.publisher.name });
          must(b.publishedAt >= f.lock.lockedAt, 'The repeat result predates its lock.');
          validateResult(f.result, f.lock.binding, s.rule);
          must(f.status === f.result.outcome && (f.result.summary.gaps ? f.result.sample?.inCondition === true : f.result.sample === null),
            'Retest status or selected frame does not match the locked whole-clip score.');
        }
      }
    }
    const expected = await footballSideRecords(v), supplied = attached.get(v.id) ?? [];
    must(supplied.length === expected.length && expected.every(e => supplied.some(x => x.id === e.id && x.digest === e.digest && x.type === e.type && same(x.body, e.body))),
      'Missing, extra or mismatched run/finding/verification records for this version.');
    lastRun = supplied.find(r => r.type === 'run') ?? null;
    lastVerification = supplied.find(r => r.type === 'verification') ?? null;
    if (f.stage === 'finding') { finding = supplied.find(r => r.type === 'finding'); findingVersion = v; }
    if (f.stage === 'replay') { replayVerification = lastVerification; replayVersion = v; }
    history.push(v); parent = v;
  }
  return { history, version: parent, finding, findingVersion, replayVerification, replayVersion, run: lastRun, verification: lastVerification };
}

export function checkFootballEnvelope(pkg) {
  keys(pkg, ['format','formatVersion','head','exportedAt','exportedBy','note','manifestDigest','records'], 'portable package');
  checkName(pkg.exportedBy); checkTime(pkg.exportedAt);
  must(pkg.note === 'Digests are only consistency checks (is the file complete, do references match). They do not prove who the author is.', 'Invalid portable package note.');
  for (const r of pkg.records) keys(r, ['type','id','digest','body'], 'portable record envelope');
}
