// Papers, drafts and tours: the pure logic behind "drop a PDF, get a playable living paper".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPdf } from './pdftext.mjs';
import { finalizeSpec, execute, baselineInputs, verifyTargets, overallStatus, diffSpecs } from '../public/core/model.js';
import { DRAFT_SCHEMA, DRAFT_INSTRUCTIONS, draftingKit, parseDraft, draftToSpec, checkQuotes, normalizeForMatch, quoteTargets } from '../public/core/draft.js';
import { sceneMs, narrationMs, tourSeconds, tourLengthText, inputsBefore, inputsAfter, sweepValue, pageLabel, sceneWaits } from '../public/core/tour.js';
import { braessTemplate } from '../public/core/templates.js';
import { readingScenes } from '../public/core/reading.js';
import { locateQuote } from '../public/ui/pdf.js';
import { branchSpec } from '../public/core/records.js';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'e2e', 'fixtures');
const paper = await readPdf(path.join(FIX, 'mini-paper.pdf'));
const draftText = await fs.readFile(path.join(FIX, 'mini-paper.draft.json'), 'utf8');
const paperFile = { fileName: 'mini-paper.pdf', sha256: paper.sha256, pages: paper.pageCount };
const getPageText = async (n) => paper.pages[n - 1];

test('a local reading tour draws short passages directly from the PDF text layer', async () => {
  const scenes = await readingScenes(paper.pageCount, getPageText);
  assert.deepEqual(scenes.map((s) => s.page), [1, 2]);
  for (const scene of scenes) {
    assert.equal(scene.kind, 'page');
    assert.ok(scene.quote.length >= 30 && scene.quote.length <= 180);
    assert.equal(scene.narration, scene.quote);
    assert.ok(normalizeForMatch(await getPageText(scene.page)).includes(normalizeForMatch(scene.quote)));
  }
});

test('a long scan gets a bounded page tour with page numbers and no invented excerpts', async () => {
  const visited = [];
  const scenes = await readingScenes(400, async (n) => { visited.push(n); return ''; });
  assert.equal(visited.length, 4);
  assert.equal(new Set(visited).size, 4);
  assert.equal(visited[0], 1);
  assert.equal(visited.at(-1), 400);
  assert.ok(scenes.every((s) => !s.quote && s.narration.includes(String(s.page))));
});

test('a reader branch preserves the opening conditions of the author’s spoken tour', () => {
  const parent = finalizeSpec(braessTemplate()).spec;
  const inputs = { N: 2000 };
  const child = branchSpec(parent, { inputs, outputs: execute(parent, inputs).outputs });
  assert.deepEqual(child.errors, []);
  assert.deepEqual(baselineInputs(child.spec), inputs);
  assert.deepEqual(inputsBefore(child.spec.tour, 0, inputs), { N: 4000 });
});

test('the fixture paper is the two-page PDF the tests expect', () => {
  assert.equal(paper.pageCount, 2);
  assert.equal(paper.sha256, '9ba8e8cfd86a136c60ebc3b7369d0fb812c8469a46484a75143cc0751b38c9e3');
  assert.match(paper.pages[0], /A note on the idealised speedup/);
  assert.match(paper.pages[1], /Table 1/);
});

test('the draft schema is a strict, non-recursive JSON schema', () => {
  const walk = (node, depth = 0) => {
    assert.ok(depth < 8, 'schema is shallow');
    if (node.type === 'object') {
      assert.equal(node.additionalProperties, false);
      assert.deepEqual([...node.required].sort(), Object.keys(node.properties).sort(), 'every property is required');
      Object.values(node.properties).forEach((p) => walk(p, depth + 1));
    }
    if (node.type === 'array') walk(node.items, depth + 1);
    for (const banned of ['minimum', 'maximum', 'minLength', 'maxLength', 'multipleOf', '$ref']) assert.ok(!(banned in node), `no ${banned}`);
  };
  walk(DRAFT_SCHEMA);
  assert.match(DRAFT_INSTRUCTIONS, /counted from the first page of the PDF file/);
  assert.match(DRAFT_INSTRUCTIONS, /Never invent a formula, a number or a quote/);
  assert.match(DRAFT_INSTRUCTIONS, /"data": the paper reports measured or simulated results/);
  assert.match(DRAFT_INSTRUCTIONS, /near, if/);
  const kit = draftingKit({ fileName: 'x.pdf', pages: 2 });
  assert.match(kit, /Import a draft file/);
  assert.ok(kit.includes('"additionalProperties": false'));
});

test('a draft turns into a spec that validates, binds the paper and reproduces the printed numbers', () => {
  const { spec: draftSpec, notes } = draftToSpec(draftText, paperFile);
  assert.equal(notes.length, 2);
  const { spec, errors } = finalizeSpec(draftSpec);
  assert.deepEqual(errors, []);
  assert.deepEqual(spec.paper, { sourceId: 'S1', fileName: 'mini-paper.pdf', sha256: paper.sha256, pages: 2, printedPageOffset: 0, quoteCheck: null });
  assert.equal(spec.sources[0].excerptPage, 1);
  assert.equal(spec.claims[0].quotePage, 1);
  assert.equal(spec.tolerance.abs, 0.0005);
  assert.deepEqual(baselineInputs(spec), { s: 0.25, p: 8 });
  assert.equal(spec.tour.scenes.length, 8);
  assert.deepEqual(spec.tour.scenes.map((s) => s.kind), ['title', 'page', 'ask', 'set', 'sweep', 'claim', 'page', 'handoff']);
  assert.deepEqual(spec.tour.scenes[3].inputs, { s: 0.25, p: 8 });
  assert.deepEqual([spec.tour.scenes[4].param, spec.tour.scenes[4].from, spec.tour.scenes[4].to, spec.tour.scenes[4].seconds], ['p', 8, 64, 6]);

  // the numbers the paper prints to three decimals reproduce within half a unit of the last digit
  const targets = [{ target: { type: 'baseline', id: 'baseline', label: 'Baseline' }, inputs: baselineInputs(spec), expected: spec.baseline.expected }];
  for (const k of spec.checkpoints) targets.push({ target: { type: 'checkpoint', id: k.id, label: k.id }, inputs: k.inputs, expected: k.expected });
  const items = verifyTargets(spec, targets);
  assert.equal(overallStatus(items), 'consistent');
  assert.ok(Math.abs(execute(spec, { s: 0.25, p: 8 }).outputs.S - 32 / 11) < 1e-12);
  // with the default exact tolerance the printed, rounded values would not pass: the tolerance matters
  const exact = structuredClone(spec);
  exact.tolerance.abs = 1e-9;
  assert.equal(overallStatus(verifyTargets(exact, targets)), 'mismatch');
});

test('a draft wrapped in prose or a code fence is still read; a non-draft is refused with a reason', () => {
  const wrapped = `Here is the draft you asked for:\n\`\`\`json\n${draftText}\n\`\`\`\nLet me know if you need changes.`;
  assert.equal(parseDraft(wrapped).title, JSON.parse(draftText).title);
  assert.throws(() => parseDraft('no json here'), /No JSON object/);
  assert.throws(() => parseDraft('{"title": "x"}'), /missing: question, sources/);
  assert.throws(() => parseDraft('{"title": 1, "question": 2, "sources": {}, "assumptions": [], "parameters": [], "outputs": [], "claims": [], "baseline_expected": [], "checkpoints": [], "guess_options": [], "tour": [], "notes_for_author": []}'), /"sources" in the draft must be a list/);
  assert.throws(() => parseDraft('{ broken'), /No JSON object|not valid JSON/);
});

test('a draft with a formula the interpreter refuses is caught on the formula field, not executed', () => {
  const d = JSON.parse(draftText);
  d.outputs[1].expr = 'Math.pow(T, -1)';
  d.claims[1].predicate = 'S =< 1/s';
  const { errors } = finalizeSpec(draftToSpec(d, paperFile).spec);
  assert.match(errors.find((e) => e.path === 'outputs.1.expr').message, /Unrecognised character "\."/);
  assert.ok(errors.some((e) => e.path === 'claims.1.predicate'));
});

test('quote check: every excerpt of the fixture draft is found on the page it names', async () => {
  const { spec } = finalizeSpec(draftToSpec(draftText, paperFile).spec);
  assert.equal(quoteTargets(spec).length, 5);
  const r = await checkQuotes(spec, paper.pageCount, getPageText);
  assert.deepEqual([r.total, r.found, r.moved, r.missing, r.short], [5, 5, 0, 0, 0]);
  assert.deepEqual(r.items.map((i) => i.foundPage), [1, 1, 1, 1, 2]);
});

test('quote check: a wrong page is reported as moved, an invented sentence as missing', async () => {
  const d = JSON.parse(draftText);
  d.claims[0].quote_page = 2;
  d.claims[1].quote = 'The speedup grows without bound as processors are added.';
  d.tour[6].quote = 'Speedup S';
  d.sources[0].excerpt_page = 0;
  const { spec } = finalizeSpec(draftToSpec(d, paperFile).spec);
  const r = await checkQuotes(spec, paper.pageCount, getPageText);
  const by = Object.fromEntries(r.items.map((i) => [i.path, i]));
  assert.deepEqual([by['claims.0.quote'].status, by['claims.0.quote'].foundPage], ['moved', 1]);
  assert.deepEqual([by['claims.1.quote'].status, by['claims.1.quote'].foundPage], ['missing', null]);
  assert.equal(by['tour.scenes.6.quote'].status, 'short');
  assert.deepEqual([by['sources.0.excerpt'].status, by['sources.0.excerpt'].foundPage], ['moved', 1], 'no page given: found, and the page is suggested');
  assert.deepEqual([r.found, r.moved, r.missing, r.short], [1, 2, 1, 1]);
});

test('matching survives line breaks, hyphenation, ligatures and curly quotes', () => {
  assert.equal(normalizeForMatch('conges-\ntion  “ﬁxed” Work'), normalizeForMatch('congestion "fixed" work'));
  assert.equal(normalizeForMatch('1/s — never'), '1/snever');
});

test('the receipt and the highlighted page agree on signs, inequalities, decimals and units', async () => {
  const lines = ['The conges-', 'tion limit was −2.05% at p < 0.05'];
  const page = lines.join('\n');
  const layout = { items: lines.map((str, i) => ({ str, eol: true, x: 10, y: i * 20, w: str.length * 6, h: 12 })) };
  const exact = 'The congestion limit was -2.05% at p < 0.05';
  for (const [quote, matches] of [
    [exact, true], ['-2.05% at p < 0.05', true], ['2.05% at p < 0.05', false],
    [exact.replace(' < ', ' > '), false], [exact.replace('0.05', '005'), false],
    [exact.replace('-2.05%', '2.05%'), false], [exact.replace('%', ''), false],
    [exact.replace('0.05', '0.0'), false],
  ]) {
    const spec = { sources: [{ id: 'S', excerpt: quote, excerptPage: 1 }] };
    const receipt = await checkQuotes(spec, 1, () => page);
    assert.equal(receipt.found === 1, matches, quote);
    assert.equal(!!locateQuote(layout, quote), matches, quote);
  }
  assert.equal(locateQuote(layout, exact).length, 2);
});

test('a partial-line highlight uses the advances of the printed glyphs', () => {
  const layout = { items: [{ str: 'iiii WWWWWWWWWWWW', font: 'F', x: 0, y: 0, w: 103, h: 10 }] };
  const widths = new Map([['F', new Map([['i', 1], [' ', 3], ['W', 8]])]]);
  const [box] = locateQuote(layout, 'WWWWWWWWWWWW', widths);
  assert.equal(box.x, 7);
  assert.equal(box.w, 96);
});

test('a numbered section after a sentence can be highlighted without dropping a decimal prefix', async () => {
  const quote = '8.1 Traffic at Equilibrium';
  const page = 'The first model describes traffic.\n' + quote + '\nThe parameter was .81 units.';
  const layout = { items: page.split('\n').map((str, i) => ({ str, eol: true, x: 5, y: i * 20, w: 120, h: 10 })) };
  const receipt = await checkQuotes({ sources: [{ id: 'S', excerpt: quote, excerptPage: 1 }] }, 1, () => page);
  assert.equal(receipt.found, 1);
  assert.equal(locateQuote(layout, quote)[0].y, 20);
  assert.equal(locateQuote(layout, '81 units', undefined, 3), null);
});

test('tour validation: each problem is reported on the scene field it belongs to', () => {
  const base = draftToSpec(draftText, paperFile).spec;
  const broken = structuredClone(base);
  broken.tour.scenes[1].page = 3;
  broken.tour.scenes[3].inputs.p = 99;
  broken.tour.scenes[4].param = 'q';
  broken.tour.scenes[4].to = 8;
  broken.tour.scenes[5].claimId = 'C9';
  broken.tour.scenes[0].narration = '';
  broken.tour.scenes[7].kind = 'explode';
  const at = (path) => finalizeSpec(broken).errors.find((e) => e.path === path)?.message ?? '';
  assert.match(at('tour.scenes.1.page'), /only has 2 pages/);
  assert.match(at('tour.scenes.3.inputs.p'), /p = 99 is outside the domain/);
  assert.match(at('tour.scenes.4.param'), /Choose the parameter to sweep/);
  assert.match(at('tour.scenes.5.claimId'), /Choose the claim/);
  assert.match(at('tour.scenes.0.narration'), /Write what the narrator says/);
  assert.match(at('tour.scenes.7.kind'), /Choose what this scene shows/);

  const noPaper = structuredClone(base);
  delete noPaper.paper;
  assert.match(finalizeSpec(noPaper).errors.find((e) => e.path === 'tour.scenes.1.page').message, /Bind the paper PDF first/);
  const noGuess = structuredClone(base);
  noGuess.challenge.guessOptions = [];
  assert.match(finalizeSpec(noGuess).errors.find((e) => e.path === 'tour.scenes.2.kind').message, /at least two guess options/);
  const badPaper = structuredClone(base);
  badPaper.paper.sha256 = 'not-a-digest';
  assert.match(finalizeSpec(badPaper).errors.find((e) => e.path === 'paper.sha256').message, /SHA-256/);
});

test('tour timing and state', () => {
  const { spec } = finalizeSpec(draftToSpec(draftText, paperFile).spec);
  const { tour } = spec;
  assert.ok(narrationMs('one two three') >= 2200);
  assert.ok(sceneMs(tour.scenes[4]) >= 6600, 'a six-second sweep takes at least six seconds');
  assert.ok(sceneWaits(tour.scenes[2]) && sceneWaits(tour.scenes[7]) && !sceneWaits(tour.scenes[4]));
  const secs = tourSeconds(tour);
  assert.ok(secs > 40 && secs < 120, `tour length ${secs}s`);
  assert.match(tourLengthText(tour), /^about (1 minute|\d+ seconds|2 minutes)$/);

  const baseline = baselineInputs(spec);
  assert.deepEqual(inputsBefore(tour, 0, baseline), { s: 0.25, p: 8 });
  assert.deepEqual(inputsAfter(tour, 4, baseline), { s: 0.25, p: 64 }, 'after the sweep the swept parameter stays at its end value');
  assert.deepEqual(inputsBefore(tour, 7, baseline), { s: 0.25, p: 64 });

  const p = spec.parameters[1];
  assert.equal(sweepValue(p, 8, 64, 0), 8);
  assert.equal(sweepValue(p, 8, 64, 1), 64);
  for (let t = 0; t <= 1; t += 0.05) assert.ok(Number.isInteger(sweepValue(p, 8, 64, t)), 'a whole-number parameter only takes whole values');
  const s = spec.parameters[0];
  const mid = sweepValue(s, 0, 1, 0.5);
  assert.ok(mid > 0.4 && mid < 0.6);
  assert.equal(pageLabel(spec.paper, 2), 'page 2 of the PDF');
  assert.equal(pageLabel({ printedPageOffset: 228 }, 2), 'p. 230 (page 2 of the PDF)');
});

test('a spec published before papers and tours existed passes through validation unchanged', () => {
  const template = braessTemplate();
  delete template.paper;
  delete template.tour;
  for (const s of template.sources) delete s.excerptPage;
  for (const c of template.claims) delete c.quotePage;
  const once = finalizeSpec(template).spec;
  assert.ok(!('paper' in once) && !('tour' in once));
  assert.ok(once.sources.every((s) => !('excerptPage' in s)) && once.claims.every((c) => !('quotePage' in c)));
  assert.equal(JSON.stringify(finalizeSpec(once).spec), JSON.stringify(once));
});

test('version diff reports a bound paper and a changed tour', () => {
  const a = finalizeSpec(draftToSpec(draftText, paperFile).spec).spec;
  const b = structuredClone(a);
  b.tour.scenes.pop();
  const items = diffSpecs(a, b).filter((i) => i.section === 'Paper and tour');
  assert.deepEqual(items.map((i) => i.kind), ['same', 'changed']);
  assert.match(items[1].text, /8 → 7 scenes/);
  const c = structuredClone(a);
  delete c.paper;
  delete c.tour;
  assert.match(diffSpecs(c, a).find((i) => i.section === 'Paper and tour' && /Bound paper file/.test(i.text)).text, /mini-paper\.pdf/);
});
