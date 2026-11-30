// Two complete example works. They are the shared fixtures of the tests of the show, the pictures and
// the drafting route, and the pictures gallery and the library page may draw from them.
// Both are in the editable form a draft is stored in, and both pass finalizeSpec without errors
// (tests/show-specs.test.mjs keeps that true).
//
//   speedupSpec() - a model: one formula, two parameters, six kinds of picture, a nine-scene tour.
//   dosesSpec()   - reported results: the groups of a study as a named whole-number parameter.

export function speedupSpec() {
  return {
    title: 'Give a program eight cores: is it eight times faster?',
    question: 'If you give a program eight cores, does it run eight times faster?',
    intro: 'A quarter of this program has to run in order. The rest can be shared between processors.',
    view: 'generic',
    sources: [{ id: 'S1', kind: 'worked-example', title: 'A note on the speedup of a partly serial program', authors: 'Living Paper teaching note', year: '2026', url: '', locator: 'Equation 1', excerpt: '', excerptNote: '' }],
    assumptions: [{ id: 'A1', text: 'A fixed fraction of the work is serial; the rest is shared evenly, with no overhead.' }],
    parameters: [
      { name: 's', label: 'Serial fraction', unit: '', kind: 'real', min: 0, max: 1, step: 0.05, baseline: 0.25, note: '', assumptionIds: ['A1'] },
      { name: 'p', label: 'Processors', unit: '', kind: 'integer', min: 1, max: 64, step: '', baseline: 8, note: '', assumptionIds: [] },
    ],
    outputs: [
      { name: 'S', label: 'Speedup', unit: '×', expr: '1 / (s + (1 - s) / p)', primary: true, note: '', assumptionIds: ['A1'] },
      { name: 'lost', label: 'Speed lost to the serial part', unit: '×', expr: 'p - S', primary: false, note: '', assumptionIds: [] },
      { name: 'share', label: 'Share of the ideal speed', unit: '%', expr: '100 * S / p', primary: true, note: '', assumptionIds: [] },
    ],
    comparison: { output: 'lost', positive: 'slower than ideal', negative: 'faster than ideal', zero: 'exactly ideal' },
    claims: [
      { id: 'C1', text: 'With a quarter of the work serial, eight processors give a speedup below three.', quantifier: 'instance', predicate: 'S < 3', provenance: 'source', author: 'The note', scope: 's = 0.25, p = 8', sourceId: 'S1', quote: '', locator: 'Abstract', at: { s: 0.25, p: 8 }, expectedText: { S: '32/11' } },
      { id: 'C2', text: 'The speedup never exceeds one over the serial fraction.', quantifier: 'forall', predicate: 's == 0 or S <= 1 / s + 1e-9', provenance: 'adapter', author: 'The work author', scope: 'the whole domain', sourceId: 'S1', quote: '', locator: '' },
    ],
    baseline: { evidenceType: 'model-derivation', expected: {}, expectedText: { S: '32/11', share: '400/11' } },
    checkpoints: [{ id: 'K1', label: 'No serial work: the ideal case', sourceId: 'S1', inputs: { s: 0, p: 8 }, expectedText: { S: '8' } }],
    tolerance: { abs: '1e-9' },
    challenge: {
      prompt: 'Find how many processors it takes to reach a speedup of 3.5 when a quarter of the work is serial.',
      guessPrompt: 'Take a guess. With eight processors, this program runs…',
      guessOptions: [
        { label: 'eight times faster', when: 'near(S, 8, 0.01)' },
        { label: 'about five times faster', when: 'S >= 4 and S < 7.99' },
        { label: 'less than three times faster', when: 'S < 3' },
      ],
    },
    derivation: 'Take the time on one processor as 1. The serial part takes s and the rest takes (1 - s) / p.',
    license: 'A teaching note written for the tests of this application.',
    runner: { language: 'lp-expr', version: 1 },
    visuals: [
      { id: 'V1', kind: 'race', title: 'Who finishes the job first?', unit: 's', better: 'lower', items: [{ label: 'One processor', value: '100', icon: '🐢' }, { label: 'p processors', value: '100 / S', icon: '🚀' }] },
      { id: 'V2', kind: 'bars', title: 'Speedup: ideal and real', unit: '×', items: [{ label: 'Ideal', value: 'p', icon: '✨' }, { label: 'Real', value: 'S', icon: '💻' }], highlight: '2' },
      { id: 'V3', kind: 'dots', title: 'How much of the ideal speed is left', value: 'share', total: 100, filledLabel: 'kept', emptyLabel: 'lost' },
      { id: 'V4', kind: 'gauge', title: 'Speedup', unit: '×', value: 'S', min: '1', max: '64' },
      { id: 'V5', kind: 'balance', title: 'Kept against lost', unit: '×', items: [{ label: 'Kept', value: 'S', icon: '⚡' }, { label: 'Lost', value: 'lost', icon: '🧱' }] },
      { id: 'V6', kind: 'parts', title: 'Where the time goes', unit: '', items: [{ label: 'Serial part', value: 's' }, { label: 'Parallel part', value: '(1 - s) / p' }] },
    ],
    tour: {
      scenes: [
        { id: 'T1', kind: 'title', narration: 'Eight cores, eight times the speed? It sounds obvious. Let us check with a formula you can run yourself.' },
        { id: 'T2', kind: 'ask', narration: 'A quarter of this program must run in order. Take a guess. How much faster does it run on eight processors?' },
        { id: 'T3', kind: 'set', inputs: { s: 0.25, p: 8 }, view: 'V1', narration: 'Less than three times. The rocket shares the parallel part between eight processors, but the serial quarter still has to wait in line.' },
        { id: 'T4', kind: 'set', inputs: {}, view: 'V2', narration: 'Here is the gap. The ideal is eight. The real speedup is a little under three.' },
        { id: 'T5', kind: 'sweep', param: 'p', from: 1, to: 64, seconds: 6, view: 'auto', narration: 'Now watch what happens as we add processors, from one all the way to sixty-four.' },
        { id: 'T6', kind: 'set', inputs: { p: 64 }, view: 'V3', narration: 'With sixty-four processors only six dots in a hundred of the ideal speed are left.' },
        { id: 'T7', kind: 'sweep', param: 's', from: 0.25, to: 0, seconds: 5, view: 'V4', narration: 'The serial part is the brake. Shrink it to nothing and the needle runs all the way up.' },
        { id: 'T8', kind: 'claim', claimId: 'C2', narration: 'So the speedup can never pass one over the serial fraction. With a quarter serial, the limit is four.' },
        { id: 'T9', kind: 'handoff', narration: 'Your turn. Find how many processors it takes to reach a speedup of three and a half.' },
      ],
    },
  };
}

export function dosesSpec() {
  return {
    title: 'Does the higher dose help more?',
    question: 'Three groups took a placebo, a low dose or a high dose. Which group improved the most?',
    intro: 'The numbers below are the mean improvements the study reports for its three groups.',
    view: 'generic',
    sources: [{ id: 'S1', kind: 'original-research', title: 'A three-arm trial of a sleep aid', authors: 'R. Example and T. Sample', year: '2025', url: '', locator: 'Table 2', excerpt: '', excerptNote: '' }],
    assumptions: [{ id: 'A1', text: 'The values are the group means printed in Table 2; nothing is interpolated between groups.' }],
    parameters: [
      { name: 'g', label: 'Group', unit: '', kind: 'integer', min: 1, max: 3, step: '', baseline: 1, note: '', assumptionIds: ['A1'], choices: ['Placebo', 'Low dose', 'High dose'] },
    ],
    outputs: [
      { name: 'gain', label: 'Extra sleep per night', unit: 'min', expr: 'if(g == 1, 12, if(g == 2, 31, 34))', primary: true, note: '', assumptionIds: ['A1'] },
      { name: 'extra', label: 'Gain over the placebo', unit: 'min', expr: 'gain - 12', primary: true, note: '', assumptionIds: [] },
      { name: 'responders', label: 'People who slept at least 30 minutes longer', unit: 'of 100', expr: 'if(g == 1, 18, if(g == 2, 47, 52))', primary: false, note: '', assumptionIds: ['A1'] },
    ],
    comparison: { output: '', positive: '', negative: '', zero: '' },
    claims: [
      { id: 'C1', text: 'The high dose adds 22 minutes of sleep over the placebo.', quantifier: 'instance', predicate: 'near(extra, 22, 0.5)', provenance: 'source', author: 'R. Example and T. Sample', scope: 'the high-dose group', sourceId: 'S1', quote: '', locator: 'Table 2', at: { g: 3 }, expectedText: { extra: '22' } },
      { id: 'C2', text: 'Every treated group sleeps longer than the placebo group.', quantifier: 'forall', predicate: 'g == 1 or extra > 0', provenance: 'adapter', author: 'The work author', scope: 'all three groups', sourceId: 'S1', quote: '', locator: '' },
    ],
    baseline: { evidenceType: 'model-derivation', expected: {}, expectedText: { gain: '12', extra: '0' } },
    checkpoints: [
      { id: 'K1', label: 'Low dose, Table 2', sourceId: 'S1', inputs: { g: 2 }, expectedText: { gain: '31', responders: '47' } },
      { id: 'K2', label: 'High dose, Table 2', sourceId: 'S1', inputs: { g: 3 }, expectedText: { gain: '34', responders: '52' } },
    ],
    tolerance: { abs: '0.5' },
    challenge: {
      prompt: 'Compare the low and the high dose. Is the step from low to high as large as the step from placebo to low?',
      guessPrompt: 'Take a guess. Compared with the low dose, the high dose adds…',
      guessOptions: [
        { label: 'a lot more sleep', when: 'false' },
        { label: 'only a little more', when: 'true' },
      ],
    },
    derivation: 'Each value is read from Table 2. The gain over the placebo is the group mean minus 12 minutes.',
    license: 'A made-up study written for the tests of this application.',
    runner: { language: 'lp-expr', version: 1 },
    visuals: [
      { id: 'V1', kind: 'bars', title: 'Extra sleep per night', unit: 'min', highlight: 'g', items: [{ label: 'Placebo', value: '12', icon: '💤' }, { label: 'Low dose', value: '31', icon: '💊' }, { label: 'High dose', value: '34', icon: '💊' }] },
      { id: 'V2', kind: 'dots', title: 'Who slept at least 30 minutes longer', value: 'responders', total: 100, icon: '🙂', filledLabel: 'people did', emptyLabel: 'did not' },
      { id: 'V3', kind: 'steps', title: 'How the trial went', items: [{ label: 'Recruit', note: '300 adults who sleep badly' }, { label: 'Randomise', note: 'three groups of 100' }, { label: 'Four weeks', note: 'a tablet every evening' }, { label: 'Measure', note: 'sleep time from a wrist tracker' }] },
    ],
    tour: {
      scenes: [
        { id: 'T1', kind: 'title', narration: 'Three hundred poor sleepers, three tablets. Did the stronger tablet buy more sleep?' },
        { id: 'T2', kind: 'set', inputs: {}, view: 'V3', narration: 'First, how the trial went. People were split into three groups at random and wore a tracker for four weeks.' },
        { id: 'T3', kind: 'ask', narration: 'Take a guess. Compared with the low dose, how much more does the high dose add?' },
        { id: 'T4', kind: 'sweep', param: 'g', from: 1, to: 3, seconds: 5, view: 'V1', narration: 'Here are the three groups in turn: placebo, low dose, high dose.' },
        { id: 'T5', kind: 'set', inputs: { g: 3 }, view: 'V2', narration: 'In the high-dose group, fifty-two people in a hundred slept at least half an hour longer.' },
        { id: 'T6', kind: 'claim', claimId: 'C1', narration: 'The paper reports twenty-two minutes more than the placebo for the high dose, and the numbers agree.' },
        { id: 'T7', kind: 'handoff', narration: 'Your turn. Step through the groups and compare the jump from placebo to low with the jump from low to high.' },
      ],
    },
  };
}
