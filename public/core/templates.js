// Template for the first work: the traffic experiment "Add a road to the city: who gets home sooner?"
// This is the starting draft behind "New from the first-work template" in the studio. It only becomes a
// release after an author signs it, previews it and runs the baseline.
// The excerpts were checked against the sources: the captions of Figures 8.1 and 8.2 in the textbook
// (pp. 230 and 232) and the abstract of the English translation of Braess's paper.
import { RUNNER } from './expr.js';

export function braessTemplate() {
  return {
    title: 'Add a road to the city: who gets home sooner?',
    question: 'If you could build this road for free, would everyone get home faster?',
    intro: 'Every morning 4,000 cars drive from A (the suburbs) to B (downtown). There are two routes: the upper route through C, or the lower route through D. You can now open a shortcut between C and D that takes no time at all.',
    view: 'braess-network',
    sources: [
      {
        id: 'S1', kind: 'original-research',
        title: 'On a Paradox of Traffic Planning (English translation of "Über ein Paradoxon aus der Verkehrsplanung")',
        authors: 'Dietrich Braess; translated by Anna Nagurney and Tina Wakolbinger',
        year: '1968 (German original) / 2005 (translation)',
        url: 'https://doi.org/10.1287/trsc.1050.0127',
        locator: 'Abstract of the translation; Transportation Science 39(4), pp. 446–450',
        excerpt: 'may cause a redistribution of the traffic that results in longer individual running times',
        excerptNote: 'Only one short phrase from the abstract is carried. The full text belongs to the publisher; follow the link to read it.',
      },
      {
        id: 'S2', kind: 'worked-example',
        title: 'Networks, Crowds, and Markets: Reasoning about a Highly Connected World, Chapter 8, "Modeling Network Traffic using Game Theory"',
        authors: 'David Easley and Jon Kleinberg',
        year: '2010',
        url: 'https://www.cs.cornell.edu/home/kleinber/networks-book/networks-book-ch08.pdf',
        locator: '§8.1–8.2; Figure 8.1 (p. 230) and Figure 8.2 (p. 232)',
        excerpt: 'the travel time at equilibrium is now 80 minutes',
        excerptPage: 4,
        excerptNote: 'The excerpt is from the caption of Figure 8.2 (p. 232). The 65 minutes without the shortcut is in the caption of Figure 8.1 (p. 230). Only the necessary excerpt is carried; the full chapter is in the preprint the authors publish at the link.',
      },
      {
        id: 'S3', kind: 'teaching-variant',
        title: 'Teaching variants of this work: traffic volumes other than 4,000',
        authors: 'The work author (recomputed with the network and route-choice assumptions of S2)',
        year: '',
        url: '',
        locator: 'Not in the textbook; every value can be recomputed inside this work',
        excerpt: '',
        excerptNote: 'The textbook only works out the case of 4,000 cars. Travel times at other volumes are recomputed here with the same model, and the work author is responsible for them.',
      },
    ],
    assumptions: [
      { id: 'A1', text: 'Network: there are two routes from A to B, A→C→B and A→D→B. A→C and D→B are congestible roads that take x/100 minutes when x cars use them. C→B and A→D do not depend on traffic and always take 45 minutes.' },
      { id: 'A2', text: 'Shortcut: once open, it adds a one-way road C→D that takes 0 minutes regardless of traffic.' },
      { id: 'A3', text: 'Route choice: every driver picks the route that is fastest for themselves. What is compared is the travel time at equilibrium, when no one can get there sooner by switching route alone.' },
      { id: 'A4', text: 'Domain: the total traffic N is 100, 200, …, 4000 cars. In this range a congestible road takes at most 40 minutes even if it carries all the traffic, which is less than the 45 minutes of a fixed road, so once the shortcut is open everyone drives A→C→D→B.' },
    ],
    parameters: [
      { name: 'N', label: 'Total traffic', unit: 'cars', kind: 'integer', min: 100, max: 4000, step: 100, baseline: 4000, assumptionIds: ['A4'], note: 'Number of cars driving from A to B in the morning rush.' },
    ],
    outputs: [
      { name: 'x_old', label: 'No shortcut: cars on each congestible road', unit: 'cars', expr: 'N/2', assumptionIds: ['A1', 'A3'], note: 'The two routes are symmetric, so at equilibrium half the cars take each.', primary: false },
      { name: 'c_old', label: 'No shortcut: time on a congestible road', unit: 'min', expr: 'x_old/100', assumptionIds: ['A1'], note: '', primary: false },
      { name: 'T_old', label: 'No shortcut: travel time per driver', unit: 'min', expr: 'c_old + 45', assumptionIds: ['A1', 'A3'], note: 'One congestible road plus one fixed road. Equivalent to 45 + N/200.', primary: true },
      { name: 'x_new', label: 'Shortcut open: cars on each congestible road', unit: 'cars', expr: 'N', assumptionIds: ['A2', 'A3', 'A4'], note: 'Everyone drives A→C→D→B, so both congestible roads carry all the traffic.', primary: false },
      { name: 'c_new', label: 'Shortcut open: time on a congestible road', unit: 'min', expr: 'x_new/100', assumptionIds: ['A1'], note: '', primary: false },
      { name: 'T_new', label: 'Shortcut open: travel time per driver', unit: 'min', expr: 'c_new + 0 + c_new', assumptionIds: ['A1', 'A2', 'A3', 'A4'], note: 'Two congestible roads plus the shortcut that takes 0 minutes. Equivalent to 2N/100.', primary: true },
      { name: 'delta', label: 'Change after adding the road (new − old)', unit: 'min', expr: 'T_new - T_old', assumptionIds: [], note: 'A positive value means slower. Equivalent to 3N/200 − 45.', primary: true },
      { name: 'T_back', label: 'Shortcut open: time for one driver who switches back to an old route', unit: 'min', expr: 'c_new + 45', assumptionIds: ['A1', 'A3'], note: 'Equilibrium check: this is never less than T_new, so no one wants to switch back alone.', primary: false },
    ],
    comparison: { output: 'delta', positive: 'the new road makes everyone slower', negative: 'the new road makes everyone faster', zero: 'exact tie' },
    claims: [
      {
        id: 'C1', quantifier: 'exists', predicate: 'delta > 0', provenance: 'source',
        text: 'In a road network where every driver picks their own fastest route, extending the network can make the travel time longer for everyone.',
        scope: 'The paper speaks about road networks in general and gives an example with different numbers. This work only tests "there is such a case" inside the four-node textbook network, for N from 100 to 4000.',
        author: 'Dietrich Braess', sourceId: 'S1',
        quote: 'may cause a redistribution of the traffic that results in longer individual running times',
        locator: 'Abstract of the translation',
        at: null, expected: null, expectedText: null,
      },
      {
        id: 'C2', quantifier: 'instance', predicate: 'delta > 0', provenance: 'source',
        text: 'Textbook example: with 4,000 cars, opening the shortcut changes the equilibrium travel time of every driver from 65 minutes to 80 minutes.',
        scope: 'Only this one example: N = 4000.',
        author: 'David Easley and Jon Kleinberg', sourceId: 'S2',
        quote: 'the travel time at equilibrium is now 80 minutes',
        quotePage: 4,
        locator: 'Caption of Figure 8.2, p. 232; the 65 minutes is in the caption of Figure 8.1, p. 230',
        at: { N: 4000 }, expectedText: { T_old: '65', T_new: '80' }, expected: { T_old: 65, T_new: 80 },
      },
    ],
    baseline: { evidenceType: 'model-derivation', expectedText: { T_old: '65', T_new: '80', delta: '15' }, expected: { T_old: 65, T_new: 80, delta: 15 } },
    checkpoints: [
      { id: 'K1', label: 'just above the turning point', sourceId: 'S3', inputs: { N: 3100 }, expectedText: { T_old: '60.5', T_new: '62', delta: '1.5' } },
      { id: 'K2', label: 'tie', sourceId: 'S3', inputs: { N: 3000 }, expectedText: { T_old: '60', T_new: '60', delta: '0' } },
      { id: 'K3', label: 'just below the turning point', sourceId: 'S3', inputs: { N: 2900 }, expectedText: { T_old: '59.5', T_new: '58', delta: '-1.5' } },
      { id: 'K4', label: 'the road helps', sourceId: 'S3', inputs: { N: 2000 }, expectedText: { T_old: '55', T_new: '40', delta: '-15' } },
    ],
    tolerance: { abs: '1e-9' },
    challenge: {
      prompt: 'Can you find a traffic volume where the shortcut really does help everyone?',
      guessPrompt: 'Take a guess. Once the shortcut opens, each of these 4,000 drivers will…',
      guessOptions: [
        { label: 'get home sooner', when: 'delta < 0' },
        { label: 'see no difference', when: 'delta == 0' },
        { label: 'get home later', when: 'delta > 0' },
      ],
    },
    derivation: [
      '1. No shortcut. The two routes are symmetric, so at equilibrium N/2 cars take each, and every driver needs T_old = (N/2)/100 + 45 = 45 + N/200.',
      '2. Shortcut open. As long as N ≤ 4000, a congestible road takes N/100 ≤ 40 minutes even with all the traffic on it, which is less than the 45 minutes of a fixed road. So whatever the others do, driving A→C, taking the shortcut to D and then D→B is always faster for you. Everyone drives A→C→D→B, and T_new = N/100 + 0 + N/100 = 2N/100.',
      '3. The difference is delta = T_new − T_old = 3N/200 − 45. Solving delta = 0 gives N = 3000: below 3000 the new road makes everyone faster, at 3000 it is a tie, and above 3000 it makes everyone slower.',
    ].join('\n'),
    license: 'The existence result is due to Dietrich Braess. The network and the 4,000-car example come from Chapter 8 of the textbook by Easley and Kleinberg (the preprint the authors publish). This work carries only the necessary short excerpts and locators and does not redistribute the sources. The text, parameters and formulas of this work itself may be adapted with attribution: keep the sources and the byline of every generation.',
    runner: { ...RUNNER },

    // The paper this work is tied to: the chapter PDF the authors publish at the link of source S2.
    // The file is not part of the work. A reader who downloads it and drops it in gets the same
    // digest, and the tour then shows the real pages. Page numbers below count from the first page
    // of that file, which is printed page 229.
    paper: {
      sourceId: 'S2',
      fileName: 'networks-book-ch08.pdf',
      sha256: '37f2c99bc03d9effc48fa12eddd20468845f96d84d3c2ca6826d0d06e02b9257',
      pages: 19,
      printedPageOffset: 228,
    },
    tour: {
      scenes: [
        { id: 'T1', kind: 'title', narration: 'Does a new road always help? This is a famous puzzle about traffic, first described by Dietrich Braess. We will work through the textbook version, and you can check every number yourself.' },
        { id: 'T2', kind: 'page', page: 2, quote: 'they divide evenly over the two routes at equilibrium, and the travel time is 65 minutes', narration: 'Here is the network in the textbook. Four thousand cars drive from A to B. With two routes they split evenly, and everyone needs sixty-five minutes.' },
        { id: 'T3', kind: 'ask', narration: 'Now the city opens a shortcut from C to D that takes no time at all. Take a guess. What happens to everyone\'s journey?' },
        { id: 'T4', kind: 'set', inputs: { N: 4000 }, view: 'network', narration: 'Everyone gets slower. All four thousand cars now crowd onto the same two roads, and the trip takes eighty minutes instead of sixty-five.' },
        { id: 'T5', kind: 'page', page: 4, quote: 'the travel time at equilibrium is now 80 minutes', narration: 'The textbook reaches the same number. The caption of its second figure says it in one sentence.' },
        { id: 'T6', kind: 'sweep', param: 'N', from: 4000, to: 2000, seconds: 7, view: 'network', narration: 'But is that always true? Watch what happens as the traffic thins out, from four thousand cars down to two thousand.' },
        { id: 'T7', kind: 'set', inputs: { N: 3000 }, view: 'chart', narration: 'The two curves cross at exactly three thousand cars. Below that the shortcut helps. Above it the shortcut hurts.' },
        { id: 'T8', kind: 'claim', claimId: 'C1', narration: 'Braess claimed only that this can happen. At three thousand cars it does not, and that does not refute him. The case at four thousand still stands.' },
        { id: 'T9', kind: 'handoff', narration: 'Your turn. Find the traffic volume where the shortcut helps the most, and publish what you find under your own name.' },
      ],
    },
  };
}
