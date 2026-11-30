import test from 'node:test';
import assert from 'node:assert/strict';
import * as reading from '../public/core/reading.js';
import { evaluate, parse } from '../public/core/expr.js';
import { finalizeSpec, execute } from '../public/core/model.js';

const make = (pages) => reading.paperStory({
  fileName: 'untitled-upload.pdf', author: 'Fixture authors', pages: pages.length, getText: (n) => pages[n - 1],
});
const scene = (story, kind) => story.scenes.find((s) => s.kind === kind);

test('an unseen model becomes a slider using the complete printed expression and its own variables', async () => {
  const story = await make(['Light from a glass bead\nAbstract\nWe study the intensity of light returned by a glass bead.',
    'Methods\nWe illuminated the bead at several powers.\nL = 2 × q² + 3\nResults\nThe brightness increased with illumination.']);
  const model = scene(story, 'equation');
  assert.ok(model, 'an executable equation from the uploaded paper');
  assert.equal(model.page, 2);
  assert.equal(model.output, 'L');
  assert.deepEqual(model.variables, ['q']);
  assert.equal(evaluate(parse(model.expr), { q: 4 }), 35);
  assert.equal(model.quote, 'L = 2 × q² + 3');
  assert.equal(story.title, 'Light from a glass bead');
});

test('a reported comparison preserves its sign, unit, direction and original page', async () => {
  const q = 'Cooling changed the temperature from −2.5 °C to −7.5 °C.';
  const story = await make(['Thermal behavior of porous ice\nAbstract\nWe study cooling in a porous chamber.', 'Results\n' + q]);
  const pair = scene(story, 'comparison');
  assert.ok(pair, 'a prediction from the two actual measurements');
  assert.deepEqual([pair.first, pair.second, pair.unit, pair.page, pair.quote], [-2.5, -7.5, '°C', 2, q]);
  assert.deepEqual([pair.firstText, pair.secondText], ['−2.5', '−7.5']);
});

test('incompatible measurements, a reference list and partial equations cannot produce an experiment', async () => {
  const story = await make(['Waiting times in a clinic\nMethods\nWe recorded the length of the visits.\nK = x + 1 + ∫f(x)dx\nResults\nThe report compares 4 hours versus 12 patients.',
    'References\nOther researchers reported a change from 15 mm to 38 mm.\nR = 3 * t']);
  assert.equal(scene(story, 'equation'), undefined);
  assert.equal(scene(story, 'comparison'), undefined);
});

test('a qualitative study gets a playable source question and a page-by-page term explorer', async () => {
  const pages = ['Learning in shared gardens\nAbstract\nThis study examines how gardeners exchange knowledge.',
    'Methods\nWe interviewed gardeners about their weekly routines.',
    'Findings\nGardeners described mentorship as the foundation of the garden community. Mentorship helped newcomers find tools.'];
  const story = await make(pages);
  const recall = scene(story, 'recall');
  assert.ok(recall && recall.choices.length >= 2);
  assert.ok(recall.choices.includes(recall.answer) && recall.quote.includes(recall.answer));
  assert.ok(pages[recall.page - 1].includes(recall.quote));
  const terms = scene(story, 'explore');
  assert.ok(terms, 'adjustable exploration without a quantitative model');
  const gardeners = terms.terms.find((t) => t.word.toLowerCase() === 'gardeners');
  assert.deepEqual(gardeners.counts, [1, 1, 1]);
});

test('image-only PDFs open an interactive page lens and long issues have a bounded, identified sample', async () => {
  const story = await make(Array(400).fill(''));
  assert.ok(scene(story, 'image'));
  assert.ok(story.sampled.length <= 32);
  assert.equal(story.sampled[0], 1);
  assert.equal(story.sampled.at(-1), 400);
  assert.equal(scene(story, 'equation'), undefined);
});

test('a new empirical paper turns a labelled result table into discrete selectable observations', async () => {
  const story = await make(['Canopy cover\nAbstract. We compared restoration plots beside the stream.',
    'Results\nTable 2. Observed coverage by site.\nSite   Canopy cover (%)\nMarsh   31.5\nGrove   68.0\nHeath   52.5']);
  const table = scene(story, 'table');
  assert.ok(table, 'the printed table can be explored without fitting a model');
  assert.deepEqual(table.columns, ['Site', 'Canopy cover (%)']);
  assert.deepEqual(table.values, [31.5, 68, 52.5]);
  assert.deepEqual(table.rows[1], ['Grove', '68.0']);
  assert.equal(table.page, 2);
  assert.equal(scene(story, 'opening').quote, 'We compared restoration plots beside the stream.');
});

test('a model with labelled table inputs starts at an observed row and carries independent printed checks into the studio', async () => {
  const story = await make(['Pump pressure\nAbstract. We examined pressure under a variable flow.\nMethods\nP = 2 * q + 3',
    'Results\nTable 1. Measured pressure.\nFlow q   Pressure P\n4   11.0\n8   19.0\n10   24.0']);
  const eq = scene(story, 'equation');
  assert.equal(eq.initial.q, 4);
  assert.deepEqual(eq.controls.q.values, [4, 8, 10]);
  assert.deepEqual(eq.labels, { q: 'Flow q', P: 'Pressure P' });
  const binding = { fileName: 'pump.pdf', sha256: 'a'.repeat(64), pages: 2 };
  const { spec, errors } = finalizeSpec(reading.equationDraft(story, binding));
  assert.deepEqual(errors, []);
  assert.equal(spec.parameters[0].baseline, 4);
  assert.equal(spec.parameters[0].label, 'Flow q');
  assert.equal(spec.baseline.expected.P, 11);
  assert.equal(spec.checkpoints.at(-1).expected.P, 24);
  assert.equal(execute(spec, { q: 10 }).outputs.P, 23);
  assert.equal(spec.tour.scenes.find((s) => s.kind === 'page').page, 1);
});

test('an equation visibly continued on the next line is not executed as a shorter expression', async () => {
  const story = await make(['Elastic bands\nAbstract. We examined repeat loading in several elastic bands.\nMethods\nF = 2 * x\n + q\nResults\nThe bands showed repeatable stiffness.']);
  assert.equal(scene(story, 'equation'), undefined);
});

test('parenthesised numbers in expressions are retained and unknown functions cannot become variables', async () => {
  const printed = await make(['Trial results\nMethods\nY = x + (2)']);
  const model = scene(printed, 'equation');
  assert.ok(model);
  assert.equal(evaluate(parse(model.expr), { x: 3 }), 5);
  const numbered = scene(await make(['Trial results\nMethods\nY = x + (2).   (7)']), 'equation');
  assert.equal(evaluate(parse(numbered.expr), { x: 3 }), 5);
  assert.equal(scene(await make(['Trial results\nMethods\nY = unknown(2)']), 'equation'), undefined);
});

test('an explicitly ordered method becomes a step animation with its original passages', async () => {
  const story = await make(['Seed dormancy\nAbstract. We asked how long seeds remain viable in field conditions.',
    'Methods\nFirst, we soaked the seeds in water. Next, we cooled the trays overnight. Finally, we counted the emerging shoots.']);
  const steps = scene(story, 'sequence');
  assert.ok(steps);
  assert.deepEqual(steps.steps.map((s) => s.page), [2, 2, 2]);
  assert.equal(steps.steps[1].quote, 'Next, we cooled the trays overnight.');
});

test('a chapter with a wrapped title opens under its subject and skips the chapter number', async () => {
  const story = await make(['Chapter 8\nTiming and Temperature in\nTidal Pools\nFrom the book Field Ecology.\nAbstract\nWe compared tidal pools across two seasons.']);
  assert.equal(story.title, 'Timing and Temperature in Tidal Pools');
});

test('a failed page text layer leaves the other source-linked scenes usable', async () => {
  const story = await reading.paperStory({ fileName: 'field-notes.pdf', pages: 3, getText(n) {
    if (n === 2) throw new Error('Damaged font');
    return n === 1 ? 'Field notes\nAbstract\nWe study how water moves through soil.' : 'Results\nWater rose from 12 mm to 24 mm.';
  } });
  assert.deepEqual(story.sampled, [1, 3]);
  assert.equal(scene(story, 'comparison').page, 3);
});
