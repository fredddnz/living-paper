// WX0015 natural-gap scoring protocol v1. All distances are in original image pixels.
// Array indices here are zero-based. Frames in the evidence and outputs are one-based.
const cells = ['both', 'full_only', 'linear_only', 'neither'];
const hitRadius = 20;

export function validateRule(rule) {
  const keys = ['minGap', 'maxGap', 'maxStep', 'quantifier'];
  if (!rule || Object.keys(rule).length !== keys.length || !keys.every(key => Object.hasOwn(rule, key))) {
    throw new Error('A condition needs gap range, endpoint step limit and quantifier.');
  }
  const { minGap, maxGap, maxStep, quantifier } = rule;
  if (!Number.isSafeInteger(minGap) || !Number.isSafeInteger(maxGap) || minGap < 1 || maxGap < minGap) {
    throw new Error('Use positive whole-frame gap bounds in ascending order.');
  }
  if (maxStep !== null && !(Number.isFinite(maxStep) && maxStep >= 0)) {
    throw new Error('The endpoint limit must be a nonnegative number of original pixels per frame step.');
  }
  if (quantifier !== 'exists' && quantifier !== 'total') throw new Error('Choose existence or total hits.');
  return { minGap, maxGap, maxStep, quantifier };
}

function distance(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

// Paper Tables 2 and 4 include the paper rows with ambiguous original labels.
// Natural gaps below must pass the stricter criteria throughout both anchors and interior.
export function scorePaper(data) {
  const counts = { n: 0, yolo: 0, full: 0 };
  for (const { reference, raw, full } of data.frames) {
    if (!reference?.point) continue;
    counts.n++;
    if (raw && distance(raw, reference.point) <= hitRadius) counts.yolo++;
    if (full && distance(full, reference.point) <= hitRadius) counts.full++;
  }
  return counts;
}

function labelIssue(row) {
  const { image, reference } = row;
  if (!image) return 'no_frame';
  if (!image.labeled || !image.balls.length) return 'no_ball_reference';
  if (image.balls.length !== 1) return 'multiple_ball_records';
  if (!reference) return 'no_paper_row';
  if (reference.id !== image.id) return 'reference_image_mismatch';
  if (!reference.point) return 'missing_reference_center';
  const ball = image.balls[0];
  if (!ball.size || ball.size.some(v => v <= 0) || !ball.center) return 'invalid_ball_box';
  if (distance(ball.center, reference.point) > 1e-6) return 'reference_disagrees';
  if (ball.track === null || ball.track === '') return 'no_ball_track_id';
  return null;
}

function ineligible(rows, left, right) {
  if (!rows[left]?.raw || !rows[right]?.raw) return 'edge_or_unknown_anchor';
  for (let i = left; i <= right; i++) {
    const reason = labelIssue(rows[i]);
    if (reason) return reason;
  }
  const track = rows[left].image.balls[0].track;
  for (let i = left + 1; i <= right; i++) {
    if (rows[i].image.balls[0].track !== track) return 'ball_track_changes';
  }
  for (let i = left + 1; i < right; i++) {
    if (!rows[i].full) return 'missing_full_output';
  }
  return null;
}

function scoreGap(rows, left, right, displacement) {
  const start = rows[left].raw, end = rows[right].raw;
  const gap = {
    left: left + 1, right: right + 1, gap_frames: right - left - 1,
    left_raw: start, right_raw: end, anchor_displacement_px: displacement,
    step_px: displacement / (right - left), both: 0, full_only: 0, linear_only: 0, neither: 0, frames: [],
  };
  for (let i = left + 1; i < right; i++) {
    const w = (i - left) / (right - left);
    const linear = [(1 - w) * start[0] + w * end[0], (1 - w) * start[1] + w * end[1]];
    const { reference, full } = rows[i];
    const fullError = distance(full, reference.point), linearError = distance(linear, reference.point);
    const fullHit = fullError <= hitRadius, lineHit = linearError <= hitRadius;
    const verdict = fullHit ? (lineHit ? 'both' : 'full_only') : (lineHit ? 'linear_only' : 'neither');
    gap[verdict]++;
    gap.frames.push({ frame: i + 1, image_id: reference.id, reference: reference.point, full, linear,
      full_error_px: fullError, linear_error_px: linearError, verdict });
  }
  gap.full_minus_linear_hits = gap.full_only - gap.linear_only;
  gap.full_hits = gap.both + gap.full_only;
  gap.linear_hits = gap.both + gap.linear_only;
  return gap;
}

export function scoreClip(data, rule) {
  const { minGap, maxGap, maxStep } = validateRule(rule);
  const rows = data.frames;
  const summary = { gaps: 0, frames: 0, both: 0, full_only: 0, linear_only: 0, neither: 0,
    full_hits: 0, linear_hits: 0, full_win_gaps: 0, tied_gaps: 0, linear_win_gaps: 0 };
  const gaps = [], excluded = {};
  const selection = { eligibleGaps: 0, eligibleFrames: 0, filteredByLength: 0, filteredByStep: 0 };
  for (let cursor = 0; cursor < rows.length;) {
    // An absent raw key is unknown. Only an explicit null can belong to a gap.
    if (rows[cursor].raw !== null) { cursor++; continue; }
    const left = cursor - 1;
    while (cursor < rows.length && rows[cursor].raw === null) cursor++;
    const right = cursor, length = right - left - 1;
    const reason = ineligible(rows, left, right);
    if (reason) { excluded[reason] = (excluded[reason] ?? 0) + 1; continue; }
    selection.eligibleGaps++;
    selection.eligibleFrames += length;
    if (length < minGap || length > maxGap) { selection.filteredByLength++; continue; }
    const displacement = distance(rows[left].raw, rows[right].raw);
    if (maxStep !== null && displacement / (right - left) > maxStep) { selection.filteredByStep++; continue; }
    const gap = scoreGap(rows, left, right, displacement);
    gaps.push(gap);
    summary.gaps++;
    summary.frames += length;
    for (const cell of cells) summary[cell] += gap[cell];
    summary.full_hits += gap.full_hits;
    summary.linear_hits += gap.linear_hits;
    if (gap.full_minus_linear_hits > 0) summary.full_win_gaps++;
    else if (gap.full_minus_linear_hits < 0) summary.linear_win_gaps++;
    else summary.tied_gaps++;
  }
  return { summary, gaps, excluded, selection };
}
